import type { KdfParams, LockedAccount } from '@sr/crypto/protocol';
import { ApiError, OfflineError, api, onSessionEnd } from './api';
import { deviceName } from './device';
import { Collection, newId } from './objects';
import { Store } from './store';
import { VaultError, vault } from './vault';

export interface Account extends LockedAccount {
  name: string;
  admin: boolean;
  modules: string[];
  quota: number | null;
  /** Days that earlier versions of a file are kept, 0 for not at all. */
  files: { versionDays: number };
  share: { maxSize: number; maxDays: number; requireLimit: boolean };
}

export type LockReason = 'idle' | 'manual' | 'reload';

export type Phase =
  | { name: 'loading' }
  | { name: 'offline' }
  | { name: 'setup' }
  | { name: 'signedOut'; notice: 'ended' | 'blocked' | 'deleted' | null; open: boolean }
  | { name: 'locked'; account: Account; reason: LockReason }
  | { name: 'recovery'; account: Account; key: string; first: boolean }
  | { name: 'open'; account: Account };

interface Settings {
  type: 'settings';
  /** Minutes without input before the app locks. */
  autoLock: number;
}

interface Info {
  app: string;
  version: string;
  setupNeeded: boolean;
  registration: 'invite' | 'open' | 'closed';
}

export const LOCK_CHOICES = [1, 5, 15, 60];
const DEFAULT_LOCK = 5;
const FLUSH_LIMIT = 5000;

type Message = { type: 'lock'; reason: LockReason } | { type: 'activity' } | { type: 'signedOut' };

/** Who is signed in, whether the keys are in memory, and when they have to go. */
export class Session {
  readonly phase = new Store<Phase>({ name: 'loading' });
  readonly autoLock = new Store(DEFAULT_LOCK);
  private settings = new Collection<Settings>('tools');
  private channel: BroadcastChannel;
  private lastInput = Date.now();
  private lastShared = 0;
  private locking: Promise<void> | null = null;
  private beforeLock = new Set<() => Promise<void>>();
  private beforeLogout = new Set<() => boolean>();
  private afterLock = new Set<() => void>();
  private afterUnlock = new Set<() => void>();

  constructor(short: string) {
    this.channel = new BroadcastChannel(`${short}-session`);
    this.channel.onmessage = (event: MessageEvent<Message>) => this.hear(event.data);
    onSessionEnd((code) => void this.dropAccount(code === 'blocked' ? 'blocked' : 'ended'));
    for (const type of ['pointerdown', 'keydown', 'wheel', 'touchmove']) {
      addEventListener(type, () => this.input(), { passive: true, capture: true });
    }
    // Compared with the clock, because timers stand still while a computer sleeps.
    setInterval(() => this.checkIdle(), 5000);
    document.addEventListener('visibilitychange', () => this.checkIdle());
  }

  /** Called with the keys still in memory, to finish writing. Has five seconds. */
  onBeforeLock(handler: () => Promise<void>): () => void {
    this.beforeLock.add(handler);
    return () => this.beforeLock.delete(handler);
  }

  /** Answers whether signing out would lose nothing. */
  onLogout(check: () => boolean): void {
    this.beforeLogout.add(check);
  }

  /** Called to forget everything readable. */
  onLock(handler: () => void): void {
    this.afterLock.add(handler);
  }

  onUnlock(handler: () => void): void {
    this.afterUnlock.add(handler);
  }

  async start(): Promise<void> {
    this.phase.set({ name: 'loading' });
    try {
      const info = await api.get<Info>('/info');
      this.registrationOpen = info.registration === 'open';
      if (info.setupNeeded) {
        this.phase.set({ name: 'setup' });
        return;
      }
      const account = await this.current();
      this.phase.set(
        account
          ? { name: 'locked', account, reason: 'reload' }
          : { name: 'signedOut', notice: null, open: this.registrationOpen },
      );
    } catch {
      this.phase.set({ name: 'offline' });
    }
  }

  private async current(): Promise<Account | null> {
    try {
      return await api.get<Account>('/session');
    } catch (error) {
      if (error instanceof ApiError && [401, 403].includes(error.status)) return null;
      throw error;
    }
  }

  async login(name: string, password: string): Promise<void> {
    const { salt, kdf } = await api.post<{ salt: string; kdf: KdfParams }>('/prelogin', { name });
    const auth = await vault.call('loginProof', password, salt, kdf);
    const account = await api.post<Account>('/login', { name, auth, device: deviceName() });
    await vault.call('open', account.id, account.wrappedKey);
    this.opened(account);
  }

  /** Unlocks without the server's help. A changed password is noticed through a new login. */
  async unlock(password: string): Promise<void> {
    const phase = this.phase.value;
    if (phase.name !== 'locked') return;
    let { account } = phase;
    try {
      await this.unwrap(account, password);
    } catch (error) {
      if (!(error instanceof VaultError) || error.code !== 'decrypt') throw error;
      // The password may have been changed on another device since the page was loaded.
      const fresh = await api.get<Account>('/session');
      if (fresh.wrappedKey === account.wrappedKey) throw new ApiError(401, 'wrong_password');
      account = fresh;
      try {
        await this.unwrap(account, password);
      } catch {
        throw new ApiError(401, 'wrong_password');
      }
    }
    this.opened(account);
  }

  private async unwrap(account: Account, password: string): Promise<void> {
    await vault.call('loginProof', password, account.salt, account.kdf);
    await vault.call('open', account.id, account.wrappedKey);
  }

  async register(
    name: string,
    password: string,
    permit: { setupCode?: string; invite?: string },
  ): Promise<void> {
    const { recovery, ...keys } = await vault.call('register', password);
    const account = await api.post<Account>('/register', {
      ...keys,
      ...permit,
      name,
      device: deviceName(),
    });
    this.phase.set({ name: 'recovery', account, key: recovery, first: true });
  }

  /** Returns false if the text cannot be a recovery key at all. */
  async recover(name: string, recoveryKey: string, password: string): Promise<boolean> {
    const auth = await vault.call('recoverProof', recoveryKey);
    if (!auth) return false;
    const start = await api.post<{ id: string; recoveryKey: string }>('/recover/start', {
      name,
      auth,
    });
    const { recovery, ...keys } = await vault.call(
      'recoverFinish',
      start.id,
      start.recoveryKey,
      password,
    );
    const account = await api.post<Account>('/recover/finish', {
      ...keys,
      name,
      device: deviceName(),
    });
    this.phase.set({ name: 'recovery', account, key: recovery, first: true });
    return true;
  }

  recoverySaved(): void {
    const phase = this.phase.value;
    if (phase.name === 'recovery') {
      this.lastInput = Date.now();
      if (phase.first) this.opened(phase.account);
      else this.phase.set({ name: 'open', account: phase.account });
    }
  }

  private opened(account: Account): void {
    this.lastInput = Date.now();
    this.phase.set({ name: 'open', account });
    for (const handler of this.afterUnlock) handler();
    void this.loadSettings().catch(() => {});
  }

  get account(): Account {
    const phase = this.phase.value;
    if (!('account' in phase)) throw new Error('not signed in');
    return phase.account;
  }

  /** Limits may have changed since the page was loaded, unlocking does not ask for them. */
  async refreshAccount(): Promise<void> {
    const account = await this.current();
    const phase = this.phase.value;
    if (account && phase.name === 'open' && phase.account.id === account.id) {
      this.phase.set({ name: 'open', account });
    }
  }

  async changePassword(current: string, next: string): Promise<void> {
    const keys = await this.withPassword(() =>
      vault.call('changePassword', this.lockedAccount(), current, next),
    );
    await api.post('/account/password', keys);
    const { salt, kdf, wrappedKey } = keys;
    this.phase.set({ name: 'open', account: { ...this.account, salt, kdf, wrappedKey } });
  }

  async newRecoveryKey(current: string): Promise<void> {
    const { recovery, ...keys } = await this.withPassword(() =>
      vault.call('newRecovery', this.lockedAccount(), current),
    );
    await api.post('/account/recovery', keys);
    this.phase.set({ name: 'recovery', account: this.account, key: recovery, first: false });
  }

  async deleteAccount(current: string): Promise<void> {
    const currentAuth = await vault.call('confirm', this.lockedAccount(), current);
    await api.post('/account/delete', { currentAuth });
    this.leave('deleted');
  }

  private lockedAccount(): LockedAccount {
    const { id, salt, kdf, wrappedKey } = this.account;
    return { id, salt, kdf, wrappedKey };
  }

  private async withPassword<T>(action: () => Promise<T>): Promise<T> {
    try {
      return await action();
    } catch (error) {
      if (error instanceof VaultError && error.code === 'decrypt') {
        throw new ApiError(401, 'wrong_password');
      }
      throw error;
    }
  }

  async logout(): Promise<void> {
    if (this.phase.value.name === 'open') await this.flush();
    if (![...this.beforeLogout].every((check) => check())) throw new ApiError(0, 'unsaved');
    await api.post('/logout');
    this.leave(null);
  }

  lock(reason: LockReason, tell = true): Promise<void> {
    // While a new recovery key is on screen, locking would take away the only chance to note it.
    if (this.phase.value.name !== 'open') return Promise.resolve();
    this.locking ??= (async () => {
      if (tell) this.channel.postMessage({ type: 'lock', reason } satisfies Message);
      await this.flush();
      this.forget();
      const { value } = this.phase;
      if ('account' in value) this.phase.set({ name: 'locked', account: value.account, reason });
    })().finally(() => {
      this.locking = null;
    });
    return this.locking;
  }

  private async flush(): Promise<void> {
    const work = Promise.allSettled([...this.beforeLock].map((handler) => handler()));
    await Promise.race([work, new Promise((done) => setTimeout(done, FLUSH_LIMIT))]);
  }

  private forget(): void {
    vault.lock();
    this.settings.clear();
    for (const handler of this.afterLock) handler();
  }

  private dropping = false;
  private registrationOpen = false;

  /** The server ended the session. Unsaved work is encrypted first and waits for the next login. */
  private async dropAccount(notice: 'ended' | 'blocked'): Promise<void> {
    if (this.dropping) return;
    this.dropping = true;
    if (this.phase.value.name === 'open') await this.flush();
    this.leave(notice);
    this.dropping = false;
  }

  private leave(notice: 'ended' | 'blocked' | 'deleted' | null): void {
    if (!('account' in this.phase.value)) return;
    this.forget();
    this.channel.postMessage({ type: 'signedOut' } satisfies Message);
    this.phase.set({ name: 'signedOut', notice, open: this.registrationOpen });
  }

  private hear(message: Message): void {
    if (message.type === 'activity') this.lastInput = Date.now();
    else if (message.type === 'lock') void this.lock(message.reason, false);
    else if ('account' in this.phase.value) {
      this.forget();
      this.phase.set({ name: 'signedOut', notice: null, open: this.registrationOpen });
    }
  }

  private input(): void {
    // Input after the time is up must not rescue a session that should be locked already.
    this.checkIdle();
    this.lastInput = Date.now();
    if (this.lastInput - this.lastShared > 5000) {
      this.lastShared = this.lastInput;
      this.channel.postMessage({ type: 'activity' } satisfies Message);
    }
  }

  private checkIdle(): void {
    if (Date.now() - this.lastInput >= this.autoLock.value * 60_000) void this.lock('idle');
  }

  private settingsItem() {
    // Two devices may both have created settings, the lowest id wins on both.
    return [...this.settings.items.value.values()]
      .filter((item) => item.value?.type === 'settings')
      .sort((a, b) => (a.id < b.id ? -1 : 1))[0];
  }

  private async loadSettings(): Promise<void> {
    await this.settings.sync();
    const minutes = this.settingsItem()?.value?.autoLock;
    this.autoLock.set(minutes && LOCK_CHOICES.includes(minutes) ? minutes : DEFAULT_LOCK);
  }

  async setAutoLock(minutes: number): Promise<void> {
    await this.settings.sync();
    const item = this.settingsItem();
    const value: Settings = { ...item?.value, type: 'settings', autoLock: minutes };
    if (item) await this.settings.update(item.id, item.rev, value);
    else await this.settings.create(newId(), value, 'aux');
    this.autoLock.set(minutes);
  }
}

export const isOffline = (error: unknown): boolean => error instanceof OfflineError;

import { ApiError, OfflineError } from './api';
import { messageFor } from './messages';
import { newId } from './objects';
import type { Session } from './session';
import { Store } from './store';
import { isDownloading } from './stream';
import type { Upload } from './transfer';
import { VaultError } from './vault';

export type EntryState =
  | { name: 'waiting' }
  /** Before the first byte is sent. `progress` only when it takes long enough to show. */
  | { name: 'preparing'; progress?: number }
  | { name: 'sending'; progress: number; offline: boolean }
  | { name: 'saved'; note?: string }
  /** The same content is here already. */
  | { name: 'known' }
  | { name: 'failed'; message: string; final: boolean };

/** One file on its way in. */
export class QueueEntry {
  readonly key = newId();
  readonly state = new Store<EntryState>({ name: 'waiting' });
  readonly abort = new AbortController();

  constructor(
    readonly name: string,
    public size: number,
  ) {}

  get active(): boolean {
    return ['waiting', 'preparing', 'sending'].includes(this.state.value.name);
  }

  get done(): boolean {
    return ['saved', 'known'].includes(this.state.value.name);
  }

  /** Forgets what only the screen needs. */
  drop(): void {}
}

/** An entry that cannot go in, with a text for the user. */
export class Refused extends Error {
  /** Final ones fail again however often they are tried. */
  constructor(
    message: string,
    readonly final = true,
  ) {
    super(message);
  }
}

const PARALLEL = 3;
const RETRY = 5000;

/** Works through chosen files. What has started finishes while the app is locked, the rest waits
 *  until it is unlocked. */
export abstract class UploadQueue<E extends QueueEntry> {
  readonly entries = new Store<E[]>([]);
  /** Changes whenever the number of finished files does. */
  readonly saved = new Store(0);
  /** Why nothing goes on, for example because the storage is full. */
  readonly problem = new Store<string | null>(null);
  private workers = 0;
  private owner: string | null = null;

  constructor(session: Session) {
    session.onUnlock(() => {
      const { id } = session.account;
      if (this.owner !== null && this.owner !== id) this.cancelAll();
      this.owner = id;
      this.start();
    });
    session.onLock(() => {
      for (const entry of this.entries.value) entry.drop();
      this.clearDone();
    });
    session.onLogout(() => !this.unfinished);
    addEventListener('beforeunload', (event) => {
      if (this.unfinished && !isDownloading()) event.preventDefault();
    });
  }

  /** Whether the keys are there and the app may be used. */
  protected abstract get usable(): boolean;

  /** Brings one entry in and sets its final state. */
  protected abstract handle(entry: E): Promise<void>;

  protected get unfinished(): boolean {
    return this.active;
  }

  get active(): boolean {
    return this.entries.value.some((entry) => entry.active);
  }

  protected push(entries: E[]): void {
    this.entries.set([...this.entries.value, ...entries]);
    this.problem.set(null);
    this.start();
  }

  cancel(entry: E): void {
    entry.abort.abort();
    entry.drop();
    this.entries.set(this.entries.value.filter((other) => other !== entry));
    this.count();
  }

  cancelAll(): void {
    for (const entry of this.entries.value) if (entry.active) this.cancel(entry);
    this.problem.set(null);
  }

  retry(entry?: E): void {
    for (const one of entry ? [entry] : this.entries.value) {
      const state = one.state.value;
      if (state.name === 'failed' && !state.final) one.state.set({ name: 'waiting' });
    }
    this.problem.set(null);
    this.start();
  }

  clearDone(): void {
    for (const entry of this.entries.value) if (!entry.active) entry.drop();
    this.entries.set(this.entries.value.filter((entry) => entry.active));
    this.count();
  }

  private count(): void {
    this.saved.set(this.entries.value.filter((entry) => entry.done).length);
    // Whether anything is still running depends on the states of the entries.
    this.entries.set([...this.entries.value]);
  }

  protected start(): void {
    for (let n = this.workers; n < PARALLEL; n++) void this.work();
  }

  private async work(): Promise<void> {
    this.workers++;
    try {
      while (await this.step());
    } finally {
      this.workers--;
    }
  }

  /** Returns whether there may be more to do. */
  private async step(): Promise<boolean> {
    if (!this.usable || this.problem.value) return false;
    const entry = this.entries.value.find(({ state }) => state.value.name === 'waiting');
    if (!entry) return false;
    entry.state.set({ name: 'preparing' });
    try {
      await this.handle(entry);
    } catch (error) {
      if (entry.abort.signal.aborted) return true;
      if (this.waits(error)) {
        entry.state.set({ name: 'waiting' });
        return false;
      }
      const message = error instanceof Refused ? error.message : messageFor(error);
      entry.state.set({
        name: 'failed',
        message,
        final: error instanceof Refused && error.final,
      });
      // The next ones would fail for the same reason.
      if (error instanceof ApiError && ['quota_exceeded', 'server_full'].includes(error.code)) {
        this.problem.set(message);
        return false;
      }
    } finally {
      this.count();
    }
    return true;
  }

  /** Locked, signed out or offline: goes on by itself later. */
  private waits(error: unknown): boolean {
    if (error instanceof OfflineError) {
      setTimeout(() => this.start(), RETRY);
      return true;
    }
    if (error instanceof VaultError) return error.code === 'locked';
    return error instanceof ApiError && error.status === 401;
  }

  /** Runs an upload and shows how far it is. */
  protected async send(entry: E, upload: Upload): Promise<void> {
    const show = () =>
      entry.state.set({
        name: 'sending',
        progress: upload.sent.value / upload.total,
        offline: upload.offline.value,
      });
    const stops = [upload.sent.subscribe(show), upload.offline.subscribe(show)];
    show();
    try {
      await upload.run(entry.abort.signal);
    } finally {
      for (const stop of stops) stop();
    }
  }
}

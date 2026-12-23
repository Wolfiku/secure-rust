import {
  ApiError,
  Collection,
  OfflineError,
  Store,
  VaultError,
  messageFor,
  navigate,
  newId,
  vault,
  type Session,
} from '@sr/client';

export interface Note {
  v: 1;
  title: string;
  text: string;
  pinned: boolean;
}

export const EMPTY: Note = { v: 1, title: '', text: '', pinned: false };

export type SaveState =
  | { name: 'saved' }
  | { name: 'waiting' }
  | { name: 'saving' }
  | { name: 'offline' }
  | { name: 'failed'; message: string }
  /** `theirs` is what another device has written in the meantime. */
  | { name: 'conflict'; theirs: Note; rev: number };

const PAUSE = 800;
const RETRY = 5000;

const same = (a: Note, b: Note): boolean =>
  a.title === b.title && a.text === b.text && a.pinned === b.pinned;

/** One note being edited. Knows which version it is based on and never overwrites a newer one. */
export class Draft {
  readonly state = new Store<SaveState>({ name: 'saved' });
  readonly note: Store<Note>;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private running: Promise<void> | null = null;
  /** An editor is showing it, so it has to stay among the drafts even when it is saved. */
  editing = false;
  /** Last version handed to the server, to recognise it when an answer got lost. */
  private sent: Note | null = null;

  constructor(
    private collection: Collection<Note>,
    public id: string,
    note: Note,
    /** Null until the note exists on the server. */
    public rev: number | null,
  ) {
    this.note = new Store(note);
  }

  get unsaved(): boolean {
    return this.state.value.name !== 'saved';
  }

  change(part: Partial<Note>): void {
    this.note.set({ ...this.note.value, ...part });
    if (this.state.value.name === 'conflict') return;
    this.state.set({ name: 'waiting' });
    this.schedule(PAUSE);
  }

  /** Takes over what another device has saved, as long as nothing is pending here. */
  follow(): void {
    const item = this.collection.items.value.get(this.id);
    if (this.unsaved || !item?.value || this.rev === null || item.rev <= this.rev) return;
    this.rev = item.rev;
    this.note.set(item.value);
  }

  private schedule(delay: number): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.save(), delay);
  }

  /** Saves until nothing is left to save or something is in the way. Never throws. */
  save(): Promise<void> {
    clearTimeout(this.timer);
    this.running ??= this.write().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async write(): Promise<void> {
    while (this.unsaved && this.state.value.name !== 'conflict') {
      const snapshot = this.note.value;
      this.state.set({ name: 'saving' });
      try {
        await this.store(snapshot);
      } catch (error) {
        if (await this.recover(error)) continue;
        return;
      }
      if (same(this.note.value, snapshot)) this.state.set({ name: 'saved' });
    }
  }

  private async store(note: Note): Promise<void> {
    this.sent = note;
    if (this.rev === null) await this.collection.create(this.id, note);
    else await this.collection.update(this.id, this.rev, note);
    this.rev = this.collection.items.value.get(this.id)?.rev ?? (this.rev ?? 0) + 1;
  }

  /** Returns true if saving can go on. */
  private async recover(error: unknown): Promise<boolean> {
    try {
      if (error instanceof ApiError && ['stale', 'exists'].includes(error.code)) {
        await this.collection.sync();
        const item = this.collection.items.value.get(this.id);
        if (item) {
          const ours = item.value && this.sent && same(item.value, this.sent);
          if (ours || !item.value) {
            this.rev = item.rev;
            return true;
          }
          this.state.set({ name: 'conflict', theirs: item.value, rev: item.rev });
          return false;
        }
        return this.renew();
      }
      if (error instanceof ApiError && error.code === 'not_found') return this.renew();
    } catch (problem) {
      error = problem;
    }
    if (error instanceof OfflineError) {
      this.state.set({ name: 'offline' });
      this.schedule(RETRY);
    } else if (error instanceof VaultError && error.code === 'locked') {
      this.state.set({ name: 'waiting' });
    } else if (error instanceof VaultError && error.code === 'too_large') {
      this.state.set({
        name: 'failed',
        message: 'Diese Notiz ist zu lang. Mehr als 4 MB passen nicht hinein.',
      });
    } else {
      this.state.set({ name: 'failed', message: messageFor(error) });
    }
    return false;
  }

  /** Deleted on another device while it was edited here: what was typed becomes a new note. */
  private renew(): boolean {
    this.id = newId();
    this.rev = null;
    return true;
  }

  async resolve(choice: 'mine' | 'theirs' | 'both'): Promise<void> {
    const state = this.state.value;
    if (state.name !== 'conflict') return;
    this.rev = state.rev;
    if (choice === 'theirs') {
      this.note.set(state.theirs);
      this.state.set({ name: 'saved' });
      return;
    }
    if (choice === 'both') {
      this.renew();
      const { title } = this.note.value;
      this.note.set({ ...this.note.value, title: `${title || 'Ohne Titel'} (andere Fassung)` });
    }
    this.state.set({ name: 'waiting' });
    await this.save();
  }

  stop(): void {
    clearTimeout(this.timer);
  }
}

interface Sealed {
  userId: string;
  id: string;
  rev: number | null;
  meta: string;
}

/** All notes of the signed-in user together with everything not saved yet. */
export class Notes {
  readonly collection = new Collection<Note>('notes');
  readonly problem = new Store<string | null>(null);
  readonly drafts = new Store<ReadonlyMap<string, Draft>>(new Map());
  /** Unsaved notes in encrypted form, waiting for the app to be unlocked again. */
  private sealed: Sealed[] = [];

  constructor(private session: Session) {
    session.onUnlock(() => void this.unlocked());
    session.onBeforeLock(() => this.secure());
    session.onLock(() => {
      for (const draft of this.drafts.value.values()) draft.stop();
      this.drafts.set(new Map());
      this.collection.clear();
      this.problem.set(null);
      // What was typed there is a note of its own by now.
      if (location.pathname === '/notiz/neu') navigate('/', { replace: true });
    });
    session.onLogout(() => this.sealed.length === 0);
    addEventListener('beforeunload', (event) => {
      if (this.sealed.length > 0 || this.pending().length > 0) event.preventDefault();
    });
    addEventListener('online', () => void this.refresh());
    document.addEventListener('visibilitychange', () => void this.refresh());
    setInterval(() => void this.refresh(), 30_000);
  }

  private pending(): Draft[] {
    return [...this.drafts.value.values()].filter((draft) => draft.unsaved);
  }

  private get usable(): boolean {
    const phase = this.session.phase.value;
    return phase.name === 'open' && phase.account.modules.includes('notes');
  }

  async refresh(): Promise<void> {
    if (!this.usable || document.visibilityState === 'hidden') return;
    try {
      await this.collection.sync();
      this.problem.set(null);
      for (const draft of this.drafts.value.values()) draft.follow();
    } catch (error) {
      if (this.usable) this.problem.set(messageFor(error));
    }
  }

  /** Encrypts what is unsaved before trying to save it, because the time for both is limited. */
  private async secure(): Promise<void> {
    const { id: userId } = this.session.account;
    await Promise.all(
      this.pending().map(async (draft) => {
        const { id, rev } = draft;
        const meta = await vault.call('seal', 'notes', id, draft.note.value);
        const entry = { userId, id, rev, meta };
        this.sealed.push(entry);
        if (draft.state.value.name === 'conflict') await draft.resolve('both');
        else await draft.save();
        if (!draft.unsaved) this.sealed = this.sealed.filter((other) => other !== entry);
      }),
    );
  }

  private async unlocked(): Promise<void> {
    const { id: userId } = this.session.account;
    const mine = this.sealed.filter((entry) => entry.userId === userId);
    this.sealed = [];
    if (mine.length > 0) {
      const opened = await vault.call('openMany', 'notes', mine);
      mine.forEach((entry, index) => {
        const result = opened[index];
        if (!result?.ok) return;
        const draft = this.add(new Draft(this.collection, entry.id, EMPTY, entry.rev));
        draft.change(result.value as Note);
        void this.leave(draft);
      });
    }
    await this.refresh();
  }

  /** By the current id, which changes when a note is created again. */
  draft(id: string): Draft | undefined {
    return [...this.drafts.value.values()].find((draft) => draft.id === id);
  }

  private add(draft: Draft): Draft {
    const others = [...this.drafts.value].filter(([, other]) => other !== draft);
    this.drafts.set(new Map([...others, [draft.id, draft]]));
    return draft;
  }

  /** Continues an open draft or starts one. Returns null for a note that does not exist. */
  edit(id: string | null): Draft | null {
    const draft = id === null ? new Draft(this.collection, newId(), EMPTY, null) : this.find(id);
    if (!draft) return null;
    draft.editing = true;
    return this.add(draft);
  }

  private find(id: string): Draft | null {
    const existing = this.draft(id);
    if (existing) return existing;
    const item = this.collection.items.value.get(id);
    return item?.value ? new Draft(this.collection, id, item.value, item.rev) : null;
  }

  /** The editor is closed. Unsaved drafts stay until they are saved. */
  async leave(draft: Draft): Promise<void> {
    draft.editing = false;
    if (draft.state.value.name === 'conflict') await draft.resolve('both');
    else await draft.save();
    if (draft.unsaved) {
      const stop = draft.state.subscribe(() => {
        if (draft.unsaved) return;
        stop();
        this.release(draft);
      });
    } else this.release(draft);
  }

  private release(draft: Draft): void {
    if (draft.editing) return;
    const next = new Map([...this.drafts.value].filter(([, other]) => other !== draft));
    this.drafts.set(next);
  }

  async remove(id: string): Promise<void> {
    const draft = this.draft(id);
    if (draft) {
      draft.stop();
      await draft.save();
    }
    const target = draft?.id ?? id;
    if (this.collection.items.value.has(target)) await this.collection.remove(target);
    if (draft) {
      draft.stop();
      draft.state.set({ name: 'saved' });
      draft.editing = false;
      this.release(draft);
    }
  }
}

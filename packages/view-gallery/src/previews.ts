import { OfflineError, Store, VaultError, readObject } from '@sr/client';
import type { PreviewRef } from './model';

export type Shown = { url: string } | 'loading' | 'broken';

interface Entry {
  ref: PreviewRef;
  shown: Store<Shown>;
  users: number;
  abort: AbortController | null;
}

const PARALLEL = 6;
const RETRY = 3000;
/** Pictures that just left the view stay a little, everything beyond that is given back. */
const KEEP = 40_000_000;

/** Decrypted previews, only for what is on the screen or just was. */
export class Previews {
  /** Oldest use first. */
  private entries = new Map<string, Entry>();
  private queue: Entry[] = [];
  private running = 0;

  acquire(ref: PreviewRef): Store<Shown> {
    let entry = this.entries.get(ref.id);
    if (!entry) {
      entry = { ref, shown: new Store<Shown>('loading'), users: 0, abort: null };
      this.queue.push(entry);
    }
    this.entries.delete(ref.id);
    this.entries.set(ref.id, entry);
    entry.users++;
    // Later, so that a whole screen is known before the first request starts.
    queueMicrotask(() => this.next());
    return entry.shown;
  }

  release(id: string): void {
    const entry = this.entries.get(id);
    if (!entry || --entry.users > 0) return;
    if (typeof entry.shown.value === 'string') {
      entry.abort?.abort();
      this.entries.delete(id);
      this.queue = this.queue.filter((other) => other !== entry);
    } else this.trim();
  }

  clear(): void {
    for (const { shown, abort } of this.entries.values()) {
      abort?.abort();
      if (typeof shown.value === 'object') URL.revokeObjectURL(shown.value.url);
    }
    this.entries.clear();
    this.queue = [];
  }

  /** How many are in memory, for tests. */
  get held(): number {
    return this.entries.size;
  }

  private trim(): void {
    const idle = [...this.entries.values()].filter(
      ({ users, shown }) => users === 0 && typeof shown.value === 'object',
    );
    let total = idle.reduce((sum, { ref }) => sum + ref.size, 0);
    for (const { ref, shown } of idle) {
      if (total <= KEEP) return;
      total -= ref.size;
      this.entries.delete(ref.id);
      if (typeof shown.value === 'object') URL.revokeObjectURL(shown.value.url);
    }
  }

  private next(): void {
    while (this.running < PARALLEL) {
      // The newest first: after quick scrolling only the current place matters.
      const entry = this.queue.pop();
      if (!entry) return;
      this.running++;
      void this.load(entry).finally(() => {
        this.running--;
        this.next();
      });
    }
  }

  private async load(entry: Entry): Promise<void> {
    const { id, size } = entry.ref;
    const abort = new AbortController();
    entry.abort = abort;
    try {
      const blob = await readObject('gallery', id, size, 'image/jpeg', abort.signal);
      if (this.entries.get(id) !== entry || abort.signal.aborted) return;
      entry.shown.set({ url: URL.createObjectURL(blob) });
    } catch (error) {
      if (abort.signal.aborted || (error instanceof VaultError && error.code === 'locked')) return;
      if (error instanceof OfflineError) {
        setTimeout(() => {
          if (this.entries.get(id) !== entry) return;
          this.queue.push(entry);
          this.next();
        }, RETRY);
      } else entry.shown.set('broken');
    } finally {
      entry.abort = null;
    }
  }
}

import type { App } from '@sr/crypto';
import { ApiError, api } from './api';
import { Store } from './store';
import { vault } from './vault';

export interface Stored<T> {
  id: string;
  kind: 'content' | 'aux';
  rev: number;
  createdAt: number;
  updatedAt: number;
  chunks: number;
  size: number;
  /** Null when the content cannot be decrypted. */
  value: T | null;
}

interface WireObject {
  id: string;
  kind: 'content' | 'aux';
  state: 'open' | 'ready' | 'deleted';
  rev: number;
  createdAt: number;
  updatedAt: number;
  meta: string | null;
  chunks: number;
  size: number;
}

interface Page {
  items: WireObject[];
  cursor: number;
  more: boolean;
}

interface Written {
  id: string;
  rev: number;
  updatedAt: number;
}

export type Operation =
  | {
      op: 'create';
      id: string;
      module: App;
      kind: 'content' | 'aux';
      meta: string;
      chunks?: number;
    }
  | { op: 'update'; id: string; rev: number; meta: string }
  | { op: 'delete'; id: string; rev?: number };

export const writeBatch = (operations: Operation[]): Promise<Written[]> =>
  api.post<Written[]>('/objects/batch', operations);

export const newId = (): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');

export type Items<T> = ReadonlyMap<string, Stored<T>>;

/** Decrypted objects of one app, kept in step with the server. Exists only while unlocked. */
export class Collection<T> {
  readonly items = new Store<Items<T>>(new Map());
  readonly loaded = new Store(false);
  private cursor = 0;
  private running: Promise<void> | null = null;
  /** Grows with every clear, so that late answers cannot fill an emptied collection. */
  private era = 0;

  constructor(readonly app: App) {}

  /** Fetches changes since the last call. Parallel calls share one request. */
  sync(): Promise<void> {
    this.running ??= this.pull().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async pull(): Promise<void> {
    const era = this.era;
    for (;;) {
      const page = await api.get<Page>(`/objects?module=${this.app}&since=${this.cursor}`);
      const ready = page.items.filter((item) => item.state === 'ready');
      const opened = await vault.call(
        'openMany',
        this.app,
        ready.map((item) => ({ id: item.id, meta: item.meta ?? '' })),
      );
      if (era !== this.era) return;
      const next = new Map(this.items.value);
      for (const item of page.items) if (item.state === 'deleted') next.delete(item.id);
      ready.forEach((item, index) => {
        // An answer to an older request must not undo what was written meanwhile.
        if ((next.get(item.id)?.rev ?? 0) > item.rev) return;
        const result = opened[index];
        const { id, kind, rev, createdAt, updatedAt, chunks, size } = item;
        const value = result?.ok ? (result.value as T) : null;
        next.set(id, { id, kind, rev, createdAt, updatedAt, chunks, size, value });
      });
      this.cursor = page.cursor;
      if (page.items.length > 0) this.items.set(next);
      if (!page.more) break;
    }
    this.loaded.set(true);
  }

  async create(id: string, value: T, kind: 'content' | 'aux' = 'content'): Promise<void> {
    const era = this.era;
    const meta = await vault.call('seal', this.app, id, value);
    const [written] = await writeBatch([{ op: 'create', id, module: this.app, kind, meta }]);
    if (era !== this.era || !written) return;
    this.put({
      id,
      kind,
      rev: written.rev,
      createdAt: written.updatedAt,
      updatedAt: written.updatedAt,
      chunks: 0,
      size: 0,
      value,
    });
  }

  /** For imports. Stops at the first problem, everything sent before stays. */
  async createMany(entries: [string, T][]): Promise<void> {
    let batch: Operation[] = [];
    let length = 0;
    const send = async () => {
      if (batch.length > 0) await writeBatch(batch);
      batch = [];
      length = 0;
    };
    for (const [id, value] of entries) {
      const meta = await vault.call('seal', this.app, id, value);
      if (batch.length === 200 || length + meta.length > 8_000_000) await send();
      batch.push({ op: 'create', id, module: this.app, kind: 'content', meta });
      length += meta.length;
    }
    await send();
    await this.sync();
  }

  /** Fails with `stale` if someone else has written since `rev`. */
  async update(id: string, rev: number, value: T): Promise<void> {
    const era = this.era;
    const meta = await vault.call('seal', this.app, id, value);
    const [written] = await writeBatch([{ op: 'update', id, rev, meta }]);
    const old = this.items.value.get(id);
    if (era !== this.era || !written || !old) return;
    this.put({ ...old, rev: written.rev, updatedAt: written.updatedAt, value });
  }

  /** Applies a change to the newest version of each object, also when another device was faster.
   *  Objects deleted in the meantime are left out. */
  async change(ids: Iterable<string>, edit: (value: T, id: string) => T): Promise<void> {
    const all = [...ids];
    for (let start = 0; start < all.length; start += 200) {
      const part = all.slice(start, start + 200);
      for (let attempt = 0; ; attempt++) {
        try {
          await this.changePart(part, edit);
          break;
        } catch (error) {
          const lost = error instanceof ApiError && ['stale', 'not_found'].includes(error.code);
          if (!lost || attempt === 4) throw error;
          await this.sync();
        }
      }
    }
  }

  private async changePart(ids: string[], edit: (value: T, id: string) => T): Promise<void> {
    const era = this.era;
    const operations: Operation[] = [];
    const next = new Map<string, Stored<T>>();
    for (const id of ids) {
      const item = this.items.value.get(id);
      if (!item?.value) continue;
      const value = edit(item.value, id);
      if (value === item.value) continue;
      const meta = await vault.call('seal', this.app, id, value);
      operations.push({ op: 'update', id, rev: item.rev, meta });
      next.set(id, { ...item, value });
    }
    if (operations.length === 0) return;
    const written = await writeBatch(operations);
    if (era !== this.era) return;
    const items = new Map(this.items.value);
    for (const { id, rev, updatedAt } of written) {
      const item = next.get(id);
      if (item && (items.get(id)?.rev ?? rev) < rev) items.set(id, { ...item, rev, updatedAt });
    }
    this.items.set(items);
  }

  /** Deletes what is still there. */
  async removeMany(ids: Iterable<string>): Promise<void> {
    const era = this.era;
    const all = [...ids];
    for (let start = 0; start < all.length; start += 500) {
      const part = all.slice(start, start + 500);
      for (let attempt = 0; ; attempt++) {
        const present = part.filter((id) => this.items.value.has(id));
        try {
          if (present.length > 0) await writeBatch(present.map((id) => ({ op: 'delete', id })));
        } catch (error) {
          const lost = error instanceof ApiError && error.code === 'not_found';
          if (!lost || attempt === 4) throw error;
          await this.sync();
          continue;
        }
        if (era !== this.era) return;
        const next = new Map(this.items.value);
        for (const id of present) next.delete(id);
        this.items.set(next);
        break;
      }
    }
  }

  async remove(id: string, rev?: number): Promise<void> {
    await writeBatch([rev === undefined ? { op: 'delete', id } : { op: 'delete', id, rev }]);
    const next = new Map(this.items.value);
    next.delete(id);
    this.items.set(next);
  }

  clear(): void {
    this.era++;
    this.cursor = 0;
    this.running = null;
    this.items.set(new Map());
    this.loaded.set(false);
  }

  private put(item: Stored<T>): void {
    this.items.set(new Map(this.items.value).set(item.id, item));
  }
}

/** The stored bytes of an object, exactly as the server has them. */
export const readRaw = async (id: string): Promise<string> =>
  (await api.get<{ meta: string }>(`/objects/${id}`)).meta;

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
  /** False while blocks are missing. Only collections that ask for them have such objects. */
  ready: boolean;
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
  size: number;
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
  | { op: 'update'; id: string; rev: number; meta: string; kind?: 'content' | 'aux' }
  | { op: 'delete'; id: string; rev?: number };

export const writeBatch = (operations: Operation[]): Promise<Written[]> =>
  api.post<Written[]>('/objects/batch', operations);

export const newId = (): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');

/** One step of a transaction. */
export type Change<T> =
  | {
      op: 'create';
      id: string;
      kind: 'content' | 'aux';
      value: T;
      /** For content in blocks. Gives the object a key for them and leaves it open. */
      chunks?: number;
    }
  | { op: 'update'; id: string; value: T; kind?: 'content' | 'aux' }
  /** With `guard` only if nobody has changed it meanwhile. */
  | { op: 'delete'; id: string; guard?: boolean };

export type Items<T> = ReadonlyMap<string, Stored<T>>;

/** Decrypted objects of one app, kept in step with the server. Exists only while unlocked. */
export class Collection<T> {
  readonly items = new Store<Items<T>>(new Map());
  readonly loaded = new Store(false);
  private cursor = 0;
  private running: Promise<void> | null = null;
  private queued: Promise<void> | null = null;
  /** Grows with every clear, so that late answers cannot fill an emptied collection. */
  private era = 0;

  constructor(
    readonly app: App,
    /** Also show uploads that are not finished. */
    private withOpen = false,
  ) {}

  /** Fetches everything stored before this call. */
  sync(): Promise<void> {
    if (this.queued) return this.queued;
    if (!this.running) return this.begin();
    // The running request may have been answered before the change this caller wants to see,
    // so all who come now share one more.
    const { era } = this;
    this.queued = this.running
      .catch(() => {})
      .then(() => (era === this.era ? this.begin() : undefined));
    return this.queued;
  }

  private begin(): Promise<void> {
    this.queued = null;
    const run = this.pull().finally(() => {
      if (this.running === run) this.running = null;
    });
    this.running = run;
    return run;
  }

  private async pull(): Promise<void> {
    const era = this.era;
    for (;;) {
      const page = await api.get<Page>(`/objects?module=${this.app}&since=${this.cursor}`);
      const ready = page.items.filter(
        ({ state }) => state === 'ready' || (state === 'open' && this.withOpen),
      );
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
        const { id, kind, state, rev, createdAt, updatedAt, chunks, size } = item;
        const ready = state === 'ready';
        const value = result?.ok ? (result.value as T) : null;
        next.set(id, { id, kind, ready, rev, createdAt, updatedAt, chunks, size, value });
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
      ready: true,
      rev: written.rev,
      createdAt: written.updatedAt,
      updatedAt: written.updatedAt,
      chunks: 0,
      size: written.size,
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

  private turn: Promise<unknown> = Promise.resolve();

  /** Writes all changes or none. `build` sees the newest state and is asked again when another
   *  device was faster, so it must not do anything but describe the changes. */
  transact(build: (items: Items<T>) => Change<T>[]): Promise<void> {
    const result = this.turn.then(async () => {
      for (let attempt = 0; ; attempt++) {
        try {
          return await this.write(build(this.items.value));
        } catch (error) {
          const lost = error instanceof ApiError && ['stale', 'not_found'].includes(error.code);
          if (!lost || attempt === 4) throw error;
          await this.sync();
        }
      }
    });
    this.turn = result.catch(() => {});
    return result;
  }

  private async write(changes: Change<T>[]): Promise<void> {
    const era = this.era;
    const operations: Operation[] = [];
    for (const change of changes) {
      const { id } = change;
      const rev = this.items.value.get(id)?.rev;
      if (change.op === 'delete') {
        operations.push({ op: 'delete', id, ...(change.guard && rev && { rev }) });
        continue;
      }
      if (change.op === 'create' && change.chunks) await vault.call('newBlockKey', id);
      const meta = await vault.call('seal', this.app, id, change.value);
      if (change.op === 'create') {
        const { kind, chunks } = change;
        operations.push({
          op: 'create',
          id,
          module: this.app,
          kind,
          meta,
          ...(chunks && { chunks }),
        });
      } else {
        const { kind } = change;
        operations.push({ op: 'update', id, rev: rev ?? 0, meta, ...(kind && { kind }) });
      }
    }
    if (operations.length === 0) return;
    const written = await writeBatch(operations);
    if (era !== this.era) return;
    const items = new Map(this.items.value);
    changes.forEach((change, index) => {
      const { id } = change;
      const answer = written[index];
      if (change.op === 'delete' || !answer) {
        items.delete(id);
        return;
      }
      const { rev, updatedAt, size } = answer;
      const old = items.get(id);
      if ((old?.rev ?? 0) >= rev) return;
      items.set(id, {
        id,
        kind: change.kind ?? old?.kind ?? 'content',
        ready: old?.ready ?? !(change.op === 'create' && change.chunks),
        rev,
        createdAt: old?.createdAt ?? updatedAt,
        updatedAt,
        chunks: old?.chunks ?? (change.op === 'create' ? (change.chunks ?? 0) : 0),
        size,
        value: change.value,
      });
    });
    this.items.set(items);
  }

  /** Notes that all blocks of these have arrived, before the next sync says so. */
  finished(ids: Iterable<string>): void {
    const items = new Map(this.items.value);
    let changed = false;
    for (const id of ids) {
      const item = items.get(id);
      if (!item || item.ready) continue;
      items.set(id, { ...item, ready: true });
      changed = true;
    }
    if (changed) this.items.set(items);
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
    this.queued = null;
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

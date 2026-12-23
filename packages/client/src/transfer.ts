import { BLOCK_SIZE, blockCount, blockLength, storedSize, type App } from '@sr/crypto';
import { ApiError, OfflineError, api, putBytes, request } from './api';
import { newId, writeBatch, type Operation } from './objects';
import { Store } from './store';
import { hasher, sealer, vault } from './vault';

/** One object with content in blocks, waiting to be sent. */
export interface Piece {
  id: string;
  app: App;
  kind: 'content' | 'aux';
  source: Blob;
  value: object;
}

const RETRY = 3000;

/** Resolves after a while or as soon as the browser reports a connection. */
function pause(signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      removeEventListener('online', done);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, RETRY);
    addEventListener('online', done);
    signal.addEventListener('abort', done);
  });
}

/** What has to happen on the server for one upload. */
export interface Plan {
  /** Sent one after the other, before the first block. */
  create: (() => Promise<unknown>)[];
  /** `path` takes the blocks and the confirmation, `id` names the key in the sealer. */
  contents: { id: string; path: string; source: Blob; present?: ReadonlySet<number> }[];
  /** What it leaves behind disappears on the server after two days. */
  discard(): Promise<unknown>;
}

/** Sends things that belong together. Nothing in here needs the unlocked app any more. */
export class Upload {
  readonly sent = new Store(0);
  readonly offline = new Store(false);
  readonly total: number;
  private started = false;
  private done = 0;

  constructor(private plan: Plan) {
    this.total = plan.contents.reduce((sum, { source }) => sum + storedSize(source.size), 0);
  }

  static async prepare(pieces: Piece[]): Promise<Upload> {
    const operations: Operation[] = [];
    for (const { id, app, kind, source, value } of pieces) {
      await vault.call('newBlockKey', id);
      const meta = await vault.call('seal', app, id, value);
      await vault.call('lend', app, id);
      operations.push({
        op: 'create',
        id,
        module: app,
        kind,
        meta,
        chunks: blockCount(source.size),
      });
    }
    return new Upload({
      create: [() => writeBatch(operations)],
      contents: pieces.map(({ id, source }) => ({ id, path: `/objects/${id}`, source })),
      async discard() {
        for (const { id } of pieces) await writeBatch([{ op: 'delete', id }]).catch(() => {});
      },
    });
  }

  /** Goes on with an object that exists already. Its key has to be the one of exactly this content,
   *  so whoever calls this has compared the fingerprint. */
  static async resume(app: App, id: string, source: Blob, begun: boolean): Promise<Upload> {
    const path = `/objects/${id}`;
    const present = new Set(begun ? await api.get<number[]>(`${path}/chunks`) : []);
    await vault.call('lend', app, id);
    return new Upload({
      create: [],
      contents: [{ id, path, source, present }],
      // Stays on the server, so that the next attempt has less to do.
      discard: () => Promise.resolve(),
    });
  }

  /** Waits and tries again while the server cannot be reached. Every other problem ends it. */
  async run(signal: AbortSignal): Promise<void> {
    // The keys are gone after the first run.
    if (this.started) throw new Error('already used');
    this.started = true;
    try {
      for (const create of this.plan.create) {
        let unanswered = false;
        await this.persist(signal, async () => {
          try {
            await create();
          } catch (error) {
            // Only a lost answer explains objects that exist already. In any other case they have
            // a different key, and writing into them would destroy them.
            const ours = unanswered && error instanceof ApiError && error.code === 'exists';
            unanswered = error instanceof OfflineError;
            if (!ours) throw error;
          }
        });
      }
      for (const content of this.plan.contents) await this.send(content, signal);
    } catch (error) {
      if (!(error instanceof OfflineError)) void this.plan.discard().catch(() => {});
      throw error;
    } finally {
      for (const { id } of this.plan.contents) void sealer.call('release', id).catch(() => {});
    }
  }

  private async send(
    { id, path, source, present }: Plan['contents'][number],
    signal: AbortSignal,
  ): Promise<void> {
    const count = blockCount(source.size);
    for (let n = 0; n < count; n++) {
      const start = n * BLOCK_SIZE;
      if (present?.has(n)) {
        this.done += storedSize(blockLength(source.size, n));
        this.sent.set(this.done);
        continue;
      }
      await this.persist(signal, async () => {
        const end = start + blockLength(source.size, n);
        const plain = await source.slice(start, end).arrayBuffer();
        const block = await sealer.call('encrypt', id, n, n === count - 1, plain);
        await putBytes(`${path}/chunks/${n}`, block, signal, (bytes) =>
          this.sent.set(this.done + bytes),
        );
        this.done += block.length;
        this.sent.set(this.done);
      });
    }
    await this.persist(signal, () => api.post(`${path}/finish`));
  }

  private async persist(signal: AbortSignal, action: () => Promise<unknown>): Promise<void> {
    for (;;) {
      signal.throwIfAborted();
      try {
        await action();
        this.offline.set(false);
        return;
      } catch (error) {
        if (!(error instanceof OfflineError) || signal.aborted) throw error;
        this.offline.set(true);
        await pause(signal);
      }
    }
  }
}

/** SHA-256 of a whole file as hex. Fails if the file cannot be read. */
export async function fingerprint(
  source: Blob,
  signal: AbortSignal,
  progress: (share: number) => void = () => {},
): Promise<string> {
  const id = newId();
  for (let at = 0; at < source.size; at += BLOCK_SIZE) {
    signal.throwIfAborted();
    await hasher.call('add', id, await source.slice(at, at + BLOCK_SIZE).arrayBuffer());
    progress(Math.min(1, (at + BLOCK_SIZE) / source.size));
  }
  return hasher.call('finish', id);
}

async function fetchBlock(id: string, n: number, signal?: AbortSignal): Promise<ArrayBuffer> {
  const response = await request('GET', `/objects/${id}/chunks/${n}`, { signal });
  try {
    return await response.arrayBuffer();
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new OfflineError();
  }
}

/** Decrypted content, block by block, so that large files never lie in memory as a whole. */
export async function* readBlocks(
  app: App,
  id: string,
  length: number,
  signal?: AbortSignal,
): AsyncGenerator<Uint8Array<ArrayBuffer>> {
  for (let n = 0; n < blockCount(length); n++) {
    const data = await fetchBlock(id, n, signal);
    yield await vault.call('decryptBlock', app, id, n, length, data);
  }
}

/** Like `readBlocks`, but goes on while the app is locked and waits for a lost connection. */
export async function* readDetached(
  app: App,
  id: string,
  length: number,
  signal: AbortSignal,
): AsyncGenerator<Uint8Array<ArrayBuffer>> {
  const as = newId();
  await vault.call('lend', app, id, as);
  try {
    for (let n = 0; n < blockCount(length); n++) {
      let data: ArrayBuffer | null = null;
      while (!data) {
        signal.throwIfAborted();
        try {
          data = await fetchBlock(id, n, signal);
        } catch (error) {
          if (!(error instanceof OfflineError)) throw error;
          await pause(signal);
        }
      }
      yield await sealer.call('decrypt', as, n, length, data);
    }
  } finally {
    void sealer.call('release', as).catch(() => {});
  }
}

export async function readObject(
  app: App,
  id: string,
  length: number,
  type: string,
  signal?: AbortSignal,
): Promise<Blob> {
  const parts: Blob[] = [];
  // Browsers may move blobs to the disk, unlike arrays.
  for await (const block of readBlocks(app, id, length, signal)) parts.push(new Blob([block]));
  return new Blob(parts, { type });
}

/** The first block exactly as it lies on the server. */
export async function readRawBlock(id: string, signal?: AbortSignal): Promise<Uint8Array> {
  const response = await request('GET', `/objects/${id}/chunks/0`, { signal });
  return new Uint8Array(await response.arrayBuffer());
}

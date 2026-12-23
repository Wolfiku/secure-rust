import {
  ApiError,
  OfflineError,
  VaultError,
  openRecipient,
  request,
  type RecipientClient,
} from '@sr/client';
import { BLOCK_SIZE, toBase64Url } from '@sr/crypto';
import type { ShareContent, ShareFile, ShareLook } from '@sr/crypto/protocol';

interface Count {
  opens: number;
  maxOpens: number | null;
  expiresAt: number;
}

export interface Seen extends Count, ShareLook {
  /** Exactly what the server has, to be shown before it is opened. */
  header: string;
}

export type Opened = Count & { content: ShareContent };

async function json<T>(response: Response): Promise<T> {
  try {
    return (await response.json()) as T;
  } catch {
    throw new OfflineError();
  }
}

/** One link while somebody looks at it. The sender's preview takes another way to the server and
 *  uses nothing up, everything else is the same. */
export class ShareSource {
  private recipient: RecipientClient = openRecipient();
  /** The same for every attempt, so that a lost answer does not cost a second opening. */
  private token = toBase64Url(crypto.getRandomValues(new Uint8Array(32)));
  private last: { index: number; block: Promise<Uint8Array<ArrayBuffer>> } | null = null;

  constructor(
    private share: string,
    private secret: string,
    readonly preview: boolean,
  ) {}

  private get path(): string {
    return this.preview ? `/shares/${this.share}` : `/public/shares/${this.share}`;
  }

  async look(): Promise<Seen> {
    const seen = await json<Count & { header: string }>(await request('GET', this.path));
    return {
      ...seen,
      ...(await this.recipient.call('look', this.share, this.secret, seen.header)),
    };
  }

  async open(password: string | null): Promise<Opened> {
    const proof = await this.recipient.call('prove', password);
    const response = this.preview
      ? await request('GET', this.path)
      : await request('POST', `${this.path}/open`, {
          body: JSON.stringify({ proof, token: this.token }),
        });
    const { manifest, ...count } = await json<Count & { manifest: string }>(response);
    try {
      return { ...count, content: await this.recipient.call('read', manifest) };
    } catch (error) {
      // In the preview no server compares the proof.
      if (this.preview && password !== null && error instanceof VaultError) {
        throw new ApiError(403, 'wrong_share_password');
      }
      throw error;
    }
  }

  private block(index: number, signal: AbortSignal): Promise<Uint8Array<ArrayBuffer>> {
    // Small files share a block, it does not have to be fetched for each of them.
    if (this.last?.index === index) return this.last.block;
    const block = (async () => {
      const response = await request('GET', `${this.path}/chunks/${index}`, {
        signal,
        ...(!this.preview && { headers: { 'X-Share-Token': this.token } }),
      });
      let data: ArrayBuffer;
      try {
        data = await response.arrayBuffer();
      } catch (error) {
        if (signal.aborted) throw error;
        throw new OfflineError();
      }
      return this.recipient.call('decryptBlock', index, data);
    })();
    this.last = { index, block };
    block.catch(() => {
      if (this.last?.block === block) this.last = null;
    });
    return block;
  }

  async read(
    { at, size }: ShareFile,
    signal: AbortSignal,
    progress: (part: number) => void = () => {},
  ): Promise<Blob> {
    const parts: Blob[] = [];
    let done = 0;
    while (done < size) {
      const place = at + done;
      const index = Math.floor(place / BLOCK_SIZE);
      const start = place - index * BLOCK_SIZE;
      const block = await this.block(index, signal);
      signal.throwIfAborted();
      const part = block.subarray(start, start + size - done);
      if (part.length === 0) throw new VaultError('decrypt');
      // Browsers may move blobs to the disk, unlike arrays.
      parts.push(new Blob([part]));
      done += part.length;
      progress(done / size);
    }
    return new Blob(parts, { type: 'application/octet-stream' });
  }

  /** Tells the server that nothing more is needed. Answers whether the content is gone now. */
  async finish(): Promise<boolean> {
    if (this.preview) return false;
    const response = await request('POST', `${this.path}/done`, {
      headers: { 'X-Share-Token': this.token },
    });
    return (await json<{ deleted: boolean }>(response)).deleted;
  }

  close(): void {
    this.last = null;
    this.recipient.lock();
  }
}

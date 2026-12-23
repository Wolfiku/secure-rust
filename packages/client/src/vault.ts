import type {
  Hasher,
  Recipient,
  Sealer,
  Vault,
  VaultErrorCode,
  WorkerRequest,
  WorkerResponse,
} from '@sr/crypto/protocol';
import { spawnHasher, spawnRecipient, spawnSealer, spawnVault } from '@sr/crypto/spawn';

export class VaultError extends Error {
  constructor(readonly code: VaultErrorCode) {
    super(code);
    this.name = 'VaultError';
  }
}

interface Waiting {
  resolve(value: unknown): void;
  reject(error: Error): void;
}

type Methods<T> = {
  [K in keyof T]: T[K] extends (...args: never[]) => unknown ? K : never;
}[keyof T];

/** Calls the functions of a worker as if they were local. */
class WorkerClient<T extends object> {
  private worker: Worker | null = null;
  private waiting = new Map<number, Waiting>();
  private n = 0;

  constructor(private spawn: () => Worker) {}

  call<K extends Methods<T> & string>(
    method: K,
    ...args: T[K] extends (...args: infer A) => unknown ? A : never
  ): Promise<T[K] extends (...args: never[]) => infer R ? R : never> {
    const worker = this.started();
    const n = ++this.n;
    return new Promise((resolve, reject) => {
      this.waiting.set(n, { resolve: resolve as Waiting['resolve'], reject });
      const moved = (args as unknown[]).filter((arg) => arg instanceof ArrayBuffer);
      worker.postMessage({ n, method, args } satisfies WorkerRequest, moved);
    });
  }

  /** Ending the worker is the only way to be sure that its memory is gone. */
  lock(): void {
    this.worker?.terminate();
    this.worker = null;
    this.fail('locked');
  }

  connect(port: MessagePort): void {
    this.started().postMessage({ port }, [port]);
  }

  private started(): Worker {
    if (this.worker) return this.worker;
    const worker = this.spawn();
    this.worker = worker;
    worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const response = event.data;
      const waiting = this.waiting.get(response.n);
      this.waiting.delete(response.n);
      if (response.ok) waiting?.resolve(response.result);
      else waiting?.reject(new VaultError(response.code));
    };
    worker.onerror = () => {
      this.worker = null;
      this.fail('internal');
    };
    return worker;
  }

  private fail(code: VaultErrorCode): void {
    const waiting = [...this.waiting.values()];
    this.waiting.clear();
    for (const { reject } of waiting) reject(new VaultError(code));
  }
}

/** Opens one link. `lock` ends it like the others. */
export const openRecipient = (): WorkerClient<Recipient> =>
  new WorkerClient<Recipient>(spawnRecipient);

export type RecipientClient = ReturnType<typeof openRecipient>;

/** Encrypts and decrypts running transfers and survives locking. Knows only their keys. */
export const sealer = new WorkerClient<Sealer>(spawnSealer);

/** Fingerprints files. */
export const hasher = new WorkerClient<Hasher>(spawnHasher);

/** Holds the keys of the account. */
export const vault: WorkerClient<Vault> = new WorkerClient<Vault>(() => {
  const worker = spawnVault();
  // Keys for uploads go directly from one worker to the other.
  const { port1, port2 } = new MessageChannel();
  worker.postMessage({ port: port1 }, [port1]);
  sealer.connect(port2);
  return worker;
});

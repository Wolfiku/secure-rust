import type { Vault, VaultErrorCode, VaultRequest, VaultResponse } from '@sr/crypto/protocol';
import { spawnVault } from '@sr/crypto/spawn';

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

/** Talks to the worker that holds the keys. */
class VaultClient {
  private worker: Worker | null = null;
  private waiting = new Map<number, Waiting>();
  private n = 0;

  call<K extends keyof Vault>(
    method: K,
    ...args: Parameters<Vault[K]>
  ): Promise<ReturnType<Vault[K]>> {
    this.worker ??= this.start();
    const worker = this.worker;
    const n = ++this.n;
    return new Promise((resolve, reject) => {
      this.waiting.set(n, { resolve: resolve as Waiting['resolve'], reject });
      worker.postMessage({ n, method, args } satisfies VaultRequest);
    });
  }

  /** Ending the worker is the only way to be sure that its memory is gone. */
  lock(): void {
    this.worker?.terminate();
    this.worker = null;
    this.fail('locked');
  }

  private start(): Worker {
    const worker = spawnVault();
    worker.onmessage = (event: MessageEvent<VaultResponse>) => {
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

export const vault = new VaultClient();

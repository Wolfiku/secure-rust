/** Bundlers only recognise a worker when its address is written out exactly like this. */
export const spawnVault = (): Worker =>
  new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });

export const spawnRecipient = (): Worker =>
  new Worker(new URL('./recipient-worker.ts', import.meta.url), { type: 'module' });

export const spawnHasher = (): Worker =>
  new Worker(new URL('./hasher-worker.ts', import.meta.url), { type: 'module' });

export const spawnSealer = (): Worker =>
  new Worker(new URL('./sealer-worker.ts', import.meta.url), { type: 'module' });

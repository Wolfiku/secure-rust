/** Bundlers only recognise the worker when its address is written out exactly like this. */
export const spawnVault = (): Worker =>
  new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });

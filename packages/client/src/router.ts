import { Store, useStore } from './store';

const path = new Store(location.pathname);
addEventListener('popstate', () => path.set(location.pathname));

export function navigate(to: string, { replace = false } = {}): void {
  if (to === location.pathname && !location.hash) return;
  history[replace ? 'replaceState' : 'pushState'](null, '', to);
  path.set(location.pathname);
}

export const usePath = (): string => useStore(path);

/** Reads a secret after `#` once and removes it from the address bar and the history. */
export function takeFragment(): string {
  const fragment = location.hash.slice(1);
  if (fragment) history.replaceState(null, '', location.pathname);
  return fragment;
}

import { Store, useStore } from './store';

/** Where an app is and how it gets somewhere else. Tools gives every app one of its own, so that
 *  two can be on the screen next to each other. */
export interface Router {
  /** Empty while the app is not on the screen. */
  readonly path: Store<string>;
  navigate(to: string, options?: { replace?: boolean }): void;
  /** What the address bar shows for a path of this app. */
  href(to: string): string;
}

const current = (): string => location.pathname + location.search;

const path = new Store(location.pathname);
/** Path and query. Only Tools has a query, for the second app. */
export const address = new Store(current());

function follow(): void {
  path.set(location.pathname);
  address.set(current());
}
addEventListener('popstate', follow);

export function navigate(to: string, { replace = false } = {}): void {
  if (to === current() && !location.hash) return;
  history[replace ? 'replaceState' : 'pushState'](null, '', to);
  follow();
}

/** For a program that shows one app at a time. */
export const mainRouter: Router = { path, navigate, href: (to) => to };

export const usePath = (): string => useStore(path);

/** Reads a secret after `#` once and removes it from the address bar and the history. */
export function takeFragment(): string {
  const fragment = location.hash.slice(1);
  if (fragment) history.replaceState(null, '', location.pathname);
  return fragment;
}

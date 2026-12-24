import { Store, mainRouter, type Router } from '@sr/client';
import { createContext } from 'preact';
import { useContext, useLayoutEffect, useRef } from 'preact/hooks';

/** Something that can be given away as a link without leaving the app it is in. */
export interface Shareable {
  title: string;
  content:
    | { kind: 'text'; text: string }
    /** Read only when the link is made. */
    | { kind: 'files'; size: number; read(signal: AbortSignal): Promise<File[]> };
}

/** The part of the window an app is shown in. */
export interface Pane {
  router: Router;
  /** False while the person works in the other app next to it. */
  active: Store<boolean>;
  contains(target: EventTarget | null): boolean;
  /** Whether pages without the usual frame bring the `main` landmark themselves. */
  main: boolean;
  /** Missing where links cannot be made. */
  share?: (item: Shareable) => void;
}

/** The whole window, for programs with a single app. */
const WHOLE: Pane = {
  router: mainRouter,
  active: new Store(true),
  contains: () => true,
  main: true,
};

export const PaneContext = createContext<Pane>(WHOLE);

export const usePane = (): Pane => useContext(PaneContext);

export const useNavigate = (): Router['navigate'] => usePane().router.navigate;

/** Keys that work wherever the focus is, but only for the app that is being used. */
export function useKeys(press: (event: KeyboardEvent) => void): void {
  const { active } = usePane();
  const latest = useRef(press);
  latest.current = press;
  // Before the page is painted, or a key pressed right after that would be lost.
  useLayoutEffect(() => {
    const listen = (event: KeyboardEvent) => {
      if (active.value && !document.querySelector('dialog[open]')) latest.current(event);
    };
    addEventListener('keydown', listen);
    return () => removeEventListener('keydown', listen);
  }, [active]);
}

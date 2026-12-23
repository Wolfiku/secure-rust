import { useEffect, useState } from 'preact/hooks';

/** Smallest thing that lets components follow a value living outside of them. */
export class Store<T> {
  private listeners = new Set<() => void>();

  constructor(private current: T) {}

  get value(): T {
    return this.current;
  }

  set(next: T): void {
    if (Object.is(next, this.current)) return;
    this.current = next;
    for (const listener of [...this.listeners]) listener();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}

export function useStore<T>(store: Store<T>): T {
  const [, redraw] = useState({});
  useEffect(() => {
    let seen = store.value;
    const check = () => {
      if (Object.is(seen, store.value)) return;
      seen = store.value;
      redraw({});
    };
    const stop = store.subscribe(check);
    // The value may have changed between drawing and this effect.
    redraw({});
    return stop;
  }, [store]);
  return store.value;
}

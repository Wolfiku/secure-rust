import { messageFor, navigate } from '@sr/client';
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { useShell } from './app';

export interface BrandInfo {
  name: string;
  /** Outline of the logo with its keyhole cut out. */
  logo: string;
}

/** For pages that open without the shell, everything else uses `Brand`. */
export function BrandMark({ name, logo, size = 26 }: BrandInfo & { size?: number }) {
  return (
    <div class="brand">
      <svg class="logo" width={size} height={size} viewBox="0 0 28 28" aria-hidden="true">
        <path fill-rule="evenodd" d={logo} />
      </svg>
      <span>Secure Rust {name}</span>
    </div>
  );
}

export function Brand({ size = 26 }: { size?: number }) {
  const { app } = useShell();
  return <BrandMark name={app.name} logo={app.logo} size={size} />;
}

/** Stays inside the app and still works with a middle click or a keyboard. */
export function Link({
  to,
  children,
  ...rest
}: {
  to: string;
  children: ComponentChildren;
  class?: string;
  'aria-current'?: 'page' | undefined;
  'aria-label'?: string;
}) {
  return (
    <a
      {...rest}
      href={to}
      onClick={(event) => {
        if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
          return;
        event.preventDefault();
        navigate(to);
      }}
    >
      {children}
    </a>
  );
}

/** Runs one action at a time and keeps its error as readable text. */
export function useAction(describe: (error: unknown) => string = messageFor) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const run = async (action: () => Promise<unknown>): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (problem) {
      if (alive.current) setError(describe(problem));
    } finally {
      if (alive.current) setBusy(false);
    }
  };
  return { busy, error, setError, run };
}

export function useTitle(title: string): void {
  const { app } = useShell();
  useEffect(() => {
    document.title = title ? `${title} – Secure Rust ${app.name}` : `Secure Rust ${app.name}`;
  }, [title, app.name]);
}

export function Section({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: ComponentChildren;
  children: ComponentChildren;
}) {
  return (
    <section class="section">
      <div class="section-head">
        <h2 class="h2">{title}</h2>
        {hint && <p class="muted">{hint}</p>}
      </div>
      <div class="section-body">{children}</div>
    </section>
  );
}

export function Row({
  title,
  detail,
  children,
}: {
  title: ComponentChildren;
  detail?: ComponentChildren;
  children?: ComponentChildren;
}) {
  return (
    <div class="row">
      <div class="row-text">
        <span class="row-title">{title}</span>
        {detail && <span class="small">{detail}</span>}
      </div>
      {children}
    </div>
  );
}

const PASSWORD_MIN = 12;

/** Returns what is wrong with a new password, or null. */
export function passwordProblem(password: string, name = ''): string | null {
  if ([...password].length < PASSWORD_MIN)
    return `Das Passwort braucht mindestens ${PASSWORD_MIN} Zeichen.`;
  if (new Set(password).size < 5) return 'Das Passwort wiederholt nur wenige Zeichen.';
  if (name.length > 2 && password.toLowerCase().replaceAll(name.toLowerCase(), '').length < 6) {
    return 'Das Passwort darf nicht nur aus deinem Namen bestehen.';
  }
  return null;
}

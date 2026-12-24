import { messageFor, useStore } from '@sr/client';
import { t } from '@sr/text';
import { Logo, type LogoName } from '@sr/ui';
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { useShell } from './app';
import { usePane } from './pane';

export interface BrandInfo {
  name: string;
  logo: LogoName;
}

/** For pages that open without the shell, everything else uses `Brand`. */
export function BrandMark({ name, logo, size = 26 }: BrandInfo & { size?: number }) {
  return (
    <div class="brand">
      <Logo name={logo} size={size} />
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
  draggable?: boolean;
  'aria-current'?: 'page' | undefined;
  'aria-label'?: string;
}) {
  const { router } = usePane();
  return (
    <a
      {...rest}
      href={router.href(to)}
      onClick={(event) => {
        if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
          return;
        event.preventDefault();
        router.navigate(to);
      }}
    >
      {children}
    </a>
  );
}

/** The main part of a page that brings its own bar. */
export function Main({ class: name, children }: { class: string; children: ComponentChildren }) {
  return usePane().main ? <main class={name}>{children}</main> : <div class={name}>{children}</div>;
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
  const active = useStore(usePane().active);
  useEffect(() => {
    if (!active) return;
    document.title = title ? `${title} – Secure Rust ${app.name}` : `Secure Rust ${app.name}`;
  }, [title, app.name, active]);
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
    return t('Das Passwort braucht mindestens {0} Zeichen.', PASSWORD_MIN);
  if (new Set(password).size < 5) return t('Das Passwort wiederholt nur wenige Zeichen.');
  if (name.length > 2 && password.toLowerCase().replaceAll(name.toLowerCase(), '').length < 6) {
    return t('Das Passwort darf nicht nur aus deinem Namen bestehen.');
  }
  return null;
}

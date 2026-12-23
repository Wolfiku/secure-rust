import type { Session } from '@sr/client';
import type { IconName } from '@sr/ui';
import type { ComponentChildren } from 'preact';
import { createContext } from 'preact';
import { useContext } from 'preact/hooks';

export interface NavItem {
  path: string;
  label: string;
  icon: IconName;
  /** Further paths that belong to this entry. */
  owns?: string[];
}

/** Everything in the shared pages that differs from program to program. */
export interface AppDefinition {
  short: string;
  name: string;
  /** Outline of the logo with its keyhole cut out. */
  logo: string;
  nav: NavItem[];
  /** Counted per user in the administration. */
  modules: { id: string; label: string; one: string; many: string }[];
  texts: {
    headline: string;
    intro: string;
    forgot: string;
    recoverIntro: string;
    /** "Ohne Passwort und ohne diesen Schlüssel ..." */
    recoveryLoss: string;
    continue: string;
    passwordHint: string;
    dataHint: string;
    exportLabel: string;
    adminHint: string;
    deleteHint: string;
  };
  view(path: string): ComponentChildren;
  /** Pages that bring their own bar instead of the main navigation. */
  bare?(path: string): boolean;
  exportAll(progress: (done: number, total: number) => void): Promise<string>;
  importFiles(files: File[]): Promise<string>;
  importAccept: string;
}

export interface Shell {
  app: AppDefinition;
  session: Session;
}

export const ShellContext = createContext<Shell | null>(null);

export function useShell(): Shell {
  const shell = useContext(ShellContext);
  if (!shell) throw new Error('missing shell');
  return shell;
}

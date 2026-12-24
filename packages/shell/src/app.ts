import type { Session } from '@sr/client';
import type { IconName, LogoName } from '@sr/ui';
import type { ComponentChildren, ComponentType } from 'preact';
import { createContext } from 'preact';
import { useContext } from 'preact/hooks';
import type { BrandInfo } from './parts';

export interface NavItem {
  path: string;
  label: string;
  icon: IconName;
  /** Further paths that belong to this entry. */
  owns?: string[];
}

/** One of the four apps, alone or as a part of Tools. */
export interface ModuleInfo {
  id: Exclude<LogoName, 'start' | 'tools'>;
  name: string;
  about: string;
  /** What is counted per user in the administration. */
  label: string;
  /** With "{0}" for the number, translated by `count`. */
  one: string;
  many: string;
}

/** Everything in the shared pages that differs from program to program. */
export interface AppDefinition extends BrandInfo {
  short: string;
  nav: NavItem[];
  /** Shown before the app opens in place of encrypted text, a picture by its address. */
  art?: { login: ComponentChildren; locked?: string };
  modules: ModuleInfo[];
  texts: {
    headline: string;
    intro: string;
    /** Stands before the link to the page with the recovery key. */
    forgotLead?: string;
    forgot: string;
    recoverIntro: string;
    /** "Ohne Passwort und ohne diesen Schlüssel ..." */
    recoveryLoss: string;
    continue: string;
    passwordHint: string;
    lockHint?: string;
    dataHint: string;
    exportLabel?: string;
    adminHint: string;
    deleteHint: string;
  };
  view(path: string): ComponentChildren;
  /** Takes the place of the usual frame. */
  frame?: ComponentType<{ path: string; children: ComponentChildren }>;
  /** Pages that bring their own bar instead of the main navigation. */
  bare?(path: string): boolean;
  /** Left out by apps that keep nothing worth taking along. */
  data?: {
    exportAll(progress: (done: number, total: number) => void): Promise<string>;
    /** `target` is the chosen one of `importTargets`. */
    importFiles(files: File[], target?: string): Promise<string>;
    importAccept: string;
    /** Value, name and explanation. Asked for before the files if there are any. */
    importTargets?(): [string, string, string][];
  };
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

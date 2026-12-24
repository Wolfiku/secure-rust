import { api } from '@sr/client';
import { t } from '@sr/text';
import { toast } from '@sr/ui';
import { useEffect, useRef, useState } from 'preact/hooks';
import { useAction } from './parts';

export interface Settings {
  registration: 'invite' | 'open' | 'closed';
  loginAttempts: number;
  quota: number | null;
  backupSchedule: 'daily' | 'weekly' | 'off';
  backupKeep: number;
  disabledModules: string[];
  shareMaxSize: number;
  shareMaxDays: number;
  shareRequireLimit: boolean;
  fileVersionDays: number;
  updateCheck: boolean;
  [key: string]: unknown;
}

export interface ServerEvent {
  at: number;
  kind: string;
  subject: string | null;
  amount: number | null;
}

export interface Status {
  version: string;
  startedAt: number;
  database: number;
  free: number;
  counts: Record<string, number>;
  sizes: Record<string, number>;
  lastCleanup: { at: number; removed: number } | null;
  /** Null if this build does not know where releases come from. */
  updates: { command: string; checkedAt: number | null; latest: string | null } | null;
  backup: {
    last: { at: number; size: number } | null;
    running: boolean;
    dir: string;
    sameDisk: boolean;
    command: string;
  };
  events: ServerEvent[];
}

/** State and settings of the server for the pages of the administration. */
export function useServer() {
  const [status, setStatus] = useState<Status | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const { busy, error, setError, run } = useAction();
  const wanted = useRef<Settings | null>(null);
  const saving = useRef<Promise<void>>(Promise.resolve());
  const load = async () => {
    await saving.current.catch(() => {});
    const [now, stored] = await Promise.all([
      api.get<Status>('/admin/status'),
      api.get<Settings>('/admin/settings'),
    ]);
    setStatus(now);
    wanted.current = stored;
    setSettings(stored);
  };
  useEffect(() => void run(load), []);
  // The server takes all settings at once. Sent side by side, an older state could win.
  const change = (part: Partial<Settings>, then: () => void = () => {}) => {
    if (!wanted.current) return;
    const next = { ...wanted.current, ...part };
    wanted.current = next;
    setSettings(next);
    const mine = saving.current.catch(() => {}).then(() => api.post('/admin/settings', next));
    saving.current = mine;
    mine.then(
      () => {
        then();
        if (saving.current !== mine) return;
        setError(null);
        toast(t('Gespeichert'));
      },
      (problem: unknown) => {
        // Shows what really applies again.
        void run(async () => {
          await load();
          throw problem;
        });
      },
    );
  };
  return { status, settings, busy, error, setError, load, change };
}

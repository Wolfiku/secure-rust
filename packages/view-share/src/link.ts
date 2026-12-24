import { lowerDay, when } from '@sr/client/format';
import { fromBase64Url, fromHex, toBase64Url, toHex } from '@sr/crypto';
import { count, t } from '@sr/text';

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

/** What the sender keeps about a link, encrypted in the own account. */
export interface LinkMeta {
  v: 1;
  type: 'link';
  share: string;
  secret: string;
  name: string;
  kind: 'text' | 'files';
  files: number;
  password: boolean;
}

/** What the server knows about it. */
export interface Row {
  id: string;
  state: 'open' | 'ready' | 'closed';
  reason: 'opened' | 'expired' | 'withdrawn' | null;
  opens: number;
  maxOpens: number | null;
  createdAt: number;
  expiresAt: number;
}

export type Ending = 'opened' | 'expired' | 'withdrawn' | 'unfinished' | 'gone';

export interface Link {
  share: string;
  /** Null when the sender's note about it is missing. The link itself is lost then, too. */
  entry: string | null;
  meta: LinkMeta | null;
  row: Row | null;
  /** Null while it can be opened. */
  ending: Ending | null;
  createdAt: number;
}

/** An upload running on another device is no abandoned one. */
const RUNNING = HOUR;

export function combine(
  entries: { id: string; createdAt: number; value: LinkMeta | null }[],
  rows: Row[],
  now: number,
): Link[] {
  const open = new Map(rows.map((row) => [row.id, row]));
  const links: Link[] = [];
  const ending = (row: Row | null): Ending | null => {
    if (!row) return 'gone';
    if (row.state === 'open') return 'unfinished';
    if (row.state === 'closed') return row.reason ?? 'expired';
    return row.expiresAt <= now ? 'expired' : null;
  };
  for (const { id, createdAt, value } of entries) {
    if (value?.type !== 'link') continue;
    const row = open.get(value.share) ?? null;
    open.delete(value.share);
    if (row?.state !== 'ready' && row?.state !== 'closed' && now - createdAt < RUNNING) continue;
    links.push({
      share: value.share,
      entry: id,
      meta: value,
      row,
      ending: ending(row),
      createdAt: row?.createdAt ?? createdAt,
    });
  }
  for (const row of open.values()) {
    if (row.state === 'open' && now - row.createdAt < RUNNING) continue;
    links.push({
      share: row.id,
      entry: null,
      meta: null,
      row,
      ending: ending(row),
      createdAt: row.createdAt,
    });
  }
  return links.sort((a, b) => b.createdAt - a.createdAt);
}

export const address = (share: string): string =>
  `${location.origin}/s/${toBase64Url(fromHex(share))}`;

/** The id behind `/s/`, or null if this is no link of ours. */
export function shareFromPath(path: string): string | null {
  const text = /^\/s\/([\w-]{22})\/?$/.exec(path)?.[1];
  if (!text) return null;
  try {
    const id = toHex(fromBase64Url(text));
    return id.length === 32 ? id : null;
  } catch {
    return null;
  }
}

const spanWith = (time: number, days: string): string => {
  if (time < MINUTE) return t('weniger als 1 Minute');
  if (time < HOUR) return count(Math.floor(time / MINUTE), '{0} Minute', '{0} Minuten');
  if (time < DAY) return count(Math.floor(time / HOUR), '{0} Stunde', '{0} Stunden');
  return count(Math.floor(time / DAY), '{0} Tag', days);
};

/** Follows "nach" and "in". */
export const span = (time: number): string => spanWith(time, '{0} Tagen');

/** Follows "noch". */
export const left = (time: number): string => spanWith(time, '{0} Tage');

const ORDINALS: Record<number, string> = {
  1: t('ersten'),
  2: t('zweiten'),
  3: t('dritten'),
  4: t('vierten'),
  5: t('fünften'),
};

export function summary(maxOpens: number | null, lifetime: number): string {
  if (maxOpens === null) {
    return t(
      'Der Link funktioniert beliebig oft. Der Inhalt wird gelöscht nach {0}.',
      span(lifetime),
    );
  }
  const which = ORDINALS[maxOpens] ?? t('{0}.', maxOpens);
  return t(
    'Nach dem {0} Öffnen wird der Inhalt gelöscht, spätestens nach {1}.',
    which,
    span(lifetime),
  );
}

export const openedText = ({ opens, maxOpens }: Row): string =>
  maxOpens === null ? t('{0}, beliebig oft', opens) : t('{0} von {1}', opens, maxOpens);

export const contentText = (meta: LinkMeta | null): string => {
  if (!meta) return t('Unbekannt');
  if (meta.kind === 'text') return t('Text');
  return meta.files === 1 ? t('1 Datei') : t('{0} Dateien', meta.files);
};

export const ENDINGS: Record<Ending, string> = {
  opened: t('Nach dem Öffnen gelöscht'),
  expired: t('Zeit abgelaufen'),
  withdrawn: t('Von dir gelöscht'),
  unfinished: t('Nicht fertig hochgeladen'),
  gone: t('Nicht mehr auf dem Server'),
};

/** How a link stands, in one line. */
export function standing({ ending, row }: Link, now = Date.now()): string {
  if (!ending && row)
    return t('Noch {0}, geöffnet {1}', left(row.expiresAt - now), openedText(row));
  if (ending !== 'expired' || !row) return ENDINGS[ending ?? 'gone'];
  const day = when(row.expiresAt, { now });
  return /^\d/.test(day) ? t('Abgelaufen am {0}', day) : t('Abgelaufen {0}', lowerDay(day));
}

/** Choices for how often a link can be opened, 0 stands for any number. */
export const openings = (requireLimit: boolean): [number, string][] => [
  [1, t('Einmal')],
  [5, t('5-mal')],
  ...(requireLimit ? [] : [[0, t('Beliebig oft')] as [number, string]]),
];

export function lifetimes(maxDays: number): number[] {
  const longest = maxDays * DAY;
  const choices = [HOUR, DAY, 7 * DAY, 30 * DAY].filter((time) => time <= longest);
  return choices.includes(longest) ? choices : [...choices, longest];
}

/** Tells a recipient how much is left after this opening. */
export function remaining(
  { opens, maxOpens, expiresAt }: Pick<Row, 'opens' | 'maxOpens' | 'expiresAt'>,
  now: number,
): string {
  const end = t('verfällt in {0}', span(expiresAt - now));
  if (maxOpens === null) return t('Der Link funktioniert weiter und {0}.', end);
  return t('Der Link lässt sich noch {0}-mal öffnen und {1}.', maxOpens - opens, end);
}

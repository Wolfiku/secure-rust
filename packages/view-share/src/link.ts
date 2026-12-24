import { lowerDay, when } from '@sr/client/format';
import { fromBase64Url, fromHex, toBase64Url, toHex } from '@sr/crypto';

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

/** Follows "nach" and "in". */
export function span(time: number): string {
  if (time < MINUTE) return 'weniger als 1 Minute';
  const [amount, one, many] =
    time < HOUR
      ? ([time / MINUTE, 'Minute', 'Minuten'] as const)
      : time < DAY
        ? ([time / HOUR, 'Stunde', 'Stunden'] as const)
        : ([time / DAY, 'Tag', 'Tagen'] as const);
  const whole = Math.floor(amount);
  return `${whole} ${whole === 1 ? one : many}`;
}

/** Follows "noch". */
export const left = (time: number): string => span(time).replace(/Tagen$/, 'Tage');

const ORDINALS: Record<number, string> = {
  1: 'ersten',
  2: 'zweiten',
  3: 'dritten',
  4: 'vierten',
  5: 'fünften',
};

export function summary(maxOpens: number | null, lifetime: number): string {
  if (maxOpens === null) {
    return `Der Link funktioniert beliebig oft. Der Inhalt wird gelöscht nach ${span(lifetime)}.`;
  }
  const which = ORDINALS[maxOpens] ?? `${maxOpens}.`;
  return `Nach dem ${which} Öffnen wird der Inhalt gelöscht, spätestens nach ${span(lifetime)}.`;
}

export const openedText = ({ opens, maxOpens }: Row): string =>
  maxOpens === null ? `${opens}, beliebig oft` : `${opens} von ${maxOpens}`;

export const contentText = (meta: LinkMeta | null): string => {
  if (!meta) return 'Unbekannt';
  if (meta.kind === 'text') return 'Text';
  return meta.files === 1 ? '1 Datei' : `${meta.files} Dateien`;
};

export const ENDINGS: Record<Ending, string> = {
  opened: 'Nach dem Öffnen gelöscht',
  expired: 'Zeit abgelaufen',
  withdrawn: 'Von dir gelöscht',
  unfinished: 'Nicht fertig hochgeladen',
  gone: 'Nicht mehr auf dem Server',
};

/** How a link stands, in one line. */
export function standing({ ending, row }: Link, now = Date.now()): string {
  if (!ending && row) return `Noch ${left(row.expiresAt - now)}, geöffnet ${openedText(row)}`;
  if (ending !== 'expired' || !row) return ENDINGS[ending ?? 'gone'];
  const day = when(row.expiresAt, { now });
  return /^\d/.test(day) ? `Abgelaufen am ${day}` : `Abgelaufen ${lowerDay(day)}`;
}

/** Choices for how often a link can be opened, 0 stands for any number. */
export const openings = (requireLimit: boolean): [number, string][] => [
  [1, 'Einmal'],
  [5, '5-mal'],
  ...(requireLimit ? [] : [[0, 'Beliebig oft'] as [number, string]]),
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
  const end = `verfällt in ${span(expiresAt - now)}`;
  if (maxOpens === null) return `Der Link funktioniert weiter und ${end}.`;
  return `Der Link lässt sich noch ${maxOpens - opens}-mal öffnen und ${end}.`;
}

import { count, locale, number, t } from '@sr/text';

export { count, number };

const DAY = 86_400_000;
const time = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' });
const day = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long' });
const fullDay = new Intl.DateTimeFormat(locale, {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});
const rounded = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
const oneDigit = new Intl.NumberFormat(locale, {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

const startOfDay = (at: number): number => new Date(at).setHours(0, 0, 0, 0);

/** Rounded, because days are 23 or 25 hours long twice a year. */
export const daysAgo = (at: number, now = Date.now()): number =>
  Math.round((startOfDay(now) - startOfDay(at)) / DAY);

/** "Heute, 14:52", "Gestern, 19:10", "21. Dezember". */
export function when(at: number, { exact = false, now = Date.now() } = {}): string {
  const clock = time.format(at);
  const days = daysAgo(at, now);
  if (days === 0) return t('Heute, {0}', clock);
  if (days === 1) return t('Gestern, {0}', clock);
  if (days === -1) return t('Morgen, {0}', clock);
  const sameYear = new Date(at).getFullYear() === new Date(now).getFullYear();
  const date = (sameYear ? day : fullDay).format(at);
  return exact ? `${date}, ${clock}` : date;
}

/** "Heute" and "Gestern" are lower case in the middle of a sentence. Dates start with a number. */
export const lowerDay = (text: string): string => text.charAt(0).toLowerCase() + text.slice(1);

export function bytes(size: number): string {
  if (size < 999_500) return `${Math.ceil(size / 1000)} KB`;
  if (size < 9_950_000) return `${oneDigit.format(size / 1_000_000)} MB`;
  if (size < 999_500_000) return `${Math.round(size / 1_000_000)} MB`;
  const giga = size / 1_000_000_000;
  return `${giga < 10 ? rounded.format(giga) : number(Math.round(giga))} GB`;
}

/** Follows "seit", therefore the dative. */
export function since(at: number, now = Date.now()): string {
  const minutes = Math.floor((now - at) / 60_000);
  if (minutes < 1) return t('wenigen Sekunden');
  if (minutes < 60) return count(minutes, '{0} Minute', '{0} Minuten');
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return count(hours, '{0} Stunde', '{0} Stunden');
  return count(Math.floor(hours / 24), '{0} Tag', '{0} Tagen');
}

export function duration(minutes: number): string {
  if (minutes < 60) return count(minutes, '{0} Minute', '{0} Minuten');
  return count(Math.round(minutes / 60), '{0} Stunde', '{0} Stunden');
}

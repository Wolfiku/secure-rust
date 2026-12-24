const DAY = 86_400_000;
const time = new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit' });
const day = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'long' });
const fullDay = new Intl.DateTimeFormat('de-DE', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});
const number = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 });
const oneDigit = new Intl.NumberFormat('de-DE', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

const startOfDay = (at: number): number => new Date(at).setHours(0, 0, 0, 0);

/** "Heute, 14:52", "Gestern, 19:10", "21. Dezember". */
export function when(at: number, { exact = false, now = Date.now() } = {}): string {
  const clock = time.format(at);
  // Rounded, because days are 23 or 25 hours long twice a year.
  const days = Math.round((startOfDay(now) - startOfDay(at)) / DAY);
  if (days === 0) return `Heute, ${clock}`;
  if (days === 1) return `Gestern, ${clock}`;
  if (days === -1) return `Morgen, ${clock}`;
  const sameYear = new Date(at).getFullYear() === new Date(now).getFullYear();
  const date = (sameYear ? day : fullDay).format(at);
  return exact ? `${date}, ${clock}` : date;
}

/** "Heute" and "Gestern" are lower case in the middle of a sentence. */
export const lowerDay = (text: string): string =>
  text.replace(/^(Heute|Gestern|Morgen)/, (word) => word.toLowerCase());

export function bytes(size: number): string {
  if (size < 999_500) return `${Math.ceil(size / 1000)} KB`;
  if (size < 9_950_000) return `${oneDigit.format(size / 1_000_000)} MB`;
  if (size < 999_500_000) return `${Math.round(size / 1_000_000)} MB`;
  const giga = size / 1_000_000_000;
  return `${giga < 10 ? number.format(giga) : Math.round(giga).toLocaleString('de-DE')} GB`;
}

export function count(amount: number, one: string, many: string): string {
  return `${amount.toLocaleString('de-DE')} ${amount === 1 ? one : many}`;
}

/** Follows "seit", therefore the dative. */
export function since(at: number, now = Date.now()): string {
  const minutes = Math.floor((now - at) / 60_000);
  if (minutes < 1) return 'wenigen Sekunden';
  if (minutes < 60) return minutes === 1 ? '1 Minute' : `${minutes} Minuten`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return hours === 1 ? '1 Stunde' : `${hours} Stunden`;
  const days = Math.floor(hours / 24);
  return days === 1 ? '1 Tag' : `${days} Tagen`;
}

export function duration(minutes: number): string {
  if (minutes < 60) return minutes === 1 ? '1 Minute' : `${minutes} Minuten`;
  const hours = Math.round(minutes / 60);
  return hours === 1 ? '1 Stunde' : `${hours} Stunden`;
}

import { t } from '@sr/text';

/** Offers content to the browser as a download. */
export function saveFile(name: string, content: BlobPart, type: string): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  // Safari needs the address for a moment longer.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Names that work on every system, without characters that Windows refuses. */
export function safeName(name: string, fallback: string): string {
  const cleaned = name
    .normalize('NFC')
    .replace(/[<>:"/\\|?*\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[. ]+/, '')
    .slice(0, 100)
    .replace(/[. ]+$/, '');
  if (!cleaned) return fallback;
  return /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(cleaned) ? `${cleaned}_` : cleaned;
}

/** Keeps the ending of names that somebody else has chosen. */
export function fileName(name: string, fallback = t('datei')): string {
  const ending = /\.[\p{L}\p{N}_-]{1,12}$/u.exec(name)?.[0] ?? '';
  return safeName(name.slice(0, name.length - ending.length), fallback) + ending;
}

/** Adds a number until the name is free. Compared without case, like Windows and macOS do. */
export function uniqueName(name: string, taken: Set<string>): string {
  let result = name;
  for (let n = 2; taken.has(result.toLowerCase()); n++) result = `${name} (${n})`;
  taken.add(result.toLowerCase());
  return result;
}

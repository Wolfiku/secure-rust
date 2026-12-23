export type Kind =
  | { name: 'image' | 'audio' | 'video'; type: string }
  | { name: 'pdf' | 'markdown' | 'text' }
  /** Small and of unknown type, may be text. */
  | { name: 'probe' }
  | { name: 'none'; reason: 'type' | 'size' };

/** The browser gets one of these types and never one from the file, so that nothing in it can be
 *  taken for a page with code. SVG and HTML are shown as text for the same reason. */
const MEDIA: Record<string, [name: 'image' | 'audio' | 'video', type: string]> = {
  png: ['image', 'image/png'],
  jpg: ['image', 'image/jpeg'],
  jpeg: ['image', 'image/jpeg'],
  webp: ['image', 'image/webp'],
  gif: ['image', 'image/gif'],
  avif: ['image', 'image/avif'],
  bmp: ['image', 'image/bmp'],
  heic: ['image', 'image/heic'],
  heif: ['image', 'image/heif'],
  mp3: ['audio', 'audio/mpeg'],
  m4a: ['audio', 'audio/mp4'],
  aac: ['audio', 'audio/aac'],
  ogg: ['audio', 'audio/ogg'],
  oga: ['audio', 'audio/ogg'],
  opus: ['audio', 'audio/ogg'],
  wav: ['audio', 'audio/wav'],
  flac: ['audio', 'audio/flac'],
  mp4: ['video', 'video/mp4'],
  m4v: ['video', 'video/mp4'],
  mov: ['video', 'video/mp4'],
  webm: ['video', 'video/webm'],
  ogv: ['video', 'video/ogg'],
};

const TEXT = new Set(
  (
    'txt text log csv tsv json jsonl xml yaml yml toml ini cfg conf env properties html htm svg css scss ' +
    'js mjs cjs ts tsx jsx vue svelte py rb php java kt kts c h cpp hpp cc cs go rs swift sh bash zsh fish ' +
    'ps1 bat cmd sql lua pl r tex bib srt vtt diff patch gradle cmake dockerfile makefile gitignore ics vcf'
  ).split(' '),
);

const IMAGE_LIMIT = 100_000_000;
const PDF_LIMIT = 200_000_000;
/** It has to lie in memory as a whole. */
const MEDIA_LIMIT = 300_000_000;
const PROBE_LIMIT = 1_000_000;

export function kindOf(name: string, size: number): Kind {
  const ending = name.toLowerCase().split('.').at(-1) ?? '';
  const tooLarge: Kind = { name: 'none', reason: 'size' };
  if (size === 0) return { name: 'text' };
  const media = MEDIA[ending];
  if (media) {
    const [kind, type] = media;
    return size > (kind === 'image' ? IMAGE_LIMIT : MEDIA_LIMIT) ? tooLarge : { name: kind, type };
  }
  if (ending === 'pdf') return size > PDF_LIMIT ? tooLarge : { name: 'pdf' };
  if (ending === 'md' || ending === 'markdown') return { name: 'markdown' };
  if (TEXT.has(ending)) return { name: 'text' };
  return size <= PROBE_LIMIT ? { name: 'probe' } : { name: 'none', reason: 'type' };
}

/** More text only makes the page slow. */
export const TEXT_LIMIT = 500_000;

/** Text of the first part of a file, or null if it is no text. */
export function readText(data: Uint8Array, complete: boolean): string | null {
  const part = data.subarray(0, TEXT_LIMIT);
  const cut = !complete || data.length > TEXT_LIMIT;
  const [a, b] = part;
  if ((a === 0xff && b === 0xfe) || (a === 0xfe && b === 0xff)) {
    return new TextDecoder(a === 0xff ? 'utf-16le' : 'utf-16be').decode(part, { stream: cut });
  }
  if (part.includes(0)) return null;
  try {
    // `stream` forgives a character that was cut in two at the end.
    return new TextDecoder('utf-8', { fatal: true }).decode(part, { stream: cut });
  } catch {
    // Older Windows programs. Control characters in there mean that it is something else.
    const text = new TextDecoder('windows-1252').decode(part);
    return /[\u0001-\u0008\u000e-\u001a\u001c-\u001f\u0081\u008d\u008f\u0090\u009d]/.test(text)
      ? null
      : text;
  }
}

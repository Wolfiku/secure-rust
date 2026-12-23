/** Reads and cleans what cameras write into pictures. Everything is changed in place without
 *  moving a byte, so the picture itself stays exactly the same in every format. */

export type Format = 'jpeg' | 'png' | 'webp' | 'gif' | 'heic' | 'avif';

export const MIME: Record<Format, string> = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  heic: 'image/heic',
  avif: 'image/avif',
};

export const EXTENSION: Record<Format, string> = {
  jpeg: 'jpg',
  png: 'png',
  webp: 'webp',
  gif: 'gif',
  heic: 'heic',
  avif: 'avif',
};

type Bytes = Uint8Array<ArrayBuffer>;

const ascii = (data: Uint8Array, start: number, length: number): string =>
  String.fromCharCode(...data.subarray(start, start + length));

/** By content, because names and types given by the system can be wrong. */
export function detect(data: Uint8Array): Format | null {
  if (data.length < 16) return null;
  if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'jpeg';
  if (ascii(data, 0, 8) === '\x89PNG\r\n\x1a\n') return 'png';
  if (ascii(data, 0, 4) === 'RIFF' && ascii(data, 8, 4) === 'WEBP') return 'webp';
  if (/^GIF8[79]a/.test(ascii(data, 0, 6))) return 'gif';
  if (ascii(data, 4, 4) === 'ftyp') {
    const size = new DataView(data.buffer, data.byteOffset).getUint32(0);
    const brands = ascii(data, 8, Math.min(size, 64, data.length) - 8);
    if (/avi[fs]/.test(brands)) return 'avif';
    if (/hei[cxms]|hev[cx]|mif1|msf1/.test(brands)) return 'heic';
  }
  return null;
}

interface Directory {
  /** Offset of the number of entries. */
  at: number;
  count: number;
}

/** The part of TIFF that Exif uses. Offsets count from the start of its header. */
class Tiff {
  private view: DataView;
  private little: boolean;

  constructor(
    private data: Bytes,
    readonly start: number,
  ) {
    this.view = new DataView(data.buffer, data.byteOffset + start, data.length - start);
    this.little = data[start] === 0x49;
  }

  private u16 = (at: number): number => this.view.getUint16(at, this.little);
  private u32 = (at: number): number => this.view.getUint32(at, this.little);

  private directory(at: number): Directory | null {
    if (at < 8 || at + 2 > this.view.byteLength) return null;
    const count = this.u16(at);
    return count > 0 && count < 1000 && at + 2 + count * 12 <= this.view.byteLength
      ? { at, count }
      : null;
  }

  private first(): Directory | null {
    return this.view.byteLength < 14 ? null : this.directory(this.u32(4));
  }

  private find({ at, count }: Directory, tag: number): number | null {
    for (let n = 0; n < count; n++) {
      const entry = at + 2 + n * 12;
      if (this.u16(entry) === tag) return entry;
    }
    return null;
  }

  private child(parent: Directory, tag: number): Directory | null {
    const entry = this.find(parent, tag);
    return entry === null ? null : this.directory(this.u32(entry + 8));
  }

  date(): string | null {
    const first = this.first();
    if (!first) return null;
    const exif = this.child(first, 0x8769);
    const entry = (exif && this.find(exif, 0x9003)) ?? this.find(first, 0x0132);
    if (entry === null || this.u32(entry + 4) < 19) return null;
    const at = this.u32(entry + 8);
    if (at + 19 > this.view.byteLength) return null;
    const text = ascii(this.data, this.start + at, 19);
    const parts = /^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d):(\d\d)$/.exec(text);
    if (!parts) return null;
    const date = `${parts[1]}-${parts[2]}-${parts[3]}T${parts[4]}:${parts[5]}:${parts[6]}`;
    return Number(parts[1]) >= 1826 && !Number.isNaN(Date.parse(`${date}Z`)) ? date : null;
  }

  hasLocation(): boolean {
    const first = this.first();
    return !!first && this.find(first, 0x8825) !== null;
  }

  /** Empties the directory with the coordinates and takes its entry out of the list. */
  dropLocation(): boolean {
    const first = this.first();
    const entry = first && this.find(first, 0x8825);
    if (!first || entry === null) return false;
    const gps = this.directory(this.u32(entry + 8));
    if (gps) {
      const sizes = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8];
      for (let n = 0; n < gps.count; n++) {
        const item = gps.at + 2 + n * 12;
        const length = (sizes[this.u16(item + 2)] ?? 1) * this.u32(item + 4);
        const at = this.u32(item + 8);
        if (length > 4 && at + length <= this.view.byteLength) this.clear(at, length);
      }
      this.clear(gps.at, 2 + gps.count * 12);
    }
    // The following entries and the address of the next directory move up.
    const end = first.at + 2 + first.count * 12 + 4;
    const bytes = this.data.subarray(this.start, this.start + Math.min(end, this.view.byteLength));
    bytes.copyWithin(entry, entry + 12);
    bytes.fill(0, bytes.length - 12);
    this.view.setUint16(first.at, first.count - 1, this.little);
    return true;
  }

  private clear(at: number, length: number): void {
    this.data.fill(0, this.start + at, this.start + at + length);
  }
}

function* occurrences(data: Uint8Array, pattern: number[]): Generator<number> {
  const [first, ...rest] = pattern;
  for (let at = data.indexOf(first!); at >= 0; at = data.indexOf(first!, at + 1)) {
    if (rest.every((byte, n) => data[at + 1 + n] === byte)) yield at;
  }
}

const HEADERS = [
  [0x49, 0x49, 0x2a, 0, 8, 0, 0, 0],
  [0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8],
];

/** Every container stores Exif as the same block that starts with a distinctive header. Searching
 *  for it also finds the ones in embedded previews and in pictures attached at the end. */
function* tiffs(data: Bytes): Generator<Tiff> {
  for (const header of HEADERS) {
    for (const at of occurrences(data, header)) yield new Tiff(data, at);
  }
}

const bytesOf = (text: string): number[] => Array.from(text, (c) => c.charCodeAt(0));
const XMP_START = bytesOf('<x:xmpmeta');
const XMP_END = bytesOf('</x:xmpmeta>');
const COMPRESSED_XMP = bytesOf('XML:com.adobe.xmp\0\x01');
/** Coordinates of a video that phones attach to a picture. */
const VIDEO_PLACE = [0xa9, 0x78, 0x79, 0x7a];

const latin = new TextDecoder('latin1');

function* xmps(data: Uint8Array): Generator<[number, string]> {
  for (const start of occurrences(data, XMP_START)) {
    const rest = data.subarray(start);
    const length = occurrences(rest, XMP_END).next();
    // One byte per character, so positions in the text are positions in the file.
    if (!length.done) yield [start, latin.decode(rest.subarray(0, length.value))];
  }
}

const XMP_PLACE =
  /(?:GPS\w+|LocationCreated|LocationShown)(?:\s*=\s*(?:"([^"]*)"|'([^']*)')|[^<>/]*>([\s\S]*?)<\/\w+:(?:GPS\w+|LocationCreated|LocationShown)>)/g;

/** Overwrites values, not markup, so that the text stays well-formed. */
function dropXmpPlaces(data: Uint8Array, apply: boolean): boolean {
  let found = false;
  for (const [start, text] of xmps(data)) {
    for (const match of text.matchAll(XMP_PLACE)) {
      const value = match[1] ?? match[2] ?? match[3] ?? '';
      if (!value.trim()) continue;
      const from = start + match.index + match[0].indexOf(value);
      const cleaned = value.replace(/>[^<]*</g, (inner) => `>${' '.repeat(inner.length - 2)}<`);
      const blank = cleaned.includes('<')
        ? cleaned.replace(/="[^"]*"/g, (inner) => `="${' '.repeat(inner.length - 3)}"`)
        : ' '.repeat(value.length);
      if (blank === value) continue;
      found = true;
      if (apply) for (let n = 0; n < blank.length; n++) data[from + n] = blank.charCodeAt(n);
    }
  }
  return found;
}

function dropVideoPlaces(data: Uint8Array, apply: boolean): boolean {
  let found = false;
  const view = new DataView(data.buffer, data.byteOffset, data.length);
  for (const at of occurrences(data, VIDEO_PLACE)) {
    if (at < 4 || at + 9 > data.length) continue;
    const size = view.getUint32(at - 4);
    // Four random bytes do turn up in large files, so the content has to look like coordinates.
    const text = size > 12 && size < 300 ? ascii(data, at + 8, size - 12) : '';
    if (!/^[+-]\d+(\.\d+)?[+-]\d/.test(text)) continue;
    found = true;
    if (apply) data.fill(0x30, at + 8, at + 8 + text.length);
  }
  return found;
}

let table: Uint32Array | null = null;

function crc32(data: Uint8Array): number {
  table ??= Uint32Array.from({ length: 256 }, (_, n) => {
    let value = n;
    for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    return value;
  });
  let crc = 0xffffffff;
  for (const byte of data) crc = table[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** PNG protects every part with a checksum, which has to follow the change. */
function repairPng(data: Uint8Array): void {
  const view = new DataView(data.buffer, data.byteOffset, data.length);
  for (let at = 8; at + 12 <= data.length;) {
    const length = view.getUint32(at);
    const end = at + 8 + length;
    if (end + 4 > data.length) return;
    if (['eXIf', 'iTXt', 'tEXt'].includes(ascii(data, at + 4, 4))) {
      view.setUint32(end, crc32(data.subarray(at + 4, end)));
    }
    at = end + 4;
  }
}

export type Place =
  /** Coordinates were found and are gone. */
  | 'removed'
  /** There were none. */
  | 'none'
  /** They are still in the original. */
  | 'kept'
  /** The file hides text that cannot be checked here. */
  | 'unknown';

export function hasPlace(data: Bytes): boolean {
  for (const tiff of tiffs(data)) if (tiff.hasLocation()) return true;
  return dropXmpPlaces(data, false) || dropVideoPlaces(data, false);
}

/** Changes `data` itself. Looks again afterwards, so that "removed" is never just a hope. */
export function cleanPlace(data: Bytes, format: Format, remove: boolean): Place {
  const hidden = format === 'png' && !occurrences(data, COMPRESSED_XMP).next().done;
  if (!hasPlace(data)) return hidden ? 'unknown' : 'none';
  if (!remove) return 'kept';
  for (const tiff of tiffs(data)) tiff.dropLocation();
  dropXmpPlaces(data, true);
  dropVideoPlaces(data, true);
  if (format === 'png') repairPng(data);
  if (hasPlace(data)) return 'kept';
  return hidden ? 'unknown' : 'removed';
}

/** Local time where the picture was taken, without a time zone: "2026-12-12T14:03:00". */
export function takenAt(data: Bytes): string | null {
  for (const tiff of tiffs(data)) {
    const date = tiff.date();
    if (date) return date;
  }
  return null;
}

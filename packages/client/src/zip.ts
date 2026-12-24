import { t } from '@sr/text';
import { Zip, ZipPassThrough } from 'fflate';
import { saveFile } from './save';

export interface ZipSource {
  /** Folders end with a slash and have no content. */
  path: string;
  date: Date;
  size: number;
  /** Fails before anything is written if the content cannot be read. Null leaves it out. */
  open(): Promise<Blob | null>;
}

/** Plain archives end at 4 GB, and several smaller ones do not have to fit into memory at once. */
const ARCHIVE_LIMIT = 2_000_000_000;
const ENTRY_LIMIT = 60_000;
const STEP = 4 * 1024 * 1024;

/** Splits into archives that stay below the limits. */
export function split<T extends { size: number }>(entries: T[], limit = ARCHIVE_LIMIT): T[][] {
  const groups: T[][] = [];
  let size = 0;
  for (const entry of entries) {
    const group = groups.at(-1);
    if (!group || size + entry.size > limit || group.length >= ENTRY_LIMIT) {
      groups.push([entry]);
      size = entry.size;
    } else {
      group.push(entry);
      size += entry.size;
    }
  }
  return groups;
}

export async function buildZip(
  entries: ZipSource[],
  step: (entry: ZipSource, ok: boolean) => void = () => {},
): Promise<Blob> {
  const parts: Blob[] = [];
  let problem: Error | null = null;
  const zip = new Zip((error, data) => {
    if (error) problem = error;
    else parts.push(new Blob([data as Uint8Array<ArrayBuffer>]));
  });
  for (const entry of entries) {
    let content: Blob | null;
    try {
      content = await entry.open();
    } catch (error) {
      // One damaged file must not cost the whole export, a lost connection ends it.
      if (!(error instanceof Error) || !['decrypt', 'damaged', 'not_found'].includes(error.message))
        throw error;
      step(entry, false);
      continue;
    }
    if (!content) {
      step(entry, true);
      continue;
    }
    // Pictures and most other large files are compressed already.
    const file = new ZipPassThrough(entry.path);
    file.mtime = entry.date;
    zip.add(file);
    for (let at = 0; at < content.size; at += STEP) {
      file.push(new Uint8Array(await content.slice(at, at + STEP).arrayBuffer()));
    }
    file.push(new Uint8Array(0), true);
    step(entry, true);
  }
  zip.end();
  if (problem) throw problem;
  return new Blob(parts, { type: 'application/zip' });
}

/** What an app puts into an archive. Several of them can share one. */
export interface Collected {
  sources: ZipSource[];
  /** More files for each archive, for example a list of its content. */
  describe?(group: ZipSource[]): ZipSource[];
  /** Says what became of it once the archives are saved. */
  finish(): string | Promise<string>;
}

export const today = (): string => new Date().toLocaleDateString('sv-SE');

/** Saves one or more archives and says how it went. */
export async function saveCollected(
  name: string,
  parts: Collected[],
  progress: (done: number, total: number) => void = () => {},
): Promise<string> {
  const sources = parts.flatMap((part) => part.sources);
  const known = new Set(sources);
  const groups = split(sources);
  let done = 0;
  for (const [index, group] of groups.entries()) {
    const extra = parts.flatMap((part) => part.describe?.(group) ?? []);
    const archive = await buildZip([...group, ...extra], (entry) => {
      if (known.has(entry)) progress(++done, sources.length);
    });
    const number = groups.length > 1 ? `-${index + 1}` : '';
    saveFile(`${name}-${today()}${number}.zip`, archive, 'application/zip');
  }
  const texts: string[] = [];
  for (const part of parts) texts.push(await part.finish());
  if (groups.length > 1) texts.push(t('Der Export besteht aus {0} Archiven.', groups.length));
  return texts.join(' ');
}

export interface ZipItem {
  path: string;
  size: number;
  /** As local time, archives know no other. */
  modified: number;
  read(): Promise<Blob>;
}

/** A chosen file, or the part of an opened archive that belongs to one app. */
export type Importable = File | ZipItem[];

const dosTime = (time: number, date: number): number =>
  new Date(
    1980 + (date >> 9),
    ((date >> 5) & 15) - 1,
    date & 31,
    time >> 11,
    (time >> 5) & 63,
    (time & 31) * 2,
  ).getTime();

/** Lists an archive without loading it. Returns null if it is none or a kind not supported.
 *  Folders come with a slash at the end if `folders` is set. */
export async function readZip(file: Blob, folders = false): Promise<ZipItem[] | null> {
  const tail = file.slice(Math.max(0, file.size - 65_557));
  const end = new DataView(await tail.arrayBuffer());
  let at = end.byteLength - 22;
  while (at >= 0 && end.getUint32(at, true) !== 0x06054b50) at--;
  if (at < 0) return null;
  const amount = end.getUint16(at + 10, true);
  const length = end.getUint32(at + 12, true);
  const offset = end.getUint32(at + 16, true);
  if (offset === 0xffffffff || amount === 0xffff || offset + length > file.size) return null;
  const list = new DataView(await file.slice(offset, offset + length).arrayBuffer());
  const text = new TextDecoder();
  const items: ZipItem[] = [];
  for (let n = 0, p = 0; n < amount; n++) {
    if (p + 46 > list.byteLength || list.getUint32(p, true) !== 0x02014b50) return null;
    const flags = list.getUint16(p + 8, true);
    const method = list.getUint16(p + 10, true);
    const modified = dosTime(list.getUint16(p + 12, true), list.getUint16(p + 14, true));
    const packed = list.getUint32(p + 20, true);
    const size = list.getUint32(p + 24, true);
    const nameLength = list.getUint16(p + 28, true);
    const local = list.getUint32(p + 42, true);
    const path = text.decode(new Uint8Array(list.buffer, p + 46, nameLength));
    p += 46 + nameLength + list.getUint16(p + 30, true) + list.getUint16(p + 32, true);
    if (folders && path.endsWith('/')) {
      items.push({ path, size: 0, modified, read: () => Promise.resolve(new Blob([])) });
      continue;
    }
    // Folders, encrypted entries and rare methods.
    if (path.endsWith('/') || flags & 1 || ![0, 8].includes(method)) continue;
    items.push({
      path,
      size,
      modified,
      async read() {
        const head = new DataView(await file.slice(local, local + 30).arrayBuffer());
        const start = local + 30 + head.getUint16(26, true) + head.getUint16(28, true);
        const data = file.slice(start, start + packed);
        if (method === 0) return data;
        const stream = data.stream().pipeThrough(new DecompressionStream('deflate-raw'));
        const parts: Blob[] = [];
        let total = 0;
        const reader = stream.getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          total += value.length;
          // An archive that lies about its size is not worth filling the memory for.
          if (total > size) throw new Error('damaged');
          parts.push(new Blob([value]));
        }
        return new Blob(parts);
      },
    });
  }
  return items;
}

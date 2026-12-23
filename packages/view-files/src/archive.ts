import {
  count,
  fileName,
  readZip,
  safeName,
  saveZips,
  uniqueName,
  type ZipSource,
} from '@sr/client';
import type { Files } from './files';
import { ROOT, freeName, nameKey, type FileNode, type FolderNode, type Node } from './model';
import type { Incoming, Policy } from './uploads';

/** Plain archives end at 4 GB. Whatever comes near that is saved on its own. */
const ALONE_FROM = 2_000_000_000;

const today = (): string => new Date().toLocaleDateString('sv-SE');

const files = (amount: number): string => count(amount, 'Datei', 'Dateien');

/** Saves files and folders with everything in them. */
export async function exportNodes(
  store: Files,
  nodes: Node[],
  name: string,
  progress: (done: number, total: number) => void = () => {},
): Promise<string> {
  const sources: ZipSource[] = [];
  const large: FileNode[] = [];
  let damaged = 0;
  const signal = new AbortController().signal;
  const add = (list: Node[], prefix: string): void => {
    const taken = new Set<string>();
    for (const node of list) {
      if (node.kind === 'folder') {
        const path = `${prefix}${uniqueName(safeName(node.name, 'Ordner'), taken)}/`;
        const children = [...node.folders, ...node.files];
        if (children.length === 0) {
          const open = () => Promise.resolve(new Blob([]));
          sources.push({ path, date: new Date(node.at), size: 0, open });
        }
        add(children, path);
        continue;
      }
      const { current } = node;
      if (!current) continue;
      if (current.size >= ALONE_FROM) {
        large.push(node);
        continue;
      }
      const safe = freeName(fileName(node.name), taken);
      taken.add(nameKey(safe));
      sources.push({
        path: prefix + safe,
        date: new Date(current.modified),
        size: current.size,
        open: () => store.content(current, 'application/octet-stream', signal),
      });
    }
  };
  add(nodes, '');
  const parts: string[] = [];
  if (sources.length > 0) {
    const result = await saveZips(`${name}-${today()}`, sources, progress);
    damaged = result.failed;
    const amount = sources.filter(({ path }) => !path.endsWith('/')).length - damaged;
    parts.push(`${files(amount)} exportiert.`);
    if (result.archives > 1) parts.push(`Der Export besteht aus ${result.archives} Archiven.`);
  }
  for (const file of large) {
    try {
      await store.download(file, file.current!);
    } catch {
      damaged++;
    }
  }
  if (large.length > 0) parts.push(`${files(large.length)} über 2 GB einzeln gespeichert.`);
  if (damaged > 0) parts.push(`Nicht lesbar: ${files(damaged)}.`);
  return parts.join(' ');
}

/** What the system leaves next to real files. */
const isJunk = (path: string): boolean =>
  /(^|\/)(\.DS_Store|Thumbs\.db|desktop\.ini)$/i.test(path) || path.startsWith('__MACOSX/');

export const fromFile = (
  file: File,
  folder: string,
  policy: Policy = 'both',
  path: string[] = [],
): Incoming => ({
  name: file.name,
  size: file.size,
  modified: file.lastModified,
  folder,
  path,
  policy,
  read: () => Promise.resolve(file),
});

/** Unpacks archives into the top folder. Files that are there already stay as they are. */
export async function importFiles(
  store: Files,
  chosen: File[],
): Promise<{ added: number; skipped: number }> {
  let skipped = 0;
  const sources: Incoming[] = [];
  const folders: string[][] = [];
  for (const file of chosen) {
    const items = /\.zip$/i.test(file.name) ? await readZip(file, true) : null;
    if (!items) {
      if (/\.zip$/i.test(file.name)) skipped++;
      else sources.push(fromFile(file, ROOT, 'version'));
      continue;
    }
    for (const item of items) {
      const parts = item.path.split(/[/\\]/).filter((part) => part && part !== '.');
      if (isJunk(item.path) || parts.length === 0) continue;
      if (parts.includes('..')) {
        skipped++;
        continue;
      }
      if (item.path.endsWith('/')) {
        folders.push(parts);
        continue;
      }
      const name = parts.pop()!;
      sources.push({
        name,
        size: item.size,
        modified: item.modified || file.lastModified,
        folder: ROOT,
        path: parts,
        policy: 'version',
        read: () => item.read(),
      });
    }
  }
  await store.ready();
  if (folders.length > 0) await store.createPaths(ROOT, folders);
  store.uploads.add(sources);
  return { added: sources.length, skipped };
}

interface Dropped {
  files: { file: File; path: string[] }[];
  folders: string[][];
}

/** Reads folders that were dragged into the window, with everything in them. */
export async function readDrop(data: DataTransfer): Promise<Dropped> {
  const result: Dropped = { files: [], folders: [] };
  // The list is empty as soon as the event is over, so all entries are taken first.
  const entries = [...data.items]
    .filter(({ kind }) => kind === 'file')
    .map((item) => ({ entry: item.webkitGetAsEntry?.() ?? null, file: item.getAsFile() }));
  const walk = async (entry: FileSystemEntry, path: string[]): Promise<void> => {
    if (isJunk(entry.name)) return;
    if (entry.isFile) {
      const file = await new Promise<File>((resolve, reject) =>
        (entry as FileSystemFileEntry).file(resolve, reject),
      );
      result.files.push({ file, path });
      return;
    }
    const inside = [...path, entry.name];
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    let empty = true;
    for (;;) {
      const part = await new Promise<FileSystemEntry[]>((resolve, reject) =>
        reader.readEntries(resolve, reject),
      );
      if (part.length === 0) break;
      empty = false;
      for (const child of part) await walk(child, inside);
    }
    if (empty) result.folders.push(inside);
  };
  for (const { entry, file } of entries) {
    // A folder comes with a file as well, but it cannot be read.
    if (entry?.isDirectory) await walk(entry, []);
    else if (file && !isJunk(file.name)) result.files.push({ file, path: [] });
  }
  return result;
}

/** The folder a path leads to, or null if a part of it does not exist yet. */
export function follow(folder: FolderNode, path: string[]): FolderNode | null {
  let at: FolderNode | undefined = folder;
  for (const part of path) {
    at = at.folders.find((child) => nameKey(child.name) === nameKey(part));
    if (!at) return null;
  }
  return at;
}

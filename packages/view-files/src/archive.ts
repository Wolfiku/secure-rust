import {
  count,
  fileName,
  readZip,
  safeName,
  uniqueName,
  type Collected,
  type Importable,
  type ZipSource,
} from '@sr/client';
import { t } from '@sr/text';
import type { Files } from './files';
import { ROOT, freeName, nameKey, type FileNode, type FolderNode, type Node } from './model';
import type { Incoming, Policy } from './uploads';

/** Plain archives end at 4 GB. Whatever comes near that is saved on its own. */
const ALONE_FROM = 2_000_000_000;

const files = (amount: number): string => count(amount, '{0} Datei', '{0} Dateien');

/** Files and folders with everything in them. */
export function collectNodes(store: Files, nodes: Node[], root = ''): Collected {
  const sources: ZipSource[] = [];
  const large: FileNode[] = [];
  let damaged = 0;
  const signal = new AbortController().signal;
  const add = (list: Node[], prefix: string): void => {
    const taken = new Set<string>();
    for (const node of list) {
      if (node.kind === 'folder') {
        const path = `${prefix}${uniqueName(safeName(node.name, t('Ordner')), taken)}/`;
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
        async open() {
          try {
            return await store.content(current, 'application/octet-stream', signal);
          } catch (error) {
            damaged++;
            throw error;
          }
        },
      });
    }
  };
  add(nodes, root);
  return {
    sources,
    async finish() {
      const parts: string[] = [];
      if (sources.length > 0) {
        const amount = sources.filter(({ path }) => !path.endsWith('/')).length - damaged;
        parts.push(t('{0} exportiert.', files(amount)));
      }
      for (const file of large) {
        try {
          await store.download(file, file.current!);
        } catch {
          damaged++;
        }
      }
      if (large.length > 0)
        parts.push(t('{0} über 2 GB einzeln gespeichert.', files(large.length)));
      if (damaged > 0) parts.push(t('Nicht lesbar: {0}.', files(damaged)));
      return parts.join(' ');
    },
  };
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
  chosen: Importable[],
): Promise<{ added: number; skipped: number }> {
  let skipped = 0;
  const sources: Incoming[] = [];
  const folders: string[][] = [];
  for (const source of chosen) {
    if (source instanceof File && !/\.zip$/i.test(source.name)) {
      sources.push(fromFile(source, ROOT, 'version'));
      continue;
    }
    const items = source instanceof File ? await readZip(source, true) : source;
    if (!items) {
      skipped++;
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
        modified: item.modified || (source instanceof File ? source.lastModified : Date.now()),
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

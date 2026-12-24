import type { Items } from '@sr/client';
import { locale, t } from '@sr/text';

/** One stored content of a file. The id names the object with its blocks. */
export interface Version {
  id: string;
  size: number;
  /** When the file was changed on the disk it came from. */
  modified: number;
  /** When it was uploaded. */
  at: number;
  /** When a newer one took its place. Counts only for versions that are not the current one. */
  old?: number;
}

export interface FileEntry {
  kind: 'file';
  name: string;
  /** Newest first. The first complete one is the current one, so an upload that finishes while the
   *  app is locked needs no further change. */
  versions: Version[];
}

export interface FolderEntry {
  kind: 'folder';
  name: string;
}

export type Entry = FileEntry | FolderEntry;
export type Trashed = Entry & {
  /** The folder it was in. */
  from: string;
  at: number;
};

/** What a folder contains. Folders are listed under the id of their own object, files under an id
 *  that stays the same through all versions. */
export interface FolderMeta {
  v: 1;
  type: 'folder';
  /** As it was when the folder was created. Only used when the folder around it is lost. */
  name: string;
  entries: Record<string, Entry>;
}

/** Two devices can both create the first one, so there may be several that count as one. */
export interface RootMeta {
  v: 1;
  type: 'root';
  entries: Record<string, Entry>;
}

export interface TrashMeta {
  v: 1;
  type: 'trash';
  entries: Record<string, Trashed>;
}

export interface FileMeta {
  v: 1;
  type: 'file';
  /** The entry it belongs to. */
  of: string;
  /** As it was when it was uploaded. */
  name: string;
  size: number;
  modified: number;
  sha256: string;
}

export type Meta = FolderMeta | RootMeta | TrashMeta | FileMeta;

export const ROOT = 'root';
export const LOST = 'lost';
export const TRASH_DAYS = 30;
export const DAY = 86_400_000;

export interface FileNode {
  kind: 'file';
  id: string;
  name: string;
  parent: string;
  /** The object that lists it. Null for finds. */
  home: string | null;
  /** Null while the first upload is not finished. */
  current: Version | null;
  older: Version[];
  /** Uploads that are not finished. */
  open: Version[];
  /** The content cannot be decrypted. */
  damaged: boolean;
}

export interface FolderNode {
  kind: 'folder';
  id: string;
  name: string;
  parent: string | null;
  home: string | null;
  at: number;
  folders: FolderNode[];
  files: FileNode[];
  damaged: boolean;
}

export type Node = FileNode | FolderNode;

export interface TrashNode {
  node: Node;
  from: string;
  at: number;
}

export interface Tree {
  root: FolderNode;
  /** All that can be reached, without what is in the trash. */
  folders: ReadonlyMap<string, FolderNode>;
  files: ReadonlyMap<string, FileNode>;
  trash: TrashNode[];
  /** Objects that hold the content of the root folder and of the trash, the first is written to. */
  roots: string[];
  bins: string[];
  /** Objects that nobody can tell what they were. */
  unknown: string[];
}

const collator = new Intl.Collator(locale, { numeric: true });
export const byName = (a: { name: string }, b: { name: string }): number =>
  collator.compare(a.name, b.name);

/** Names count as equal without regard to case, like on Windows and macOS. */
export const nameKey = (name: string): string => name.normalize('NFC').toLowerCase();

export function buildTree(items: Items<Meta>): Tree {
  const folders = new Map<string, FolderNode>();
  const files = new Map<string, FileNode>();
  const roots: string[] = [];
  const bins: string[] = [];
  /** Everything that some list mentions. */
  const listed = new Set<string>();

  const fileNode = (
    id: string,
    { name, versions }: FileEntry,
    parent: string,
    home: string | null,
  ): FileNode | null => {
    const present = versions.filter((version) => items.has(version.id));
    for (const version of versions) listed.add(version.id);
    if (present.length === 0) return null;
    const complete = present.filter((version) => items.get(version.id)!.ready);
    const [current = null, ...older] = complete;
    return {
      kind: 'file',
      id,
      name,
      parent,
      home,
      current,
      older,
      open: present.filter((version) => !items.get(version.id)!.ready),
      damaged: current !== null && items.get(current.id)!.value === null,
    };
  };

  const folderNode = (
    id: string,
    name: string,
    parent: string | null,
    home: string | null,
    seen: Map<string, FolderNode>,
    all: Map<string, FileNode>,
  ): FolderNode | null => {
    const item = items.get(id);
    // Listed twice after a mistake elsewhere: the first place counts.
    if (!item || listed.has(id)) return null;
    listed.add(id);
    const meta = item.value;
    const node: FolderNode = {
      kind: 'folder',
      id,
      name,
      parent,
      home,
      at: item.updatedAt,
      folders: [],
      files: [],
      damaged: meta?.type !== 'folder',
    };
    seen.set(id, node);
    if (meta?.type === 'folder') fill(node, id, meta.entries, seen, all);
    return node;
  };

  const fill = (
    node: FolderNode,
    home: string,
    entries: Record<string, Entry>,
    seen: Map<string, FolderNode>,
    all: Map<string, FileNode>,
  ): void => {
    for (const [id, entry] of Object.entries(entries)) {
      if (entry.kind === 'folder') {
        const child = folderNode(id, entry.name, node.id, home, seen, all);
        if (child) node.folders.push(child);
      } else {
        const child = fileNode(id, entry, node.id, home);
        if (!child) continue;
        all.set(id, child);
        node.files.push(child);
      }
    }
    node.folders.sort(byName);
    node.files.sort(byName);
  };

  const root: FolderNode = {
    kind: 'folder',
    id: ROOT,
    name: t('Meine Dateien'),
    parent: null,
    home: null,
    at: 0,
    folders: [],
    files: [],
    damaged: false,
  };
  folders.set(ROOT, root);
  const sorted = [...items.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
  const trash: TrashNode[] = [];
  for (const { id, value, updatedAt } of sorted) {
    if (value?.type === 'root') {
      roots.push(id);
      root.at = Math.max(root.at, updatedAt);
      fill(root, id, value.entries, folders, files);
    }
  }
  for (const { id, value } of sorted) {
    if (value?.type !== 'trash') continue;
    bins.push(id);
    for (const [entryId, entry] of Object.entries(value.entries)) {
      const node =
        entry.kind === 'folder'
          ? folderNode(entryId, entry.name, null, id, new Map(), new Map())
          : fileNode(entryId, entry, '', id);
      if (node) trash.push({ node, from: entry.from, at: entry.at });
    }
  }
  trash.sort((a, b) => b.at - a.at);

  // A damaged folder must not take its content with it, and two devices that move two folders into
  // each other at the same moment cut both off. Whatever no list mentions shows up here.
  const lost: FolderNode = { ...root, id: LOST, name: t('Wiedergefunden'), parent: ROOT, at: 0 };
  lost.folders = [];
  lost.files = [];
  const inside = new Set<string>();
  for (const { id, value } of sorted) {
    if (listed.has(id) || value?.type !== 'folder') continue;
    for (const [child, entry] of Object.entries(value.entries)) {
      if (entry.kind === 'folder' && child !== id) inside.add(child);
    }
  }
  const adopt = (id: string, name: string): void => {
    const node = folderNode(id, name, LOST, null, folders, files);
    if (node) lost.folders.push(node);
  };
  for (const { id, value } of sorted) {
    if (value?.type === 'folder' && !inside.has(id)) adopt(id, value.name);
  }
  // What is left now are circles.
  for (const { id, value } of sorted) if (value?.type === 'folder') adopt(id, value.name);
  const finds = new Map<string, FileEntry>();
  for (const { id, value, ready, createdAt } of sorted) {
    if (listed.has(id) || value?.type !== 'file' || !ready) continue;
    const { of, name, size, modified } = value;
    const entry = finds.get(of) ?? { kind: 'file', name, versions: [] };
    entry.versions.push({ id, size, modified, at: createdAt });
    finds.set(of, entry);
  }
  for (const [id, entry] of finds) {
    entry.versions.sort((a, b) => b.at - a.at);
    const node = fileNode(id, entry, LOST, null);
    if (!node || files.has(id)) continue;
    files.set(id, node);
    lost.files.push(node);
  }
  if (lost.folders.length + lost.files.length > 0) {
    lost.folders.sort(byName);
    lost.files.sort(byName);
    folders.set(LOST, lost);
    root.folders.push(lost);
  }
  const unknown = sorted
    .filter(({ id, value, ready }) => !value && ready && !listed.has(id))
    .map(({ id }) => id);
  return { root, folders, files, trash, roots, bins, unknown };
}

/** From the top down to the folder itself. */
export function pathOf(tree: Tree, id: string | null): FolderNode[] {
  const path: FolderNode[] = [];
  for (let at = id; at;) {
    const folder = tree.folders.get(at);
    if (!folder) break;
    path.unshift(folder);
    at = folder.parent;
  }
  return path;
}

/** "Dokumente/Verträge", or the name of the top folder. */
export const pathText = (tree: Tree, id: string): string => {
  const [top, ...rest] = pathOf(tree, id);
  return rest.map(({ name }) => name).join('/') || (top?.name ?? '');
};

/** Whether `id` is `folder` itself or lies somewhere in it. */
export const isInside = (tree: Tree, id: string, folder: string): boolean =>
  pathOf(tree, id).some((one) => one.id === folder);

/** Whether dropping these on a folder would do something sensible. */
export const canMove = (tree: Tree, nodes: Node[], target: FolderNode): boolean =>
  target.id !== LOST &&
  !target.damaged &&
  nodes.some(({ parent }) => parent !== target.id) &&
  !nodes.some(({ kind, id }) => kind === 'folder' && isInside(tree, target.id, id));

/** Every object that disappears with a file or folder. */
export function objectsOf(node: Node): string[] {
  if (node.kind === 'file') {
    return [...node.open, ...(node.current ? [node.current] : []), ...node.older].map(
      ({ id }) => id,
    );
  }
  return [...node.files.flatMap(objectsOf), ...node.folders.flatMap(objectsOf), node.id];
}

export const sizeOf = (node: Node): number =>
  node.kind === 'file'
    ? (node.current?.size ?? 0)
    : [...node.files, ...node.folders].reduce((sum, child) => sum + sizeOf(child), 0);

/** Shown files are those with content, unfinished uploads have a place of their own. */
export const shownFiles = (folder: FolderNode): FileNode[] =>
  folder.files.filter(({ current }) => current);

export const childCount = (folder: FolderNode): number =>
  folder.folders.length + shownFiles(folder).length;

export function search(tree: Tree, query: string): Node[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = ({ name }: Node) => {
    const text = name.toLowerCase();
    return words.every((word) => text.includes(word));
  };
  const folders = [...tree.folders.values()].filter((node) => node.id !== ROOT && matches(node));
  const files = [...tree.files.values()].filter((node) => node.current && matches(node));
  return [...folders.sort(byName), ...files.sort(byName)];
}

/** Adds a number in front of the ending until the name is free. */
export function freeName(name: string, taken: ReadonlySet<string>): string {
  const ending = /^.+?(\.(?:tar\.)?[^.\s]{1,12})$/.exec(name)?.[1] ?? '';
  const base = name.slice(0, name.length - ending.length);
  let result = name;
  for (let n = 2; taken.has(nameKey(result)); n++) result = `${base} (${n})${ending}`;
  return result;
}

/** What is wrong with a name, or null. */
export function nameProblem(name: string): string | null {
  const text = name.trim();
  if (!text) return t('Gib einen Namen ein.');
  if (text.length > 200) return t('Der Name ist zu lang, höchstens 200 Zeichen.');
  if (/[/\\\u0000-\u001f\u007f]/.test(text) || text === '.' || text === '..') {
    return t('Schrägstriche und Steuerzeichen gehen in Namen nicht.');
  }
  return null;
}

import { newId, type Change, type Items } from '@sr/client';
import {
  ROOT,
  buildTree,
  freeName,
  nameKey,
  type Entry,
  type FileMeta,
  type FolderMeta,
  type Meta,
  type Node,
  type RootMeta,
  type Trashed,
  type TrashMeta,
  type Tree,
} from './model';

type Listing = FolderMeta | RootMeta | TrashMeta;

/** Collects changes to several folders, so that they are written in one transaction. */
export class Draft {
  readonly tree: Tree;
  private lists = new Map<string, Listing>();
  private created = new Set<string>();
  private objects: Change<Meta>[] = [];
  private deleted = new Map<string, boolean>();

  constructor(readonly items: Items<Meta>) {
    this.tree = buildTree(items);
  }

  private list(id: string): Listing | null {
    const known = this.lists.get(id);
    if (known) return known;
    const value = this.items.get(id)?.value;
    if (!value || value.type === 'file') return null;
    const copy = { ...value, entries: { ...value.entries } } as Listing;
    this.lists.set(id, copy);
    return copy;
  }

  private start(value: Listing, id = newId()): string {
    this.lists.set(id, value);
    this.created.add(id);
    return id;
  }

  /** The object that new entries of a folder go to. Null if the folder is gone or damaged. */
  private target(folder: string): Record<string, Entry> | null {
    if (folder !== ROOT) {
      const list = this.list(folder);
      return list?.type === 'folder' ? list.entries : null;
    }
    const [first] = [...this.tree.roots, ...this.created].filter(
      (id) => this.list(id)?.type === 'root',
    );
    const id = first ?? this.start({ v: 1, type: 'root', entries: {} });
    return this.list(id)!.entries as Record<string, Entry>;
  }

  /** Everything in a folder as it is after the changes so far, with the list it stands in. */
  private *listed(folder: string): Generator<[list: Listing, id: string, entry: Entry]> {
    const lists = folder === ROOT ? new Set([...this.tree.roots, ...this.created]) : [folder];
    for (const id of lists) {
      const list = this.list(id);
      if (!list || (folder === ROOT && list.type !== 'root')) continue;
      for (const [key, entry] of Object.entries(list.entries)) yield [list, key, entry];
    }
  }

  private names(folder: string): Set<string> {
    return new Set([...this.listed(folder)].map(([, , { name }]) => nameKey(name)));
  }

  named(folder: string, name: string): [id: string, entry: Entry] | null {
    for (const [, id, entry] of this.listed(folder)) {
      if (nameKey(entry.name) === nameKey(name)) return [id, entry];
    }
    return null;
  }

  replace(folder: string, id: string, entry: Entry): void {
    for (const [list, key] of this.listed(folder)) {
      if (key === id) (list.entries as Record<string, Entry>)[id] = entry;
    }
  }

  /** The entry of a node. Finds have none and get one from what is known about them. */
  entry(node: Node): Entry {
    const list = node.home ? this.list(node.home) : null;
    const entry = list?.entries[node.id];
    if (entry) return entry;
    if (node.kind === 'folder') return { kind: 'folder', name: node.name };
    const versions = [...node.open, ...(node.current ? [node.current] : []), ...node.older];
    return { kind: 'file', name: node.name, versions };
  }

  set(node: Node, entry: Entry): void {
    const list = node.home ? this.list(node.home) : null;
    if (list) (list.entries as Record<string, Entry>)[node.id] = entry;
  }

  drop(node: Node): void {
    const list = node.home ? this.list(node.home) : null;
    if (list) Reflect.deleteProperty(list.entries, node.id);
  }

  /** Takes an entry out of a list without looking at what it stands for. */
  forget(list: string, id: string): void {
    const listing = this.list(list);
    if (listing) Reflect.deleteProperty(listing.entries, id);
  }

  isFree(folder: string, name: string): boolean {
    return !this.names(folder).has(nameKey(name));
  }

  /** Returns false if the folder cannot take anything. */
  put(folder: string, id: string, entry: Entry): boolean {
    const name = freeName(entry.name, this.names(folder));
    const entries = this.target(folder);
    if (!entries) return false;
    // Only what belongs here, entries from the trash carry more.
    entries[id] =
      entry.kind === 'folder'
        ? { kind: 'folder', name }
        : { kind: 'file', name, versions: entry.versions };
    return true;
  }

  discard(node: Node, from: string, at: number): void {
    const entry: Trashed = { ...this.entry(node), from, at };
    this.drop(node);
    const [first] = [...this.tree.bins, ...this.created].filter(
      (id) => this.list(id)?.type === 'trash',
    );
    const id = first ?? this.start({ v: 1, type: 'trash', entries: {} });
    (this.list(id) as TrashMeta).entries[node.id] = entry;
  }

  newFolder(parent: string, name: string): string | null {
    const id = newId();
    if (!this.put(parent, id, { kind: 'folder', name })) return null;
    return this.start({ v: 1, type: 'folder', name, entries: {} }, id);
  }

  /** Follows a path and creates what is missing on the way. */
  ensure(folder: string, path: string[]): string | null {
    let at: string | null = folder;
    for (const part of path) {
      const name = part.trim().normalize('NFC');
      const there: [string, Entry] | null = this.named(at, name);
      at = there?.[1].kind === 'folder' ? there[0] : this.newFolder(at, name);
      if (!at) return null;
    }
    return at;
  }

  newFile(id: string, meta: FileMeta, chunks: number): void {
    this.objects.push({ op: 'create', id, kind: 'content', value: meta, chunks });
  }

  /** Changes nothing but what the administration counts. */
  setKind(id: string, kind: 'content' | 'aux'): void {
    const value = this.items.get(id)?.value;
    if (value) this.objects.push({ op: 'update', id, value, kind });
  }

  /** `guard` refuses if another device has put something into the folder meanwhile. */
  remove(id: string, guard = false): void {
    if (this.items.has(id)) this.deleted.set(id, guard);
  }

  /** What is new comes first and what goes comes last. Another device that receives this in two
   *  parts then never sees a list that mentions something missing. */
  changes(): Change<Meta>[] {
    const added: Change<Meta>[] = [];
    const changed: Change<Meta>[] = [];
    for (const change of this.objects) {
      if (this.deleted.has(change.id)) continue;
      (change.op === 'create' ? added : changed).push(change);
    }
    for (const [id, value] of this.lists) {
      if (this.deleted.has(id)) continue;
      if (this.created.has(id)) added.push({ op: 'create', id, kind: 'aux', value });
      else if (!same(value, this.items.get(id)?.value)) changed.push({ op: 'update', id, value });
    }
    const gone = [...this.deleted].map(([id, guard]): Change<Meta> => ({
      op: 'delete',
      id,
      guard,
    }));
    return [...added, ...changed, ...gone];
  }
}

const same = (a: Listing, b: Meta | null | undefined): boolean => {
  if (!b || b.type === 'file') return false;
  const left = Object.entries(a.entries);
  const right = b.entries as Record<string, Entry>;
  return (
    left.length === Object.keys(right).length && left.every(([id, entry]) => right[id] === entry)
  );
};

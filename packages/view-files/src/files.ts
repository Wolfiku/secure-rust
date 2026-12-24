import {
  Collection,
  Fresh,
  Store,
  VaultError,
  api,
  canStream,
  fileName,
  messageFor,
  readDetached,
  saveFile,
  saveStream,
  serverNow,
  type Session,
} from '@sr/client';
import type { Shareable } from '@sr/shell';
import { t } from '@sr/text';
import { toast } from '@sr/ui';
import { Draft } from './draft';
import {
  DAY,
  LOST,
  ROOT,
  TRASH_DAYS,
  buildTree,
  isInside,
  objectsOf,
  type FileEntry,
  type FileNode,
  type Meta,
  type Node,
  type Tree,
  type TrashNode,
  type Version,
} from './model';
import { Uploads } from './uploads';

/** Larger files go to the disk piece by piece where the browser can do that. */
const STREAM_FROM = 50_000_000;
/** The server takes 1000 changes at once. */
const DELETE_AT_ONCE = 800;

export type NameError = 'taken' | 'gone' | 'inside';

/** A change that cannot be made, with a text for the user. */
export class FilesError extends Error {
  constructor(readonly reason: NameError) {
    super(reason);
  }
}

export const REASONS: Record<NameError, string> = {
  taken: t('Diesen Namen gibt es hier schon.'),
  gone: t(
    'Diesen Ordner gibt es nicht mehr. Vielleicht wurde er auf einem anderen Gerät gelöscht.',
  ),
  inside: t('Ein Ordner kann nicht in sich selbst liegen.'),
};

/** All files and folders of the signed-in user and everything that can be done with them. */
export class Files {
  readonly collection = new Collection<Meta>('files', true);
  readonly tree = new Store<Tree>(buildTree(new Map()));
  readonly fresh: Fresh;
  readonly uploads: Uploads;
  readonly usage = new Store<{ total: number; quota: number | null } | null>(null);
  readonly query = new Store('');
  private stopped = new AbortController();
  private tidying = false;
  private arrived = new Set<string>();
  private listing: Promise<void> | null = null;
  private calm: ReturnType<typeof setTimeout> | undefined;

  constructor(private session: Session) {
    this.collection.items.subscribe(() => this.tree.set(buildTree(this.collection.items.value)));
    this.fresh = new Fresh(session, 'files', () => this.sync());
    session.onUnlock(() => {
      void this.fresh.refresh();
      // The administration may have changed how long versions are kept.
      void session.refreshAccount().catch(() => {});
    });
    session.onLock(() => {
      this.collection.clear();
      this.query.set('');
      this.usage.set(null);
    });
    this.uploads = new Uploads(this, session);
    this.uploads.saved.subscribe(() => {
      if (this.uploads.saved.value > 0) void this.measure();
    });
    addEventListener('pagehide', () => this.stopped.abort());
  }

  /** What is being dragged. The browser hides the content of a drag until it ends. */
  dragged: Node[] = [];

  get keepsVersions(): boolean {
    return this.session.account.files.versionDays > 0;
  }

  /** For actions without a place of their own for errors. */
  async attempt(action: () => Promise<unknown>): Promise<void> {
    try {
      await action();
    } catch (error) {
      toast(textFor(error));
    }
  }

  private async sync(): Promise<void> {
    await this.collection.sync();
    void this.measure();
    void this.tidy();
  }

  /** Waits until everything is known that is stored. */
  async ready(): Promise<void> {
    if (!this.collection.loaded.value) await this.collection.sync();
  }

  async measure(): Promise<void> {
    const usage = await api
      .get<{ total: number; quota: number | null }>('/account/usage')
      .catch(() => null);
    if (usage && this.fresh.usable) this.usage.set(usage);
  }

  /** One transaction over as many folders as necessary. */
  async edit<T>(action: (draft: Draft) => T): Promise<T> {
    let result!: T;
    await this.collection.transact((items) => {
      const draft = new Draft(items);
      result = action(draft);
      return draft.changes();
    });
    return result;
  }

  createFolder(parent: string, name: string): Promise<string> {
    return this.edit((draft) => {
      if (!draft.isFree(parent, name.trim())) throw new FilesError('taken');
      const id = draft.newFolder(parent, name.trim());
      if (!id) throw new FilesError('gone');
      return id;
    });
  }

  /** Creates folders below `parent` that do not exist yet. */
  createPaths(parent: string, paths: string[][]): Promise<void> {
    return this.edit((draft) => {
      for (const path of paths) if (!draft.ensure(parent, path)) throw new FilesError('gone');
    });
  }

  rename(id: string, wanted: string): Promise<void> {
    const name = wanted.trim();
    return this.edit((draft) => {
      const node = find(draft.tree, id);
      if (!node) throw new FilesError('gone');
      if (node.name === name) return;
      const parent = node.parent ?? ROOT;
      const sameLetters = node.name.toLowerCase() === name.toLowerCase();
      if (!sameLetters && !draft.isFree(parent, name)) throw new FilesError('taken');
      if (node.home) draft.set(node, { ...draft.entry(node), name });
      else if (!draft.put(ROOT, node.id, { ...draft.entry(node), name })) {
        throw new FilesError('gone');
      }
    });
  }

  /** Returns where everything was before. */
  move(ids: Iterable<string>, target: string): Promise<Map<string, string>> {
    const all = [...ids];
    return this.edit((draft) => {
      const before = new Map<string, string>();
      for (const id of all) {
        const node = find(draft.tree, id);
        if (!node || node.parent === target) continue;
        if (node.kind === 'folder' && isInside(draft.tree, target, id)) {
          throw new FilesError('inside');
        }
        const entry = draft.entry(node);
        before.set(id, node.parent ?? ROOT);
        draft.drop(node);
        if (!draft.put(target, id, entry)) throw new FilesError('gone');
      }
      return before;
    });
  }

  async moveBack(before: ReadonlyMap<string, string>): Promise<void> {
    for (const target of new Set(before.values())) {
      const ids = [...before].filter(([, parent]) => parent === target).map(([id]) => id);
      await this.move(ids, target === LOST ? ROOT : target);
    }
  }

  discard(ids: Iterable<string>): Promise<void> {
    const all = [...ids];
    return this.edit((draft) => {
      for (const id of all) {
        const node = find(draft.tree, id);
        if (node && id !== LOST) draft.discard(node, node.parent ?? ROOT, serverNow());
      }
    });
  }

  /** Puts things back where they were, or to the top if that folder is gone. */
  restore(ids: Iterable<string>): Promise<void> {
    const all = new Set(ids);
    return this.edit((draft) => {
      for (const { node, from } of draft.tree.trash) {
        if (!all.has(node.id)) continue;
        const entry = draft.entry(node);
        draft.drop(node);
        const place = draft.tree.folders.has(from) && from !== LOST ? from : ROOT;
        if (!draft.put(place, node.id, entry)) draft.put(ROOT, node.id, entry);
      }
    });
  }

  /** Deletes for good. What is interrupted stays in the trash and can be deleted again. */
  async purge(chosen: (item: TrashNode) => boolean): Promise<void> {
    await this.ready();
    const objects = this.tree.value.trash
      .filter(chosen)
      .flatMap(({ node }) => objectsOf(node))
      .filter((id) => this.collection.items.value.get(id)?.value?.type === 'file');
    // Contents first: only the lists have to go in one step.
    if (objects.length > DELETE_AT_ONCE) await this.collection.removeMany(objects);
    for (;;) {
      const left = await this.edit((draft) => {
        const items = draft.tree.trash.filter(chosen);
        let budget = DELETE_AT_ONCE;
        for (const [index, { node }] of items.entries()) {
          const parts = objectsOf(node);
          budget -= parts.length;
          if (budget < 0 && index > 0) return items.length - index;
          const folders = foldersOf(node);
          for (const id of parts) draft.remove(id, folders.has(id));
          draft.drop(node);
        }
        return 0;
      });
      if (left === 0) break;
    }
    void this.measure();
  }

  /** The current content becomes an earlier version itself. */
  async restoreVersion(file: string, version: string): Promise<void> {
    await this.edit((draft) => {
      const node = draft.tree.files.get(file);
      const chosen = node?.older.find(({ id }) => id === version);
      if (!node?.current || !chosen) throw new FilesError('gone');
      const entry = draft.entry(node) as FileEntry;
      const fresh = { ...chosen };
      delete fresh.old;
      const rest = entry.versions
        .filter(({ id }) => id !== version)
        .map((one) => (one.id === node.current!.id ? { ...one, old: serverNow() } : one));
      const versions = [fresh, ...rest];
      if (node.home) draft.set(node, { ...entry, versions });
      else draft.put(ROOT, node.id, { ...entry, versions });
    });
    void this.tidy();
  }

  /** Lists a finished upload. Many small files end shortly after each other, so they are taken
   *  together, and the server is asked only once things have calmed down. */
  settled(object: string): Promise<void> {
    this.arrived.add(object);
    this.listing ??= new Promise((resolve) => {
      setTimeout(() => {
        this.collection.finished(this.arrived);
        this.arrived.clear();
        this.listing = null;
        clearTimeout(this.calm);
        this.calm = setTimeout(() => void this.fresh.refresh(), 1500);
        resolve();
      }, 100);
    });
    return this.listing;
  }

  /** Gives up an upload that was not finished. */
  dropVersion(file: string, object: string): Promise<void> {
    return this.edit((draft) => {
      const node = draft.tree.files.get(file);
      if (!node) return;
      const open = new Set(node.open.map(({ id }) => id).filter((id) => id === object));
      for (const id of open) draft.remove(id);
      const entry = draft.entry(node) as FileEntry;
      const versions = entry.versions.filter(({ id }) => !open.has(id));
      if (versions.length > 0) draft.set(node, { ...entry, versions });
      else draft.drop(node);
    });
  }

  removeUnknown(): Promise<void> {
    return this.collection.removeMany(this.tree.value.unknown);
  }

  /** What only the browser can do, because the server knows nothing about it: end the time in the
   *  trash, let go of old versions and forget uploads that the server has given up. */
  private async tidy(): Promise<void> {
    if (this.tidying || !this.fresh.usable || !this.collection.loaded.value) return;
    this.tidying = true;
    try {
      const now = serverNow();
      const expired = ({ at }: TrashNode) => at + TRASH_DAYS * DAY < now;
      if (this.tree.value.trash.some(expired)) await this.purge(expired);
      const keep = this.session.account.files.versionDays * DAY;
      const draft = new Draft(this.collection.items.value);
      clean(draft, now, keep);
      if (draft.changes().length > 0) await this.edit((fresh) => clean(fresh, now, keep));
    } catch {
      // Nobody waits for this, the next round tries again.
    } finally {
      this.tidying = false;
    }
  }

  /** Reads a file so that locking the app does not break it off. */
  read(version: Version, signal: AbortSignal) {
    return readDetached('files', version.id, version.size, signal);
  }

  async content(version: Version, type: string, signal: AbortSignal): Promise<Blob> {
    const parts: Blob[] = [];
    // Browsers may move blobs to the disk, unlike arrays.
    for await (const block of this.read(version, signal)) parts.push(new Blob([block]));
    return new Blob(parts, { type });
  }

  /** Reads the files only when somebody wants the link. */
  toShare(nodes: FileNode[]): Shareable {
    const [first] = nodes;
    const size = nodes.reduce((sum, { current }) => sum + (current?.size ?? 0), 0);
    return {
      title: nodes.length === 1 ? first!.name : t('{0} Dateien', nodes.length),
      content: {
        kind: 'files',
        size,
        read: async (signal) => {
          const files: File[] = [];
          for (const { name, current } of nodes) {
            if (!current) continue;
            files.push(new File([await this.content(current, '', signal)], fileName(name)));
          }
          return files;
        },
      },
    };
  }

  async download({ name }: FileNode, version: Version): Promise<void> {
    const safe = fileName(name);
    if (version.size >= STREAM_FROM && canStream()) {
      const abort = new AbortController();
      this.stopped.signal.addEventListener('abort', () => abort.abort());
      // The first block tells whether the file can be read at all, before a download appears.
      const blocks = this.read(version, abort.signal);
      const first = await blocks.next();
      async function* all() {
        if (!first.done) yield first.value;
        yield* blocks;
      }
      await saveStream(safe, version.size, all(), () => abort.abort());
      return;
    }
    const blob = await this.content(version, 'application/octet-stream', this.stopped.signal);
    saveFile(safe, blob, blob.type);
  }
}

export const find = (tree: Tree, id: string): Node | undefined =>
  tree.files.get(id) ?? (id === ROOT ? undefined : tree.folders.get(id));

function foldersOf(node: Node): Set<string> {
  if (node.kind === 'file') return new Set();
  return new Set([node.id, ...node.folders.flatMap((child) => [...foldersOf(child)])]);
}

/** At most this many files at once, so that everything fits into one transaction. */
const CLEAN_AT_ONCE = 200;

function clean(draft: Draft, now: number, keep: number): void {
  const items = draft.items;
  let budget = CLEAN_AT_ONCE;
  const lists = [...draft.tree.roots, ...draft.tree.folders.keys()];
  for (const list of lists) {
    // Entries without any object left: the server gave up the upload after two days.
    const value = items.get(list)?.value;
    if (!value || value.type === 'file') continue;
    for (const [id, entry] of Object.entries(value.entries)) {
      if (budget <= 0) return;
      const gone =
        entry.kind === 'file' ? !entry.versions.some((one) => items.has(one.id)) : !items.has(id);
      if (!gone) continue;
      draft.forget(list, id);
      budget--;
    }
  }
  for (const node of draft.tree.files.values()) {
    if (budget <= 0) return;
    if (!node.current) continue;
    const expired = node.older.filter(({ old, at }) => (old ?? at) + keep <= now);
    if (expired.length > 0 && node.home) {
      const ids = new Set(expired.map(({ id }) => id));
      const entry = draft.entry(node) as FileEntry;
      const versions = entry.versions.filter(({ id }) => !ids.has(id) && items.has(id));
      draft.set(node, { ...entry, versions });
      for (const id of ids) draft.remove(id);
      budget--;
    }
    if (items.get(node.current.id)?.kind === 'aux') draft.setKind(node.current.id, 'content');
    for (const { id } of node.older) {
      if (items.get(id)?.kind !== 'content' || expired.some((one) => one.id === id)) continue;
      draft.setKind(id, 'aux');
      budget--;
    }
  }
}

/** Like `messageFor`, with the problems that only Files has. */
export function textFor(error: unknown): string {
  if (error instanceof FilesError) return REASONS[error.reason];
  if (error instanceof VaultError && error.code === 'too_large') {
    return t('In diesem Ordner liegen zu viele Dateien. Verteile sie auf mehrere Ordner.');
  }
  return messageFor(error);
}

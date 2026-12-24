import type { Change, Stored } from '@sr/client';
import { describe, expect, it, vi } from 'vitest';
import { readDrop } from '../src/archive';
import { Draft } from '../src/draft';
import { kindOf, readText } from '../src/kinds';
import {
  LOST,
  ROOT,
  buildTree,
  childCount,
  freeName,
  canMove,
  isInside,
  nameProblem,
  objectsOf,
  pathText,
  search,
  type FileMeta,
  type Meta,
} from '../src/model';

// The shared code looks at the address as soon as it is loaded.
vi.hoisted(() => {
  vi.stubGlobal('location', { pathname: '/' });
  vi.stubGlobal('addEventListener', () => {});
});

const id = (n: number): string => n.toString(16).padStart(32, '0');

/** Stands in for the server. */
class Store {
  items = new Map<string, Stored<Meta>>();
  private clock = 1000;

  apply(changes: Change<Meta>[]): void {
    for (const change of changes) {
      if (change.op === 'delete') {
        this.items.delete(change.id);
        continue;
      }
      const old = this.items.get(change.id);
      const at = this.clock++;
      this.items.set(change.id, {
        id: change.id,
        kind: change.kind ?? old?.kind ?? 'content',
        rev: (old?.rev ?? 0) + 1,
        createdAt: old?.createdAt ?? at,
        updatedAt: at,
        chunks: change.op === 'create' ? (change.chunks ?? 0) : (old?.chunks ?? 0),
        size: 0,
        ready: old?.ready ?? !(change.op === 'create' && change.chunks),
        value: change.value,
      });
    }
  }

  edit<T>(action: (draft: Draft) => T): T {
    const draft = new Draft(this.items);
    const result = action(draft);
    this.apply(draft.changes());
    return result;
  }

  finish(object: string): void {
    this.items.set(object, { ...this.items.get(object)!, ready: true });
  }

  damage(object: string): void {
    this.items.set(object, { ...this.items.get(object)!, value: null });
  }

  file(folder: string, entry: string, object: string, name: string, ready = true): void {
    const version = { id: object, size: 5, modified: 1, at: 1 };
    const meta: FileMeta = {
      v: 1,
      type: 'file',
      of: entry,
      name,
      size: 5,
      modified: 1,
      sha256: 'aa',
    };
    this.edit((draft) => {
      draft.put(folder, entry, { kind: 'file', name, versions: [version] });
      draft.newFile(object, meta, 1);
    });
    if (ready) this.finish(object);
  }

  get tree() {
    return buildTree(this.items);
  }
}

describe('tree', () => {
  it('lists folders and files by name and knows the way to them', () => {
    const store = new Store();
    const docs = store.edit((draft) => draft.newFolder(ROOT, 'Dokumente'))!;
    const inner = store.edit((draft) => draft.newFolder(docs, 'Verträge'))!;
    store.file(ROOT, id(1), id(101), 'Teil 10.txt');
    store.file(ROOT, id(2), id(102), 'Teil 9.txt');
    store.file(inner, id(3), id(103), 'Miete.pdf');
    const { tree } = store;
    expect(tree.root.files.map(({ name }) => name)).toEqual(['Teil 9.txt', 'Teil 10.txt']);
    expect(pathText(tree, inner)).toBe('Dokumente/Verträge');
    expect(pathText(tree, ROOT)).toBe('Meine Dateien');
    expect(isInside(tree, inner, docs)).toBe(true);
    expect(isInside(tree, docs, inner)).toBe(false);
    const folder = (id: string) => tree.folders.get(id)!;
    expect(canMove(tree, [folder(inner)], tree.root)).toBe(true);
    expect(canMove(tree, [folder(inner)], folder(docs))).toBe(false);
    expect(canMove(tree, [folder(docs)], folder(inner))).toBe(false);
    expect(canMove(tree, [folder(docs)], folder(docs))).toBe(false);
    expect(canMove(tree, [], tree.root)).toBe(false);
    expect(search(tree, 'mie PDF').map(({ id: found }) => found)).toEqual([id(3)]);
    expect(objectsOf(tree.folders.get(docs)!)).toEqual([id(103), inner, docs]);
  });

  it('counts two root objects of two devices as one', () => {
    const store = new Store();
    store.file(ROOT, id(1), id(101), 'eins');
    const other = new Store();
    other.file(ROOT, id(2), id(102), 'zwei');
    for (const [key, value] of other.items) store.items.set(key, value);
    expect(store.tree.roots).toHaveLength(2);
    expect(store.tree.root.files.map(({ name }) => name)).toEqual(['eins', 'zwei']);
    // A name in the second one is taken as well.
    store.edit((draft) => {
      expect(draft.isFree(ROOT, 'EINS')).toBe(false);
      expect(draft.isFree(ROOT, 'ZWEI')).toBe(false);
    });
  });

  it('shows an upload only when it is finished and keeps the old content until then', () => {
    const store = new Store();
    store.file(ROOT, id(1), id(101), 'a.txt');
    store.edit((draft) => {
      const [entryId, entry] = draft.named(ROOT, 'A.TXT')!;
      if (entry.kind !== 'file') throw new Error('no file');
      const version = { id: id(201), size: 9, modified: 2, at: 2 };
      const versions = [version, ...entry.versions.map((one) => ({ ...one, old: 2 }))];
      draft.replace(ROOT, entryId, { ...entry, versions });
      const meta: FileMeta = {
        v: 1,
        type: 'file',
        of: entryId,
        name: 'a.txt',
        size: 9,
        modified: 2,
        sha256: 'bb',
      };
      draft.newFile(id(201), meta, 1);
    });
    let node = store.tree.files.get(id(1))!;
    expect(node.current?.id).toBe(id(101));
    expect(node.open.map(({ id: one }) => one)).toEqual([id(201)]);
    store.finish(id(201));
    node = store.tree.files.get(id(1))!;
    expect(node.current?.id).toBe(id(201));
    expect(node.older.map(({ id: one }) => one)).toEqual([id(101)]);

    store.file(ROOT, id(2), id(102), 'neu.txt', false);
    expect(store.tree.files.get(id(2))?.current).toBeNull();
    expect(childCount(store.tree.root)).toBe(1);
  });

  it('finds the content of a damaged folder', () => {
    const store = new Store();
    const docs = store.edit((draft) => draft.newFolder(ROOT, 'Dokumente'))!;
    const inner = store.edit((draft) => draft.newFolder(docs, 'Innen'))!;
    store.file(docs, id(1), id(101), 'a.txt');
    store.file(inner, id(2), id(102), 'b.txt');
    store.damage(docs);
    const { tree } = store;
    expect(tree.folders.get(docs)?.damaged).toBe(true);
    const lost = tree.folders.get(LOST)!;
    expect(lost.files.map(({ name }) => name)).toEqual(['a.txt']);
    expect(lost.folders.map(({ name }) => name)).toEqual(['Innen']);
    expect(pathText(tree, inner)).toBe('Wiedergefunden/Innen');
    // They can be put somewhere again.
    store.edit((draft) => {
      const node = draft.tree.files.get(id(1))!;
      draft.put(ROOT, node.id, draft.entry(node));
      const folder = draft.tree.folders.get(inner)!;
      draft.put(ROOT, folder.id, draft.entry(folder));
    });
    expect(store.tree.folders.has(LOST)).toBe(false);
    expect(store.tree.files.get(id(1))?.parent).toBe(ROOT);
  });

  it('survives two folders that were moved into each other', () => {
    const store = new Store();
    const a = store.edit((draft) => draft.newFolder(ROOT, 'A'))!;
    const b = store.edit((draft) => draft.newFolder(ROOT, 'B'))!;
    store.edit((draft) => {
      for (const [from, to] of [
        [a, b],
        [b, a],
      ] as const) {
        const node = draft.tree.folders.get(from)!;
        draft.drop(node);
        draft.put(to, from, draft.entry(node));
      }
    });
    const { tree } = store;
    expect(tree.root.folders.map(({ name }) => name)).toEqual(['Wiedergefunden']);
    expect(tree.folders.has(a) && tree.folders.has(b)).toBe(true);
  });

  it('names what belongs to nothing', () => {
    const store = new Store();
    store.file(ROOT, id(1), id(101), 'a.txt');
    const root = store.tree.roots[0]!;
    store.damage(root);
    expect(store.tree.unknown).toEqual([root]);
    expect(store.tree.folders.get(LOST)?.files.map(({ name }) => name)).toEqual(['a.txt']);
  });
});

describe('changes', () => {
  it('writes only the folders that changed, new things first', () => {
    const store = new Store();
    const docs = store.edit((draft) => draft.newFolder(ROOT, 'Dokumente'))!;
    store.edit((draft) => draft.newFolder(ROOT, 'Unbeteiligt'));
    store.file(ROOT, id(1), id(101), 'a.txt');
    const draft = new Draft(store.items);
    const node = draft.tree.files.get(id(1))!;
    const entry = draft.entry(node);
    draft.drop(node);
    draft.put(docs, node.id, entry);
    const [root] = store.tree.roots;
    expect(draft.changes().map(({ op, id: one }) => [op, one])).toEqual(
      expect.arrayContaining([
        ['update', root],
        ['update', docs],
      ]),
    );
    expect(draft.changes()).toHaveLength(2);
    expect(new Draft(store.items).changes()).toEqual([]);
  });

  it('takes a file through the trash and back', () => {
    const store = new Store();
    const docs = store.edit((draft) => draft.newFolder(ROOT, 'Dokumente'))!;
    store.file(docs, id(1), id(101), 'a.txt');
    store.edit((draft) => draft.discard(draft.tree.files.get(id(1))!, docs, 77));
    let { tree } = store;
    expect(tree.files.has(id(1))).toBe(false);
    expect(tree.trash).toMatchObject([{ from: docs, at: 77, node: { name: 'a.txt' } }]);
    store.file(docs, id(2), id(102), 'A.txt');
    store.edit((draft) => {
      const [{ node }] = draft.tree.trash as [(typeof draft.tree.trash)[number]];
      const entry = draft.entry(node);
      draft.drop(node);
      draft.put(docs, node.id, entry);
    });
    ({ tree } = store);
    expect(tree.trash).toEqual([]);
    expect(tree.files.get(id(1))?.name).toBe('a (2).txt');
    // Nothing of the trash is left in the entry.
    expect(store.items.get(docs)?.value).not.toHaveProperty(`entries.${id(1)}.from`);
  });

  it('keeps a folder with its content in the trash', () => {
    const store = new Store();
    const docs = store.edit((draft) => draft.newFolder(ROOT, 'Dokumente'))!;
    store.file(docs, id(1), id(101), 'a.txt');
    store.edit((draft) => draft.discard(draft.tree.folders.get(docs)!, ROOT, 5));
    const { tree } = store;
    expect(tree.folders.has(docs)).toBe(false);
    expect(tree.files.has(id(1))).toBe(false);
    expect(tree.folders.has(LOST)).toBe(false);
    expect(objectsOf(tree.trash[0]!.node)).toEqual([id(101), docs]);
  });

  it('creates missing folders on the way once', () => {
    const store = new Store();
    store.edit((draft) => {
      const first = draft.ensure(ROOT, ['Reise', '2026']);
      expect(draft.ensure(ROOT, ['reise', '2026'])).toBe(first);
      expect(draft.ensure('fehlt', ['x'])).toBeNull();
    });
    expect(store.tree.root.folders).toHaveLength(1);
    expect(store.tree.root.folders[0]?.folders).toHaveLength(1);
  });
});

describe('names', () => {
  it('numbers in front of the ending', () => {
    expect(freeName('Bericht.pdf', new Set(['bericht.pdf', 'bericht (2).pdf']))).toBe(
      'Bericht (3).pdf',
    );
    expect(freeName('a.tar.gz', new Set(['a.tar.gz']))).toBe('a (2).tar.gz');
    expect(freeName('.env', new Set(['.env']))).toBe('.env (2)');
    expect(freeName('Ordner', new Set())).toBe('Ordner');
  });

  it('refuses what cannot be a name', () => {
    for (const name of ['', '  ', 'a/b', 'a\\b', '..', 'x'.repeat(201), 'a\u0000']) {
      expect(nameProblem(name)).not.toBeNull();
    }
    expect(nameProblem('Übersicht & Pläne 2026.pdf')).toBeNull();
  });
});

describe('preview', () => {
  it('chooses by the name and never shows active content as such', () => {
    expect(kindOf('a.PNG', 10)).toEqual({ name: 'image', type: 'image/png' });
    expect(kindOf('a.svg', 10)).toEqual({ name: 'text' });
    expect(kindOf('a.html', 10)).toEqual({ name: 'text' });
    expect(kindOf('a.pdf', 10)).toEqual({ name: 'pdf' });
    expect(kindOf('a.zip', 5_000_000)).toEqual({ name: 'none', reason: 'type' });
    expect(kindOf('a.mp4', 5_000_000_000)).toEqual({ name: 'none', reason: 'size' });
    expect(kindOf('LIESMICH', 100)).toEqual({ name: 'probe' });
  });

  it('reads text in different encodings and recognises other content', () => {
    const bytes = (text: string) => new TextEncoder().encode(text);
    expect(readText(bytes('Grüße'), true)).toBe('Grüße');
    expect(readText(new Uint8Array([0x47, 0x72, 0xfc, 0xdf, 0x65]), true)).toBe('Grüße');
    expect(readText(new Uint8Array([0xff, 0xfe, 0x41, 0]), true)).toBe('A');
    expect(readText(new Uint8Array([0x50, 0x4b, 3, 4, 0, 0]), true)).toBeNull();
    expect(readText(new Uint8Array([0x89, 1, 2, 3, 0xff]), true)).toBeNull();
    // Cut in the middle of a character.
    expect(readText(bytes('abcü').subarray(0, 4), false)).toBe('abc');
  });
});

describe('dropped folders', () => {
  const file = (name: string) => ({
    name,
    isFile: true,
    file: (done: (file: File) => void) => done(new File(['x'], name)),
  });
  const folder = (name: string, children: object[]) => ({
    name,
    isFile: false,
    isDirectory: true,
    createReader() {
      // Browsers hand out long lists in parts.
      const parts = children.map((child) => [child]);
      return { readEntries: (done: (part: object[]) => void) => done(parts.shift() ?? []) };
    },
  });

  it('walks through everything, also empty folders', async () => {
    const entries = [
      folder('Reise', [file('plan.txt'), folder('Bilder', [file('a.jpg')]), folder('Leer', [])]),
      file('.DS_Store'),
      file('lose.txt'),
    ];
    const items = entries.map((entry) => ({
      kind: 'file',
      webkitGetAsEntry: () => entry,
      getAsFile: () => new File(['x'], entry.name),
    }));
    const result = await readDrop({ items } as unknown as DataTransfer);
    expect(result.files.map(({ file: { name }, path }) => [...path, name].join('/'))).toEqual([
      'Reise/plan.txt',
      'Reise/Bilder/a.jpg',
      'lose.txt',
    ]);
    expect(result.folders).toEqual([['Reise', 'Leer']]);
  });
});

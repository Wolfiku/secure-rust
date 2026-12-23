import type { Items } from '@sr/client';
import { describe, expect, test } from 'vitest';
import { readList } from '../src/list';
import {
  buildLibrary,
  byMonth,
  filterPhotos,
  leftovers,
  monthSpan,
  type Meta,
  type PhotoMeta,
} from '../src/model';

const photo = (title: string, takenAt: string, more: Partial<PhotoMeta> = {}): PhotoMeta => ({
  v: 1,
  type: 'image',
  name: `${title}.jpg`,
  title,
  format: 'jpeg',
  size: 1000,
  sha256: '',
  width: 30,
  height: 20,
  takenAt,
  dateFrom: 'camera',
  favorite: false,
  place: 'none',
  edit: null,
  small: null,
  medium: null,
  ...more,
});

const DAY = 86_400_000;
const NOW = Date.parse('2026-12-23T12:00:00');

function items(entries: Record<string, Meta | null>, kinds: Record<string, string> = {}) {
  return new Map(
    Object.entries(entries).map(([id, value]) => [
      id,
      { id, value, kind: kinds[id] ?? 'content', createdAt: NOW - 3 * DAY },
    ]),
  ) as unknown as Items<Meta>;
}

describe('library', () => {
  const library = buildLibrary(
    items(
      {
        a: photo('Alt', '2025-05-01T10:00:00'),
        b: photo('Neu', '2026-12-12T10:00:00', { favorite: true }),
        c: photo('Mittel', '2026-12-01T10:00:00'),
        broken: null,
        lost: null,
        x: { v: 1, type: 'album', name: 'Reise', images: ['a', 'b', 'b', 'gone'] },
      },
      { lost: 'aux' },
    ),
  );

  test('sorts, forgets missing pictures in albums and reports damage', () => {
    expect(library.photos.map(({ id }) => id)).toEqual(['b', 'c', 'a']);
    expect(library.albums[0]!.photos.map(({ id }) => id)).toEqual(['b', 'a']);
    expect(library.albumsOf.get('c')).toBeUndefined();
    expect(library.damaged).toEqual({ photos: ['broken'], others: 1 });
  });

  test('groups by month and names a span', () => {
    expect(byMonth(library.photos).map(({ title, items: all }) => [title, all.length])).toEqual([
      ['Dezember 2026', 2],
      ['Mai 2025', 1],
    ]);
    expect(monthSpan(library.photos)).toBe('Mai 2025 bis Dezember 2026');
    expect(monthSpan(library.photos.slice(0, 2))).toBe('Dezember 2026');
    expect(monthSpan([])).toBe('');
  });

  test('finds title, album and date, every word must match', () => {
    const find = (query: string, favorites = false) =>
      filterPhotos(library.photos, { query, favorites }, library.albumsOf).map(({ id }) => id);
    expect(find('reise')).toEqual(['b', 'a']);
    expect(find('reise mai')).toEqual(['a']);
    expect(find('DEZEMBER')).toEqual(['b', 'c']);
    expect(find('', true)).toEqual(['b']);
    expect(find('nichts')).toEqual([]);
  });
});

test('only previews nobody uses are left over', () => {
  const preview = (of: string): Meta => ({ v: 1, type: 'preview', of, size: 1 });
  const all = items({
    a: photo('A', '2026-01-01T00:00:00', { small: { id: 'used', size: 1 } }),
    damaged: null,
    used: preview('a'),
    replaced: preview('a'),
    orphan: preview('gone'),
    kept: preview('damaged'),
  });
  expect(leftovers(all, NOW).sort()).toEqual(['orphan', 'replaced']);
  expect(leftovers(all, NOW - 2 * DAY)).toEqual([]);
});

describe('list of an export', () => {
  test('survives anything that is no list', () => {
    for (const text of ['', 'null', '[]', '{"images":5}', '{"images":[null,3,{"file":7}]}']) {
      expect(readList(text).size).toBe(0);
    }
  });

  test('takes over only what fits', () => {
    const list = readList(
      JSON.stringify({
        images: [
          {
            file: 'a.jpg',
            title: 'A',
            takenAt: '2026-02-30 kaputt',
            favorite: 'ja',
            place: 'kept',
            albums: ['Reise', 3],
            edit: { ratio: '__proto__', x: 7, y: 0.25, turn: 9, brightness: 500, contrast: -5 },
          },
        ],
      }),
    );
    expect(list.get('a.jpg')).toEqual({
      file: 'a.jpg',
      title: 'A',
      favorite: false,
      dateFrom: 'file',
      albums: ['Reise'],
      edit: { ratio: 'original', x: 0.5, y: 0.25, turn: 0, brightness: 0, contrast: -5 },
    });
  });
});

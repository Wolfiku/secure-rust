import { describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  vi.stubGlobal('addEventListener', () => {});
  vi.stubGlobal('location', { pathname: '/', search: '', hash: '' });
});

const { readPlaces, writePlaces } = await import('../src/workspace');

const ID = 'a'.repeat(32);

describe('addresses of the apps', () => {
  it.each([
    ['/', []],
    ['/konto', []],
    ['/verwaltung/apps', []],
    ['/notes', [['notes', '/']]],
    [`/notes/notiz/${ID}`, [['notes', `/notiz/${ID}`]]],
    ['/share', [['share', '/links']]],
    ['/share/neu', [['share', '/']]],
    [
      `/files/ordner/${ID}?neben=gallery/alben`,
      [
        ['files', `/ordner/${ID}`],
        ['gallery', '/alben'],
      ],
    ],
    [
      '/gallery?neben=share',
      [
        ['gallery', '/'],
        ['share', '/links'],
      ],
    ],
  ])('%s', (text, places) => {
    const expected = places.map(([app, path]) => ({ app, path }));
    expect(readPlaces(text)).toEqual(expected);
    if (places.length > 0) expect(writePlaces(readPlaces(text))).toBe(text);
  });

  it('never shows the same app twice', () => {
    expect(readPlaces('/notes?neben=notes/notiz/neu')).toEqual([{ app: 'notes', path: '/' }]);
  });

  it('ignores what is no app', () => {
    expect(readPlaces('/notes?neben=https://evil.example')).toHaveLength(1);
    expect(readPlaces('/notesx')).toEqual([]);
  });
});

import { describe, expect, test } from 'vitest';
import {
  DAY,
  HOUR,
  MINUTE,
  combine,
  lifetimes,
  remaining,
  shareFromPath,
  span,
  summary,
  type LinkMeta,
  type Row,
} from '../src/link';

const NOW = 1_800_000_000_000;

const meta = (share: string): LinkMeta => ({
  v: 1,
  type: 'link',
  share,
  secret: 'x',
  name: share,
  kind: 'text',
  files: 0,
  password: false,
});

const row = (id: string, change: Partial<Row> = {}): Row => ({
  id,
  state: 'ready',
  reason: null,
  opens: 0,
  maxOpens: 1,
  createdAt: NOW - 2 * HOUR,
  expiresAt: NOW + DAY,
  ...change,
});

const entry = (share: string, age = 2 * HOUR) => ({
  id: `entry-${share}`,
  createdAt: NOW - age,
  value: meta(share),
});

describe('texts', () => {
  test('time spans', () => {
    expect(span(30_000)).toBe('weniger als 1 Minute');
    expect(span(MINUTE)).toBe('1 Minute');
    expect(span(DAY - 1)).toBe('23 Stunden');
    expect(span(DAY)).toBe('1 Tag');
    expect(span(7 * DAY)).toBe('7 Tagen');
  });

  test('what happens to the content', () => {
    expect(summary(1, DAY)).toBe(
      'Nach dem ersten Öffnen wird der Inhalt gelöscht, spätestens nach 1 Tag.',
    );
    expect(summary(5, 7 * DAY)).toContain('fünften Öffnen');
    expect(summary(null, HOUR)).toBe(
      'Der Link funktioniert beliebig oft. Der Inhalt wird gelöscht nach 1 Stunde.',
    );
  });

  test('what is left for a recipient', () => {
    const left = { opens: 2, maxOpens: 5, expiresAt: NOW + 6 * DAY };
    expect(remaining(left, NOW)).toBe(
      'Der Link lässt sich noch 3-mal öffnen und verfällt in 6 Tagen.',
    );
  });

  test('choices stop at the limit of the server', () => {
    expect(lifetimes(30)).toEqual([HOUR, DAY, 7 * DAY, 30 * DAY]);
    expect(lifetimes(3)).toEqual([HOUR, DAY, 3 * DAY]);
    expect(lifetimes(90)).toEqual([HOUR, DAY, 7 * DAY, 30 * DAY, 90 * DAY]);
  });
});

describe('list', () => {
  test('puts the notes of the sender and the state on the server together', () => {
    const links = combine(
      [entry('a'), entry('b'), entry('c'), entry('d')],
      [
        row('a'),
        row('b', { state: 'closed', reason: 'opened', opens: 1 }),
        row('c', { expiresAt: NOW }),
        row('e'),
      ],
      NOW,
    );
    const endings = Object.fromEntries(links.map((link) => [link.share, link.ending]));
    expect(endings).toEqual({ a: null, b: 'opened', c: 'expired', d: 'gone', e: null });
    expect(links.find(({ share }) => share === 'e')?.meta).toBeNull();
  });

  test('leaves out what is being uploaded right now', () => {
    const young = { state: 'open' as const, createdAt: NOW - MINUTE };
    expect(combine([entry('a', MINUTE)], [row('a', young)], NOW)).toEqual([]);
    expect(combine([entry('a', MINUTE)], [], NOW)).toEqual([]);
    expect(combine([entry('a')], [row('a', { state: 'open' })], NOW)[0]?.ending).toBe('unfinished');
  });
});

test('addresses', () => {
  expect(shareFromPath('/s/AAECAwQFBgcICQoLDA0ODw')).toBe('000102030405060708090a0b0c0d0e0f');
  for (const path of ['/s/', '/s/kurz', '/', '/s/AAECAwQFBgcICQoLDA0ODw/x']) {
    expect(shareFromPath(path)).toBeNull();
  }
});

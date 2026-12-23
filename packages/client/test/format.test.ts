import { describe, expect, test } from 'vitest';
import { deviceName } from '../src/device';
import { bytes, since, when } from '../src/format';
import { safeName, uniqueName } from '../src/save';

const at = (text: string) => new Date(text).getTime();
const now = at('2026-12-23T15:00:00');

describe('German formats', () => {
  test('dates', () => {
    expect(when(at('2026-12-23T14:52:00'), { now })).toBe('Heute, 14:52');
    expect(when(at('2026-12-22T19:10:00'), { now })).toBe('Gestern, 19:10');
    expect(when(at('2026-12-21T09:00:00'), { now })).toBe('21. Dezember');
    expect(when(at('2026-12-20T11:20:00'), { now, exact: true })).toBe('20. Dezember, 11:20');
    expect(when(at('2025-12-20T11:20:00'), { now })).toBe('20. Dezember 2025');
    expect(when(at('2026-12-24T08:00:00'), { now })).toBe('Morgen, 08:00');
  });

  test('sizes', () => {
    expect(bytes(4096)).toBe('5 KB');
    expect(bytes(200_000)).toBe('200 KB');
    expect(bytes(500_000_000)).toBe('500 MB');
    expect(bytes(6_400_000)).toBe('6,4 MB');
    expect(bytes(20_000_000_000)).toBe('20 GB');
    expect(bytes(41_300_000_000)).toBe('41 GB');
  });

  test('uptime', () => {
    expect(since(now - 18 * 86_400_000, now)).toBe('18 Tagen');
    expect(since(now - 3_600_000, now)).toBe('1 Stunde');
  });
});

test('device names', () => {
  const agents: [string, number, string][] = [
    [
      'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0',
      0,
      'Firefox auf Linux',
    ],
    [
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
      5,
      'Safari auf dem iPhone',
    ],
    [
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
      5,
      'Safari auf dem iPad',
    ],
    [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0',
      0,
      'Edge auf Windows',
    ],
    ['curl/8', 0, 'Browser'],
  ];
  for (const [agent, touch, name] of agents) expect(deviceName(agent, touch)).toBe(name);
});

test('file names are safe and unique', () => {
  expect(safeName('../../etc/passwd', 'x')).toBe('etc passwd');
  expect(safeName('a: b?', 'x')).toBe('a b');
  expect(safeName('CON', 'x')).toBe('CON_');
  expect(safeName(' ... ', 'Ohne Titel')).toBe('Ohne Titel');
  const taken = new Set<string>();
  expect(['Liste', 'liste', 'Liste'].map((name) => uniqueName(name, taken))).toEqual([
    'Liste',
    'liste (2)',
    'Liste (3)',
  ]);
});

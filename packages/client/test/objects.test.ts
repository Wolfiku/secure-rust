import { beforeEach, expect, test, vi } from 'vitest';
import { api } from '../src/api';
import { Collection } from '../src/objects';

vi.mock('../src/vault', () => ({
  vault: {
    call: (_name: string, _app: string, items: { id: string }[]) =>
      Promise.resolve(items.map(({ id }) => ({ ok: true, value: id }))),
  },
}));

const item = (id: string, rev: number) => ({
  id,
  kind: 'content',
  state: 'ready',
  rev,
  createdAt: 1,
  updatedAt: 1,
  meta: '',
  chunks: 0,
  size: 1,
});

/** A server whose answers contain what was there when the request came in, but arrive later. */
function server() {
  const stored = [item('a', 1)];
  const waiting: (() => void)[] = [];
  const get = vi.spyOn(api, 'get').mockImplementation((path: string) => {
    const since = Number(/since=(\d+)/.exec(path)![1]);
    const items = stored.filter(({ rev }) => rev > since);
    const cursor = Math.max(since, ...stored.map(({ rev }) => rev));
    return new Promise((resolve) => {
      waiting.push(() => resolve({ items, cursor, more: false } as never));
    });
  });
  const answer = async () => {
    await vi.waitFor(() => expect(waiting.length).toBeGreaterThan(0));
    waiting.shift()!();
  };
  return { stored, get, answer };
}

beforeEach(() => void vi.restoreAllMocks());

test('a sync sees what was stored before it was asked for', async () => {
  const { stored, get, answer } = server();
  const collection = new Collection<string>('gallery');
  const first = collection.sync();
  stored.push(item('b', 2));
  const second = collection.sync();
  const third = collection.sync();
  await answer();
  await first;
  void answer();
  await Promise.all([second, third]);
  expect([...collection.items.value.keys()]).toEqual(['a', 'b']);
  expect(get).toHaveBeenCalledTimes(2);
});

test('nothing waiting is fetched after the collection was emptied', async () => {
  const { get, answer } = server();
  const collection = new Collection<string>('gallery');
  const first = collection.sync();
  const second = collection.sync();
  collection.clear();
  await answer();
  await Promise.all([first, second]);
  expect(get).toHaveBeenCalledTimes(1);
  expect(collection.items.value.size).toBe(0);
});

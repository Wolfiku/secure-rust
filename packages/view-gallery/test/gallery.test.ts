import { describe, expect, test } from 'vitest';
import { buildZip, readZip, split } from '@sr/client/zip';
import { layout } from '../src/layout';
import { cleanPlace, detect, hasPlace, takenAt } from '../src/metadata';
import { NO_EDIT, cutOut, finalSize, toneTable } from '../src/render';

type Bytes = Uint8Array<ArrayBuffer>;
const text = (value: string): Buffer => Buffer.from(value, 'latin1');

/** Exif with a date, coordinates and, after them, one more entry that has to survive. */
function exif(little: boolean): Buffer {
  const data = Buffer.alloc(200);
  const u16 = (value: number, at: number) =>
    little ? data.writeUInt16LE(value, at) : data.writeUInt16BE(value, at);
  const u32 = (value: number, at: number) =>
    little ? data.writeUInt32LE(value, at) : data.writeUInt32BE(value, at);
  const entry = (at: number, tag: number, type: number, count: number, value: number) => {
    u16(tag, at);
    u16(type, at + 2);
    u32(count, at + 4);
    u32(value, at + 8);
  };
  data.write(little ? 'II' : 'MM');
  u16(42, 2);
  u32(8, 4);
  u16(3, 8);
  entry(10, 0x8769, 4, 1, 60);
  entry(22, 0x8825, 4, 1, 100);
  entry(34, 0x9c9b, 4, 1, 0x01020304);
  u16(1, 60);
  entry(62, 0x9003, 2, 20, 150);
  u16(1, 100);
  entry(102, 0x0002, 5, 3, 120);
  data.fill(0x77, 120, 144);
  data.write('2026:12:12 14:03:00\0', 150, 'latin1');
  return data;
}

const segment = (marker: number, body: Buffer): Buffer => {
  const head = Buffer.from([0xff, marker, 0, 0]);
  head.writeUInt16BE(body.length + 2, 2);
  return Buffer.concat([head, body]);
};

const XMP =
  '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:Description exif:GPSLatitude="52,31.2N" dc:title="Hof">' +
  '<exif:GPSLongitude>13,24.1E</exif:GPSLongitude></rdf:Description></x:xmpmeta>';

const jpeg = (...parts: Buffer[]): Bytes =>
  Uint8Array.from(
    Buffer.concat([
      Buffer.from([0xff, 0xd8]),
      ...parts,
      Buffer.from([0xff, 0xda, 0, 2, 1, 2, 3, 0xff, 0xd9]),
    ]),
  );

describe('metadata', () => {
  test.each([true, false])('coordinates go, date and the rest stay (little: %s)', (little) => {
    const data = jpeg(segment(0xe1, Buffer.concat([text('Exif\0\0'), exif(little)])));
    const length = data.length;
    expect(detect(data)).toBe('jpeg');
    expect(takenAt(data)).toBe('2026-12-12T14:03:00');
    expect(cleanPlace(data.slice(), 'jpeg', false)).toBe('kept');
    expect(cleanPlace(data, 'jpeg', true)).toBe('removed');
    expect(data.length).toBe(length);
    expect(hasPlace(data)).toBe(false);
    expect(Buffer.from(data).includes(Buffer.alloc(8, 0x77))).toBe(false);
    expect(takenAt(data)).toBe('2026-12-12T14:03:00');
    const value = Buffer.from(little ? [4, 3, 2, 1] : [1, 2, 3, 4]);
    expect(Buffer.from(data).includes(value)).toBe(true);
    expect(cleanPlace(data, 'jpeg', true)).toBe('none');
  });

  test('coordinates in XMP and in an attached video', () => {
    const place = Buffer.concat([
      Buffer.from([0, 0, 0, 30]),
      Buffer.from([0xa9, 0x78, 0x79, 0x7a, 0, 18, 0x15, 0xc7]),
      text('+52.5200+013.4050/'),
    ]);
    const data = Uint8Array.from(
      Buffer.concat([
        jpeg(segment(0xe1, text(`http://ns.adobe.com/xap/1.0/\0${XMP}`))),
        text('ftypmp42'),
        place,
      ]),
    );
    expect(cleanPlace(data, 'jpeg', true)).toBe('removed');
    const left = Buffer.from(data).toString('latin1');
    for (const secret of ['52,31', '13,24', '+52.52', '013.40']) expect(left).not.toContain(secret);
    expect(left).toContain('dc:title="Hof"');
    expect(left).toContain('</exif:GPSLongitude>');
  });

  test('PNG gets a new checksum, compressed text is reported honestly', () => {
    const chunk = (type: string, body: Buffer): Buffer => {
      const data = Buffer.alloc(body.length + 12);
      data.writeUInt32BE(body.length);
      data.write(type, 4, 'latin1');
      body.copy(data, 8);
      return data;
    };
    const head = text('\x89PNG\r\n\x1a\n');
    const data = Uint8Array.from(
      Buffer.concat([head, chunk('eXIf', exif(false)), chunk('IEND', Buffer.alloc(0))]),
    );
    expect(detect(data)).toBe('png');
    expect(cleanPlace(data, 'png', true)).toBe('removed');
    expect(Buffer.from(data).readUInt32BE(8 + 8 + 200)).not.toBe(0);
    const packed = Uint8Array.from(
      Buffer.concat([head, chunk('iTXt', text('XML:com.adobe.xmp\0\x01\0\0\0xyz'))]),
    );
    expect(cleanPlace(packed, 'png', true)).toBe('unknown');
  });

  test('formats by content', () => {
    const box = (brand: string) =>
      Uint8Array.from(
        Buffer.concat([
          Buffer.from([0, 0, 0, 24]),
          text(`ftyp${brand}\0\0\0\0mif1`),
          Buffer.alloc(8),
        ]),
      );
    expect(detect(box('heic'))).toBe('heic');
    expect(detect(box('avif'))).toBe('avif');
    expect(detect(Uint8Array.from(text('<svg xmlns="http://www.w3.org/2000/svg">')))).toBeNull();
    expect(detect(Uint8Array.from(text('<!doctype html><html></html>')))).toBeNull();
  });

  test('random data is neither changed nor reported', () => {
    const data = new Uint8Array(3_000_000);
    for (let n = 0; n < data.length; n += 65_536) {
      crypto.getRandomValues(data.subarray(n, n + 65_536));
    }
    data.set([0xff, 0xd8, 0xff]);
    const before = data.slice();
    expect(cleanPlace(data, 'jpeg', true)).toBe('none');
    expect(Buffer.compare(Buffer.from(data), Buffer.from(before))).toBe(0);
  });
});

describe('edits', () => {
  const size = { width: 6000, height: 4000 };

  test('sizes after cutting and turning', () => {
    expect(finalSize(size, null)).toEqual(size);
    expect(finalSize(size, { ...NO_EDIT, ratio: '1:1' })).toEqual({ width: 4000, height: 4000 });
    expect(finalSize(size, { ...NO_EDIT, turn: 1 })).toEqual({ width: 4000, height: 6000 });
    expect(finalSize(size, { ...NO_EDIT, turn: 1, ratio: '16:9' })).toEqual({
      width: 4000,
      height: 2250,
    });
  });

  test('the cut-out never leaves the picture', () => {
    expect(cutOut(size, { ratio: '1:1', x: 0, y: 1 })).toEqual({
      x: 0,
      y: 0,
      width: 4000,
      height: 4000,
    });
    expect(cutOut(size, { ratio: '1:1', x: 1, y: 0.5 }).x).toBe(2000);
  });

  test('brightness and contrast', () => {
    expect(toneTable(0, 0).every((value, n) => value === n)).toBe(true);
    const strong = toneTable(0, 50);
    expect(strong[0]).toBe(0);
    expect(strong[255]).toBe(255);
    expect(strong[200]!).toBeGreaterThan(200);
    expect(toneTable(50, 0)[100]).toBe(150);
  });
});

describe('layout', () => {
  test('rows fill the width and stay in order', () => {
    const items = Array.from({ length: 5000 }, (_, n) => [1.5, 0.75, 1, 2, 9][n % 5]!);
    const { groups, height } = layout([{ title: 'a', items }], (ratio) => ratio, 1232, 210);
    const { rows } = groups[0]!;
    expect(rows.flatMap((row) => row.tiles.map((tile) => tile.item))).toEqual(items);
    for (const row of rows.slice(0, -1)) {
      const last = row.tiles.at(-1)!;
      expect(last.x + last.width).toBeCloseTo(1232, 3);
      expect(row.height).toBeGreaterThanOrEqual(209.99);
    }
    expect(height).toBeGreaterThan(rows.at(-1)!.y);
  });

  test('a wide picture alone in a narrow window', () => {
    const { groups } = layout([{ title: 'a', items: [4] }], (ratio) => ratio, 300, 128);
    expect(groups[0]!.rows[0]!.tiles[0]!.width).toBeLessThanOrEqual(300);
  });
});

describe('archives', () => {
  test('written and read again, damaged files are left out', async () => {
    const date = new Date(2026, 11, 12, 14, 3);
    const blob = (value: string) => () => Promise.resolve(new Blob([value]));
    const steps: boolean[] = [];
    const zip = await buildZip(
      [
        { path: 'Bilder/Küste.jpg', date, size: 3, open: blob('eins') },
        { path: 'kaputt.jpg', date, size: 3, open: () => Promise.reject(new Error('decrypt')) },
        { path: 'leer.txt', date, size: 0, open: blob('') },
      ],
      (_, ok) => steps.push(ok),
    );
    expect(steps).toEqual([true, false, true]);
    const items = (await readZip(zip))!;
    expect(items.map(({ path, size }) => [path, size])).toEqual([
      ['Bilder/Küste.jpg', 4],
      ['leer.txt', 0],
    ]);
    expect(await (await items[0]!.read()).text()).toBe('eins');
    expect(await readZip(new Blob(['kein Archiv']))).toBeNull();
  });

  test('a lost connection ends the export', async () => {
    const open = () => Promise.reject(new Error('offline'));
    await expect(buildZip([{ path: 'a', date: new Date(), size: 1, open }])).rejects.toThrow(
      'offline',
    );
  });

  test('split by size', () => {
    const sizes = [40, 40, 40, 200, 10].map((size) => ({ size }));
    expect(split(sizes, 100).map((group) => group.length)).toEqual([2, 1, 1, 1]);
  });
});

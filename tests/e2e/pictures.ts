import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export interface TestFile {
  name: string;
  mimeType: string;
  buffer: Buffer;
}

const folder = join(import.meta.dirname, '..', '..', 'designs', 'gallery', 'img');

/** Coordinates as a camera writes them, recognisable in every file and backup. */
export const PLACE = Buffer.from('0000003400000001000000370000000100001a2b00000064', 'hex');

/** A block with the time, the direction and, if wanted, the place of the picture. */
function exif(date: string, place: boolean, orientation: number): Buffer {
  const data = Buffer.alloc(200);
  const entry = (at: number, tag: number, type: number, count: number, value: number) => {
    data.writeUInt16BE(tag, at);
    data.writeUInt16BE(type, at + 2);
    data.writeUInt32BE(count, at + 4);
    if (type === 3) data.writeUInt16BE(value, at + 8);
    else data.writeUInt32BE(value, at + 8);
  };
  data.write('MM\0*\0\0\0\b', 'latin1');
  data.writeUInt16BE(place ? 3 : 2, 8);
  entry(10, 0x0112, 3, 1, orientation);
  entry(22, 0x8769, 4, 1, 60);
  if (place) entry(34, 0x8825, 4, 1, 100);
  data.writeUInt16BE(1, 60);
  entry(62, 0x9003, 2, 20, 150);
  data.writeUInt16BE(1, 100);
  entry(102, 0x0002, 5, 3, 120);
  if (place) PLACE.copy(data, 120);
  data.write(`${date}\0`, 150, 'latin1');
  const head = Buffer.from([0xff, 0xe1, 0, 0]);
  head.writeUInt16BE(data.length + 8, 2);
  return Buffer.concat([head, Buffer.from('Exif\0\0', 'latin1'), data]);
}

/** One of the pictures from the designs with details from a camera. */
export function picture(
  file: string,
  title: string,
  day: string,
  { place = false, orientation = 1 } = {},
): TestFile {
  const image = readFileSync(join(folder, `${file}.jpg`));
  const block = exif(`${day.replaceAll('-', ':')} 12:00:00`, place, orientation);
  return {
    name: `${title}.jpg`,
    mimeType: 'image/jpeg',
    buffer: Buffer.concat([image.subarray(0, 2), block, image.subarray(2)]),
  };
}

/** The pictures of the designs: file, title, day, album, favourite. */
export const DESIGN: [string, string, string, string, boolean][] = [
  ['a08', 'Morgennebel im Tal', '2026-12-20', 'Berge', true],
  ['a16', 'Hochhäuser, spät abends', '2026-12-18', 'Bei Nacht', false],
  ['a09', 'Lichter im Regen', '2026-12-17', 'Bei Nacht', true],
  ['a01', 'Waldkamm im Dunst', '2026-12-12', 'Berge', false],
  ['a17', 'Erster Schnee am Grat', '2026-12-06', 'Berge', false],
  ['a14', 'Milchstraße über dem Hügel', '2026-12-04', 'Bei Nacht', true],
  ['a11', 'Hügel am frühen Morgen', '2026-10-25', 'Berge', false],
  ['a02', 'Abendrot, fünf Ketten', '2026-10-24', 'Berge', true],
  ['a15', 'Sonne hinter dem Pass', '2026-10-23', 'Berge', false],
  ['a06', 'Skyline zur blauen Stunde', '2026-10-11', 'Bei Nacht', false],
  ['a07', 'Bucht von oben', '2026-08-22', 'Küste', true],
  ['a03', 'Letztes Licht am Meer', '2026-08-21', 'Küste', true],
  ['a12', 'Strand und Kiefern', '2026-08-20', 'Küste', false],
  ['a04', 'Zelten unter Sternen', '2026-08-17', 'Bei Nacht', false],
  ['a10', 'Mittag auf dem Wasser', '2026-08-16', 'Küste', false],
  ['a05', 'Große Düne', '2026-08-09', 'Dünen', false],
  ['a13', 'Dünenkamm im Abendlicht', '2026-08-08', 'Dünen', false],
];

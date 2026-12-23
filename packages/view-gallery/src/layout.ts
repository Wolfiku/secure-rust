/** Rows of pictures with equal height that fill the width. Worked out ahead of time, so that only
 *  what is visible has to exist in the page. */

export interface Tile<T> {
  item: T;
  x: number;
  width: number;
}

export interface TileRow<T> {
  y: number;
  height: number;
  tiles: Tile<T>[];
}

export interface Group<T> {
  title: string;
  items: T[];
  y: number;
  height: number;
  rows: TileRow<T>[];
}

const GAP = 4;
const HEAD = 35;
const BETWEEN = 28;
/** A lone panorama or a very tall strip must not break the rows. */
const clamp = (ratio: number): number => Math.min(Math.max(ratio, 0.4), 4);

export function layout<T>(
  sections: { title: string; items: T[] }[],
  ratioOf: (item: T) => number,
  width: number,
  target: number,
): { groups: Group<T>[]; height: number } {
  let y = 0;
  const groups = sections.map(({ title, items }) => {
    const group: Group<T> = { title, items, y, height: 0, rows: [] };
    let row: { item: T; ratio: number }[] = [];
    let sum = 0;
    let top = HEAD;
    const close = (full: boolean) => {
      const space = width - GAP * (row.length - 1);
      // An unfinished row grows only a little, a single picture never beyond the width.
      const height = Math.min(space / sum, full ? Infinity : target * 1.05);
      let x = 0;
      const tiles = row.map(({ item, ratio }) => {
        const tile = { item, x, width: ratio * height };
        x += tile.width + GAP;
        return tile;
      });
      group.rows.push({ y: top, height, tiles });
      top += height + GAP;
      row = [];
      sum = 0;
    };
    for (const item of items) {
      const ratio = clamp(ratioOf(item));
      if (row.length > 0 && (sum + ratio) * target + GAP * row.length > width) close(true);
      row.push({ item, ratio });
      sum += ratio;
    }
    if (row.length > 0) close(false);
    group.height = top - GAP;
    y += group.height + BETWEEN;
    return group;
  });
  return { groups, height: Math.max(0, y - BETWEEN) };
}

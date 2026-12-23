import type { PhotoMeta } from './model';
import { NO_EDIT, RATIOS, type Edit } from './render';

/** What an archive says about one picture. */
export type Listed = Pick<
  PhotoMeta,
  'name' | 'title' | 'takenAt' | 'dateFrom' | 'favorite' | 'place' | 'edit'
> & { file: string; edited?: string; albums: string[] };

const text = (value: unknown, limit = 500): string | undefined =>
  typeof value === 'string' ? value.slice(0, limit) : undefined;

const within = (value: unknown, low: number, high: number, fallback: number): number =>
  typeof value === 'number' && value >= low && value <= high ? value : fallback;

function readEdit(value: unknown): Edit | null {
  if (typeof value !== 'object' || value === null) return null;
  const raw = value as Record<string, unknown>;
  const ratio = Object.keys(RATIOS).find((key) => key === raw.ratio) as Edit['ratio'] | undefined;
  return {
    ratio: ratio ?? NO_EDIT.ratio,
    x: within(raw.x, 0, 1, 0.5),
    y: within(raw.y, 0, 1, 0.5),
    turn: Math.floor(within(raw.turn, 0, 3, 0)) as Edit['turn'],
    brightness: within(raw.brightness, -50, 50, 0),
    contrast: within(raw.contrast, -50, 50, 0),
  };
}

/** The list comes from a file, so nothing in it is taken as given. */
export function readList(content: string): Map<string, Partial<Listed>> {
  const result = new Map<string, Partial<Listed>>();
  let raw: unknown;
  try {
    raw = JSON.parse(content);
  } catch {
    return result;
  }
  const images = (raw as { images?: unknown } | null)?.images;
  if (!Array.isArray(images)) return result;
  for (const image of images as Record<string, unknown>[]) {
    const file = text(image?.file, 1000);
    if (!file) continue;
    const takenAt = text(image.takenAt);
    const entry: Partial<Listed> = {
      file,
      favorite: image.favorite === true,
      edit: readEdit(image.edit),
      dateFrom: image.dateFrom === 'camera' ? 'camera' : 'file',
      albums: Array.isArray(image.albums)
        ? image.albums.flatMap((album) => text(album, 200) ?? [])
        : [],
    };
    const title = text(image.title);
    const name = text(image.name);
    const edited = text(image.edited, 1000);
    if (title !== undefined) entry.title = title;
    if (name !== undefined) entry.name = name;
    if (edited !== undefined) entry.edited = edited;
    if (image.place === 'removed') entry.place = 'removed';
    if (takenAt && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/.test(takenAt) && Date.parse(takenAt)) {
      entry.takenAt = takenAt;
    }
    result.set(file, entry);
  }
  return result;
}

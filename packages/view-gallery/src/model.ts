import type { Items, Stored } from '@sr/client';
import { locale, t } from '@sr/text';
import type { Format, Place } from './metadata';
import type { Edit } from './render';

export interface PreviewRef {
  id: string;
  size: number;
}

export interface PhotoMeta {
  v: 1;
  type: 'image';
  /** Name of the file it came from. */
  name: string;
  title: string;
  format: Format;
  size: number;
  /** Of the stored original, to recognise a picture that is here already. */
  sha256: string;
  /** Of the upright original, 0 if this browser could not read it. */
  width: number;
  height: number;
  /** Local time without zone: "2026-12-12T14:03:00". */
  takenAt: string;
  dateFrom: 'camera' | 'file';
  favorite: boolean;
  place: Place;
  edit: Edit | null;
  small: PreviewRef | null;
  medium: PreviewRef | null;
}

export interface PreviewMeta {
  v: 1;
  type: 'preview';
  /** The picture it belongs to. */
  of: string;
  size: number;
}

export interface AlbumMeta {
  v: 1;
  type: 'album';
  name: string;
  images: string[];
}

export type Meta = PhotoMeta | PreviewMeta | AlbumMeta;

export interface Photo extends PhotoMeta {
  id: string;
}

export interface Album {
  id: string;
  name: string;
  /** Newest first, without pictures that no longer exist. */
  photos: Photo[];
}

export interface Library {
  /** Newest first. */
  photos: Photo[];
  byId: ReadonlyMap<string, Photo>;
  albums: Album[];
  albumsOf: ReadonlyMap<string, Album[]>;
  /** Pictures and albums that cannot be decrypted. */
  damaged: { photos: string[]; others: number };
}

const byName = new Intl.Collator(locale, { numeric: true });
const cache = new WeakMap<PhotoMeta, Photo>();

function photoOf(id: string, meta: PhotoMeta): Photo {
  let photo = cache.get(meta);
  if (!photo) {
    photo = { ...meta, id };
    cache.set(meta, photo);
  }
  return photo;
}

const newest = (a: Photo, b: Photo): number =>
  a.takenAt === b.takenAt ? (a.id < b.id ? -1 : 1) : a.takenAt < b.takenAt ? 1 : -1;

export function buildLibrary(items: Items<Meta>): Library {
  const photos: Photo[] = [];
  const found: { id: string; meta: AlbumMeta }[] = [];
  const damaged: Library['damaged'] = { photos: [], others: 0 };
  for (const { id, kind, value } of items.values()) {
    if (value?.type === 'image') photos.push(photoOf(id, value));
    else if (value?.type === 'album') found.push({ id, meta: value });
    else if (!value) {
      if (kind === 'content') damaged.photos.push(id);
      else damaged.others++;
    }
  }
  photos.sort(newest);
  const byId = new Map(photos.map((photo) => [photo.id, photo]));
  const albumsOf = new Map<string, Album[]>();
  const albums = found
    .map(({ id, meta }): Album => {
      const inside = [...new Set(meta.images)].flatMap((image) => byId.get(image) ?? []);
      return { id, name: meta.name, photos: inside.sort(newest) };
    })
    .sort((a, b) => byName.compare(a.name, b.name));
  for (const album of albums) {
    for (const { id } of album.photos) albumsOf.set(id, [...(albumsOf.get(id) ?? []), album]);
  }
  return { photos, byId, albums, albumsOf, damaged };
}

const TWO_DAYS = 2 * 86_400_000;

/** Previews whose picture never arrived or that an edit has replaced. Young ones may belong to
 *  something that another device is doing right now. */
export function leftovers(items: Items<Meta>, now = Date.now()): string[] {
  const result: string[] = [];
  for (const { id, value, createdAt } of items.values()) {
    if (value?.type !== 'preview' || now - createdAt < TWO_DAYS) continue;
    const owner = items.get(value.of) as Stored<Meta> | undefined;
    // A damaged picture keeps its previews, a backup may bring it back.
    if (owner && owner.value?.type !== 'image') continue;
    const used = owner?.value?.type === 'image' ? [owner.value.small, owner.value.medium] : [];
    if (!used.some((ref) => ref?.id === id)) result.push(id);
  }
  return result;
}

const month = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' });
const monthOnly = new Intl.DateTimeFormat(locale, { month: 'long' });
const day = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric' });

export const monthOf = ({ takenAt }: Photo): string => month.format(new Date(takenAt));
export const dayOf = ({ takenAt }: Photo): string => day.format(new Date(takenAt));

/** "Dezember 2026", "Oktober bis Dezember 2026", "Mai 2024 bis Januar 2026". */
export function monthSpan(photos: Photo[]): string {
  const last = photos[0];
  const first = photos.at(-1);
  if (!first || !last) return '';
  if (first.takenAt.slice(0, 7) === last.takenAt.slice(0, 7)) return monthOf(last);
  const sameYear = first.takenAt.slice(0, 4) === last.takenAt.slice(0, 4);
  const start = sameYear ? monthOnly.format(new Date(first.takenAt)) : monthOf(first);
  return t('{0} bis {1}', start, monthOf(last));
}

/** Spanish writes months in lower case, but not at the beginning. */
const heading = (text: string): string => text.charAt(0).toLocaleUpperCase(locale) + text.slice(1);

export function byMonth(photos: Photo[]): { title: string; items: Photo[] }[] {
  const groups: { key: string; title: string; items: Photo[] }[] = [];
  for (const photo of photos) {
    const key = photo.takenAt.slice(0, 7);
    const group = groups.at(-1);
    if (group?.key === key) group.items.push(photo);
    else groups.push({ key, title: heading(monthOf(photo)), items: [photo] });
  }
  return groups;
}

/** The favourites as a list, next to those with the id of an album. */
export const FAVORITES = 'favoriten';

export function searchPhotos(
  photos: Photo[],
  query: string,
  albumsOf: Library['albumsOf'],
): Photo[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return photos;
  return photos.filter((photo) => {
    const albums = albumsOf.get(photo.id)?.map(({ name }) => name) ?? [];
    const text = [photo.title, photo.name, dayOf(photo), ...albums].join('\n').toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

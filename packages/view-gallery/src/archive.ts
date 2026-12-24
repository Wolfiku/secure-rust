import {
  count,
  readZip,
  uniqueName,
  type Collected,
  type Importable,
  type ZipSource,
} from '@sr/client';
import { t } from '@sr/text';
import { UnreadableError, fileTitle, type Gallery } from './gallery';
import { EXTENSION } from './metadata';
import { readList, type Listed } from './list';
import type { Photo } from './model';
import type { Incoming } from './uploads';

const LIST = 'gallery.json';
const LIST_LIMIT = 50_000_000;

/** Originals by month, edited pictures next to them, and a list with everything that does not fit
 *  into a picture file. */
export function collectPhotos(gallery: Gallery, photos: Photo[], folder = ''): Collected {
  const { albumsOf } = gallery.library.value;
  const taken = new Set<string>();
  const listed = new Map<ZipSource, Listed>();
  const sources: ZipSource[] = [];
  const lost = new Set<string>();
  const watch = async (photo: Photo, open: () => Promise<Blob | null>) => {
    try {
      return await open();
    } catch (error) {
      lost.add(photo.id);
      throw error;
    }
  };
  for (const photo of photos) {
    const base = `${photo.takenAt.slice(0, 7)}/${fileTitle(photo)}`;
    const date = new Date(photo.takenAt);
    const { size, edit } = photo;
    const path = `${uniqueName(base, taken)}.${EXTENSION[photo.format]}`;
    const entry: Listed = {
      file: path,
      name: photo.name,
      title: photo.title,
      takenAt: photo.takenAt,
      dateFrom: photo.dateFrom,
      favorite: photo.favorite,
      place: photo.place,
      edit,
      albums: (albumsOf.get(photo.id) ?? []).map((album) => album.name),
    };
    const source: ZipSource = {
      path: folder + path,
      date,
      size,
      open: () => watch(photo, () => gallery.original(photo)),
    };
    sources.push(source);
    if (edit) {
      entry.edited = `${uniqueName(t('{0} (bearbeitet)', base), taken)}.jpg`;
      sources.push({
        path: folder + entry.edited,
        date,
        size,
        open: () =>
          watch(photo, async () => {
            try {
              return (await gallery.finished(photo)).blob;
            } catch (error) {
              // The original is in the archive all the same.
              if (error instanceof UnreadableError) return null;
              throw error;
            }
          }),
      });
    }
    listed.set(source, entry);
  }
  return {
    sources,
    describe(group) {
      const images = group.flatMap((source) => listed.get(source) ?? []);
      if (images.length === 0) return [];
      const text = JSON.stringify({ app: 'secure-rust-gallery', version: 1, images }, null, 1);
      const blob = new Blob([text], { type: 'application/json' });
      const open = () => Promise.resolve(blob);
      return [{ path: folder + LIST, date: new Date(), size: blob.size, open }];
    },
    finish() {
      const text = t('{0} exportiert.', count(photos.length - lost.size, '{0} Bild', '{0} Bilder'));
      if (lost.size === 0) return text;
      return t('{0} Nicht lesbar: {1}.', text, count(lost.size, '{0} Bild', '{0} Bilder'));
    },
  };
}

const PICTURE = /\.(jpe?g|png|webp|gif|hei[cf]|avif)$/i;

export const fromFile = (file: File, removePlace: boolean, albums: string[] = []): Incoming => ({
  name: file.name,
  size: file.size,
  modified: file.lastModified,
  removePlace,
  albums,
  read: () => Promise.resolve(file),
});

/** Hands pictures and archives over to the upload queue. */
export async function importPhotos(
  gallery: Gallery,
  chosen: Importable[],
): Promise<{ added: number; skipped: number }> {
  let skipped = 0;
  const sources: Incoming[] = [];
  const ids = new Map<string, string>();
  const albumId = async (name: string): Promise<string> => {
    const known =
      ids.get(name) ?? gallery.library.value.albums.find((album) => album.name === name)?.id;
    const id = known ?? (await gallery.createAlbum(name));
    ids.set(name, id);
    return id;
  };
  await gallery.ready();
  for (const source of chosen) {
    if (source instanceof File && !/\.zip$/i.test(source.name)) {
      sources.push(fromFile(source, true));
      continue;
    }
    const items = source instanceof File ? await readZip(source) : source;
    if (!items) {
      skipped++;
      continue;
    }
    const list = items.find(({ path }) => path === LIST);
    const known = readList(list && list.size < LIST_LIMIT ? await (await list.read()).text() : '');
    const edited = new Set([...known.values()].map((entry) => entry.edited));
    for (const item of items) {
      const { path, size } = item;
      if (path === LIST || path.endsWith('/') || edited.has(path)) continue;
      if (!PICTURE.test(path) || path.includes('__MACOSX/')) {
        skipped++;
        continue;
      }
      const entry = known.get(path);
      const albums: string[] = [];
      for (const name of entry?.albums ?? []) albums.push(await albumId(name));
      sources.push({
        name: path.split('/').at(-1) ?? path,
        size,
        modified: source instanceof File ? source.lastModified : item.modified || Date.now(),
        removePlace: !entry,
        albums,
        read: () => item.read(),
        ...(entry && { restored: entry }),
      });
    }
  }
  gallery.uploads.add(sources);
  return { added: sources.length, skipped };
}

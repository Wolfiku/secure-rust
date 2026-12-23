import { count, readZip, saveZips, uniqueName, type ZipSource } from '@sr/client';
import { UnreadableError, fileTitle, type Gallery } from './gallery';
import { EXTENSION } from './metadata';
import { readList, type Listed } from './list';
import type { Photo } from './model';
import type { Incoming } from './uploads';

const LIST = 'gallery.json';
const LIST_LIMIT = 50_000_000;

const today = (): string => new Date().toLocaleDateString('sv-SE');

/** Originals by month, edited pictures next to them, and a list with everything that does not fit
 *  into a picture file. */
export async function exportPhotos(
  gallery: Gallery,
  photos: Photo[],
  name: string,
  progress: (done: number, total: number) => void,
): Promise<string> {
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
      path,
      date,
      size,
      open: () => watch(photo, () => gallery.original(photo)),
    };
    sources.push(source);
    if (edit) {
      entry.edited = `${uniqueName(`${base} (bearbeitet)`, taken)}.jpg`;
      sources.push({
        path: entry.edited,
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
  const { archives } = await saveZips(`${name}-${today()}`, sources, progress, (group) => {
    const text = JSON.stringify(
      { app: 'secure-rust-gallery', version: 1, images: group.flatMap((s) => listed.get(s) ?? []) },
      null,
      1,
    );
    const blob = new Blob([text], { type: 'application/json' });
    return { path: LIST, date: new Date(), size: blob.size, open: () => Promise.resolve(blob) };
  });
  const parts = [`${count(photos.length - lost.size, 'Bild', 'Bilder')} exportiert.`];
  if (archives > 1) parts.push(`Der Export besteht aus ${archives} Dateien.`);
  if (lost.size > 0) parts.push(`Nicht lesbar: ${count(lost.size, 'Bild', 'Bilder')}.`);
  return parts.join(' ');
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
  files: File[],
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
  for (const file of files) {
    if (!/\.zip$/i.test(file.name)) {
      sources.push(fromFile(file, true));
      continue;
    }
    const items = await readZip(file);
    if (!items) {
      skipped++;
      continue;
    }
    const list = items.find(({ path }) => path === LIST);
    const known = readList(list && list.size < LIST_LIMIT ? await (await list.read()).text() : '');
    const edited = new Set([...known.values()].map((entry) => entry.edited));
    for (const item of items) {
      const { path, size } = item;
      if (path === LIST || edited.has(path)) continue;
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
        modified: file.lastModified,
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

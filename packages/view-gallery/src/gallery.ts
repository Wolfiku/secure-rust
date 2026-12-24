import {
  Collection,
  Fresh,
  OfflineError,
  Store,
  Upload,
  newId,
  readObject,
  uniqueName,
  type Session,
} from '@sr/client';
import { safeName } from '@sr/client/save';
import type { Shareable } from '@sr/shell';
import { t } from '@sr/text';
import { EXTENSION, MIME } from './metadata';
import {
  FAVORITES,
  buildLibrary,
  leftovers,
  searchPhotos,
  type AlbumMeta,
  type Library,
  type Meta,
  type Photo,
  type PhotoMeta,
} from './model';
import { Previews } from './previews';
import { NO_EDIT, decode, fullSize, isPlain, previews, type Edit } from './render';
import { Uploads, previewPieces } from './uploads';

/** Address of a list, see `Gallery.visible`. */
export const pathOfList = (place: string | null): string =>
  place === null ? '/' : place === FAVORITES ? `/${FAVORITES}` : `/album/${place}`;

/** Address of a picture that is opened from this list. */
export const pathOfPhoto = (place: string | null, id: string): string =>
  place === null ? `/bild/${id}` : `${pathOfList(place)}/${id}`;

/** This browser cannot open the format. */
export class UnreadableError extends Error {}

/** All pictures and albums of the signed-in user and everything that can be done with them. */
export class Gallery {
  readonly collection = new Collection<Meta>('gallery');
  readonly library = new Store<Library>(buildLibrary(new Map()));
  readonly fresh: Fresh;
  readonly previews = new Previews();
  readonly uploads: Uploads;
  /** Kept here, so that coming back from a picture shows the same list at the same place. */
  readonly query = new Store('');
  readonly scroll = new Map<string, number>();
  private tidied = false;

  constructor(session: Session) {
    this.collection.items.subscribe(() =>
      this.library.set(buildLibrary(this.collection.items.value)),
    );
    this.fresh = new Fresh(session, 'gallery', () => this.sync());
    session.onUnlock(() => void this.fresh.refresh());
    session.onLock(() => {
      this.collection.clear();
      this.previews.clear();
      this.query.set('');
      this.scroll.clear();
      this.tidied = false;
    });
    this.uploads = new Uploads(this, session);
  }

  private async sync(): Promise<void> {
    await this.collection.sync();
    if (this.tidied) return;
    this.tidied = true;
    await this.collection.removeMany(leftovers(this.collection.items.value)).catch(() => {});
  }

  /** Waits until everything is known that is stored. */
  async ready(): Promise<void> {
    if (!this.collection.loaded.value) await this.collection.sync();
  }

  /** All pictures, the favourites or an album, by its id. `keep` stays among the favourites. */
  visible(place: string | null, query: string, keep?: string): Photo[] {
    const { photos, albums, albumsOf } = this.library.value;
    let list = photos;
    if (place === FAVORITES) list = photos.filter(({ id, favorite }) => favorite || id === keep);
    else if (place) list = albums.find(({ id }) => id === place)?.photos ?? [];
    return searchPhotos(list, query, albumsOf);
  }

  private changePhotos(ids: Iterable<string>, edit: (meta: PhotoMeta) => PhotoMeta): Promise<void> {
    return this.collection.change(ids, (meta) => (meta.type === 'image' ? edit(meta) : meta));
  }

  private changeAlbum(id: string, edit: (meta: AlbumMeta) => AlbumMeta): Promise<void> {
    return this.collection.change([id], (meta) => (meta.type === 'album' ? edit(meta) : meta));
  }

  setFavorite(ids: Iterable<string>, favorite: boolean): Promise<void> {
    return this.changePhotos(ids, (meta) =>
      meta.favorite === favorite ? meta : { ...meta, favorite },
    );
  }

  rename(id: string, title: string): Promise<void> {
    return this.changePhotos([id], (meta) => (meta.title === title ? meta : { ...meta, title }));
  }

  /** Deletes the pictures with their previews and takes them out of all albums. */
  async remove(ids: Iterable<string>): Promise<void> {
    const gone = new Set(ids);
    const { byId, albums } = this.library.value;
    const all = [...gone].flatMap((id) => {
      const photo = byId.get(id);
      return [id, ...[photo?.small?.id, photo?.medium?.id].filter((part) => part !== undefined)];
    });
    const touched = albums.filter(({ photos }) => photos.some(({ id }) => gone.has(id)));
    await this.collection.removeMany(all);
    for (const { id } of touched) {
      await this.changeAlbum(id, (meta) => ({
        ...meta,
        images: meta.images.filter((image) => !gone.has(image)),
      }));
    }
  }

  async createAlbum(name: string, images: string[] = []): Promise<string> {
    const id = newId();
    await this.collection.create(id, { v: 1, type: 'album', name: name.trim(), images }, 'aux');
    return id;
  }

  renameAlbum(id: string, name: string): Promise<void> {
    return this.changeAlbum(id, (meta) => ({ ...meta, name: name.trim() }));
  }

  removeAlbum(id: string): Promise<void> {
    return this.collection.removeMany([id]);
  }

  addTo(album: string, images: Iterable<string>): Promise<void> {
    const added = [...images];
    return this.changeAlbum(album, (meta) => {
      const missing = added.filter((id) => !meta.images.includes(id));
      return missing.length > 0 ? { ...meta, images: [...meta.images, ...missing] } : meta;
    });
  }

  takeFrom(album: string, images: Iterable<string>): Promise<void> {
    const taken = new Set(images);
    return this.changeAlbum(album, (meta) => ({
      ...meta,
      images: meta.images.filter((id) => !taken.has(id)),
    }));
  }

  async setAlbums(photo: string, wanted: ReadonlySet<string>): Promise<void> {
    const { albums, albumsOf } = this.library.value;
    const now = new Set((albumsOf.get(photo) ?? []).map(({ id }) => id));
    for (const { id } of albums) {
      if (wanted.has(id) && !now.has(id)) await this.addTo(id, [photo]);
      if (!wanted.has(id) && now.has(id)) await this.takeFrom(id, [photo]);
    }
  }

  original(photo: Photo, signal?: AbortSignal): Promise<Blob> {
    return readObject('gallery', photo.id, photo.size, MIME[photo.format], signal);
  }

  /** Writes new previews first, so that the picture never points to something missing. */
  async saveEdit(photo: Photo, source: ImageBitmap, edit: Edit, title: string): Promise<void> {
    const next = isPlain(edit) ? null : edit;
    const missing = !photo.small || !photo.medium;
    if (!missing && JSON.stringify(next) === JSON.stringify(photo.edit)) {
      if (title !== photo.title) await this.changePhotos([photo.id], (m) => ({ ...m, title }));
      return;
    }
    const drawn = await previews(source, next);
    if (!drawn) throw new UnreadableError();
    const { pieces, small, medium } = previewPieces(photo.id, drawn);
    const upload = await Upload.prepare(pieces);
    // Someone is waiting in front of the screen, so a lost connection is reported after a while.
    try {
      await upload.run(AbortSignal.timeout(60_000));
    } catch (error) {
      throw upload.offline.value ? new OfflineError() : error;
    }
    const fresh = [small.id, medium.id];
    try {
      await this.changePhotos([photo.id], (meta) => ({
        ...meta,
        title,
        edit: next,
        small,
        medium,
        width: source.width,
        height: source.height,
      }));
    } catch (error) {
      void this.collection.removeMany(fresh).catch(() => {});
      throw error;
    }
    await this.collection.sync();
    const old = [photo.small?.id, photo.medium?.id].filter((id) => id !== undefined);
    // Unused ones are found later, failing here must not look like a failed edit.
    await this.collection.removeMany(old).catch(() => {});
  }

  /** For formats that the browser used for uploading could not read. */
  async makePreview(photo: Photo): Promise<void> {
    const image = await decode(await this.original(photo));
    if (!image) throw new UnreadableError();
    await this.saveEdit(photo, image, photo.edit ?? NO_EDIT, photo.title);
    image.close();
  }

  /** Reads the pictures only when somebody wants the link. */
  toShare(photos: Photo[]): Shareable {
    const [first] = photos;
    return {
      title: photos.length === 1 ? fileTitle(first!) : t('{0} Bilder', photos.length),
      content: {
        kind: 'files',
        size: photos.reduce((sum, { size }) => sum + size, 0),
        read: async (signal) => {
          const taken = new Set<string>();
          const files: File[] = [];
          for (const photo of photos) {
            signal.throwIfAborted();
            const { blob, extension } = await this.finished(photo);
            files.push(new File([blob], `${uniqueName(fileTitle(photo), taken)}.${extension}`));
          }
          return files;
        },
      },
    };
  }

  /** The picture as it is shown, with edits in full size. */
  async finished(photo: Photo): Promise<{ blob: Blob; extension: string }> {
    const original = await this.original(photo);
    if (!photo.edit) return { blob: original, extension: EXTENSION[photo.format] };
    const image = await decode(original);
    const blob = image && (await fullSize(image, photo.edit));
    image?.close();
    if (!blob) throw new UnreadableError();
    return { blob, extension: 'jpg' };
  }
}

export const fileTitle = (photo: Photo): string => safeName(photo.title, t('Ohne Titel'));

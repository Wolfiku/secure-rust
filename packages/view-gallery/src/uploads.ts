import {
  Refused,
  QueueEntry,
  Store,
  Upload,
  UploadQueue,
  newId,
  type Piece,
  type Session,
} from '@sr/client';
import { t } from '@sr/text';
import type { Gallery } from './gallery';
import { MIME, cleanPlace, detect, takenAt } from './metadata';
import type { PhotoMeta, PreviewMeta, PreviewRef } from './model';
import { decode, previews } from './render';

export const MAX_SIZE = 100_000_000;

/** A picture on its way in, from the disk or from an archive. */
export interface Incoming {
  name: string;
  size: number;
  modified: number;
  removePlace: boolean;
  /** Ids of the albums it goes into. */
  albums: string[];
  read(): Promise<Blob>;
  /** What an own export knows about it. */
  restored?: Partial<
    Pick<PhotoMeta, 'title' | 'favorite' | 'edit' | 'takenAt' | 'dateFrom' | 'place' | 'name'>
  >;
}

export class Entry extends QueueEntry {
  readonly thumb = new Store<string | null>(null);

  constructor(readonly source: Incoming) {
    super(source.name, source.size);
  }

  override drop(): void {
    if (this.thumb.value) URL.revokeObjectURL(this.thumb.value);
    this.thumb.set(null);
  }
}

const pad = (value: number): string => String(value).padStart(2, '0');

export function localTime(at: number): string {
  const date = new Date(at);
  const days = [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join('-');
  const clock = [date.getHours(), date.getMinutes(), date.getSeconds()].map(pad).join(':');
  return `${days}T${clock}`;
}

const hex = (data: ArrayBuffer): string =>
  Array.from(new Uint8Array(data), (byte) => byte.toString(16).padStart(2, '0')).join('');

/** Both previews of one picture as objects of their own. */
export function previewPieces(
  of: string,
  images: { small: Blob; medium: Blob },
): { pieces: Piece[]; small: PreviewRef; medium: PreviewRef } {
  const make = (source: Blob): Piece => ({
    id: newId(),
    app: 'gallery',
    kind: 'aux',
    source,
    value: { v: 1, type: 'preview', of, size: source.size } satisfies PreviewMeta,
  });
  const small = make(images.small);
  const medium = make(images.medium);
  return {
    pieces: [small, medium],
    small: { id: small.id, size: images.small.size },
    medium: { id: medium.id, size: images.medium.size },
  };
}

/** Brings pictures in and puts them into their albums. */
export class Uploads extends UploadQueue<Entry> {
  private turn: Promise<unknown> = Promise.resolve();
  /** Pictures that still have to be put into their album. */
  private unfiled = new Map<string, Set<string>>();

  constructor(
    private gallery: Gallery,
    session: Session,
  ) {
    super(session);
    addEventListener('online', () => void this.file());
  }

  protected get usable(): boolean {
    return this.gallery.fresh.usable;
  }

  protected override get unfinished(): boolean {
    return this.active || this.unfiled.size > 0;
  }

  add(sources: Incoming[]): void {
    this.push(sources.map((source) => new Entry(source)));
  }

  protected override start(): void {
    void this.file();
    super.start();
  }
  /** Decoding large pictures needs a lot of memory, so only one at a time. */
  private alone<T>(action: () => Promise<T>): Promise<T> {
    const result = this.turn.then(action);
    this.turn = result.catch(() => {});
    return result;
  }

  protected async handle(entry: Entry): Promise<void> {
    const prepared = await this.alone(() => this.prepare(entry));
    if (!prepared) {
      entry.state.set({ name: 'known' });
      return;
    }
    const { id, upload, preview } = prepared;
    await this.send(entry, upload);
    entry.state.set({ name: 'saved', ...(!preview && { note: t('ohne Vorschau') }) });
    this.putInto(entry.source.albums, id);
    await this.gallery.fresh.refresh();
    if (!this.active) await this.file();
  }

  /** Null if the picture is here already. */
  private async prepare(
    entry: Entry,
  ): Promise<{ id: string; upload: Upload; preview: boolean } | null> {
    const { source, abort } = entry;
    // New for every attempt: an id must never be used with two different keys.
    const id = newId();
    abort.signal.throwIfAborted();
    if (source.size > MAX_SIZE) throw new Refused(t('Zu groß, höchstens 100 MB'));
    let data: Uint8Array<ArrayBuffer>;
    try {
      data = new Uint8Array(await (await source.read()).arrayBuffer());
    } catch {
      throw new Refused(t('Die Datei ließ sich nicht lesen'), false);
    }
    const format = detect(data);
    if (!format) throw new Refused(t('Kein Bild, das Gallery speichern kann'));
    entry.size = data.length;
    const { restored } = source;
    const place = cleanPlace(data, format, source.removePlace);
    const camera = takenAt(data);
    const sha256 = hex(await crypto.subtle.digest('SHA-256', data));
    await this.gallery.ready();
    const twin = this.twin(sha256, entry);
    if (twin) {
      this.putInto(source.albums, twin);
      return null;
    }
    this.sending.set(entry, { id, sha256 });

    const original = new Blob([data], { type: MIME[format] });
    const image = await decode(original);
    const edit = restored?.edit ?? null;
    const drawn = image && (await previews(image, edit));
    if (drawn) entry.thumb.set(URL.createObjectURL(drawn.small));
    const { pieces, small, medium } = drawn
      ? previewPieces(id, drawn)
      : { pieces: [], small: null, medium: null };
    const meta: PhotoMeta = {
      v: 1,
      type: 'image',
      name: restored?.name ?? source.name,
      title: restored?.title ?? source.name.replace(/\.[^.]+$/, ''),
      format,
      size: data.length,
      sha256,
      width: image?.width ?? 0,
      height: image?.height ?? 0,
      takenAt: restored?.takenAt ?? camera ?? localTime(source.modified),
      dateFrom: restored?.dateFrom ?? (camera ? 'camera' : 'file'),
      favorite: restored?.favorite ?? false,
      place: place === 'none' && restored?.place === 'removed' ? 'removed' : place,
      edit,
      small,
      medium,
    };
    image?.close();
    abort.signal.throwIfAborted();
    // The original comes last: a picture appears only when everything belonging to it is there.
    const all: Piece[] = [
      ...pieces,
      { id, app: 'gallery', kind: 'content', source: original, value: meta },
    ];
    return { id, upload: await Upload.prepare(all), preview: drawn !== null };
  }

  private sending = new WeakMap<Entry, { id: string; sha256: string }>();

  private twin(sha256: string, self: Entry): string | null {
    const stored = this.gallery.library.value.photos.find((photo) => photo.sha256 === sha256);
    if (stored) return stored.id;
    for (const entry of this.entries.value) {
      const other = this.sending.get(entry);
      if (
        entry !== self &&
        other?.sha256 === sha256 &&
        ['sending', 'saved'].includes(entry.state.value.name)
      ) {
        return other.id;
      }
    }
    return null;
  }

  private putInto(albums: string[], image: string): void {
    for (const album of albums) {
      this.unfiled.set(album, (this.unfiled.get(album) ?? new Set()).add(image));
      // Together with others, because an album is written as a whole every time.
      this.filing ??= setTimeout(() => void this.file(), 2000);
    }
  }

  private filing: ReturnType<typeof setTimeout> | null = null;

  private async file(): Promise<void> {
    if (this.filing) clearTimeout(this.filing);
    this.filing = null;
    if (!this.gallery.fresh.usable) return;
    for (const [album, images] of [...this.unfiled]) {
      this.unfiled.delete(album);
      try {
        await this.gallery.ready();
        await this.gallery.addTo(album, images);
      } catch {
        for (const image of images) this.putInto([album], image);
      }
    }
  }
}

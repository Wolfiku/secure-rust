import {
  ApiError,
  OfflineError,
  Store,
  Upload,
  VaultError,
  messageFor,
  newId,
  type Piece,
  type Session,
} from '@sr/client';
import type { Gallery } from './gallery';
import { MIME, cleanPlace, detect, takenAt } from './metadata';
import type { PhotoMeta, PreviewMeta, PreviewRef } from './model';
import { decode, previews } from './render';

export const MAX_SIZE = 100_000_000;
const PARALLEL = 3;
const RETRY = 5000;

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

export type EntryState =
  | { name: 'waiting' }
  | { name: 'encrypting' }
  | { name: 'sending'; progress: number; offline: boolean }
  | { name: 'saved'; preview: boolean }
  /** The same picture is here already. */
  | { name: 'known' }
  | { name: 'failed'; message: string; final: boolean };

export class Entry {
  readonly key = newId();
  readonly state = new Store<EntryState>({ name: 'waiting' });
  readonly thumb = new Store<string | null>(null);
  readonly abort = new AbortController();
  size: number;

  constructor(readonly source: Incoming) {
    this.size = source.size;
  }

  get active(): boolean {
    return ['waiting', 'encrypting', 'sending'].includes(this.state.value.name);
  }

  dropThumb(): void {
    if (this.thumb.value) URL.revokeObjectURL(this.thumb.value);
    this.thumb.set(null);
  }
}

class Refused extends Error {
  /** Final ones fail again however often they are tried. */
  constructor(
    message: string,
    readonly final = true,
  ) {
    super(message);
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

/** Works through chosen pictures one after the other. What has started finishes while the app is
 *  locked, the rest waits until it is unlocked. */
export class Uploads {
  readonly entries = new Store<Entry[]>([]);
  /** Changes whenever the number of finished pictures does. */
  readonly saved = new Store(0);
  /** Why nothing goes on, for example because the storage is full. */
  readonly problem = new Store<string | null>(null);
  private workers = 0;
  private turn: Promise<unknown> = Promise.resolve();
  private owner: string | null = null;
  /** Pictures that still have to be put into their album. */
  private unfiled = new Map<string, Set<string>>();

  constructor(
    private gallery: Gallery,
    session: Session,
  ) {
    session.onUnlock(() => {
      const { id } = session.account;
      if (this.owner !== null && this.owner !== id) this.cancelAll();
      this.owner = id;
      this.start();
    });
    session.onLock(() => {
      for (const entry of this.entries.value) entry.dropThumb();
      this.clearDone();
    });
    session.onLogout(() => !this.unfinished);
    addEventListener('beforeunload', (event) => {
      if (this.unfinished) event.preventDefault();
    });
    addEventListener('online', () => void this.file());
  }

  private get unfinished(): boolean {
    return this.active || this.unfiled.size > 0;
  }

  get active(): boolean {
    return this.entries.value.some((entry) => entry.active);
  }

  add(sources: Incoming[]): void {
    const entries = sources.map((source) => new Entry(source));
    this.entries.set([...this.entries.value, ...entries]);
    this.problem.set(null);
    this.start();
  }

  cancel(entry: Entry): void {
    entry.abort.abort();
    entry.dropThumb();
    this.entries.set(this.entries.value.filter((other) => other !== entry));
    this.count();
  }

  cancelAll(): void {
    for (const entry of this.entries.value) if (entry.active) this.cancel(entry);
    this.problem.set(null);
  }

  retry(entry?: Entry): void {
    for (const one of entry ? [entry] : this.entries.value) {
      if (one.state.value.name === 'failed' && !one.state.value.final)
        one.state.set({ name: 'waiting' });
    }
    this.problem.set(null);
    this.start();
  }

  clearDone(): void {
    for (const entry of this.entries.value) if (!entry.active) entry.dropThumb();
    this.entries.set(this.entries.value.filter((entry) => entry.active));
    this.count();
  }

  private count(): void {
    const done = this.entries.value.filter(({ state }) =>
      ['saved', 'known'].includes(state.value.name),
    );
    this.saved.set(done.length);
    // Whether anything is still running depends on the states of the entries.
    this.entries.set([...this.entries.value]);
  }

  private start(): void {
    void this.file();
    for (let n = this.workers; n < PARALLEL; n++) void this.work();
  }

  private async work(): Promise<void> {
    this.workers++;
    try {
      while (await this.step());
    } finally {
      this.workers--;
    }
  }

  /** Returns whether there may be more to do. */
  private async step(): Promise<boolean> {
    if (!this.gallery.fresh.usable || this.problem.value) return false;
    const entry = this.entries.value.find(({ state }) => state.value.name === 'waiting');
    if (!entry) return false;
    entry.state.set({ name: 'encrypting' });
    try {
      await this.handle(entry);
    } catch (error) {
      if (entry.abort.signal.aborted) return true;
      if (this.waits(error)) {
        entry.state.set({ name: 'waiting' });
        return false;
      }
      const message = error instanceof Refused ? error.message : messageFor(error);
      entry.state.set({
        name: 'failed',
        message,
        final: error instanceof Refused && error.final,
      });
      // The next ones would fail for the same reason.
      if (error instanceof ApiError && ['quota_exceeded', 'server_full'].includes(error.code)) {
        this.problem.set(message);
        return false;
      }
    } finally {
      this.count();
    }
    return true;
  }

  /** Locked, signed out or offline: goes on by itself later. */
  private waits(error: unknown): boolean {
    if (error instanceof OfflineError) {
      setTimeout(() => this.start(), RETRY);
      return true;
    }
    if (error instanceof VaultError) return error.code === 'locked';
    return error instanceof ApiError && error.status === 401;
  }

  /** Decoding large pictures needs a lot of memory, so only one at a time. */
  private alone<T>(action: () => Promise<T>): Promise<T> {
    const result = this.turn.then(action);
    this.turn = result.catch(() => {});
    return result;
  }

  private async handle(entry: Entry): Promise<void> {
    const prepared = await this.alone(() => this.prepare(entry));
    if (!prepared) {
      entry.state.set({ name: 'known' });
      return;
    }
    const { id, upload, preview } = prepared;
    const show = () =>
      entry.state.set({
        name: 'sending',
        progress: upload.sent.value / upload.total,
        offline: upload.offline.value,
      });
    const stops = [upload.sent.subscribe(show), upload.offline.subscribe(show)];
    try {
      await upload.run(entry.abort.signal);
    } finally {
      for (const stop of stops) stop();
    }
    entry.state.set({ name: 'saved', preview });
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
    if (source.size > MAX_SIZE) throw new Refused('Zu groß, höchstens 100 MB');
    let data: Uint8Array<ArrayBuffer>;
    try {
      data = new Uint8Array(await (await source.read()).arrayBuffer());
    } catch {
      throw new Refused('Die Datei ließ sich nicht lesen', false);
    }
    const format = detect(data);
    if (!format) throw new Refused('Kein Bild, das Gallery speichern kann');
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

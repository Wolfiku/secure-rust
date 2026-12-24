import {
  QueueEntry,
  Refused,
  Store,
  Upload,
  UploadQueue,
  fingerprint,
  newId,
  serverNow,
  type Session,
} from '@sr/client';
import { blockCount } from '@sr/crypto';
import { t } from '@sr/text';
import type { Draft } from './draft';
import type { Files } from './files';
import { LOST, nameProblem, type FileMeta, type FileNode, type Version } from './model';

/** What happens when the folder has something with this name already. */
export type Policy = 'both' | 'version';

/** A file on its way in, from the disk or from an archive. */
export interface Incoming {
  name: string;
  size: number;
  modified: number;
  /** The folder it goes into and the folders below that, which are created if necessary. */
  folder: string;
  path: string[];
  policy: Policy;
  /** Goes on with exactly this unfinished object and refuses any other content. */
  resume?: string;
  read(): Promise<Blob>;
}

/** What is known about an entry once its fingerprint has been taken. */
interface Registered {
  /** Object with the blocks, null if the same content is there already. */
  object: string | null;
  file: string;
  blob: Blob;
  /** Whether the server may have some of the blocks. */
  begun: boolean;
}

export class Entry extends QueueEntry {
  registered: Registered | null = null;

  constructor(readonly source: Incoming) {
    super(source.name, source.size);
  }
}

/** Files up to this size are announced to the folder together, because every announcement writes
 *  the whole list of the folder again. */
const SMALL = 2_000_000;
const TOGETHER = 40;
const READ_AHEAD = 20_000_000;

const CHANGED = t('Die Datei wurde inzwischen verändert oder ist nicht mehr lesbar');

/** Brings files in. The object and its place in the folder are created in one step, so nothing is
 *  ever stored without being listed, and an upload can go on after the page was closed. */
export class Uploads extends UploadQueue<Entry> {
  readonly shown = new Store(false);
  /** Objects that an entry of this page works on. */
  private claimed = new Set<string>();
  private turn: Promise<unknown> = Promise.resolve();

  constructor(
    private files: Files,
    session: Session,
  ) {
    super(session);
  }

  protected get usable(): boolean {
    return this.files.fresh.usable;
  }

  isClaimed(object: string): boolean {
    return this.claimed.has(object);
  }

  add(sources: Incoming[]): void {
    if (sources.length === 0) return;
    if (!this.active) this.clearDone();
    this.shown.set(true);
    this.push(sources.map((source) => new Entry(source)));
  }

  override cancel(entry: Entry): void {
    const { registered } = entry;
    const unfinished = !entry.done;
    super.cancel(entry);
    if (!registered?.object) return;
    this.claimed.delete(registered.object);
    if (unfinished) void this.files.dropVersion(registered.file, registered.object).catch(() => {});
  }

  protected async handle(entry: Entry): Promise<void> {
    try {
      if (!entry.registered) {
        // One after the other: the disk is the bottleneck, and two that look for the same
        // unfinished upload must not both find it.
        const result = this.turn.then(async () => {
          if (!entry.registered) await this.register(entry);
        });
        this.turn = result.catch(() => {});
        await result;
      }
      entry.abort.signal.throwIfAborted();
      const { registered } = entry;
      if (!registered) throw new Error('not registered');
      if (!registered.object) {
        entry.state.set({ name: 'known' });
        return;
      }
      await this.files.ready();
      if (!this.files.collection.items.value.has(registered.object)) {
        // Given up by the server or removed on another device.
        this.release(entry);
        throw new Refused(t('Der Upload wurde inzwischen verworfen'), false);
      }
      const { object, blob, begun } = registered;
      registered.begun = true;
      await this.send(entry, await Upload.resume('files', object, blob, begun));
      this.claimed.delete(object);
      entry.state.set({ name: 'saved' });
      await this.files.settled(object);
    } catch (error) {
      if (error instanceof DOMException && error.name !== 'AbortError') throw new Refused(CHANGED);
      throw error;
    }
  }

  private release(entry: Entry): void {
    if (entry.registered?.object) this.claimed.delete(entry.registered.object);
    entry.registered = null;
  }

  /** Takes the fingerprints and puts the files into their folders. */
  private async register(first: Entry): Promise<void> {
    const group = [first];
    if (first.size <= SMALL && !first.source.resume) {
      let budget = READ_AHEAD - first.size;
      for (const entry of this.entries.value) {
        if (group.length === TOGETHER || budget < entry.size) break;
        const waits = entry.state.value.name === 'waiting' && !entry.registered;
        if (!waits || entry.size > SMALL || entry.source.resume) continue;
        group.push(entry);
        budget -= entry.size;
      }
    }
    const known: { entry: Entry; blob: Blob; sha256: string }[] = [];
    for (const entry of group) {
      try {
        const problem = nameProblem(entry.name);
        if (problem) throw new Refused(problem);
        let blob: Blob;
        try {
          blob = await entry.source.read();
        } catch {
          throw new Refused(t('Die Datei ließ sich nicht lesen'), false);
        }
        entry.size = blob.size;
        const started = Date.now();
        const sha256 = await fingerprint(blob, entry.abort.signal, (progress) => {
          if (entry === first && Date.now() - started > 500) {
            entry.state.set({ name: 'preparing', progress });
          }
        });
        known.push({ entry, blob, sha256 });
      } catch (error) {
        // The others fail when it is their turn.
        if (entry === first) throw error;
      }
    }
    await this.files.ready();
    const answers = await this.files.edit((draft) =>
      known.map(({ entry, blob, sha256 }) => this.place(draft, entry, blob, sha256)),
    );
    let problem: Error | null = null;
    known.forEach(({ entry, blob }, index) => {
      const answer = answers[index]!;
      if (answer instanceof Refused) {
        if (entry === first) problem = answer;
        return;
      }
      entry.registered = { ...answer, blob };
      if (!answer.object) return;
      this.claimed.add(answer.object);
      // Taken off the list while the answer was on its way.
      if (entry.abort.signal.aborted) this.cancel(entry);
    });
    if (problem) throw problem;
  }

  private place(
    draft: Draft,
    { source, name: wanted }: Entry,
    blob: Blob,
    sha256: string,
  ): Omit<Registered, 'blob'> | Refused {
    const name = wanted.trim().normalize('NFC');
    const { items } = draft;
    const matches = ({ id }: Version): boolean => {
      const value = items.get(id)?.value;
      return value?.type === 'file' && value.sha256 === sha256 && value.size === blob.size;
    };
    if (source.resume) {
      for (const node of draft.tree.files.values()) {
        const version = node.open.find(({ id }) => id === source.resume);
        if (!version) continue;
        if (!matches(version)) {
          return new Refused(t('Das ist nicht dieselbe Datei, sie hat einen anderen Inhalt'));
        }
        return { object: version.id, file: node.id, begun: true };
      }
      return new Refused(t('Dieser Upload wurde inzwischen verworfen oder beendet'));
    }
    const folder = draft.ensure(source.folder, source.path);
    if (!folder) return new Refused(t('Den Ordner gibt es nicht mehr'));
    const siblings = draft.tree.folders.get(folder)?.files ?? [];
    for (const node of siblings) {
      const version = node.open.find((one) => !this.claimed.has(one.id) && matches(one));
      if (version && node.name === name) return { object: version.id, file: node.id, begun: true };
    }
    const there = draft.named(folder, name);
    const object = newId();
    const now = serverNow();
    const version: Version = { id: object, size: blob.size, modified: source.modified, at: now };
    let file = newId();
    if (source.policy === 'version' && there?.[1].kind === 'file') {
      const [id, entry] = there;
      file = id;
      const current = entry.versions.find((one) => items.get(one.id)?.ready);
      if (current && matches(current)) return { object: null, file, begun: false };
      const versions = entry.versions.map((one) => (one === current ? { ...one, old: now } : one));
      draft.replace(folder, id, { ...entry, versions: [version, ...versions] });
    } else if (
      folder === LOST ||
      !draft.put(folder, file, { kind: 'file', name, versions: [version] })
    ) {
      return new Refused(t('Den Ordner gibt es nicht mehr'));
    }
    const { modified } = source;
    const size = blob.size;
    const meta: FileMeta = { v: 1, type: 'file', of: file, name, size, modified, sha256 };
    draft.newFile(object, meta, blockCount(size));
    return { object, file, begun: false };
  }
}

/** Unfinished uploads in a folder that this page does not work on. */
export const interrupted = (files: FileNode[], uploads: Uploads): FileNode[] =>
  files.filter(({ open }) => open.some(({ id }) => !uploads.isClaimed(id)));

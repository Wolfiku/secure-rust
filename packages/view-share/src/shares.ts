import {
  ApiError,
  Collection,
  Fresh,
  Store,
  Upload,
  api,
  messageFor,
  newId,
  vault,
  writeBatch,
  type Router,
  type Session,
} from '@sr/client';
import { blockCount } from '@sr/crypto';
import { t } from '@sr/text';
import { toast } from '@sr/ui';
import { DAY, combine, type Link, type LinkMeta, type Row } from './link';

export interface Draft {
  kind: 'text' | 'files';
  text: string;
  files: File[];
  maxOpens: number | null;
  lifetime: number;
  name: string;
}

const EMPTY: Draft = { kind: 'text', text: '', files: [], maxOpens: 1, lifetime: DAY, name: '' };

export interface Job {
  entry: string;
  name: string;
  files: boolean;
  progress: number;
  offline: boolean;
  cancel(): void;
}

const UNREADABLE = ['NotReadableError', 'NotFoundError', 'SecurityError'];

const nameOf = ({ name, kind, files }: Draft): string =>
  name.trim() || (kind === 'files' ? (files[0]?.name ?? '') : '');

/** The links of the signed-in user and the one that is being made. */
export class Shares {
  readonly links = new Store<Link[] | null>(null);
  readonly fresh: Fresh;
  readonly draft = new Store<Draft>(EMPTY);
  readonly job = new Store<Job | null>(null);
  readonly problem = new Store<string | null>(null);
  /** The link that was just made. */
  readonly made = new Store<string | null>(null);
  private collection = new Collection<LinkMeta>('share');
  private rows: Row[] = [];
  /** The draft while the app is locked, encrypted like everything else. */
  private kept: { id: string; sealed: string } | null = null;
  private owner: string | null = null;

  constructor(
    private session: Session,
    private router: Router,
  ) {
    this.fresh = new Fresh(session, 'share', () => this.sync());
    session.onUnlock(() => {
      const { id } = session.account;
      if (this.owner !== null && this.owner !== id) this.forget();
      this.owner = id;
      void this.restore();
      void this.fresh.refresh();
    });
    session.onBeforeLock(() => this.keep());
    session.onLock(() => {
      this.collection.clear();
      this.rows = [];
      this.links.set(null);
      const { files } = this.draft.value;
      this.draft.set({ ...EMPTY, files });
      this.problem.set(null);
    });
    session.onLogout(() => !this.job.value);
    addEventListener('beforeunload', (event) => {
      if (this.job.value || this.draft.value.text || this.kept) event.preventDefault();
    });
  }

  private forget(): void {
    this.job.value?.cancel();
    this.kept = null;
    this.made.set(null);
    this.draft.set(EMPTY);
  }

  private async keep(): Promise<void> {
    const { kind, text, name, maxOpens, lifetime } = this.draft.value;
    if (!text && !name) return;
    const words = { kind, text, name, maxOpens, lifetime };
    const id = newId();
    this.kept = { id, sealed: await vault.call('seal', 'share', id, words) };
  }

  private async restore(): Promise<void> {
    const { kept } = this;
    if (!kept) return;
    const [opened] = await vault
      .call('openMany', 'share', [{ id: kept.id, meta: kept.sealed }])
      .catch(() => []);
    if (!opened) return;
    this.kept = null;
    if (opened.ok) this.change(opened.value as Partial<Draft>);
  }

  change(part: Partial<Draft>): void {
    this.draft.set({ ...this.draft.value, ...part });
  }

  private async sync(): Promise<void> {
    const [rows] = await Promise.all([api.get<Row[]>('/shares'), this.collection.sync()]);
    if (!this.fresh.usable) return;
    this.rows = rows;
    this.combine();
  }

  private combine(): void {
    const { items } = this.collection;
    this.links.set(combine([...items.value.values()], this.rows, Date.now()));
  }

  /** Leaves out folders and files that cannot be read. */
  async addFiles(files: File[]): Promise<void> {
    const readable: File[] = [];
    for (const file of files) {
      try {
        await file.slice(0, 1).arrayBuffer();
        readable.push(file);
      } catch {
        toast(
          t('{0} lässt sich nicht lesen. Ordner packst du vorher in eine ZIP-Datei.', file.name),
        );
      }
    }
    this.change({ files: [...this.draft.value.files, ...readable] });
  }

  /** Turns the draft into a link. */
  async create(password: string | null): Promise<void> {
    await this.send(this.draft.value, password, async ({ entry }) => {
      this.kept = null;
      this.draft.set(EMPTY);
      this.made.set(entry);
      await this.fresh.refresh();
      // The page for new links takes the reader there on its own.
      const { router } = this;
      if (this.fresh.usable && this.made.value === entry && router.path.value !== '/') {
        this.made.set(null);
        toast(t('Dein Link ist fertig.'), {
          label: t('Ansehen'),
          run: () => router.navigate(`/link/${entry}`),
        });
      }
    });
  }

  /** Makes a link from something else and leaves the draft alone. Null if that did not work, then
   *  `problem` says why. */
  async share(content: Draft): Promise<{ share: string; secret: string } | null> {
    let link: { share: string; secret: string } | null = null;
    await this.send(content, null, (made) => {
      link = made;
      return this.fresh.refresh();
    });
    return link;
  }

  private async send(
    draft: Draft,
    password: string | null,
    done: (made: { entry: string; share: string; secret: string }) => Promise<void>,
  ): Promise<void> {
    if (this.job.value) return;
    this.problem.set(null);
    const abort = new AbortController();
    const entry = newId();
    const job: Job = {
      entry,
      name: nameOf(draft),
      files: draft.kind === 'files',
      progress: 0,
      offline: false,
      cancel: () => abort.abort(),
    };
    this.job.set(job);
    try {
      const { upload, share, secret } = await this.prepare(entry, draft, password);
      const show = () =>
        this.job.set({
          ...job,
          progress: upload.total ? upload.sent.value / upload.total : 0,
          offline: upload.offline.value,
        });
      const stops = [upload.sent.subscribe(show), upload.offline.subscribe(show)];
      try {
        await upload.run(abort.signal);
      } finally {
        for (const stop of stops) stop();
      }
      await done({ entry, share, secret });
    } catch (error) {
      if (error instanceof ApiError && error.code === 'share_limits') {
        await this.session.refreshAccount().catch(() => {});
      }
      if (!abort.signal.aborted) {
        this.problem.set(
          error instanceof DOMException && UNREADABLE.includes(error.name)
            ? t(
                'Eine Datei lässt sich nicht mehr lesen. Entferne sie und wähl sie noch einmal aus.',
              )
            : messageFor(error),
        );
      }
    } finally {
      this.job.set(null);
    }
  }

  private async prepare(
    entry: string,
    draft: Draft,
    password: string | null,
  ): Promise<{ upload: Upload; share: string; secret: string }> {
    const { kind, text, files, maxOpens, lifetime } = draft;
    let at = 0;
    const placed = files.map((file) => {
      const place = { name: file.name, size: file.size, at };
      at += file.size;
      return place;
    });
    const { id, secret, ...sealed } = await vault.call(
      'newShare',
      kind === 'text' ? { kind, text } : { kind, files: placed },
      password,
    );
    const source = new Blob(kind === 'text' ? [] : files);
    const value: LinkMeta = {
      v: 1,
      type: 'link',
      share: id,
      secret,
      name: nameOf(draft),
      kind,
      files: kind === 'text' ? 0 : files.length,
      password: password !== null,
    };
    const meta = await vault.call('seal', 'share', entry, value);
    const body = {
      id,
      ...sealed,
      chunks: kind === 'text' ? 0 : blockCount(source.size),
      maxOpens,
      lifetime,
    };
    const upload = new Upload({
      // The note comes first: a link nobody has written down could never be sent.
      create: [
        () => writeBatch([{ op: 'create', id: entry, module: 'share', kind: 'content', meta }]),
        () => api.post('/shares', body),
      ],
      contents: kind === 'text' ? [] : [{ id, path: `/shares/${id}`, source }],
      async discard() {
        await api.delete(`/shares/${id}`).catch(() => {});
        await writeBatch([{ op: 'delete', id: entry }]).catch(() => {});
      },
    });
    return { upload, share: id, secret };
  }

  /** Works at once, the name stays in the list until that is cleared. */
  async withdraw(link: Link): Promise<void> {
    await api.delete(`/shares/${link.share}`);
    await this.sync();
  }

  async clear(): Promise<void> {
    const ended = this.links.value?.filter(({ ending }) => ending !== null) ?? [];
    for (const { share, ending } of ended) {
      if (ending === 'unfinished') await api.delete(`/shares/${share}`);
    }
    await api.post('/shares/clear');
    // Somebody may still be downloading, those stay in the list for up to an hour.
    const left = new Set((await api.get<Row[]>('/shares')).map(({ id }) => id));
    const gone = ended.flatMap(({ share, entry }) => (entry && !left.has(share) ? [entry] : []));
    await this.collection.removeMany(gone);
    await this.sync();
  }
}

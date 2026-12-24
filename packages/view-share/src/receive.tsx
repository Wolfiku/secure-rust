import {
  ApiError,
  OfflineError,
  VaultError,
  bytes,
  messageFor,
  saveCollected,
  saveFile,
} from '@sr/client';
import { fileName, uniqueName } from '@sr/client/save';
import type { ShareFile } from '@sr/crypto/protocol';
import { t } from '@sr/text';
import { Button, Dialog, Icon, Input, Problem, Progress } from '@sr/ui';
import { useEffect, useRef, useState } from 'preact/hooks';
import { remaining, span } from './link';
import { ShareSource, type Opened, type Seen } from './source';

type State =
  | { name: 'loading' }
  | { name: 'offline' }
  | { name: 'gone' }
  /** The part behind the `#` is missing or was changed. */
  | { name: 'incomplete' }
  | { name: 'ready'; seen: Seen }
  | { name: 'open'; opened: Opened; deleted: boolean }
  | { name: 'closed'; deleted: boolean };

/** What the recipient sees, from the first look to the content. */
export function Receive({
  share,
  secret,
  address,
  preview = false,
}: {
  share: string;
  secret: string;
  /** Without the secret, shown when there is nothing behind it any more. */
  address: string;
  preview?: boolean;
}) {
  const [state, setState] = useState<State>({ name: 'loading' });
  const source = useRef<ShareSource | null>(null);
  const load = async () => {
    source.current?.close();
    const current = new ShareSource(share, secret, preview);
    source.current = current;
    setState({ name: 'loading' });
    try {
      setState({ name: 'ready', seen: await current.look() });
    } catch (error) {
      if (source.current !== current) return;
      if (error instanceof ApiError && error.status === 404) setState({ name: 'gone' });
      else if (error instanceof VaultError) setState({ name: 'incomplete' });
      else setState({ name: 'offline' });
    }
  };
  useEffect(() => {
    void load();
    return () => {
      source.current?.close();
      source.current = null;
    };
  }, []);

  switch (state.name) {
    case 'loading':
      return (
        <p class="muted" role="status">
          {t('Der Link wird geprüft.')}
        </p>
      );
    case 'offline':
      return (
        <>
          <h1 class="h1">{t('Keine Verbindung')}</h1>
          <p class="muted">
            {t('Der Server antwortet nicht. Der Link ist dadurch nicht verbraucht.')}
          </p>
          <div class="buttons">
            <Button kind="primary" big onClick={() => void load()}>
              {t('Noch einmal versuchen')}
            </Button>
          </div>
        </>
      );
    case 'incomplete':
      return (
        <>
          <h1 class="h1">{t('Der Link ist unvollständig')}</h1>
          <p class="receive-text">
            {t(
              'Der Teil nach dem # fehlt oder wurde verändert. Er enthält den Schlüssel, ohne ihn lässt sich nichts öffnen.',
            )}
          </p>
          <p class="muted">
            {t(
              'Öffne den Link noch einmal aus der Nachricht, in der du ihn bekommen hast. Verbraucht ist er dadurch nicht.',
            )}
          </p>
        </>
      );
    case 'gone':
      return (
        <>
          <h1 class="receive-title">{t('Hier ist nichts mehr')}</h1>
          <p class="gone-link mono">
            <s>{address.replace(/^https?:\/\//, '')}</s>
          </p>
          <p class="receive-text">
            {t(
              'Der Link wurde schon geöffnet, ist abgelaufen oder wurde zurückgezogen. Der Inhalt ist gelöscht und lässt sich nicht wiederherstellen.',
            )}
          </p>
          <p class="muted">
            {t(
              'Hast du ihn nicht selbst geöffnet? Dann sag der Person Bescheid, die ihn dir geschickt hat. Vielleicht hat jemand anderes mitgelesen.',
            )}
          </p>
        </>
      );
    case 'ready':
      return (
        <Waiting
          seen={state.seen}
          onOpen={async (password) => {
            const current = source.current;
            if (!current) return;
            try {
              const opened = await current.open(password);
              // A text is here completely, so the server does not have to keep it any longer.
              const deleted =
                opened.content.kind === 'text' && (await current.finish().catch(() => false));
              setState({ name: 'open', opened, deleted });
            } catch (error) {
              if (error instanceof ApiError && error.status === 404) setState({ name: 'gone' });
              else throw error;
            }
          }}
        />
      );
    case 'open': {
      const { opened, deleted } = state;
      const close = () => {
        const current = source.current;
        source.current = null;
        const finished = deleted
          ? Promise.resolve(true)
          : (current?.finish().catch(() => false) ?? Promise.resolve(false));
        void finished.then((gone) => {
          current?.close();
          setState({ name: 'closed', deleted: gone });
        });
      };
      return opened.content.kind === 'text' ? (
        <TextContent
          text={opened.content.text}
          note={textNote(opened, deleted, preview)}
          onClose={close}
        />
      ) : (
        <FilesContent
          files={opened.content.files}
          source={source.current!}
          last={isLast(opened) && !preview}
          note={filesNote(opened, preview)}
          onClose={close}
        />
      );
    }
    case 'closed':
      return (
        <>
          <h1 class="h1">{t('Geschlossen')}</h1>
          <p class="receive-text" role="status">
            {state.deleted && t('Der Inhalt ist vom Server gelöscht. ')}
            {preview
              ? t('Der Link ist unverändert.')
              : t('Du kannst dieses Fenster jetzt schließen.')}
          </p>
        </>
      );
  }
}

const isLast = ({ opens, maxOpens }: Pick<Opened, 'opens' | 'maxOpens'>): boolean =>
  maxOpens !== null && opens >= maxOpens;

const PREVIEW_NOTE = t('Das ist deine Vorschau. Sie zählt nicht als Öffnung.');

function textNote(opened: Opened, deleted: boolean, preview: boolean): string {
  if (preview) return PREVIEW_NOTE;
  if (deleted) {
    return t(
      'Auf dem Server ist dieser Text schon gelöscht. Wenn du die Seite schließt, ist er weg.',
    );
  }
  if (isLast(opened)) {
    return t(
      'Der Link ist verbraucht. Der Server löscht diesen Text spätestens in einer Stunde. Wenn du die Seite schließt, ist er weg.',
    );
  }
  return remaining(opened, Date.now());
}

function filesNote(opened: Opened, preview: boolean): string {
  const local = t('Entschlüsselt wird auf deinem Gerät.');
  if (preview) return `${PREVIEW_NOTE} ${local}`;
  if (isLast(opened)) {
    return t(
      'Der Link ist verbraucht. Lade die Dateien jetzt, nach spätestens einer Stunde löscht sie der Server. {0}',
      local,
    );
  }
  return `${remaining(opened, Date.now())} ${local}`;
}

function Waiting({ seen, onOpen }: { seen: Seen; onOpen(password: string | null): Promise<void> }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wrong, setWrong] = useState(false);
  const left = seen.maxOpens === null ? null : seen.maxOpens - seen.opens;
  return (
    <form
      class="receive-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (busy) return;
        setBusy(true);
        setError(null);
        setWrong(false);
        onOpen(seen.password ? password : null)
          .catch((problem: unknown) => {
            if (problem instanceof ApiError && problem.code === 'wrong_share_password') {
              setWrong(true);
            } else if (problem instanceof OfflineError) {
              setError(
                t(
                  'Keine Verbindung zum Server. Versuch es gleich noch einmal, der Link gilt weiter.',
                ),
              );
            } else {
              setError(messageFor(problem));
            }
          })
          .finally(() => setBusy(false));
      }}
    >
      <h1 class="receive-title">
        {t('Jemand hat dir')} <br />
        {seen.kind === 'text' ? t('einen Text geschickt') : t('Dateien geschickt')}
      </h1>
      <p class="receive-text">
        {left === null && t('Du kannst den Link öffnen, bis er verfällt.')}
        {left === 1 &&
          (seen.kind === 'text'
            ? t('Du kannst ihn nur einmal öffnen. Danach wird er vom Server gelöscht.')
            : t('Du kannst sie nur einmal öffnen. Danach werden sie vom Server gelöscht.'))}
        {left !== null &&
          left > 1 &&
          t('Der Link lässt sich noch {0}-mal öffnen. Danach wird der Inhalt gelöscht.', left)}
      </p>
      <p class="cipher-block receive-cipher" aria-hidden="true">
        {seen.header}
      </p>
      <Problem>{error}</Problem>
      {seen.password && (
        <div class="receive-password">
          <Input
            label={t('Passwort für diesen Link')}
            hint={t(
              'Du bekommst es von der Person, die dir den Link geschickt hat. Ein falsches Passwort verbraucht den Link nicht.',
            )}
            error={wrong ? t('Dieses Passwort stimmt nicht. Der Link gilt weiter.') : null}
            type="password"
            value={password}
            onValue={setPassword}
            autocomplete="off"
            reveal
            required
          />
        </div>
      )}
      <div class="receive-open">
        <Button kind="primary" big type="submit" busy={busy}>
          {busy ? t('Wird geöffnet') : t('Jetzt öffnen')}
        </Button>
        <p class="muted">
          {t('Verfällt in {0}. Du brauchst kein Konto.', span(seen.expiresAt - Date.now()))}
        </p>
      </div>
    </form>
  );
}

function TextContent({ text, note, onClose }: { text: string; note: string; onClose(): void }) {
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <h1 class="h1">{t('Text für dich')}</h1>
      {/* Focusable, because a long text scrolls inside. */}
      <div class="received-text" tabIndex={0} role="region" aria-label={t('Text')}>
        {text}
      </div>
      <Problem>{error}</Problem>
      <div class="buttons receive-actions">
        <Button
          kind="primary"
          big
          onClick={() => {
            navigator.clipboard.writeText(text).then(
              () => setCopied(true),
              () => setError(t('Kopieren ist hier nicht erlaubt. Markiere den Text von Hand.')),
            );
          }}
        >
          <Icon name="copy" />
          <span role="status">{copied ? t('Kopiert') : t('Text kopieren')}</span>
        </Button>
        <Button big onClick={onClose}>
          {t('Schließen')}
        </Button>
      </div>
      <p class="notice plain">{note}</p>
    </>
  );
}

function FilesContent({
  files,
  source,
  last,
  note,
  onClose,
}: {
  files: ShareFile[];
  source: ShareSource;
  last: boolean;
  note: string;
  onClose(): void;
}) {
  const [saved, setSaved] = useState<ReadonlySet<ShareFile>>(new Set());
  const [busy, setBusy] = useState<{ file: ShareFile | null; progress: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const abort = useRef(new AbortController());
  const open = last && saved.size < files.length;
  useEffect(() => () => abort.current.abort(), []);
  useEffect(() => {
    if (!open) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  }, [open]);

  const run = async (file: ShareFile | null, action: () => Promise<void>) => {
    if (busy) return;
    setBusy({ file, progress: 0 });
    setError(null);
    try {
      await action();
    } catch (problem) {
      if (!abort.current.signal.aborted) {
        setError(
          problem instanceof ApiError && problem.status === 404
            ? t('Die Dateien sind nicht mehr auf dem Server.')
            : messageFor(problem),
        );
      }
    } finally {
      setBusy(null);
    }
  };
  const loadOne = (file: ShareFile) =>
    run(file, async () => {
      const content = await source.read(file, abort.current.signal, (progress) =>
        setBusy({ file, progress }),
      );
      saveFile(fileName(file.name), content, content.type);
      setSaved((before) => new Set(before).add(file));
    });
  const loadAll = () => {
    if (files.length === 1) return loadOne(files[0]!);
    return run(null, async () => {
      const total = files.reduce((sum, { size }) => sum + size, 0) || 1;
      const taken = new Set<string>();
      let failed = 0;
      const sources = files.map((file) => ({
        path: uniqueName(fileName(file.name), taken),
        date: new Date(),
        size: file.size,
        async open() {
          try {
            return await source.read(file, abort.current.signal, (part) =>
              setBusy({ file: null, progress: (file.at + part * file.size) / total }),
            );
          } catch (error) {
            failed++;
            throw error;
          }
        },
      }));
      await saveCollected(t('dateien'), [{ sources, finish: () => '' }]);
      if (failed > 0)
        setError(t('Ein Teil der Dateien ist beschädigt und fehlt in der ZIP-Datei.'));
      else setSaved(new Set(files));
    });
  };
  return (
    <>
      <h1 class="h1">
        {files.length === 1 ? t('Eine Datei für dich') : t('{0} Dateien für dich', files.length)}
      </h1>
      <ul class="received-files">
        {files.map((file) => (
          <li key={file.at + file.name}>
            <Icon name="file" />
            <div class="row-text">
              <span class="row-title">{file.name}</span>
              <span class="small">
                {bytes(file.size)}
                {saved.has(file) && t(', geladen')}
              </span>
              {busy?.file === file && <Progress label={file.name} value={busy.progress} />}
            </div>
            <Button
              kind="text"
              busy={busy !== null}
              aria-label={t('{0} laden', file.name)}
              onClick={() => void loadOne(file)}
            >
              <Icon name="download" size={18} />
              {t('Laden')}
            </Button>
          </li>
        ))}
      </ul>
      {busy && !busy.file && <Progress label={t('Alle Dateien')} value={busy.progress} />}
      <Problem>{error}</Problem>
      <div class="buttons receive-actions">
        <Button kind="primary" big busy={busy !== null} onClick={() => void loadAll()}>
          <Icon name="download" />
          {busy && !busy.file
            ? t('{0} % geladen', Math.round(busy.progress * 100))
            : files.length === 1
              ? t('Datei laden')
              : t('Alle laden')}
        </Button>
        <Button big onClick={() => (open ? setAsking(true) : onClose())}>
          {t('Schließen')}
        </Button>
      </div>
      <p class="notice plain">{note}</p>
      {asking && (
        <Dialog title={t('Ohne die Dateien schließen?')} onClose={() => setAsking(false)}>
          <p class="muted">
            {t(
              'Du hast noch nicht alles geladen. Nach dem Schließen sind die Dateien vom Server gelöscht.',
            )}
          </p>
          <div class="actions">
            <Button onClick={() => setAsking(false)}>{t('Zurück')}</Button>
            <Button kind="primary" onClick={onClose}>
              {t('Trotzdem schließen')}
            </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}

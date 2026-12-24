import { bytes, messageFor, readRawBlock, useStore, when } from '@sr/client';
import { Link, Main, useAction, useTitle, useKeys, useNavigate, usePane } from '@sr/shell';
import { Button, Icon, Problem, Segment, toast } from '@sr/ui';
import { useEffect, useState } from 'preact/hooks';
import { MoveDialog, RenameDialog } from './dialogs';
import { discard, linkTo } from './folder-page';
import { textFor, type Files } from './files';
import { ROOT, pathText } from './model';
import { Preview } from './preview';

export function FilePage({ files, id }: { files: Files; id: string }) {
  const navigate = useNavigate();
  const { share } = usePane();
  const tree = useStore(files.tree);
  const loaded = useStore(files.collection.loaded);
  const offline = useStore(files.fresh.problem);
  const [view, setView] = useState<'plain' | 'raw'>('plain');
  const [open, setOpen] = useState<'rename' | 'move' | 'delete' | null>(null);
  const { busy, error, run } = useAction(textFor);
  const file = tree.files.get(id);
  const parent = tree.folders.get(file?.parent ?? ROOT) ?? tree.root;
  const home = linkTo(parent);
  useTitle(file?.name ?? 'Datei');

  useKeys((event) => {
    if (event.key === 'Escape') navigate(home);
  });

  if (!file?.current) {
    return (
      <Main class="page">
        {loaded ? (
          <>
            <h1 class="h1">Diese Datei gibt es nicht mehr</h1>
            <p class="muted">Sie wurde gelöscht oder liegt im Papierkorb.</p>
            <div>
              <Button onClick={() => navigate('/')}>Zu den Dateien</Button>
            </div>
          </>
        ) : offline ? (
          <Problem>{offline}</Problem>
        ) : (
          <p class="muted" role="status">
            Dateien werden geladen und entschlüsselt.
          </p>
        )}
      </Main>
    );
  }

  const { current } = file;
  const facts: [string, string][] = [
    ['Ordner', pathText(tree, file.parent)],
    ['Geändert', when(current.modified)],
    ['Größe', bytes(current.size)],
  ];
  return (
    <div class="viewer">
      <header class="viewer-bar file-bar">
        <Link to={home} class="button text back-link">
          <Icon name="back" />
          <span>{parent.name}</span>
        </Link>
        <div class="dark-actions">
          <Button
            kind="text"
            busy={busy}
            onClick={() => void run(() => files.download(file, current))}
          >
            <Icon name="download" />
            <span>Laden</span>
          </Button>
          {share && (
            <Button kind="text" busy={busy} onClick={() => share(files.toShare([file]))}>
              <Icon name="send" />
              <span>Teilen</span>
            </Button>
          )}
          <Button kind="text" busy={busy} onClick={() => setOpen('rename')}>
            <Icon name="edit" />
            <span>Umbenennen</span>
          </Button>
          <Button kind="text" busy={busy} onClick={() => setOpen('move')}>
            <Icon name="move" />
            <span>Verschieben</span>
          </Button>
          <Button kind="text" busy={busy} onClick={() => setOpen('delete')}>
            <Icon name="trash" />
            <span>Löschen</span>
          </Button>
        </div>
      </header>
      {open === 'delete' && (
        <div class="bar" role="alert">
          <span>In den Papierkorb legen?</span>
          <Button onClick={() => setOpen(null)}>Abbrechen</Button>
          <Button
            kind="primary"
            busy={busy}
            onClick={() =>
              void run(async () => {
                await discard(files, [file]);
                navigate(home, { replace: true });
              })
            }
          >
            In den Papierkorb
          </Button>
        </div>
      )}
      <Problem>{error}</Problem>
      <Main class="viewer-main">
        <div class="viewer-side">
          <div class="stage file-stage">
            {view === 'raw' ? (
              <Cipher id={current.id} />
            ) : (
              <Preview key={current.id} files={files} file={file} version={current} />
            )}
          </div>
        </div>
        <aside class="viewer-info file-info" aria-label="Angaben zur Datei">
          <h1>{file.name}</h1>
          <Segment
            label="Ansicht"
            value={view}
            options={[
              ['plain', 'Lesbar'],
              ['raw', 'Auf dem Server'],
            ]}
            onValue={(value) => setView(value)}
          />
          {view === 'raw' ? (
            <>
              <p class="raw-text muted">So liegt diese Datei auf dem Server. Sie heißt dort nur:</p>
              <p class="mono raw-id">{current.id}</p>
            </>
          ) : (
            <>
              <dl class="viewer-facts">
                {facts.map(([name, value]) => (
                  <div key={name}>
                    <dt>{name}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
              {file.older.length > 0 && (
                <section class="file-versions">
                  <h2>Frühere Versionen</h2>
                  <ul>
                    {file.older.map((version) => {
                      const date = when(version.at, { exact: true });
                      return (
                        <li key={version.id}>
                          <span>{date}</span>
                          <Button
                            kind="text"
                            busy={busy}
                            aria-label={`Version vom ${date} wiederherstellen`}
                            onClick={() =>
                              void run(async () => {
                                await files.restoreVersion(id, version.id);
                                toast(`Version vom ${date} wiederhergestellt.`);
                              })
                            }
                          >
                            Wiederherstellen
                          </Button>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              )}
            </>
          )}
        </aside>
      </Main>
      {open === 'rename' && (
        <RenameDialog files={files} node={file} onClose={() => setOpen(null)} />
      )}
      {open === 'move' && <MoveDialog files={files} nodes={[file]} onClose={() => setOpen(null)} />}
    </div>
  );
}

const SHOWN = 3000;

/** The beginning of what is stored, fetched from the server again. */
function Cipher({ id }: { id: string }) {
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const abort = new AbortController();
    readRawBlock(id, abort.signal).then(
      (data) => setText(btoa(String.fromCharCode(...data.subarray(0, SHOWN)))),
      (problem: unknown) => {
        if (!abort.signal.aborted) setError(messageFor(problem));
      },
    );
    return () => abort.abort();
  }, [id]);
  if (error || text === null) {
    return (
      <p class="stage-text" role={error ? 'alert' : 'status'}>
        {error ?? 'Wird vom Server geholt'}
      </p>
    );
  }
  return (
    <div class="sheets" tabIndex={0} role="group" aria-label="Verschlüsselter Inhalt">
      <p class="mono raw-content">{text}</p>
    </div>
  );
}

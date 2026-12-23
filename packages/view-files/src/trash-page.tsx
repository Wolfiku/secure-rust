import { bytes, count, serverNow, useStore, when } from '@sr/client';
import { useAction, useTitle } from '@sr/shell';
import { Button, Dialog, Problem, toast } from '@sr/ui';
import { useState } from 'preact/hooks';
import { textFor, type Files } from './files';
import { NodeIcon, elements } from './folder-page';
import { DAY, ROOT, TRASH_DAYS, pathText, sizeOf, type TrashNode } from './model';
import { Tray } from './tray';

const ROWS = 500;

export function TrashPage({ files }: { files: Files }) {
  const tree = useStore(files.tree);
  const loaded = useStore(files.collection.loaded);
  const offline = useStore(files.fresh.problem);
  const [asking, setAsking] = useState<TrashNode | 'all' | null>(null);
  const { busy, error, run } = useAction(textFor);
  const { trash } = tree;
  useTitle('Papierkorb');
  return (
    <div class="page trash-page">
      <div class="page-head">
        <div>
          <h1 class="h1">Papierkorb</h1>
          <p class="muted">Nach {TRASH_DAYS} Tagen wird automatisch endgültig gelöscht.</p>
        </div>
        {trash.length > 0 && (
          <Button busy={busy} onClick={() => setAsking('all')}>
            Papierkorb leeren
          </Button>
        )}
      </div>
      <Problem>{offline ?? (asking ? null : error)}</Problem>
      {asking === 'all' && (
        <Confirm
          busy={busy}
          error={error}
          text="Alles endgültig löschen? Das lässt sich nicht rückgängig machen."
          onClose={() => setAsking(null)}
          onConfirm={() =>
            run(async () => {
              await files.purge(() => true);
              toast('Der Papierkorb ist leer.');
              setAsking(null);
            })
          }
        />
      )}
      {trash.length > 0 && (
        <ul class="listing-rows trash">
          {trash.slice(0, ROWS).map((item) => {
            const { node, from, at } = item;
            // The folder it was in may be gone meanwhile.
            const place = tree.folders.has(from) ? pathText(tree, from) : null;
            // Another device may be a few seconds ahead.
            const rest = Math.ceil((at + TRASH_DAYS * DAY - serverNow()) / DAY);
            const left = Math.min(TRASH_DAYS, Math.max(1, rest));
            const deleted = when(at).startsWith('Heute')
              ? 'heute gelöscht'
              : when(at).startsWith('Gestern')
                ? 'gestern gelöscht'
                : `gelöscht am ${when(at)}`;
            const detail = [
              place ? `Aus ${place}` : from === ROOT ? 'Aus Meine Dateien' : 'Ordner nicht mehr da',
              deleted,
              node.kind === 'folder' ? elements(node) : bytes(sizeOf(node)),
            ].join(', ');
            return (
              <li key={node.id} class="trash-row">
                <NodeIcon kind={node.kind} />
                <div class="trash-text">
                  <span>{node.name}</span>
                  <span class="small">{detail}</span>
                </div>
                <span class="trash-left">Noch {count(left, 'Tag', 'Tage')}</span>
                <div class="trash-actions">
                  <Button
                    kind="text"
                    busy={busy}
                    aria-label={`${node.name} wiederherstellen`}
                    onClick={() =>
                      void run(async () => {
                        await files.restore([node.id]);
                        toast(`„${node.name}“ ist wieder da.`);
                      })
                    }
                  >
                    Wiederherstellen
                  </Button>
                  <Button
                    kind="text"
                    busy={busy}
                    aria-label={`${node.name} endgültig löschen`}
                    onClick={() => setAsking(item)}
                  >
                    Löschen
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {trash.length > ROWS && (
        <p class="muted">Dazu {count(trash.length - ROWS, 'weiterer', 'weitere')} Einträge.</p>
      )}
      <p class="muted" role="status">
        {!loaded && !offline && 'Der Papierkorb wird geladen und entschlüsselt.'}
        {loaded && trash.length === 0 && 'Der Papierkorb ist leer.'}
      </p>
      {asking && asking !== 'all' && (
        <Dialog title={`„${asking.node.name}“ endgültig löschen?`} onClose={() => setAsking(null)}>
          <p class="muted">Das lässt sich nicht rückgängig machen.</p>
          <Problem>{error}</Problem>
          <div class="actions">
            <Button onClick={() => setAsking(null)}>Abbrechen</Button>
            <Button
              kind="primary"
              busy={busy}
              onClick={() =>
                void run(async () => {
                  await files.purge(({ node }) => node.id === asking.node.id);
                  toast(`„${asking.node.name}“ gelöscht.`);
                  setAsking(null);
                })
              }
            >
              Endgültig löschen
            </Button>
          </div>
        </Dialog>
      )}
      <Tray uploads={files.uploads} />
    </div>
  );
}

function Confirm({
  text,
  busy,
  error,
  onClose,
  onConfirm,
}: {
  text: string;
  busy: boolean;
  error: string | null;
  onClose(): void;
  onConfirm(): Promise<void>;
}) {
  return (
    <div class="trash-confirm">
      <div class="bar" role="alert">
        <span>{text}</span>
        <Button onClick={onClose}>Abbrechen</Button>
        <Button kind="primary" busy={busy} onClick={() => void onConfirm()}>
          Endgültig löschen
        </Button>
      </div>
      <Problem>{error}</Problem>
    </div>
  );
}

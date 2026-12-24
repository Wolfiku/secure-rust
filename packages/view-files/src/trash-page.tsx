import { bytes, count, serverNow, useStore, when, daysAgo } from '@sr/client';
import { useAction, useTitle } from '@sr/shell';
import { t } from '@sr/text';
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
  useTitle(t('Papierkorb'));
  return (
    <div class="page trash-page">
      <div class="page-head">
        <div>
          <h1 class="h1">{t('Papierkorb')}</h1>
          <p class="muted">
            {t('Nach {0} Tagen wird automatisch endgültig gelöscht.', TRASH_DAYS)}
          </p>
        </div>
        {trash.length > 0 && (
          <Button busy={busy} onClick={() => setAsking('all')}>
            {t('Papierkorb leeren')}
          </Button>
        )}
      </div>
      <Problem>{offline ?? (asking ? null : error)}</Problem>
      {asking === 'all' && (
        <Confirm
          busy={busy}
          error={error}
          text={t('Alles endgültig löschen? Das lässt sich nicht rückgängig machen.')}
          onClose={() => setAsking(null)}
          onConfirm={() =>
            run(async () => {
              await files.purge(() => true);
              toast(t('Der Papierkorb ist leer.'));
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
            const deleted =
              daysAgo(at) === 0
                ? t('heute gelöscht')
                : daysAgo(at) === 1
                  ? t('gestern gelöscht')
                  : t('gelöscht am {0}', when(at));
            const detail = [
              place
                ? t('Aus {0}', place)
                : from === ROOT
                  ? t('Aus Meine Dateien')
                  : t('Ordner nicht mehr da'),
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
                <span class="trash-left">{t('Noch {0}', count(left, '{0} Tag', '{0} Tage'))}</span>
                <div class="trash-actions">
                  <Button
                    kind="text"
                    busy={busy}
                    aria-label={t('{0} wiederherstellen', node.name)}
                    onClick={() =>
                      void run(async () => {
                        await files.restore([node.id]);
                        toast(t('„{0}“ ist wieder da.', node.name));
                      })
                    }
                  >
                    {t('Wiederherstellen')}
                  </Button>
                  <Button
                    kind="text"
                    busy={busy}
                    aria-label={t('{0} endgültig löschen', node.name)}
                    onClick={() => setAsking(item)}
                  >
                    {t('Löschen')}
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {trash.length > ROWS && (
        <p class="muted">
          {t(
            'Dazu {0}.',
            count(trash.length - ROWS, '{0} weiterer Eintrag', '{0} weitere Einträge'),
          )}
        </p>
      )}
      <p class="muted" role="status">
        {!loaded && !offline && t('Der Papierkorb wird geladen und entschlüsselt.')}
        {loaded && trash.length === 0 && t('Der Papierkorb ist leer.')}
      </p>
      {asking && asking !== 'all' && (
        <Dialog
          title={t('„{0}“ endgültig löschen?', asking.node.name)}
          onClose={() => setAsking(null)}
        >
          <p class="muted">{t('Das lässt sich nicht rückgängig machen.')}</p>
          <Problem>{error}</Problem>
          <div class="actions">
            <Button onClick={() => setAsking(null)}>{t('Abbrechen')}</Button>
            <Button
              kind="primary"
              busy={busy}
              onClick={() =>
                void run(async () => {
                  await files.purge(({ node }) => node.id === asking.node.id);
                  toast(t('„{0}“ gelöscht.', asking.node.name));
                  setAsking(null);
                })
              }
            >
              {t('Endgültig löschen')}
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
        <Button onClick={onClose}>{t('Abbrechen')}</Button>
        <Button kind="primary" busy={busy} onClick={() => void onConfirm()}>
          {t('Endgültig löschen')}
        </Button>
      </div>
      <Problem>{error}</Problem>
    </div>
  );
}

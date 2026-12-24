import { bytes, count, useStore, type EntryState } from '@sr/client';
import { useShell } from '@sr/shell';
import { t } from '@sr/text';
import { Button, Icon, Progress } from '@sr/ui';
import type { Entry, Uploads } from './uploads';

/** More rows help nobody and only make the page slow. */
const ROWS = 100;

/** Lies over the page while files are on their way. */
export function Tray({ uploads }: { uploads: Uploads }) {
  const entries = useStore(uploads.entries);
  const saved = useStore(uploads.saved);
  const problem = useStore(uploads.problem);
  const shown = useStore(uploads.shown);
  const autoLock = useStore(useShell().session.autoLock);
  if (!shown || entries.length === 0) return null;
  const { active } = uploads;
  const rows =
    entries.length > ROWS
      ? [...entries].sort((a, b) => Number(a.done) - Number(b.done)).slice(0, ROWS)
      : entries;
  return (
    <section class="tray" aria-label={t('Hochladen')}>
      <div class="tray-head">
        <h2>
          <span role="status">{t('{0} von {1} gespeichert', saved, entries.length)}</span>
        </h2>
        <Button
          kind="text"
          square
          aria-label={active ? t('Liste ausblenden') : t('Liste schließen')}
          onClick={() => {
            uploads.shown.set(false);
            if (!active) uploads.clearDone();
          }}
        >
          <Icon name="close" />
        </Button>
      </div>
      <div class="tray-body">
        {problem && (
          <div class="notice" role="alert">
            {problem}{' '}
            <Button kind="text" onClick={() => uploads.retry()}>
              {t('Weiter versuchen')}
            </Button>
          </div>
        )}
        <ul>
          {rows.map((entry) => (
            <Row key={entry.key} entry={entry} uploads={uploads} />
          ))}
        </ul>
        {entries.length > rows.length && (
          <p class="small">
            {t(
              'Dazu {0}.',
              count(entries.length - rows.length, '{0} weitere Datei', '{0} weitere Dateien'),
            )}
          </p>
        )}
        <p class="small">
          {t(
            'Wird auf deinem Gerät verschlüsselt. Bei einer Unterbrechung geht es an derselben Stelle weiter.',
          )}
          {active &&
            t(
              ' Nach {0} ohne Eingabe sperrt sich die App. Angefangene Dateien laufen dann weiter, der Rest wartet auf dein Passwort.',
              count(autoLock, '{0} Minute', '{0} Minuten'),
            )}
        </p>
        {active && entries.length > 1 && (
          <Button kind="text" onClick={() => uploads.cancelAll()}>
            {t('Rest abbrechen')}
          </Button>
        )}
      </div>
    </section>
  );
}

function describe(state: EntryState, size: number): string {
  switch (state.name) {
    case 'waiting':
      return t('Wartet');
    case 'preparing':
      return state.progress === undefined
        ? t('Wird geprüft')
        : t('Wird geprüft, {0} %', Math.floor(state.progress * 100));
    case 'sending':
      return state.offline
        ? t('Keine Verbindung, wartet')
        : t('{0} % von {1}', Math.floor(state.progress * 100), bytes(size));
    case 'saved':
      return t('Gespeichert');
    case 'known':
      return t('Schon vorhanden');
    case 'failed':
      return state.message;
  }
}

function Row({ entry, uploads }: { entry: Entry; uploads: Uploads }) {
  const state = useStore(entry.state);
  const failed = state.name === 'failed';
  const progress = entry.done ? 1 : state.name === 'sending' ? state.progress : 0;
  return (
    <li>
      <div class="tray-row">
        <div class="tray-text">
          <span class="tray-name">{entry.name}</span>
          <span class={failed ? 'tray-state failed' : 'tray-state'}>
            {describe(state, entry.size)}
          </span>
        </div>
        {failed && !state.final && (
          <Button
            kind="text"
            square
            aria-label={t('{0} noch einmal versuchen', entry.name)}
            onClick={() => uploads.retry(entry)}
          >
            <Icon name="rotate" size={18} />
          </Button>
        )}
        {!entry.done && (
          <Button
            kind="text"
            square
            aria-label={
              failed ? t('{0} aus der Liste nehmen', entry.name) : t('{0} abbrechen', entry.name)
            }
            onClick={() => uploads.cancel(entry)}
          >
            <Icon name="close" size={18} />
          </Button>
        )}
      </div>
      {!failed && <Progress label={entry.name} value={progress} done={entry.done} />}
    </li>
  );
}

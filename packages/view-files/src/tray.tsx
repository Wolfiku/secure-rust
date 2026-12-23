import { bytes, count, useStore, type EntryState } from '@sr/client';
import { useShell } from '@sr/shell';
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
    <section class="tray" aria-label="Hochladen">
      <div class="tray-head">
        <h2>
          <span role="status">
            {saved} von {entries.length} gespeichert
          </span>
        </h2>
        <Button
          kind="text"
          square
          aria-label={active ? 'Liste ausblenden' : 'Liste schließen'}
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
              Weiter versuchen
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
            Dazu {count(entries.length - rows.length, 'weitere Datei', 'weitere Dateien')}.
          </p>
        )}
        <p class="small">
          Wird auf deinem Gerät verschlüsselt. Bei einer Unterbrechung geht es an derselben Stelle
          weiter.
          {active &&
            ` Nach ${count(autoLock, 'Minute', 'Minuten')} ohne Eingabe sperrt sich die App. Angefangene Dateien laufen dann weiter, der Rest wartet auf dein Passwort.`}
        </p>
        {active && entries.length > 1 && (
          <Button kind="text" onClick={() => uploads.cancelAll()}>
            Rest abbrechen
          </Button>
        )}
      </div>
    </section>
  );
}

function describe(state: EntryState, size: number): string {
  switch (state.name) {
    case 'waiting':
      return 'Wartet';
    case 'preparing':
      return state.progress === undefined
        ? 'Wird geprüft'
        : `Wird geprüft, ${Math.floor(state.progress * 100)} %`;
    case 'sending':
      return state.offline
        ? 'Keine Verbindung, wartet'
        : `${Math.floor(state.progress * 100)} % von ${bytes(size)}`;
    case 'saved':
      return 'Gespeichert';
    case 'known':
      return 'Schon vorhanden';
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
            aria-label={`${entry.name} noch einmal versuchen`}
            onClick={() => uploads.retry(entry)}
          >
            <Icon name="rotate" size={18} />
          </Button>
        )}
        {!entry.done && (
          <Button
            kind="text"
            square
            aria-label={`${entry.name} ${failed ? 'aus der Liste nehmen' : 'abbrechen'}`}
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

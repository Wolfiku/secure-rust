import { bytes, count, useStore, type EntryState } from '@sr/client';
import { Link, useShell, useTitle } from '@sr/shell';
import { Button, Checkbox, FileDrop, Icon, Progress, Select } from '@sr/ui';
import { useState } from 'preact/hooks';
import { fromFile } from './archive';
import type { Gallery } from './gallery';
import type { Entry } from './uploads';

/** More rows help nobody and only make the page slow. */
const ROWS = 200;

export function UploadPage({ gallery, albumId }: { gallery: Gallery; albumId: string | null }) {
  const { uploads } = gallery;
  const { albums } = useStore(gallery.library);
  const entries = useStore(uploads.entries);
  const saved = useStore(uploads.saved);
  const problem = useStore(uploads.problem);
  const autoLock = useStore(useShell().session.autoLock);
  const [album, setAlbum] = useState(albumId ?? '');
  const [removePlace, setRemovePlace] = useState(true);
  useTitle('Hochladen');
  const add = (files: File[]) => {
    uploads.add(files.map((file) => fromFile(file, removePlace, album ? [album] : [])));
  };
  const from = albums.find(({ id }) => id === albumId);
  // Finished rows give way when there are too many.
  const shown =
    entries.length > ROWS
      ? [...entries].sort((a, b) => Number(b.active) - Number(a.active)).slice(0, ROWS)
      : entries;
  return (
    <div class="page upload-page">
      <div class="upload-head">
        <Link to={from ? `/album/${from.id}` : '/'} class="button text back-link">
          <Icon name="back" />
          {from?.name ?? 'Bilder'}
        </Link>
        <h1 class="h1">Hochladen</h1>
      </div>
      <FileDrop
        title="Bilder hierher ziehen oder auswählen"
        hint="JPEG, PNG, WebP, HEIC, bis 100 MB pro Bild"
        accept="image/jpeg,image/png,image/webp,image/gif,image/avif,image/heic,image/heif,.heic,.heif"
        onFiles={add}
      />
      <div class="upload-options">
        <div class="inline-field">
          <Select<string>
            label="Album"
            value={album}
            options={[
              ['', 'Kein Album'],
              ...albums.map(({ id, name }): [string, string] => [id, name]),
            ]}
            onValue={(id) => setAlbum(id)}
          />
        </div>
        <Checkbox label="Standortdaten entfernen" checked={removePlace} onValue={setRemovePlace} />
      </div>
      {problem && (
        <div class="notice damaged" role="alert">
          <span>{problem}</span>
          <Button kind="text" onClick={() => uploads.retry()}>
            Weiter versuchen
          </Button>
        </div>
      )}
      {entries.length > 0 && (
        <section class="upload-list">
          <div class="page-head">
            <h2 class="h2">
              <span role="status">
                {saved} von {entries.length} gespeichert
              </span>
            </h2>
            {entries.length > 1 && uploads.active && (
              <Button kind="text" onClick={() => uploads.cancelAll()}>
                Rest abbrechen
              </Button>
            )}
            {!uploads.active && (
              <Button kind="text" onClick={() => uploads.clearDone()}>
                Liste leeren
              </Button>
            )}
          </div>
          <ul>
            {shown.map((entry) => (
              <Row key={entry.key} entry={entry} gallery={gallery} />
            ))}
          </ul>
          {entries.length > shown.length && (
            <p class="muted">
              Dazu {count(entries.length - shown.length, 'weiteres Bild', 'weitere Bilder')}.
            </p>
          )}
        </section>
      )}
      <p class="muted">
        Lass dieses Fenster offen, bis alles gespeichert ist. Verschlüsselt wird auf deinem Gerät.
        {uploads.active &&
          ` Nach ${count(autoLock, 'Minute', 'Minuten')} ohne Eingabe sperrt sich die App. Angefangene Bilder laufen dann weiter, der Rest wartet auf dein Passwort.`}
      </p>
    </div>
  );
}

function describe(state: EntryState): string {
  switch (state.name) {
    case 'waiting':
      return 'Wartet';
    case 'preparing':
      return 'Wird verschlüsselt';
    case 'sending':
      return state.offline ? 'Keine Verbindung, wartet' : 'Wird hochgeladen';
    case 'saved':
      return state.note ? `Gespeichert, ${state.note}` : 'Gespeichert';
    case 'known':
      return 'Schon vorhanden';
    case 'failed':
      return state.message;
  }
}

function Row({ entry, gallery }: { entry: Entry; gallery: Gallery }) {
  const state = useStore(entry.state);
  const thumb = useStore(entry.thumb);
  const { name } = entry.source;
  const done = state.name === 'saved' || state.name === 'known';
  const progress = done ? 1 : state.name === 'sending' ? state.progress : 0;
  return (
    <li class="upload">
      <span class="upload-thumb">{thumb && <img src={thumb} alt="" />}</span>
      <div class="upload-text">
        <div>
          <span class="upload-name">{name}</span>
          <span class={state.name === 'failed' ? 'upload-state failed' : 'upload-state'}>
            {state.name === 'failed' ? describe(state) : `${describe(state)}, ${bytes(entry.size)}`}
          </span>
        </div>
        {state.name !== 'failed' && <Progress label={name} value={progress} done={done} />}
      </div>
      {done ? (
        <span class="upload-done">
          <Icon name="check" size={18} />
        </span>
      ) : (
        <>
          {state.name === 'failed' && !state.final && (
            <Button kind="text" onClick={() => gallery.uploads.retry(entry)}>
              Noch einmal
            </Button>
          )}
          <Button
            kind="text"
            square
            aria-label={`${name} ${state.name === 'failed' ? 'aus der Liste nehmen' : 'abbrechen'}`}
            onClick={() => gallery.uploads.cancel(entry)}
          >
            <Icon name="close" size={18} />
          </Button>
        </>
      )}
    </li>
  );
}

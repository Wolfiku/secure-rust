import { bytes, count, useStore, type EntryState } from '@sr/client';
import { Link, useShell, useTitle } from '@sr/shell';
import { t } from '@sr/text';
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
  useTitle(t('Hochladen'));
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
          {from?.name ?? t('Bilder')}
        </Link>
        <h1 class="h1">{t('Hochladen')}</h1>
      </div>
      <FileDrop
        title={t('Bilder hierher ziehen oder auswählen')}
        hint={t('JPEG, PNG, WebP, HEIC, bis 100 MB pro Bild')}
        accept="image/jpeg,image/png,image/webp,image/gif,image/avif,image/heic,image/heif,.heic,.heif"
        onFiles={add}
      />
      <div class="upload-options">
        <div class="inline-field">
          <Select<string>
            label={t('Album')}
            value={album}
            options={[
              ['', t('Kein Album')],
              ...albums.map(({ id, name }): [string, string] => [id, name]),
            ]}
            onValue={(id) => setAlbum(id)}
          />
        </div>
        <Checkbox
          label={t('Standortdaten entfernen')}
          checked={removePlace}
          onValue={setRemovePlace}
        />
      </div>
      {problem && (
        <div class="notice damaged" role="alert">
          <span>{problem}</span>
          <Button kind="text" onClick={() => uploads.retry()}>
            {t('Weiter versuchen')}
          </Button>
        </div>
      )}
      {entries.length > 0 && (
        <section class="upload-list">
          <div class="page-head">
            <h2 class="h2">
              <span role="status">{t('{0} von {1} gespeichert', saved, entries.length)}</span>
            </h2>
            {entries.length > 1 && uploads.active && (
              <Button kind="text" onClick={() => uploads.cancelAll()}>
                {t('Rest abbrechen')}
              </Button>
            )}
            {!uploads.active && (
              <Button kind="text" onClick={() => uploads.clearDone()}>
                {t('Liste leeren')}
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
              {t(
                'Dazu {0}.',
                count(entries.length - shown.length, '{0} weiteres Bild', '{0} weitere Bilder'),
              )}
            </p>
          )}
        </section>
      )}
      <p class="muted">
        {t(
          'Lass dieses Fenster offen, bis alles gespeichert ist. Verschlüsselt wird auf deinem Gerät.',
        )}
        {uploads.active &&
          t(
            ' Nach {0} ohne Eingabe sperrt sich die App. Angefangene Bilder laufen dann weiter, der Rest wartet auf dein Passwort.',
            count(autoLock, '{0} Minute', '{0} Minuten'),
          )}
      </p>
    </div>
  );
}

function describe(state: EntryState): string {
  switch (state.name) {
    case 'waiting':
      return t('Wartet');
    case 'preparing':
      return t('Wird verschlüsselt');
    case 'sending':
      return state.offline ? t('Keine Verbindung, wartet') : t('Wird hochgeladen');
    case 'saved':
      return state.note ? t('Gespeichert, {0}', state.note) : t('Gespeichert');
    case 'known':
      return t('Schon vorhanden');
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
              {t('Noch einmal')}
            </Button>
          )}
          <Button
            kind="text"
            square
            aria-label={
              state.name === 'failed'
                ? t('{0} aus der Liste nehmen', name)
                : t('{0} abbrechen', name)
            }
            onClick={() => gallery.uploads.cancel(entry)}
          >
            <Icon name="close" size={18} />
          </Button>
        </>
      )}
    </li>
  );
}

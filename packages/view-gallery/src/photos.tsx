import { count, messageFor, saveCollected, saveFile, useStore } from '@sr/client';
import { Link, useAction, useTitle, useKeys, useNavigate, usePane } from '@sr/shell';
import { t } from '@sr/text';
import { Button, Dialog, Icon, Input, Problem, SearchField, toast } from '@sr/ui';
import { useMemo, useRef, useState } from 'preact/hooks';
import { collectPhotos } from './archive';
import { fileTitle, pathOfPhoto, type Gallery } from './gallery';
import { Grid } from './grid';
import { FAVORITES, monthSpan, type Album, type Photo } from './model';

const pictures = (amount: number): string => count(amount, '{0} Bild', '{0} Bilder');

/** All pictures, the favourites or an album, see `Gallery.visible`. */
export function PhotosPage({ gallery, place }: { gallery: Gallery; place: string | null }) {
  const navigate = useNavigate();
  const library = useStore(gallery.library);
  const query = useStore(gallery.query);
  const loaded = useStore(gallery.collection.loaded);
  const offline = useStore(gallery.fresh.problem);
  const [selected, setSelected] = useState<ReadonlySet<string> | null>(null);
  const last = useRef<string | null>(null);
  const favorites = place === FAVORITES;
  const album = library.albums.find(({ id }) => id === place);
  const photos = useMemo(() => gallery.visible(place, query), [gallery, library, query, place]);
  const title = album?.name ?? (favorites ? t('Favoriten') : t('Bilder'));
  useTitle(title);

  useKeys((event) => {
    if (event.key === 'Escape') setSelected(null);
  });

  if (place && !favorites && !album) {
    return loaded ? (
      <div class="page">
        <h1 class="h1">{t('Dieses Album gibt es nicht mehr')}</h1>
        <p class="muted">{t('Es wurde gelöscht, vielleicht auf einem anderen Gerät.')}</p>
        <div>
          <Button onClick={() => navigate('/alben')}>{t('Zu den Alben')}</Button>
        </div>
      </div>
    ) : (
      <Waiting problem={offline} />
    );
  }

  const toggle = (photo: Photo, range: boolean) => {
    const next = new Set(selected);
    const from = photos.findIndex(({ id }) => id === last.current);
    const to = photos.indexOf(photo);
    if (range && from >= 0) {
      const part = photos.slice(Math.min(from, to), Math.max(from, to) + 1);
      for (const { id } of part) next.add(id);
    } else if (!next.delete(photo.id)) next.add(photo.id);
    last.current = photo.id;
    setSelected(next);
  };

  return (
    <div class="photos">
      {album ? <AlbumHead gallery={gallery} album={album} /> : <h1 class="sr-only">{title}</h1>}
      {selected ? (
        <SelectionBar
          gallery={gallery}
          album={album ?? null}
          photos={photos.filter(({ id }) => selected.has(id))}
          onEnd={() => setSelected(null)}
        />
      ) : (
        <div class="photos-tools">
          <SearchField
            label={t('Bilder durchsuchen')}
            value={query}
            onValue={(value) => gallery.query.set(value)}
          />
          {!favorites && (
            <Link class="button primary with-icon" to={`/hochladen${album ? `/${album.id}` : ''}`}>
              <Icon name="upload" />
              {t('Hochladen')}
            </Link>
          )}
          <Button
            class="photos-select"
            disabled={photos.length === 0}
            onClick={() => setSelected(new Set())}
          >
            {t('Auswählen')}
          </Button>
        </div>
      )}
      <div class="photos-notes">
        <Problem>{offline}</Problem>
        <UploadNote gallery={gallery} />
        {!place && library.damaged.photos.length > 0 && <Damaged gallery={gallery} />}
      </div>
      <Grid
        key={place ?? ''}
        gallery={gallery}
        photos={photos}
        place={place ?? ''}
        selected={selected}
        onOpen={(photo) => navigate(pathOfPhoto(place, photo.id))}
        onToggle={toggle}
      />
      <div class="photos-hint muted" role="status">
        {!loaded &&
          !offline &&
          photos.length === 0 &&
          t('Bilder werden geladen und entschlüsselt.')}
        {loaded &&
          photos.length === 0 &&
          (query && gallery.visible(place, '').length > 0
            ? t('Kein Bild gefunden. Gesucht wird nur in deinem Browser, nicht auf dem Server.')
            : album
              ? t(
                  'Dieses Album ist noch leer. Lade Bilder hoch oder wähle unter „Bilder“ welche aus.',
                )
              : favorites
                ? t('Noch keine Favoriten. Öffne ein Bild und tippe auf das Herz.')
                : t(
                    'Noch keine Bilder. Lade die ersten hoch, sie werden auf deinem Gerät verschlüsselt.',
                  ))}
      </div>
    </div>
  );
}

export function Waiting({ problem }: { problem: string | null }) {
  return (
    <div class="page">
      {problem ? (
        <Problem>{problem}</Problem>
      ) : (
        <p class="muted" role="status">
          {t('Bilder werden geladen und entschlüsselt.')}
        </p>
      )}
    </div>
  );
}

function UploadNote({ gallery }: { gallery: Gallery }) {
  const entries = useStore(gallery.uploads.entries);
  const saved = useStore(gallery.uploads.saved);
  const problem = useStore(gallery.uploads.problem);
  if (!gallery.uploads.active) return null;
  return (
    <p class="notice plain">
      {problem ?? t('Wird hochgeladen, {0} von {1} gespeichert.', saved, entries.length)}{' '}
      <Link to="/hochladen">{t('Ansehen')}</Link>
    </p>
  );
}

function Damaged({ gallery }: { gallery: Gallery }) {
  const { damaged } = useStore(gallery.library);
  const [asking, setAsking] = useState(false);
  const { busy, error, run } = useAction();
  const amount = damaged.photos.length;
  return (
    <div class="notice damaged">
      <span>
        {t(
          '{0} Alle anderen sind davon nicht betroffen.',
          amount === 1
            ? t('Ein Bild ist beschädigt oder lässt sich nicht entschlüsseln.')
            : t('{0} Bilder sind beschädigt oder lassen sich nicht entschlüsseln.', amount),
        )}
      </span>
      <Button kind="text" onClick={() => setAsking(true)}>
        {t('Entfernen')}
      </Button>
      {asking && (
        <Dialog title={t('Beschädigte Bilder entfernen?')} onClose={() => setAsking(false)}>
          <p class="muted">
            {t(
              'Vielleicht gibt es eine Sicherung des Servers, in der sie noch heil sind. Nach dem Entfernen sind sie hier endgültig weg.',
            )}
          </p>
          <Problem>{error}</Problem>
          <div class="actions">
            <Button onClick={() => setAsking(false)}>{t('Abbrechen')}</Button>
            <Button
              kind="primary"
              busy={busy}
              onClick={() => void run(() => gallery.remove(damaged.photos))}
            >
              {t('Entfernen')}
            </Button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

function AlbumHead({ gallery, album }: { gallery: Gallery; album: Album }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState<'rename' | 'remove' | null>(null);
  const [name, setName] = useState(album.name);
  const { busy, error, run } = useAction();
  const close = () => setOpen(null);
  return (
    <div class="album-head">
      <Link to="/alben" class="button text back-link">
        <Icon name="back" />
        {t('Alben')}
      </Link>
      <div class="album-title">
        <div>
          <h1 class="h1">{album.name}</h1>
          <p class="muted">
            {[pictures(album.photos.length), monthSpan(album.photos)].filter(Boolean).join(', ')}
          </p>
        </div>
        <div class="album-actions">
          <Button
            kind="text"
            onClick={() => {
              setName(album.name);
              setOpen('rename');
            }}
          >
            {t('Umbenennen')}
          </Button>
          <Button kind="text" onClick={() => setOpen('remove')}>
            {t('Album löschen')}
          </Button>
        </div>
      </div>
      {open === 'rename' && (
        <Dialog title={t('Album umbenennen')} onClose={close}>
          <form
            class="stack"
            onSubmit={(event) => {
              event.preventDefault();
              if (name.trim()) void run(() => gallery.renameAlbum(album.id, name).then(close));
            }}
          >
            <Input
              label={t('Name des Albums')}
              value={name}
              onValue={setName}
              maxLength={100}
              autoFocus
            />
            <Problem>{error}</Problem>
            <div class="actions">
              <Button onClick={close}>{t('Abbrechen')}</Button>
              <Button kind="primary" type="submit" busy={busy || !name.trim()}>
                {t('Umbenennen')}
              </Button>
            </div>
          </form>
        </Dialog>
      )}
      {open === 'remove' && (
        <Dialog title={t('Album „{0}“ löschen?', album.name)} onClose={close}>
          <p class="muted">{t('Die Bilder darin bleiben unter „Bilder“ erhalten.')}</p>
          <Problem>{error}</Problem>
          <div class="actions">
            <Button onClick={close}>{t('Abbrechen')}</Button>
            <Button
              kind="primary"
              busy={busy}
              onClick={() =>
                void run(async () => {
                  await gallery.removeAlbum(album.id);
                  navigate('/alben', { replace: true });
                })
              }
            >
              {t('Album löschen')}
            </Button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

function SelectionBar({
  gallery,
  album,
  photos,
  onEnd,
}: {
  gallery: Gallery;
  album: Album | null;
  photos: Photo[];
  onEnd(): void;
}) {
  const { share } = usePane();
  const [open, setOpen] = useState<'album' | 'remove' | null>(null);
  const { busy, error, run } = useAction();
  const ids = photos.map(({ id }) => id);
  const all = photos.length > 0 && photos.every(({ favorite }) => favorite);
  const attempt = async (action: () => Promise<unknown>) => {
    try {
      await action();
    } catch (problem) {
      toast(messageFor(problem));
    }
  };
  const act = (action: () => Promise<unknown>) => void run(() => attempt(action));
  const none = photos.length === 0 || busy;
  return (
    <>
      <div class="selection">
        <Button kind="text" square aria-label={t('Auswahl beenden')} onClick={onEnd}>
          <Icon name="close" />
        </Button>
        <p role="status">{t('{0} ausgewählt', pictures(photos.length))}</p>
      </div>
      <div class="dark-actions selection-actions">
        <Button
          kind="text"
          busy={none}
          aria-pressed={all}
          onClick={() => act(() => gallery.setFavorite(ids, !all))}
        >
          <Icon name="heart" filled={all} />
          <span>{t('Favorit')}</span>
        </Button>
        {share && (
          <Button kind="text" busy={none} onClick={() => share(gallery.toShare(photos))}>
            <Icon name="send" />
            <span>{t('Teilen')}</span>
          </Button>
        )}
        <Button kind="text" busy={none} onClick={() => setOpen('album')}>
          <Icon name="album" />
          <span>{t('Zu Album')}</span>
        </Button>
        {album && (
          <Button
            kind="text"
            busy={none}
            onClick={() =>
              act(async () => {
                await gallery.takeFrom(album.id, ids);
                toast(t('Aus „{0}“ entfernt.', album.name), {
                  label: t('Rückgängig'),
                  run: () => void attempt(() => gallery.addTo(album.id, ids)),
                });
                onEnd();
              })
            }
          >
            <Icon name="close" />
            <span>{t('Aus Album')}</span>
          </Button>
        )}
        <Button kind="text" busy={none} onClick={() => act(() => save(gallery, photos))}>
          <Icon name="download" />
          <span>{t('Laden')}</span>
        </Button>
        <Button kind="text" busy={none} onClick={() => setOpen('remove')}>
          <Icon name="trash" />
          <span>{t('Löschen')}</span>
        </Button>
      </div>
      {open === 'album' && (
        <ChooseAlbum
          gallery={gallery}
          photos={photos}
          onClose={(done) => {
            setOpen(null);
            if (done) onEnd();
          }}
        />
      )}
      {open === 'remove' && (
        <Dialog
          title={t('{0} endgültig löschen?', pictures(photos.length))}
          onClose={() => setOpen(null)}
        >
          <p class="muted">
            {photos.length === 1
              ? t('Es verschwindet auch aus allen Alben.')
              : t('Sie verschwinden auch aus allen Alben.')}
          </p>
          <Problem>{error}</Problem>
          <div class="actions">
            <Button onClick={() => setOpen(null)}>{t('Abbrechen')}</Button>
            <Button
              kind="primary"
              busy={busy}
              onClick={() =>
                void run(async () => {
                  await gallery.remove(ids);
                  toast(t('{0} gelöscht.', pictures(ids.length)));
                  onEnd();
                })
              }
            >
              {t('Löschen')}
            </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}

/** One picture as it is, several as an archive. */
export async function save(gallery: Gallery, photos: Photo[]): Promise<void> {
  const [first] = photos;
  if (!first) return;
  if (photos.length > 1) {
    toast(await saveCollected(t('bilder'), [collectPhotos(gallery, photos)]));
    return;
  }
  const { blob, extension } = await gallery.finished(first);
  saveFile(`${fileTitle(first)}.${extension}`, blob, blob.type);
}

function ChooseAlbum({
  gallery,
  photos,
  onClose,
}: {
  gallery: Gallery;
  photos: Photo[];
  onClose(done: boolean): void;
}) {
  const { albums } = useStore(gallery.library);
  const [name, setName] = useState('');
  const { busy, error, run } = useAction();
  const ids = photos.map(({ id }) => id);
  const finish = (title: string) => {
    toast(t('Zu „{0}“ hinzugefügt.', title));
    onClose(true);
  };
  return (
    <Dialog title={t('Zu Album hinzufügen')} onClose={() => onClose(false)}>
      {albums.length > 0 && (
        <ul class="album-choice">
          {albums.map((album) => (
            <li key={album.id}>
              <button
                type="button"
                aria-disabled={busy}
                onClick={() =>
                  void run(() => gallery.addTo(album.id, ids).then(() => finish(album.name)))
                }
              >
                <span>{album.name}</span>
                <span class="small">{pictures(album.photos.length)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <form
        class="stack"
        onSubmit={(event) => {
          event.preventDefault();
          if (name.trim()) {
            void run(() => gallery.createAlbum(name, ids).then(() => finish(name.trim())));
          }
        }}
      >
        <Input label={t('Neues Album')} value={name} onValue={setName} maxLength={100} />
        <Problem>{error}</Problem>
        <div class="actions">
          <Button onClick={() => onClose(false)}>{t('Abbrechen')}</Button>
          <Button kind="primary" type="submit" busy={busy || !name.trim()}>
            {t('Anlegen und hinzufügen')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

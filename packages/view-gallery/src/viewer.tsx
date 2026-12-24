import { bytes, saveFile, useStore } from '@sr/client';
import { Link, Main, useAction, useTitle, useKeys, useNavigate, usePane } from '@sr/shell';
import { t } from '@sr/text';
import { Button, Icon, Problem, toast } from '@sr/ui';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { UnreadableError, fileTitle, pathOfList, pathOfPhoto, type Gallery } from './gallery';
import { Thumb, usePreview } from './grid';
import { EXTENSION, type Place } from './metadata';
import { FAVORITES, dayOf, type Photo } from './model';
import { Waiting, save } from './photos';
import { finalSize } from './render';

const PLACES: Record<Place, string> = {
  removed: t('Beim Hochladen entfernt'),
  none: t('Keiner im Bild'),
  kept: t('Im Original enthalten'),
  unknown: t('Nicht vollständig prüfbar'),
};

export function ViewerPage({
  gallery,
  id,
  place,
}: {
  gallery: Gallery;
  id: string;
  /** The list it was opened from, see `Gallery.visible`. */
  place: string | null;
}) {
  const navigate = useNavigate();
  const { share } = usePane();
  const library = useStore(gallery.library);
  const query = useStore(gallery.query);
  const loaded = useStore(gallery.collection.loaded);
  const offline = useStore(gallery.fresh.problem);
  const [deleting, setDeleting] = useState(false);
  const { busy, error, setError, run } = useAction();
  const album = library.albums.find((one) => one.id === place);
  const photo = library.byId.get(id);
  const list = useMemo(() => {
    // One that is no favourite any more keeps its place until the next one is opened.
    const found = gallery.visible(place, query, id);
    return photo && found.includes(photo) ? found : gallery.visible(place, '', id);
  }, [gallery, library, place, query, id]);
  const index = photo ? list.indexOf(photo) : -1;
  const home = pathOfList(place);
  const pathTo = (target: Photo) => pathOfPhoto(place, target.id);
  const previous = list[index - 1];
  const next = list[index + 1];
  // Ahead of the drawn picture when keys are pressed faster than the page is drawn.
  const at = useRef(id);
  at.current = id;
  const show = (target: Photo | undefined) => {
    if (!target) return;
    at.current = target.id;
    navigate(pathTo(target), { replace: true });
  };
  const step = (by: number) => show(list[list.findIndex((one) => one.id === at.current) + by]);
  useTitle(photo?.title ?? t('Bild'));

  useEffect(() => {
    setDeleting(false);
    setError(null);
  }, [id]);

  useKeys((event) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.target instanceof HTMLInputElement) return;
    if (event.key === 'ArrowLeft') step(-1);
    else if (event.key === 'ArrowRight') step(1);
    else if (event.key === 'Escape') navigate(home);
  });

  if (!photo) {
    if (!loaded) return <Waiting problem={offline} />;
    return (
      <Main class="page">
        <h1 class="h1">{t('Dieses Bild gibt es nicht mehr')}</h1>
        <p class="muted">{t('Es wurde gelöscht, vielleicht auf einem anderen Gerät.')}</p>
        <div>
          <Button onClick={() => navigate(home)}>{t('Zurück')}</Button>
        </div>
      </Main>
    );
  }

  const size = finalSize(photo, photo.edit);
  const albums = library.albumsOf.get(id) ?? [];
  const facts: [string, string][] = [
    [photo.dateFrom === 'camera' ? t('Aufgenommen') : t('Datum der Datei'), dayOf(photo)],
    [t('Album'), albums.map(({ name }) => name).join(', ') || t('Keins')],
    [t('Auflösung'), photo.width > 0 ? `${size.width} × ${size.height}` : t('Unbekannt')],
    [t('Größe'), bytes(photo.size)],
    [t('Standort'), PLACES[photo.place]],
  ];
  return (
    <div class="viewer">
      <header class="viewer-bar">
        <Link to={home} class="button text back-link">
          <Icon name="back" />
          <span>{album?.name ?? (place === FAVORITES ? t('Favoriten') : t('Bilder'))}</span>
        </Link>
        <p>{t('{0} von {1}', index + 1, list.length)}</p>
        <div class="dark-actions">
          <Button
            kind="text"
            aria-pressed={photo.favorite}
            busy={busy}
            onClick={() => void run(() => gallery.setFavorite([id], !photo.favorite))}
          >
            <Icon name="heart" filled={photo.favorite} />
            <span>{t('Favorit')}</span>
          </Button>
          {share && (
            <Button kind="text" onClick={() => share(gallery.toShare([photo]))}>
              <Icon name="send" />
              <span>{t('Teilen')}</span>
            </Button>
          )}
          <Link class="button text" to={`${pathTo(photo)}/bearbeiten`}>
            <Icon name="edit" />
            <span>{t('Bearbeiten')}</span>
          </Link>
          <Button
            kind="text"
            busy={busy}
            onClick={() =>
              void run(async () => {
                try {
                  await save(gallery, [photo]);
                } catch (problem) {
                  if (!(problem instanceof UnreadableError)) throw problem;
                  toast(t('Dieser Browser kann das bearbeitete Bild nicht erzeugen.'));
                }
              })
            }
          >
            <Icon name="download" />
            <span>{t('Laden')}</span>
          </Button>
          <Button kind="text" busy={busy} onClick={() => setDeleting(true)}>
            <Icon name="trash" />
            <span>{t('Löschen')}</span>
          </Button>
        </div>
      </header>
      {deleting && (
        <div class="bar" role="alert">
          <span>{t('Bild endgültig löschen?')}</span>
          <Button onClick={() => setDeleting(false)}>{t('Abbrechen')}</Button>
          <Button
            kind="primary"
            busy={busy}
            onClick={() =>
              void run(async () => {
                const after = next ?? previous;
                await gallery.remove([id]);
                navigate(after ? pathTo(after) : home, { replace: true });
              })
            }
          >
            {t('Löschen')}
          </Button>
        </div>
      )}
      <Problem>{error}</Problem>
      <Main class="viewer-main">
        <div class="viewer-side">
          <Stage onPrevious={() => show(previous)} onNext={() => show(next)}>
            <Picture key={id} gallery={gallery} photo={photo} />
            {previous && (
              <button
                type="button"
                class="stage-step previous"
                aria-label={t('Vorheriges Bild')}
                onClick={() => show(previous)}
              >
                <Icon name="back" size={24} />
              </button>
            )}
            {next && (
              <button
                type="button"
                class="stage-step next"
                aria-label={t('Nächstes Bild')}
                onClick={() => show(next)}
              >
                <Icon name="next" size={24} />
              </button>
            )}
          </Stage>
          <Film gallery={gallery} photos={list} index={index} onShow={show} />
          <Ahead gallery={gallery} photo={next} />
        </div>
        <aside class="viewer-info" aria-label={t('Angaben zum Bild')}>
          <h1>{photo.title || t('Ohne Titel')}</h1>
          <>
            <dl class="viewer-facts">
              {facts.map(([name, value]) => (
                <div key={name}>
                  <dt>{name}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
            {photo.edit && (
              <Button
                busy={busy}
                onClick={() =>
                  void run(async () => {
                    const blob = await gallery.original(photo);
                    saveFile(
                      t('{0} (Original).{1}', fileTitle(photo), EXTENSION[photo.format]),
                      blob,
                      blob.type,
                    );
                  })
                }
              >
                {t('Original laden')}
              </Button>
            )}
          </>
        </aside>
      </Main>
    </div>
  );
}

/** Fetches the following picture early, so that going on feels immediate. */
function Ahead({ gallery, photo }: { gallery: Gallery; photo: Photo | undefined }) {
  usePreview(gallery, photo?.medium ?? null);
  return null;
}

const SWIPE = 50;

function Stage({
  onPrevious,
  onNext,
  children,
}: {
  onPrevious(): void;
  onNext(): void;
  children: preact.ComponentChildren;
}) {
  const start = useRef<{ x: number; y: number } | null>(null);
  return (
    <div
      class="stage"
      onTouchStart={({ touches }) => {
        const [touch] = touches;
        start.current =
          touch && touches.length === 1 ? { x: touch.clientX, y: touch.clientY } : null;
      }}
      onTouchEnd={({ changedTouches }) => {
        const [touch] = changedTouches;
        if (!touch || !start.current) return;
        const x = touch.clientX - start.current.x;
        const y = touch.clientY - start.current.y;
        start.current = null;
        if (Math.abs(x) < SWIPE || Math.abs(x) < 2 * Math.abs(y)) return;
        if (x > 0) onPrevious();
        else onNext();
      }}
    >
      {children}
    </div>
  );
}

function Picture({ gallery, photo }: { gallery: Gallery; photo: Photo }) {
  const medium = usePreview(gallery, photo.medium);
  const small = usePreview(gallery, photo.small);
  const { busy, error, setError, run } = useAction();
  if (typeof medium === 'object') return <img src={medium.url} alt={photo.title} />;
  if (medium === 'loading') {
    return typeof small === 'object' ? (
      <img src={small.url} alt={photo.title} />
    ) : (
      <p class="stage-text" role="status">
        {t('Wird entschlüsselt')}
      </p>
    );
  }
  const broken = medium === 'broken';
  return (
    <div class="stage-text">
      <p>
        {broken
          ? t('Die Vorschau ist beschädigt. Das Original ist davon nicht betroffen.')
          : t(
              'Das Original ist gesichert. Der Browser, mit dem es hochgeladen wurde, konnte dieses Format nicht anzeigen.',
            )}
      </p>
      <Button
        busy={busy}
        onClick={() =>
          void run(async () => {
            try {
              await gallery.makePreview(photo);
            } catch (problem) {
              if (!(problem instanceof UnreadableError)) throw problem;
              setError(t('Auch dieser Browser kann das Bild nicht lesen.'));
            }
          })
        }
      >
        {busy ? t('Wird erzeugt') : t('Vorschau erzeugen')}
      </Button>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

const CELL = 64;

/** Only the visible part exists, a strip can be thousands of pictures long. */
function Film({
  gallery,
  photos,
  index,
  onShow,
}: {
  gallery: Gallery;
  photos: Photo[];
  index: number;
  onShow(photo: Photo): void;
}) {
  const strip = useRef<HTMLDivElement>(null);
  const [range, setRange] = useState({ from: index - 12, to: index + 12 });
  const look = () => {
    const element = strip.current;
    if (!element) return;
    const from = Math.floor(element.scrollLeft / CELL) - 4;
    const to = from + Math.ceil(element.clientWidth / CELL) + 8;
    setRange((old) => (old.from === from && old.to === to ? old : { from, to }));
  };
  useLayoutEffect(() => {
    const element = strip.current;
    if (!element) return;
    const left = index * CELL + 12;
    const inside =
      left >= element.scrollLeft && left + CELL <= element.scrollLeft + element.clientWidth;
    if (!inside) element.scrollLeft = left - (element.clientWidth - CELL) / 2;
    look();
  }, [index, photos.length]);
  useEffect(() => {
    addEventListener('resize', look);
    return () => removeEventListener('resize', look);
  }, []);
  const from = Math.max(0, range.from);
  return (
    <div class="film" ref={strip} onScroll={look}>
      <div style={{ width: `${photos.length * CELL - 4}px` }}>
        {photos.slice(from, Math.max(from, range.to)).map((photo, n) => (
          <button
            key={photo.id}
            type="button"
            aria-label={photo.title}
            aria-current={from + n === index ? 'true' : undefined}
            style={{ left: `${(from + n) * CELL}px` }}
            onClick={() => onShow(photo)}
          >
            <Thumb gallery={gallery} photo={photo} />
          </button>
        ))}
      </div>
    </div>
  );
}

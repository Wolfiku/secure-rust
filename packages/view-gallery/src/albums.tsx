import { count, useStore } from '@sr/client';
import { Link, useAction, useTitle, useNavigate } from '@sr/shell';
import { t } from '@sr/text';
import { Button, Icon, Input, Problem } from '@sr/ui';
import { useState } from 'preact/hooks';
import type { Gallery } from './gallery';
import { Thumb } from './grid';
import { Waiting } from './photos';

export function AlbumsPage({ gallery }: { gallery: Gallery }) {
  const navigate = useNavigate();
  const { albums } = useStore(gallery.library);
  const loaded = useStore(gallery.collection.loaded);
  const offline = useStore(gallery.fresh.problem);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const { busy, error, run } = useAction();
  useTitle(t('Alben'));
  if (!loaded && albums.length === 0) return <Waiting problem={offline} />;
  return (
    <div class="page albums-page">
      <div class="page-head">
        <h1 class="h1">{t('Alben')}</h1>
        {!creating && (
          <Button kind="primary" class="with-icon" onClick={() => setCreating(true)}>
            <Icon name="plus" />
            {t('Neues Album')}
          </Button>
        )}
      </div>
      <Problem>{offline}</Problem>
      {creating && (
        <form
          class="inline-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (!name.trim()) return;
            void run(async () => navigate(`/album/${await gallery.createAlbum(name)}`));
          }}
        >
          <div class="inline-field">
            <Input
              label={t('Name des Albums')}
              value={name}
              onValue={setName}
              maxLength={100}
              error={error}
              autoFocus
            />
          </div>
          <Button kind="primary" class="tall" type="submit" busy={busy || !name.trim()}>
            {t('Anlegen')}
          </Button>
          <Button
            class="tall"
            onClick={() => {
              setCreating(false);
              setName('');
            }}
          >
            {t('Abbrechen')}
          </Button>
        </form>
      )}
      {albums.length > 0 && (
        <ul class="albums">
          {albums.map(({ id, name: title, photos }) => (
            <li key={id}>
              <Link to={`/album/${id}`} class="album">
                <span class={`album-cover cover-${Math.min(photos.length, 3)}`}>
                  {photos.slice(0, 3).map((photo) => (
                    <span key={photo.id}>
                      <Thumb gallery={gallery} photo={photo} />
                    </span>
                  ))}
                </span>
                <span class="album-name">
                  <span>{title}</span>
                  <span class="muted">{count(photos.length, '{0} Bild', '{0} Bilder')}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <p class="muted text-width">
        {albums.length === 0 && t('Noch keine Alben. ')}
        {t(
          'Auch Albumnamen sind verschlüsselt. Ein Bild kann in mehreren Alben liegen und belegt den Speicher nur einmal.',
        )}
      </p>
    </div>
  );
}

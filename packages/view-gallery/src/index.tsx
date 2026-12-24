import {
  count,
  mainRouter,
  saveCollected,
  type Collected,
  type Importable,
  type Session,
} from '@sr/client';
import type { ModuleInfo, NavItem } from '@sr/shell';
import { t } from '@sr/text';
import './gallery.css';
import { AlbumsPage } from './albums';
import { collectPhotos, importPhotos } from './archive';
import { EditorPage } from './editor';
import { Gallery } from './gallery';
import { FAVORITES } from './model';
import { PhotosPage } from './photos';
import { UploadPage } from './upload-page';
import { ViewerPage } from './viewer';

export type { Gallery } from './gallery';
export { Thumb } from './grid';
export { dayOf, monthSpan } from './model';

export const GALLERY: ModuleInfo = {
  id: 'gallery',
  name: 'Gallery',
  about: t('Bilder und Alben'),
  label: t('Bilder'),
  one: '{0} Bild',
  many: '{0} Bilder',
};

export const GALLERY_NAV: NavItem[] = [
  { path: '/', label: t('Bilder'), icon: 'image', owns: ['/bild/', '/hochladen'] },
  { path: '/alben', label: t('Alben'), icon: 'album', owns: ['/album/'] },
  { path: `/${FAVORITES}`, label: t('Favoriten'), icon: 'heart' },
];

const ID = '([0-9a-f]{32})';
const PHOTO = new RegExp(`^/(?:bild|(${FAVORITES})|album/${ID})/${ID}(/bearbeiten)?$`);
const ALBUM = new RegExp(`^/album/${ID}$`);
const UPLOAD = new RegExp(`^/hochladen(?:/${ID})?$`);

/** Everything Gallery brings along, used by the app itself and by Tools. */
export function createGallery(session: Session, router = mainRouter) {
  const gallery = new Gallery(session);
  const collect = async (folder = ''): Promise<Collected | null> => {
    await gallery.collection.sync();
    const { photos } = gallery.library.value;
    return photos.length > 0 ? collectPhotos(gallery, photos, folder) : null;
  };
  return {
    gallery,
    collect,
    isBare: (path: string): boolean => PHOTO.test(path),
    view(path: string) {
      const photo = PHOTO.exec(path);
      if (photo) {
        const [, favorites, album, id, editing] = photo;
        if (editing) {
          return <EditorPage gallery={gallery} id={id!} back={path.replace(/\/bearbeiten$/, '')} />;
        }
        return <ViewerPage gallery={gallery} id={id!} place={favorites ?? album ?? null} />;
      }
      const upload = UPLOAD.exec(path);
      if (upload) return <UploadPage key={path} gallery={gallery} albumId={upload[1] ?? null} />;
      if (path === '/alben') return <AlbumsPage gallery={gallery} />;
      const place = path === `/${FAVORITES}` ? FAVORITES : (ALBUM.exec(path)?.[1] ?? null);
      return <PhotosPage key={place ?? ''} gallery={gallery} place={place} />;
    },
    async exportAll(progress: (done: number, total: number) => void): Promise<string> {
      const part = await collect();
      if (!part) return t('Es gibt noch keine Bilder zum Exportieren.');
      return saveCollected('gallery', [part], progress);
    },
    /** Leads to the uploads unless `show` is false. */
    async importFiles(sources: Importable[], show = true): Promise<string> {
      const { added, skipped } = await importPhotos(gallery, sources);
      if (added > 0 && show) router.navigate('/hochladen');
      const text = t('{0} hochgeladen.', count(added, '{0} Bild wird', '{0} Bilder werden'));
      return skipped > 0
        ? t('{0} {1} übersprungen.', text, count(skipped, '{0} Datei', '{0} Dateien'))
        : text;
    },
  };
}

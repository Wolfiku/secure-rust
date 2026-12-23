import { count, navigate, type Session } from '@sr/client';
import './gallery.css';
import { AlbumsPage } from './albums';
import { exportPhotos, importPhotos } from './archive';
import { EditorPage } from './editor';
import { Gallery } from './gallery';
import { PhotosPage } from './photos';
import { UploadPage } from './upload-page';
import { ViewerPage } from './viewer';

const ID = '([0-9a-f]{32})';
const PHOTO = new RegExp(`^/(?:bild|album/${ID})/${ID}(/bearbeiten)?$`);
const ALBUM = new RegExp(`^/album/${ID}$`);
const UPLOAD = new RegExp(`^/hochladen(?:/${ID})?$`);

/** Everything Gallery brings along, used by the app itself and by Tools. */
export function createGallery(session: Session) {
  const gallery = new Gallery(session);
  return {
    gallery,
    isBare: (path: string): boolean => PHOTO.test(path),
    view(path: string) {
      const photo = PHOTO.exec(path);
      if (photo) {
        const [, album, id, editing] = photo;
        if (editing) {
          return <EditorPage gallery={gallery} id={id!} back={path.replace(/\/bearbeiten$/, '')} />;
        }
        return <ViewerPage gallery={gallery} id={id!} albumId={album ?? null} />;
      }
      const upload = UPLOAD.exec(path);
      if (upload) return <UploadPage key={path} gallery={gallery} albumId={upload[1] ?? null} />;
      if (path === '/alben') return <AlbumsPage gallery={gallery} />;
      const album = ALBUM.exec(path)?.[1] ?? null;
      return <PhotosPage key={album ?? ''} gallery={gallery} albumId={album} />;
    },
    async exportAll(progress: (done: number, total: number) => void): Promise<string> {
      await gallery.collection.sync();
      const { photos } = gallery.library.value;
      if (photos.length === 0) return 'Es gibt noch keine Bilder zum Exportieren.';
      return exportPhotos(gallery, photos, 'gallery', progress);
    },
    async importFiles(files: File[]): Promise<string> {
      const { added, skipped } = await importPhotos(gallery, files);
      if (added > 0) navigate('/hochladen');
      const text = `${count(added, 'Bild wird', 'Bilder werden')} hochgeladen.`;
      return skipped > 0 ? `${text} ${count(skipped, 'Datei', 'Dateien')} übersprungen.` : text;
    },
  };
}

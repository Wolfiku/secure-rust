import { count, navigate, type Session } from '@sr/client';
import './files.css';
import { exportNodes, importFiles } from './archive';
import { FilePage } from './file-page';
import { Files } from './files';
import { FolderPage } from './folder-page';
import { LOST, ROOT } from './model';
import { TrashPage } from './trash-page';

const ID = '[0-9a-f]{32}';
const FILE = new RegExp(`^/datei/(${ID})$`);
const FOLDER = new RegExp(`^/ordner/(${ID}|${LOST})$`);

/** Everything Files brings along, used by the app itself and by Tools. */
export function createFiles(session: Session) {
  const files = new Files(session);
  return {
    files,
    isBare: (path: string): boolean => FILE.test(path),
    view(path: string) {
      const file = FILE.exec(path)?.[1];
      if (file) return <FilePage key={file} files={files} id={file} />;
      if (path === '/papierkorb') return <TrashPage files={files} />;
      const folder = FOLDER.exec(path)?.[1] ?? ROOT;
      return <FolderPage key={folder} files={files} id={folder} />;
    },
    async exportAll(progress: (done: number, total: number) => void): Promise<string> {
      await files.collection.sync();
      const { root } = files.tree.value;
      const nodes = [...root.folders, ...root.files];
      if (nodes.length === 0) return 'Es gibt noch keine Dateien zum Exportieren.';
      return exportNodes(files, nodes, 'files', progress);
    },
    async importFiles(chosen: File[]): Promise<string> {
      const { added, skipped } = await importFiles(files, chosen);
      if (added > 0) navigate('/');
      const text = `${count(added, 'Datei wird', 'Dateien werden')} hochgeladen.`;
      return skipped > 0 ? `${text} ${count(skipped, 'Eintrag', 'Einträge')} übersprungen.` : text;
    },
  };
}

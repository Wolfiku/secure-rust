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
import './files.css';
import { collectNodes, fromFile, importFiles } from './archive';
import { FilePage } from './file-page';
import { Files } from './files';
import { FolderPage } from './folder-page';
import { LOST, ROOT } from './model';
import { TrashPage } from './trash-page';

export type { Files } from './files';
export { ROOT, search as searchFiles } from './model';

export const FILES: ModuleInfo = {
  id: 'files',
  name: 'Files',
  about: t('Dateien und Ordner'),
  label: t('Dateien'),
  one: '{0} Datei',
  many: '{0} Dateien',
};

export const FILES_NAV: NavItem[] = [
  { path: '/', label: t('Dateien'), icon: 'folder', owns: ['/ordner/', '/datei/'] },
  { path: '/papierkorb', label: t('Papierkorb'), icon: 'trash' },
];

const ID = '[0-9a-f]{32}';
const FILE = new RegExp(`^/datei/(${ID})$`);
const FOLDER = new RegExp(`^/ordner/(${ID}|${LOST})$`);

/** Everything Files brings along, used by the app itself and by Tools. */
export function createFiles(session: Session, router = mainRouter) {
  const files = new Files(session);
  const collect = async (folder = ''): Promise<Collected | null> => {
    await files.collection.sync();
    const { root } = files.tree.value;
    const nodes = [...root.folders, ...root.files];
    return nodes.length > 0 ? collectNodes(files, nodes, folder) : null;
  };
  return {
    files,
    collect,
    /** Into the top folder. What has the same name there stays. */
    addFiles: (chosen: File[]) => files.uploads.add(chosen.map((file) => fromFile(file, ROOT))),
    isBare: (path: string): boolean => FILE.test(path),
    view(path: string) {
      const file = FILE.exec(path)?.[1];
      if (file) return <FilePage key={file} files={files} id={file} />;
      if (path === '/papierkorb') return <TrashPage files={files} />;
      const folder = FOLDER.exec(path)?.[1] ?? ROOT;
      return <FolderPage key={folder} files={files} id={folder} />;
    },
    async exportAll(progress: (done: number, total: number) => void): Promise<string> {
      const part = await collect();
      if (!part) return t('Es gibt noch keine Dateien zum Exportieren.');
      return saveCollected('files', [part], progress);
    },
    /** Leads to the top folder unless `show` is false. */
    async importFiles(chosen: Importable[], show = true): Promise<string> {
      const { added, skipped } = await importFiles(files, chosen);
      if (added > 0 && show) router.navigate('/');
      const text = t('{0} hochgeladen.', count(added, '{0} Datei wird', '{0} Dateien werden'));
      return skipped > 0
        ? t('{0} {1} übersprungen.', text, count(skipped, '{0} Eintrag', '{0} Einträge'))
        : text;
    },
  };
}

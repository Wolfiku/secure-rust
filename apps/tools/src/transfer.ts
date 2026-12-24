import { readZip, saveCollected, type Collected, type Importable } from '@sr/client';
import { t } from '@sr/text';
import type { AppId } from './workspace';

/** The apps that keep something worth taking along. */
export const KEEPING = ['notes', 'gallery', 'files'] as const;
export type Keeping = (typeof KEEPING)[number];

const FOLDERS: Record<Keeping, string> = { notes: 'Notes/', gallery: 'Gallery/', files: 'Files/' };

export type Exporters = Record<Keeping, (folder: string) => Promise<Collected | null>>;
/** `show` tells whether the app may come to the front with what is being added. */
export type Importers = Record<Keeping, (sources: Importable[], show: boolean) => Promise<string>>;

/** Everything readable in one archive, sorted by apps. */
export async function exportEverything(
  exporters: Exporters,
  allowed: readonly AppId[],
  progress: (done: number, total: number) => void,
): Promise<string> {
  const parts: Collected[] = [];
  for (const app of KEEPING) {
    const part = allowed.includes(app) ? await exporters[app](FOLDERS[app]) : null;
    if (part) parts.push(part);
  }
  if (parts.length === 0) return t('Es gibt noch nichts zum Exportieren.');
  return saveCollected('tools', parts, progress);
}

const isPicture = (name: string): boolean => /\.(jpe?g|png|webp|gif|hei[cf]|avif)$/i.test(name);
const isText = (name: string): boolean => /\.(md|markdown|txt)$/i.test(name);

/** Decides by the folders of our own archives and by the kind of single files. */
export async function sortIntoApps(files: File[]): Promise<Record<Keeping, Importable[]> | null> {
  const sorted: Record<Keeping, Importable[]> = { notes: [], gallery: [], files: [] };
  for (const file of files) {
    if (!/\.zip$/i.test(file.name)) {
      sorted[isPicture(file.name) ? 'gallery' : isText(file.name) ? 'notes' : 'files'].push(file);
      continue;
    }
    const items = await readZip(file, true);
    let known = false;
    for (const app of KEEPING) {
      const folder = FOLDERS[app];
      const inside = (items ?? [])
        .filter(({ path }) => path.startsWith(folder) && path !== folder)
        .map((item) => ({ ...item, path: item.path.slice(folder.length) }));
      if (inside.length === 0) continue;
      known = true;
      sorted[app].push(inside);
    }
    if (!known) return null;
  }
  return sorted;
}

export async function importSorted(
  files: File[],
  target: Keeping | 'sorted',
  importers: Importers,
  allowed: readonly AppId[],
): Promise<string> {
  if (target !== 'sorted') return importers[target](files, true);
  const sorted = await sortIntoApps(files);
  if (!sorted) {
    return t('Das ist kein Export aus Tools. Wähle beim Importieren die App, in die er gehört.');
  }
  const texts: string[] = [];
  for (const app of KEEPING) {
    if (sorted[app].length === 0) continue;
    if (allowed.includes(app)) texts.push(await importers[app](sorted[app], false));
    else texts.push(t('{0} ist für dich nicht freigeschaltet.', FOLDERS[app].slice(0, -1)));
  }
  return texts.join(' ') || t('In diesen Dateien war nichts zum Importieren.');
}

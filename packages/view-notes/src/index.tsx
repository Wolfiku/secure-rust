import {
  count,
  mainRouter,
  newId,
  saveCollected,
  type Collected,
  type Importable,
  type Session,
} from '@sr/client';
import type { ModuleInfo, NavItem } from '@sr/shell';
import { t } from '@sr/text';
import './notes.css';
import { Notes, type Note } from './notes';
import { NotesPage } from './read';
import { toFiles, unpack, type Dated } from './transfer';

export type { Notes } from './notes';

export const NOTES: ModuleInfo = {
  id: 'notes',
  name: 'Notes',
  about: t('Notizen in Markdown'),
  label: t('Notizen'),
  one: '{0} Notiz',
  many: '{0} Notizen',
};

export const NOTES_NAV: NavItem[] = [
  { path: '/', label: t('Notizen'), icon: 'note', owns: ['/notiz/'] },
];

const ID = '([0-9a-f]{32})';
const READ = new RegExp(`^/notiz/${ID}$`);
const EDIT = new RegExp(`^/notiz/(?:${ID}/bearbeiten|neu)$`);

/** Everything Notes brings along, used by the app itself and by Tools. */
export function createNotes(session: Session, router = mainRouter) {
  const notes = new Notes(session, router);
  const collect = async (folder = ''): Promise<Collected | null> => {
    await notes.collection.sync();
    const readable: Dated[] = [];
    let damaged = 0;
    for (const { value, updatedAt } of notes.collection.items.value.values()) {
      if (value) readable.push({ note: value, updatedAt });
      else damaged++;
    }
    if (readable.length === 0) return null;
    return {
      sources: toFiles(readable, folder),
      finish() {
        const text = t('{0} exportiert.', count(readable.length, '{0} Notiz', '{0} Notizen'));
        return damaged > 0 ? t('{0} {1} ließen sich nicht entschlüsseln.', text, damaged) : text;
      },
    };
  };
  return {
    notes,
    collect,
    view(path: string) {
      const edit = EDIT.exec(path);
      const id = (edit ?? READ.exec(path))?.[1] ?? null;
      return <NotesPage notes={notes} id={id} editing={edit !== null} />;
    },
    async exportAll(progress: (done: number, total: number) => void): Promise<string> {
      const part = await collect();
      if (!part) return t('Es gibt noch keine Notizen zum Exportieren.');
      return saveCollected(t('notizen'), [part], progress);
    },
    async importFiles(sources: Importable[]): Promise<string> {
      const { notes: found, skipped } = await unpack(sources);
      await notes.collection.createMany(found.map((note): [string, Note] => [newId(), note]));
      const text = t('{0} importiert.', count(found.length, '{0} Notiz', '{0} Notizen'));
      return skipped > 0
        ? t('{0} {1} übersprungen.', text, count(skipped, '{0} Datei', '{0} Dateien'))
        : text;
    },
  };
}

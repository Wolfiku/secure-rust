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
import './notes.css';
import { EditPage } from './edit';
import { Notes, type Note } from './notes';
import { NotesPage } from './read';
import { toFiles, unpack, type Dated } from './transfer';

export type { Notes } from './notes';

export const NOTES: ModuleInfo = {
  id: 'notes',
  name: 'Notes',
  about: 'Notizen in Markdown',
  label: 'Notizen',
  one: 'Notiz',
  many: 'Notizen',
};

export const NOTES_NAV: NavItem[] = [
  { path: '/', label: 'Notizen', icon: 'note', owns: ['/notiz/'] },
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
        const text = `${count(readable.length, 'Notiz', 'Notizen')} exportiert.`;
        return damaged > 0 ? `${text} ${damaged} ließen sich nicht entschlüsseln.` : text;
      },
    };
  };
  return {
    notes,
    collect,
    isEditor: (path: string): boolean => EDIT.test(path),
    view(path: string) {
      const edit = EDIT.exec(path);
      if (edit) return <EditPage notes={notes} id={edit[1] ?? null} />;
      return <NotesPage notes={notes} id={READ.exec(path)?.[1] ?? null} />;
    },
    async exportAll(progress: (done: number, total: number) => void): Promise<string> {
      const part = await collect();
      if (!part) return 'Es gibt noch keine Notizen zum Exportieren.';
      return saveCollected('notizen', [part], progress);
    },
    async importFiles(sources: Importable[]): Promise<string> {
      const { notes: found, skipped } = await unpack(sources);
      await notes.collection.createMany(found.map((note): [string, Note] => [newId(), note]));
      const text = `${count(found.length, 'Notiz', 'Notizen')} importiert.`;
      return skipped > 0 ? `${text} ${count(skipped, 'Datei', 'Dateien')} übersprungen.` : text;
    },
  };
}

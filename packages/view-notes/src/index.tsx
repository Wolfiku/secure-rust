import { count, newId, saveFile, type Session } from '@sr/client';
import './notes.css';
import { EditPage } from './edit';
import { Notes, type Note } from './notes';
import { NotesPage } from './read';
import { pack, unpack, type Dated } from './transfer';

const ID = '([0-9a-f]{32})';
const READ = new RegExp(`^/notiz/${ID}$`);
const EDIT = new RegExp(`^/notiz/(?:${ID}/bearbeiten|neu)$`);

/** Everything Notes brings along, used by the app itself and by Tools. */
export function createNotes(session: Session) {
  const notes = new Notes(session);
  return {
    notes,
    isEditor: (path: string): boolean => EDIT.test(path),
    view(path: string) {
      const edit = EDIT.exec(path);
      if (edit) return <EditPage notes={notes} id={edit[1] ?? null} />;
      return <NotesPage notes={notes} id={READ.exec(path)?.[1] ?? null} />;
    },
    async exportAll(): Promise<string> {
      await notes.collection.sync();
      const readable: Dated[] = [];
      let damaged = 0;
      for (const { value, updatedAt } of notes.collection.items.value.values()) {
        if (value) readable.push({ note: value, updatedAt });
        else damaged++;
      }
      if (readable.length === 0) return 'Es gibt noch keine Notizen zum Exportieren.';
      const day = new Date().toLocaleDateString('sv-SE');
      saveFile(`notizen-${day}.zip`, await pack(readable), 'application/zip');
      const text = `${count(readable.length, 'Notiz', 'Notizen')} exportiert.`;
      return damaged > 0 ? `${text} ${damaged} ließen sich nicht entschlüsseln.` : text;
    },
    async importFiles(files: File[]): Promise<string> {
      const { notes: found, skipped } = await unpack(files);
      await notes.collection.createMany(found.map((note): [string, Note] => [newId(), note]));
      const text = `${count(found.length, 'Notiz', 'Notizen')} importiert.`;
      return skipped > 0 ? `${text} ${count(skipped, 'Datei', 'Dateien')} übersprungen.` : text;
    },
  };
}

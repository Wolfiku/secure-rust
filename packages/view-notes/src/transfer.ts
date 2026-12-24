import { safeName, uniqueName } from '@sr/client/save';
import { readZip, type Importable, type ZipSource } from '@sr/client/zip';
import { t } from '@sr/text';
import type { Note } from './notes';

/** The folder is called as in the language of the export, which may be another one here. */
export const PINNED = ['Angeheftet/', 'Pinned/', '置顶/', 'Fijadas/'];
const IMPORT_LIMIT = 200_000_000;

export interface Dated {
  note: Note;
  updatedAt: number;
}

export const toMarkdown = ({ title, text }: Note): string => `# ${title}\n\n${text}\n`;

export function fromMarkdown(content: string, fileName: string, pinned = false): Note {
  const text = content.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const heading = /^# ?([^\n]*)(?:\n+|$)/.exec(text);
  return {
    v: 1,
    title: heading ? heading[1]!.trim() : fileName.replace(/\.(md|markdown|txt)$/i, ''),
    text: (heading ? text.slice(heading[0].length) : text).replace(/\n$/, ''),
    pinned,
  };
}

/** One Markdown file per note. */
export function toFiles(notes: Dated[], folder: string): ZipSource[] {
  const taken = new Set<string>();
  return notes.map(({ note, updatedAt }) => {
    const place = note.pinned ? `${t('Angeheftet')}/` : '';
    const name = uniqueName(place + safeName(note.title, t('Ohne Titel')), taken);
    const content = new Blob([toMarkdown(note)]);
    return {
      path: `${folder}${name}.md`,
      date: new Date(updatedAt),
      size: content.size,
      open: () => Promise.resolve(content),
    };
  });
}

const isText = (name: string): boolean => /\.(md|markdown|txt)$/i.test(name);

/** Reads Markdown files and archives of them, anything else is counted as skipped. */
export async function unpack(sources: Importable[]): Promise<{ notes: Note[]; skipped: number }> {
  const notes: Note[] = [];
  let skipped = 0;
  let budget = IMPORT_LIMIT;
  for (const source of sources) {
    if (source instanceof File && isText(source.name)) {
      notes.push(fromMarkdown(await source.text(), source.name));
      continue;
    }
    const items = source instanceof File ? await readZip(source) : source;
    if (!items) {
      skipped++;
      continue;
    }
    for (const { path, size, read } of items) {
      if (path.endsWith('/')) continue;
      // Small archives can contain far more than fits into memory.
      const wanted = isText(path) && !path.includes('__MACOSX/') && size <= budget;
      const content = wanted ? await read().catch(() => null) : null;
      if (!content) {
        skipped++;
        continue;
      }
      budget -= size;
      const name = path.split('/').at(-1) ?? path;
      notes.push(
        fromMarkdown(
          await content.text(),
          name,
          PINNED.some((folder) => path.startsWith(folder)),
        ),
      );
    }
  }
  return { notes, skipped };
}

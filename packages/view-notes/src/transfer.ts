import { safeName, uniqueName } from '@sr/client/save';
import { strToU8, unzip, zip, type Zippable } from 'fflate';
import type { Note } from './notes';

const PINNED = 'Angeheftet/';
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

export function pack(notes: Dated[]): Promise<Uint8Array<ArrayBuffer>> {
  const taken = new Set<string>();
  const files: Zippable = {};
  for (const { note, updatedAt } of notes) {
    const folder = note.pinned ? PINNED : '';
    const name = uniqueName(folder + safeName(note.title, 'Ohne Titel'), taken);
    files[`${name}.md`] = [strToU8(toMarkdown(note)), { mtime: new Date(updatedAt) }];
  }
  return new Promise((resolve, reject) => {
    zip(files, { level: 6 }, (error, data) => {
      if (error) reject(error);
      else resolve(data as Uint8Array<ArrayBuffer>);
    });
  });
}

const isText = (name: string): boolean => /\.(md|markdown|txt)$/i.test(name);

/** Reads Markdown files and archives of them, anything else is counted as skipped. */
export async function unpack(files: File[]): Promise<{ notes: Note[]; skipped: number }> {
  const decoder = new TextDecoder();
  const notes: Note[] = [];
  let skipped = 0;
  let budget = IMPORT_LIMIT;
  for (const file of files) {
    if (isText(file.name)) {
      notes.push(fromMarkdown(await file.text(), file.name));
      continue;
    }
    if (!/\.zip$/i.test(file.name)) {
      skipped++;
      continue;
    }
    const data = new Uint8Array(await file.arrayBuffer());
    const entries = await new Promise<Record<string, Uint8Array> | null>((resolve) => {
      unzip(
        data,
        {
          filter: ({ name, originalSize }) => {
            if (name.endsWith('/')) return false;
            // Small archives can claim to contain far more than fits into memory.
            const wanted = isText(name) && !name.includes('__MACOSX/') && originalSize <= budget;
            if (wanted) budget -= originalSize;
            else skipped++;
            return wanted;
          },
        },
        (error, result) => resolve(error ? null : result),
      );
    });
    if (!entries) {
      skipped++;
      continue;
    }
    for (const [path, content] of Object.entries(entries)) {
      const name = path.split('/').at(-1) ?? path;
      notes.push(fromMarkdown(decoder.decode(content), name, path.startsWith(PINNED)));
    }
  }
  return { notes, skipped };
}

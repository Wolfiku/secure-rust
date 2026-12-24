import { Store, messageFor, useStore, when } from '@sr/client';
import { Markdown, teaser } from '@sr/markdown';
import { Link, useTitle, useNavigate, usePane } from '@sr/shell';
import { t } from '@sr/text';
import { Button, Icon, Problem, SearchField } from '@sr/ui';
import { useMemo, useState } from 'preact/hooks';
import { Editor, useDraft } from './edit';
import type { Draft, Note, Notes, SaveState } from './notes';

interface Entry {
  id: string;
  note: Note | null;
  updatedAt: number;
  /** Set while the note is being written or not saved yet. Has the latest text. */
  draft?: Draft;
}

/** Saved notes with drafts laid over them, pinned ones first. */
function useEntries(notes: Notes): Entry[] {
  const items = useStore(notes.collection.items);
  const drafts = useStore(notes.drafts);
  return useMemo(() => {
    const entries = new Map<string, Entry>();
    for (const { id, kind, value, updatedAt } of items.values()) {
      if (kind === 'content') entries.set(id, { id, note: value, updatedAt });
    }
    for (const draft of drafts.values()) {
      if (!draft.unsaved && !draft.editing) continue;
      const updatedAt = entries.get(draft.id)?.updatedAt ?? Date.now();
      entries.set(draft.id, { id: draft.id, note: draft.note.value, updatedAt, draft });
    }
    return [...entries.values()].sort(
      (a, b) =>
        Number(b.note?.pinned ?? false) - Number(a.note?.pinned ?? false) ||
        b.updatedAt - a.updatedAt,
    );
  }, [items, drafts]);
}

const NO_NOTE = new Store<Note | null>(null);
const SAVED = new Store<SaveState>({ name: 'saved' });

/** Follows what is being typed without drawing the whole list again. */
function useLatest({ note, draft }: Entry): { note: Note | null; unsaved: boolean } {
  const typed = useStore<Note | null>((draft?.note as Store<Note | null> | undefined) ?? NO_NOTE);
  const { name } = useStore(draft?.state ?? SAVED);
  return {
    note: draft ? typed : note,
    // Not during the short moment every change takes.
    unsaved: name === 'offline' || name === 'failed' || name === 'conflict',
  };
}

const matches = ({ note }: Entry, words: string[]): boolean => {
  if (!note) return words.length === 0;
  const text = `${note.title}\n${note.text}`.toLowerCase();
  return words.every((word) => text.includes(word));
};

/** The list with one note next to it, for reading or for writing. */
export function NotesPage({
  notes,
  id,
  editing,
}: {
  notes: Notes;
  /** Null for the first note, or for a new one when `editing`. */
  id: string | null;
  editing: boolean;
}) {
  const navigate = useNavigate();
  const entries = useEntries(notes);
  const loaded = useStore(notes.collection.loaded);
  const problem = useStore(notes.fresh.problem);
  const [query, setQuery] = useState('');
  const [round, setRound] = useState(0);
  const draft = useDraft(notes, editing, id, round);
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const found = entries.filter((entry) => matches(entry, words));
  const selected = editing
    ? entries.find((entry) => entry.draft && entry.draft === draft)
    : id
      ? entries.find((entry) => entry.id === id)
      : entries[0];
  useTitle(
    editing
      ? id
        ? t('Notiz bearbeiten')
        : t('Neue Notiz')
      : id && selected?.note
        ? selected.note.title || t('Ohne Titel')
        : t('Notizen'),
  );
  const create = () => {
    // It would not show up in the list otherwise.
    setQuery('');
    if (editing && !id) setRound(round + 1);
    else navigate('/notiz/neu');
  };
  return (
    <div class={id || editing ? 'notes open' : 'notes'}>
      <section class="notes-list" aria-label={t('Alle Notizen')}>
        {!id && !editing && <h1 class="sr-only">{t('Notizen')}</h1>}
        <div class="notes-tools">
          <SearchField label={t('Notizen durchsuchen')} value={query} onValue={setQuery} />
          <Button kind="primary" class="new-note" onClick={create}>
            <Icon name="plus" />
            {t('Neue Notiz')}
          </Button>
        </div>
        {problem && (
          <div class="notes-problem">
            <Problem>{problem}</Problem>
          </div>
        )}
        <div class="notes-items">
          {found.map((entry) => (
            <Item
              key={entry.id}
              entry={entry}
              selected={entry === selected}
              open={entry === selected && (editing || id !== null)}
            />
          ))}
        </div>
        <div role="status">
          {!loaded && !problem && (
            <p class="muted notes-hint">{t('Notizen werden geladen und entschlüsselt.')}</p>
          )}
          {loaded && entries.length === 0 && (
            <p class="muted notes-hint">
              {t(
                'Noch keine Notizen. Schreib die erste, sie wird verschlüsselt gespeichert, sobald du tippst.',
              )}
            </p>
          )}
          {entries.length > 0 && found.length === 0 && (
            <p class="muted notes-hint">
              {t('Keine Notiz gefunden. Gesucht wird nur in deinem Browser, nicht auf dem Server.')}
            </p>
          )}
        </div>
      </section>
      <article class="notes-pane">
        {editing ? (
          draft && selected ? (
            <Editor key={draft} draft={draft} notes={notes} updatedAt={selected.updatedAt} />
          ) : (
            <p class="muted" role="status">
              {t('Notiz wird geladen und entschlüsselt.')}
            </p>
          )
        ) : selected ? (
          <Reader key={selected.id} entry={selected} notes={notes} />
        ) : (
          loaded &&
          id && (
            <div class="note-body stack">
              <h1 class="h1">{t('Diese Notiz gibt es nicht mehr')}</h1>
              <p class="muted">{t('Sie wurde gelöscht, vielleicht auf einem anderen Gerät.')}</p>
              <div>
                <Button onClick={() => navigate('/')}>{t('Zu den Notizen')}</Button>
              </div>
            </div>
          )
        )}
      </article>
    </div>
  );
}

function Item({ entry, selected, open }: { entry: Entry; selected: boolean; open: boolean }) {
  const { note, unsaved } = useLatest(entry);
  const { path } = usePane().router;
  return (
    <Link
      // The one being written stays open when it is clicked.
      to={open ? path.value : `/notiz/${entry.id}`}
      class={selected ? 'note-item selected' : 'note-item'}
      aria-current={open ? 'page' : undefined}
    >
      <span class="note-title">
        <span>
          {note
            ? note.title || (entry.draft?.untouched ? t('Neue Notiz') : t('Ohne Titel'))
            : t('Nicht lesbar')}
        </span>
        {note?.pinned && <Icon name="pin" size={16} label={t('Angeheftet')} />}
      </span>
      <span class="note-teaser">
        {note ? teaser(note.text) || t('Kein Text') : t('Beschädigt oder nicht zu entschlüsseln')}
      </span>
      <span class="small">{unsaved ? t('Noch nicht gespeichert') : when(entry.updatedAt)}</span>
    </Link>
  );
}

function Reader({ entry, notes }: { entry: Entry; notes: Notes }) {
  const navigate = useNavigate();
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { note, unsaved } = useLatest(entry);
  const { share } = usePane();
  return (
    <>
      <div class="note-head">
        <Link to="/" class="button text note-back">
          <Icon name="back" />
          <span>{t('Notizen')}</span>
        </Link>
        <h1 class="note-h1">{note ? note.title || t('Ohne Titel') : t('Nicht lesbar')}</h1>
        <div class="note-actions">
          {note && share && (
            <Button
              class="with-icon"
              onClick={() =>
                share({
                  title: note.title || t('Ohne Titel'),
                  content: {
                    kind: 'text',
                    text: [note.title, note.text].filter(Boolean).join('\n\n'),
                  },
                })
              }
            >
              <Icon name="send" />
              {t('Teilen')}
            </Button>
          )}
          {note ? (
            <Link to={`/notiz/${entry.id}/bearbeiten`} class="button">
              {t('Bearbeiten')}
            </Link>
          ) : (
            <Button onClick={() => setDeleting(true)}>{t('Löschen')}</Button>
          )}
        </div>
      </div>
      {deleting && (
        <div class="bar" role="alert">
          <span>{t('Notiz endgültig löschen?')}</span>
          <Button onClick={() => setDeleting(false)}>{t('Abbrechen')}</Button>
          <Button
            kind="primary"
            onClick={() =>
              notes.remove(entry.id).then(
                () => navigate('/', { replace: true }),
                (problem: unknown) => setError(messageFor(problem)),
              )
            }
          >
            {t('Löschen')}
          </Button>
        </div>
      )}
      <Problem>{error}</Problem>
      {note ? (
        <>
          <p class="note-date muted">
            {unsaved
              ? t('Noch nicht gespeichert')
              : t('Zuletzt geändert: {0}', when(entry.updatedAt))}
          </p>
          <div class="note-body">
            <Markdown text={note.text} />
          </div>
        </>
      ) : (
        <p class="muted note-body">
          {t(
            'Diese Notiz ist beschädigt oder lässt sich nicht entschlüsseln. Deine anderen Notizen sind davon nicht betroffen. Vielleicht gibt es eine Sicherung, in der sie noch heil ist.',
          )}
        </p>
      )}
    </>
  );
}

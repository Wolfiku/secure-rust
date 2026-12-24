import { bytes, messageFor, readRaw, useStore, when } from '@sr/client';
import { Markdown, teaser } from '@sr/markdown';
import { Link, useTitle, useNavigate, usePane } from '@sr/shell';
import { Button, Icon, Problem, SearchField, Segment } from '@sr/ui';
import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Note, Notes } from './notes';

interface Entry {
  id: string;
  note: Note | null;
  updatedAt: number;
  unsaved: boolean;
}

/** Saved notes with unsaved drafts laid over them, pinned ones first. */
function useEntries(notes: Notes): Entry[] {
  const items = useStore(notes.collection.items);
  const drafts = useStore(notes.drafts);
  return useMemo(() => {
    const entries = new Map<string, Entry>();
    for (const { id, kind, value, updatedAt } of items.values()) {
      if (kind === 'content') entries.set(id, { id, note: value, updatedAt, unsaved: false });
    }
    for (const draft of drafts.values()) {
      if (!draft.unsaved) continue;
      const updatedAt = entries.get(draft.id)?.updatedAt ?? Date.now();
      entries.set(draft.id, { id: draft.id, note: draft.note.value, updatedAt, unsaved: true });
    }
    return [...entries.values()].sort(
      (a, b) =>
        Number(b.note?.pinned ?? false) - Number(a.note?.pinned ?? false) ||
        b.updatedAt - a.updatedAt,
    );
  }, [items, drafts]);
}

const matches = ({ note }: Entry, words: string[]): boolean => {
  if (!note) return words.length === 0;
  const text = `${note.title}\n${note.text}`.toLowerCase();
  return words.every((word) => text.includes(word));
};

export function NotesPage({ notes, id }: { notes: Notes; id: string | null }) {
  const navigate = useNavigate();
  const entries = useEntries(notes);
  const loaded = useStore(notes.collection.loaded);
  const problem = useStore(notes.fresh.problem);
  const [query, setQuery] = useState('');
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const found = entries.filter((entry) => matches(entry, words));
  const selected = id ? entries.find((entry) => entry.id === id) : entries[0];
  useTitle(id && selected?.note ? selected.note.title || 'Ohne Titel' : 'Notizen');
  return (
    <div class={id ? 'notes open' : 'notes'}>
      <section class="notes-list" aria-label="Alle Notizen">
        {!id && <h1 class="sr-only">Notizen</h1>}
        <div class="notes-tools">
          <SearchField label="Notizen durchsuchen" value={query} onValue={setQuery} />
          <Button kind="primary" class="new-note" onClick={() => navigate('/notiz/neu')}>
            <Icon name="plus" />
            Neue Notiz
          </Button>
        </div>
        {problem && (
          <div class="notes-problem">
            <Problem>{problem}</Problem>
          </div>
        )}
        <div class="notes-items">
          {found.map((entry) => (
            <Link
              key={entry.id}
              to={`/notiz/${entry.id}`}
              class={entry === selected ? 'note-item selected' : 'note-item'}
              aria-current={entry === selected && id ? 'page' : undefined}
            >
              <span class="note-title">
                <span>{entry.note ? entry.note.title || 'Ohne Titel' : 'Nicht lesbar'}</span>
                {entry.note?.pinned && <Icon name="pin" size={16} label="Angeheftet" />}
              </span>
              <span class="note-teaser">
                {entry.note
                  ? teaser(entry.note.text) || 'Kein Text'
                  : 'Beschädigt oder nicht zu entschlüsseln'}
              </span>
              <span class="small">
                {entry.unsaved ? 'Noch nicht gespeichert' : when(entry.updatedAt)}
              </span>
            </Link>
          ))}
        </div>
        <div role="status">
          {!loaded && !problem && (
            <p class="muted notes-hint">Notizen werden geladen und entschlüsselt.</p>
          )}
          {loaded && entries.length === 0 && (
            <p class="muted notes-hint">
              Noch keine Notizen. Schreib die erste, sie wird verschlüsselt gespeichert, sobald du
              tippst.
            </p>
          )}
          {entries.length > 0 && found.length === 0 && (
            <p class="muted notes-hint">
              Keine Notiz gefunden. Gesucht wird nur in deinem Browser, nicht auf dem Server.
            </p>
          )}
        </div>
      </section>
      <article class="notes-pane">
        {selected ? (
          <Reader key={selected.id} entry={selected} notes={notes} />
        ) : (
          loaded &&
          id && (
            <div class="note-body">
              <h1 class="h1">Diese Notiz gibt es nicht mehr</h1>
              <p class="muted">Sie wurde gelöscht, vielleicht auf einem anderen Gerät.</p>
              <div>
                <Button onClick={() => navigate('/')}>Zu den Notizen</Button>
              </div>
            </div>
          )
        )}
      </article>
    </div>
  );
}

function Reader({ entry, notes }: { entry: Entry; notes: Notes }) {
  const navigate = useNavigate();
  const [view, setView] = useState<'plain' | 'raw'>('plain');
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { note } = entry;
  const { share } = usePane();
  return (
    <>
      <div class="note-bar">
        <Link to="/" class="button text note-back">
          <Icon name="back" />
          <span>Notizen</span>
        </Link>
        <Segment
          label="Ansicht"
          value={view}
          options={[
            ['plain', 'Lesbar'],
            ['raw', 'Auf dem Server'],
          ]}
          onValue={(next) => setView(next)}
        />
        {note ? (
          <div class="note-actions">
            {share && (
              <Button
                class="with-icon"
                onClick={() =>
                  share({
                    title: note.title || 'Ohne Titel',
                    content: {
                      kind: 'text',
                      text: [note.title, note.text].filter(Boolean).join('\n\n'),
                    },
                  })
                }
              >
                <Icon name="send" />
                Teilen
              </Button>
            )}
            <Link to={`/notiz/${entry.id}/bearbeiten`} class="button note-edit">
              Bearbeiten
            </Link>
          </div>
        ) : (
          <Button class="note-edit" onClick={() => setDeleting(true)}>
            Löschen
          </Button>
        )}
      </div>
      {deleting && (
        <div class="bar" role="alert">
          <span>Notiz endgültig löschen?</span>
          <Button onClick={() => setDeleting(false)}>Abbrechen</Button>
          <Button
            kind="primary"
            onClick={() =>
              notes.remove(entry.id).then(
                () => navigate('/', { replace: true }),
                (problem: unknown) => setError(messageFor(problem)),
              )
            }
          >
            Löschen
          </Button>
        </div>
      )}
      <Problem>{error}</Problem>
      {view === 'raw' ? (
        <>
          <h1 class="sr-only">{note?.title || 'Ohne Titel'}</h1>
          <Raw id={entry.id} unsaved={entry.unsaved} changed={entry.updatedAt} />
        </>
      ) : note ? (
        <div class="note-body">
          <h1 class="note-h1">{note.title || 'Ohne Titel'}</h1>
          <p class="muted note-date">
            {entry.unsaved
              ? 'Noch nicht gespeichert'
              : `Zuletzt geändert: ${when(entry.updatedAt)}`}
          </p>
          <Markdown text={note.text} />
        </div>
      ) : (
        <div class="note-body">
          <h1 class="note-h1">Nicht lesbar</h1>
          <p class="muted">
            Diese Notiz ist beschädigt oder lässt sich nicht entschlüsseln. Deine anderen Notizen
            sind davon nicht betroffen. Vielleicht gibt es eine Sicherung, in der sie noch heil ist.
          </p>
        </div>
      )}
    </>
  );
}

const RAW_SHOWN = 20_000;

/** Fetches the stored bytes again instead of encrypting something for show. */
function Raw({ id, unsaved, changed }: { id: string; unsaved: boolean; changed: number }) {
  const [raw, setRaw] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    readRaw(id).then(
      (text) => {
        if (current) setRaw(text);
      },
      (problem: unknown) => {
        if (current) setError(messageFor(problem));
      },
    );
    return () => {
      current = false;
    };
  }, [id, changed]);
  if (error) return <Problem>{error}</Problem>;
  if (!raw) return <p class="muted">Wird vom Server geholt.</p>;
  return (
    <div class="note-body raw">
      <p class="muted raw-text">
        So liegt diese Notiz in der Datenbank. Auch der Titel ist verschlüsselt.
        {unsaved && ' Deine letzte Änderung ist noch nicht dabei.'}
      </p>
      <div class="cipher-block" tabIndex={0} aria-label="Verschlüsselter Inhalt" role="group">
        {raw.slice(0, RAW_SHOWN)}
      </div>
      {raw.length > RAW_SHOWN && (
        <p class="small">
          Gezeigt wird der Anfang, insgesamt sind es {bytes(Math.floor((raw.length * 3) / 4))}.
        </p>
      )}
    </div>
  );
}

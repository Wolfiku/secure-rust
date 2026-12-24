import { messageFor, useStore } from '@sr/client';
import { Link, Main, useTitle, useNavigate } from '@sr/shell';
import { Button, Dialog, Icon, Problem, toast } from '@sr/ui';
import { useEffect, useRef, useState } from 'preact/hooks';
import { applyFormat, type Format } from './format';
import type { Draft, Note, Notes, SaveState } from './notes';

export function EditPage({ notes, id }: { notes: Notes; id: string | null }) {
  const navigate = useNavigate();
  const loaded = useStore(notes.collection.loaded);
  const [draft, setDraft] = useState<Draft | null>(null);
  useTitle(id ? 'Notiz bearbeiten' : 'Neue Notiz');
  const known = id === null || loaded || notes.draft(id) !== undefined;
  useEffect(() => {
    if (!known) return;
    const opened = notes.edit(id);
    setDraft(opened);
    if (!opened) navigate(id ? `/notiz/${id}` : '/', { replace: true });
    return () => {
      if (opened) void notes.leave(opened);
    };
  }, [id, known]);
  return draft ? (
    <Editor draft={draft} notes={notes} />
  ) : (
    <p class="loading" role="status">
      Notiz wird geladen und entschlüsselt.
    </p>
  );
}

const STATUS: Record<SaveState['name'], string> = {
  saved: 'Verschlüsselt gespeichert',
  waiting: 'Wird verschlüsselt',
  saving: 'Wird verschlüsselt',
  offline: 'Keine Verbindung, noch nicht gespeichert',
  failed: 'Nicht gespeichert',
  conflict: 'Nicht gespeichert, es gibt zwei Fassungen',
};

const TOOLS: [Format, string][] = [
  ['heading', 'Überschrift'],
  ['bold', 'Fett'],
  ['list', 'Liste'],
  ['code', 'Code'],
];

function Editor({ draft, notes }: { draft: Draft; notes: Notes }) {
  const navigate = useNavigate();
  const note = useStore(draft.note);
  const state = useStore(draft.state);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const title = useRef<HTMLInputElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const fresh = draft.rev === null && !draft.unsaved;
  const back = () => (draft.rev === null && !draft.unsaved ? '/' : `/notiz/${draft.id}`);

  useEffect(() => {
    if (draft.rev === null) title.current?.focus();
  }, [draft]);

  const finish = async () => {
    await draft.save();
    if (draft.state.value.name === 'conflict') return;
    if (draft.unsaved) toast('Noch nicht gespeichert. Das wird nachgeholt, sobald es geht.');
    navigate(back());
  };
  const remove = async () => {
    try {
      await notes.remove(draft.id);
      navigate('/', { replace: true });
      toast('Notiz gelöscht');
    } catch (problem) {
      setError(messageFor(problem));
    }
  };

  return (
    <div class="editor">
      <header class="editor-bar">
        <Link to={back()} class="button text editor-back">
          <Icon name="back" />
          <span>Notizen</span>
        </Link>
        <p class="editor-status" role="status">
          <Icon name="lock" size={16} />
          <span>{fresh ? 'Wird beim Tippen verschlüsselt' : STATUS[state.name]}</span>
        </p>
        <Button square aria-label="Notiz löschen" onClick={() => setDeleting(true)}>
          <Icon name="trash" />
        </Button>
        <Button kind="primary" onClick={() => void finish()}>
          Fertig
        </Button>
      </header>
      {deleting && (
        <div class="bar" role="alert">
          <span>Notiz endgültig löschen?</span>
          <Button onClick={() => setDeleting(false)}>Abbrechen</Button>
          <Button kind="primary" onClick={() => void remove()}>
            Löschen
          </Button>
        </div>
      )}
      <Main class="editor-main">
        <h1 class="sr-only">Notiz bearbeiten</h1>
        <Problem>{error ?? (state.name === 'failed' ? state.message : null)}</Problem>
        <input
          ref={title}
          class="editor-title"
          aria-label="Titel"
          placeholder="Titel"
          value={note.title}
          onInput={(event) => draft.change({ title: event.currentTarget.value })}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.isComposing) return;
            event.preventDefault();
            area.current?.focus();
          }}
        />
        <div class="editor-tools" role="group" aria-label="Formatierung">
          {TOOLS.map(([format, label]) => (
            <button
              key={format}
              type="button"
              class={`tool tool-${format}`}
              // Keeps the selection in the text on touch screens.
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => area.current && applyFormat(area.current, format)}
            >
              {label}
            </button>
          ))}
          <button
            type="button"
            class="tool tool-pin"
            aria-label="Anheften"
            aria-pressed={note.pinned ? 'true' : 'false'}
            title={note.pinned ? 'Nicht mehr anheften' : 'Anheften'}
            onClick={() => draft.change({ pinned: !note.pinned })}
          >
            <Icon name="pin" />
          </button>
        </div>
        <textarea
          ref={area}
          class="editor-text"
          aria-label="Text der Notiz"
          value={note.text}
          onInput={(event) => draft.change({ text: event.currentTarget.value })}
          onKeyDown={(event) => {
            if (event.key.toLowerCase() !== 'b' || !(event.ctrlKey || event.metaKey)) return;
            event.preventDefault();
            applyFormat(event.currentTarget, 'bold');
          }}
        />
      </Main>
      {state.name === 'conflict' && (
        <Conflict mine={note} theirs={state.theirs} onChoice={(choice) => draft.resolve(choice)} />
      )}
    </div>
  );
}

function Conflict({
  mine,
  theirs,
  onChoice,
}: {
  mine: Note;
  theirs: Note;
  onChoice(choice: 'mine' | 'theirs' | 'both'): Promise<void>;
}) {
  const versions = [
    ['mine', 'Von diesem Gerät', mine],
    ['theirs', 'Vom anderen Gerät', theirs],
  ] as const;
  return (
    <Dialog title="Zwei Fassungen dieser Notiz" wide onClose={() => void onChoice('both')}>
      <p class="muted">
        Die Notiz wurde gleichzeitig auf einem anderen Gerät geändert. Wähle, welche Fassung bleibt,
        oder behalte beide als getrennte Notizen.
      </p>
      <div class="versions">
        {versions.map(([key, label, note]) => (
          <section key={key} aria-label={label}>
            <h3>{label}</h3>
            <div class="version" tabIndex={0}>
              <strong>{note.title || 'Ohne Titel'}</strong>
              {'\n\n'}
              {note.text}
            </div>
            <Button onClick={() => void onChoice(key)}>Nur diese behalten</Button>
          </section>
        ))}
      </div>
      <div class="actions">
        <Button kind="primary" onClick={() => void onChoice('both')}>
          Beide behalten
        </Button>
      </div>
    </Dialog>
  );
}

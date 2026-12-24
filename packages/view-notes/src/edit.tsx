import { messageFor, useStore, when } from '@sr/client';
import { Link, useNavigate } from '@sr/shell';
import { t } from '@sr/text';
import { Button, Dialog, Icon, Problem, toast } from '@sr/ui';
import { useEffect, useRef, useState } from 'preact/hooks';
import { toggleBold } from './format';
import type { Draft, Note, Notes, SaveState } from './notes';

/** Opens a note for writing as long as `editing` is set. Another `round` starts another new note.
 *  Null until it is known whether the note exists. */
export function useDraft(
  notes: Notes,
  editing: boolean,
  id: string | null,
  round: number,
): Draft | null {
  const navigate = useNavigate();
  const loaded = useStore(notes.collection.loaded);
  const [draft, setDraft] = useState<Draft | null>(null);
  const ready = editing && (id === null || loaded || notes.draft(id) !== undefined);
  useEffect(() => {
    if (!ready) return;
    const opened = notes.edit(id);
    setDraft(opened);
    if (!opened) navigate(`/notiz/${id}`, { replace: true });
    return () => {
      setDraft(null);
      if (opened) void notes.leave(opened);
    };
  }, [id, ready, round]);
  return editing ? draft : null;
}

const STATUS: Record<SaveState['name'], string> = {
  saved: t('Verschlüsselt gespeichert'),
  waiting: t('Wird verschlüsselt'),
  saving: t('Wird verschlüsselt'),
  offline: t('Keine Verbindung, noch nicht gespeichert'),
  failed: t('Nicht gespeichert'),
  conflict: t('Nicht gespeichert, es gibt zwei Fassungen'),
};

export function Editor({
  draft,
  notes,
  updatedAt,
}: {
  draft: Draft;
  notes: Notes;
  updatedAt: number;
}) {
  const navigate = useNavigate();
  const note = useStore(draft.note);
  const state = useStore(draft.state);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const title = useRef<HTMLInputElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const { untouched } = draft;
  const back = () => (draft.untouched ? '/' : `/notiz/${draft.id}`);

  useEffect(() => {
    if (draft.rev === null) title.current?.focus();
  }, [draft]);

  const finish = async () => {
    await draft.save();
    if (draft.state.value.name === 'conflict') return;
    if (draft.unsaved) toast(t('Noch nicht gespeichert. Das wird nachgeholt, sobald es geht.'));
    navigate(back());
  };
  const remove = async () => {
    try {
      await notes.remove(draft.id);
      navigate('/', { replace: true });
      toast(t('Notiz gelöscht'));
    } catch (problem) {
      setError(messageFor(problem));
    }
  };

  return (
    <>
      <h1 class="sr-only">{untouched ? t('Neue Notiz') : t('Notiz bearbeiten')}</h1>
      <div class="note-head">
        <Link to={back()} class="button text note-back">
          <Icon name="back" />
          <span>{t('Notizen')}</span>
        </Link>
        <input
          ref={title}
          class="note-h1 editor-title"
          aria-label={t('Titel')}
          placeholder={t('Titel')}
          value={note.title}
          onInput={(event) => draft.change({ title: event.currentTarget.value })}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.isComposing) return;
            event.preventDefault();
            area.current?.focus();
          }}
        />
        <div class="note-actions">
          <Button
            square
            class="note-pin"
            aria-label={t('Anheften')}
            aria-pressed={note.pinned ? 'true' : 'false'}
            title={note.pinned ? t('Nicht mehr anheften') : t('Anheften')}
            onClick={() => draft.change({ pinned: !note.pinned })}
          >
            <Icon name="pin" />
          </Button>
          <Button square aria-label={t('Notiz löschen')} onClick={() => setDeleting(true)}>
            <Icon name="trash" />
          </Button>
          <Button kind="primary" onClick={() => void finish()}>
            {t('Fertig')}
          </Button>
        </div>
      </div>
      {deleting && (
        <div class="bar" role="alert">
          <span>{t('Notiz endgültig löschen?')}</span>
          <Button onClick={() => setDeleting(false)}>{t('Abbrechen')}</Button>
          <Button kind="primary" onClick={() => void remove()}>
            {t('Löschen')}
          </Button>
        </div>
      )}
      <Problem>{error ?? (state.name === 'failed' ? state.message : null)}</Problem>
      <div class="note-date muted">
        {!untouched && <span>{t('Zuletzt geändert: {0}', when(updatedAt))}</span>}
        <span class="editor-status" role="status">
          <Icon name="lock" size={16} />
          <span>{untouched ? t('Wird beim Tippen verschlüsselt') : STATUS[state.name]}</span>
        </span>
      </div>
      <textarea
        ref={area}
        class="editor-text"
        aria-label={t('Text der Notiz')}
        value={note.text}
        onInput={(event) => draft.change({ text: event.currentTarget.value })}
        onKeyDown={(event) => {
          if (event.key.toLowerCase() !== 'b' || !(event.ctrlKey || event.metaKey)) return;
          event.preventDefault();
          toggleBold(event.currentTarget);
        }}
      />
      {state.name === 'conflict' && (
        <Conflict mine={note} theirs={state.theirs} onChoice={(choice) => draft.resolve(choice)} />
      )}
    </>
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
    ['mine', t('Von diesem Gerät'), mine],
    ['theirs', t('Vom anderen Gerät'), theirs],
  ] as const;
  return (
    <Dialog title={t('Zwei Fassungen dieser Notiz')} wide onClose={() => void onChoice('both')}>
      <p class="muted">
        {t(
          'Die Notiz wurde gleichzeitig auf einem anderen Gerät geändert. Wähle, welche Fassung bleibt, oder behalte beide als getrennte Notizen.',
        )}
      </p>
      <div class="versions">
        {versions.map(([key, label, note]) => (
          <section key={key} aria-label={label}>
            <h3>{label}</h3>
            <div class="version" tabIndex={0}>
              <strong>{note.title || t('Ohne Titel')}</strong>
              {'\n\n'}
              {note.text}
            </div>
            <Button onClick={() => void onChoice(key)}>{t('Nur diese behalten')}</Button>
          </section>
        ))}
      </div>
      <div class="actions">
        <Button kind="primary" onClick={() => void onChoice('both')}>
          {t('Beide behalten')}
        </Button>
      </div>
    </Dialog>
  );
}

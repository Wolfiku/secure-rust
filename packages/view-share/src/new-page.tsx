import { bytes, navigate, useStore } from '@sr/client';
import { useShell, useTitle } from '@sr/shell';
import {
  Button,
  Checkbox,
  FileDrop,
  Icon,
  Input,
  Problem,
  Progress,
  Segment,
  Select,
} from '@sr/ui';
import { useEffect, useState } from 'preact/hooks';
import { lifetimes, span, summary } from './link';
import type { Shares } from './shares';

export function NewPage({ shares }: { shares: Shares }) {
  const { session } = useShell();
  const limits = session.account.share;
  const draft = useStore(shares.draft);
  const job = useStore(shares.job);
  const problem = useStore(shares.problem);
  const made = useStore(shares.made);
  const [locked, setLocked] = useState(false);
  const [password, setPassword] = useState('');
  const [missing, setMissing] = useState<string | null>(null);
  useTitle('Teilen');
  useEffect(() => void session.refreshAccount().catch(() => {}), []);
  useEffect(() => {
    if (!made) return;
    shares.made.set(null);
    navigate(`/link/${made}`);
  }, [made]);

  const choices = lifetimes(limits.maxDays);
  const lifetime = choices.includes(draft.lifetime) ? draft.lifetime : choices.at(-1)!;
  const openings: [number, string][] = [
    [1, 'Einmal'],
    [5, '5-mal'],
    ...(limits.requireLimit ? [] : [[0, 'Beliebig oft'] as [number, string]]),
  ];
  const maxOpens = draft.maxOpens === null && limits.requireLimit ? 1 : draft.maxOpens;
  const total = draft.files.reduce((sum, { size }) => sum + size, 0);
  const tooLarge = draft.kind === 'files' && total > limits.maxSize;
  const submit = () => {
    setMissing(null);
    if (draft.kind === 'text' && !draft.text.trim()) {
      setMissing('Schreib oder füg zuerst einen Text ein.');
    } else if (draft.kind === 'files' && draft.files.length === 0) {
      setMissing('Wähl zuerst mindestens eine Datei aus.');
    } else if (!tooLarge) {
      shares.change({ lifetime, maxOpens });
      void shares.create(locked ? password : null);
    }
  };
  return (
    <form
      class="page share-page"
      onSubmit={(event) => {
        event.preventDefault();
        if (!job) submit();
      }}
    >
      <h1 class="h1">Was möchtest du teilen?</h1>
      <div class="share-columns">
        <div class="share-content">
          <Segment
            label="Was"
            value={draft.kind}
            options={[
              ['text', 'Text'],
              ['files', 'Dateien'],
            ]}
            onValue={(kind) => shares.change({ kind })}
          />
          {draft.kind === 'text' ? (
            <textarea
              class="input share-text"
              aria-label="Text, den du teilen möchtest"
              placeholder="Text einfügen oder schreiben"
              value={draft.text}
              readOnly={job !== null}
              onInput={(event) => shares.change({ text: event.currentTarget.value })}
            />
          ) : (
            <>
              {!job && (
                <FileDrop
                  title="Dateien hierher ziehen oder auswählen"
                  hint={`Zusammen bis ${bytes(limits.maxSize)}`}
                  onFiles={(files) => void shares.addFiles(files)}
                />
              )}
              {draft.files.length > 0 && (
                <ul class="file-rows">
                  {draft.files.map((file, index) => (
                    <li key={index}>
                      <Icon name="file" />
                      <div class="row-text">
                        <span class="row-title">{file.name}</span>
                        <span class="small">{bytes(file.size)}</span>
                      </div>
                      {!job && (
                        <Button
                          kind="text"
                          square
                          aria-label={`${file.name} entfernen`}
                          onClick={() =>
                            shares.change({ files: draft.files.filter((other) => other !== file) })
                          }
                        >
                          <Icon name="close" size={18} />
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {tooLarge && (
                <Problem>
                  Zusammen {bytes(total)}, erlaubt sind {bytes(limits.maxSize)}. Entferne etwas oder
                  verteil es auf mehrere Links.
                </Problem>
              )}
            </>
          )}
        </div>
        <div class="share-options">
          <Select<number>
            label="Wie oft darf der Link geöffnet werden?"
            value={maxOpens ?? 0}
            options={openings}
            onValue={(value) => shares.change({ maxOpens: value || null })}
          />
          <Select<number>
            label="Spätestens gelöscht nach"
            value={lifetime}
            options={choices.map((time) => [time, span(time)])}
            onValue={(value) => shares.change({ lifetime: value })}
          />
          <Checkbox
            label="Zusätzlich mit Passwort schützen"
            checked={locked}
            onValue={(value) => {
              setLocked(value);
              setPassword('');
            }}
          />
          {locked && (
            <Input
              label="Passwort für diesen Link"
              hint="Schick es getrennt vom Link, zum Beispiel per Anruf."
              type="password"
              value={password}
              onValue={setPassword}
              autocomplete="off"
              reveal
              required
            />
          )}
          <Input
            label="Name für deine Liste"
            hint="Der Empfänger sieht ihn nicht."
            value={draft.name}
            onValue={(name) => shares.change({ name })}
            autocomplete="off"
            maxLength={120}
          />
          <p class="notice plain">{summary(maxOpens, lifetime)}</p>
          <Problem>{missing ?? problem}</Problem>
          {job ? (
            <div class="stack">
              <p class="muted" role="status">
                {job.offline
                  ? 'Keine Verbindung, es geht gleich weiter.'
                  : draft.kind === 'files'
                    ? 'Wird verschlüsselt und hochgeladen. Lass dieses Fenster offen.'
                    : 'Wird verschlüsselt.'}
              </p>
              {draft.kind === 'files' && <Progress label="Hochladen" value={job.progress} />}
              <Button big onClick={job.cancel}>
                Abbrechen
              </Button>
            </div>
          ) : (
            <Button kind="primary" big type="submit" disabled={tooLarge}>
              Link erstellen
            </Button>
          )}
        </div>
      </div>
    </form>
  );
}

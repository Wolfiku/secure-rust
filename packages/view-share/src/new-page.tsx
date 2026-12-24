import { bytes, useStore } from '@sr/client';
import { useShell, useTitle, useNavigate } from '@sr/shell';
import { t } from '@sr/text';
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
import { lifetimes, openings, span, summary } from './link';
import type { Shares } from './shares';

export function NewPage({ shares }: { shares: Shares }) {
  const navigate = useNavigate();
  const { session } = useShell();
  const limits = session.account.share;
  const draft = useStore(shares.draft);
  const job = useStore(shares.job);
  const problem = useStore(shares.problem);
  const made = useStore(shares.made);
  const [locked, setLocked] = useState(false);
  const [password, setPassword] = useState('');
  const [missing, setMissing] = useState<string | null>(null);
  useTitle(t('Teilen'));
  useEffect(() => void session.refreshAccount().catch(() => {}), []);
  useEffect(() => {
    if (!made) return;
    shares.made.set(null);
    navigate(`/link/${made}`);
  }, [made]);

  const choices = lifetimes(limits.maxDays);
  const lifetime = choices.includes(draft.lifetime) ? draft.lifetime : choices.at(-1)!;
  const maxOpens = draft.maxOpens === null && limits.requireLimit ? 1 : draft.maxOpens;
  const total = draft.files.reduce((sum, { size }) => sum + size, 0);
  const tooLarge = draft.kind === 'files' && total > limits.maxSize;
  const submit = () => {
    setMissing(null);
    if (draft.kind === 'text' && !draft.text.trim()) {
      setMissing(t('Schreib oder füg zuerst einen Text ein.'));
    } else if (draft.kind === 'files' && draft.files.length === 0) {
      setMissing(t('Wähl zuerst mindestens eine Datei aus.'));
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
      <h1 class="h1">{t('Was möchtest du teilen?')}</h1>
      <div class="share-columns">
        <div class="share-content">
          <Segment
            label={t('Was')}
            value={draft.kind}
            options={[
              ['text', t('Text')],
              ['files', t('Dateien')],
            ]}
            onValue={(kind) => shares.change({ kind })}
          />
          {draft.kind === 'text' ? (
            <textarea
              class="input share-text"
              aria-label={t('Text, den du teilen möchtest')}
              placeholder={t('Text einfügen oder schreiben')}
              value={draft.text}
              readOnly={job !== null}
              onInput={(event) => shares.change({ text: event.currentTarget.value })}
            />
          ) : (
            <>
              {!job && (
                <FileDrop
                  title={t('Dateien hierher ziehen oder auswählen')}
                  hint={t('Zusammen bis {0}', bytes(limits.maxSize))}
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
                          aria-label={t('{0} entfernen', file.name)}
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
                  {t(
                    'Zusammen {0}, erlaubt sind {1}. Entferne etwas oder verteil es auf mehrere Links.',
                    bytes(total),
                    bytes(limits.maxSize),
                  )}
                </Problem>
              )}
            </>
          )}
        </div>
        <div class="share-options">
          <Select<number>
            label={t('Wie oft darf der Link geöffnet werden?')}
            value={maxOpens ?? 0}
            options={openings(limits.requireLimit)}
            onValue={(value) => shares.change({ maxOpens: value || null })}
          />
          <Select<number>
            label={t('Spätestens gelöscht nach')}
            value={lifetime}
            options={choices.map((time) => [time, span(time)])}
            onValue={(value) => shares.change({ lifetime: value })}
          />
          <Checkbox
            label={t('Zusätzlich mit Passwort schützen')}
            checked={locked}
            onValue={(value) => {
              setLocked(value);
              setPassword('');
            }}
          />
          {locked && (
            <Input
              label={t('Passwort für diesen Link')}
              hint={t('Schick es getrennt vom Link, zum Beispiel per Anruf.')}
              type="password"
              value={password}
              onValue={setPassword}
              autocomplete="off"
              reveal
              required
            />
          )}
          <Input
            label={t('Name für deine Liste')}
            hint={t('Der Empfänger sieht ihn nicht.')}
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
                  ? t('Keine Verbindung, es geht gleich weiter.')
                  : draft.kind === 'files'
                    ? t('Wird verschlüsselt und hochgeladen. Lass dieses Fenster offen.')
                    : t('Wird verschlüsselt.')}
              </p>
              {draft.kind === 'files' && <Progress label={t('Hochladen')} value={job.progress} />}
              <Button big onClick={job.cancel}>
                {t('Abbrechen')}
              </Button>
            </div>
          ) : (
            <Button kind="primary" big type="submit" disabled={tooLarge}>
              {t('Link erstellen')}
            </Button>
          )}
        </div>
      </div>
    </form>
  );
}

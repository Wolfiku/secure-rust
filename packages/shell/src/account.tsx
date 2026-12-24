import {
  LOCK_CHOICES,
  api,
  bytes,
  duration,
  lowerDay,
  messageFor,
  useStore,
  when,
} from '@sr/client';
import { t } from '@sr/text';
import { Button, Dialog, Input, Problem, Radio, Select, toast } from '@sr/ui';
import { useEffect, useRef, useState } from 'preact/hooks';
import { useShell, type AppDefinition } from './app';
import { Row, Section, passwordProblem, useAction, useTitle } from './parts';

export function AccountPage() {
  const { app, session } = useShell();
  const { busy, error, run } = useAction();
  const name = session.account.name;
  useTitle(t('Konto'));
  return (
    <div class="page">
      <div class="page-head">
        <div>
          <h1 class="h1">{t('Konto')}</h1>
          <p class="muted">{t('Angemeldet als {0}', name)}</p>
        </div>
        <Button busy={busy} onClick={() => void run(() => session.logout())}>
          {t('Abmelden')}
        </Button>
      </div>
      <Problem>{error}</Problem>
      <div>
        <PasswordSection />
        <LockSection />
        <RecoverySection />
        <DevicesSection />
        <Section title={app.data ? t('Deine Daten') : t('Konto löschen')} hint={app.texts.dataHint}>
          <DataSection />
        </Section>
      </div>
    </div>
  );
}

function PasswordSection() {
  const { app, session } = useShell();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [checked, setChecked] = useState(false);
  const { busy, error, run } = useAction();
  return (
    <Section title={t('Passwort')} hint={app.texts.passwordHint}>
      <form
        class="narrow stack"
        onSubmit={(event) => {
          event.preventDefault();
          setChecked(true);
          if (passwordProblem(next, session.account.name)) return;
          void run(async () => {
            await session.changePassword(current, next);
            setCurrent('');
            setNext('');
            setChecked(false);
            toast(t('Passwort geändert. Andere Geräte sind abgemeldet.'));
          });
        }}
      >
        <input
          class="sr-only"
          type="text"
          autocomplete="username"
          value={session.account.name}
          readOnly
          tabIndex={-1}
          aria-hidden="true"
        />
        <Problem>{error}</Problem>
        <Input
          label={t('Aktuelles Passwort')}
          type="password"
          value={current}
          onValue={setCurrent}
          autocomplete="current-password"
          required
        />
        <Input
          label={t('Neues Passwort')}
          type="password"
          value={next}
          onValue={setNext}
          error={checked ? passwordProblem(next, session.account.name) : null}
          autocomplete="new-password"
          required
        />
        <div>
          <Button kind="primary" type="submit" busy={busy}>
            {busy ? t('Wird geändert') : t('Passwort ändern')}
          </Button>
        </div>
      </form>
    </Section>
  );
}

function LockSection() {
  const { app, session } = useShell();
  const minutes = useStore(session.autoLock);
  const { error, run } = useAction();
  return (
    <Section
      title={t('Automatisch sperren')}
      hint={app.texts.lockHint ?? t('Danach fragt die App wieder nach dem Passwort.')}
    >
      <div class="narrow">
        <Select
          label={t('Sperren nach')}
          value={minutes}
          options={LOCK_CHOICES.map((choice) => [choice, duration(choice)])}
          error={error}
          onValue={(choice) =>
            void run(async () => {
              await session.setAutoLock(choice);
              toast(t('Gespeichert'));
            })
          }
        />
      </div>
    </Section>
  );
}

/** Asks for the password before something that must not happen on an unattended computer. */
export function PasswordDialog({
  title,
  text,
  confirm,
  onConfirm,
  onClose,
}: {
  title: string;
  text: string;
  confirm: string;
  onConfirm(password: string): Promise<void>;
  onClose(): void;
}) {
  const [password, setPassword] = useState('');
  const { busy, error, run } = useAction();
  return (
    <Dialog title={title} onClose={onClose}>
      <p class="muted">{text}</p>
      <form
        class="stack"
        onSubmit={(event) => {
          event.preventDefault();
          void run(() => onConfirm(password));
        }}
      >
        <Problem>{error}</Problem>
        <Input
          label={t('Passwort')}
          type="password"
          value={password}
          onValue={setPassword}
          autocomplete="current-password"
          autoFocus
          required
        />
        <div class="actions">
          <Button onClick={onClose}>{t('Abbrechen')}</Button>
          <Button kind="primary" type="submit" busy={busy}>
            {confirm}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function RecoverySection() {
  const { session } = useShell();
  const [asking, setAsking] = useState(false);
  return (
    <Section
      title={t('Wiederherstellungsschlüssel')}
      hint={t('Ein neuer Schlüssel macht den alten ungültig.')}
    >
      <Button onClick={() => setAsking(true)}>{t('Neuen Schlüssel erstellen')}</Button>
      {asking && (
        <PasswordDialog
          title={t('Neuen Schlüssel erstellen')}
          text={t(
            'Der bisherige Wiederherstellungsschlüssel gilt danach nicht mehr. Ältere Sicherungen des Servers lassen sich mit ihm weiterhin öffnen.',
          )}
          confirm={t('Schlüssel erstellen')}
          onConfirm={(password) => session.newRecoveryKey(password)}
          onClose={() => setAsking(false)}
        />
      )}
    </Section>
  );
}

interface Device {
  id: string;
  device: string;
  lastSeen: number;
  current: boolean;
}

function DevicesSection() {
  const [devices, setDevices] = useState<Device[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const { busy, error, run } = useAction();
  const load = () =>
    api.get<Device[]>('/account/sessions').then(setDevices, (failure: unknown) => {
      setProblem(messageFor(failure));
    });
  useEffect(() => void load(), []);
  return (
    <Section title={t('Angemeldete Geräte')}>
      <Problem>{problem ?? error}</Problem>
      <div class="rows">
        {/* Keeps the place, otherwise the buttons below move away under the pointer. */}
        {!devices && !problem && <Row title={t('Wird geladen')} />}
        {devices?.map((device) => (
          <Row
            key={device.id}
            title={device.device || t('Unbekanntes Gerät')}
            detail={
              device.current
                ? t('Dieses Gerät')
                : t('Zuletzt aktiv {0}', lowerDay(when(device.lastSeen, { exact: true })))
            }
          >
            {!device.current && (
              <Button
                kind="text"
                busy={busy}
                aria-label={t('{0} abmelden', device.device)}
                onClick={() =>
                  void run(async () => {
                    await api.delete(`/account/sessions/${device.id}`);
                    await load();
                    toast(t('{0} ist abgemeldet.', device.device));
                  })
                }
              >
                {t('Abmelden')}
              </Button>
            )}
          </Row>
        ))}
      </div>
    </Section>
  );
}

function DataSection() {
  const { app, session } = useShell();
  const [deleting, setDeleting] = useState(false);
  return (
    <>
      {app.data ? (
        <DataActions data={app.data} onDelete={() => setDeleting(true)} />
      ) : (
        <Button onClick={() => setDeleting(true)}>{t('Konto löschen')}</Button>
      )}
      {deleting && (
        <PasswordDialog
          title={t('Konto endgültig löschen?')}
          text={app.texts.deleteHint}
          confirm={t('Konto löschen')}
          onConfirm={(password) => session.deleteAccount(password)}
          onClose={() => setDeleting(false)}
        />
      )}
    </>
  );
}

function ImportDialog({
  targets,
  onChoice,
  onClose,
}: {
  targets: [string, string, string][];
  onChoice(target: string): void;
  onClose(): void;
}) {
  const [choice, setChoice] = useState(targets[0]?.[0] ?? '');
  return (
    <Dialog title={t('Wohin importieren?')} onClose={onClose}>
      <fieldset class="choices">
        <legend class="sr-only">{t('Wohin importieren?')}</legend>
        {targets.map(([value, label, hint]) => (
          <Radio
            key={value}
            name="import-target"
            label={label}
            hint={hint}
            checked={choice === value}
            onSelect={() => setChoice(value)}
          />
        ))}
      </fieldset>
      <div class="actions">
        <Button onClick={onClose}>{t('Abbrechen')}</Button>
        <Button kind="primary" onClick={() => onChoice(choice)}>
          {t('Dateien auswählen')}
        </Button>
      </div>
    </Dialog>
  );
}

function DataActions({
  data,
  onDelete,
}: {
  data: NonNullable<AppDefinition['data']>;
  onDelete(): void;
}) {
  const { app } = useShell();
  const [usage, setUsage] = useState<{ total: number; quota: number | null } | null>(null);
  const [progress, setProgress] = useState<[number, number] | null>(null);
  const [asking, setAsking] = useState(false);
  const files = useRef<HTMLInputElement>(null);
  const target = useRef<string | undefined>(undefined);
  const { busy, error, run } = useAction();
  useEffect(() => {
    api.get<{ total: number; quota: number | null }>('/account/usage').then(setUsage, () => {});
  }, []);
  return (
    <>
      <Problem>{error}</Problem>
      <div class="buttons">
        <Button
          busy={busy}
          onClick={() =>
            void run(async () => {
              try {
                toast(await data.exportAll((done, total) => setProgress([done, total])));
              } finally {
                setProgress(null);
              }
            })
          }
        >
          {app.texts.exportLabel}
        </Button>
        <Button
          busy={busy}
          onClick={() => (data.importTargets ? setAsking(true) : files.current?.click())}
        >
          {t('Importieren')}
        </Button>
        <Button kind="text" onClick={onDelete}>
          {t('Konto löschen')}
        </Button>
      </div>
      <input
        ref={files}
        type="file"
        accept={data.importAccept}
        multiple
        hidden
        onChange={(event) => {
          const input = event.currentTarget;
          const chosen = [...(input.files ?? [])];
          input.value = '';
          if (chosen.length === 0) return;
          void run(async () => toast(await data.importFiles(chosen, target.current)));
        }}
      />
      {asking && data.importTargets && (
        <ImportDialog
          targets={data.importTargets()}
          onChoice={(choice) => {
            target.current = choice;
            files.current?.click();
            setAsking(false);
          }}
          onClose={() => setAsking(false)}
        />
      )}
      <p class="small" role="status">
        {progress
          ? t('{0} von {1} verarbeitet', progress[0], progress[1])
          : usage &&
            (usage.quota === null
              ? t('Belegt: {0}', bytes(usage.total))
              : t('Belegt: {0} von {1}', bytes(usage.total), bytes(usage.quota)))}
      </p>
    </>
  );
}

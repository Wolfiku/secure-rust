import { api, duration, navigate, saveFile, takeFragment, useStore, type Phase } from '@sr/client';
import { t } from '@sr/text';
import { Button, Checkbox, Input, Problem, TextArea } from '@sr/ui';
import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { useShell } from './app';
import { Brand, Link, passwordProblem, useAction, useTitle } from './parts';

/** Real random bytes, so the background looks like what the server stores without being any. */
function noise(length: number): string {
  let text = '';
  while (text.length < length) {
    text += btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(3072))));
  }
  return text.slice(0, length);
}

export function Login({ phase }: { phase: Extract<Phase, { name: 'signedOut' }> }) {
  const { app, session } = useShell();
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [cipher] = useState(() => noise(3400));
  const { busy, error, run } = useAction();
  useTitle(t('Anmelden'));
  const notice =
    phase.notice &&
    {
      ended: t('Deine Sitzung wurde beendet. Melde dich wieder an.'),
      blocked: t('Dieses Konto ist gesperrt. Wende dich an die Verwaltung dieses Servers.'),
      deleted: t('Dein Konto und alle Inhalte sind gelöscht.'),
    }[phase.notice];
  return (
    <div class="split">
      <aside class="split-side">
        <Brand size={28} />
        <div class="split-text">
          <h2>{app.texts.headline}</h2>
          <p>{app.texts.intro}</p>
        </div>
        {typeof app.art?.login === 'string' ? (
          <img class="split-art" src={app.art.login} alt="" />
        ) : app.art ? (
          app.art.login
        ) : (
          <div class="split-cipher" aria-hidden="true">
            {cipher.slice(0, 215)}
            <mark>{cipher.slice(215, 242)}</mark>
            {cipher.slice(242)}
          </div>
        )}
      </aside>
      <main class="split-main">
        <form
          class="login-form"
          onSubmit={(event) => {
            event.preventDefault();
            void run(() => session.login(name, password));
          }}
        >
          <h1 class="h1">{t('Anmelden')}</h1>
          <Problem>{error ?? notice}</Problem>
          <Input
            label={t('Benutzername')}
            value={name}
            onValue={setName}
            name="username"
            autocomplete="username"
            autocapitalize="none"
            spellcheck={false}
            required
          />
          <Input
            label={t('Passwort')}
            type="password"
            value={password}
            onValue={setPassword}
            name="password"
            autocomplete="current-password"
            reveal
            required
          />
          <Button kind="primary" big type="submit" busy={busy}>
            {busy ? t('Wird angemeldet') : t('Anmelden')}
          </Button>
          <p class="muted">
            {app.texts.forgotLead ?? t('Passwort vergessen? Mit deinem')}{' '}
            <Link to="/wiederherstellen">{t('Wiederherstellungsschlüssel::Satz')}</Link>
            {app.texts.forgot}
          </p>
          {phase.open && (
            <p class="muted">
              {t('Noch kein Konto?')} <Link to="/konto-anlegen">{t('Konto anlegen')}</Link>
            </p>
          )}
        </form>
      </main>
    </div>
  );
}

function AccessPage({ wide, children }: { wide?: boolean; children: ComponentChildren }) {
  return (
    <div class="access">
      <header class="no-print">
        <Brand />
      </header>
      <main class={wide ? 'access-main access-wide' : 'access-main'}>{children}</main>
    </div>
  );
}

export function Register({ kind }: { kind: 'setup' | 'invite' | 'open' }) {
  const { session } = useShell();
  const [token] = useState(() => (kind === 'invite' ? takeFragment() : ''));
  const [invited, setInvited] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [checked, setChecked] = useState(false);
  const { busy, error, run } = useAction();
  useTitle(t('Konto anlegen'));
  useEffect(() => {
    if (kind !== 'invite') return;
    void run(async () => {
      const invite = await api.post<{ name: string }>('/invite', { token });
      setInvited(invite.name);
      setName(invite.name);
    });
  }, []);

  if (kind === 'invite' && !invited) {
    return (
      <AccessPage>
        <h1 class="h1">{t('Konto anlegen')}</h1>
        {error ? (
          <Problem>{error}</Problem>
        ) : (
          <p class="muted">{t('Die Einladung wird geprüft.')}</p>
        )}
        <p class="muted">
          <Link to="/">{t('Zur Anmeldung')}</Link>
        </p>
      </AccessPage>
    );
  }
  const weak = checked ? passwordProblem(password, name) : null;
  const differs = checked && password !== repeat ? t('Die Passwörter sind verschieden.') : null;
  return (
    <AccessPage>
      <h1 class="h1">{t('Konto anlegen')}</h1>
      {kind === 'setup' && (
        <p class="muted">
          {t('Das erste Konto auf diesem Server verwaltet später alle weiteren Benutzer.')}
        </p>
      )}
      <form
        class="access-form"
        onSubmit={(event) => {
          event.preventDefault();
          setChecked(true);
          if (passwordProblem(password, name) || password !== repeat) return;
          const permit =
            kind === 'setup' ? { setupCode: code } : kind === 'invite' ? { invite: token } : {};
          void run(async () => {
            await session.register(name.trim().toLowerCase(), password, permit);
            navigate('/', { replace: true });
          });
        }}
      >
        <Problem>{error}</Problem>
        {kind === 'setup' && (
          <Input
            label={t('Einrichtungscode')}
            hint={t('Steht am Ende der Installation im Terminal.')}
            value={code}
            onValue={setCode}
            autocomplete="off"
            autocapitalize="characters"
            spellcheck={false}
            required
          />
        )}
        <Input
          label={t('Benutzername')}
          value={name}
          onValue={setName}
          readOnly={kind === 'invite'}
          name="username"
          autocomplete="username"
          autocapitalize="none"
          spellcheck={false}
          required
        />
        <Input
          label={t('Passwort')}
          hint={t(
            'Mindestens 12 Zeichen. Aus dem Passwort entsteht dein Schlüssel, der Server erfährt es nie.',
          )}
          error={weak}
          type="password"
          value={password}
          onValue={setPassword}
          name="password"
          autocomplete="new-password"
          required
        />
        <Input
          label={t('Passwort wiederholen')}
          error={differs}
          type="password"
          value={repeat}
          onValue={setRepeat}
          name="password-repeat"
          autocomplete="new-password"
          required
        />
        <Button kind="primary" big type="submit" busy={busy}>
          {busy ? t('Konto wird angelegt') : t('Konto anlegen')}
        </Button>
      </form>
    </AccessPage>
  );
}

export function Recover() {
  const { app, session } = useShell();
  const [name, setName] = useState('');
  const [key, setKey] = useState('');
  const [password, setPassword] = useState('');
  const [checked, setChecked] = useState(false);
  const [malformed, setMalformed] = useState(false);
  const { busy, error, run } = useAction();
  useTitle(t('Zugang wiederherstellen'));
  return (
    <AccessPage>
      <h1 class="h1">{t('Zugang wiederherstellen')}</h1>
      <p class="muted">{app.texts.recoverIntro}</p>
      <form
        class="access-form"
        onSubmit={(event) => {
          event.preventDefault();
          setChecked(true);
          setMalformed(false);
          if (passwordProblem(password, name)) return;
          void run(async () => {
            const readable = await session.recover(name.trim().toLowerCase(), key, password);
            if (readable) navigate('/', { replace: true });
            else setMalformed(true);
          });
        }}
      >
        <Problem>{error}</Problem>
        <Input
          label={t('Benutzername')}
          value={name}
          onValue={setName}
          name="username"
          autocomplete="username"
          autocapitalize="none"
          spellcheck={false}
          required
        />
        <TextArea
          label={t('Wiederherstellungsschlüssel')}
          error={
            malformed
              ? t(
                  'Das ist kein vollständiger Schlüssel. Er hat 8 Gruppen mit je 4 Zeichen, ohne I, O, 0 und 1.',
                )
              : null
          }
          value={key}
          onValue={setKey}
          rows={2}
          placeholder={t('8 Gruppen mit je 4 Zeichen')}
          autocomplete="off"
          autocapitalize="characters"
          spellcheck={false}
          mono
          required
        />
        <Input
          label={t('Neues Passwort')}
          hint={t('Mindestens 12 Zeichen.')}
          error={checked ? passwordProblem(password, name) : null}
          type="password"
          value={password}
          onValue={setPassword}
          name="password"
          autocomplete="new-password"
          required
        />
        <Button kind="primary" big type="submit" busy={busy}>
          {busy ? t('Passwort wird gesetzt') : t('Passwort neu setzen')}
        </Button>
      </form>
      <p class="muted">
        {t('Du bekommst dabei einen neuen Schlüssel, der alte wird ungültig.')}{' '}
        <Link to="/">{t('Zurück zur Anmeldung')}</Link>
      </p>
    </AccessPage>
  );
}

export function RecoveryKey({ phase }: { phase: Extract<Phase, { name: 'recovery' }> }) {
  const { app, session } = useShell();
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState<'yes' | 'failed' | null>(null);
  useTitle(t('Dein Wiederherstellungsschlüssel'));
  const groups = phase.key.split(' ');
  const plain = groups.join('-');
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    if (saved) return;
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  }, [saved]);
  return (
    <AccessPage wide>
      <h1 class="h1">{t('Dein Wiederherstellungsschlüssel')}</h1>
      <p class="muted recovery-text">
        {t(
          'Bewahre ihn außerhalb dieser App auf. Ohne Passwort und ohne diesen Schlüssel sind {0} verloren, auch der Administrator kann sie nicht öffnen.',
          app.texts.recoveryLoss,
        )}
      </p>
      <p class="print-only">
        {t('Secure Rust {0}, {1}, Benutzer {2}', app.name, location.host, phase.account.name)}
      </p>
      <div class="recovery-key" role="group" aria-label={t('Wiederherstellungsschlüssel')}>
        {groups.map((group, index) => (
          <span key={index}>{group}</span>
        ))}
      </div>
      <div class="recovery-actions no-print">
        <Button
          onClick={() => {
            navigator.clipboard.writeText(plain).then(
              () => setCopied('yes'),
              () => setCopied('failed'),
            );
          }}
        >
          {copied === 'yes' ? t('Kopiert') : t('Kopieren')}
        </Button>
        <Button
          onClick={() =>
            saveFile(
              t('wiederherstellung-{0}-{1}.txt', app.short, phase.account.name),
              t(
                'Secure Rust {0}\r\nAdresse: {1}\r\nBenutzer: {2}\r\nWiederherstellungsschlüssel: {3}\r\n',
                app.name,
                location.origin,
                phase.account.name,
                plain,
              ),
              'text/plain;charset=utf-8',
            )
          }
        >
          {t('Als Datei speichern')}
        </Button>
        <Button onClick={() => print()}>{t('Drucken')}</Button>
      </div>
      <p class="small no-print copy-note" role="status">
        {copied === 'yes' &&
          t('Der Schlüssel bleibt in der Zwischenablage, bis du etwas anderes kopierst.')}
        {copied === 'failed' &&
          t(
            'Kopieren ist hier nicht erlaubt. Speichere den Schlüssel als Datei oder schreib ihn ab.',
          )}
      </p>
      <div class="access-form no-print">
        <Checkbox
          label={t('Ich habe den Schlüssel sicher aufbewahrt')}
          checked={saved}
          onValue={setSaved}
        />
        <Button kind="primary" big disabled={!saved} onClick={() => session.recoverySaved()}>
          {phase.first ? app.texts.continue : t('Zurück zum Konto')}
        </Button>
      </div>
    </AccessPage>
  );
}

export function Locked({ phase }: { phase: Extract<Phase, { name: 'locked' }> }) {
  const { app, session } = useShell();
  const [password, setPassword] = useState('');
  const [cipher] = useState(() => noise(9000));
  const minutes = useStore(session.autoLock);
  const { busy, error, run } = useAction();
  useTitle(t('Gesperrt'));
  const why = {
    idle: t(
      'Nach {0} ohne Eingabe wurde der Schlüssel aus dem Speicher gelöscht.',
      duration(minutes),
    ),
    manual: t('Der Schlüssel wurde aus dem Speicher gelöscht.'),
    reload: t('Nach dem Laden der Seite braucht die App wieder dein Passwort.'),
  }[phase.reason];
  return (
    <div class="locked">
      {app.art?.locked ? (
        <img class="locked-art" src={app.art.locked} alt="" />
      ) : (
        <div class="locked-cipher" aria-hidden="true">
          {cipher}
        </div>
      )}
      <main class="locked-card">
        <h1 class="h1">{t('Gesperrt')}</h1>
        <p class="muted">{t('Angemeldet als {0}. {1}', phase.account.name, why)}</p>
        <form
          class="access-form"
          onSubmit={(event) => {
            event.preventDefault();
            void run(() => session.unlock(password));
          }}
        >
          <Problem>{error}</Problem>
          {/* Password managers need the name to find the right entry. */}
          <input
            class="sr-only"
            type="text"
            name="username"
            autocomplete="username"
            value={phase.account.name}
            readOnly
            tabIndex={-1}
            aria-hidden="true"
          />
          <Input
            label={t('Passwort')}
            type="password"
            value={password}
            onValue={setPassword}
            name="password"
            autocomplete="current-password"
            autoFocus
            required
          />
          <Button kind="primary" big type="submit" busy={busy}>
            {busy ? t('Wird entsperrt') : t('Entsperren')}
          </Button>
          <Button kind="text" onClick={() => void run(() => session.logout())}>
            {t('Mit anderem Konto anmelden')}
          </Button>
        </form>
      </main>
    </div>
  );
}

export function Offline() {
  const { session } = useShell();
  useTitle(t('Keine Verbindung'));
  useEffect(() => {
    const again = () => void session.start();
    addEventListener('online', again);
    return () => removeEventListener('online', again);
  }, []);
  return (
    <AccessPage>
      <h1 class="h1">{t('Keine Verbindung')}</h1>
      <p class="muted">
        {t(
          'Der Server antwortet nicht. Was schon gespeichert war, bleibt erhalten. Hier geht es weiter, sobald er wieder erreichbar ist.',
        )}
      </p>
      <Button kind="primary" big onClick={() => void session.start()}>
        {t('Noch einmal versuchen')}
      </Button>
    </AccessPage>
  );
}

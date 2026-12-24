import { api, bytes, count, duration, lowerDay, messageFor, since, when } from '@sr/client';
import { number, t } from '@sr/text';
import { Button, Checkbox, Dialog, Input, Problem, Radio, Select, toast } from '@sr/ui';
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { useShell, type ModuleInfo } from './app';
import { Link, Row, Section, useAction, useTitle } from './parts';
import { useServer, type ServerEvent, type Settings } from './server-state';
import { UsageBar } from './usage';

export function AdminPage({ current, children }: { current: string; children: ComponentChildren }) {
  const { app } = useShell();
  useTitle(t('Verwaltung'));
  const tabs = [
    ['/verwaltung', t('Benutzer')],
    ...(app.modules.length > 1 ? [['/verwaltung/apps', t('Apps')] as const] : []),
    ['/verwaltung/server', t('Server')],
  ] as const;
  return (
    <div class="page">
      <h1 class="h1">{t('Verwaltung')}</h1>
      <nav class="tabs" aria-label={t('Verwaltung')}>
        {tabs.map(([path, label]) => (
          <Link key={path} to={path} aria-current={path === current ? 'page' : undefined}>
            {label}
          </Link>
        ))}
      </nav>
      {children}
    </div>
  );
}

interface UserRow {
  id: string;
  name: string;
  admin: boolean;
  blocked: boolean;
  lastActive: number;
  self: boolean;
  size: number;
  counts: Record<string, number>;
  /** Apps this person may not use. */
  denied: string[];
}

interface Invite {
  id: string;
  name: string;
  expiresAt: number;
}

export function UsersPage() {
  const { app, session } = useShell();
  const combined = app.modules.length > 1;
  const [apps, setApps] = useState(app.modules);
  const [users, setUsers] = useState<UserRow[] | null>(null);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [removing, setRemoving] = useState<UserRow | null>(null);
  const sending = useRef<Promise<void>>(Promise.resolve());
  const { busy, error, setError, run } = useAction();
  const load = async () => {
    const [list, open, settings] = await Promise.all([
      api.get<UserRow[]>('/admin/users'),
      api.get<Invite[]>('/admin/invites'),
      combined ? api.get<Settings>('/admin/settings') : null,
    ]);
    if (settings) {
      setApps(app.modules.filter(({ id }) => !settings.disabledModules.includes(id)));
    }
    setUsers(list);
    setInvites(open);
  };
  useEffect(() => void run(load), []);

  const amount = (user: UserRow) =>
    app.modules.map((module) => count(user.counts[module.id] ?? 0, module.one, module.many));
  const actions = (user: UserRow) =>
    user.self ? (
      <span class="muted">{t('Du')}</span>
    ) : (
      <div class="row-actions">
        <Button
          kind="text"
          busy={busy}
          aria-label={
            user.blocked
              ? t('{0}: Zugang freigeben', user.name)
              : t('{0}: Zugang sperren', user.name)
          }
          onClick={() =>
            void run(async () => {
              await api.post(`/admin/users/${user.id}/blocked`, { blocked: !user.blocked });
              await load();
            })
          }
        >
          {user.blocked ? t('Freigeben') : t('Sperren::Benutzer')}
        </Button>
        <Button
          kind="text"
          busy={busy}
          aria-label={t('{0} entfernen', user.name)}
          onClick={() => setRemoving(user)}
        >
          {t('Entfernen')}
        </Button>
      </div>
    );
  // Shown at once and sent one after the other, so that several quick clicks all count.
  const allow = (user: UserRow, module: string, allowed: boolean) => {
    const denied = user.denied.filter((id) => id !== module);
    if (!allowed) denied.push(module);
    setUsers((list) => list?.map((row) => (row.id === user.id ? { ...row, denied } : row)) ?? null);
    const mine = sending.current.then(async () => {
      try {
        await api.post(`/admin/users/${user.id}/modules`, { denied });
        if (user.self) await session.refreshAccount();
        setError(null);
      } catch (problem) {
        // Shows what really applies again.
        await load().catch(() => {});
        setError(messageFor(problem));
      }
    });
    sending.current = mine;
  };
  const access = (user: UserRow, module: ModuleInfo, bare: boolean) => (
    <Checkbox
      label={bare ? t('{0} darf {1} benutzen', user.name, module.name) : module.name}
      bare={bare}
      checked={!user.denied.includes(module.id)}
      onValue={(allowed) => allow(user, module.id, allowed)}
    />
  );
  const role = (user: UserRow) => (user.admin ? t('Verwaltung') : t('Benutzer'));
  const others = users?.filter((user) => !user.admin && !user.blocked) ?? [];
  return (
    <AdminPage current="/verwaltung">
      <InviteForm onCreated={() => void run(load)} />
      {invites.length > 0 && (
        <section class="stack">
          <h2 class="h2">{t('Offene Einladungen')}</h2>
          <div class="rows">
            {invites.map((invite) => (
              <Row
                key={invite.id}
                title={invite.name}
                detail={t('Gültig bis {0}', lowerDay(when(invite.expiresAt, { exact: true })))}
              >
                <Button
                  kind="text"
                  aria-label={t('Einladung für {0} zurückziehen', invite.name)}
                  onClick={() =>
                    void run(async () => {
                      await api.delete(`/admin/invites/${invite.id}`);
                      await load();
                    })
                  }
                >
                  {t('Zurückziehen')}
                </Button>
              </Row>
            ))}
          </div>
        </section>
      )}
      <section class="stack">
        <h2 class="h2">{combined ? t('Wer darf welche App benutzen?') : t('Konten')}</h2>
        <Problem>{error}</Problem>
        {!users && !error && <p class="muted">{t('Wird geladen.')}</p>}
        {users && (
          <>
            <table class="table">
              <thead>
                <tr>
                  <th scope="col">{t('Name')}</th>
                  <th scope="col">{t('Rolle')}</th>
                  {apps.map((module) => (
                    <th key={module.id} scope="col" class={combined ? 'center' : 'right'}>
                      {combined ? module.name : module.label}
                    </th>
                  ))}
                  <th scope="col" class="right">
                    {t('Speicher')}
                  </th>
                  {!combined && <th scope="col">{t('Zuletzt aktiv')}</th>}
                  <th scope="col" class="right">
                    {t('Zugang')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {users.map((user) => (
                  <tr key={user.id}>
                    <th scope="row">{user.name}</th>
                    <td>{role(user)}</td>
                    {apps.map((module) =>
                      combined ? (
                        <td key={module.id} class="center">
                          {access(user, module, true)}
                        </td>
                      ) : (
                        <td key={module.id} class="right">
                          {number(user.counts[module.id] ?? 0)}
                        </td>
                      ),
                    )}
                    <td class="right">{bytes(user.size)}</td>
                    {!combined && <td>{when(user.lastActive)}</td>}
                    <td class="right">{actions(user)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <ul class="cards">
              {users.map((user) => (
                <li key={user.id}>
                  <div class="card-head">
                    <span class="card-name">{user.name}</span>
                    <span class="small">
                      {combined ? `${role(user)}, ${bytes(user.size)}` : role(user)}
                    </span>
                  </div>
                  {combined ? (
                    <div class="card-apps">
                      {apps.map((module) => (
                        <div key={module.id}>{access(user, module, false)}</div>
                      ))}
                    </div>
                  ) : (
                    <>
                      <span class="muted">{[...amount(user), bytes(user.size)].join(', ')}</span>
                      <span class="muted">{t('Aktiv: {0}', when(user.lastActive))}</span>
                    </>
                  )}
                  {!user.self && actions(user)}
                </li>
              ))}
            </ul>
          </>
        )}
        <p class="muted text-width">{app.texts.adminHint}</p>
      </section>
      {others.length > 0 && <Promote users={others} onDone={() => void run(load)} />}
      {removing && (
        <Dialog title={t('{0} entfernen?', removing.name)} onClose={() => setRemoving(null)}>
          <p class="muted">
            {t(
              'Gelöscht werden das Konto und alles darin: {0}. Das lässt sich nicht rückgängig machen.',
              [...amount(removing), bytes(removing.size)].join(', '),
            )}
          </p>
          <Problem>{error}</Problem>
          <div class="actions">
            <Button onClick={() => setRemoving(null)}>{t('Abbrechen')}</Button>
            <Button
              kind="primary"
              busy={busy}
              onClick={() =>
                void run(async () => {
                  await api.delete(`/admin/users/${removing.id}`);
                  setRemoving(null);
                  toast(t('{0} ist entfernt.', removing.name));
                  await load();
                })
              }
            >
              {t('Endgültig entfernen')}
            </Button>
          </div>
        </Dialog>
      )}
    </AdminPage>
  );
}

function InviteForm({ onCreated }: { onCreated(): void }) {
  const [name, setName] = useState('');
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const { busy, error, run } = useAction();
  return (
    <section class="stack">
      <h2 class="h2">{t('Benutzer einladen')}</h2>
      <form
        class="inline-form"
        onSubmit={(event) => {
          event.preventDefault();
          void run(async () => {
            setLink(null);
            setCopied(false);
            const invite = await api.post<{ url: string }>('/admin/invites', { name });
            setLink(invite.url);
            setName('');
            onCreated();
          });
        }}
      >
        <div class="inline-field">
          <Input
            label={t('Benutzername')}
            value={name}
            onValue={setName}
            placeholder={t('z. B. tom')}
            autocomplete="off"
            autocapitalize="none"
            spellcheck={false}
            required
          />
        </div>
        <Button kind="primary" type="submit" busy={busy} class="tall">
          {t('Einladungslink erstellen')}
        </Button>
      </form>
      <Problem>{error}</Problem>
      {link && (
        <div class="link-box" role="status">
          <span class="mono">{link}</span>
          <span class="link-note">
            {t('Einmal verwendbar, 48 Stunden gültig')}
            <Button
              kind="text"
              onClick={() => {
                navigator.clipboard.writeText(link).then(
                  () => setCopied(true),
                  () => toast(t('Kopieren ist hier nicht erlaubt. Markiere den Link von Hand.')),
                );
              }}
            >
              {copied ? t('Kopiert') : t('Kopieren')}
            </Button>
          </span>
        </div>
      )}
    </section>
  );
}

function Promote({ users, onDone }: { users: UserRow[]; onDone(): void }) {
  const [choice, setChoice] = useState('');
  const [asking, setAsking] = useState(false);
  const { busy, error, run } = useAction();
  const chosen = users.find((user) => user.id === choice);
  return (
    <section class="stack">
      <h2 class="h2">{t('Zugang zur Verwaltung')}</h2>
      <p class="muted text-width">
        {t(
          'Ein zweites Konto mit Zugang zur Verwaltung hilft, wenn du dein Passwort und deinen Wiederherstellungsschlüssel verlierst.',
        )}
      </p>
      <div class="inline-form">
        <div class="inline-field">
          <Select
            label={t('Benutzer')}
            value={choice}
            options={[
              ['', t('Auswählen')],
              ...users.map((user) => [user.id, user.name] as [string, string]),
            ]}
            onValue={(id) => setChoice(id)}
          />
        </div>
        <Button class="tall" disabled={!chosen} onClick={() => setAsking(true)}>
          {t('Zur Verwaltung machen')}
        </Button>
      </div>
      {asking && chosen && (
        <Dialog
          title={t('{0} zur Verwaltung machen?', chosen.name)}
          onClose={() => setAsking(false)}
        >
          <p class="muted">
            {t(
              '{0} kann dann Benutzer einladen, sperren und entfernen und den Server einstellen, auch dich entfernen. Inhalte anderer bleiben unlesbar.',
              chosen.name,
            )}
          </p>
          <Problem>{error}</Problem>
          <div class="actions">
            <Button onClick={() => setAsking(false)}>{t('Abbrechen')}</Button>
            <Button
              kind="primary"
              busy={busy}
              onClick={() =>
                void run(async () => {
                  await api.post(`/admin/users/${chosen.id}/admin`);
                  setAsking(false);
                  setChoice('');
                  onDone();
                })
              }
            >
              {t('Zur Verwaltung machen')}
            </Button>
          </div>
        </Dialog>
      )}
    </section>
  );
}

const MB = 1_000_000;
const GB = 1_000_000_000;

export function describeEvent(event: ServerEvent, attempts: number): string {
  const { kind, amount } = event;
  const subject = event.subject ?? '';
  const texts: Record<string, string> = {
    backup_done: t('Sicherung abgeschlossen'),
    backup_failed: t('Sicherung fehlgeschlagen'),
    login_paused: t(
      '{0} Fehlversuche {1}, {2} Pause',
      attempts,
      subject ? t('bei {0}', subject) : t('mit unbekanntem Namen'),
      duration(amount ?? 0),
    ),
    account_created: t('{0} hat ein Konto angelegt', subject),
    account_recovered: t('{0} hat den Zugang wiederhergestellt', subject),
    account_deleted: t('{0} hat das eigene Konto gelöscht', subject),
    user_blocked: t('Zugang von {0} gesperrt', subject),
    user_unblocked: t('Zugang von {0} freigegeben', subject),
    user_promoted: t('{0} hat jetzt Zugang zur Verwaltung', subject),
    user_removed: t('{0} entfernt', subject),
    shares_cleaned: t('Aufgeräumt, {0} gelöscht', count(amount ?? 0, '{0} Inhalt', '{0} Inhalte')),
    invite_created: t('Einladung für {0} erstellt', subject),
  };
  return texts[kind] ?? t('Unbekanntes Ereignis');
}

export function ServerPage() {
  const { app } = useShell();
  const cleaning = useAction();
  const backup = useAction();
  const { status, settings, error, busy, load, change } = useServer();
  const combined = app.modules.length > 1;
  if (!status || !settings) {
    return (
      <AdminPage current="/verwaltung/server">
        {error ? <Problem>{error}</Problem> : <p class="muted">{t('Wird geladen.')}</p>}
      </AdminPage>
    );
  }
  const shares = app.modules.some(({ id }) => id === 'share');
  const files = app.modules.some(({ id }) => id === 'files');
  const facts = [
    [t('Version'), status.version],
    [t('Läuft seit'), since(status.startedAt)],
    ...(shares && app.modules.length === 1
      ? [
          [t('Aktive Links'), number(status.counts.share ?? 0)],
          [t('Belegt'), bytes(status.sizes.share ?? 0)],
        ]
      : [
          files
            ? [t('Belegt'), bytes(Object.values(status.sizes).reduce((sum, size) => sum + size, 0))]
            : [t('Datenbank'), bytes(status.database)],
          [t('Freier Speicher'), bytes(status.free)],
        ]),
  ];
  const { last } = status.backup;
  const quota = (label: string) => (
    <Select
      label={label}
      value={settings.quota ?? 0}
      options={[
        ...withCurrent(
          [1, 5, 20, 50, 100, 500].map((n) => n * GB),
          settings.quota,
        ).map((size) => [size, bytes(size)] as [number, string]),
        [0, t('Unbegrenzt')],
      ]}
      onValue={(choice) => change({ quota: choice || null })}
    />
  );
  const versions = (label: string) => (
    <Select
      label={label}
      value={settings.fileVersionDays}
      options={[
        ...withCurrent([30, 90], settings.fileVersionDays || null).map((days): [number, string] => [
          days,
          count(days, '{0} Tag', '{0} Tage'),
        ]),
        [0, t('Gar nicht')],
      ]}
      onValue={(fileVersionDays) => change({ fileVersionDays })}
    />
  );
  return (
    <AdminPage current="/verwaltung/server">
      <dl class="facts">
        {facts.map(([term, value]) => (
          <div key={term}>
            <dt>{term}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <Problem>{error}</Problem>
      <div>
        {combined && (
          <Section
            title={t('Speicher nach Apps')}
            hint={t('Die Grenze gilt für alle Apps zusammen.')}
          >
            <UsageBar sizes={status.sizes} />
            <div class="narrow stack">
              {quota(t('Grenze pro Benutzer'))}
              {files && versions(t('Frühere Versionen in Files aufheben'))}
            </div>
          </Section>
        )}
        <Section
          title={t('Neue Konten')}
          hint={t('Wer sich auf diesem Server ein Konto anlegen darf.')}
        >
          <fieldset class="choices">
            <legend class="sr-only">{t('Neue Konten')}</legend>
            {(
              [
                ['invite', t('Nur mit Einladung'), t('Du erstellst den Link unter Benutzer')],
                ['open', t('Offen'), t('Jeder mit der Adresse kann sich ein Konto anlegen')],
                ['closed', t('Geschlossen'), t('Auch offene Einladungen gelten nicht mehr')],
              ] as const
            ).map(([value, label, hint]) => (
              <Radio
                key={value}
                name="registration"
                label={label}
                hint={hint}
                checked={settings.registration === value}
                onSelect={() => change({ registration: value })}
              />
            ))}
          </fieldset>
        </Section>
        {shares && (
          <>
            <Section
              title={t('Grenzen für Links')}
              hint={t(
                'Gilt für alle Benutzer. Kürzere Zeiten bedeuten weniger Daten auf dem Server.',
              )}
            >
              <div class="narrow stack">
                <Select
                  label={t('Größe pro Link')}
                  value={settings.shareMaxSize}
                  options={withCurrent(
                    [50 * MB, 100 * MB, 500 * MB, GB, 2 * GB, 5 * GB],
                    settings.shareMaxSize,
                  ).map((size) => [size, bytes(size)])}
                  onValue={(shareMaxSize) => change({ shareMaxSize })}
                />
                <Select
                  label={t('Längste Laufzeit')}
                  value={settings.shareMaxDays}
                  options={withCurrent([1, 7, 30, 90], settings.shareMaxDays).map((days) => [
                    days,
                    count(days, '{0} Tag', '{0} Tage'),
                  ])}
                  onValue={(shareMaxDays) => change({ shareMaxDays })}
                />
                <Checkbox
                  label={t('Links ohne Öffnungsgrenze verbieten')}
                  checked={settings.shareRequireLimit}
                  onValue={(shareRequireLimit) => change({ shareRequireLimit })}
                />
              </div>
            </Section>
            <Section
              title={t('Aufräumen')}
              hint={t('Abgelaufene Inhalte werden gelöscht und nicht gesichert.')}
            >
              <Problem>{cleaning.error}</Problem>
              <div class="rows">
                <Row
                  title={t('Letzter Durchlauf')}
                  detail={
                    status.lastCleanup
                      ? `${when(status.lastCleanup.at, { exact: true })}, ${
                          status.lastCleanup.removed > 0
                            ? t(
                                '{0} gelöscht',
                                count(status.lastCleanup.removed, '{0} Inhalt', '{0} Inhalte'),
                              )
                            : t('nichts zu löschen')
                        }`
                      : t('Noch keiner')
                  }
                >
                  <Button
                    busy={cleaning.busy}
                    onClick={() =>
                      void cleaning.run(async () => {
                        await api.post('/admin/shares/clean');
                        await load();
                      })
                    }
                  >
                    {t('Jetzt aufräumen')}
                  </Button>
                </Row>
              </div>
            </Section>
          </>
        )}
        <Section
          title={t('Sicherung')}
          hint={
            combined
              ? t(
                  'Sichert alle Apps gemeinsam. Die Dateien sind verschlüsselt. Inhalte aus Share werden nicht gesichert.',
                )
              : shares
                ? t(
                    'Gesichert werden Konten und die Namen der Links, nicht ihre Inhalte. Alles darin ist verschlüsselt.',
                  )
                : t('Die Dateien sind verschlüsselt und können auch auf fremdem Speicher liegen.')
          }
        >
          <Problem>{backup.error}</Problem>
          <div class="rows">
            <Row
              title={t('Letzte Sicherung')}
              detail={
                last ? `${when(last.at, { exact: true })}, ${bytes(last.size)}` : t('Noch keine')
              }
            >
              <Button
                busy={backup.busy || status.backup.running}
                onClick={() =>
                  void backup.run(async () => {
                    await api.post('/admin/backup');
                    await load();
                    toast(t('Sicherung abgeschlossen'));
                  })
                }
              >
                {backup.busy ? t('Wird gesichert') : t('Jetzt sichern')}
              </Button>
            </Row>
          </div>
          <div class="narrow stack">
            <Select
              label={t('Zeitplan')}
              value={settings.backupSchedule}
              options={[
                ['daily', t('Täglich um 03:00')],
                ['weekly', t('Wöchentlich am Sonntag')],
                ['off', t('Nur von Hand')],
              ]}
              onValue={(backupSchedule) => change({ backupSchedule })}
            />
            <Select
              label={t('Aufbewahren')}
              value={settings.backupKeep}
              options={withCurrent([3, 7, 14, 30], settings.backupKeep).map((keep) => [
                keep,
                keep === 1 ? t('Die letzte Sicherung') : t('Die letzten {0} Sicherungen', keep),
              ])}
              onValue={(backupKeep) => change({ backupKeep })}
            />
            <Input
              label={t('Ordner auf dem Server')}
              value={status.backup.dir}
              onValue={() => {}}
              readOnly
            />
          </div>
          <p class="muted text-width">
            {status.backup.sameDisk &&
              t(
                'Dieser Ordner liegt bei den Daten. Geht die Festplatte kaputt, ist auch die Sicherung weg. ',
              )}
            {t('Einen anderen Ordner legst du auf dem Server fest:')}{' '}
            <code class="mono">{status.backup.command}/mnt/sicherung</code>
          </p>
        </Section>
        <Section title={t('Anmeldeschutz')} hint={t('Bremst das Durchprobieren von Passwörtern.')}>
          <div class="narrow">
            <Select
              label={t('Pause nach Fehlversuchen')}
              value={settings.loginAttempts}
              options={withCurrent([5, 10, 20], settings.loginAttempts).map((n) => [
                n,
                t('{0} Versuche', n),
              ])}
              onValue={(loginAttempts) => change({ loginAttempts })}
            />
          </div>
        </Section>
        {!combined && (
          <Section
            title={files ? t('Speicherplatz') : t('Speichergrenze')}
            hint={
              files
                ? t('Gilt für jeden Benutzer einzeln. Papierkorb und frühere Versionen zählen mit.')
                : t('Gilt für jeden Benutzer einzeln.')
            }
          >
            <div class="narrow stack">
              {quota(t('Speicher je Benutzer'))}
              {files && versions(t('Frühere Versionen aufheben'))}
            </div>
          </Section>
        )}
        <Section title={t('Letzte Ereignisse')}>
          {status.events.length === 0 && <p class="muted">{t('Noch nichts passiert.')}</p>}
          <div class="rows">
            {status.events.map((event, index) => (
              <Row
                key={index}
                title={describeEvent(event, settings.loginAttempts)}
                detail={when(event.at, { exact: true })}
              />
            ))}
          </div>
        </Section>
      </div>
      {busy && <span class="sr-only">{t('Wird gespeichert')}</span>}
    </AdminPage>
  );
}

/** Keeps a value visible that was set to something the list does not offer. */
function withCurrent(choices: number[], current: number | null): number[] {
  if (current === null || choices.includes(current)) return choices;
  return [...choices, current].sort((a, b) => a - b);
}

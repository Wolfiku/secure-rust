import { bytes, lowerDay, when } from '@sr/client';
import { t } from '@sr/text';
import { Button, Checkbox, Logo, Problem, toast } from '@sr/ui';
import { useState } from 'preact/hooks';
import { AdminPage } from './admin';
import { useShell } from './app';
import { Section } from './parts';
import { useServer } from './server-state';

/** Switches whole apps on and off, only in Tools. */
export function AppsPage() {
  const { app, session } = useShell();
  const { status, settings, error, setError, change } = useServer();
  if (!status || !settings) {
    return (
      <AdminPage current="/verwaltung/apps">
        {error ? <Problem>{error}</Problem> : <p class="muted">{t('Wird geladen.')}</p>}
      </AdminPage>
    );
  }
  const { disabledModules: disabled, updateCheck } = settings;
  const { updates, version } = status;
  const turn = (id: string, on: boolean) => {
    const next = disabled.filter((other) => other !== id);
    if (!on) next.push(id);
    if (next.length >= app.modules.length) {
      setError(t('Mindestens eine App muss eingeschaltet bleiben.'));
      return;
    }
    change({ disabledModules: next }, () => void session.refreshAccount().catch(() => {}));
  };
  return (
    <AdminPage current="/verwaltung/apps">
      {updateCheck && updates?.latest && (
        <UpdateNotice latest={updates.latest} version={version} command={updates.command} />
      )}
      <Problem>{error}</Problem>
      <section class="stack">
        <ul class="app-list">
          {app.modules.map(({ id, name, about }) => (
            <li key={id} aria-label={name}>
              <Logo name={id} size={32} />
              <div class="row-text">
                <span class="row-title">{name}</span>
                <span class="small">
                  {t('{0}, {1} belegt', about, bytes(status.sizes[id] ?? 0))}
                </span>
              </div>
              <span class="muted">{t('Version {0}', version)}</span>
              {/* Drawn anew after a refusal, the browser has already changed the box. */}
              <Checkbox
                key={`${id} ${error ?? ''}`}
                label={t('Eingeschaltet')}
                checked={!disabled.includes(id)}
                onValue={(on) => turn(id, on)}
              />
            </li>
          ))}
        </ul>
        <p class="muted text-width">
          {t(
            'Eine ausgeschaltete App verschwindet bei allen Benutzern. Ihre Inhalte bleiben erhalten und sind wieder da, sobald du sie einschaltest.',
          )}
        </p>
      </section>
      {updates && (
        <div>
          <Section
            title={t('Neue Versionen')}
            hint={t(
              'Dafür fragt dein Server einmal am Tag bei GitHub nach. Dort ist dann seine Internetadresse sichtbar, sonst nichts.',
            )}
          >
            <Checkbox
              label={t('Nach neuen Versionen suchen')}
              checked={updateCheck}
              onValue={(on) => change({ updateCheck: on })}
            />
            {updateCheck && (
              <p class="muted">
                {updates.checkedAt === null
                  ? t('Die erste Suche läuft in der nächsten Minute.')
                  : t('Zuletzt gesucht: {0}', lowerDay(when(updates.checkedAt, { exact: true })))}
              </p>
            )}
          </Section>
        </div>
      )}
    </AdminPage>
  );
}

function UpdateNotice({
  latest,
  version,
  command,
}: {
  latest: string;
  version: string;
  command: string;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <div class="link-box update-box" role="status">
      <span>
        {t('Version {0} ist da, installiert ist {1}. Auf dem Server ausführen:', latest, version)}
      </span>
      <span class="link-note">
        <span class="mono">{command}</span>
        <Button
          kind="text"
          onClick={() => {
            navigator.clipboard.writeText(command).then(
              () => setCopied(true),
              () => toast(t('Kopieren ist hier nicht erlaubt. Markiere den Befehl von Hand.')),
            );
          }}
        >
          {copied ? t('Kopiert') : t('Kopieren')}
        </Button>
      </span>
    </div>
  );
}

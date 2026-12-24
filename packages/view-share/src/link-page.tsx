import { useStore } from '@sr/client';
import { Link as PageLink, useTitle, useNavigate } from '@sr/shell';
import { t } from '@sr/text';
import { Button, Icon, Problem, toast } from '@sr/ui';
import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { address, summary, type Link } from './link';
import { LinkParts } from './link-parts';
import { QrCode } from './qr';
import { Receive } from './receive';
import type { Shares } from './shares';

const LOCAL = ['localhost', '127.0.0.1', '[::1]'];

/** Finds the link behind an address of the app and says what to do when it is gone. */
function Found({
  shares,
  entry,
  children,
}: {
  shares: Shares;
  entry: string;
  children(link: Link & { meta: NonNullable<Link['meta']> }): ComponentChildren;
}) {
  const links = useStore(shares.links);
  const problem = useStore(shares.fresh.problem);
  if (!links) {
    return (
      <div class="page share-page">
        {problem ? <Problem>{problem}</Problem> : <p class="muted">{t('Wird geladen.')}</p>}
      </div>
    );
  }
  const link = links.find((one) => one.entry === entry);
  if (!link?.meta || link.ending) {
    return (
      <div class="page share-page">
        <h1 class="h1">{t('Diesen Link gibt es nicht mehr')}</h1>
        <p class="muted">{t('Er wurde geöffnet, ist abgelaufen oder wurde gelöscht.')}</p>
        <p>
          <PageLink to="/links">{t('Zu meinen Links')}</PageLink>
        </p>
      </div>
    );
  }
  return <>{children({ ...link, meta: link.meta })}</>;
}

export function LinkPage({ shares, entry }: { shares: Shares; entry: string }) {
  const navigate = useNavigate();
  const [copied, setCopied] = useState(false);
  useTitle(t('Dein Link'));
  return (
    <Found shares={shares} entry={entry}>
      {({ share, meta, row }) => {
        const visible = address(share);
        const whole = `${visible}#${meta.secret}`;
        const lifetime = (row?.expiresAt ?? 0) - (row?.createdAt ?? 0);
        return (
          <div class="page share-page">
            <h1 class="h1">{t('Dein Link ist fertig')}</h1>
            <LinkParts address={visible} secret={meta.secret} />
            {LOCAL.includes(location.hostname) && (
              <p class="notice">
                {t(
                  'Diese Adresse funktioniert nur auf diesem Rechner. Damit andere den Link öffnen können, braucht der Server eine eigene Adresse mit HTTPS.',
                )}
              </p>
            )}
            <div class="buttons link-actions">
              <Button
                kind="primary"
                big
                onClick={() => {
                  navigator.clipboard.writeText(whole).then(
                    () => setCopied(true),
                    () =>
                      toast(t('Kopieren ist hier nicht erlaubt. Markiere beide Teile von Hand.')),
                  );
                }}
              >
                <Icon name="copy" />
                <span role="status">{copied ? t('Link kopiert') : t('Link kopieren')}</span>
              </Button>
              <a
                class="button big"
                href={`mailto:?subject=${encodeURIComponent(t('Ein Link für dich'))}&body=${encodeURIComponent(whole)}`}
              >
                {t('Per E-Mail senden')}
              </a>
              <PageLink class="button big" to={`/link/${entry}/vorschau`}>
                {t('Vorschau ansehen')}
              </PageLink>
            </div>
            {meta.password && (
              <p class="muted">
                {t('Der Link braucht zusätzlich dein Passwort. Schick es auf einem anderen Weg.')}
              </p>
            )}
            <div class="link-phone">
              <QrCode text={whole} label={t('QR-Code mit dem Link')} />
              <div>
                <h2 class="h2">{t('Aufs Handy übertragen')}</h2>
                <p class="muted">
                  {t(
                    'Der QR-Code enthält den ganzen Link samt Schlüssel. Wer ihn fotografiert, kann den Inhalt öffnen.',
                  )}
                </p>
                <p class="link-summary">{summary(row?.maxOpens ?? null, lifetime)}</p>
              </div>
            </div>
            <div class="buttons link-next">
              <Button onClick={() => navigate('/')}>{t('Noch etwas teilen')}</Button>
              <Button kind="text" onClick={() => navigate('/links')}>
                {t('Zu meinen Links')}
              </Button>
            </div>
          </div>
        );
      }}
    </Found>
  );
}

export function PreviewPage({ shares, entry }: { shares: Shares; entry: string }) {
  useTitle(t('Vorschau'));
  return (
    <Found shares={shares} entry={entry}>
      {({ share, meta }) => (
        <div class="preview">
          <div class="bar">
            <span>{t('So sieht es der Empfänger. Die Vorschau zählt nicht als Öffnung.')}</span>
            <PageLink class="button text" to={`/link/${entry}`}>
              {t('Zurück zum Link')}
            </PageLink>
          </div>
          <div class="receive-main">
            <Receive share={share} secret={meta.secret} address={address(share)} preview />
          </div>
        </div>
      )}
    </Found>
  );
}

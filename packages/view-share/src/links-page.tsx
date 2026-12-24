import { useStore, when } from '@sr/client';
import { Link as PageLink, useAction, useTitle, useNavigate } from '@sr/shell';
import { t } from '@sr/text';
import { Button, Dialog, Icon, Problem, toast } from '@sr/ui';
import { useEffect, useState } from 'preact/hooks';
import { ENDINGS, address, contentText, openedText, span, type Link } from './link';
import type { Shares } from './shares';

const title = ({ meta, createdAt }: Link): string =>
  meta?.name || t('Ohne Namen, {0}', when(createdAt, { exact: true }));

export function LinksPage({ shares }: { shares: Shares }) {
  const navigate = useNavigate();
  const links = useStore(shares.links);
  const problem = useStore(shares.fresh.problem);
  const [removing, setRemoving] = useState<Link | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const { busy, error, run } = useAction();
  useTitle(t('Meine Links'));
  // The numbers change when somebody opens a link, not when something happens here.
  useEffect(() => void shares.fresh.refresh(), []);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(null), 3000);
    return () => clearTimeout(timer);
  }, [copied]);

  const active = links?.filter(({ ending }) => ending === null) ?? [];
  const ended = links?.filter(({ ending }) => ending !== null) ?? [];
  const name = (link: Link) =>
    link.entry && link.meta ? (
      <PageLink to={`/link/${link.entry}`} class="link-name">
        {title(link)}
      </PageLink>
    ) : (
      title(link)
    );
  const actions = (link: Link) => (
    <div class="row-actions">
      {link.meta && (
        <Button
          kind="text"
          aria-label={
            copied === link.share
              ? t('{0}: Link kopiert', title(link))
              : t('{0}: Link kopieren', title(link))
          }
          onClick={() => {
            navigator.clipboard.writeText(`${address(link.share)}#${link.meta!.secret}`).then(
              () => setCopied(link.share),
              () => toast(t('Kopieren ist hier nicht erlaubt. Öffne den Link und markier ihn.')),
            );
          }}
        >
          {copied === link.share ? t('Kopiert') : t('Kopieren')}
        </Button>
      )}
      <Button
        kind="text"
        aria-label={t('{0}: Link löschen', title(link))}
        onClick={() => setRemoving(link)}
      >
        {t('Löschen')}
      </Button>
    </div>
  );
  const expires = (link: Link) => t('in {0}', span((link.row?.expiresAt ?? 0) - Date.now()));
  const opened = (link: Link) => (link.row ? openedText(link.row) : t('Unbekannt'));
  return (
    <div class="page share-page">
      <div class="page-head">
        <h1 class="h1">{t('Meine Links')}</h1>
        <Button kind="primary" onClick={() => navigate('/')}>
          <Icon name="plus" />
          {t('Neuer Link')}
        </Button>
      </div>
      <Problem>{error ?? problem}</Problem>
      {!links && !problem && <p class="muted">{t('Wird geladen.')}</p>}
      {links && active.length === 0 && ended.length === 0 && (
        <p class="muted">{t('Noch keine Links. Was du teilst, erscheint hier.')}</p>
      )}
      {links && (active.length > 0 || ended.length > 0) && (
        <section class="stack">
          <h2 class="h2">{t('Aktiv')}</h2>
          {active.length === 0 ? (
            <p class="muted">{t('Gerade ist kein Link aktiv.')}</p>
          ) : (
            <>
              <table class="table">
                <thead>
                  <tr>
                    <th scope="col">{t('Name')}</th>
                    <th scope="col">{t('Inhalt')}</th>
                    <th scope="col">{t('Geöffnet')}</th>
                    <th scope="col">{t('Verfällt')}</th>
                    <th scope="col" class="right">
                      {t('Link')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {active.map((link) => (
                    <tr key={link.share}>
                      <th scope="row">{name(link)}</th>
                      <td>{contentText(link.meta)}</td>
                      <td>{opened(link)}</td>
                      <td>{expires(link)}</td>
                      <td class="right">{actions(link)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <ul class="cards">
                {active.map((link) => (
                  <li key={link.share}>
                    <div class="card-head">
                      <span class="card-name">{name(link)}</span>
                      <span class="small">{contentText(link.meta)}</span>
                    </div>
                    <span class="muted">{t('Geöffnet: {0}', opened(link))}</span>
                    <span class="muted">{t('Verfällt {0}', expires(link))}</span>
                    {actions(link)}
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}
      {ended.length > 0 && (
        <section class="stack">
          <div class="page-head">
            <h2 class="h2">{t('Abgelaufen')}</h2>
            <Button kind="text" busy={busy} onClick={() => void run(() => shares.clear())}>
              {t('Liste leeren')}
            </Button>
          </div>
          <table class="table">
            <thead>
              <tr>
                <th scope="col">{t('Name')}</th>
                <th scope="col">{t('Inhalt')}</th>
                <th scope="col">{t('Geöffnet')}</th>
                <th scope="col" class="right">
                  {t('Grund')}
                </th>
              </tr>
            </thead>
            <tbody>
              {ended.map((link) => (
                <tr key={link.share}>
                  <th scope="row">{title(link)}</th>
                  <td>{contentText(link.meta)}</td>
                  <td>{opened(link)}</td>
                  <td class="right">{ENDINGS[link.ending!]}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <ul class="cards">
            {ended.map((link) => (
              <li key={link.share}>
                <div class="card-head">
                  <span class="card-name">{title(link)}</span>
                  <span class="small">{contentText(link.meta)}</span>
                </div>
                <span class="muted">{t('Geöffnet: {0}', opened(link))}</span>
                <span class="muted">{ENDINGS[link.ending!]}</span>
              </li>
            ))}
          </ul>
          <p class="muted text-width">
            {t(
              'Die Inhalte abgelaufener Links sind gelöscht. Hier stehen nur noch die Namen, und auch die sind verschlüsselt.',
            )}
          </p>
        </section>
      )}
      {removing && (
        <Dialog title={t('Link löschen?')} onClose={() => setRemoving(null)}>
          <p class="muted">
            {t(
              '„{0}“ lässt sich danach nicht mehr öffnen, auch nicht von jemandem, der den Link schon hat. Der Inhalt wird vom Server gelöscht.',
              title(removing),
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
                  await shares.withdraw(removing);
                  setRemoving(null);
                })
              }
            >
              {t('Link löschen')}
            </Button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

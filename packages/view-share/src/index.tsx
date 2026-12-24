import { mainRouter, takeFragment, type Session } from '@sr/client';
import { BrandMark, type BrandInfo, type ModuleInfo, type NavItem } from '@sr/shell';
import { t } from '@sr/text';
import { ToastArea } from '@sr/ui';
import { render } from 'preact';
import { address, shareFromPath } from './link';
import { LinkPage, PreviewPage } from './link-page';
import { LinksPage } from './links-page';
import { NewPage } from './new-page';
import { Receive } from './receive';
import { Shares } from './shares';
import './share.css';

export { ShareDialog } from './share-dialog';
export { left, standing, type Link } from './link';
export type { Shares } from './shares';

export const SHARE: ModuleInfo = {
  id: 'share',
  name: 'Share',
  about: t('Links, die verfallen'),
  label: t('Links'),
  one: '{0} aktiver Link',
  many: '{0} aktive Links',
};

export const SHARE_NAV: NavItem[] = [
  { path: '/', label: t('Teilen'), icon: 'send', owns: ['/link/'] },
  { path: '/links', label: t('Meine Links'), icon: 'link' },
];

const LINK = /^\/link\/([0-9a-f]{32})(\/vorschau)?$/;

/** Everything Share brings along, used by the app itself and by Tools. */
export function createShare(session: Session, router = mainRouter) {
  const shares = new Shares(session, router);
  return {
    shares,
    view(path: string) {
      const link = LINK.exec(path);
      if (link?.[2]) return <PreviewPage key={path} shares={shares} entry={link[1]!} />;
      if (link) return <LinkPage key={path} shares={shares} entry={link[1]!} />;
      if (path === '/links') return <LinksPage shares={shares} />;
      return <NewPage shares={shares} />;
    },
  };
}

/** Shows the page of a recipient if the address is a link. It works without an account, so the
 *  rest of the program does not even start. */
export function receive(brand: BrandInfo): boolean {
  if (!location.pathname.startsWith('/s/')) return false;
  const share = shareFromPath(location.pathname);
  const secret = takeFragment();
  document.title = `${t('Für dich')} – Secure Rust ${brand.name}`;
  // The same link pasted again changes only the part behind the #.
  addEventListener('hashchange', () => location.hash && location.reload());
  const target = document.getElementById('app');
  if (target) {
    render(
      <div class="access receive">
        <header>
          <BrandMark {...brand} />
        </header>
        <main class="receive-main">
          <Receive
            share={share ?? '0'.repeat(32)}
            secret={secret}
            address={share ? address(share) : location.origin + location.pathname}
          />
        </main>
        <ToastArea />
      </div>,
      target,
    );
  }
  return true;
}

/** For the page before the app opens: what the server gets of a link and what it does not. */
export function LinkArt() {
  return (
    <div class="link-art" aria-hidden="true">
      <div>
        <span>{t('Das sieht der Server')}</span>
        <span class="mono">share.example/s/8fK2pQ9x</span>
      </div>
      <div>
        <span class="mono">#k7Rk2vLx0Zp9TfWc4HdYb1</span>
        <span>{t('Das bleibt im Browser')}</span>
      </div>
    </div>
  );
}

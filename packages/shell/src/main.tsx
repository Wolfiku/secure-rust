import { Session, navigate, usePath, useStore, type Phase } from '@sr/client';
import { t } from '@sr/text';
import { Button, Icon, ToastArea, type IconName } from '@sr/ui';
import { render, type ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { AccountPage } from './account';
import { Locked, Login, Offline, Recover, RecoveryKey, Register } from './access';
import { ServerPage, UsersPage } from './admin';
import { AppsPage } from './apps-page';
import { ShellContext, useShell, type AppDefinition, type NavItem } from './app';
import { Brand, Link } from './parts';

function Frame({ path, children }: { path: string; children: ComponentChildren }) {
  const { app, session } = useShell();
  const main = useRef<HTMLElement>(null);
  const first = useRef(true);
  useEffect(() => {
    // Screen readers notice a new page only when the focus moves there.
    if (!first.current && document.activeElement === document.body) main.current?.focus();
    first.current = false;
  }, [path]);
  if (app.frame) return <app.frame path={path}>{children}</app.frame>;
  if (app.bare?.(path)) return <div class="frame">{children}</div>;
  const nav: NavItem[] = [
    ...app.nav,
    { path: '/konto', label: t('Konto'), icon: 'account' },
    ...(session.account.admin
      ? [
          {
            path: '/verwaltung',
            label: t('Verwaltung'),
            icon: 'manage' as IconName,
            owns: ['/verwaltung/'],
          },
        ]
      : []),
  ];
  const active = (item: NavItem) =>
    item.path === path || (item.owns?.some((prefix) => path.startsWith(prefix)) ?? false);
  return (
    <div class="frame">
      <header class="top">
        <Brand />
        <nav class="nav" aria-label={t('Hauptmenü')}>
          {nav.map((item) => (
            <Link key={item.path} to={item.path} aria-current={active(item) ? 'page' : undefined}>
              <Icon name={item.icon} />
              <span>{item.label}</span>
            </Link>
          ))}
        </nav>
        <Button class="lock" onClick={() => void session.lock('manual')}>
          <Icon name="lock" />
          <span>{t('Sperren')}</span>
        </Button>
      </header>
      <main class="main" ref={main} tabIndex={-1}>
        {children}
      </main>
    </div>
  );
}

function Page({ path }: { path: string }) {
  const { app, session } = useShell();
  if (path === '/konto') return <AccountPage />;
  if (session.account.admin && path === '/verwaltung') return <UsersPage />;
  if (session.account.admin && path === '/verwaltung/server') return <ServerPage />;
  if (session.account.admin && path === '/verwaltung/apps' && app.modules.length > 1) {
    return <AppsPage />;
  }
  if (session.account.modules.length === 0) {
    return (
      <div class="page">
        <h1 class="h1">{t('Kein Zugang')}</h1>
        <p class="muted">
          {t(
            '{0} Deine Inhalte bleiben gespeichert. Wende dich an die Verwaltung dieses Servers.',
            app.modules.length > 1
              ? t('Für dein Konto ist keine App freigegeben.')
              : t('Diese App ist für dein Konto nicht freigegeben.'),
          )}
        </p>
      </div>
    );
  }
  return <>{app.view(path)}</>;
}

const ACCESS_PATHS = ['/einladung', '/wiederherstellen', '/konto-anlegen'];

function Screen({ phase, path }: { phase: Phase; path: string }) {
  switch (phase.name) {
    case 'loading':
      return (
        <p class="loading" role="status">
          {t('Wird geladen')}
        </p>
      );
    case 'offline':
      return <Offline />;
    case 'setup':
      return <Register kind="setup" />;
    case 'recovery':
      return <RecoveryKey phase={phase} />;
    case 'locked':
      return <Locked phase={phase} />;
    case 'signedOut':
      if (path === '/einladung') return <Register kind="invite" />;
      if (path === '/konto-anlegen') return <Register kind="open" />;
      if (path === '/wiederherstellen') return <Recover />;
      return <Login phase={phase} />;
    case 'open':
      return (
        <Frame path={path}>
          <Page path={path} />
        </Frame>
      );
  }
}

function Root({ app, session }: { app: AppDefinition; session: Session }) {
  const phase = useStore(session.phase);
  const path = usePath();
  useEffect(() => {
    if (phase.name === 'open' && ACCESS_PATHS.includes(path)) navigate('/', { replace: true });
  }, [phase, path]);
  return (
    <ShellContext.Provider value={{ app, session }}>
      <Screen phase={phase} path={path} />
      <ToastArea />
    </ShellContext.Provider>
  );
}

/** Starts one of the five programs. */
export function start(create: (session: Session) => AppDefinition, short: string): void {
  const session = new Session(short);
  const app = create(session);
  const target = document.getElementById('app');
  if (target) render(<Root app={app} session={session} />, target);
  void session.start();
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    // Safari looks for a new version only now and then on its own.
    void navigator.serviceWorker
      .register('/sw.js')
      .then((registration) => registration.update())
      .catch(() => {});
  }
}

import { useStore } from '@sr/client';
import { Brand, Link, PaneContext, useShell, type Pane, type Shareable } from '@sr/shell';
import { t } from '@sr/text';
import { Button, Icon, Logo, Segment } from '@sr/ui';
import { ShareDialog } from '@sr/view-share';
import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Tools } from './tools';
import { APPS, type AppId, type Place } from './workspace';

/** The bar with all apps at the side, on a phone at the top and at the bottom. */
export function Frame({
  tools,
  path,
  children,
}: {
  tools: Tools;
  path: string;
  children: ComponentChildren;
}) {
  const { session } = useShell();
  const { workspace } = tools;
  const places = useStore(workspace.places);
  const active = useStore(workspace.active);
  const main = useRef<HTMLElement>(null);
  const first = useRef(true);
  const inApp = places.length > 0;
  useEffect(() => {
    // Screen readers notice a new page only when the focus moves there.
    if (!first.current && document.activeElement === document.body) main.current?.focus();
    first.current = false;
  }, [path]);
  const { admin, modules } = session.account;
  const current = places.find(({ app }) => app === active);
  const bare = current !== undefined && tools.apps[current.app].bare(current.path);
  return (
    <div class={bare ? 'tools bare-page' : 'tools'}>
      <div class="rail">
        <nav class="rail-apps" aria-label={t('Apps')}>
          <Link to="/" aria-current={path === '/' ? 'page' : undefined}>
            <Logo name="start" />
            <span>{t('Start')}</span>
          </Link>
          {APPS.filter((app) => modules.includes(app)).map((app) => (
            <a
              key={app}
              href={`/${app}`}
              class={workspace.isOpen(app) ? 'shown' : undefined}
              aria-current={app === active ? 'page' : undefined}
              onClick={(event) => {
                if (event.button || event.metaKey || event.ctrlKey || event.shiftKey) return;
                event.preventDefault();
                workspace.open(app);
              }}
            >
              <Logo name={app} />
              <span>{tools.apps[app].module.name}</span>
            </a>
          ))}
        </nav>
        <header class="rail-top">
          <Brand size={26} />
          <nav class="rail-system" aria-label={t('System')}>
            <Link to="/konto" aria-current={path === '/konto' ? 'page' : undefined}>
              <Icon name="account" />
              <span>{t('Konto')}</span>
            </Link>
            {admin && (
              <Link
                to="/verwaltung"
                class="rail-admin"
                aria-current={path.startsWith('/verwaltung') ? 'page' : undefined}
              >
                <Icon name="manage" />
                <span>{t('Verwaltung')}</span>
              </Link>
            )}
            <button type="button" onClick={() => void session.lock('manual')}>
              <Icon name="lock" />
              <span>{t('Sperren')}</span>
            </button>
          </nav>
        </header>
      </div>
      {inApp ? (
        <main class="panes-main" ref={main} tabIndex={-1}>
          {children}
        </main>
      ) : (
        <div class="frame tools-page">
          <main class="main" ref={main} tabIndex={-1}>
            {children}
          </main>
        </div>
      )}
    </div>
  );
}

/** One app or two next to each other. */
export function Panes({ tools }: { tools: Tools }) {
  const { session } = useShell();
  const { workspace } = tools;
  const places = useStore(workspace.places);
  const active = useStore(workspace.active);
  const [sharing, setSharing] = useState<Shareable | null>(null);
  const canShare = session.account.modules.includes('share');
  if (places.length === 0) {
    return (
      <div class="page">
        <h1 class="h1">{t('Diese App ist nicht freigeschaltet')}</h1>
        <p class="muted">
          {t(
            'Deine Inhalte darin bleiben gespeichert. Wende dich an die Verwaltung dieses Servers.',
          )}
        </p>
      </div>
    );
  }
  return (
    <>
      {places.length === 2 && (
        <div class="open-apps">
          <Segment<AppId>
            label={t('Offene Apps')}
            value={active ?? places[0]!.app}
            options={places.map(({ app }) => [app, tools.apps[app].module.name])}
            onValue={(app) => workspace.activate(app)}
          />
        </div>
      )}
      <div class="panes">
        {places.map((place) => (
          <AppPane
            key={place.app}
            tools={tools}
            place={place}
            alone={places.length === 1}
            active={place.app === active}
            onShare={canShare && place.app !== 'share' ? setSharing : undefined}
          />
        ))}
      </div>
      {sharing && (
        <ShareDialog shares={tools.shares} item={sharing} onClose={() => setSharing(null)} />
      )}
    </>
  );
}

function AppPane({
  tools,
  place: { app, path },
  alone,
  active,
  onShare,
}: {
  tools: Tools;
  place: Place;
  alone: boolean;
  active: boolean;
  onShare: ((item: Shareable) => void) | undefined;
}) {
  const { workspace } = tools;
  const { module, nav, bare, view } = tools.apps[app];
  const root = useRef<HTMLElement>(null);
  const single = useRef(alone);
  single.current = alone;
  const pane = useMemo(
    (): Pane => ({
      router: workspace.routers[app],
      active: workspace.inUse[app],
      contains: (target) =>
        single.current || (target instanceof Node && (root.current?.contains(target) ?? false)),
      main: false,
      ...(onShare && { share: onShare }),
    }),
    [app, onShare !== undefined],
  );
  const activate = () => workspace.activate(app);
  const plain = bare(path);
  return (
    <PaneContext.Provider value={pane}>
      <section
        ref={root}
        class={active ? 'frame pane active' : 'frame pane'}
        aria-label={module.name}
        onPointerDownCapture={activate}
        onFocusCapture={activate}
      >
        <header class="pane-head">
          <Logo name={app} />
          <span class="pane-name">{module.name}</span>
          {nav.length > 1 && (
            <nav aria-label={t('Seiten von {0}', module.name)}>
              {nav.map((item) => (
                <Link
                  key={item.path}
                  to={item.path}
                  aria-current={
                    item.path === path || item.owns?.some((prefix) => path.startsWith(prefix))
                      ? 'page'
                      : undefined
                  }
                >
                  {item.label}
                </Link>
              ))}
            </nav>
          )}
          {alone ? (
            workspace.neighbour && (
              <Button kind="text" class="pane-split" onClick={() => workspace.split()}>
                <Icon name="split" />
                <span>{t('Zweite App daneben')}</span>
              </Button>
            )
          ) : (
            <Button
              kind="text"
              square
              class="pane-close"
              aria-label={t('{0} schließen', module.name)}
              onClick={() => workspace.close(app)}
            >
              <Icon name="close" />
            </Button>
          )}
        </header>
        {plain ? view(path) : <div class="main">{view(path)}</div>}
      </section>
    </PaneContext.Provider>
  );
}

import {
  api,
  bytes,
  count,
  lowerDay,
  useStore,
  when,
  type QueueEntry,
  type Store,
} from '@sr/client';
import {
  PaneContext,
  Link,
  UsageBar,
  useShell,
  usePane,
  useTitle,
  type UsageSizes,
} from '@sr/shell';
import { number, t } from '@sr/text';
import { Icon, Logo, Progress } from '@sr/ui';
import { Thumb } from '@sr/view-gallery';
import { left } from '@sr/view-share';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Hit } from './catalog';
import { merge } from './recent';
import type { Tools } from './tools';
import { APPS, type AppId } from './workspace';

const RECENT = 6;

/** A link into one of the apps from a page that belongs to none. */
function AppLink({
  tools,
  app,
  path,
  ...rest
}: {
  tools: Tools;
  app: AppId;
  path: string;
} & Omit<Parameters<typeof Link>[0], 'to'>) {
  const pane = usePane();
  const router = tools.workspace.routers[app];
  return (
    <PaneContext.Provider value={{ ...pane, router }}>
      <Link to={path} {...rest} />
    </PaneContext.Provider>
  );
}

/** Draws again when anything readable in one of the apps changes. */
function useSources({ notes, gallery, shares, files }: Tools) {
  return [
    useStore(notes.collection.items),
    useStore(gallery.library),
    useStore(shares.links),
    useStore(files.tree),
  ] as const;
}

export function StartPage({ tools }: { tools: Tools }) {
  const query = useStore(tools.query);
  const { session } = useShell();
  const allowed = APPS.filter((app) => session.account.modules.includes(app));
  useTitle(query.trim() ? t('Suche') : t('Übersicht'));
  return (
    <div class="start">
      <h1 class="h1">{t('Übersicht')}</h1>
      <label class="start-search">
        <Icon name="search" />
        <input
          type="search"
          aria-label={t('In allen Apps suchen')}
          placeholder={t('In allen Apps suchen')}
          value={query}
          autocomplete="off"
          onInput={(event) => tools.query.set(event.currentTarget.value)}
        />
      </label>
      {query.trim() ? (
        <Results tools={tools} query={query} allowed={allowed} />
      ) : (
        <Overview tools={tools} allowed={allowed} />
      )}
    </div>
  );
}

const SHOWN = 6;

function Results({ tools, query, allowed }: { tools: Tools; query: string; allowed: AppId[] }) {
  const sources = useSources(tools);
  const [open, setOpen] = useState<AppId | null>(null);
  const groups = useMemo(
    () =>
      allowed
        .map((app) => ({ app, hits: tools.catalog.search(app, query) }))
        .filter(({ hits }) => hits.length > 0),
    [query, allowed.join(), ...sources],
  );
  return (
    <div class="results">
      <p class="sr-only" role="status">
        {count(
          groups.reduce((sum, { hits }) => sum + hits.length, 0),
          '{0} Treffer',
          '{0} Treffer',
        )}
      </p>
      {groups.map(({ app, hits }) => (
        <section key={app}>
          <h2 class="h2">{tools.apps[app].module.name}</h2>
          <ul class="hits">
            {(open === app ? hits : hits.slice(0, SHOWN)).map((hit) => (
              <HitRow key={hit.id} tools={tools} hit={hit} detail={hit.detail} />
            ))}
          </ul>
          {hits.length > SHOWN && open !== app && (
            <button type="button" class="button text more-hits" onClick={() => setOpen(app)}>
              {t('Alle {0} anzeigen', number(hits.length))}
            </button>
          )}
        </section>
      ))}
      <p class="muted">
        {groups.length === 0
          ? t('Nichts gefunden. Der Server sieht deine Suche nicht.')
          : t(
              'Durchsucht werden nur die Titel, die dein Browser gerade entschlüsselt hat. Der Server sieht die Suche nicht.',
            )}
      </p>
    </div>
  );
}

const HitRow = ({ tools, hit, detail }: { tools: Tools; hit: Hit; detail: string }) => (
  <li>
    <AppLink tools={tools} app={hit.app} path={hit.path} class="hit">
      <Logo name={hit.app} />
      <span class="hit-text">
        <span class="hit-title">{hit.title}</span>
        <span class="small">{detail}</span>
      </span>
    </AppLink>
  </li>
);

function Overview({ tools, allowed }: { tools: Tools; allowed: AppId[] }) {
  const sources = useSources(tools);
  const opened = useStore(tools.recent.items);
  const loaded = [
    useStore(tools.notes.collection.loaded),
    useStore(tools.gallery.collection.loaded),
    true,
    useStore(tools.files.collection.loaded),
  ].every((ready, index) => ready || !allowed.includes(APPS[index]!));
  const recent = useMemo(
    () =>
      merge(opened, tools.catalog.changed(RECENT))
        .filter(({ app }) => allowed.includes(app))
        .flatMap(({ app, id, at }) => {
          const hit = tools.catalog.resolve(app, id);
          return hit ? [{ hit, at }] : [];
        })
        .slice(0, RECENT),
    [opened, allowed.join(), ...sources],
  );
  return (
    <>
      <QuickActions tools={tools} allowed={allowed} />
      <div class="start-columns">
        <section class="start-block">
          <h2 class="h2">{t('Zuletzt benutzt')}</h2>
          {recent.length > 0 ? (
            <ul class="hits">
              {recent.map(({ hit, at }) => (
                <HitRow
                  key={hit.id}
                  tools={tools}
                  hit={hit}
                  detail={`${tools.apps[hit.app].module.name}, ${lowerDay(when(at))}`}
                />
              ))}
            </ul>
          ) : (
            <p class="muted">
              {loaded
                ? t('Noch nichts. Was du anlegst oder öffnest, erscheint hier.')
                : t('Wird geladen und entschlüsselt.')}
            </p>
          )}
        </section>
        <div class="start-side">
          <Running tools={tools} allowed={allowed} />
          {allowed.includes('gallery') && <NewPictures tools={tools} />}
          <Storage tools={tools} />
        </div>
      </div>
    </>
  );
}

function QuickActions({ tools, allowed }: { tools: Tools; allowed: AppId[] }) {
  const input = useRef<HTMLInputElement>(null);
  const { workspace } = tools;
  const actions: [AppId, string, () => void][] = [
    ['notes', t('Neue Notiz'), () => workspace.open('notes', '/notiz/neu')],
    ['gallery', t('Bilder hochladen'), () => workspace.open('gallery', '/hochladen')],
    ['files', t('Datei ablegen'), () => input.current?.click()],
    ['share', t('Link erstellen'), () => workspace.open('share', '/')],
  ];
  return (
    <div class="quick">
      {actions
        .filter(([app]) => allowed.includes(app))
        .map(([app, label, run]) => (
          <button key={app} type="button" class="button" onClick={run}>
            <Logo name={app} />
            {label}
          </button>
        ))}
      <input
        ref={input}
        type="file"
        multiple
        hidden
        onChange={(event) => {
          const field = event.currentTarget;
          const files = [...(field.files ?? [])];
          field.value = '';
          if (files.length === 0) return;
          tools.addFiles(files);
          workspace.open('files', '/');
        }}
      />
    </div>
  );
}

function UploadRow({ entry }: { entry: QueueEntry }) {
  const state = useStore(entry.state);
  const progress = state.name === 'sending' ? state.progress : 0;
  return (
    <li>
      <div class="running-line">
        <span class="running-name">{entry.name}</span>
        <span class="small">
          {state.name === 'sending'
            ? state.offline
              ? t('Keine Verbindung')
              : t('{0} % von {1}', Math.floor(progress * 100), bytes(entry.size))
            : state.name === 'preparing'
              ? t('Wird vorbereitet')
              : t('Wartet')}
        </span>
      </div>
      <Progress label={t('{0} hochladen', entry.name)} value={progress} />
    </li>
  );
}

const AT_ONCE = 3;

function useActive(entries: Store<QueueEntry[]>): QueueEntry[] {
  const rank = ({ state }: QueueEntry) => (state.value.name === 'waiting' ? 1 : 0);
  return useStore(entries)
    .filter((entry) => entry.active)
    .sort((a, b) => rank(a) - rank(b));
}

function Running({ tools, allowed }: { tools: Tools; allowed: AppId[] }) {
  const links = useStore(tools.shares.links) ?? [];
  const job = useStore(tools.shares.job);
  const uploads = [
    ...useActive(tools.files.uploads.entries as Store<QueueEntry[]>),
    ...useActive(tools.gallery.uploads.entries as Store<QueueEntry[]>),
  ];
  const [, redraw] = useState(0);
  useEffect(() => {
    // The remaining time of the links runs on without anything else happening.
    const timer = setInterval(() => redraw((n) => n + 1), 60_000);
    return () => clearInterval(timer);
  }, []);
  const now = Date.now();
  const active = links
    .filter(({ ending, row }) => !ending && row)
    .sort((a, b) => a.row!.expiresAt - b.row!.expiresAt);
  const shown = allowed.includes('share') ? active.slice(0, AT_ONCE) : [];
  const nothing = uploads.length === 0 && shown.length === 0 && !job;
  return (
    <section class="start-block">
      <h2 class="h2">{t('Läuft gerade')}</h2>
      {nothing ? (
        <p class="muted">{t('Keine Uploads und keine aktiven Links.')}</p>
      ) : (
        <ul class="running">
          {uploads.slice(0, AT_ONCE).map((entry) => (
            <UploadRow key={entry.key} entry={entry} />
          ))}
          {uploads.length > AT_ONCE && (
            <li>
              <span class="small">
                {t(
                  'und {0}',
                  count(uploads.length - AT_ONCE, '{0} weiterer Upload', '{0} weitere Uploads'),
                )}
              </span>
            </li>
          )}
          {job && (
            <li>
              <div class="running-line">
                <span class="running-name">{t('Link „{0}“', job.name || t('Ohne Namen'))}</span>
                <span class="small">{Math.floor(job.progress * 100)} %</span>
              </div>
              <Progress label={t('Link hochladen')} value={job.progress} />
            </li>
          )}
          {shown.map(({ share, meta, row }) => (
            <li key={share}>
              <div class="running-line">
                <span class="running-name">{t('Link „{0}“', meta?.name || t('Ohne Namen'))}</span>
                <span class="small">{t('noch {0}', left(row!.expiresAt - now))}</span>
              </div>
            </li>
          ))}
          {shown.length > 0 && active.length > AT_ONCE && (
            <li>
              <span class="small">
                {t(
                  'und {0}',
                  count(active.length - AT_ONCE, '{0} weiterer Link', '{0} weitere Links'),
                )}
              </span>
            </li>
          )}
        </ul>
      )}
    </section>
  );
}

function NewPictures({ tools }: { tools: Tools }) {
  const { gallery } = tools;
  const { photos } = useStore(gallery.library);
  const items = useStore(gallery.collection.items);
  const newest = useMemo(() => {
    const added = (id: string) => items.get(id)?.createdAt ?? 0;
    return [...photos].sort((a, b) => added(b.id) - added(a.id)).slice(0, 4);
  }, [photos]);
  if (newest.length === 0) return null;
  return (
    <section class="start-block">
      <h2 class="h2">{t('Neue Bilder')}</h2>
      <ul class="new-pictures">
        {newest.map((photo) => (
          <li key={photo.id}>
            <AppLink
              tools={tools}
              app="gallery"
              path={`/bild/${photo.id}`}
              aria-label={t('Öffnen: {0}', photo.title)}
            >
              <Thumb gallery={gallery} photo={photo} />
            </AppLink>
          </li>
        ))}
      </ul>
    </section>
  );
}

interface Usage {
  total: number;
  quota: number | null;
  modules: UsageSizes;
}

/** "3,3 von 20 GB", the unit only once if both have the same. */
export function usedText(total: number, quota: number | null): string {
  const used = bytes(total);
  if (quota === null) return used;
  const limit = bytes(quota);
  const unit = limit.slice(limit.indexOf(' '));
  return t('{0} von {1}', used.endsWith(unit) ? used.slice(0, -unit.length) : used, limit);
}

function Storage({ tools }: { tools: Tools }) {
  const [usage, setUsage] = useState<Usage | null>(null);
  const saved = [
    useStore(tools.files.uploads.saved),
    useStore(tools.gallery.uploads.saved),
    useStore(tools.shares.links),
  ];
  useEffect(() => {
    let current = true;
    api.get<Usage>('/account/usage').then(
      (answer) => {
        if (current) setUsage(answer);
      },
      () => {},
    );
    return () => {
      current = false;
    };
  }, saved);
  if (!usage) return null;
  return (
    <section class="start-block">
      <h2 class="h2">{t('Dein Speicher: {0}', usedText(usage.total, usage.quota))}</h2>
      <UsageBar sizes={usage.modules} />
    </section>
  );
}

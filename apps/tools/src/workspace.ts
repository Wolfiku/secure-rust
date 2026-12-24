import { Store, address, navigate, type Router, type Session } from '@sr/client';

export const APPS = ['notes', 'gallery', 'share', 'files'] as const;
export type AppId = (typeof APPS)[number];

export interface Place {
  app: AppId;
  /** As the app itself knows it, without its name in front. */
  path: string;
}

/** What an app shows when it is opened from the main navigation. */
const HOME: Record<AppId, string> = { notes: '/', gallery: '/', share: '/links', files: '/' };

/** What fits next to what. */
const NEIGHBOUR: Record<AppId, AppId> = {
  notes: 'files',
  files: 'notes',
  gallery: 'share',
  share: 'gallery',
};

const PLACE = /^\/?(notes|gallery|share|files)(\/.*)?$/;
const BESIDE = 'neben';

function readPlace(text: string): Place | null {
  const match = PLACE.exec(text);
  if (!match) return null;
  const app = match[1] as AppId;
  const path = match[2] ?? '/';
  if (path === '/') return { app, path: HOME[app] };
  return { app, path: app === 'share' && path === '/neu' ? '/' : path };
}

function writePlace({ app, path }: Place): string {
  if (path === HOME[app]) return app;
  return app + (app === 'share' && path === '/' ? '/neu' : path);
}

/** One or two apps out of an address, none for every other page. */
export function readPlaces(text: string): Place[] {
  const url = new URL(text, 'http://localhost');
  const first = readPlace(url.pathname);
  if (!first) return [];
  const second = readPlace(url.searchParams.get(BESIDE) ?? '');
  return second && second.app !== first.app ? [first, second] : [first];
}

/** Only names of apps and ids of objects, so it needs no escaping. */
export function writePlaces([first, second]: Place[]): string {
  if (!first) return '/';
  return `/${writePlace(first)}${second ? `?${BESIDE}=${writePlace(second)}` : ''}`;
}

/** Which apps are open, which of them is being used, and where each of them is. */
export class Workspace {
  readonly places = new Store<Place[]>([]);
  /** The app the keyboard and the main navigation refer to. */
  readonly active = new Store<AppId | null>(null);
  readonly routers = Object.fromEntries(APPS.map((app) => [app, this.router(app)])) as Record<
    AppId,
    Router
  >;
  readonly inUse = Object.fromEntries(APPS.map((app) => [app, new Store(false)])) as Record<
    AppId,
    Store<boolean>
  >;

  constructor(private session: Session) {
    address.subscribe(() => this.read());
    session.phase.subscribe(() => this.read());
    this.read();
  }

  allows(app: AppId): boolean {
    const phase = this.session.phase.value;
    return !('account' in phase) || phase.account.modules.includes(app);
  }

  private read(): void {
    const next = readPlaces(address.value).filter(({ app }) => this.allows(app));
    const text = writePlaces(next);
    if (text !== writePlaces(this.places.value)) this.places.set(next);
    const { value } = this.active;
    this.activate(next.some(({ app }) => app === value) ? value : (next[0]?.app ?? null));
    for (const app of APPS) {
      this.routers[app].path.set(next.find((place) => place.app === app)?.path ?? '');
    }
  }

  activate(app: AppId | null): void {
    this.active.set(app);
    for (const other of APPS) this.inUse[other].set(other === app);
  }

  private with(app: AppId, path: string): Place[] {
    return this.places.value.map((place) => (place.app === app ? { app, path } : place));
  }

  private router(app: AppId): Router {
    return {
      path: new Store(''),
      navigate: (path, options) => {
        if (this.isOpen(app)) navigate(writePlaces(this.with(app, path)), options);
        else this.open(app, path);
      },
      href: (path) => writePlaces(this.isOpen(app) ? this.with(app, path) : [{ app, path }]),
    };
  }

  isOpen(app: AppId): boolean {
    return this.places.value.some((place) => place.app === app);
  }

  /** Shows an app in place of the one that is being used. One that is open already only becomes
   *  the active one, a second time leads to its first page. */
  open(app: AppId, path?: string): void {
    if (this.isOpen(app)) {
      const again = this.active.value === app;
      this.activate(app);
      if (path !== undefined || again) navigate(writePlaces(this.with(app, path ?? HOME[app])));
      return;
    }
    const place = { app, path: path ?? HOME[app] };
    const { value: places } = this.places;
    const next = places.map((old) => (old.app === this.active.value ? place : old));
    this.active.set(app);
    navigate(writePlaces(next.length > 0 ? next : [place]));
  }

  /** The app that would open next to the only one, or null if there is no other. */
  get neighbour(): AppId | null {
    const [first, second] = this.places.value;
    if (!first || second) return null;
    const wanted = NEIGHBOUR[first.app];
    if (this.allows(wanted)) return wanted;
    return APPS.find((app) => app !== first.app && this.allows(app)) ?? null;
  }

  split(): void {
    const app = this.neighbour;
    if (app) navigate(writePlaces([...this.places.value, { app, path: HOME[app] }]));
  }

  close(app: AppId): void {
    navigate(writePlaces(this.places.value.filter((place) => place.app !== app)));
  }
}

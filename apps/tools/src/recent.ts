import { Collection, Store, newId, type Session } from '@sr/client';
import { APPS, type AppId, type Workspace } from './workspace';

export interface Opened {
  app: AppId;
  id: string;
  at: number;
}

interface RecentMeta {
  v: 1;
  type: 'recent';
  /** Newest first. Only ids, titles come from the apps themselves. */
  items: Opened[];
}

const KEPT = 30;
/** Somebody who leafs through pictures should not cause a request for each of them. */
const PAUSE = 4000;

/** Newest first, each thing once. */
export function merge(...lists: Opened[][]): Opened[] {
  const newest = new Map<string, Opened>();
  for (const item of lists.flat()) {
    const known = newest.get(item.id);
    if (!known || known.at < item.at) newest.set(item.id, item);
  }
  return [...newest.values()].sort((a, b) => b.at - a.at).slice(0, KEPT);
}

const ID = /\/([0-9a-f]{32})(?:\/[a-z]+)?$/;

/** What was opened last, the same on every device and encrypted like everything else. */
export class Recent {
  readonly items = new Store<Opened[]>([]);
  private collection = new Collection<RecentMeta>('tools');
  private timer: ReturnType<typeof setTimeout> | undefined;
  private unsaved = false;

  constructor(
    private session: Session,
    workspace: Workspace,
  ) {
    for (const app of APPS) {
      const { path } = workspace.routers[app];
      path.subscribe(() => {
        const id = ID.exec(path.value)?.[1];
        if (id && this.open) this.note({ app, id, at: Date.now() });
      });
    }
    session.onUnlock(() => void this.load().catch(() => {}));
    session.onBeforeLock(() => this.save());
    session.onLock(() => {
      clearTimeout(this.timer);
      this.unsaved = false;
      this.collection.clear();
      this.items.set([]);
    });
  }

  private get open(): boolean {
    return this.session.phase.value.name === 'open';
  }

  private note(item: Opened): void {
    this.items.set(merge([item], this.items.value));
    this.unsaved = true;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.save(), PAUSE);
  }

  private stored() {
    // Two devices may both have created the list, the lowest id wins on both.
    return [...this.collection.items.value.values()]
      .filter(({ value }) => value?.type === 'recent')
      .sort((a, b) => (a.id < b.id ? -1 : 1))[0];
  }

  private async load(): Promise<void> {
    await this.collection.sync();
    if (this.open) this.items.set(merge(this.items.value, this.stored()?.value?.items ?? []));
  }

  /** Never throws. A lost entry is not worth a message. */
  private async save(): Promise<void> {
    clearTimeout(this.timer);
    if (!this.unsaved) return;
    this.unsaved = false;
    try {
      await this.load();
      const { value: items } = this.items;
      const known = this.stored();
      if (known) {
        await this.collection.change([known.id], (value) => ({
          ...value,
          items: merge(items, value.items),
        }));
      } else await this.collection.create(newId(), { v: 1, type: 'recent', items }, 'aux');
    } catch {
      this.unsaved = true;
    }
  }
}

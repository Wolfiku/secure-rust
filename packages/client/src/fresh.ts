import type { App } from '@sr/crypto';
import { messageFor } from './messages';
import type { Session } from './session';
import { Store } from './store';

/** Keeps the content of one app in step with the server while it is unlocked and visible. */
export class Fresh {
  readonly problem = new Store<string | null>(null);

  constructor(
    private session: Session,
    private app: App,
    private sync: () => Promise<void>,
  ) {
    session.onLock(() => this.problem.set(null));
    addEventListener('online', () => void this.refresh());
    document.addEventListener('visibilitychange', () => void this.refresh());
    setInterval(() => void this.refresh(), 30_000);
  }

  get usable(): boolean {
    const phase = this.session.phase.value;
    return phase.name === 'open' && phase.account.modules.includes(this.app);
  }

  async refresh(): Promise<void> {
    if (!this.usable || document.visibilityState === 'hidden') return;
    try {
      await this.sync();
      this.problem.set(null);
    } catch (error) {
      if (this.usable) this.problem.set(messageFor(error));
    }
  }
}

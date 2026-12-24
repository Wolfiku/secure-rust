import type { ModuleInfo } from '@sr/shell';
import { Logo } from '@sr/ui';
import './login.css';

/** One keyhole for all apps. */
export const LoginArt = ({ modules }: { modules: ModuleInfo[] }) => (
  <div class="keyring" aria-hidden="true">
    <div class="keyhole">
      <svg viewBox="0 0 100 230">
        <path d="M50 0a50 50 0 0 1 24 94l20 136H6L26 94A50 50 0 0 1 50 0z" />
      </svg>
    </div>
    <ul>
      {modules.map(({ id, name, about }) => (
        <li key={id}>
          <Logo name={id} size={40} />
          <span>
            <strong>{name}</strong>
            <span>{about}</span>
          </span>
        </li>
      ))}
    </ul>
  </div>
);

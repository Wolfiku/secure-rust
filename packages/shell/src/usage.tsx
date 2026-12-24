import { bytes } from '@sr/client';
import { useShell } from './app';

export type UsageSizes = Record<string, number>;

/** From dark to light, so that neighbours differ without their colours. */
const ORDER = ['files', 'gallery', 'share', 'notes'];

/** How the storage is divided among the apps. */
export function UsageBar({ sizes }: { sizes: UsageSizes }) {
  const { app } = useShell();
  const parts = [...app.modules]
    .sort((a, b) => ORDER.indexOf(a.id) - ORDER.indexOf(b.id))
    .map(({ id, name }) => ({ id, name, size: sizes[id] ?? 0 }));
  return (
    <div class="usage">
      <div class="usage-bar" aria-hidden="true">
        {parts.map(({ id, size }) => (
          <span key={id} class={`usage-${id}`} style={{ flexGrow: size }} />
        ))}
      </div>
      <ul class="usage-legend">
        {parts.map(({ id, name, size }) => (
          <li key={id}>
            <span class={`usage-${id}`} />
            <span>{name}</span>
            <span class="muted">{bytes(size)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

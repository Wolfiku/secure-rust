const SQUARES = 'M1 1h12.5v12.5H1zM14.5 1H27v12.5H14.5zM1 14.5h12.5V27H1zM14.5 14.5H27V27H14.5z';

/** Outlines with their keyholes cut out, drawn on a 28 grid. */
const LOGOS = {
  start: SQUARES,
  tools: SQUARES,
  notes: 'M3 2h16l6 6v18H3zM12.4 15.27A3.2 3.2 0 1 1 15.6 15.27L16.6 20.9H11.4z',
  gallery: 'M1 4h26v20H1zM12.4 14.27A3.2 3.2 0 1 1 15.6 14.27L16.6 19.9H11.4z',
  share: 'M1 4h17l9 10-9 10H1zM10.4 14.27A3.2 3.2 0 1 1 13.6 14.27L14.6 19.9H9.4z',
  files: 'M1 4h10l3 4h13v16H1zM12.4 16.27A3.2 3.2 0 1 1 15.6 16.27L16.6 21.9H11.4z',
} as const;

export type LogoName = keyof typeof LOGOS;

export const Logo = ({ name, size = 24 }: { name: LogoName; size?: number }) => (
  <svg class="logo" width={size} height={size} viewBox="0 0 28 28" aria-hidden="true">
    <path fill-rule="evenodd" d={LOGOS[name]} />
    {/* Lies across the gaps between the squares, so it cannot be cut out of them. */}
    {name === 'tools' && (
      <path class="logo-hole" d="M10 12a4 4 0 1 0 8 0 4 4 0 1 0-8 0zM12.2 13h3.6l1.5 8.5h-6.6z" />
    )}
  </svg>
);

/** Line icons from the designs, drawn on a 24 grid. */
const PATHS = {
  note: 'M5 3h10l4 4v14H5zM9 12h6M9 16h6',
  account: 'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8M4 21c1-4 4-6 8-6s7 2 8 6',
  manage: 'M4 4h16v7H4zM4 13h16v7H4zM8 7.5h.01M8 16.5h.01',
  lock: 'M6 11h12a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1M8 11V7a4 4 0 0 1 8 0v4',
  search: 'M11 5a6 6 0 1 0 0 12 6 6 0 0 0 0-12M20 20l-4.5-4.5',
  plus: 'M12 5v14M5 12h14',
  back: 'M15 5l-7 7 7 7',
  trash: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13',
  pin: 'M9 4h6l-1 6 3 4H7l3-4zM12 14v6',
  image: 'M3 5h18v14H3zM3 16l5-5 4 4 3-3 6 5M15.5 9h.01',
  album: 'M7 4h13v13H7zM4 8v12h12',
  upload: 'M12 16V5M7 9l5-5 5 5M4 20h16',
  download: 'M12 4v11M7 11l5 5 5-5M4 20h16',
  close: 'M6 6l12 12M18 6L6 18',
  check: 'M5 12l5 5 9-10',
  rotate: 'M19 12a7 7 0 1 1-2-5l2 2M19 4v5h-5',
  heart:
    'M12 20C5 15 3 12 3 8.8 3 6 5 4.5 7.5 4.5c2 0 3.5 1 4.5 2.7 1-1.7 2.5-2.7 4.5-2.7C19 4.5 21 6 21 8.8 21 12 19 15 12 20z',
  edit: 'M4 20l1-4L16 5l3 3L8 19z',
  next: 'M9 5l7 7-7 7',
  send: 'M4 12L20 4l-5 16-4-7zM11 13l9-9',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1.5 1.5M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.5-1.5',
  file: 'M6 3h8l4 4v14H6zM14 3v4h4',
  folder: 'M3 5h7l2 3h9v11H3z',
  newFolder: 'M3 5h7l2 3h9v11H3zM12 11v5M9.5 13.5h5',
  move: 'M3 5h7l2 3h9v11H3zM8 13.5h7M12.5 11l2.5 2.5-2.5 2.5',
  blocks: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  split: 'M3 4h18v16H3zM12 4v16',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({
  name,
  size = 20,
  label,
  filled,
}: {
  name: IconName;
  size?: number;
  /** Only for icons that carry meaning on their own. */
  label?: string;
  filled?: boolean;
}) {
  return (
    <svg
      class={filled ? 'icon filled' : 'icon'}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
    >
      <path d={PATHS[name]} />
    </svg>
  );
}

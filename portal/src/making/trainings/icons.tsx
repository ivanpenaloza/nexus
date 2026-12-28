/** Drawings of the editor, by name. Their words are beside them or in the name of the button. */
const DRAWN = {
  play: 'M7 4.5v15l12-7.5Z',
  stop: 'M6 6h12v12H6Z',
  code: 'M8 7l-5 5 5 5M16 7l5 5-5 5',
  file: 'M6 3h8l4 4v14H6ZM14 3v4h4',
  'new-file': 'M6 3h8l4 4v14H6ZM14 3v4h4M12 11v6M9 14h6',
  folder: 'M3 6h6l2 2h10v11H3Z',
  'new-folder': 'M3 6h6l2 2h10v11H3ZM12 11v5M9.5 13.5h5',
  rename: 'M4 20l1-4L16 5l3 3L8 19ZM14 7l3 3',
  remove: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5',
  open: 'M6 9l6 6 6-6',
  shut: 'M9 6l6 6-6 6',
  chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  tag: 'M20 12l-8 8-9-9V3h8ZM7.5 7.5h.01',
  fold: 'M13 5l7 7-7 7M4 5l7 7-7 7',
  unfold: 'M11 5l-7 7 7 7M20 5l-7 7 7 7',
  close: 'M6 6l12 12M18 6L6 18',
  check: 'M5 12.5l4.5 4.5L19 7.5',
} as const;

export type IconName = keyof typeof DRAWN;

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      style={{ flex: 'none', display: 'block' }}
    >
      <path d={DRAWN[name]} />
    </svg>
  );
}

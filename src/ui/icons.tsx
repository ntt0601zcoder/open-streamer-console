import type { CSSProperties, ReactNode } from 'react';

/**
 * The console's icons (R-CN14 as amended 2026-12-14: no icon package).
 * TABLER holds paths copied from Tabler Icons 3.54.0 (MIT; its licence is
 * src/assets/licenses/tabler-icons/LICENSE.txt), drawn on a 24 px grid.
 * PATHS holds the console's own, drawn on a 20 px grid, until Task 3
 * replaces them. Each is drawn in currentColor and is decoration only: the
 * control that holds one always has a text name, so every icon is
 * aria-hidden.
 */
const TABLER = {
  'chevron-down': <path d="M6 9l6 6l6 -6" />,
  sun: (
    <>
      <path d="M8 12a4 4 0 1 0 8 0a4 4 0 1 0 -8 0" />
      <path d="M3 12h1m8 -9v1m8 8h1m-9 8v1m-6.4 -15.4l.7 .7m12.1 -.7l-.7 .7m0 11.4l.7 .7m-12.1 -.7l-.7 .7" />
    </>
  ),
  moon: <path d="M12 3c.132 0 .263 0 .393 0a7.5 7.5 0 0 0 7.92 12.446a9 9 0 1 1 -8.313 -12.454l0 .008" />,
  // layout-dashboard
  dashboard: (
    <>
      <path d="M5 4h4a1 1 0 0 1 1 1v6a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1v-6a1 1 0 0 1 1 -1" />
      <path d="M5 16h4a1 1 0 0 1 1 1v2a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1v-2a1 1 0 0 1 1 -1" />
      <path d="M15 12h4a1 1 0 0 1 1 1v6a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1v-6a1 1 0 0 1 1 -1" />
      <path d="M15 4h4a1 1 0 0 1 1 1v2a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1v-2a1 1 0 0 1 1 -1" />
    </>
  ),
  // activity
  live: <path d="M3 12h4l3 8l4 -16l3 8h4" />,
  // books
  library: (
    <>
      <path d="M5 5a1 1 0 0 1 1 -1h2a1 1 0 0 1 1 1v14a1 1 0 0 1 -1 1h-2a1 1 0 0 1 -1 -1l0 -14" />
      <path d="M9 5a1 1 0 0 1 1 -1h2a1 1 0 0 1 1 1v14a1 1 0 0 1 -1 1h-2a1 1 0 0 1 -1 -1l0 -14" />
      <path d="M5 8h4" />
      <path d="M9 16h4" />
      <path d="M13.803 4.56l2.184 -.53c.562 -.135 1.133 .19 1.282 .732l3.695 13.418a1.02 1.02 0 0 1 -.634 1.219l-.133 .041l-2.184 .53c-.562 .135 -1.133 -.19 -1.282 -.732l-3.695 -13.418a1.02 1.02 0 0 1 .634 -1.219l.133 -.041" />
      <path d="M14 9l4 -1" />
      <path d="M16 16l3.923 -.98" />
    </>
  ),
  // shield-lock
  admin: (
    <>
      <path d="M12 3a12 12 0 0 0 8.5 3a12 12 0 0 1 -8.5 15a12 12 0 0 1 -8.5 -15a12 12 0 0 0 8.5 -3" />
      <path d="M11 11a1 1 0 1 0 2 0a1 1 0 1 0 -2 0" />
      <path d="M12 12l0 2.5" />
    </>
  ),
  // users-group
  users: (
    <>
      <path d="M10 13a2 2 0 1 0 4 0a2 2 0 0 0 -4 0" />
      <path d="M8 21v-1a2 2 0 0 1 2 -2h4a2 2 0 0 1 2 2v1" />
      <path d="M15 5a2 2 0 1 0 4 0a2 2 0 0 0 -4 0" />
      <path d="M17 10h2a2 2 0 0 1 2 2v1" />
      <path d="M5 5a2 2 0 1 0 4 0a2 2 0 0 0 -4 0" />
      <path d="M3 13v-1a2 2 0 0 1 2 -2h2" />
    </>
  ),
} satisfies Record<string, ReactNode>;

const PATHS = {
  // A rundown: lines of a running order with a lamp on the first.
  rundown: (
    <>
      <circle cx="5" cy="5.5" r="2" fill="currentColor" stroke="none" />
      <path d="M9 5.5h8M3 10h14M3 14.5h14" />
    </>
  ),
  // Streams: a signal leaving a source.
  streams: (
    <>
      <circle cx="5" cy="10" r="1.75" fill="currentColor" stroke="none" />
      <path d="M9 6.5a5 5 0 0 1 0 7M12 4a8.5 8.5 0 0 1 0 12M15 2a12 12 0 0 1 0 16" />
    </>
  ),
  // Sessions: two viewers.
  sessions: (
    <>
      <circle cx="7" cy="7" r="2.5" />
      <path d="M2.5 16c0-2.5 2-4.5 4.5-4.5s4.5 2 4.5 4.5" />
      <circle cx="14" cy="7.5" r="2" />
      <path d="M13 11.6c2.4-.4 4.5 1.5 4.5 4.4" />
    </>
  ),
  // Tokens: a key.
  tokens: (
    <>
      <circle cx="6.5" cy="10" r="3.5" />
      <path d="M10 10h7.5M14.5 10v3M17 10v2.5" />
    </>
  ),
  // Assets: a picture.
  assets: (
    <>
      <rect x="2.5" y="4" width="15" height="12" rx="1" />
      <path d="M2.5 13.5l4-4 3.5 3.5 2.5-2.5 5 5" />
      <circle cx="13" cy="7.5" r="1.25" />
    </>
  ),
  // VOD: a strip of film.
  vod: (
    <>
      <rect x="3" y="3" width="14" height="14" rx="1" />
      <path d="M6.5 3v14M13.5 3v14M3 7h3.5M3 13h3.5M13.5 7H17M13.5 13H17" />
    </>
  ),
  // Config: sliders.
  config: (
    <>
      <path d="M3 5.5h14M3 10h14M3 14.5h14" />
      <rect x="11" y="3.75" width="2.5" height="3.5" rx=".5" fill="currentColor" />
      <rect x="5.5" y="8.25" width="2.5" height="3.5" rx=".5" fill="currentColor" />
      <rect x="12.5" y="12.75" width="2.5" height="3.5" rx=".5" fill="currentColor" />
    </>
  ),
  // Events: a pulse.
  events: <path d="M2 10h4l2-5 4 10 2-5h4" />,
  // Webhooks: an outgoing arrow from a box.
  webhooks: (
    <>
      <path d="M9 4H4v12h12v-5" />
      <path d="M11 3h6v6M17 3l-8 8" />
    </>
  ),
  // Metrics: bars.
  metrics: <path d="M4 16V11M8 16V6M12 16V9M16 16V3M2.5 16.5h15" />,
  settings: (
    <>
      <circle cx="10" cy="10" r="2.5" />
      <path d="M10 2.5v2.5M10 15v2.5M2.5 10H5M15 10h2.5M4.7 4.7l1.8 1.8M13.5 13.5l1.8 1.8M4.7 15.3l1.8-1.8M13.5 6.5l1.8-1.8" />
    </>
  ),
  menu: <path d="M3 5.5h14M3 10h14M3 14.5h14" />,
  close: <path d="M5 5l10 10M15 5L5 15" />,
  copy: (
    <>
      <rect x="7" y="7" width="10" height="10" rx="1" />
      <path d="M13 7V3H3v10h4" />
    </>
  ),
  check: <path d="M4 10.5l4 4 8-9" />,
  warn: (
    <>
      <path d="M10 2.5l8 14.5H2z" />
      <path d="M10 8v4" />
      <circle cx="10" cy="14.5" r=".9" fill="currentColor" stroke="none" />
    </>
  ),
  info: (
    <>
      <circle cx="10" cy="10" r="7.5" />
      <path d="M10 9v5" />
      <circle cx="10" cy="6.25" r=".9" fill="currentColor" stroke="none" />
    </>
  ),
  plus: <path d="M10 4v12M4 10h12" />,
  signout: (
    <>
      <path d="M8 3H3.5v14H8" />
      <path d="M12 6l4 4-4 4M16 10H7.5" />
    </>
  ),
  switch: (
    <>
      <path d="M3 7h12M12 4l3 3-3 3" />
      <path d="M17 13H5M8 10l-3 3 3 3" />
    </>
  ),
  'sort-up': <path d="M6 12l4-5 4 5z" fill="currentColor" stroke="none" />,
  'sort-down': <path d="M6 8l4 5 4-5z" fill="currentColor" stroke="none" />,
  'sort-both': (
    <>
      <path d="M7 8.5l3-3.5 3 3.5z" fill="currentColor" stroke="none" />
      <path d="M7 11.5l3 3.5 3-3.5z" fill="currentColor" stroke="none" />
    </>
  ),
} satisfies Record<string, ReactNode>;

const ALL = { ...PATHS, ...TABLER };

export type IconName = keyof typeof ALL;
export const ICON_NAMES = Object.keys(ALL) as IconName[];

/**
 * An icon. Tabler's .icon sizes it through --tblr-icon-size (1.25rem by
 * default, and from the button's, badge's or avatar's own size inside one),
 * so size, in px, is for the places outside those only.
 */
export function Icon({ name, size }: { name: IconName; size?: number }) {
  const style = size === undefined ? undefined : ({ '--tblr-icon-size': `${size}px` } as CSSProperties);
  return (
    <svg
      className="icon"
      viewBox={name in TABLER ? '0 0 24 24' : '0 0 20 20'}
      style={style}
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {ALL[name]}
    </svg>
  );
}

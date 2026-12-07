import type { ReactNode } from 'react';

/**
 * The console's icons: our own small SVGs (R-CN14: no icon library). Each
 * is drawn on a 20 px grid in currentColor and is decoration only: the
 * control that holds one always has a text name, so every icon is
 * aria-hidden.
 */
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

export type IconName = keyof typeof PATHS;
export const ICON_NAMES = Object.keys(PATHS) as IconName[];

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return (
    <svg
      className="icon"
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {PATHS[name]}
    </svg>
  );
}

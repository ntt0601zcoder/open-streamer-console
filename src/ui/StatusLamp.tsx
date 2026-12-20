import type { ReactNode } from 'react';

/**
 * A tally lamp (R-CN15): every state is a shape, a colour and a word,
 * never colour alone. Lamps never blink. Drawn as a Tabler badge: the
 * tone's colour on a 12 % tint of itself.
 */
export const LAMP_STATES = ['running', 'starting', 'backoff', 'no_input', 'stopped', 'disabled'] as const;
export type LampState = (typeof LAMP_STATES)[number];

const LAMPS: Record<LampState, { shape: string; tone: string; word: string; draw: ReactNode }> = {
  running: {
    shape: 'filled-circle',
    tone: 'program',
    word: 'running',
    draw: <circle cx="6" cy="6" r="5" fill="currentColor" />,
  },
  starting: {
    shape: 'half-circle',
    tone: 'standby',
    word: 'starting',
    draw: (
      <>
        <circle cx="6" cy="6" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <path d="M6 1.5a4.5 4.5 0 0 0 0 9z" fill="currentColor" />
      </>
    ),
  },
  backoff: {
    shape: 'ring',
    tone: 'standby',
    word: 'backoff',
    draw: <circle cx="6" cy="6" r="4.25" fill="none" stroke="currentColor" strokeWidth="2" />,
  },
  // A ring like backoff, so the two share a family; the cross keeps the
  // shapes distinct for anyone who cannot tell amber from red.
  no_input: {
    shape: 'ring-cross',
    tone: 'tally',
    word: 'no input',
    draw: (
      <>
        <circle cx="6" cy="6" r="4.25" fill="none" stroke="currentColor" strokeWidth="2" />
        <path d="M4 4l4 4M8 4l-4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </>
    ),
  },
  stopped: {
    shape: 'square',
    tone: 'off',
    word: 'stopped',
    draw: <rect x="1.5" y="1.5" width="9" height="9" rx="1" fill="currentColor" />,
  },
  disabled: {
    shape: 'dash',
    tone: 'muted',
    word: 'disabled',
    draw: <rect x="1" y="5" width="10" height="2" rx="1" fill="currentColor" />,
  },
};

export function StatusLamp({ state }: { state: LampState }) {
  const l = LAMPS[state];
  return (
    <span className="lamp badge" data-tone={l.tone}>
      <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" focusable="false" data-shape={l.shape}>
        {l.draw}
      </svg>
      <span className="lamp-word">{l.word}</span>
    </span>
  );
}

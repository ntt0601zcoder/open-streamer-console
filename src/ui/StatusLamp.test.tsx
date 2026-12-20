import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { LAMP_STATES, StatusLamp } from './StatusLamp';

describe('StatusLamp', () => {
  it('distinct shape per state, word visible, never colour alone', () => {
    const shapes = new Set<string>();
    const words = new Set<string>();
    for (const state of LAMP_STATES) {
      const { container, unmount } = render(<StatusLamp state={state} />);
      const lamp = container.querySelector('.lamp');
      expect(lamp).not.toBeNull();
      const svg = container.querySelector('svg');
      expect(svg).toHaveAttribute('aria-hidden', 'true');
      const shape = svg?.getAttribute('data-shape') ?? '';
      expect(shape).not.toBe('');
      // The word is real, visible text, not a title or an aria-label.
      const word = lamp?.textContent ?? '';
      expect(word.trim()).not.toBe('');
      expect(lamp?.querySelector('.visually-hidden')).toBeNull();
      // The shape is drawn, not only filled: the SVG carries geometry.
      expect(svg?.children.length).toBeGreaterThan(0);
      shapes.add(shape);
      words.add(word);
      unmount();
    }
    expect(shapes.size).toBe(LAMP_STATES.length);
    expect(words.size).toBe(LAMP_STATES.length);
  });

  it('uses R-CN15 shapes and colours, and readable words', () => {
    const expected = {
      running: ['filled-circle', 'program', 'running'],
      starting: ['half-circle', 'standby', 'starting'],
      backoff: ['ring', 'standby', 'backoff'],
      no_input: ['ring-cross', 'tally', 'no input'],
      stopped: ['square', 'off', 'stopped'],
      disabled: ['dash', 'muted', 'disabled'],
    } as const;
    for (const [state, [shape, tone, word]] of Object.entries(expected)) {
      const { container, unmount } = render(<StatusLamp state={state as keyof typeof expected} />);
      expect(container.querySelector('svg')).toHaveAttribute('data-shape', shape);
      expect(container.querySelector('.lamp')).toHaveAttribute('data-tone', tone);
      expect(screen.getByText(word)).toBeInTheDocument();
      unmount();
    }
  });

  it('a badge that keeps its shape and tone', () => {
    const { container } = render(<StatusLamp state="no_input" />);
    const lamp = container.querySelector('span.lamp');
    expect(lamp).toHaveClass('lamp', 'badge');
    expect(lamp).toHaveAttribute('data-tone', 'tally');
    expect(lamp?.querySelector('svg')).toHaveAttribute('data-shape', 'ring-cross');
    expect(lamp).toHaveTextContent('no input');
  });
});

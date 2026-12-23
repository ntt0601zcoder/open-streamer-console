import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { status } from '../../test/streams';
import { formatDateTime } from '../../ui/format';
import { HealthBadge } from './HealthBadge';
import { InputDots } from './InputDots';
import { LastError } from './LastError';
import { PushStates } from './PushStates';

const NOW = new Date('2026-12-07T08:05:00Z');
const THREE = ['rtmp://u:pw@one.example/live/a', 'rtsp://two.example/b', 'srt://three.example:9000'];

describe('HealthBadge', () => {
  it('HealthBadge: the word, the icon and the reasons for a screen reader', () => {
    const { container, rerender } = render(
      <HealthBadge
        health={{ label: 'exhausted', reasons: ['Every input failed since the stream last had one in use.'] }}
      />,
    );
    const badge = container.querySelector('.badge') as HTMLElement;
    expect(badge).toHaveClass('bg-red-lt');
    expect(badge.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    expect(badge).toHaveTextContent(/^Exhausted/);
    expect(badge.querySelector('.visually-hidden')).toHaveTextContent(
      'Every input failed since the stream last had one in use.',
    );
    // The reasons and the derivation's limits in title.
    expect(badge.getAttribute('title')).toContain('Every input failed since the stream last had one in use.');
    expect(badge.getAttribute('title')).toContain('missed');

    rerender(
      <HealthBadge
        health={{
          label: 'degraded',
          reasons: ['On input 2, a backup: input 1 is not in use.', 'NVENC fell back to the software encoder 2 times.'],
        }}
      />,
    );
    const deg = container.querySelector('.badge') as HTMLElement;
    expect(deg).toHaveClass('bg-yellow-lt');
    expect(deg).toHaveTextContent(/^Degraded/);
    expect(deg.querySelector('.visually-hidden')).toHaveTextContent(
      'On input 2, a backup: input 1 is not in use. NVENC fell back to the software encoder 2 times.',
    );
  });

  it('no label: nothing', () => {
    const { container } = render(<HealthBadge health={{ label: null, reasons: [] }} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('LastError', () => {
  const st = status('cam1', {
    last_error: 'input 0: dial http://h.example/a.m3u8?token=abc failed',
    last_error_at: '2026-12-07T08:00:00Z',
  });

  it('LastError: the part badge "Input 1", the redacted text (a fixture token=abc reads token=xxxxx), "5 min ago" with the exact time in title', () => {
    const { container } = render(<LastError status={st} now={NOW} />);
    expect(within(container).getByText('Input 1')).toHaveClass('badge', 'os-chip');
    expect(container).toHaveTextContent('dial http://h.example/a.m3u8?token=xxxxx failed');
    const time = within(container).getByText('5 min ago');
    expect(time.tagName).toBe('TIME');
    expect(time).toHaveAttribute('datetime', '2026-12-07T08:00:00Z');
    expect(time).toHaveAttribute('title', formatDateTime('2026-12-07T08:00:00Z'));
    expect(container.innerHTML).not.toContain('abc');
  });

  it('compact: one truncated line with the full text in title', () => {
    const { container } = render(<LastError status={st} now={NOW} compact />);
    const text = container.querySelector('.text-truncate') as HTMLElement;
    expect(text).toHaveAttribute('title', 'dial http://h.example/a.m3u8?token=xxxxx failed');
    expect(container).toHaveTextContent('5 min ago');
  });

  it('a text with no part shows whole, with no badge', () => {
    const { container } = render(<LastError status={status('cam1', { last_error: 'odd failure' })} now={NOW} />);
    expect(container).toHaveTextContent('odd failure');
    expect(container.querySelector('.os-chip')).toBeNull();
  });

  it('no error: "No error", or nothing when compact', () => {
    const { container, rerender } = render(<LastError status={status('cam1')} now={NOW} />);
    expect(container).toHaveTextContent('No error');
    rerender(<LastError status={status('cam1')} now={NOW} compact />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('InputDots', () => {
  it('InputDots: "Input 2 of 3 · 4 switches"; with none in use and two seen failing, "No input in use · 2 of 3 failed", and those dots marked', () => {
    const { container, rerender } = render(
      <InputDots status={status('cam1', { inputs: THREE, active_input: 1, input_switches: 4 })} failed={[]} />,
    );
    expect(screen.getByRole('img', { name: 'Input 2 of 3 · 4 switches' })).toBeInTheDocument();
    expect(container).toHaveTextContent('Input 2 of 3 · 4 switches');
    const dots = () => [...container.querySelectorAll('.input-dot')];
    expect(dots().map((d) => d.getAttribute('data-active'))).toEqual(['false', 'true', 'false']);
    expect(dots()[0]).toHaveAttribute('title', 'Input 1: rtmp://xxxxx@one.example/live/a');
    expect(container.innerHTML).not.toContain('pw@');

    rerender(
      <InputDots
        status={status('cam1', { inputs: THREE, active_input: -1, state: 'no_input', input_switches: 4 })}
        failed={[0, 2]}
      />,
    );
    expect(screen.getByRole('img', { name: 'No input in use · 2 of 3 failed' })).toBeInTheDocument();
    expect(container).toHaveTextContent('No input in use · 2 of 3 failed');
    expect(dots().map((d) => d.hasAttribute('data-failed'))).toEqual([true, false, true]);
    expect(dots()[2]).toHaveAttribute('title', 'Input 3: srt://three.example:9000, failed');
  });

  it('one switch is singular; no inputs says so', () => {
    const { container, rerender } = render(
      <InputDots status={status('cam1', { input_switches: 1 })} failed={[]} compact />,
    );
    expect(container).toHaveTextContent('Input 1 of 1 · 1 switch');
    rerender(<InputDots status={status('cam1', { inputs: [], active_input: -1 })} failed={[]} compact />);
    expect(container).toHaveTextContent('No inputs');
  });
});

describe('PushStates', () => {
  const st = status('cam1', {
    pushes: [
      { id: 'a1', target: 'rtmp://yt.example/live/xxxxx', state: 'connected', connects: 2, failures: 0 },
      {
        id: 'b2',
        target: 'rtmp://tw.example/app/key=k9',
        state: 'backoff',
        connects: 1,
        failures: 3,
        last_error: 'dial rtmp://tw.example/app?key=zz9 refused',
      },
    ],
  });

  it('PushStates compact: "Push 1: connected" and "Push 2: backoff · 3 failures", the target redacted in title and in hidden text', () => {
    const { container } = render(<PushStates status={st} compact />);
    const chips = [...container.querySelectorAll('.badge.os-chip')] as HTMLElement[];
    expect(chips).toHaveLength(2);
    const visible = (c: HTMLElement) => c.querySelector('.push-word')?.textContent;
    expect(visible(chips[0] as HTMLElement)).toBe('Push 1: connected');
    expect(visible(chips[1] as HTMLElement)).toBe('Push 2: backoff · 3 failures');
    const title = chips[1]?.getAttribute('title') ?? '';
    expect(title).toContain('rtmp://tw.example/app/key=xxxxx');
    expect(title).toContain('1 connect');
    expect(title).toContain('3 failures');
    expect(title).toContain('dial rtmp://tw.example/app?key=xxxxx refused');
    const hidden = chips[1]?.querySelector('.visually-hidden')?.textContent ?? '';
    expect(hidden).toContain('rtmp://tw.example/app/key=xxxxx');
    expect(hidden).toContain('dial rtmp://tw.example/app?key=xxxxx refused');
    expect(container.innerHTML).not.toContain('zz9');
    expect(container.innerHTML).not.toContain('k9');
  });

  it('full: target, state, connects, failures and the last error, one line per push', () => {
    const { container } = render(<PushStates status={st} />);
    const items = [...container.querySelectorAll('li')];
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('rtmp://yt.example/live/xxxxx · connected · 2 connects · 0 failures');
    expect(items[1]).toHaveTextContent('rtmp://tw.example/app/key=xxxxx · backoff · 1 connect · 3 failures');
    expect(items[1]).toHaveTextContent('dial rtmp://tw.example/app?key=xxxxx refused');
  });

  it('a target with a name is called by it; one switched off says so, with no counts', () => {
    const off = { id: 'c3', target: 'rtmp://yt.example/live/xxxxx', state: 'disabled', connects: 0, failures: 0 };
    const { container } = render(
      <PushStates status={status('cam1', { pushes: [{ ...off, name: 'YouTube token=abc' }, off] })} compact />,
    );
    const chips = [...container.querySelectorAll('.push-chip')] as HTMLElement[];
    expect(chips.map((c) => c.querySelector('.push-word')?.textContent)).toEqual([
      'YouTube token=xxxxx: switched off',
      'Push 2: switched off',
    ]);
    expect(chips[0]).toHaveAttribute('title', 'rtmp://yt.example/live/xxxxx · switched off');
  });

  it('no pushes: nothing', () => {
    const { container } = render(<PushStates status={status('cam1')} compact />);
    expect(container).toBeEmptyDOMElement();
  });
});

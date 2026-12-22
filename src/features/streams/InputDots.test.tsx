import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { status } from '../../test/streams';
import { inputStat, statsStatus } from '../../test/v201';
import { dotTitle, InputDots, inputWords } from './InputDots';

const NOW = new Date('2026-12-20T10:00:00Z');
const ago = (min: number) => new Date(NOW.getTime() - min * 60_000).toISOString();
const INPUTS = ['rtmp://u:secret@src.example/live/cam1', 'srt://b.example:9000?passphrase=hunter2'];

const dots = (c: HTMLElement) => [...c.querySelectorAll<HTMLElement>('.input-dot')];

describe('dotTitle', () => {
  it("a dot's title tells v1's details", () => {
    const st = statsStatus('cam1', { inputs: INPUTS });
    expect(dotTitle(st, 0, [], NOW).split('\n')).toEqual([
      'Input 1 (in use)',
      'Active · 4.5 Mbit/s',
      'rtmp://xxxxx@src.example/live/cam1',
      'No recent errors',
    ]);
    const lossy = statsStatus('cam1', {
      inputs: INPUTS,
      input_stats: [
        inputStat(0, {
          state: 'active',
          bitrate_kbps: 4500,
          packet_loss: { lost: 15, received: 12480 },
          errors: [
            { at: ago(5), message: 'dial rtmp://u:secret@h/app refused' },
            { at: ago(3), message: 'eof' },
          ],
        }),
        inputStat(1),
      ],
    });
    const lines = dotTitle(lossy, 0, [], NOW).split('\n');
    expect(lines).toEqual([
      'Input 1 (in use)',
      'Active · 4.5 Mbit/s',
      'rtmp://xxxxx@src.example/live/cam1',
      '0.12 % lost (15 of 12,495)',
      'Recent errors:',
      '5 min ago: dial rtmp://xxxxx@h/app refused',
      '3 min ago: eof',
    ]);
    // An input not open has no rate; a pinned one says so.
    const pinned = statsStatus('cam1', { inputs: INPUTS, pinned_input: 1 });
    expect(dotTitle(pinned, 1, [], NOW).split('\n').slice(0, 2)).toEqual(['Input 2 (pinned)', 'Idle']);
    expect(dotTitle(pinned, 1, [], NOW)).not.toMatch(/secret|hunter2/);
  });
});

describe('InputDots', () => {
  it('each dot carries its state', () => {
    const states = ['active', 'standby', 'opening', 'backoff', 'idle'] as const;
    const st = statsStatus('cam1', {
      inputs: states.map((s) => `rtmp://h/${s}`),
      input_stats: states.map((state, i) => inputStat(i, { state })),
    });
    const { container } = render(<InputDots status={st} failed={[]} />);
    expect(dots(container).map((d) => d.dataset.state)).toEqual([...states]);
    expect(dots(container).map((d) => d.hasAttribute('data-failed'))).toEqual([false, false, false, true, false]);
    expect(dots(container)[0]?.title).toMatch(/^Input 1 \(in use\)\nActive/);
  });

  it('with statistics the words count the retrying inputs, as the dots draw them', () => {
    const st = statsStatus('cam1', {
      inputs: ['rtmp://a', 'rtmp://b', 'rtmp://c'],
      active_input: -1,
      input_stats: [inputStat(0, { state: 'backoff' }), inputStat(1, { state: 'backoff' }), inputStat(2)],
    });
    const { container } = render(<InputDots status={st} failed={[]} />);
    expect(dots(container).filter((d) => d.hasAttribute('data-failed'))).toHaveLength(2);
    expect(container.querySelector('.input-words')).toHaveTextContent('No input in use · 2 of 3 failed');
    // An older server's status has the memory only (health.ts).
    expect(inputWords(status('cam1', { inputs: ['a', 'b', 'c'], active_input: -1 }), [2, 9])).toBe(
      'No input in use · 1 of 3 failed',
    );
  });

  it('an idle input that failed is drawn as failed, with the reason', () => {
    const at = new Date(Date.now() - 3 * 60_000).toISOString();
    const st = statsStatus('cam1', {
      inputs: INPUTS,
      input_stats: [
        inputStat(0, { state: 'active', bitrate_kbps: 4500 }),
        inputStat(1, { errors: [{ at, message: 'dial srt://b.example:9000?passphrase=hunter2: timeout' }] }),
      ],
    });
    const { container, rerender } = render(<InputDots status={st} failed={[1]} />);
    const second = () => dots(container)[1] as HTMLElement;
    expect(second()).toHaveAttribute('data-failed');
    expect(second().title.split('\n')).toEqual([
      'Input 2',
      'Failed',
      'srt://b.example:9000?passphrase=xxxxx',
      'Recent errors:',
      '3 min ago: dial srt://b.example:9000?passphrase=xxxxx timeout',
    ]);
    // It delivered again meanwhile (health.ts): idle, its old error still listed.
    rerender(<InputDots status={st} failed={[]} />);
    expect(second()).not.toHaveAttribute('data-failed');
    expect(second().title.split('\n')[1]).toBe('Idle');
  });

  it("a v2.0.0 status keeps today's titles", () => {
    const st = status('cam1', { inputs: INPUTS, active_input: 0 });
    const { container } = render(<InputDots status={st} failed={[1]} />);
    expect(dots(container).map((d) => d.title)).toEqual([
      'Input 1: rtmp://xxxxx@src.example/live/cam1',
      'Input 2: srt://b.example:9000?passphrase=xxxxx, failed',
    ]);
    for (const d of dots(container)) expect(d.hasAttribute('data-state')).toBe(false);
    expect(dots(container)[1]?.hasAttribute('data-failed')).toBe(true);
  });
});

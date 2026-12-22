import { act, fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Status } from '../../api/contract';
import { signOut } from '../../api/session';
import { type FetchCall, hangUntilAborted, json, mockFetch } from '../../test/http';
import { renderUi, signInAs } from '../../test/render';
import { status } from '../../test/streams';
import { inputStat, statsStatus } from '../../test/v201';
import { InputSwitchMenu } from './InputSwitchMenu';
import { SETTLE_GRACE_MS } from './inputSwitch';

const toast = vi.hoisted(() => vi.fn());
vi.mock('../../ui/Toasts', async (actual) => ({
  ...(await actual<typeof import('../../ui/Toasts')>()),
  useToast: () => toast,
}));

beforeEach(() => {
  toast.mockReset();
});

afterEach(() => {
  signOut('user');
  vi.useRealTimers();
});

/** cam1 with two inputs: input 1 active at 4.5 Mbit/s, input 2 standby at 1.2 Mbit/s; overridden by o. */
const two = (o: Partial<Status> = {}) =>
  statsStatus('cam1', {
    inputs: ['rtmp://src.example/a', 'rtmp://src.example/b'],
    input_stats: [
      inputStat(0, { state: 'active', bitrate_kbps: 4500 }),
      inputStat(1, { state: 'standby', bitrate_kbps: 1200 }),
    ],
    ...o,
  });

const ACCEPTED = { stream: 'cam1', input: 1, state: 'switching', pinned_input: 1 };
const posts = (calls: FetchCall[]) => calls.filter((c) => c.url.endsWith('/activate'));
const texts = () => toast.mock.calls.map((c) => (c[0] as { text: string }).text);
/** Lets fetches answer under fake timers: a body is read on real macrotasks, and TanStack notifies on a zero timeout. */
async function settleFetches() {
  for (let i = 0; i < 4; i++) {
    await act(async () => {
      await new Promise<void>((r) => setImmediate(r));
      await vi.advanceTimersByTimeAsync(1);
    });
  }
}

const toggle = (name = 'Switch input') => screen.getByRole('button', { name });

function menu(st: Status, o: { compact?: boolean; timeouts?: readonly (number | undefined)[] | null } = {}) {
  return (
    <InputSwitchMenu
      name="cam1"
      read={{ status: st, at: 1 }}
      timeouts={o.timeouts === undefined ? [] : o.timeouts}
      {...(o.compact === true ? { compact: true } : {})}
    />
  );
}

describe('InputSwitchMenu', () => {
  it('an editor on a running two-input stream sees Switch input', async () => {
    await signInAs('editor');
    renderUi(menu(two()));
    expect(toggle()).toHaveAttribute('aria-expanded', 'false');
  });

  it('an idle input that failed says so in its item', async () => {
    await signInAs('editor');
    const st = two({
      input_stats: [inputStat(0, { state: 'active', bitrate_kbps: 4500 }), inputStat(1, { state: 'idle' })],
    });
    renderUi(<InputSwitchMenu name="cam1" read={{ status: st, at: 1 }} timeouts={[]} failed={[1]} />);
    await userEvent.click(toggle());
    expect(screen.getByRole('button', { name: 'Input 2 Failed' })).toBeInTheDocument();
  });

  it('a viewer sees none', async () => {
    await signInAs('viewer');
    renderUi(menu(two()));
    expect(screen.queryByRole('button', { name: /^Switch/ })).toBeNull();
  });

  it('a stopped stream has none', async () => {
    await signInAs('editor');
    renderUi(menu(two({ state: 'stopped', active_input: -1 })));
    expect(screen.queryByRole('button', { name: /^Switch/ })).toBeNull();
  });

  it('one input, none', async () => {
    await signInAs('editor');
    renderUi(menu(two({ inputs: ['rtmp://src.example/a'], input_stats: [inputStat(0, { state: 'active' })] })));
    expect(screen.queryByRole('button', { name: /^Switch/ })).toBeNull();
  });

  it('no pinned_input, no Switch input control', async () => {
    await signInAs('editor');
    renderUi(menu(status('cam1', { inputs: ['rtmp://a', 'rtmp://b'] })));
    expect(screen.queryByRole('button', { name: /^Switch/ })).toBeNull();
  });

  it("the items say each input's state and rate, and the active one is In use", async () => {
    const user = userEvent.setup();
    await signInAs('editor');
    renderUi(menu(two()));
    await user.click(toggle());
    // Named by all it shows, both lines (WCAG 2.5.3, label in name).
    const one = screen.getByRole('button', { name: 'Input 1 In use · 4.5 Mbit/s' });
    expect(one).toHaveAttribute('aria-disabled', 'true');
    const second = screen.getByRole('button', { name: 'Input 2 Standby · 1.2 Mbit/s' });
    expect(second).not.toHaveAttribute('aria-disabled');
    for (const b of [one, second]) {
      expect(b).not.toHaveAttribute('aria-labelledby');
      expect(b).not.toHaveAttribute('aria-describedby');
    }
    expect(screen.queryByRole('button', { name: /^Back to automatic/ })).toBeNull();
  });

  it('the pinned input in use says pinned', async () => {
    const user = userEvent.setup();
    await signInAs('editor');
    renderUi(menu(two({ active_input: 1, pinned_input: 1 })));
    await user.click(toggle());
    expect(screen.getByRole('button', { name: /^Input 2 In use · pinned/ })).toBeInTheDocument();
  });

  it('Back to automatic shows only while pinned and activates input 0', async () => {
    const user = userEvent.setup();
    await signInAs('editor');
    const { calls } = mockFetch(() => json(202, { ...ACCEPTED, input: 0, pinned_input: 0 }));
    renderUi(menu(two({ active_input: 1, pinned_input: 1 })));
    await user.click(toggle());
    const back = screen.getByRole('button', {
      name: 'Back to automatic Input 1 first, then failover as configured',
    });
    await user.click(back);
    expect(posts(calls).map((c) => c.url)).toEqual(['http://10.0.0.5:8081/api/v1/streams/cam1/inputs/0/activate']);
  });

  it('choosing Input 2 posts once and disables the items while pending', async () => {
    const user = userEvent.setup();
    await signInAs('editor');
    const { calls } = mockFetch(() => json(202, ACCEPTED));
    renderUi(menu(two()));
    await user.click(toggle());
    await user.click(screen.getByRole('button', { name: /^Input 2 / }));
    expect(await screen.findByRole('button', { name: 'Switching to input 2…' })).toHaveFocus();
    expect(texts()).toEqual(['Switching to input 2: it takes over at its next key frame.']);
    await user.click(toggle('Switching to input 2…'));
    const second = screen.getByRole('button', { name: /^Input 2 / });
    expect(second).toHaveAttribute('aria-disabled', 'true');
    await user.click(second);
    expect(posts(calls)).toHaveLength(1);
  });

  it('the compact menu is named for its stream and placed fixed', async () => {
    const user = userEvent.setup();
    await signInAs('editor');
    mockFetch(() => json(200, { name: 'cam1', inputs: [{ url: 'a' }, { url: 'b' }] }));
    renderUi(menu(two(), { compact: true, timeouts: null }));
    await user.click(toggle('Switch input of cam1'));
    const panel = document.querySelector('.dropdown-menu') as HTMLElement;
    expect(panel.style.position).toBe('fixed');
  });

  it('the compact menu reads the resolved stream when it opens', async () => {
    await signInAs('editor');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    const { calls } = mockFetch((url) =>
      url.endsWith('/resolved')
        ? json(200, { name: 'cam1', inputs: [{ url: 'a' }, { url: 'b', timeout_sec: 7 }] })
        : json(202, ACCEPTED),
    );
    const resolved = () => calls.filter((c) => c.url.endsWith('/resolved'));
    renderUi(menu(two({ pinned_input: 1 }), { compact: true, timeouts: null }));
    expect(resolved()).toHaveLength(0);
    fireEvent.click(toggle('Switch input of cam1'));
    expect(resolved()).toHaveLength(1);
    // Let the read answer before choosing.
    await settleFetches();
    fireEvent.click(screen.getByRole('button', { name: /^Input 2 / }));
    await settleFetches();
    await act(() => vi.advanceTimersByTimeAsync(11_000 + SETTLE_GRACE_MS + 50));
    expect(texts().at(-1)).toBe("Input 2 didn't take over within 11 s. The stream stayed on input 1.");
  });

  it('the compact menu chosen before its read answers ends as not yet', async () => {
    await signInAs('editor');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    mockFetch((url, init) => (url.endsWith('/resolved') ? hangUntilAborted(init) : json(202, ACCEPTED)));
    renderUi(menu(two({ pinned_input: 1 }), { compact: true, timeouts: null }));
    fireEvent.click(toggle('Switch input of cam1'));
    fireEvent.click(screen.getByRole('button', { name: /^Input 2 / }));
    await settleFetches();
    await act(() => vi.advanceTimersByTimeAsync(15_000 + SETTLE_GRACE_MS + 50));
    expect(texts().at(-1)).toBe("Input 2 hasn't taken over yet. The stream is still on input 1.");
  });

  it('the compact pending label is said once: by the toggle, the note beside it is hidden from assistive tech', async () => {
    const user = userEvent.setup();
    await signInAs('editor');
    mockFetch((url) =>
      url.endsWith('/resolved')
        ? json(200, { name: 'cam1', inputs: [{ url: 'a' }, { url: 'b' }] })
        : json(202, ACCEPTED),
    );
    renderUi(menu(two(), { compact: true, timeouts: null }));
    await user.click(toggle('Switch input of cam1'));
    await user.click(screen.getByRole('button', { name: /^Input 2 / }));
    expect(await screen.findByRole('button', { name: 'Switching to input 2…' })).toBeInTheDocument();
    const note = document.querySelector('.input-switch-note') as HTMLElement;
    expect(note).toHaveTextContent('Switching to input 2…');
    expect(note).toHaveAttribute('aria-hidden', 'true');
  });

  it('the page menu takes the timeouts it is given and reads nothing', async () => {
    const user = userEvent.setup();
    await signInAs('editor');
    const { calls } = mockFetch(() => json(202, ACCEPTED));
    renderUi(menu(two(), { timeouts: [undefined, 7] }));
    await user.click(toggle());
    expect(within(document.querySelector('.dropdown-menu') as HTMLElement).getAllByRole('button')).toHaveLength(2);
    expect(calls.filter((c) => c.url.endsWith('/resolved'))).toHaveLength(0);
    // Clamped: on the stream page the Now card may be the right-hand column, with its toggle near
    // the window's edge, where an unclamped panel widened the page (1200 to 1366 px). It stays in
    // the page rather than fixed, so the page's own scroll never closes it.
    const panel = document.querySelector('.dropdown-menu') as HTMLElement;
    expect(panel.style.position).toBe('');
    expect(panel.style.left).not.toBe('');
  });
});

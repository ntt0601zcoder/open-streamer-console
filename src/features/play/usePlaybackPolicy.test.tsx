import { act, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PolicyStatus } from '../../api/contract';
import { signOut } from '../../api/session';
import { type FetchCall, json, mockFetch } from '../../test/http';
import { renderUi, signInAs } from '../../test/render';
import { policy, policyStatus } from '../../test/v201';
import { REFUSAL_SETTLE_MS } from './refusal';
import { usePlaybackPolicy } from './usePlaybackPolicy';

const POLICIES = '/api/v1/policies/';
const flush = () => act(() => vi.advanceTimersByTimeAsync(0));
const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

/** The hook's refusal text, and its onStart and onRefused as buttons. */
function Probe({ code }: { code: string }) {
  const p = usePlaybackPolicy(code);
  return (
    <>
      <p data-testid="refusal">{p.refusal ?? ''}</p>
      <button type="button" onClick={p.onStart}>
        start
      </button>
      <button type="button" onClick={p.onRefused}>
        refuse
      </button>
    </>
  );
}

/** Policies geo-a and geo-b; status(code) answers each status read. */
function serve(status: (code: string) => Response | Promise<Response>) {
  return mockFetch((url) => {
    const path = new URL(url).pathname;
    for (const code of ['geo-a', 'geo-b']) {
      if (path === `${POLICIES}${code}/status`) return status(code);
      if (path === `${POLICIES}${code}`) return json(200, policy(code));
    }
    return json(404, { error: { code: 'not_found', message: 'no such route' } });
  });
}

const counts = (code: string, refused: Partial<PolicyStatus['refused']>) =>
  json(200, policyStatus(code, { refused: { ...policyStatus(code).refused, ...refused } }));
const statusReads = (calls: FetchCall[], code: string) =>
  calls.filter((c) => new URL(c.url).pathname === `${POLICIES}${code}/status`).length;
const text = () => screen.getByTestId('refusal').textContent;
const press = (name: string) => act(() => screen.getByRole('button', { name }).click());

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
});

afterEach(() => {
  vi.useRealTimers();
  signOut('user');
});

describe('usePlaybackPolicy', () => {
  it('a viewer refused for want of a token is told who could give one; an editor is not', async () => {
    for (const role of ['viewer', 'editor'] as const) {
      await signInAs(role);
      let refused: Partial<PolicyStatus['refused']> = {};
      serve((code) => counts(code, refused));
      const { unmount } = renderUi(<Probe code="geo-a" />);
      await flush();
      await press('start');
      refused = { missing: 1 };
      await press('refuse');
      await advance(REFUSAL_SETTLE_MS);
      await flush();
      expect(text()).toMatch(/its playback policy geo-a refused it \(/);
      if (role === 'viewer') expect(text()).toContain('A token from an editor or a token user would let it play.');
      else expect(text()).not.toContain('A token from an editor');
      unmount();
      signOut('user');
    }
  });

  it('a second refusal while the first one is read: that read says nothing', async () => {
    await signInAs('viewer');
    let refused: Partial<PolicyStatus['refused']> = {};
    // While holdNext, the next status read waits for answerHeld.
    let holdNext = false;
    let answerHeld: (r: Response) => void = () => {};
    serve((code) => {
      if (!holdNext) return counts(code, refused);
      holdNext = false;
      return new Promise<Response>((r) => {
        answerHeld = r;
      });
    });
    renderUi(<Probe code="geo-a" />);
    await flush();
    await press('start');
    holdNext = true;
    refused = { ip_denied: 1 };
    await press('refuse');
    await advance(REFUSAL_SETTLE_MS);
    // The first refusal's read is out; the stream is refused again before it answers.
    await press('start');
    await press('refuse');
    await act(async () => answerHeld(counts('geo-a', refused)));
    await flush();
    expect(text()).toBe('The media server refused this stream: its playback policy geo-a does not allow this browser.');
  });

  it('another policy before the refusal settles: no read for it, and no reason carried over', async () => {
    await signInAs('viewer');
    let refused: Partial<PolicyStatus['refused']> = {};
    const { calls } = serve((code) => counts(code, refused));
    const { rerender } = renderUi(<Probe code="geo-a" />);
    await flush();
    await press('start');
    refused = { ip_denied: 1 };
    await press('refuse');
    rerender(<Probe code="geo-b" />);
    await flush();
    const a = statusReads(calls, 'geo-a');
    const b = statusReads(calls, 'geo-b');
    await advance(REFUSAL_SETTLE_MS);
    await flush();
    expect(statusReads(calls, 'geo-a')).toBe(a);
    expect(statusReads(calls, 'geo-b')).toBe(b);
    expect(text()).toBe('The media server refused this stream: its playback policy geo-b does not allow this browser.');
  });

  it("the reasons found for one policy are not another's", async () => {
    await signInAs('viewer');
    let refused: Partial<PolicyStatus['refused']> = {};
    serve((code) => counts(code, refused));
    const { rerender } = renderUi(<Probe code="geo-a" />);
    await flush();
    await press('start');
    refused = { ip_denied: 1 };
    await press('refuse');
    await advance(REFUSAL_SETTLE_MS);
    await flush();
    expect(text()).toBe('The media server refused this stream: its playback policy geo-a refused it (address denied).');
    rerender(<Probe code="geo-b" />);
    await flush();
    expect(text()).toBe('The media server refused this stream: its playback policy geo-b does not allow this browser.');
  });
});

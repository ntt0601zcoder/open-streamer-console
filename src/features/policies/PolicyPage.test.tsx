import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Policy } from '../../api/contract';
import { POLL_MS } from '../../api/queries';
import { signOut } from '../../api/session';
import { MASK } from '../../lib/redact';
import { mockFetch } from '../../test/http';
import { noRoute, policyServer, refusal } from '../../test/policyServer';
import { renderUi, signInAs } from '../../test/render';
import { policy, policyStatus } from '../../test/v201';
import PolicyPage from './PolicyPage';
import { NO_POLICIES } from './rules';

afterEach(() => {
  signOut('user');
  vi.useRealTimers();
});

const open = (code = 'geo-vn') => renderUi(<PolicyPage code={code} />, { path: `/policies/${code}` });
const card = (name: string) => screen.findByRole('region', { name });
const refused = (o: object) => ({ ...policyStatus('x').refused, ...o });

describe('PolicyPage', () => {
  it('heads the page with the code, the name and the description, redacted', async () => {
    await signInAs('editor');
    policyServer({ policies: [policy('geo-vn', { name: 'Vietnam only', description: 'See http://u:p@host/a' })] });
    open();
    expect(await screen.findByText('Vietnam only')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'geo-vn' })).toBeInTheDocument();
    expect(screen.getByText('See http://xxxxx@host/a')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Edit' })).toHaveAttribute('href', '/policies/geo-vn/edit');
  });

  it('redacts a token in the name and in a list entry', async () => {
    await signInAs('viewer');
    policyServer({
      policies: [policy('geo-vn', { name: 'Ask token=abc123', deny_user_agents: ['Bot token=def456'] })],
    });
    const { container } = open();
    const list = within(await card('Rules')).getByRole('list', { name: 'Denied players' });
    expect(list).toHaveTextContent('Bot token=xxxxx');
    expect(screen.getByText('Ask token=xxxxx')).toBeInTheDocument();
    expect(container.innerHTML).not.toMatch(/abc123|def456/);
  });

  it('a viewer has no Edit and no Delete', async () => {
    await signInAs('viewer');
    policyServer({ policies: [policy('geo-vn')] });
    open();
    await card('Rules');
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Edit' })).toBeNull();
  });

  it("the rules card lists each list's entries as chips, 20 then Show all", async () => {
    const user = userEvent.setup();
    await signInAs('viewer');
    const ips = Array.from({ length: 25 }, (_, i) => `10.0.0.${i}`);
    policyServer({ policies: [policy('geo-vn', { deny_ips: ips, allow_countries: ['vn', 'la'] })] });
    open();
    const rules = await card('Rules');
    expect(rules).toHaveTextContent('Not required');
    const list = within(rules).getByRole('list', { name: 'Denied addresses' });
    const chips = () =>
      within(list)
        .getAllByRole('listitem')
        .map((li) => li.textContent);
    expect(chips()).toEqual(ips.slice(0, 20));
    await user.click(within(rules).getByRole('button', { name: 'Show all 25' }));
    expect(chips()).toEqual(ips);
    // The button stays, so focus does too.
    expect(within(rules).getByRole('button', { name: 'Show the first 20' })).toHaveFocus();
    const countries = within(rules).getByRole('list', { name: 'Allowed countries' });
    expect(
      within(countries)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['VN', 'LA']);
    expect(within(rules).getAllByRole('list')).toHaveLength(2);
    expect(rules).not.toHaveTextContent('No rules');
  });

  it('a policy with no list says every request passes', async () => {
    await signInAs('viewer');
    policyServer({ policies: [policy('geo-vn')] });
    open();
    expect(await card('Rules')).toHaveTextContent('No rules: every request passes, unless a token is required.');
  });

  it('names a setting that this console does not know, and never says that there are no rules then', async () => {
    await signInAs('viewer');
    policyServer({ policies: [{ ...policy('geo-vn'), zz_new: ['x'] } as unknown as Policy] });
    open();
    const rules = await card('Rules');
    expect(rules).toHaveTextContent('It has a setting that this console does not know: zz_new.');
    expect(rules).not.toHaveTextContent('No rules');
  });

  it('used by links its streams', async () => {
    await signInAs('viewer');
    policyServer({
      policies: [policy('geo-vn')],
      status: { 'geo-vn': policyStatus('geo-vn', { streams: ['cam1', 'cam2'], templates: ['cams'] }) },
    });
    open();
    const used = await card('Used by');
    expect(await within(used).findByRole('link', { name: 'cam1' })).toHaveAttribute('href', '/streams/cam1');
    expect(within(used).getByRole('link', { name: 'cam2' })).toHaveAttribute('href', '/streams/cam2');
    expect(used).toHaveTextContent('cams');
    expect(within(used).queryByRole('link', { name: 'cams' })).toBeNull();
  });

  it('a policy nothing names says so', async () => {
    await signInAs('viewer');
    policyServer({ policies: [policy('geo-vn')] });
    open();
    const used = await card('Used by');
    await waitFor(() => expect(used).toHaveTextContent('No stream or template names it.'));
  });

  it('refusals: non-zero first, zero rows folded', async () => {
    await signInAs('viewer');
    policyServer({
      policies: [policy('geo-vn')],
      status: { 'geo-vn': policyStatus('geo-vn', { refused: refused({ ip_denied: 4, expired: 1200, missing: 4 }) }) },
    });
    open();
    const table = await screen.findByRole('table', { name: 'Refusals by reason' });
    const rows = within(table)
      .getAllByRole('row')
      .slice(1)
      .map((r) =>
        within(r)
          .getAllByRole('cell')
          .map((c) => c.textContent),
      );
    expect(rows).toEqual([
      ['Token expired', '1,200'],
      ['Address denied', '4'],
      ['No token', '4'],
    ]);
    const folded = screen.getByText('Reasons with no refusal (8)').closest('details');
    expect(folded).not.toHaveAttribute('open');
    expect(folded).toHaveTextContent('Country denied');
    expect(folded).not.toHaveTextContent('Address denied');
    expect(await card('Refusals')).toHaveTextContent(
      'Counted since the server started, or since this policy was created if later.',
    );
  });

  it('the status read is live', async () => {
    await signInAs('viewer');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    const srv = policyServer({ policies: [policy('geo-vn')] });
    open();
    await act(() => vi.advanceTimersByTimeAsync(10));
    const reads = () => srv.calls.filter((c) => c.path.endsWith('/status')).length;
    expect(reads()).toBe(1);
    srv.status['geo-vn'] = policyStatus('geo-vn', { streams: ['cam9'] });
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS + 10));
    expect(reads()).toBe(2);
    expect(screen.getByRole('link', { name: 'cam9' })).toBeInTheDocument();
  });

  it('a policy deleted elsewhere: the live status finds out, and the page says so', async () => {
    await signInAs('editor');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    const srv = policyServer({ policies: [policy('geo-vn')] });
    open();
    await act(() => vi.advanceTimersByTimeAsync(10));
    expect(screen.getByRole('region', { name: 'Rules' })).toBeInTheDocument();
    srv.policies = [];
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS + 10));
    // Only the status was read again: the policy itself is still cached.
    expect(srv.calls.filter((c) => c.path === '/api/v1/policies/geo-vn')).toHaveLength(1);
    expect(screen.getByText('No policy named geo-vn.')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Rules' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
  });

  it('a live status read that starts failing says the counts are old, until one succeeds', async () => {
    await signInAs('viewer');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    const srv = policyServer({
      policies: [policy('geo-vn')],
      status: { 'geo-vn': policyStatus('geo-vn', { streams: ['cam1'] }) },
    });
    open();
    await act(() => vi.advanceTimersByTimeAsync(10));
    expect(screen.getByRole('link', { name: 'cam1' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
    srv.statusAnswer = () => refusal(500, 'internal', 'the status could not be read');
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS + 10));
    // One notice for both cards, which keep the last good read.
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Used by and Refusals show the last good read: the status could not be read',
    );
    expect(screen.getByRole('link', { name: 'cam1' })).toBeInTheDocument();
    srv.statusAnswer = null;
    await act(async () => screen.getByRole('button', { name: 'Retry' }).click());
    await act(() => vi.advanceTimersByTimeAsync(10));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('a first status read that fails: an error in each card, and no claim of a last good read', async () => {
    await signInAs('viewer');
    const srv = policyServer({ policies: [policy('geo-vn')] });
    srv.statusAnswer = () => refusal(500, 'internal', 'the status could not be read');
    open();
    expect(await screen.findByRole('region', { name: 'Rules' })).toBeInTheDocument();
    await waitFor(() => expect(screen.getAllByRole('alert')).toHaveLength(2));
    for (const name of ['Used by', 'Refusals'])
      expect(within(screen.getByRole('region', { name })).getByRole('alert')).toHaveTextContent(
        'the status could not be read',
      );
    expect(screen.queryByText(/last good read/)).toBeNull();
  });

  it('a missing policy says No policy named x', async () => {
    await signInAs('editor');
    policyServer();
    open('x');
    expect(await screen.findByText('No policy named x.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'All playback policies' })).toHaveAttribute('href', '/policies');
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('an older server: the page says it has none', async () => {
    await signInAs('editor');
    mockFetch(noRoute);
    open();
    expect(await screen.findByText(NO_POLICIES)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('the secret never shows', async () => {
    await signInAs('editor');
    policyServer({ policies: [policy('geo-vn', { require_token: true, token_secret: MASK })] });
    const { container } = open();
    expect(await card('Rules')).toHaveTextContent('Required, own secret');
    expect(container.innerHTML).not.toContain(MASK);
    expect(container.querySelector('input')).toBeNull();
  });

  it('Delete opens the confirm', async () => {
    const user = userEvent.setup();
    await signInAs('editor');
    const srv = policyServer({ policies: [policy('geo-vn')] });
    const { history } = open();
    await user.click(await screen.findByRole('button', { name: 'Delete' }));
    const dlg = screen.getByRole('dialog', { name: 'Delete policy geo-vn?' });
    await user.click(within(dlg).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(history.at(-1)).toBe('/policies'));
    expect(srv.calls.find((c) => c.method === 'DELETE')?.ifMatch).toBe('"p1"');
  });
});

import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Stream } from '../../../../api/queries';
import { signOut } from '../../../../api/session';
import { StreamNew } from '../../../../pages/StreamNew';
import { findReview, openEditor, saveAndConfirm } from '../../../../test/editor';
import { json } from '../../../../test/http';
import { renderUi, signInAs } from '../../../../test/render';
import { fakeServer } from '../../../../test/streamServer';
import { policy } from '../../../../test/v201';
import { POLICY_LINE } from '../review';

vi.mock('../../../../ui/CodeEditor', () => import('../../../../test/editorMocks').then((m) => m.codeEditor));
vi.mock('../../../../ui/DiffView', () => import('../../../../test/editorMocks').then((m) => m.diffView));

afterEach(() => {
  signOut('user');
  history.replaceState(null, '', location.pathname);
});

const NONE = 'This server has no playback policies: they arrive with Open Streamer v2.0.1.';
const BOTH = 'A policy applies to every output. With play_auth on as well, every viewer needs a server token.';
const LOST = 'Its playback policy geo will no longer apply: anyone may play unless play_auth asks for a token.';

const POLICIES = [
  policy('vip', { name: 'Members', require_token: true }),
  policy('geo', { deny_countries: ['vn'], allow_ips: ['10.0.0.0/8', '192.0.2.1'] }),
];

const card = () => screen.getByRole('region', { name: 'Playback policy' });
const select = () => within(card()).getByRole('combobox', { name: 'Playback policy' }) as HTMLSelectElement;
const options = () => [...select().options].map((o) => [o.value, o.textContent]);
/** Waits until the policies are read: the select then offers more than the draft's own code. */
const listed = () => waitFor(() => expect(select().options.length).toBeGreaterThan(1));

const own = (o: Stream = {}): Stream => ({ name: 'cam1', inputs: [{ url: 'rtsp://cam.example/1' }], ...o });
const openOwn = async (o: Stream = {}, policies = POLICIES) => {
  const s = own(o);
  const r = await openEditor({ raw: s, resolved: s, policies });
  await listed();
  return r;
};

describe('PolicySection', { timeout: 20_000 }, () => {
  it('the select lists None and every policy, by code', async () => {
    await openOwn();
    expect(options()).toEqual([
      ['', 'None'],
      ['geo', 'geo'],
      ['vip', 'vip · Members'],
    ]);
    expect(select()).toHaveValue('');
    expect(card()).toHaveTextContent('not set');
    expect(within(card()).getByRole('link', { name: 'Edit policies' })).toHaveAttribute('href', '/policies');
    expect(within(card()).queryByRole('link', { name: /^Open policy/ })).toBeNull();
  });

  it('a stored code that is gone stays as (no such policy)', async () => {
    const { srv, u } = await openOwn({ playback_policy: 'old' });
    expect(options().at(-1)).toEqual(['old', 'old (no such policy)']);
    expect(select()).toHaveValue('old');
    // What it holds is not known, and there is no page to open.
    expect(within(card()).queryByText('Token')).toBeNull();
    expect(within(card()).queryByRole('link', { name: /^Open policy/ })).toBeNull();
    // The server says why at Save, on the select.
    const line = 'streams[0] (cam1): line 12: playback_policy: no policy named "old"';
    srv.putAnswers.push(json(422, { error: { code: 'invalid', message: 'invalid', errors: [line] } }));
    await u.type(screen.getByRole('textbox', { name: 'Language tag' }), 'en');
    await saveAndConfirm(u);
    await screen.findByRole('heading', { name: '1 problem to fix before saving' });
    expect(select()).toHaveAttribute('aria-invalid', 'true');
    expect(select()).toHaveAccessibleDescription(line);
    await u.click(screen.getByRole('button', { name: /Playback policy: Playback policy/ }));
    expect(select()).toHaveFocus();
  });

  it("a refusal of the template's policy, after a reset, leads to the section: it has no select to focus", async () => {
    const s = own({ template: 'cams', playback_policy: 'geo' });
    const { srv, u } = await openEditor({ raw: s, resolved: s, policies: POLICIES });
    await listed();
    await u.click(within(card()).getByRole('button', { name: 'Reset to template' }));
    expect(card()).toHaveTextContent('This comes from cams after the save.');
    expect(within(card()).queryByRole('combobox')).toBeNull();
    expect(within(card()).getByRole('link', { name: 'Edit policies' })).toBeInTheDocument();
    const line = 'streams[0] (cam1): line 12: playback_policy: no policy named "old"';
    srv.putAnswers.push(json(422, { error: { code: 'invalid', message: 'invalid', errors: [line] } }));
    await saveAndConfirm(u);
    await screen.findByRole('heading', { name: '1 problem to fix before saving' });
    await u.click(screen.getByRole('button', { name: /Playback policy: Playback policy/ }));
    expect(screen.getByRole('heading', { name: 'Playback policy' })).toHaveFocus();
  });

  it('choosing a policy shows its token and rules and links it', async () => {
    const { srv, u } = await openOwn();
    await u.selectOptions(select(), 'geo');
    expect(card()).toHaveTextContent('TokenNot required');
    expect(card()).toHaveTextContent('RulesAllow 2 address rules · Deny VN');
    expect(within(card()).getByRole('link', { name: 'Open policy geo' })).toHaveAttribute('href', '/policies/geo');
    expect(card()).not.toHaveTextContent(BOTH);
    const r = await saveAndConfirm(u);
    expect(r).toHaveTextContent('Playback policy: None → geo');
    expect(r).toHaveTextContent(POLICY_LINE);
    await waitFor(() => expect(srv.puts).toHaveLength(1));
    expect(srv.puts[0]?.body).toEqual(own({ playback_policy: 'geo' }));
  });

  it('play_auth on adds the note', async () => {
    const { u } = await openOwn({ playback_policy: 'vip', outputs: { hls: true, play_auth: true } });
    expect(card()).toHaveTextContent('TokenRequired, server secret');
    expect(card()).toHaveTextContent(BOTH);
    await u.click(screen.getByRole('checkbox', { name: 'Require a play token on every output' }));
    expect(card()).not.toHaveTextContent(BOTH);
  });

  it('the policy inherits like every unit; None turns it off, and Check these says what goes', async () => {
    const raw = own({ template: 'cams' });
    const resolved: Stream = { ...raw, playback_policy: 'geo', outputs: { hls: true, play_auth: true } };
    const { srv, u } = await openEditor({ raw, resolved, policies: POLICIES });
    await listed();
    expect(card()).toHaveTextContent('inherited from cams');
    expect(select()).toHaveValue('geo');
    // play_auth is the template's too.
    expect(card()).toHaveTextContent(BOTH);
    await u.selectOptions(select(), '');
    expect(card()).toHaveTextContent('stops inheriting from cams when saved');
    await u.click(within(card()).getByRole('button', { name: 'Reset to template' }));
    expect(select()).toHaveValue('geo');
    await u.selectOptions(select(), '');
    await u.click(screen.getByRole('button', { name: 'Save' }));
    const r = await findReview();
    expect(within(r).getByRole('region', { name: 'Check these' })).toHaveTextContent(LOST);
    // Said once: the inheritance part names the unit, not the loss again.
    expect(within(r).getAllByText(LOST)).toHaveLength(1);
    await u.click(within(r).getByRole('button', { name: 'Confirm save' }));
    await waitFor(() => expect(srv.puts).toHaveLength(1));
    expect(srv.puts[0]?.body).toEqual({ ...raw, playback_policy: '' });
  });

  it('Keep inheriting takes the loss line away with the edit', async () => {
    const raw = own({ template: 'cams' });
    const { u } = await openEditor({ raw, resolved: { ...raw, playback_policy: 'geo' }, policies: POLICIES });
    await listed();
    await u.selectOptions(select(), '');
    await u.type(screen.getByRole('textbox', { name: 'Language tag' }), 'en');
    await u.click(screen.getByRole('button', { name: 'Save' }));
    const r = await findReview();
    expect(r).toHaveTextContent(LOST);
    await u.click(within(r).getByRole('button', { name: 'Keep inheriting playback_policy' }));
    await waitFor(() => expect(document.body).not.toHaveTextContent(LOST));
    expect(await findReview()).toHaveTextContent('Language tag: Not declared → en');
  });

  it("a new stream from a template: None is a choice of its own, not the template's policy", async () => {
    await signInAs('editor');
    fakeServer({ policies: POLICIES });
    renderUi(<StreamNew />, { path: '/new-stream' });
    const template = await screen.findByRole('combobox', { name: 'Template' }, { timeout: 10_000 });
    const u = userEvent.setup();
    await listed();
    expect(options()[0]).toEqual(['', 'None']);
    await u.type(template, 'cams');
    expect(select()).toHaveDisplayValue('From cams');
    await u.selectOptions(select(), 'None');
    expect(select()).toHaveDisplayValue('None');
    expect(options()[0]).toEqual(['', 'None']);
    expect(within(card()).getByRole('button', { name: 'Reset to template' })).toBeInTheDocument();
  });

  it('an older server: the policy section has no select', async () => {
    const s = own();
    await openEditor({ raw: s, resolved: s, old: true });
    expect(await within(card()).findByText(NONE)).toBeInTheDocument();
    expect(within(card()).queryByRole('combobox')).toBeNull();
    expect(within(card()).queryByRole('link')).toBeNull();
    expect(within(card()).queryByRole('alert')).toBeNull();
  });

  it("a list that can't be read: a banner with Retry, and the select keeps the draft's code", async () => {
    const s = own({ playback_policy: 'geo' });
    let fail = true;
    const { u } = await openEditor({
      raw: s,
      resolved: s,
      policies: () =>
        fail ? json(400, { error: { code: 'x', message: 'no list today' } }) : json(200, { policies: POLICIES }),
    });
    expect(await within(card()).findByRole('alert')).toHaveTextContent('no list today');
    expect(options()).toEqual([['geo', 'geo']]);
    fail = false;
    await u.click(within(card()).getByRole('button', { name: 'Retry' }));
    await listed();
    expect(within(card()).queryByRole('alert')).toBeNull();
    expect(card()).toHaveTextContent('RulesAllow 2 address rules · Deny VN');
  });

  it("names and rules are redacted, and a policy's secret is never shown", async () => {
    await openOwn({ playback_policy: 'geo' }, [
      policy('geo', { name: 'see rtmp://u:hunter2@h/app', require_token: true, token_secret: 'xxxxx' }),
    ]);
    expect(card()).toHaveTextContent('Required, own secret');
    expect(card().innerHTML).not.toMatch(/hunter2/);
    expect(card()).not.toHaveTextContent('token_secret');
  });
});

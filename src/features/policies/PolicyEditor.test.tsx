import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Router } from 'wouter';
import type { Policy } from '../../api/contract';
import { signOut } from '../../api/session';
import { navigateNow, useHashRoute } from '../../app/hashLocation';
import { LeaveGuardHost } from '../../app/leaveGuard';
import { matchPath } from '../../app/routes';
import { MASK } from '../../lib/redact';
import { mockFetch } from '../../test/http';
import { noRoute, type PolicyServer, policyServer, refusal } from '../../test/policyServer';
import { renderUi, signInAs } from '../../test/render';
import { policy } from '../../test/v201';
import PolicyEditor from './PolicyEditor';
import { NO_POLICIES } from './rules';

vi.mock('../../ui/DiffView', () => import('../../test/editorMocks').then((m) => m.diffView));

afterEach(() => signOut('user'));

const GEO = policy('geo-vn', { name: 'Vietnam only', deny_ips: ['10.0.0.0/8'] });
const LOCKED = policy('geo-vn', { require_token: true, token_secret: MASK });
const SECRET = 'S3cret!value-24-printabl';

const box = (name: string) => screen.getByRole('textbox', { name });
const press = (name: string) => userEvent.click(screen.getByRole('button', { name }));
const summary = () => screen.getByRole('heading', { name: /to fix before saving$/ }).parentElement as HTMLElement;
const puts = (srv: PolicyServer) => srv.calls.filter((c) => c.method === 'PUT');
const review = (name = 'Review the save') => screen.findByRole('region', { name });

async function openEdit(p: Policy = GEO, o: Parameters<typeof policyServer>[0] = {}) {
  await signInAs('editor');
  const srv = policyServer({ policies: [p], ...o });
  const ui = renderUi(
    <>
      <PolicyEditor code={p.code} />
      <LeaveGuardHost />
    </>,
    { path: `/policies/${p.code}/edit` },
  );
  await screen.findByRole('textbox', { name: 'Name' });
  return { srv, ...ui };
}

async function openNew(o: Parameters<typeof policyServer>[0] = {}) {
  await signInAs('editor');
  const srv = policyServer(o);
  const ui = renderUi(
    <>
      <PolicyEditor />
      <LeaveGuardHost />
    </>,
    { path: '/new-policy' },
  );
  await screen.findByRole('textbox', { name: 'Code' });
  return { srv, ...ui };
}

const type = (name: string, value: string) => fireEvent.change(box(name), { target: { value } });

describe('PolicyEditor', () => {
  it('shows the stored policy, its code read-only', async () => {
    await openEdit({ ...GEO, description: 'Public', allow_countries: ['VN', 'LA'] });
    expect(screen.getByRole('heading', { level: 1, name: 'Edit geo-vn' })).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Code' })).toBeNull();
    expect(box('Name')).toHaveValue('Vietnam only');
    expect(box('Description')).toHaveValue('Public');
    expect(box('Denied addresses')).toHaveValue('10.0.0.0/8');
    expect(box('Allowed countries')).toHaveValue('VN\nLA');
    expect(screen.getByRole('checkbox', { name: 'Require a play token' })).not.toBeChecked();
    for (const name of ['Policy', 'Token', 'Addresses', 'Countries', 'Players', 'Page domains'])
      expect(screen.getByRole('region', { name })).toBeInTheDocument();
  });

  it('typing checks nothing; Save shows every error on its control and in a summary', async () => {
    const { srv } = await openEdit();
    type('Denied addresses', '10.0.0.1/8');
    type('Allowed countries', 'VN\nVietnam\nx');
    type('Name', 'x'.repeat(129));
    expect(screen.queryByText(/bits past its length/)).toBeNull();
    expect(box('Denied addresses')).not.toBeInvalid();
    await press('Save');
    const lines = within(summary())
      .getAllByRole('listitem')
      .map((l) => l.textContent);
    expect(lines).toEqual([
      'Name: At most 128 bytes, with no control characters.',
      'Denied addresses: Line 1: 10.0.0.1/8 has bits past its length: write 10.0.0.0/8.',
      'Allowed countries: Line 2: Vietnam is not a two-letter country code such as VN. (and 1 more)',
    ]);
    expect(summary()).toHaveFocus();
    expect(box('Denied addresses')).toBeInvalid();
    expect(box('Denied addresses')).toHaveAccessibleDescription(/write 10\.0\.0\.0\/8\.$/);
    // A summary line focuses its control, and an edit there takes its error off.
    await userEvent.click(within(summary()).getByRole('button', { name: /^Denied addresses/ }));
    expect(box('Denied addresses')).toHaveFocus();
    type('Denied addresses', '10.0.0.0/8');
    expect(box('Denied addresses')).not.toBeInvalid();
    expect(puts(srv)).toHaveLength(0);
    expect(screen.queryByRole('region', { name: 'Review the save' })).toBeNull();
  });

  it('a refused entry is quoted redacted, on its control and in the summary', async () => {
    const { container } = await openEdit();
    type('Allowed page domains', 'https://u:hunter2@h.example/x?token=abc123');
    await press('Save');
    const shown = /https:\/\/xxxxx@h\.example\/x\?token=xxxxx is not a host name/;
    expect(box('Allowed page domains')).toHaveAccessibleDescription(shown);
    expect(summary()).toHaveTextContent(shown);
    // The text box alone holds what was typed.
    for (const el of container.querySelectorAll('.field-error, .editor-summary'))
      expect(el).not.toHaveTextContent(/hunter2|abc123/);
  });

  it('a policy over 64 KiB is refused in the summary, with no control to focus', async () => {
    const { srv } = await openEdit();
    const lines = Array.from({ length: 256 }, () => 'x'.repeat(256)).join('\n');
    type('Denied players', lines);
    await press('Save');
    const line = within(summary()).getByRole('listitem');
    expect(line).toHaveTextContent('The policy is larger than 64 KiB encoded: shorten its lists.');
    expect(within(line).queryByRole('button')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Review the save' })).toBeNull();
    expect(puts(srv)).toHaveLength(0);
  });

  it('Save with no change says Nothing to save', async () => {
    const { srv } = await openEdit();
    await press('Save');
    expect(screen.getByText('Nothing to save.')).toBeInTheDocument();
    // A blank line is kept as typed, and is no change.
    type('Denied addresses', '10.0.0.0/8\n');
    expect(box('Denied addresses')).toHaveValue('10.0.0.0/8\n');
    expect(screen.queryByText('Nothing to save.')).toBeNull();
    await press('Save');
    expect(screen.getByText('Nothing to save.')).toBeInTheDocument();
    expect(puts(srv)).toHaveLength(0);
  });

  it('a clean Save shows the review with the diff, and only Confirm save writes', async () => {
    const { srv, history } = await openEdit();
    type('Allowed countries', ' vn \n\nLA');
    await press('Save');
    const r = await review();
    expect(within(r).getByRole('heading', { name: 'Review the save' })).toHaveFocus();
    const changes = within(r).getByRole('region', { name: 'What changes' });
    expect(within(changes).getByRole('textbox', { name: 'Stored' })).not.toHaveTextContent('allow_countries');
    expect(within(changes).getByRole('textbox', { name: 'To be saved' })).toHaveTextContent('"vn"');
    const effects = within(r).getByRole('region', { name: 'What should happen' });
    expect(effects).toHaveTextContent(
      'It applies at once to every stream that names it: no stream restarts. HLS, DASH and DVR viewers are judged at their next request; HTTP-TS, RTMP, RTSP and SRT viewers the new rules refuse are disconnected within a second.',
    );
    expect(effects).not.toHaveTextContent('old secret');
    expect(puts(srv)).toHaveLength(0);
    await press('Confirm save');
    expect(await screen.findByText('Saved policy geo-vn.')).toBeInTheDocument();
    expect(puts(srv)).toEqual([
      {
        method: 'PUT',
        path: '/api/v1/policies/geo-vn',
        ifMatch: '"p1"',
        body: { ...GEO, allow_countries: ['vn', 'LA'] },
      },
    ]);
    // Straight to the policy's page: a saved draft holds nobody.
    expect(history.at(-1)).toBe('/policies/geo-vn');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('Back to edit keeps the draft and focuses Save', async () => {
    await openEdit();
    type('Name', 'Mine');
    await press('Save');
    await review();
    await press('Back to edit');
    expect(box('Name')).toHaveValue('Mine');
    expect(screen.getByRole('button', { name: 'Save' })).toHaveFocus();
  });

  it('Discard changes puts the stored policy back', async () => {
    await openEdit();
    expect(screen.queryByRole('button', { name: 'Discard changes' })).toBeNull();
    type('Name', 'Mine');
    await press('Discard changes');
    expect(box('Name')).toHaveValue('Vietnam only');
  });

  it('a new policy PUTs without If-Match and probes the code first', async () => {
    const { srv, history } = await openNew({ policies: [policy('x')] });
    expect(screen.getByRole('heading', { level: 1, name: 'New policy' })).toBeInTheDocument();
    type('Code', 'x');
    await press('Create policy');
    expect(await screen.findByRole('button', { name: 'Code: A policy named x already exists.' })).toBeInTheDocument();
    expect(box('Code')).toBeInvalid();
    expect(puts(srv)).toHaveLength(0);

    type('Code', 'y');
    await press('Create policy');
    const r = await review('Review the new policy');
    expect(puts(srv)).toHaveLength(0);
    expect(srv.calls.at(-1)).toMatchObject({ method: 'GET', path: '/api/v1/policies/y' });
    await userEvent.click(within(r).getByRole('button', { name: 'Create policy' }));
    expect(await screen.findByText('Created policy y.')).toBeInTheDocument();
    expect(puts(srv)).toEqual([{ method: 'PUT', path: '/api/v1/policies/y', ifMatch: null, body: { code: 'y' } }]);
    expect(history.at(-1)).toBe('/policies/y');
  });

  it('a policy named new goes to its own page, not back to this one', async () => {
    const { history } = await openNew();
    type('Code', 'new');
    await press('Create policy');
    await userEvent.click(within(await review('Review the new policy')).getByRole('button', { name: 'Create policy' }));
    expect(await screen.findByText('Created policy new.')).toBeInTheDocument();
    expect(history.at(-1)).toBe('/policies/new');
    expect(matchPath('/policies/new')?.route.path).toBe('/policies/:code');
  });

  it('while Save checks the code, the fields take no input', async () => {
    let answer: (r: Response) => void = () => {};
    await openNew({ getAnswers: [new Promise<Response>((r) => (answer = r))] });
    type('Code', 'y');
    await press('Create policy');
    const fields = box('Name').closest('[inert]');
    expect(fields).not.toBeNull();
    expect(fields).toContainElement(box('Code'));
    await act(async () => answer(refusal(404, 'not_found', 'no such policy')));
    await review('Review the new policy');
  });

  it('a saved policy goes to its page on the app router, with no question', async () => {
    await signInAs('editor');
    const srv = policyServer({ policies: [GEO] });
    // On the app's hash router, whose navigate() goes through the leave gate.
    navigateNow('/policies/geo-vn/edit');
    renderUi(
      <Router hook={useHashRoute}>
        <PolicyEditor code="geo-vn" />
        <LeaveGuardHost />
      </Router>,
    );
    await screen.findByRole('textbox', { name: 'Name' });
    type('Allowed countries', 'vn');
    await press('Save');
    await review();
    await press('Confirm save');
    await waitFor(() => expect(location.hash).toBe('#/policies/geo-vn'));
    expect(puts(srv)).toHaveLength(1);
    expect(screen.queryByRole('dialog', { name: 'Leave without saving?' })).toBeNull();
    navigateNow('/');
  });

  it('a code taken while the review is open is not replaced', async () => {
    const { srv } = await openNew();
    type('Code', 'y');
    await press('Create policy');
    const r = await review('Review the new policy');
    srv.policies = [policy('y', { name: 'Theirs' })];
    await userEvent.click(within(r).getByRole('button', { name: 'Create policy' }));
    expect(await screen.findByRole('button', { name: 'Code: A policy named y already exists.' })).toBeInTheDocument();
    expect(puts(srv)).toHaveLength(0);
  });

  it('a new policy with no code is told so', async () => {
    await openNew();
    await press('Create policy');
    expect(summary()).toHaveTextContent('Code: Use 1 to 64 letters, digits, - or _.');
  });

  it('the review and the diff never hold the typed secret', async () => {
    const { container, srv } = await openEdit(LOCKED);
    await press('Replace');
    fireEvent.change(screen.getByLabelText('Token secret'), { target: { value: SECRET } });
    type('Name', 'Mine');
    await press('Save');
    const r = await review();
    expect(container.innerHTML).not.toContain(SECRET);
    for (const name of ['Stored', 'To be saved']) {
      const doc = within(r).getByRole('textbox', { name });
      expect((doc as HTMLTextAreaElement).value).toContain('"token_secret": "xxxxx"');
      expect((doc as HTMLTextAreaElement).value).not.toContain(SECRET);
    }
    expect(r).toHaveTextContent('The token secret changes: both sides show it as xxxxx.');
    expect(r).toHaveTextContent('Viewers holding tokens signed with the old secret are disconnected.');
    await press('Confirm save');
    const toast = await screen.findByText('Saved policy geo-vn.');
    expect(document.body.innerHTML).not.toContain(SECRET);
    expect(toast).toBeInTheDocument();
    expect(puts(srv)[0]?.body?.token_secret).toBe(SECRET);
  });

  it('a first secret ends no viewer, and says so by leaving the line out', async () => {
    await openEdit();
    fireEvent.change(screen.getByLabelText('Token secret'), { target: { value: SECRET } });
    await press('Save');
    const r = await review();
    expect(r).not.toHaveTextContent('old secret');
    expect(r).not.toHaveTextContent('both sides show it');
  });

  it('a kept secret is sent back as the mask', async () => {
    const { srv } = await openEdit(LOCKED);
    expect(screen.getByLabelText('Token secret')).toHaveValue(MASK);
    type('Name', 'Mine');
    await press('Save');
    const r = await review();
    expect(r).not.toHaveTextContent('old secret');
    expect(r).not.toHaveTextContent('both sides show it');
    await press('Confirm save');
    await waitFor(() => expect(puts(srv)).toHaveLength(1));
    expect(puts(srv)[0]?.body).toEqual({ ...LOCKED, name: 'Mine' });
  });

  describe('a setting that this console does not know', () => {
    const NEWER = { ...GEO, zz_new: { max: 3 }, zz_more: true } as unknown as Policy;

    it('is named at the top, kept by a save, and said so in the review', async () => {
      const { srv } = await openEdit(NEWER);
      expect(screen.getByText(/^This policy has settings that this console does not know: /)).toHaveTextContent(
        'does not know: zz_new, zz_more. The form keeps them as they are, and a save sends them back.',
      );
      expect(screen.getByRole('link', { name: 'Open Config' })).toHaveAttribute(
        'href',
        expect.stringMatching(/\/config$/),
      );
      await press('Save');
      expect(screen.getByText('Nothing to save.')).toBeInTheDocument();
      type('Name', 'mine');
      await press('Save');
      expect(await review()).toHaveTextContent('zz_new, zz_more stay as they are: this console does not know them.');
      await press('Confirm save');
      expect(await screen.findByText('Saved policy geo-vn.')).toBeInTheDocument();
      expect(puts(srv)[0]?.body).toEqual({ ...NEWER, name: 'mine' });
    });

    it('is not spoken of when there is none', async () => {
      await openEdit();
      type('Name', 'mine');
      await press('Save');
      expect(await review()).not.toHaveTextContent('does not know');
      await press('Back to edit');
      expect(screen.queryByText(/this console does not know/)).toBeNull();
    });

    it('is theirs after a 412, whichever version stays: no one changed it here', async () => {
      const { srv } = await openEdit(NEWER, { putAnswers: [refusal(412, 'precondition_failed', 'changed')] });
      type('Name', 'mine');
      await press('Save');
      await review();
      const theirs = { ...GEO, name: 'theirs', zz_new: { max: 9 }, zz_third: 1 } as unknown as Policy;
      srv.policies = [theirs];
      srv.etag = '"p7"';
      await press('Confirm save');
      await userEvent.click(await screen.findByRole('button', { name: 'Overwrite with mine' }));
      expect(await screen.findByText('Saved policy geo-vn.')).toBeInTheDocument();
      expect(puts(srv)[1]?.body).toEqual({ ...theirs, name: 'mine' });
    });
  });

  describe('a 412 keeps the draft and offers Overwrite with mine or Load theirs', () => {
    const DIALOG = 'Someone saved policy geo-vn after you opened it.';

    async function conflict() {
      const ui = await openEdit(GEO, { putAnswers: [refusal(412, 'precondition_failed', 'changed')] });
      type('Name', 'mine');
      await press('Save');
      await review();
      ui.srv.policies = [{ ...GEO, name: 'theirs' }];
      ui.srv.etag = '"p7"';
      await press('Confirm save');
      const dlg = await screen.findByRole('dialog', { name: DIALOG });
      expect(box('Name')).toHaveValue('mine');
      return { ...ui, dlg };
    }

    it('Overwrite with mine reads the new ETag and saves the draft', async () => {
      const { srv, dlg, history } = await conflict();
      const before = srv.calls.length;
      await userEvent.click(within(dlg).getByRole('button', { name: 'Overwrite with mine' }));
      expect(await screen.findByText('Saved policy geo-vn.')).toBeInTheDocument();
      expect(srv.calls.slice(before, before + 2)).toEqual([
        { method: 'GET', path: '/api/v1/policies/geo-vn', ifMatch: null },
        { method: 'PUT', path: '/api/v1/policies/geo-vn', ifMatch: '"p7"', body: { ...GEO, name: 'mine' } },
      ]);
      expect(history.at(-1)).toBe('/policies/geo-vn');
    });

    it('Load theirs replaces the draft', async () => {
      const { srv, dlg } = await conflict();
      await userEvent.click(within(dlg).getByRole('button', { name: 'Load theirs' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(box('Name')).toHaveValue('theirs');
      expect(screen.queryByRole('button', { name: 'Discard changes' })).toBeNull();
      expect(puts(srv)).toHaveLength(1);
      // The next save goes against theirs.
      type('Name', 'mine2');
      await press('Save');
      await review();
      await press('Confirm save');
      expect(await screen.findByText('Saved policy geo-vn.')).toBeInTheDocument();
      expect(puts(srv)[1]?.ifMatch).toBe('"p7"');
    });

    it('closing it keeps the draft', async () => {
      await conflict();
      await userEvent.keyboard('{Escape}');
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(box('Name')).toHaveValue('mine');
    });

    it('a policy deleted meanwhile says so, and the draft is kept', async () => {
      const { srv, dlg } = await conflict();
      srv.policies = [];
      await userEvent.click(within(dlg).getByRole('button', { name: 'Overwrite with mine' }));
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Policy geo-vn was deleted after you opened it. Your draft is kept here: copy what you need into a new policy.',
      );
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(box('Name')).toHaveValue('mine');
      expect(puts(srv)).toHaveLength(1);
    });

    it('a policy saved once more while mine is sent says so, and the next Overwrite goes against that one', async () => {
      const { srv, dlg } = await conflict();
      const overwrite = () => userEvent.click(within(dlg).getByRole('button', { name: 'Overwrite with mine' }));
      expect(within(dlg).queryByRole('alert')).toBeNull();
      srv.putAnswers = [refusal(412, 'precondition_failed', 'changed')];
      await overwrite();
      expect(await within(dlg).findByRole('alert')).toHaveTextContent(
        'Someone saved it again before your version went in, so nothing was overwritten. Your draft is kept: choose again.',
      );
      expect(box('Name')).toHaveValue('mine');
      srv.etag = '"p8"';
      await overwrite();
      expect(await screen.findByText('Saved policy geo-vn.')).toBeInTheDocument();
      expect(puts(srv).map((c) => c.ifMatch)).toEqual(['"p1"', '"p7"', '"p8"']);
    });

    it('a stored policy that cannot be read says why in the dialog, and either choice can be tried again', async () => {
      const { srv, dlg } = await conflict();
      srv.getAnswers = [refusal(500, 'internal', 'cannot read: token=abc123')];
      await userEvent.click(within(dlg).getByRole('button', { name: 'Load theirs' }));
      expect(await within(dlg).findByRole('alert')).toHaveTextContent('cannot read: token=xxxxx');
      expect(box('Name')).toHaveValue('mine');
      expect(puts(srv)).toHaveLength(1);
      await userEvent.click(within(dlg).getByRole('button', { name: 'Overwrite with mine' }));
      expect(await screen.findByText('Saved policy geo-vn.')).toBeInTheDocument();
    });

    it('an overwrite the server refuses for its rules goes back to the draft, begun on theirs from then on', async () => {
      const { srv, dlg } = await conflict();
      srv.putAnswers = [
        refusal(422, 'invalid_config', 'the config is invalid', ['policies[0] (geo-vn).name: too odd']),
      ];
      await userEvent.click(within(dlg).getByRole('button', { name: 'Overwrite with mine' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(box('Name')).toHaveAccessibleDescription(/too odd$/);
      type('Name', 'mine2');
      await press('Save');
      // Compared with theirs, and sent with their ETag: no second 412.
      const changes = within(await review()).getByRole('region', { name: 'What changes' });
      expect(within(changes).getByRole('textbox', { name: 'Stored' })).toHaveTextContent('theirs');
      await press('Confirm save');
      expect(await screen.findByText('Saved policy geo-vn.')).toBeInTheDocument();
      expect(puts(srv).at(-1)).toMatchObject({ ifMatch: '"p7"', body: { name: 'mine2' } });
    });
  });

  /** Edits the name and confirms, the PUT answered with res. */
  async function refusedWith(res: Response) {
    const ui = await openEdit(GEO, { putAnswers: [res] });
    type('Name', 'mine');
    await press('Save');
    await review();
    await press('Confirm save');
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Review the save' })).toBeNull());
    return ui;
  }

  it('config_changed keeps the draft', async () => {
    const { srv } = await refusedWith(refusal(409, 'config_changed', 'the config file changed on disk; reload first'));
    expect(screen.getByRole('alert')).toHaveTextContent(
      'The config changed on the server while saving. Your draft is kept: save again.',
    );
    expect(box('Name')).toHaveValue('mine');
    // The server takes no edit until it reads the file again: that is offered here, after a question.
    await press('Reload from disk');
    const dlg = screen.getByRole('dialog', { name: 'Reload the config from disk?' });
    expect(srv.calls.some((c) => c.path === '/api/v1/reload')).toBe(false);
    await userEvent.click(within(dlg).getByRole('button', { name: 'Reload from disk' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(srv.calls.find((c) => c.path === '/api/v1/reload')?.method).toBe('POST');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(box('Name')).toHaveValue('mine');
  });

  it('a 422 about another entry marks no control, and links to Config', async () => {
    const other = 'policies[1] (other).allow_ips[0]: "x" is no address or CIDR';
    await refusedWith(refusal(422, 'invalid_config', 'the config is invalid', [other]));
    expect(within(summary()).getByText(other)).toBeInTheDocument();
    expect(within(summary()).queryByRole('button')).toBeNull();
    expect(box('Allowed addresses')).not.toHaveAttribute('aria-invalid', 'true');
    expect(summary()).toHaveTextContent(
      'The config has errors outside this policy. Fix them in Config, then save again.',
    );
    expect(within(summary()).getByRole('link', { name: 'Config' })).toHaveAttribute('href', '/config');
    expect(box('Name')).toHaveValue('mine');
    // The next Save starts anew: what it finds is on this page, and nothing sends to Config.
    await userEvent.type(box('Allowed addresses'), 'x');
    await press('Save');
    expect(within(summary()).getByRole('button')).toHaveTextContent('Allowed addresses');
    expect(summary()).not.toHaveTextContent('outside this policy');
    expect(within(summary()).queryByRole('link', { name: 'Config' })).toBeNull();
  });

  it('a 422 about a GeoIP file that cannot be opened sends to Config too', async () => {
    await refusedWith(
      refusal(422, 'invalid_config', 'the config is invalid', ['sessions.geoip_db: the file cannot be opened']),
    );
    expect(summary()).toHaveTextContent(
      'The config has errors outside this policy. Fix them in Config, then save again.',
    );
  });

  it('a 413 says to shorten the lists', async () => {
    await refusedWith(refusal(413, 'too_large', 'too large'));
    expect(screen.getByRole('alert')).toHaveTextContent('The policy is too large for the server: shorten its lists.');
  });

  it('any other error is the message of the server, redacted', async () => {
    await refusedWith(refusal(500, 'config_write_failed', 'not written: token=abc123'));
    expect(screen.getByRole('alert')).toHaveTextContent('not written: token=xxxxx');
    expect(box('Name')).toHaveValue('mine');
  });

  it('a 422 puts each line on its control', async () => {
    const country = 'policies[0] (geo-vn).allow_countries: needs sessions.geoip_db';
    const token = 'policies[0] (geo-vn).require_token: needs token_secret or sessions.token_secret';
    const domain = 'policies[0] (geo-vn).allowed_domains[0]: bad host token=abc123';
    await refusedWith(
      refusal(422, 'invalid_config', 'the config is invalid', [country, token, domain, 'other token=abc123']),
    );
    expect(box('Allowed page domains')).toHaveAccessibleDescription(/bad host token=xxxxx$/);
    expect(within(summary()).getByRole('button', { name: /bad host token=xxxxx$/ })).toBeInTheDocument();
    expect(box('Allowed countries')).toHaveAccessibleDescription(/needs sessions\.geoip_db$/);
    expect(screen.getByRole('checkbox', { name: 'Require a play token' })).toHaveAccessibleDescription(
      /needs token_secret or sessions\.token_secret$/,
    );
    expect(within(summary()).getByText('other token=xxxxx')).toBeInTheDocument();
    expect(within(summary()).queryByRole('link', { name: 'Config' })).toBeNull();
    expect(summary()).toHaveFocus();
    expect(box('Name')).toHaveValue('mine');
  });

  it('the leave guard holds a changed draft', async () => {
    const { history } = await openEdit();
    type('Name', 'mine');
    await userEvent.click(screen.getByRole('link', { name: 'geo-vn' }));
    const dlg = screen.getByRole('dialog', { name: 'Leave without saving?' });
    expect(dlg).toHaveTextContent('Your edits to policy geo-vn are not saved.');
    await userEvent.click(within(dlg).getByRole('button', { name: 'Stay' }));
    expect(history.at(-1)).toBe('/policies/geo-vn/edit');
    // Undone by hand, it holds nothing.
    type('Name', 'Vietnam only');
    await userEvent.click(screen.getByRole('link', { name: 'geo-vn' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(history.at(-1)).toBe('/policies/geo-vn');
  });

  it('a clean draft follows a later read; a changed one keeps what it was begun on', async () => {
    const { srv, client } = await openEdit();
    const again = async (name: string, etag: string) => {
      srv.policies = [{ ...GEO, name }];
      srv.etag = etag;
      await act(() => client.invalidateQueries());
    };
    await again('Second', '"p5"');
    await waitFor(() => expect(box('Name')).toHaveValue('Second'));
    type('Name', 'mine');
    await again('Third', '"p6"');
    expect(box('Name')).toHaveValue('mine');
    await press('Save');
    await review();
    await press('Confirm save');
    await waitFor(() => expect(puts(srv)).toHaveLength(1));
    expect(puts(srv)[0]?.ifMatch).toBe('"p5"');
  });

  it('a draft kept when the session ended comes back after signing in', async () => {
    const { unmount } = await openEdit();
    type('Name', 'mine');
    act(() => signOut('expired'));
    unmount();
    await openEdit();
    expect(box('Name')).toHaveValue('mine');
    const back = /^Your edits from before you were signed out are back\./;
    expect(screen.getByText(back)).toBeInTheDocument();
    // Edited further, they are still those edits; once discarded, what is typed next is not.
    type('Name', 'mine2');
    expect(screen.getByText(back)).toBeInTheDocument();
    await press('Discard changes');
    type('Name', 'new');
    expect(screen.getByRole('button', { name: 'Discard changes' })).toBeInTheDocument();
    expect(screen.queryByText(back)).toBeNull();
  });

  it('a kept draft that loses to theirs at a 412: what is typed next is a new edit', async () => {
    const { unmount } = await openEdit();
    type('Name', 'mine');
    act(() => signOut('expired'));
    unmount();
    const { srv } = await openEdit(GEO, { putAnswers: [refusal(412, 'precondition_failed', 'changed')] });
    const back = /^Your edits from before you were signed out are back\./;
    expect(screen.getByText(back)).toBeInTheDocument();
    await press('Save');
    await review();
    srv.policies = [{ ...GEO, name: 'theirs' }];
    srv.etag = '"p7"';
    await press('Confirm save');
    const dlg = await screen.findByRole('dialog', { name: 'Someone saved policy geo-vn after you opened it.' });
    await userEvent.click(within(dlg).getByRole('button', { name: 'Load theirs' }));
    await waitFor(() => expect(box('Name')).toHaveValue('theirs'));
    type('Name', 'theirs2');
    expect(screen.getByRole('button', { name: 'Discard changes' })).toBeInTheDocument();
    expect(screen.queryByText(back)).toBeNull();
  });

  it('a policy that is not there says so', async () => {
    await signInAs('editor');
    policyServer();
    renderUi(<PolicyEditor code="x" />);
    expect(await screen.findByText('No policy named x.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
  });

  it('an older server: neither editor opens, and both say it has none', async () => {
    await signInAs('editor');
    mockFetch(noRoute);
    const first = renderUi(<PolicyEditor />);
    expect(await screen.findByText(NO_POLICIES)).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).toBeNull();
    first.unmount();
    renderUi(<PolicyEditor code="x" />);
    expect(await screen.findByText(NO_POLICIES)).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).toBeNull();
  });
});

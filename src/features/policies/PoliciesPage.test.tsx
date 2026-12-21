import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { signOut } from '../../api/session';
import { MASK } from '../../lib/redact';
import { json, mockFetch } from '../../test/http';
import { noRoute, policyServer, refusal } from '../../test/policyServer';
import { renderUi, signInAs } from '../../test/render';
import { policy } from '../../test/v201';
import PoliciesPage from './PoliciesPage';
import { NO_POLICIES } from './rules';

afterEach(() => signOut('user'));

const LIST = [
  policy('office', { require_token: true }),
  policy('geo-vn', {
    name: 'Vietnam ?token=abcdef',
    require_token: true,
    token_secret: MASK,
    allow_countries: ['vn'],
    deny_ips: ['10.0.0.0/8', '::1'],
  }),
];

const open = () => renderUi(<PoliciesPage />, { path: '/policies' });

describe('PoliciesPage', () => {
  it('lists policies by code with token and rules', async () => {
    await signInAs('editor');
    policyServer({ policies: LIST });
    open();
    expect(screen.getByRole('heading', { level: 1, name: 'Playback policies' })).toBeInTheDocument();
    const table = await screen.findByRole('table', { name: 'Playback policies' });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((h) => h.textContent),
    ).toEqual(['Code', 'Name', 'Token', 'Rules', 'Actions']);
    const rows = within(table)
      .getAllByRole('row')
      .slice(1)
      .map((r) =>
        within(r)
          .getAllByRole('cell')
          .slice(0, 4)
          .map((c) => c.textContent),
      );
    expect(rows).toEqual([
      // A name is the server's text: shown redacted.
      ['geo-vn', 'Vietnam ?token=xxxxx', 'Required, own secret', 'Deny 2 address rules · Allow VN'],
      ['office', '', 'Required, server secret', 'No rules'],
    ]);
    expect(within(table).getByRole('link', { name: 'geo-vn' })).toHaveAttribute('href', '/policies/geo-vn');
  });

  it('a viewer sees no actions', async () => {
    await signInAs('viewer');
    policyServer({ policies: LIST });
    open();
    const table = await screen.findByRole('table', { name: 'Playback policies' });
    expect(within(table).queryByRole('columnheader', { name: 'Actions' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Actions for/ })).toBeNull();
    expect(screen.queryByRole('link', { name: 'New policy' })).toBeNull();
  });

  it('an editor makes a policy from the header, and edits one from its row', async () => {
    const user = userEvent.setup();
    await signInAs('editor');
    policyServer({ policies: LIST });
    const { history } = open();
    expect(screen.getByRole('link', { name: 'New policy' })).toHaveAttribute('href', '/policies/new');
    await user.click(await screen.findByRole('button', { name: 'Actions for geo-vn' }));
    await user.click(screen.getByRole('link', { name: 'Edit' }));
    expect(history.at(-1)).toBe('/policies/geo-vn/edit');
  });

  it('the row actions are placed fixed', async () => {
    const user = userEvent.setup();
    await signInAs('editor');
    policyServer({ policies: LIST });
    open();
    const toggle = await screen.findByRole('button', { name: 'Actions for geo-vn' });
    await user.click(toggle);
    const panel = document.getElementById(toggle.getAttribute('aria-controls') ?? '');
    expect(panel).toHaveStyle({ position: 'fixed' });
    expect(within(panel as HTMLElement).getByRole('button', { name: 'Delete' })).toBeInTheDocument();
  });

  it('Delete in the row actions asks, deletes the policy with its ETag, and takes its row out', async () => {
    const user = userEvent.setup();
    await signInAs('editor');
    const srv = policyServer({ policies: LIST });
    open();
    await user.click(await screen.findByRole('button', { name: 'Actions for geo-vn' }));
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    const dlg = screen.getByRole('dialog', { name: 'Delete policy geo-vn?' });
    await user.click(within(dlg).getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('Deleted policy geo-vn.')).toBeInTheDocument();
    expect(srv.calls.filter((c) => c.method === 'DELETE')).toEqual([
      { method: 'DELETE', path: '/api/v1/policies/geo-vn', ifMatch: '"p1"' },
    ]);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.queryByRole('link', { name: 'geo-vn' })).toBeNull();
    expect(screen.getByRole('link', { name: 'office' })).toBeInTheDocument();
  });

  it('a policy that changed after the list was read is not deleted, and Read again shows it as it is', async () => {
    const user = userEvent.setup();
    await signInAs('editor');
    const srv = policyServer({ policies: LIST });
    open();
    await user.click(await screen.findByRole('button', { name: 'Actions for office' }));
    srv.policies = [policy('office', { name: 'Head office' })];
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    const dlg = screen.getByRole('dialog');
    await user.click(within(dlg).getByRole('button', { name: 'Delete' }));
    expect(await within(dlg).findByRole('alert')).toHaveTextContent(
      'Someone changed policy office since you opened it. Read it again before deleting.',
    );
    expect(srv.calls.some((c) => c.method === 'DELETE')).toBe(false);
    await user.click(within(dlg).getByRole('button', { name: 'Read again' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(await screen.findByRole('cell', { name: 'Head office' })).toBeInTheDocument();
  });

  it('an older server: the Policies page says it has none', async () => {
    await signInAs('editor');
    mockFetch(noRoute);
    open();
    expect(await screen.findByRole('heading', { name: NO_POLICIES })).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('link', { name: 'New policy' })).toBeNull();
  });

  it('an empty list says so', async () => {
    await signInAs('viewer');
    policyServer();
    open();
    expect(await screen.findByRole('heading', { name: 'No playback policies yet.' })).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('a failed read shows its error, and Retry reads again', async () => {
    const user = userEvent.setup();
    await signInAs('viewer');
    let fail = true;
    mockFetch(() => (fail ? refusal(500, 'internal', 'internal error') : json(200, { policies: LIST })));
    open();
    // The app's retry policy is off in tests: the first failure shows.
    expect(await screen.findByRole('alert')).toHaveTextContent('internal error');
    fail = false;
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('link', { name: 'office' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

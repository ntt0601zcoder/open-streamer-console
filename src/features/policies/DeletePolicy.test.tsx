import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { signOut } from '../../api/session';
import { headerOf, mockFetch } from '../../test/http';
import { policyServer, refusal } from '../../test/policyServer';
import { renderUi, signInAs } from '../../test/render';
import { policy } from '../../test/v201';
import { DeletePolicy } from './DeletePolicy';

afterEach(() => signOut('user'));

/** The dialog as the policy's page opens it, with Delete pressed; answer answers the DELETE. */
async function pressed(answer: Response | null) {
  const user = userEvent.setup();
  await signInAs('editor');
  const srv = policyServer({ policies: [policy('geo-vn')], deleteAnswer: answer });
  const onDone = vi.fn();
  const ui = renderUi(<DeletePolicy policy={policy('geo-vn')} etag={'"p7"'} onDone={onDone} />, {
    path: '/policies/geo-vn',
  });
  const invalidated = vi.spyOn(ui.client, 'invalidateQueries');
  const dlg = () => screen.getByRole('dialog', { name: 'Delete policy geo-vn?' });
  expect(dlg()).toHaveTextContent(
    'This cannot be undone. A stream or template that names it must stop naming it first.',
  );
  const go = within(dlg()).getByRole('button', { name: 'Delete' });
  expect(go).toHaveClass('btn-danger');
  await user.click(go);
  return { user, srv, onDone, dlg, invalidated, ...ui };
}

describe('DeletePolicy', () => {
  it('204: toasts and goes to the list, having sent the ETag', async () => {
    const { srv, history, onDone } = await pressed(null);
    expect(await screen.findByText('Deleted policy geo-vn.')).toBeInTheDocument();
    expect(srv.calls.filter((c) => c.method === 'DELETE')).toEqual([
      { method: 'DELETE', path: '/api/v1/policies/geo-vn', ifMatch: '"p7"' },
    ]);
    // The page's ETag is enough: nothing is read before it.
    expect(srv.calls[0]?.method).toBe('DELETE');
    expect(history.at(-1)).toBe('/policies');
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('sends the ETag read when it opened, not one the page read since', async () => {
    const user = userEvent.setup();
    await signInAs('editor');
    const srv = policyServer({ policies: [policy('geo-vn')] });
    const ui = renderUi(<DeletePolicy policy={policy('geo-vn')} etag={'"p7"'} onDone={() => {}} />, {
      path: '/policies/geo-vn',
    });
    ui.rerender(<DeletePolicy policy={policy('geo-vn', { name: 'New' })} etag={'"p8"'} onDone={() => {}} />);
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(srv.calls.find((c) => c.method === 'DELETE')?.ifMatch).toBe('"p7"'));
  });

  it('the 409 policy_in_use list links each stream to its editor', async () => {
    const { user, dlg, onDone, history } = await pressed(
      refusal(409, 'policy_in_use', 'the policy is in use', ['stream cam1', 'stream cam2', 'template cams']),
    );
    expect(await screen.findByText('Policy geo-vn is in use. Remove it from these first:')).toBeInTheDocument();
    const links = within(dlg()).getAllByRole('link');
    expect(links.map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['Stream cam1', '/streams/cam1/edit'],
      ['Stream cam2', '/streams/cam2/edit'],
      ['Template cams (in Config)', '/config'],
    ]);
    // Only Close: the header's and the footer's.
    expect(
      within(dlg())
        .getAllByRole('button')
        .map((b) => b.getAttribute('aria-label') ?? b.textContent),
    ).toEqual(['Close', 'Close']);
    expect(within(dlg()).queryByText(/cannot be undone/)).toBeNull();
    expect(history.at(-1)).toBe('/policies/geo-vn');
    await user.click(within(dlg()).getAllByRole('button', { name: 'Close' }).at(-1) as HTMLElement);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("a list the server cut short says how many more, and links to the policy's page", async () => {
    const { user, dlg, onDone } = await pressed(
      refusal(409, 'policy_in_use', 'the policy is in use', ['stream cam1', 'and 1052 more']),
    );
    expect(await screen.findByText('Policy geo-vn is in use. Remove it from these first:')).toBeInTheDocument();
    const last = within(dlg()).getAllByRole('listitem').at(-1) as HTMLElement;
    expect(last).toHaveTextContent("and 1,052 more: see the policy's page");
    const link = within(last).getByRole('link', { name: "and 1,052 more: see the policy's page" });
    expect(link).toHaveAttribute('href', '/policies/geo-vn');
    await user.click(link);
    // Already on that page: the dialog goes, so the page shows.
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('412: says it changed, and Read again reads it and closes', async () => {
    const { user, dlg, onDone, client } = await pressed(refusal(412, 'precondition_failed', 'the document changed'));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Someone changed policy geo-vn since you opened it. Read it again before deleting.',
    );
    expect(within(dlg()).queryByRole('button', { name: 'Delete' })).toBeNull();
    const spy = vi.spyOn(client, 'invalidateQueries');
    await user.click(within(dlg()).getByRole('button', { name: 'Read again' }));
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls.map((c) => c[0]?.queryKey?.slice(2))).toEqual(
      expect.arrayContaining([['policies'], ['policy', 'geo-vn'], ['policy-status', 'geo-vn']]),
    );
  });

  it('404: it was already deleted', async () => {
    const { history, onDone, invalidated } = await pressed(refusal(404, 'not_found', 'no such policy'));
    expect(await screen.findByText('Policy geo-vn was already deleted.')).toBeInTheDocument();
    // The list forgets it now, not at its next read.
    expect(invalidated.mock.calls.map((c) => c[0]?.queryKey?.slice(2))).toEqual(
      expect.arrayContaining([['policies'], ['policy', 'geo-vn'], ['policy-status', 'geo-vn']]),
    );
    expect(history.at(-1)).toBe('/policies');
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('409 config_changed: says to read the policy again', async () => {
    const { dlg, onDone } = await pressed(refusal(409, 'config_changed', 'the config file changed on disk'));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The config changed on the server: read the policy again, then delete.',
    );
    expect(within(dlg()).getByRole('button', { name: 'Read again' })).toBeInTheDocument();
    expect(onDone).not.toHaveBeenCalled();
  });

  it("any other refusal shows the server's words, and Delete may be pressed again", async () => {
    const { user, srv, dlg } = await pressed(refusal(500, 'config_write_failed', 'the config could not be written'));
    expect(await screen.findByRole('alert')).toHaveTextContent('the config could not be written');
    srv.deleteAnswer = null;
    await user.click(within(dlg()).getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('Deleted policy geo-vn.')).toBeInTheDocument();
  });

  it('a 422 names what is wrong outside the policy, redacted, and links to Config', async () => {
    const line = 'templates[0] (cams).outputs.hls: want true or false, token=abc123';
    const { user, srv, dlg, onDone } = await pressed(
      refusal(422, 'invalid_config', 'the config is invalid', [line, 'streams[2] (cam9) was left out']),
    );
    const alert = await within(dlg()).findByRole('alert');
    expect(alert).toHaveTextContent('templates[0] (cams).outputs.hls: want true or false, token=xxxxx');
    expect(dlg()).toHaveTextContent(
      'The config has errors outside this policy. Fix them in Config, then delete again.',
    );
    const link = within(dlg()).getByRole('link', { name: 'Config' });
    expect(link).toHaveAttribute('href', '/config');
    expect(onDone).not.toHaveBeenCalled();
    // Mended elsewhere meanwhile: Delete tries again.
    srv.deleteAnswer = null;
    await user.click(within(dlg()).getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('Deleted policy geo-vn.')).toBeInTheDocument();
  });

  it('cancelled while the server works, the delete still toasts but takes nobody away', async () => {
    const user = userEvent.setup();
    await signInAs('editor');
    let answer: (r: Response) => void = () => {};
    const { calls } = mockFetch(() => new Promise<Response>((r) => (answer = r)));
    const ui = renderUi(<DeletePolicy policy={policy('geo-vn')} etag={'"p7"'} onDone={() => {}} />, {
      path: '/policies/geo-vn',
    });
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    expect(headerOf(calls[0]?.init ?? {}, 'If-Match')).toBe('"p7"');
    ui.rerender(<p>elsewhere</p>);
    await act(async () => answer(new Response(null, { status: 204 })));
    await waitFor(() => expect(screen.getByText('Deleted policy geo-vn.')).toBeInTheDocument());
    expect(ui.history.at(-1)).toBe('/policies/geo-vn');
  });
});

import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { signOut } from '../../api/session';
import { headerOf, json, mockFetch } from '../../test/http';
import { renderUi, signInAs } from '../../test/render';
import type { StreamRow } from './rows';
import { StreamTable } from './StreamTable';

afterEach(() => signOut('user'));

const row = (name: string, o: Partial<StreamRow> = {}): StreamRow => ({
  name,
  kind: 'configured',
  disabled: false,
  state: 'running',
  served: [name],
  viewers: 0,
  ...o,
});

const ROWS: StreamRow[] = [
  row('cam2', { state: 'no_input', lastError: 'input 1: timeout', viewers: 0 }),
  row('cam1', { viewers: 12, template: 'prot', activeInput: 'rtmp://src/cam1' }),
  row('lobby', { state: 'disabled', disabled: true }),
  row('live-a', { kind: 'runtime', template: 'pub', viewers: 3 }),
  row('cam10', { state: 'backoff' }),
];

const table = () => screen.getByRole('table', { name: 'Streams' });
const names = () =>
  within(table())
    .getAllByRole('row')
    .slice(1)
    .map((tr) => tr.getAttribute('data-name'));

describe('StreamTable', () => {
  // Its own timeout: jsdom's cost for 1000 rows grows under the parallel suite's load. The
  // assertions are relative (a refresh against the first render), never a fixed time.
  it('renders 1000 streams', async () => {
    await signInAs('viewer');
    const many = Array.from({ length: 1000 }, (_, i) => row(`s${String(i).padStart(4, '0')}`, { viewers: i }));
    const t0 = performance.now();
    const { rerender } = renderUi(<StreamTable rows={many} />);
    const first = performance.now() - t0;
    // getAllByRole is slow over 1000 rows in jsdom; the DOM count is the point.
    expect(table().querySelectorAll('tbody tr')).toHaveLength(1000);
    expect(screen.getByText('1,000 streams', { selector: 'p' })).toBeInTheDocument();
    // A refresh that changes one row renders that row only, so it costs far less than the first render.
    const t1 = performance.now();
    rerender(<StreamTable rows={many.map((r, i) => (i === 500 ? { ...r, viewers: 1 } : { ...r }))} />);
    const refresh = performance.now() - t1;
    expect(refresh).toBeLessThan(first);
    expect(table().querySelector('tr[data-name="s0500"] td.num')).toHaveTextContent(/^1$/);
    // 15 s still timed out under the full gate's load on a shared machine (T16): a generous bound,
    // since the test asserts no absolute time.
  }, 60_000);

  it('a refresh with the same values keeps the row elements', async () => {
    await signInAs('viewer');
    const { rerender } = renderUi(<StreamTable rows={ROWS} />);
    const before = screen.getByRole('link', { name: 'cam1' }).closest('tr');
    rerender(<StreamTable rows={ROWS.map((r) => ({ ...r, served: [...r.served] }))} />);
    expect(screen.getByRole('link', { name: 'cam1' }).closest('tr')).toBe(before);
    rerender(<StreamTable rows={ROWS.map((r) => (r.name === 'cam1' ? { ...r, viewers: 13 } : r))} />);
    expect(
      within(screen.getByRole('link', { name: 'cam1' }).closest('tr') as HTMLElement).getByText('13'),
    ).toBeVisible();
  });

  it('cells: lamp, link, template, input, served, viewers, last error', async () => {
    await signInAs('viewer');
    renderUi(<StreamTable rows={ROWS} />);
    const cam1 = screen.getByRole('link', { name: 'cam1' }).closest('tr') as HTMLElement;
    expect(screen.getByRole('link', { name: 'cam1' })).toHaveAttribute('href', '/streams/cam1');
    expect(cam1).toHaveTextContent('running');
    expect(cam1).toHaveTextContent('prot');
    expect(cam1).toHaveTextContent('rtmp://src/cam1');
    expect(cam1).toHaveTextContent('12');
    const cam2 = screen.getByRole('link', { name: 'cam2' }).closest('tr') as HTMLElement;
    expect(cam2).toHaveTextContent('no input');
    expect(cam2).toHaveTextContent('input 1: timeout');
  });

  it('filter by text and state', async () => {
    await signInAs('viewer');
    const user = userEvent.setup();
    renderUi(<StreamTable rows={ROWS} />);
    expect(names()).toEqual(['cam2', 'cam1', 'lobby', 'live-a', 'cam10']);

    await user.type(screen.getByRole('searchbox', { name: 'Filter streams' }), 'CAM1');
    await waitFor(() => expect(names()).toEqual(['cam1', 'cam10']));
    expect(screen.getByText('2 of 5 streams', { selector: 'p' })).toBeInTheDocument();

    await user.clear(screen.getByRole('searchbox', { name: 'Filter streams' }));
    await user.type(screen.getByRole('searchbox', { name: 'Filter streams' }), 'pub');
    await waitFor(() => expect(names()).toEqual(['live-a']));

    await user.clear(screen.getByRole('searchbox', { name: 'Filter streams' }));
    await user.selectOptions(screen.getByRole('combobox', { name: 'State' }), 'no_input');
    await waitFor(() => expect(names()).toEqual(['cam2']));

    await user.selectOptions(screen.getByRole('combobox', { name: 'State' }), 'trouble');
    await waitFor(() => expect(names()).toEqual(['cam2', 'cam10']));

    await user.selectOptions(screen.getByRole('combobox', { name: 'State' }), '');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Kind' }), 'runtime');
    await waitFor(() => expect(names()).toEqual(['live-a']));
    await user.selectOptions(screen.getByRole('combobox', { name: 'Kind' }), 'configured');
    await waitFor(() => expect(names()).toEqual(['cam2', 'cam1', 'lobby', 'cam10']));

    await user.selectOptions(screen.getByRole('combobox', { name: 'State' }), 'stopped');
    await waitFor(() => expect(screen.getByText('No stream matches this filter.')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Clear the filter' }));
    await waitFor(() => expect(names()).toHaveLength(5));
  });

  it('a filter change announces the count politely', async () => {
    await signInAs('viewer');
    const user = userEvent.setup();
    renderUi(<StreamTable rows={ROWS} />);
    await user.selectOptions(screen.getByRole('combobox', { name: 'State' }), 'no_input');
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('1 of 5 streams'));
  });

  it('under StrictMode, mounting says nothing; a filter change says the count once', async () => {
    await signInAs('viewer');
    const user = userEvent.setup();
    renderUi(<StreamTable rows={ROWS} />, { strict: true });
    await act(async () => {});
    expect(screen.getByRole('status').textContent).toBe('');
    await user.selectOptions(screen.getByRole('combobox', { name: 'State' }), 'no_input');
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('1 of 5 streams'));
  });

  it('sort by name and state', async () => {
    await signInAs('viewer');
    const user = userEvent.setup();
    renderUi(<StreamTable rows={ROWS} />);
    const header = (n: RegExp) => within(table()).getByRole('columnheader', { name: n });

    await user.click(within(header(/Name/)).getByRole('button'));
    expect(header(/Name/)).toHaveAttribute('aria-sort', 'ascending');
    expect(names()).toEqual(['cam1', 'cam2', 'cam10', 'live-a', 'lobby']);
    await user.click(within(header(/Name/)).getByRole('button'));
    expect(names()).toEqual(['lobby', 'live-a', 'cam10', 'cam2', 'cam1']);

    await user.click(within(header(/State/)).getByRole('button'));
    expect(header(/State/)).toHaveAttribute('aria-sort', 'ascending');
    expect(header(/Name/)).not.toHaveAttribute('aria-sort');
    expect(names()).toEqual(['cam2', 'cam10', 'cam1', 'live-a', 'lobby']);

    await user.click(within(header(/Viewers/)).getByRole('button'));
    await user.click(within(header(/Viewers/)).getByRole('button'));
    expect(header(/Viewers/)).toHaveAttribute('aria-sort', 'descending');
    expect(names()[0]).toBe('cam1');
  });

  it('runtime rows carry a Runtime badge and no Delete', async () => {
    await signInAs('editor');
    renderUi(<StreamTable rows={ROWS} />);
    const live = screen.getByRole('link', { name: 'live-a' }).closest('tr') as HTMLElement;
    expect(within(live).getByText('Runtime')).toBeInTheDocument();
    expect(within(live).queryByRole('button', { name: /Delete/ })).toBeNull();
    const cam1 = screen.getByRole('link', { name: 'cam1' }).closest('tr') as HTMLElement;
    expect(within(cam1).queryByText('Runtime')).toBeNull();
    expect(within(cam1).getByRole('button', { name: 'Delete cam1' })).toBeInTheDocument();
  });

  it('New stream for editors only', async () => {
    await signInAs('editor');
    const { unmount } = renderUi(<StreamTable rows={ROWS} />);
    expect(screen.getByRole('link', { name: 'New stream' })).toHaveAttribute('href', '/new-stream');
    unmount();
    signOut('user');

    await signInAs('viewer');
    renderUi(<StreamTable rows={ROWS} />);
    expect(screen.queryByRole('link', { name: 'New stream' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Delete/ })).toBeNull();
  });

  it('Delete asks for the name, deletes, toasts and refreshes', async () => {
    await signInAs('editor');
    const user = userEvent.setup();
    const { calls } = mockFetch(() => new Response(null, { status: 204 }));
    renderUi(<StreamTable rows={ROWS} />);
    await user.click(screen.getByRole('button', { name: 'Delete cam1' }));
    const dialog = screen.getByRole('dialog', { name: 'Delete cam1?' });
    expect(dialog).toHaveTextContent('Its viewers are cut off');
    const confirm = within(dialog).getByRole('button', { name: 'Delete' });
    expect(confirm).toBeDisabled();
    await user.type(within(dialog).getByRole('textbox'), 'cam1');
    await user.click(confirm);
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Deleted cam1'));
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe('http://10.0.0.5:8081/api/v1/streams/cam1');
    expect(calls[0]?.init.method).toBe('DELETE');
    expect(headerOf(calls[0]?.init ?? {}, 'If-Match')).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('a refused Delete keeps the dialog and shows why', async () => {
    await signInAs('editor');
    const user = userEvent.setup();
    mockFetch(() =>
      json(409, { error: { code: 'config_changed', message: 'the config file was edited: reload it first' } }),
    );
    renderUi(<StreamTable rows={ROWS} />);
    await user.click(screen.getByRole('button', { name: 'Delete cam1' }));
    const dialog = screen.getByRole('dialog', { name: 'Delete cam1?' });
    await user.type(within(dialog).getByRole('textbox'), 'cam1');
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('the config file was edited: reload it first');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    await act(async () => {});
  });
});

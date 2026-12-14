import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { Link } from 'wouter';
import { POLL_MS } from '../api/queries';
import { signOut } from '../api/session';
import { LeaveGuardHost } from '../app/leaveGuard';
import { recordsDvr } from '../features/play/dvrWindow';
import { json, mockFetch } from '../test/http';
import { renderUi, signInAs } from '../test/render';
import { fakeServer, RESOLVED } from '../test/streamServer';
import { status } from '../test/streams';
import { StreamDetail } from './StreamDetail';

afterEach(() => signOut('user'));

const runtimeResolved = { ...RESOLVED, name: 'cams-c1' };
const runtimeServer = (o: Parameters<typeof fakeServer>[0] = {}) =>
  fakeServer({
    raw: null,
    resolved: runtimeResolved,
    status: status('cams-c1', { runtime: true, template: 'cams' }),
    ...o,
  });

describe('StreamDetail', () => {
  it("a runtime stream's detail has no Edit and no Delete, but has Make permanent and Kick publisher (editor)", async () => {
    await signInAs('editor');
    const srv = runtimeServer({ publishers: ['p1'] });
    renderUi(<StreamDetail name="cams-c1" />);
    expect(await screen.findByRole('button', { name: 'Make permanent' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Kick publisher' })).toBeInTheDocument();
    expect(screen.getByText('Runtime', { selector: '.badge' })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Edit' })).toBeNull();
    expect(screen.queryByRole('tab', { name: 'JSON' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();

    const u = userEvent.setup();
    await u.click(screen.getByRole('button', { name: 'Kick publisher' }));
    await u.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Kick publisher' }));
    expect(await screen.findByText('Kicked the publisher of cams-c1')).toBeInTheDocument();
    expect(srv.calls.filter((c) => c.method === 'DELETE').map((c) => c.path)).toEqual(['/api/v1/sessions/p1']);

    await u.click(screen.getByRole('button', { name: 'Make permanent' }));
    const dlg = await screen.findByRole('dialog', { name: 'Make cams-c1 permanent?' });
    expect(dlg).toHaveTextContent('its publishers need a publish token');
    expect(dlg).toHaveTextContent('it keeps template cams');
    expect(dlg).toHaveTextContent('a unit the template adds later is still inherited');
    await u.click(within(dlg).getByRole('button', { name: 'Make permanent' }));
    await waitFor(() => expect(srv.puts).toHaveLength(1));
    expect(srv.puts[0]).toEqual({ path: '/api/v1/streams/cams-c1', body: runtimeResolved, ifMatch: null });
    expect(await screen.findByText('Made cams-c1 permanent: it is in the config now')).toBeInTheDocument();
    // Its record now exists, so the page turns into a configured stream's.
    expect(await screen.findByRole('tab', { name: 'Edit' })).toBeInTheDocument();
  });

  it('a configured stream with a publish:// input offers Kick publisher to editors', async () => {
    await signInAs('editor');
    const pub = { name: 'cam1', inputs: [{ url: 'publish://' }], outputs: { hls: true } };
    const srv = fakeServer({ raw: pub, resolved: pub, publishers: ['p9'] });
    renderUi(<StreamDetail name="cam1" />);
    const u = userEvent.setup();
    await u.click(await screen.findByRole('button', { name: 'Kick publisher' }));
    await u.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Kick publisher' }));
    expect(await screen.findByText('Kicked the publisher of cam1')).toBeInTheDocument();
    const list = srv.calls.find((c) => c.path === '/api/v1/sessions');
    expect(list).toBeDefined();
    expect(srv.calls.filter((c) => c.method === 'DELETE').map((c) => c.path)).toEqual(['/api/v1/sessions/p9']);
    // Still a configured stream: Edit and Delete stay.
    expect(screen.getByRole('button', { name: 'Delete' })).toBeInTheDocument();
  });

  it('a configured stream without a publish:// input has no Kick publisher', async () => {
    await signInAs('editor');
    fakeServer();
    renderUi(<StreamDetail name="cam1" />);
    await screen.findByRole('tab', { name: 'Edit' });
    expect(screen.queryByRole('button', { name: 'Kick publisher' })).toBeNull();
  });

  it('a runtime stream with no publisher says so', async () => {
    await signInAs('editor');
    runtimeServer();
    renderUi(<StreamDetail name="cams-c1" />);
    const u = userEvent.setup();
    await u.click(await screen.findByRole('button', { name: 'Kick publisher' }));
    await u.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Kick publisher' }));
    expect(await screen.findByText('No publisher was connected to cams-c1')).toBeInTheDocument();
  });

  it('a viewer sees Overview and Document, and no write control', async () => {
    await signInAs('viewer');
    fakeServer();
    const { client } = renderUi(<StreamDetail name="cam1" />);
    const tabs = await screen.findAllByRole('tab');
    expect(tabs.map((t) => t.textContent)).toEqual(['Overview', 'Document']);
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
    // The template is plain text: a viewer can't open Config.
    expect(screen.queryByRole('link', { name: 'cams' })).toBeNull();
    expect(screen.getByText('cams', { selector: '.sd-template .mono' })).toBeInTheDocument();
    // The status is the live read.
    const st = client
      .getQueryCache()
      .findAll()
      .find((q) => q.queryKey.at(-2) === 'status');
    expect(st?.options).toMatchObject({ refetchInterval: POLL_MS });
    expect(await screen.findByText('Input in use')).toBeInTheDocument();
  });

  it('unsaved edits register with the leave guard, and come back after a forced sign-out', async () => {
    await signInAs('editor');
    fakeServer();
    const u = userEvent.setup();
    const first = renderUi(
      <>
        <Link href="/streams">Streams</Link>
        <StreamDetail name="cam1" />
        <LeaveGuardHost />
      </>,
      { path: '/streams/cam1' },
    );
    await u.click(await screen.findByRole('tab', { name: 'Edit' }));
    await u.type(screen.getByLabelText('Language tag'), 'en');
    expect(await screen.findByRole('tab', { name: 'Edit (unsaved)' })).toBeInTheDocument();
    await u.click(screen.getByRole('link', { name: 'Streams' }));
    const ask = await screen.findByRole('dialog', { name: 'Leave without saving?' });
    expect(ask).toHaveTextContent('Your edits to cam1 are not saved.');
    await u.click(within(ask).getByRole('button', { name: 'Stay' }));
    expect(first.history.at(-1)).toBe('/streams/cam1');

    act(() => signOut('expired'));
    first.unmount();
    await signInAs('editor');
    fakeServer();
    renderUi(<StreamDetail name="cam1" />, { path: '/streams/cam1' });
    await u.click(await screen.findByRole('tab', { name: 'Edit (unsaved)' }));
    expect(screen.getByLabelText('Language tag')).toHaveValue('en');
    expect(
      screen.getByText('Your edits from before you were signed out are back. They are not saved yet.'),
    ).toBeInTheDocument();
  });

  it('a viewer of a runtime stream gets no action', async () => {
    await signInAs('viewer');
    runtimeServer();
    renderUi(<StreamDetail name="cams-c1" />);
    expect(await screen.findByText('Runtime', { selector: '.badge' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Make permanent' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Kick publisher' })).toBeNull();
  });

  it('an editor gets a link to the template in Config, and the Overview facts', async () => {
    await signInAs('editor');
    fakeServer({
      status: status('cam1', {
        template: 'cams',
        sessions: { hls: 3, dash: 1 },
        last_error: 'input 1: rtmp://u:secret@src.example/live failed',
        last_error_at: '2026-12-07T08:00:00Z',
        tracks: [{ track: 0, kind: 'video', codec: 'h264' }],
        transcoder: { pid: 7, spawns: 1, exits: 0, encoder_fallbacks: 0, encoder_refusals: 0, thumbnails: 2 },
      }),
    });
    renderUi(<StreamDetail name="cam1" />);
    expect(await screen.findByRole('link', { name: 'cams' })).toHaveAttribute('href', '/config');
    expect(await screen.findByText('HLS 3, DASH 1')).toBeInTheDocument();
    expect(screen.getByText('video h264')).toBeInTheDocument();
    expect(screen.getByText(/rtmp:\/\/xxxxx@src.example/)).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('secret');
    // The thumbnail is read because the resolved stream makes one.
    expect(await screen.findByText('No thumbnail yet.')).toBeInTheDocument();
  });

  it('recordsDvr: a resolved dvr.retention_hours above 0', () => {
    expect(recordsDvr({ name: 'a', dvr: { retention_hours: 24 } })).toBe(true);
    expect(recordsDvr({ name: 'a', dvr: { retention_hours: 0 } })).toBe(false);
    expect(recordsDvr({ name: 'a', dvr: {} })).toBe(false);
    expect(recordsDvr({ name: 'a' })).toBe(false);
  });

  it.each(['viewer', 'editor'] as const)(
    'a %s gets a DVR link when the stream records through its template',
    async (role) => {
      await signInAs(role);
      // RAW writes no dvr; its template cams gives the resolved stream 24 h.
      fakeServer();
      renderUi(<StreamDetail name="cam1" />);
      expect(await screen.findByRole('link', { name: 'DVR' })).toHaveAttribute('href', '/dvr/cam1');
    },
  );

  it('the Play region comes before the tabs', async () => {
    await signInAs('editor');
    fakeServer();
    renderUi(<StreamDetail name="cam1" />);
    const play = await screen.findByRole('region', { name: 'Play' });
    const tabs = screen.getByRole('tablist');
    expect(play.compareDocumentPosition(tabs) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Overview no longer holds it: one Play region on the page.
    expect(screen.getAllByRole('region', { name: 'Play' })).toHaveLength(1);
  });

  it('a runtime stream has its Play region before the tabs too', async () => {
    await signInAs('viewer');
    runtimeServer();
    renderUi(<StreamDetail name="cams-c1" />);
    const play = await screen.findByRole('region', { name: 'Play' });
    expect(play.compareDocumentPosition(screen.getByRole('tablist')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('a stream that does not record has no DVR link', async () => {
    await signInAs('editor');
    const off = { ...RESOLVED, dvr: { retention_hours: 0 } };
    fakeServer({ resolved: off });
    renderUi(<StreamDetail name="cam1" />);
    expect(await screen.findByRole('tab', { name: 'Edit' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'DVR' })).toBeNull();
  });

  it('a runtime stream that records gets a DVR link too (viewer)', async () => {
    await signInAs('viewer');
    runtimeServer();
    renderUi(<StreamDetail name="cams-c1" />);
    expect(await screen.findByRole('link', { name: 'DVR' })).toHaveAttribute('href', '/dvr/cams-c1');
  });

  it('a name with no stream and no runtime stream says so', async () => {
    await signInAs('viewer');
    fakeServer({ raw: null, resolved: null, status: null });
    renderUi(<StreamDetail name="gone" />);
    expect(await screen.findByRole('heading', { name: 'No stream named gone' })).toBeInTheDocument();
  });

  it('a failed read shows the error with Retry', async () => {
    await signInAs('viewer');
    const { calls } = mockFetch(() => json(500, { error: { code: 'internal', message: 'internal error' } }));
    renderUi(<StreamDetail name="cam1" />);
    expect(await screen.findByRole('alert')).toHaveTextContent('internal error');
    const before = calls.length;
    await userEvent.setup().click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(calls.length).toBeGreaterThan(before));
  });
});

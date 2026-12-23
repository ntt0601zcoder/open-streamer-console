import { act, renderHook, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { feedState, setFeedState } from '../api/freshness';
import { POLL_MS, SAFETY_POLL_MS } from '../api/queries';
import { signOut } from '../api/session';
import { recordsDvr } from '../features/play/dvrWindow';
import { forgetInputMemos, useInputMemos } from '../features/streams/health';
import { tagsIn } from '../features/streams/labels';
import { json, mockFetch } from '../test/http';
import { renderUi, signInAs } from '../test/render';
import { fakeServer, RAW, RESOLVED } from '../test/streamServer';
import { status } from '../test/streams';
import { inputStat, statsStatus } from '../test/v201';
import { formatDateTime } from '../ui/format';
import { StreamDetail } from './StreamDetail';

afterEach(() => {
  signOut('user');
  forgetInputMemos();
  vi.useRealTimers();
});

const runtimeResolved = { ...RESOLVED, name: 'cams-c1' };
const runtimeServer = (o: Parameters<typeof fakeServer>[0] = {}) =>
  fakeServer({
    raw: null,
    resolved: runtimeResolved,
    status: status('cams-c1', { runtime: true, template: 'cams' }),
    ...o,
  });

// The page renders the player, the Now card and every configuration card: a full parallel run can take
// the first case past 5 s while the modules load, so the cases get more room.
describe('StreamDetail', { timeout: 15_000 }, () => {
  it('a runtime stream has no Edit link and no Delete, but has Make permanent and Kick publisher (editor)', async () => {
    await signInAs('editor');
    const srv = runtimeServer({ publishers: ['p1'] });
    renderUi(<StreamDetail name="cams-c1" />);
    expect(await screen.findByRole('button', { name: 'Make permanent' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Kick publisher' })).toBeInTheDocument();
    expect(screen.getByText('Runtime', { selector: '.badge' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Edit' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^(Disable|Enable)$/ })).toBeNull();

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
    expect(await screen.findByRole('link', { name: 'Edit' })).toBeInTheDocument();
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
    await screen.findByRole('link', { name: 'Edit' });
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

  it('a viewer sees the Configuration cards and no Edit link, Disable, Delete or Kick', async () => {
    await signInAs('viewer');
    fakeServer({ raw: { ...RAW, inputs: [{ url: 'publish://' }] } });
    const { client } = renderUi(<StreamDetail name="cam1" />);
    expect(await screen.findByRole('heading', { level: 2, name: 'Configuration' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Outputs' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Edit' })).toBeNull();
    for (const b of ['Delete', 'Disable', 'Enable', 'Kick publisher'])
      expect(screen.queryByRole('button', { name: b })).toBeNull();
    // The template is plain text: a viewer can't open Config.
    expect(screen.queryByRole('link', { name: 'cams' })).toBeNull();
    expect(screen.getByText('cams', { selector: '.sd-template .font-monospace' })).toBeInTheDocument();
    // The status is the live read.
    const st = client
      .getQueryCache()
      .findAll()
      .find((q) => q.queryKey.at(-2) === 'status');
    expect(st?.options).toMatchObject({ refetchInterval: POLL_MS });
    expect(await screen.findByRole('region', { name: 'Now' })).toHaveTextContent('Input 1 of 1');
  });

  it('a viewer of a runtime stream gets no action', async () => {
    await signInAs('viewer');
    runtimeServer();
    renderUi(<StreamDetail name="cams-c1" />);
    expect(await screen.findByText('Runtime', { selector: '.badge' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Make permanent' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Kick publisher' })).toBeNull();
  });

  it('a title shows with the name beside it, the description with its line breaks, and each tag links to the list', async () => {
    await signInAs('viewer');
    const labels = {
      title: 'Kênh Bóng Đá',
      description: 'Sân <b>Mỹ Đình</b>\nrtmp://u:secret@h/a',
      tags: ['thể thao', 'HD'],
    };
    fakeServer({ raw: { ...RAW, ...labels } });
    renderUi(<StreamDetail name="cam1" />);
    const h1 = await screen.findByRole('heading', { level: 1, name: 'Kênh Bóng Đá cam1' });
    expect(within(h1).getByText('cam1')).toHaveClass('mono');
    // Text, never markup, and redacted.
    const text = document.querySelector('.sd-description p');
    expect(text?.textContent).toBe('Sân <b>Mỹ Đình</b>\nrtmp://xxxxx@h/a');
    expect(screen.queryByRole('button', { name: 'Show the whole description' })).toBeNull();
    const tags = within(screen.getByRole('list', { name: 'Tags' })).getAllByRole('link');
    expect(tags.map((a) => a.textContent)).toEqual(['thể thao', 'HD']);
    expect(tagsIn(new URLSearchParams(tags[0]?.getAttribute('href')?.split('?')[1]))).toEqual(['thể thao']);
  });

  it('without them the header is the name, as before', async () => {
    await signInAs('viewer');
    fakeServer();
    renderUi(<StreamDetail name="cam1" />);
    expect(await screen.findByRole('heading', { level: 1, name: 'cam1' })).toHaveClass('font-monospace');
    expect(document.querySelector('.sd-description')).toBeNull();
    expect(screen.queryByRole('list', { name: 'Tags' })).toBeNull();
  });

  it('a long description is folded until asked for', async () => {
    await signInAs('viewer');
    fakeServer({ raw: { ...RAW, description: 'một\nhai\nba\nbốn\nnăm' } });
    renderUi(<StreamDetail name="cam1" />);
    const more = await screen.findByRole('button', { name: 'Show the whole description' });
    const text = document.querySelector('.sd-description p');
    expect(text).toHaveAttribute('data-folded');
    await userEvent.click(more);
    expect(text).not.toHaveAttribute('data-folded');
    expect(screen.getByRole('button', { name: 'Show less' })).toHaveAttribute('aria-expanded', 'true');
  });

  it('Restart: for an editor of a stream that is not disabled, a runtime one too, on a v2.0.1 server only', async () => {
    const button = () => screen.queryByRole('button', { name: 'Restart' });
    const open = async (role: 'editor' | 'viewer', o: Parameters<typeof fakeServer>[0]) => {
      await signInAs(role);
      const srv = fakeServer(o);
      const ui = renderUi(<StreamDetail name={o?.raw === null ? 'cams-c1' : 'cam1'} />);
      expect(await screen.findByRole('region', { name: 'Now' })).toHaveTextContent('Input 1 of 1');
      return { srv, ...ui };
    };
    const now = statsStatus('cam1');
    let ui = await open('editor', { status: now });
    expect(button()).toBeInTheDocument();
    ui.unmount();
    ui = await open('viewer', { status: now });
    expect(button()).toBeNull();
    ui.unmount();
    ui = await open('editor', { raw: { ...RAW, disabled: true }, status: now });
    expect(button()).toBeNull();
    ui.unmount();
    // Its status has no pinned_input: a v2.0.0 server, which has no such route.
    ui = await open('editor', { status: status('cam1') });
    expect(button()).toBeNull();
    ui.unmount();
    await open('editor', {
      raw: null,
      resolved: runtimeResolved,
      status: statsStatus('cams-c1', { runtime: true, template: 'cams' }),
    });
    expect(button()).toBeInTheDocument();
  });

  it('the push targets show on the Now card of a v2.0.1 server, with a switch where there is a record to edit', async () => {
    const push = { push: [{ url: 'rtmp://h/a/ab' }] };
    const card = async () => {
      const now = await screen.findByRole('region', { name: 'Now' });
      await waitFor(() => expect(now).toHaveTextContent('Input 1 of 1'));
      return within(now);
    };
    await signInAs('editor');
    const srv = fakeServer({
      raw: { ...RAW, outputs: push },
      resolved: { ...RESOLVED, outputs: push },
      status: statsStatus('cam1'),
    });
    let ui = renderUi(<StreamDetail name="cam1" />);
    expect((await card()).getByRole('checkbox', { name: 'Push 1' })).toBeChecked();
    // The switch is a PUT against the record the page read: a change made elsewhere is met by its ETag.
    const user = userEvent.setup();
    await user.click((await card()).getByRole('checkbox', { name: 'Push 1' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Switch off' }));
    await waitFor(() => expect(srv.puts).toHaveLength(1));
    expect(srv.puts[0]?.ifMatch).toBe('"e1"');
    ui.unmount();
    fakeServer({ raw: { ...RAW, outputs: push }, resolved: { ...RESOLVED, outputs: push } });
    ui = renderUi(<StreamDetail name="cam1" />);
    expect((await card()).queryByRole('list', { name: 'Push destinations' })).toBeNull();
    ui.unmount();
    fakeServer({
      raw: null,
      resolved: { ...runtimeResolved, outputs: push },
      status: statsStatus('cams-c1', { runtime: true, template: 'cams' }),
    });
    renderUi(<StreamDetail name="cams-c1" />);
    const now = await card();
    expect(now.getByRole('list', { name: 'Push destinations' })).toHaveTextContent('Push 1');
    expect(now.queryByRole('checkbox')).toBeNull();
  });

  it('an editor gets a link to the template in Config', async () => {
    await signInAs('editor');
    fakeServer();
    renderUi(<StreamDetail name="cam1" />);
    // It opens Config's Templates tab with the cursor on that template.
    expect(await screen.findByRole('link', { name: 'cams' })).toHaveAttribute('href', '/config?tab=templates&t=cams');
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

  it('the Play region comes before the Configuration heading', async () => {
    await signInAs('editor');
    fakeServer();
    renderUi(<StreamDetail name="cam1" />);
    const play = await screen.findByRole('region', { name: 'Play' });
    const config = screen.getByRole('heading', { level: 2, name: 'Configuration' });
    expect(play.compareDocumentPosition(config) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // One Play region on the page.
    expect(screen.getAllByRole('region', { name: 'Play' })).toHaveLength(1);
  });

  it('a runtime stream has its Play region before the Configuration heading too', async () => {
    await signInAs('viewer');
    runtimeServer();
    renderUi(<StreamDetail name="cams-c1" />);
    const play = await screen.findByRole('region', { name: 'Play' });
    const config = screen.getByRole('heading', { level: 2, name: 'Configuration' });
    expect(play.compareDocumentPosition(config) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('the page has no tablist', async () => {
    await signInAs('editor');
    fakeServer();
    renderUi(<StreamDetail name="cam1" />);
    await screen.findByRole('heading', { level: 2, name: 'Configuration' });
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(screen.queryByRole('tab')).toBeNull();
  });

  it('the Play region and the Now card come before the Configuration heading', async () => {
    await signInAs('viewer');
    fakeServer();
    renderUi(<StreamDetail name="cam1" />);
    const play = await screen.findByRole('region', { name: 'Play' });
    const now = screen.getByRole('region', { name: 'Now' });
    const config = screen.getByRole('heading', { level: 2, name: 'Configuration' });
    expect(play.compareDocumentPosition(now) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(now.compareDocumentPosition(config) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(play.closest('.col-xl-8')).not.toBeNull();
    expect(now.closest('.col-xl-4')).not.toBeNull();
  });

  it("an editor's Edit links to /streams/<name>/edit", async () => {
    await signInAs('editor');
    fakeServer();
    renderUi(<StreamDetail name="cam1" />);
    expect(await screen.findByRole('link', { name: 'Edit' })).toHaveAttribute('href', '/streams/cam1/edit');
    expect(screen.getByRole('link', { name: 'Streams' })).toHaveAttribute('href', '/streams');
    // Each Configuration card has its own Edit link, to its section.
    expect(await screen.findByRole('link', { name: 'Edit Outputs' })).toHaveAttribute(
      'href',
      '/streams/cam1/edit?section=outputs',
    );
  });

  it('an editor of a configured stream gets Disable, or Enable when disabled; a runtime stream gets neither', async () => {
    await signInAs('editor');
    fakeServer();
    const one = renderUi(<StreamDetail name="cam1" />);
    expect(await screen.findByRole('button', { name: 'Disable' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Enable' })).toBeNull();
    one.unmount();

    fakeServer({ raw: { ...RAW, disabled: true } });
    const two = renderUi(<StreamDetail name="cam1" />);
    expect(await screen.findByRole('button', { name: 'Enable' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Disable' })).toBeNull();
    two.unmount();

    runtimeServer();
    renderUi(<StreamDetail name="cams-c1" />);
    await screen.findByRole('button', { name: 'Make permanent' });
    expect(screen.queryByRole('button', { name: /^(Disable|Enable)$/ })).toBeNull();
  });

  it('Disable from the stream page still says "Disabled: the stream stopped"', async () => {
    await signInAs('editor');
    const srv = fakeServer({ putAnswers: [json(200, { stream: { ...RAW, disabled: true }, applied: 'stopped' })] });
    renderUi(<StreamDetail name="cam1" />);
    const u = userEvent.setup();
    await u.click(await screen.findByRole('button', { name: 'Disable' }));
    await u.click(
      within(await screen.findByRole('dialog', { name: 'Disable cam1?' })).getByRole('button', { name: 'Disable' }),
    );
    await waitFor(() => expect(srv.puts).toHaveLength(1));
    expect(srv.puts[0]?.body.disabled).toBe(true);
    expect(await screen.findByText('Disabled: the stream stopped')).toBeInTheDocument();
    expect(screen.queryByText('Saved: the stream stays disabled.')).toBeNull();
  });

  it('the uptime badge reads "up …" and is absent between runs', async () => {
    await signInAs('viewer');
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-07T11:12:00Z'));
    fakeServer();
    const one = renderUi(<StreamDetail name="cam1" />);
    const badge = await screen.findByText('up 3 h 12 min');
    expect(badge).toHaveClass('badge');
    expect(badge).toHaveAttribute('title', `Up since ${formatDateTime('2026-12-07T08:00:00Z')}`);
    one.unmount();

    fakeServer({ status: status('cam1', { template: 'cams', since: null, state: 'backoff' }) });
    const two = renderUi(<StreamDetail name="cam1" />);
    await screen.findByRole('region', { name: 'Now' });
    expect(screen.queryByText(/^up /)).toBeNull();
    two.unmount();

    // Up only while running: a generation still starting (its inputs dead from the start) is not up.
    fakeServer({ status: status('cam1', { template: 'cams', state: 'starting', active_input: -1 }) });
    renderUi(<StreamDetail name="cam1" />);
    await screen.findByRole('region', { name: 'Now' });
    expect(screen.queryByText(/^up /)).toBeNull();
  });

  it('relative times on the page follow the clock: every live read redraws them, 30 s apart at most with the feed open', async () => {
    await signInAs('viewer');
    const was = feedState();
    setFeedState('open');
    try {
      vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
      vi.setSystemTime(new Date('2026-12-07T11:12:00Z'));
      fakeServer({
        status: status('cam1', {
          template: 'cams',
          last_error: 'transcoder: exited 1',
          last_error_at: '2026-12-07T11:07:00Z',
        }),
      });
      renderUi(<StreamDetail name="cam1" />);
      expect(await screen.findByText('up 3 h 12 min')).toBeInTheDocument();
      const now = screen.getByRole('region', { name: 'Now' });
      expect(within(now).getByText('5 min ago')).toBeInTheDocument();
      // The same status read again (the safety poll): nothing in it changed, yet the times move on.
      await act(() => vi.advanceTimersByTimeAsync(SAFETY_POLL_MS * 2));
      expect(await screen.findByText('up 3 h 13 min')).toBeInTheDocument();
      expect(within(now).getByText('6 min ago')).toBeInTheDocument();
    } finally {
      setFeedState(was);
    }
  });

  it('the header shows Degraded beside the lamp for a stream running on input 2', async () => {
    await signInAs('viewer');
    fakeServer({
      status: status('cam1', {
        template: 'cams',
        inputs: ['rtmp://a.example/x', 'rtmp://b.example/y'],
        active_input: 1,
      }),
    });
    renderUi(<StreamDetail name="cam1" />);
    const meta = (await screen.findByText('Degraded')).closest('.sd-meta') as HTMLElement;
    expect(meta).not.toBeNull();
    const badges = [...meta.querySelectorAll('.badge')];
    const lamp = badges.findIndex((b) => b.classList.contains('lamp'));
    const label = badges.findIndex((b) => b.textContent?.startsWith('Degraded'));
    expect(label).toBe(lamp + 1);
    expect(meta).toHaveTextContent('On input 2, a backup: input 1 is not in use.');
  });

  it('a generation the list saw 10 s ago is no longer measuring, though the server clock is 2 minutes ahead', async () => {
    const dead = statsStatus('cam1', {
      since: new Date(Date.now() + 120_000).toISOString(),
      input_stats: [inputStat(0, { state: 'active', bitrate_kbps: 0 })],
    });
    await signInAs('viewer');
    fakeServer({ status: dead });
    const page = renderUi(<StreamDetail name="cam1" />);
    const now = () => screen.findByRole('region', { name: 'Now' });
    await waitFor(async () => expect(await now()).toHaveTextContent('Measuring…'));
    page.unmount();
    // The memory the Streams list shares: this generation was first seen 10 s ago.
    forgetInputMemos();
    const { result } = renderHook(() => useInputMemos());
    result.current.note(dead, Date.now() - 10_000);
    renderUi(<StreamDetail name="cam1" />);
    await waitFor(async () => expect(await now()).toHaveTextContent('No media from the active input'));
    expect(await now()).not.toHaveTextContent('Measuring…');
  });

  it('a stream whose only input fails reads Exhausted in the header and the Now card', async () => {
    await signInAs('viewer');
    fakeServer({
      status: status('cam1', {
        template: 'cams',
        state: 'starting',
        active_input: -1,
        last_error: 'input 0: refused',
        last_error_at: '2026-12-07T08:00:00Z',
      }),
    });
    renderUi(<StreamDetail name="cam1" />);
    const meta = (await screen.findByText('Exhausted')).closest('.sd-meta');
    expect(meta).not.toBeNull();
    const now = screen.getByRole('region', { name: 'Now' });
    expect(now).toHaveTextContent('No input in use · 1 of 1 failed');
    expect(within(now).getByText('Input 1')).toHaveClass('os-chip');
    // The Inputs card reads Failed for it.
    const inputs = screen.getByRole('region', { name: 'Inputs' });
    expect(within(inputs).getByText('Failed')).toBeInTheDocument();
  });

  it('Sessions and Recent events come after the configuration and before the documents', async () => {
    await signInAs('viewer');
    fakeServer({ publishers: ['p1'] });
    renderUi(<StreamDetail name="cam1" />);
    const sessions = await screen.findByRole('region', { name: 'Sessions' });
    const events = screen.getByRole('region', { name: 'Recent events' });
    const config = screen.getByRole('heading', { level: 2, name: 'Configuration' });
    const docs = screen.getByText('Documents: as written and as it runs');
    expect(config.compareDocumentPosition(sessions) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(sessions.compareDocumentPosition(events) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(events.compareDocumentPosition(docs) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(sessions.closest('.col-xl-7')).not.toBeNull();
    expect(events.closest('.col-xl-5')).not.toBeNull();
    expect(sessions).toHaveTextContent("This page's own player is one of these sessions.");
    // The stream's own sessions, read with the stream fixed.
    expect(await within(sessions).findByRole('table', { name: 'Sessions of cam1' })).toBeInTheDocument();
    expect(await within(sessions).findByText('1 session')).toBeInTheDocument();
  });

  it('the documents are in a closed details', async () => {
    await signInAs('viewer');
    fakeServer();
    renderUi(<StreamDetail name="cam1" />);
    const summary = await screen.findByText('Documents: as written and as it runs');
    const details = summary.closest('details') as HTMLDetailsElement;
    expect(details).toHaveClass('sd-docs');
    expect(details.open).toBe(false);
    expect(within(details).getByRole('region', { name: 'As written', hidden: true })).toBeInTheDocument();
    // The configuration comes before it.
    const config = screen.getByRole('heading', { level: 2, name: 'Configuration' });
    expect(config.compareDocumentPosition(details) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('a stream that does not record has no DVR link', async () => {
    await signInAs('editor');
    const off = { ...RESOLVED, dvr: { retention_hours: 0 } };
    fakeServer({ resolved: off });
    renderUi(<StreamDetail name="cam1" />);
    expect(await screen.findByRole('link', { name: 'Edit' })).toBeInTheDocument();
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

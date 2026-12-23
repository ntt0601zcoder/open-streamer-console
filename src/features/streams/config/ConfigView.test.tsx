import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import type { Stream } from '../../../api/queries';
import { signOut } from '../../../api/session';
import { json, mockFetch } from '../../../test/http';
import { noRoute, policyServer, refusal } from '../../../test/policyServer';
import { renderUi, signInAs } from '../../../test/render';
import { status } from '../../../test/streams';
import { inputStat, policy, statsStatus } from '../../../test/v201';
import { ConfigView, SectionBody } from './ConfigView';
import { FIELD_PATHS, SECTIONS } from './sections';
import { INPUT_COLUMNS, type LiveFacts, type SectionView, type ViewColumn } from './values';

afterEach(() => signOut('user'));

/** A stream that sets every field, so that every section shows each of its paths. */
const FULL: Stream = {
  name: 'cam1',
  title: 'Front gate',
  description: 'Line one\nLine two',
  tags: ['outdoor'],
  template: 'cams',
  disabled: false,
  inputs: [
    { url: 'rtsp://cam.example/1', timeout_sec: 5, program: 1, pids: [256], headers: { Authorization: 'xxxxx' } },
    { url: 'rtmp://u:xxxxx@backup.example/live/1' },
  ],
  layout: ['video', 'audio'],
  audio_language: 'en',
  outputs: {
    hls: true,
    dash: true,
    httpts: false,
    rtmp: true,
    rtsp: false,
    srt: true,
    play_auth: true,
    srt_passphrase: 'xxxxx',
    push: [{ url: 'rtmp://yt.example/live/xxxxx', name: 'yt' }],
  },
  transcode: {
    renditions: [
      {
        label: 'hd',
        copy: false,
        codec: 'h264',
        profile: 'main',
        level: '4.0',
        width: 1280,
        height: 720,
        resize_mode: 'crop',
        framerate: '25',
        bitrate_kbps: 2500,
        max_bitrate_kbps: 3000,
        encoder: 'x264',
        preset: 'fast',
        b_frames: 2,
        no_fallback: false,
      },
    ],
    audio: { copy: false, bitrate_kbps: 96, channels: 2, sample_rate: 44100, gain_db: 3 },
    video: { deinterlace: 'auto' },
    watermark: {
      text: 'Cam',
      image: 'logo',
      font: 'font1',
      position: 'br',
      margin_x_pct: 2.5,
      margin_y_pct: 0,
      opacity_pct: 80,
      size_pct: 10,
      time_zone: 'Asia/Ho_Chi_Minh',
    },
  },
  dvr: { retention_hours: 24, max_size_mb: 1000, renditions: 'first' },
  live: { segment_sec: 4, window_segments: 12 },
  thumbnail: { interval_sec: 10, height: 240, quality: 70 },
  playback_policy: 'geo',
};

/** cam1 as stored: it writes its inputs and outputs, and inherits everything else from cams. */
const RAW: Stream = { name: 'cam1', template: 'cams', inputs: FULL.inputs, outputs: FULL.outputs };

const LIVE: LiveFacts = { status: status('cam1', { active_input: 1, sessions: { hls: 2 } }), failed: [] };

/** The path a data-path names, with its list indexes written []. */
const norm = (p: string) => p.replace(/\.\d+(?=\.|$)/g, '[]');

describe('ConfigView', () => {
  it('every section is a region named by its title, in order, under the Configuration h2 (cards are h3)', async () => {
    await signInAs('editor');
    renderUi(<ConfigView name="cam1" raw={RAW} resolved={FULL} live={LIVE} runtime={false} />);
    const h2 = screen.getByRole('heading', { level: 2, name: 'Configuration' });
    const h3s = screen.getAllByRole('heading', { level: 3 });
    expect(h3s.map((h) => h.textContent)).toEqual(SECTIONS.map((s) => s.title));
    for (const s of SECTIONS) {
      const region = screen.getByRole('region', { name: s.title });
      expect(h2.compareDocumentPosition(region) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(region.closest(`[data-section="${s.id}"]`)).not.toBeNull();
    }
    expect(screen.getByText(/Values as the stream runs them\. Each unit says/)).toHaveTextContent(
      'or inherits it from template cams.',
    );
    // Inputs, Transcoder and Push destinations take the whole row.
    for (const id of ['inputs', 'transcoder', 'push'])
      expect(document.querySelector(`[data-section="${id}"]`)).toHaveClass('col-12');
    expect(document.querySelector('[data-section="dvr"]')).toHaveClass('col-lg-6');
    // From 1920 px the half-row cards go three to a row (streams.css, .sc-grid).
    expect(document.querySelector('[data-section="dvr"]')?.parentElement).toHaveClass('row', 'row-cards', 'sc-grid');
  });

  it('an editor of a configured stream gets an Edit link on each card, to that section of the editor; a viewer and a runtime stream get none', async () => {
    await signInAs('editor');
    const r = renderUi(<ConfigView name="cam1" raw={RAW} resolved={FULL} live={LIVE} runtime={false} />);
    for (const s of SECTIONS)
      expect(
        within(screen.getByRole('region', { name: s.title })).getByRole('link', { name: `Edit ${s.title}` }),
      ).toHaveAttribute('href', `/streams/cam1/edit?section=${s.id}`);
    r.unmount();
    const rt = renderUi(<ConfigView name="cam1" raw={RAW} resolved={FULL} live={LIVE} runtime />);
    expect(screen.queryByRole('link', { name: /^Edit / })).toBeNull();
    rt.unmount();
    await signInAs('viewer');
    renderUi(<ConfigView name="cam1" raw={RAW} resolved={FULL} live={LIVE} runtime={false} />);
    expect(screen.queryByRole('link', { name: /^Edit / })).toBeNull();
  });

  it('every FIELD_PATHS entry has a row or a column', async () => {
    await signInAs('editor');
    const { container } = renderUi(<ConfigView name="cam1" raw={RAW} resolved={FULL} live={LIVE} runtime={false} />);
    const shown = new Set(
      [...container.querySelectorAll('.datagrid-item[data-path], th[data-path]')].flatMap((e) =>
        norm(e.getAttribute('data-path') ?? '').split(' '),
      ),
    );
    for (const p of FIELD_PATHS) expect(shown, p).toContain(p);
  });

  it('a column appended to INPUT_COLUMNS renders as one more th and one more cell per row', async () => {
    await signInAs('editor');
    const extra: ViewColumn<NonNullable<Stream['inputs']>[number]> = {
      id: 'health',
      header: 'Health',
      cell: (_, i) => ({ text: `ok ${i + 1}` }),
    };
    renderUi(
      <ConfigView
        name="cam1"
        raw={RAW}
        resolved={FULL}
        live={LIVE}
        runtime={false}
        columns={[...INPUT_COLUMNS, extra]}
      />,
    );
    const table = within(screen.getByRole('region', { name: 'Inputs' })).getByRole('table');
    const heads = within(table).getAllByRole('columnheader');
    expect(heads).toHaveLength(INPUT_COLUMNS.length + 1);
    expect(heads.at(-1)).toHaveTextContent('Health');
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows.map((r) => r.lastElementChild?.textContent)).toEqual(['ok 1', 'ok 2']);
    expect(within(table).getByText('In use')).toBeInTheDocument();
  });

  it('an inherited unit says "inherited from <t>"; an own one "own"', async () => {
    await signInAs('editor');
    renderUi(<ConfigView name="cam1" raw={RAW} resolved={FULL} live={LIVE} runtime={false} />);
    expect(within(screen.getByRole('region', { name: 'Inputs' })).getByText('own')).toBeInTheDocument();
    expect(
      within(screen.getByRole('region', { name: 'Recording (DVR)' })).getByText('inherited from cams'),
    ).toBeInTheDocument();
    const prot = screen.getByRole('region', { name: 'Play protection' });
    expect(prot).toHaveTextContent('Part of outputs:');
    // Two units in one card: each mark names its unit.
    const tracks = screen.getByRole('region', { name: 'Tracks and language' });
    expect(tracks).toHaveTextContent('layout');
    expect(tracks).toHaveTextContent('audio_language');
  });

  it('the Transcoder card marks where Video comes from; a server without it gets no mark', async () => {
    await signInAs('editor');
    const r = renderUi(<ConfigView name="cam1" raw={RAW} resolved={FULL} live={LIVE} runtime={false} />);
    const mark = () =>
      [...document.querySelectorAll('[data-section="transcoder"] .sc-mark')].find((m) =>
        m.textContent?.startsWith('transcode.video'),
      );
    expect(mark()).toHaveTextContent('transcode.video inherited from cams');
    r.unmount();
    const old: Stream = { ...FULL, transcode: { ...FULL.transcode, video: undefined } } as Stream;
    renderUi(<ConfigView name="cam1" raw={RAW} resolved={old} live={LIVE} runtime={false} />);
    expect(mark()).toBeUndefined();
  });

  it('the Playback policy card reads the policies: the code links to its page, with its token, rules and source', async () => {
    await signInAs('viewer');
    const srv = policyServer({ policies: [policy('geo', { require_token: true, allow_ips: ['10.0.0.0/8'] })] });
    renderUi(<ConfigView name="cam1" raw={RAW} resolved={FULL} live={LIVE} runtime={false} />);
    const card = screen.getByRole('region', { name: 'Playback policy' });
    expect(within(card).getByRole('link', { name: 'geo' })).toHaveAttribute('href', '/policies/geo');
    expect(await within(card).findByText('Required, server secret')).toBeInTheDocument();
    expect(card).toHaveTextContent('Allow 1 address rule');
    expect(within(card).getByText('inherited from cams')).toBeInTheDocument();
    expect(srv.calls.map((c) => c.path)).toEqual(['/api/v1/policies']);
  });

  it('the Playback policy card says when the policies could not be read', async () => {
    await signInAs('viewer');
    mockFetch(() => refusal(403, 'forbidden', 'no'));
    renderUi(<ConfigView name="cam1" raw={RAW} resolved={FULL} live={LIVE} runtime={false} />);
    const card = screen.getByRole('region', { name: 'Playback policy' });
    expect(await within(card).findByText('The policies could not be read.')).toBeInTheDocument();
    expect(within(card).getByRole('link', { name: 'geo' })).toBeInTheDocument();
    expect(card).not.toHaveTextContent('—');
  });

  it('a later read that fails keeps the policies read before', async () => {
    await signInAs('viewer');
    let ok = true;
    const { calls } = mockFetch(() =>
      ok
        ? json(200, { policies: [policy('geo', { require_token: true })] })
        : json(500, { error: { code: 'internal', message: 'no', errors: [] } }),
    );
    const { client } = renderUi(<ConfigView name="cam1" raw={RAW} resolved={FULL} live={LIVE} runtime={false} />);
    const card = screen.getByRole('region', { name: 'Playback policy' });
    expect(await within(card).findByText('Required, server secret')).toBeInTheDocument();
    ok = false;
    const before = calls.length;
    await act(() => client.invalidateQueries());
    await waitFor(() =>
      expect(
        client
          .getQueryCache()
          .getAll()
          .some((q) => q.state.status === 'error'),
      ).toBe(true),
    );
    expect(calls.length).toBeGreaterThan(before);
    expect(card).toHaveTextContent('Required, server secret');
    expect(card).not.toHaveTextContent('The policies could not be read.');
  });

  it("an older server's Playback policy card says it has none, and marks no source", async () => {
    await signInAs('editor');
    mockFetch(() => noRoute());
    const { playback_policy: _, ...old } = FULL;
    renderUi(<ConfigView name="cam1" raw={RAW} resolved={old} live={LIVE} runtime={false} />);
    const card = screen.getByRole('region', { name: 'Playback policy' });
    expect(
      await within(card).findByText('This server has no playback policies: they arrive with Open Streamer v2.0.1.'),
    ).toBeInTheDocument();
    expect(card.querySelector('.src-mark')).toBeNull();
    expect(card.querySelector('.datagrid')).toBeNull();
    // Nor does it have the live segments, or a title to show.
    expect(screen.queryByRole('region', { name: 'Live segments' })).toBeNull();
    expect(screen.getByRole('region', { name: 'General' })).not.toHaveTextContent('Title');
  });

  it('a description keeps its line breaks, takes the whole row, and reads in its own direction', async () => {
    await signInAs('viewer');
    renderUi(<ConfigView name="cam1" raw={RAW} resolved={FULL} live={LIVE} runtime={false} />);
    const item = document.querySelector('[data-path="description"]');
    expect(item).toHaveClass('sc-wide');
    const text = item?.querySelector('.sc-prose');
    expect(text?.textContent).toBe('Line one\nLine two');
    expect(text).toHaveAttribute('dir', 'auto');
  });

  it('a runtime stream marks every unit inherited', async () => {
    await signInAs('viewer');
    renderUi(<ConfigView name="cam1" raw={{ name: 'cam1', template: 'cams' }} resolved={FULL} live={LIVE} runtime />);
    const marks = [...document.querySelectorAll('.src-mark')];
    expect(marks.length).toBeGreaterThan(5);
    for (const m of marks) expect(m).toHaveAttribute('data-src', 'inherited');
  });

  it('no secret in the DOM', async () => {
    await signInAs('editor');
    const { container } = renderUi(<ConfigView name="cam1" raw={RAW} resolved={FULL} live={LIVE} runtime={false} />);
    const all = (el: Element) => {
      const out: string[] = [];
      const walk = (n: Node) => {
        if (n.nodeType === Node.TEXT_NODE) out.push(n.textContent ?? '');
        if (n instanceof Element) for (const a of n.attributes) out.push(a.value);
        for (const c of n.childNodes) walk(c);
      };
      walk(el);
      return out.join('\n');
    };
    expect(all(screen.getByRole('region', { name: 'Play protection' }))).not.toContain('xxxxx');
    const inputs = screen.getByRole('region', { name: 'Inputs' });
    // Each header is named; its value is never shown, nor its mask, in any cell but a URL's.
    const headersCells = [...inputs.querySelectorAll('td')].filter((td) => td.textContent?.includes('Authorization'));
    expect(headersCells).toHaveLength(1);
    expect(all(headersCells[0] as Element)).not.toContain('xxxxx');
    expect(all(container)).not.toMatch(/hunter|secret/);
  });

  it('an input in live.failed reads Failed with the warn icon in the Inputs table', async () => {
    await signInAs('viewer');
    const live: LiveFacts = {
      status: status('cam1', { state: 'no_input', active_input: -1, inputs: ['a', 'b'], last_error: 'input 1: eof' }),
      failed: [1],
    };
    renderUi(<ConfigView name="cam1" raw={RAW} resolved={FULL} live={live} runtime={false} />);
    const table = within(screen.getByRole('region', { name: 'Inputs' })).getByRole('table');
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows[0]).toHaveTextContent('Standby');
    const failed = within(rows[1] as HTMLElement).getByText('Failed');
    expect(failed.querySelector('svg')).not.toBeNull();
    expect(failed).toHaveAttribute('title', 'eof');
  });

  it('a missing listener shows its warning beside the output', async () => {
    // ME's endpoints have http and rtmp only: SRT, which is on, has no listener.
    await signInAs('editor');
    renderUi(<ConfigView name="cam1" raw={RAW} resolved={FULL} live={LIVE} runtime={false} />);
    const outputs = screen.getByRole('region', { name: 'Outputs' });
    const warn = within(outputs).getByText(/No SRT listener on this server \(server\.srt\.listen\)/);
    expect(warn).toHaveClass('sc-warn');
    expect(warn.querySelector('svg')).not.toBeNull();
    expect(outputs).not.toHaveTextContent('No RTMP or RTMPS listener');
    expect(within(outputs).getByText(/On · 2 viewers/)).toBeInTheDocument();
  });

  it('the DVR card links to the DVR page; a stream without a template has a shorter intro', async () => {
    await signInAs('viewer');
    const own = { ...FULL, template: undefined };
    renderUi(<ConfigView name="cam1" raw={own} resolved={own} live={LIVE} runtime={false} />);
    expect(
      within(screen.getByRole('region', { name: 'Recording (DVR)' })).getByRole('link', { name: 'Open the DVR page' }),
    ).toHaveAttribute('href', '/dvr/cam1');
    expect(screen.getByText('Values as the stream runs them.')).toBeInTheDocument();
  });

  it('recent errors are a native details that the keyboard reaches', async () => {
    await signInAs('viewer');
    const user = userEvent.setup();
    const at = new Date(Date.now() - 3 * 60_000).toISOString();
    const live: LiveFacts = {
      status: statsStatus('cam1', {
        inputs: ['rtsp://cam.example/1', 'rtmp://backup.example/live/1'],
        input_stats: [
          inputStat(0, {
            state: 'active',
            bitrate_kbps: 4500,
            errors: [
              { at, message: 'dial rtmp://u:secret@h/app refused' },
              { at, message: 'eof' },
            ],
          }),
          inputStat(1),
        ],
      }),
      failed: [],
    };
    renderUi(<ConfigView name="cam1" raw={RAW} resolved={FULL} live={live} runtime={false} />);
    const table = within(screen.getByRole('region', { name: 'Inputs' })).getByRole('table');
    expect(within(table).getByRole('columnheader', { name: 'Recent errors' })).toBeInTheDocument();
    const line = within(table).getByText(/: eof$/);
    expect(line).not.toBeVisible();
    const summary = within(table).getByText('2, last 3 min ago');
    expect(summary.tagName).toBe('SUMMARY');
    // Tab reaches the summary: a native <details>, no title-only content.
    for (let n = 0; n < 40 && document.activeElement !== summary; n++) await user.tab();
    expect(summary).toHaveFocus();
    // A browser opens a focused <summary> of a native <details> on Enter or Space; jsdom does not,
    // so this proves the element, and a click opens it here.
    expect(summary.closest('details')).toBeInstanceOf(HTMLDetailsElement);
    expect(summary.closest('details')?.firstElementChild).toBe(summary);
    await user.click(summary);
    expect(line).toBeVisible();
    expect(within(table).getByText(/dial rtmp:\/\/xxxxx@h\/app refused$/)).toBeVisible();
    expect(table.innerHTML).not.toContain('secret');
  });

  it('notes share one line; a sentence or a note with its own parts stands on its own line', async () => {
    await signInAs('viewer');
    const def = SECTIONS.find((d) => d.id === 'transcoder');
    if (def === undefined) throw new Error('no transcoder section');
    const view: SectionView = {
      rows: [],
      notes: ['Running', '2 starts', 'Track 0, video: H.264 · 1920×1080', 'A sentence.'],
    };
    const { container } = renderUi(<SectionBody def={def} view={view} canOpen={() => true} />);
    const lines = [...container.querySelectorAll('.sc-notes p')].map((p) => p.textContent);
    expect(lines).toEqual(['Running · 2 starts', 'Track 0, video: H.264 · 1920×1080', 'A sentence.']);
  });
});

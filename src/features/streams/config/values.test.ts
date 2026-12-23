import { describe, expect, it } from 'vitest';
import type { Stream } from '../../../api/queries';
import { status } from '../../../test/streams';
import { inputStat, policy, renditionStat, statsStatus } from '../../../test/v201';
import { formatDateTime } from '../../../ui/format';
import { FIELD_PATHS } from './sections';
import {
  CODEC_TEXT,
  codecText,
  formatLeaf,
  INPUT_COLUMNS,
  INPUT_LIVE_COLUMNS,
  type LiveFacts,
  matchPushes,
  PUSH_COLUMNS,
  RUNG_COLUMNS,
  RUNG_V201_COLUMNS,
  rungNow,
  type SectionView,
  type ViewCell,
  viewOf,
} from './values';

const NO_LIVE: LiveFacts = { status: undefined, failed: [] };
const EP = { http: 8080, rtmp: 1935, rtsp: 8554, srt: 9000 };

/** The text of the row whose path is p. */
const row = (v: SectionView, p: string) => v.rows.find((r) => r.path === p)?.text;
/** The cells of the table's column id, top to bottom. */
const col = (v: SectionView, id: string) => {
  const at = v.table?.columns.findIndex((c) => c.id === id) ?? -1;
  return v.table?.rows.map((r) => r.cells[at]?.text) ?? [];
};

describe('the settings server v2.0.1 gained last', () => {
  const OLD: LiveFacts = { ...NO_LIVE, v201: false };
  const ladder = [
    { label: '1080p', height: 1080, bitrate_kbps: 4500 },
    { label: '480p', height: 480, bitrate_kbps: 1200 },
  ];

  it('General shows the title, the description and the tags as people wrote them, or None', () => {
    const v = viewOf(
      'general',
      {
        name: 'cam1',
        title: 'Cổng trước',
        description: 'Dòng một\nDòng hai, rtsp://u:secret@cam/1',
        tags: ['ngoài trời', 'HD'],
      },
      NO_LIVE,
      EP,
    );
    expect(row(v, 'title')).toBe('Cổng trước');
    expect(row(v, 'description')).toBe('Dòng một\nDòng hai, rtsp://xxxxx@cam/1');
    expect(row(v, 'tags')).toBe('ngoài trời, HD');
    expect(v.rows.filter((r) => r.prose === true).map((r) => r.path)).toEqual(['title', 'description', 'tags']);
    const none = viewOf('general', { name: 'cam1' }, NO_LIVE, EP);
    expect(['title', 'description', 'tags'].map((p) => row(none, p))).toEqual(['None', 'None', 'None']);
  });

  it('Live segments shows both values and the playlist they make, key frames counted', () => {
    const s: Stream = { name: 'a', outputs: { hls: true } };
    const v = viewOf('live', s, NO_LIVE, EP);
    expect(v.rows.map((r) => r.text)).toEqual(['2 s (default)', '6 (default)', 'About 12 s']);
    expect(v.notes).toBeUndefined();
    const long = viewOf(
      'live',
      {
        ...s,
        outputs: {},
        live: { segment_sec: 4, window_segments: 12 },
        transcode: { renditions: ladder, video: { keyframe_interval_sec: 3 } },
      },
      NO_LIVE,
      EP,
    );
    expect(long.rows.map((r) => r.text)).toEqual([
      '4 s',
      '12',
      'About 72 s: key frames come every 3 s, so a segment lasts 6 s',
    ]);
    expect(long.notes).toEqual(['HLS and DASH are off, and no other output has segments.']);
  });

  it('DVR says which renditions are recorded, of a stream that records a ladder', () => {
    const of = (renditions: NonNullable<Stream['dvr']>['renditions'], rungs = ladder) =>
      row(
        viewOf(
          'dvr',
          {
            name: 'a',
            transcode: { renditions: rungs },
            dvr: { retention_hours: 24, ...(renditions === undefined ? {} : { renditions }) },
          },
          NO_LIVE,
          EP,
        ),
        'dvr.renditions',
      );
    expect(of(undefined)).toBe('All (default)');
    expect(of('all')).toBe('All');
    expect(of('first')).toBe('The first: 1080p');
    expect(of(['480p'])).toBe('480p');
    expect(of('first', [])).toBeUndefined();
    const off = viewOf('dvr', { name: 'a', transcode: { renditions: ladder } }, NO_LIVE, EP);
    expect(row(off, 'dvr.renditions')).toBeUndefined();
  });

  it('the gain and the margins: signed, 0 % a distance of its own, and nothing beside a copy or at the centre', () => {
    const tr = (audio: object) =>
      row(
        viewOf('transcoder', { name: 'a', transcode: { renditions: ladder, audio } }, NO_LIVE, EP),
        'transcode.audio.gain_db',
      );
    expect(tr({ gain_db: 3 })).toBe('+3 dB');
    expect(tr({ gain_db: -2.5 })).toBe('-2.5 dB');
    expect(tr({})).toBe('0 dB (no change)');
    expect(tr({ copy: true, gain_db: 3 })).toBe('+3 dB: does nothing beside a copy');
    const wm = (o: object) => {
      const v = viewOf(
        'watermark',
        { name: 'a', transcode: { renditions: ladder, watermark: { text: 'Cam', ...o } } },
        NO_LIVE,
        EP,
      );
      return ['x', 'y'].map((k) => row(v, `transcode.watermark.margin_${k}_pct`));
    };
    expect(wm({})).toEqual(['2 % of the height (default)', '2 % of the height (default)']);
    expect(wm({ margin_x_pct: 0, margin_y_pct: 2.5 })).toEqual(['0 % of the width', '2.5 % of the height']);
    expect(wm({ position: 'c' })).toEqual(['None: it is centred', 'None: it is centred']);
  });

  it('a push that is switched off is no failure; a status entry goes to the push of its name', () => {
    const url = 'rtmp://yt.example/live/abxxxxx';
    const live: LiveFacts = {
      failed: [],
      status: status('a', {
        pushes: [
          { id: 'p1', target: url, name: 'backup', state: 'disabled', connects: 0, failures: 0 },
          { id: 'p2', target: url, name: 'main', state: 'publishing', connects: 2, failures: 1 },
        ],
      }),
    };
    const v = viewOf(
      'push',
      {
        name: 'a',
        outputs: {
          push: [
            { url, name: 'main' },
            { url, name: 'backup', disabled: true },
          ],
        },
      },
      live,
      EP,
    );
    expect(col(v, 'name')).toEqual(['main', 'backup']);
    expect(col(v, 'state')).toEqual(['Publishing', 'Switched off']);
    expect(col(v, 'connects')).toEqual(['2', '—']);
    expect(col(v, 'failures')).toEqual(['1', '—']);
  });

  it('an older server gets none of these rows and columns', () => {
    const s: Stream = {
      name: 'a',
      outputs: { push: [{ url: 'rtmp://h/a/xxxxx' }] },
      transcode: { renditions: ladder, audio: {}, watermark: { text: 'x' } },
      dvr: { retention_hours: 1 },
    };
    const paths = (['general', 'transcoder', 'watermark', 'dvr'] as const).flatMap((id) =>
      viewOf(id, s, OLD, EP).rows.map((r) => r.path),
    );
    for (const p of ['title', 'description', 'tags', 'transcode.audio.gain_db', 'dvr.renditions'])
      expect(paths).not.toContain(p);
    expect(paths.filter((p) => p.includes('margin'))).toEqual([]);
    expect(viewOf('push', s, OLD, EP).table?.columns.map((c) => c.id)).not.toContain('name');
  });
});

describe('the policy card', () => {
  const live = (policies: LiveFacts['policies']): LiveFacts => ({
    ...NO_LIVE,
    ...(policies === undefined ? {} : { policies }),
  });
  const geo = policy('geo', { require_token: true, token_secret: 'xxxxx', deny_countries: ['vn', 'th'] });
  const s: Stream = { name: 'cam1', playback_policy: 'geo' };

  it('the policy card shows the code, token and rules, and the source', () => {
    const v = viewOf('policy', s, live({ list: [policy('a'), geo], missing: false }), EP);
    expect(v.rows).toEqual([
      {
        path: 'playback_policy',
        label: 'Policy',
        text: 'geo',
        mono: true,
        link: { href: '/policies/geo', text: 'geo' },
      },
      { path: 'playback_policy', label: 'Token', text: 'Required, own secret' },
      { path: 'playback_policy', label: 'Rules', text: 'Deny VN, TH' },
    ]);
    expect(v.notes).toBeUndefined();
  });

  it('no policy, off or never set, reads None', () => {
    const none = [{ path: 'playback_policy', label: 'Policy', text: 'None' }];
    for (const doc of [{ name: 'a' }, { name: 'a', playback_policy: '' }])
      expect(viewOf('policy', doc, live({ list: [geo], missing: false }), EP).rows).toEqual(none);
  });

  it('a policy not read, or gone, still shows its code; what it holds is a dash', () => {
    for (const p of [undefined, { list: null, missing: false }, { list: [policy('a')], missing: false }]) {
      const v = viewOf('policy', s, live(p), EP);
      expect(v.rows.map((r) => r.text)).toEqual(['geo', '—', '—']);
    }
  });

  it('policies that could not be read say so, not a dash; a stream with none needs no policies', () => {
    const p = { list: null, missing: false, failed: true };
    const v = viewOf('policy', s, live(p), EP);
    expect(v.rows.map((r) => r.text)).toEqual(['geo']);
    expect(v.warnings).toEqual(['The policies could not be read.']);
    expect(viewOf('policy', { name: 'a' }, live(p), EP)).toEqual({
      rows: [{ path: 'playback_policy', label: 'Policy', text: 'None' }],
    });
  });

  it("an older server's policy card says it has none", () => {
    expect(viewOf('policy', { name: 'a' }, live({ list: null, missing: true }), EP)).toEqual({
      rows: [],
      empty: 'This server has no playback policies: they arrive with Open Streamer v2.0.1.',
    });
  });

  it('a rule that holds a secret is redacted', () => {
    const p = policy('geo', { deny_countries: ['rtmp://u:hunter2@h/app'] });
    const v = viewOf('policy', s, live({ list: [p], missing: false }), EP);
    expect(JSON.stringify(v)).not.toMatch(/hunter2/i);
  });
});

describe('viewOf', () => {
  it('defaults are worded, not shown as 0', () => {
    const s: Stream = {
      name: 'cam1',
      inputs: [{ url: 'rtsp://cam/1', timeout_sec: 0, program: 0 }],
      layout: [],
      audio_language: '',
      transcode: {
        renditions: [
          { label: 'hd', height: 720, bitrate_kbps: 2500, encoder: '', preset: '', max_bitrate_kbps: 0 },
          { label: 'nv', height: 480, bitrate_kbps: 900, encoder: 'nvenc', preset: '', b_frames: -1 },
        ],
        audio: { bitrate_kbps: 0, channels: 0, sample_rate: 0 },
        watermark: { text: 'Cam', position: '', opacity_pct: 0, size_pct: 0, font: '', time_zone: '' },
      },
      dvr: { retention_hours: 0, max_size_mb: 0 },
      thumbnail: { interval_sec: 0, height: 0, quality: 0 },
    };
    const inputs = viewOf('inputs', s, NO_LIVE, EP);
    expect(col(inputs, 'timeout')).toEqual(['10 s (default)']);
    expect(col(inputs, 'program')).toEqual(['First program']);
    expect(col(inputs, 'pids')).toEqual(['All']);
    const tracks = viewOf('tracks', s, NO_LIVE, EP);
    expect(row(tracks, 'layout')).toBe('Video and audio');
    expect(row(tracks, 'audio_language')).toBe('Not declared');
    const tr = viewOf('transcoder', s, NO_LIVE, EP);
    expect(col(tr, 'encoder')).toEqual(['x264 (default)', 'NVENC']);
    expect(col(tr, 'preset')).toEqual(['veryfast (default)', 'p4 (default)']);
    expect(col(tr, 'peak')).toEqual(['Same as the bitrate', 'Same as the bitrate']);
    expect(col(tr, 'b_frames')).toEqual(['Encoder default (2)', 'None']);
    const wm = viewOf('watermark', s, NO_LIVE, EP);
    expect(row(wm, 'transcode.watermark.position')).toBe('Top left');
    expect(row(wm, 'transcode.watermark.opacity_pct')).toBe('100 % (default)');
    expect(row(wm, 'transcode.watermark.size_pct')).toBe('5 % (default)');
    expect(row(wm, 'transcode.watermark.font')).toBe('Built-in DejaVu Sans');
    expect(row(wm, 'transcode.watermark.time_zone')).toBe('UTC (none set)');
    const img = viewOf('watermark', { ...s, transcode: { ...s.transcode, watermark: { image: 'logo' } } }, NO_LIVE, EP);
    expect(row(img, 'transcode.watermark.size_pct')).toBe('15 % (default)');
    const dvr = viewOf('dvr', s, NO_LIVE, EP);
    expect(row(dvr, 'dvr.retention_hours')).toBe('Off');
    expect(row(dvr, 'dvr.max_size_mb')).toBe('No cap');
    const th = viewOf('thumbnail', s, NO_LIVE, EP);
    expect(row(th, 'thumbnail.interval_sec')).toBe('Off');
    expect(row(th, 'thumbnail.height')).toBe('180 px (default)');
    expect(row(th, 'thumbnail.quality')).toBe('80 (default)');
    // A value that is set reads as itself.
    const set = viewOf(
      'inputs',
      { name: 'a', inputs: [{ url: 'u', timeout_sec: 30, program: 2, pids: [256, 257] }] },
      NO_LIVE,
      EP,
    );
    expect(col(set, 'timeout')).toEqual(['30 s']);
    expect(col(set, 'program')).toEqual(['2']);
    expect(col(set, 'pids')).toEqual(['256, 257']);
  });

  it('audio defaults read 2 (stereo), 48000 Hz, 128 kbit/s; the peak reads Same as the bitrate; the encoder reads x264; the preset reads veryfast, or p4 with NVENC', () => {
    const s: Stream = {
      name: 'a',
      transcode: { renditions: [{ label: 'hd', height: 720, bitrate_kbps: 2500 }], audio: {} },
    };
    const v = viewOf('transcoder', s, NO_LIVE, EP);
    expect(row(v, 'transcode.audio.channels')).toBe('2 (stereo, default)');
    expect(row(v, 'transcode.audio.sample_rate')).toBe('48000 Hz (default)');
    expect(row(v, 'transcode.audio.bitrate_kbps')).toBe('128 kbit/s (default)');
    expect(row(v, 'transcode.audio.copy')).toBe('Off');
    expect(col(v, 'peak')).toEqual(['Same as the bitrate']);
    expect(col(v, 'encoder')).toEqual(['x264 (default)']);
    expect(col(v, 'preset')).toEqual(['veryfast (default)']);
    expect(col(v, 'height')).toEqual(['720p']);
    expect(col(v, 'bitrate')).toEqual(['2,500 kbit/s']);
  });

  it('no ladder and no audio unit reads "No transcoder: the source as it comes"; a ladder without an audio unit reads the encoded defaults', () => {
    const none = viewOf('transcoder', { name: 'a' }, { status: status('a'), failed: [] }, EP);
    expect(none.rows.map((r) => r.text)).toEqual(['No transcoder: the source as it comes']);
    expect(none.table).toBeUndefined();
    expect(none.notes ?? []).toEqual([]);
    const empty = viewOf('transcoder', { name: 'a', transcode: { renditions: [] } }, NO_LIVE, EP);
    expect(empty.rows.map((r) => r.text)).toEqual(['No transcoder: the source as it comes']);
    const ladder = viewOf(
      'transcoder',
      { name: 'a', transcode: { renditions: [{ label: 'hd', height: 720, bitrate_kbps: 2500 }] } },
      NO_LIVE,
      EP,
    );
    expect(row(ladder, 'transcode.audio')).toBe(
      'Encoded: 128 kbit/s (default), 48000 Hz (default), 2 (stereo, default)',
    );
  });

  it('a thumbnail-only stream: the Transcoder card has no process notes; the Thumbnail card reads "Thumbnailer: Running · 3 starts, 2 exits"', () => {
    const s: Stream = { name: 'a', thumbnail: { interval_sec: 10 } };
    const live: LiveFacts = {
      status: status('a', {
        transcoder: { pid: 0, spawns: 3, exits: 2, encoder_fallbacks: 0, encoder_refusals: 0, thumbnails: 41 },
      }),
      failed: [],
    };
    expect(viewOf('transcoder', s, live, EP).notes ?? []).toEqual([]);
    expect(viewOf('thumbnail', s, live, EP).notes).toEqual([
      '41 shots made',
      'Thumbnailer: Running · 3 starts, 2 exits',
    ]);
    const ladder: Stream = { ...s, transcode: { renditions: [{ label: 'hd', height: 720, bitrate_kbps: 2500 }] } };
    const run: LiveFacts = {
      status: status('a', {
        transcoder: { pid: 9, spawns: 2, exits: 1, encoder_fallbacks: 1, encoder_refusals: 0, thumbnails: 5 },
      }),
      failed: [],
    };
    expect(viewOf('transcoder', ladder, run, EP).notes).toEqual([
      'Running',
      '2 starts, 1 exits, 1 encoder fallbacks, 0 refusals',
    ]);
    // With a ladder, the transcoder makes the shots: no thumbnailer line.
    expect(viewOf('thumbnail', ladder, run, EP).notes).toEqual(['5 shots made']);
  });

  it('a passphrase is "Set", never its mask; headers show their names, never a value', () => {
    const s: Stream = {
      name: 'a',
      inputs: [{ url: 'http://cam/1', headers: { Authorization: 'xxxxx', 'X-Key': 'xxxxx' } }],
      outputs: { srt: true, play_auth: true, srt_passphrase: 'xxxxx' },
    };
    const p = viewOf('protection', s, NO_LIVE, EP);
    expect(row(p, 'outputs.srt_passphrase')).toBe('Set');
    expect(p.rows.find((r) => r.path === 'outputs.srt_passphrase')?.icon).toBe('lock');
    expect(row(p, 'outputs.play_auth')).toBe('On');
    expect(JSON.stringify(p)).not.toContain('xxxxx');
    expect(row(viewOf('protection', { name: 'a', outputs: {} }, NO_LIVE, EP), 'outputs.srt_passphrase')).toBe(
      'Not set',
    );
    const inputs = viewOf('inputs', s, NO_LIVE, EP);
    expect(col(inputs, 'headers')).toEqual(['Authorization, X-Key']);
    expect(JSON.stringify(inputs)).not.toContain('xxxxx');
  });

  it('input and push URLs are redacted', () => {
    const s: Stream = {
      name: 'a',
      inputs: [{ url: 'rtmp://user:hunter2@src.example/live/a' }],
      outputs: { push: [{ url: 'rtmp://dest.example/app?token=abc123' }] },
    };
    const inputs = viewOf('inputs', s, NO_LIVE, EP);
    expect(col(inputs, 'url')).toEqual(['rtmp://xxxxx@src.example/live/a']);
    const push = viewOf('push', s, NO_LIVE, EP);
    expect(col(push, 'url')).toEqual(['rtmp://dest.example/app?token=xxxxx']);
    expect(JSON.stringify([inputs, push])).not.toMatch(/hunter2|abc123/);
  });

  it('the inputs table: the active input\'s State is "In use", the others "Standby"', () => {
    const s: Stream = { name: 'a', inputs: [{ url: 'u1' }, { url: 'u2' }, { url: 'u3' }] };
    const v = viewOf('inputs', s, { status: status('a', { active_input: 1, input_switches: 4 }), failed: [] }, EP);
    expect(col(v, 'input')).toEqual(['Input 1', 'Input 2', 'Input 3']);
    expect(col(v, 'state')).toEqual(['Standby', 'In use', 'Standby']);
    expect(v.notes).toEqual(['4 input switches']);
    expect(viewOf('inputs', { name: 'a' }, NO_LIVE, EP).empty).toBe('No inputs: the stream has nothing to read.');
  });

  it('an input in live.failed reads Failed unless in use', () => {
    const s: Stream = { name: 'a', inputs: [{ url: 'u1' }, { url: 'u2' }, { url: 'u3' }] };
    const cells = (v: SectionView) => {
      const at = v.table?.columns.findIndex((c) => c.id === 'state') ?? -1;
      return v.table?.rows.map((r) => r.cells[at]) ?? [];
    };
    const none = viewOf(
      'inputs',
      s,
      {
        status: status('a', {
          state: 'no_input',
          active_input: -1,
          last_error: 'input 2: dial rtmp://h/live?token=abc refused',
          last_error_at: new Date(Date.now() - 5 * 60_000).toISOString(),
        }),
        failed: [0, 2],
      },
      EP,
    );
    expect(cells(none).map((c) => c?.text)).toEqual(['Failed', 'Standby', 'Failed']);
    expect(cells(none)[0]?.icon).toBe('warn');
    expect(cells(none)[1]?.icon).toBeUndefined();
    // The input the last error names says why, redacted, and when.
    expect(cells(none)[2]?.title).toBe('dial rtmp://h/live?token=xxxxx refused, 5 min ago');
    expect(cells(none)[0]?.title).toBeUndefined();
    // An input in use is In use, whatever an old read said.
    const using = viewOf('inputs', s, { status: status('a', { active_input: 0 }), failed: [0] }, EP);
    expect(col(using, 'state')).toEqual(['In use', 'Standby', 'Standby']);
  });

  it('INPUT_COLUMNS, PUSH_COLUMNS and RUNG_COLUMNS carry the FIELD_PATHS of their fields', () => {
    const paths = (cols: readonly { path?: string }[]) => cols.flatMap((c) => c.path?.split(' ') ?? []);
    expect(paths(INPUT_COLUMNS)).toEqual(FIELD_PATHS.filter((p) => p.startsWith('inputs[].')));
    expect(paths(PUSH_COLUMNS).sort()).toEqual(FIELD_PATHS.filter((p) => p.startsWith('outputs.push[].')).sort());
    const rungPaths = FIELD_PATHS.filter((p) => p.startsWith('transcode.renditions[].'));
    expect(paths(RUNG_V201_COLUMNS).sort()).toEqual([...rungPaths].sort());
    // An older server's columns: the fields it has.
    const v201 = ['codec', 'width', 'resize_mode', 'framerate', 'profile', 'level'];
    expect(paths(RUNG_COLUMNS).sort()).toEqual(
      rungPaths.filter((p) => !v201.includes(p.slice('transcode.renditions[].'.length))).sort(),
    );
    for (const p of [...paths(INPUT_COLUMNS), ...paths(RUNG_COLUMNS)]) expect(FIELD_PATHS).toContain(p);
  });

  it('a push\'s live state is matched by its redacted URL; an unmatched one reads "Not running"', () => {
    const s: Stream = {
      name: 'a',
      outputs: { push: [{ url: 'rtmp://yt.example/live/xxxxx' }, { url: 'rtmp://tw.example/app/xxxxx' }] },
    };
    const live: LiveFacts = {
      status: status('a', {
        pushes: [
          {
            id: 'a1',
            target: 'rtmp://yt.example/live/xxxxx',
            state: 'publishing',
            connects: 3,
            failures: 1,
            last_error: 'dial rtmp://yt.example/live?key=zz9 failed: refused',
          },
          { id: 'b2', target: 'rtmp://other.example/x', state: 'backoff', connects: 0, failures: 7 },
        ],
      }),
      failed: [],
    };
    const v = viewOf('push', s, live, EP);
    expect(col(v, 'push')).toEqual(['Push 1', 'Push 2', 'Push 3']);
    expect(col(v, 'url')).toEqual([
      'rtmp://yt.example/live/xxxxx',
      'rtmp://tw.example/app/xxxxx',
      'rtmp://other.example/x',
    ]);
    expect(col(v, 'state')).toEqual(['Publishing', 'Not running', 'Backoff']);
    expect(col(v, 'connects')).toEqual(['3', '—', '0']);
    expect(col(v, 'failures')).toEqual(['1', '—', '7']);
    expect(col(v, 'last_error')[0]).toBe('dial rtmp://yt.example/live?key=xxxxx failed: refused');
    expect(col(v, 'last_error')[1]).toBe('—');
    expect(viewOf('push', { name: 'a' }, NO_LIVE, EP).empty).toBe('No push destinations.');
  });

  it('two pushes that redact the same take the status entries in order', () => {
    const s: Stream = {
      name: 'a',
      outputs: { push: [{ url: 'rtmp://yt.example/live/xxxxx' }, { url: 'rtmp://yt.example/live/xxxxx' }] },
    };
    const entry = (id: string, state: string, connects: number) => ({
      id,
      target: 'rtmp://yt.example/live/xxxxx',
      state,
      connects,
      failures: 0,
    });
    const live: LiveFacts = {
      status: status('a', { pushes: [entry('p1', 'publishing', 5), entry('p2', 'connecting', 1)] }),
      failed: [],
    };
    const v = viewOf('push', s, live, EP);
    expect(col(v, 'state')).toEqual(['Publishing', 'Connecting']);
    expect(col(v, 'connects')).toEqual(['5', '1']);
  });

  it("a renamed or new push never takes the live state of another one's name", () => {
    const url = 'rtmp://yt.example/live/abxxxxx';
    const entry = (name: string, state: string) => ({ id: name, name, target: url, state, connects: 1, failures: 0 });
    const states = (names: string[], pushes: ReturnType<typeof entry>[]) =>
      matchPushes(
        names.map((name) => ({ url, name })),
        pushes,
      ).map((r) => [r.name, r.live?.state]);
    const a = entry('a', 'publishing');
    const b = entry('b', 'backoff');
    // Renamed before the status caught up: b keeps its own, and the renamed one takes what is left.
    expect(states(['c', 'b'], [b, a])).toEqual([
      ['c', 'publishing'],
      ['b', 'backoff'],
    ]);
    expect(states(['new', 'b'], [b])).toEqual([
      ['new', undefined],
      ['b', 'backoff'],
    ]);
  });

  it('outputs: each output on/off with viewers, and a missing listener as a warning', () => {
    const s: Stream = { name: 'a', outputs: { hls: true, rtmp: true, dash: false } };
    const v = viewOf('outputs', s, { status: status('a', { sessions: { hls: 4 } }), failed: [] }, { http: 8080 });
    expect(row(v, 'outputs.hls')).toBe('On · 4 viewers');
    expect(row(v, 'outputs.rtmp')).toBe('On · 0 viewers');
    expect(row(v, 'outputs.dash')).toBe('Off');
    expect(v.rows.find((r) => r.path === 'outputs.dash')?.icon).toBe('close');
    expect(v.rows.find((r) => r.path === 'outputs.hls')?.icon).toBe('check');
    expect(v.warnings).toEqual([
      'RTMP: No RTMP or RTMPS listener on this server (server.rtmp.listen or server.rtmp.tls_listen). An enabled stream with this output on is refused until the listener is set.',
    ]);
  });

  it('DVR: a Recording row links to the DVR page while it records', () => {
    const on = viewOf('dvr', { name: 'cam 1', dvr: { retention_hours: 24, max_size_mb: 500 } }, NO_LIVE, EP);
    expect(row(on, 'dvr.retention_hours')).toBe('24 h');
    expect(row(on, 'dvr.max_size_mb')).toBe('500 MB');
    expect(on.rows.find((r) => r.link !== undefined)?.link).toEqual({
      href: '/dvr/cam%201',
      text: 'Open the DVR page',
    });
    expect(viewOf('dvr', { name: 'a' }, NO_LIVE, EP).rows.some((r) => r.link !== undefined)).toBe(false);
  });

  it('codecs read as people write them', () => {
    expect(codecText('h264')).toBe('H.264');
    expect(codecText('hevc')).toBe('H.265');
    expect(codecText('h265')).toBe('H.265');
    expect(codecText('aac')).toBe('AAC');
    expect(codecText('opus')).toBe('Opus');
    expect(codecText('mp3')).toBe('MP3');
    expect(codecText('vp9')).toBe('VP9');
    expect(CODEC_TEXT.h264).toBe('H.264');
  });
});

describe('viewOf with live statistics (server v2.0.1)', () => {
  const TWO: Stream = { name: 'cam1', inputs: [{ url: 'rtmp://src.example/cam1' }, { url: 'srt://b.example:9000' }] };
  const two = (o: Parameters<typeof statsStatus>[1] = {}) =>
    statsStatus('cam1', { inputs: ['rtmp://src.example/cam1', 'srt://b.example:9000'], ...o });
  const heads = (v: SectionView) => v.table?.columns.map((c) => c.header);
  const cell = (v: SectionView, id: string, r: number): ViewCell | undefined => {
    const at = v.table?.columns.findIndex((c) => c.id === id) ?? -1;
    return v.table?.rows[r]?.cells[at];
  };

  it('the inputs table gains Bitrate, Packet loss and Recent errors with stats', () => {
    const v = viewOf('inputs', TWO, { status: two(), failed: [] }, EP);
    expect(heads(v)).toEqual([
      'Input',
      'State',
      'Bitrate',
      'Packet loss',
      'Recent errors',
      'URL',
      'Start limit',
      'Program',
      'PIDs',
      'Headers',
    ]);
    expect(['state', 'bitrate', 'loss', 'errors'].map((id) => cell(v, id, 0)?.text)).toEqual([
      'Active',
      '4.5 Mbit/s',
      'Not measured',
      'None',
    ]);
    // An input not open has no rate to show.
    expect(['state', 'bitrate'].map((id) => cell(v, id, 1)?.text)).toEqual(['Idle', '—']);
    expect(INPUT_LIVE_COLUMNS.map((c) => c.id)).toEqual([
      'input',
      'state',
      'bitrate',
      'loss',
      'errors',
      ...INPUT_COLUMNS.slice(2).map((c) => c.id),
    ]);
  });

  it('the state column marks the pinned input', () => {
    const st = two({
      pinned_input: 1,
      active_input: 1,
      input_stats: [inputStat(0, { state: 'standby', bitrate_kbps: 4400 }), inputStat(1, { state: 'active' })],
    });
    expect(col(viewOf('inputs', TWO, { status: st, failed: [] }, EP), 'state')).toEqual(['Standby', 'Active · pinned']);
    const standby = two({
      pinned_input: 1,
      input_stats: [inputStat(0, { state: 'active' }), inputStat(1, { state: 'standby' })],
    });
    expect(col(viewOf('inputs', TWO, { status: standby, failed: [] }, EP), 'state')).toEqual([
      'Active',
      'Standby · pinned',
    ]);
    // A retrying input carries the warn icon, as a failed one does today.
    const retry = two({ input_stats: [inputStat(0, { state: 'active' }), inputStat(1, { state: 'backoff' })] });
    const v = viewOf('inputs', TWO, { status: retry, failed: [] }, EP);
    expect(cell(v, 'state', 1)).toMatchObject({ text: 'Retrying', icon: 'warn' });
    expect(cell(v, 'state', 0)?.icon).toBeUndefined();
  });

  it('an idle input that failed reads Failed, with its own last error; Idle once it has delivered again', () => {
    const at = new Date(Date.now() - 3 * 60_000).toISOString();
    const st = two({
      pinned_input: 0,
      last_error: 'input 0: old news',
      input_stats: [
        inputStat(0, { state: 'active' }),
        inputStat(1, { errors: [{ at, message: 'dial rtmp://u:secret@h/app refused' }] }),
      ],
    });
    expect(cell(viewOf('inputs', TWO, { status: st, failed: [1] }, EP), 'state', 1)).toEqual({
      text: 'Failed',
      icon: 'warn',
      title:
        'dial rtmp://xxxxx@h/app refused, 3 min ago. Failed when it was last tried, as far as this console has seen.',
    });
    expect(cell(viewOf('inputs', TWO, { status: st, failed: [] }, EP), 'state', 1)).toEqual({ text: 'Idle' });
  });

  it('loss and errors', () => {
    const at5 = new Date(Date.now() - 5 * 60_000).toISOString();
    const at3 = new Date(Date.now() - 3 * 60_000).toISOString();
    const st = two({
      input_stats: [
        inputStat(0, {
          state: 'active',
          bitrate_kbps: 4500,
          packet_loss: { lost: 15, received: 12480 },
          errors: [
            { at: at5, message: 'dial rtmp://u:secret@h/app refused' },
            { at: at3, message: 'eof' },
          ],
        }),
        inputStat(1),
      ],
    });
    const v = viewOf('inputs', TWO, { status: st, failed: [] }, EP);
    expect(cell(v, 'loss', 0)?.text).toBe('0.12 % lost (15 of 12,495)');
    const errors = cell(v, 'errors', 0);
    expect(errors?.details).toEqual({
      summary: '2, last 3 min ago',
      lines: [`${formatDateTime(at5)}: dial rtmp://xxxxx@h/app refused`, `${formatDateTime(at3)}: eof`],
    });
    expect(JSON.stringify(v)).not.toContain('secret');
    expect(cell(v, 'errors', 1)?.text).toBe('None');
    expect(cell(v, 'errors', 1)?.details).toBeUndefined();
  });

  it("a v2.0.0 status keeps today's inputs table", () => {
    const v = viewOf('inputs', TWO, { status: status('cam1'), failed: [] }, EP);
    expect(heads(v)).toEqual(['Input', 'State', 'URL', 'Start limit', 'Program', 'PIDs', 'Headers']);
    expect(col(v, 'state')).toEqual(['In use', 'Standby']);
    expect(heads(viewOf('inputs', TWO, NO_LIVE, EP))).toEqual(heads(v));
  });

  it('the transcoder table gains Now and Codecs, matched by label', () => {
    const s: Stream = {
      name: 'cam1',
      transcode: {
        renditions: [
          { label: '720p', height: 720, bitrate_kbps: 2500 },
          { label: '480p', height: 480, bitrate_kbps: 900 },
        ],
      },
    };
    const st = statsStatus('cam1', { renditions: [renditionStat('720p', { codecs: 'avc1.4D401F,mp4a.40.2' })] });
    const v = viewOf('transcoder', s, { status: st, failed: [] }, EP);
    expect(v.table?.columns.map((c) => c.id).slice(0, 3)).toEqual(['label', 'now', 'codecs']);
    expect(heads(v)?.slice(0, 3)).toEqual(['Label', 'Now', 'Codecs']);
    expect(cell(v, 'now', 0)?.text).toBe('1280×720 · 29.97 fps · 2.4 of 2.5 Mbit/s · 1.00×');
    expect(cell(v, 'codecs', 0)).toEqual({ text: 'avc1.4D401F,mp4a.40.2', mono: true });
    expect([cell(v, 'now', 1)?.text, cell(v, 'codecs', 1)?.text]).toEqual(['Not running', 'Not running']);
    // Only the second rung runs: its figures are its own, not the first one's.
    const later = viewOf(
      'transcoder',
      s,
      { status: statsStatus('cam1', { renditions: [renditionStat('480p')] }), failed: [] },
      EP,
    );
    expect(cell(later, 'now', 0)?.text).toBe('Not running');
    expect(cell(later, 'now', 1)?.text).toContain('29.97 fps');
    // Without the codecs string, the tracks' own make it up.
    const own = viewOf(
      'transcoder',
      s,
      { status: statsStatus('cam1', { renditions: [renditionStat('720p')] }), failed: [] },
      EP,
    );
    expect(cell(own, 'codecs', 0)?.text).toBe('avc1.64001F,mp4a.40.2');
    // The rung's own fields follow, v2.0.1's among them.
    expect(v.table?.columns.map((c) => c.id).slice(3)).toEqual(RUNG_V201_COLUMNS.slice(1).map((c) => c.id));
    // A v2.0.0 status, or none: the columns as today.
    expect(viewOf('transcoder', s, { status: status('cam1'), failed: [] }, EP).table?.columns.map((c) => c.id)).toEqual(
      RUNG_COLUMNS.map((c) => c.id),
    );
    expect(viewOf('transcoder', s, NO_LIVE, EP).table?.columns.map((c) => c.id)).toEqual(RUNG_COLUMNS.map((c) => c.id));
  });

  it("the transcoder card's rung table gains Codec, Size, Frame rate, Profile and Level", () => {
    const s: Stream = {
      name: 'cam1',
      transcode: {
        renditions: [
          { label: 'hd', height: 720, bitrate_kbps: 2500 },
          {
            label: 'pad',
            width: 1280,
            height: 720,
            bitrate_kbps: 2500,
            codec: 'h265',
            profile: 'main10',
            level: '5.1',
          },
          { label: 'crop', width: 1280, height: 720, bitrate_kbps: 2500, resize_mode: 'crop', framerate: '29.97' },
          { label: 'wide', width: 640, bitrate_kbps: 900, codec: 'av1' },
          { label: 'src', copy: true },
        ],
      },
    };
    const v = viewOf('transcoder', s, { status: statsStatus('cam1'), failed: [] }, EP);
    expect(heads(v)).toEqual([
      'Label',
      'Copy',
      'Codec',
      'Size',
      'Frame rate',
      'Bitrate',
      'Peak',
      'Encoder',
      'Preset',
      'Profile',
      'Level',
      'B-frames',
      'No fallback',
    ]);
    expect(col(v, 'codec')).toEqual(['H.264 (default)', 'H.265 (HEVC)', 'H.264 (default)', 'AV1', '—']);
    expect(col(v, 'size')).toEqual([
      'auto × 720',
      '1280 × 720 · Pad (default)',
      '1280 × 720 · Crop',
      '640 × auto',
      '—',
    ]);
    expect(col(v, 'framerate')).toEqual(['Source', 'Source', '29.97 fps', 'Source', '—']);
    expect(col(v, 'profile')).toEqual(['Default (high)', 'Main 10 (10-bit)', 'Default (high)', 'Default (main)', '—']);
    expect(col(v, 'level')).toEqual(['Auto', '5.1', 'Auto', 'Auto', '—']);
    expect(col(v, 'encoder')).toEqual(['x264 (default)', 'x265 (default)', 'x264 (default)', 'SVT-AV1 (default)', '—']);
    expect(col(v, 'preset')[3]).toBe('10 (default)');
    // With no status, a rung that writes one of the fields shows them; a v2.0.0 ladder does not.
    expect(heads(viewOf('transcoder', s, NO_LIVE, EP))).toContain('Codec');
    const old: Stream = { name: 'a', transcode: { renditions: [{ label: 'hd', height: 720, bitrate_kbps: 1 }] } };
    expect(heads(viewOf('transcoder', old, { status: status('a'), failed: [] }, EP))).not.toContain('Codec');
  });

  it('the transcoder card shows Video: deinterlace and key frame interval', () => {
    const s: Stream = {
      name: 'cam1',
      transcode: { renditions: [{ label: 'hd', height: 720, bitrate_kbps: 2500 }] },
    };
    const video = (
      t: NonNullable<Stream['transcode']>,
      live: LiveFacts = { status: statsStatus('cam1'), failed: [] },
    ) =>
      viewOf('transcoder', { ...s, transcode: { ...s.transcode, ...t } }, live, EP)
        .rows.filter((r) => r.path.startsWith('transcode.video.'))
        .map((r) => [r.label, r.text]);
    expect(video({})).toEqual([
      ['Deinterlace', 'Off (default)'],
      ['Key frame every', "Follows the source's key frames"],
    ]);
    expect(video({ video: { deinterlace: 'tff', keyframe_interval_sec: 4 } })).toEqual([
      ['Deinterlace', 'Top field first'],
      ['Key frame every', '4 s'],
    ]);
    // No ladder runs no video settings; an older server's status has none to show.
    expect(video({ renditions: [], audio: { copy: true } })).toEqual([]);
    expect(video({}, { status: status('cam1'), failed: [] })).toEqual([]);
    expect(video({ video: { deinterlace: 'auto' } }, NO_LIVE)[0]).toEqual(['Deinterlace', 'Auto (detect)']);
  });

  it('rungNow is the rung line without its label and codec', () => {
    expect(rungNow(renditionStat('720p'))).toBe('1280×720 · 29.97 fps · 2.4 of 2.5 Mbit/s · 1.00×');
    expect(rungNow(renditionStat('720p', { speed: null }))).toBe('1280×720 · 29.97 fps · 2.4 of 2.5 Mbit/s');
  });

  it('B-frame caps are information', () => {
    const s: Stream = { name: 'cam1', transcode: { renditions: [{ label: 'hd', height: 720, bitrate_kbps: 2500 }] } };
    const tc = (bframes_capped?: number) => ({
      pid: 9,
      spawns: 1,
      exits: 0,
      encoder_fallbacks: 0,
      encoder_refusals: 0,
      thumbnails: 0,
      ...(bframes_capped === undefined ? {} : { bframes_capped }),
    });
    const view = (n?: number) =>
      viewOf('transcoder', s, { status: statsStatus('cam1', { transcoder: tc(n) }), failed: [] }, EP);
    expect(view(1).notes).toContain(
      "1 B-frame cap: the GPU's NVENC encodes fewer B-frames than asked, and those renditions still run on the GPU.",
    );
    expect(view(2).notes).toContain(
      "2 B-frame caps: the GPU's NVENC encodes fewer B-frames than asked, and those renditions still run on the GPU.",
    );
    for (const n of [0, undefined]) expect(view(n).notes?.some((x) => x.includes('B-frame'))).toBe(false);
    for (const n of [0, 1, 2, undefined]) expect(view(n).warnings ?? []).toEqual([]);
  });

  it('the Tracks card lists the live tracks', () => {
    const v = viewOf('tracks', { name: 'cam1' }, { status: statsStatus('cam1'), failed: [] }, EP);
    expect(v.notes).toEqual([
      'Track 0, video: H.264 · 1920×1080 · 29.97 fps · 4.5 Mbit/s',
      'Track 1, audio: AAC · 48 kHz · 2 ch · 128 kbit/s',
    ]);
    // No stats, or no tracks yet: no notes.
    expect(viewOf('tracks', { name: 'cam1' }, { status: status('cam1'), failed: [] }, EP).notes).toBeUndefined();
    expect(
      viewOf('tracks', { name: 'cam1' }, { status: statsStatus('cam1', { tracks: [] }), failed: [] }, EP).notes,
    ).toBeUndefined();
  });
});

describe('formatLeaf', () => {
  it('formatLeaf words one leaf as the table does: outputs.hls true is "On", dvr.retention_hours 0 is "Off"', () => {
    const s: Stream = { name: 'a' };
    expect(formatLeaf('outputs.hls', true, s)).toBe('On');
    expect(formatLeaf('dvr.retention_hours', 0, s)).toBe('Off');
    expect(formatLeaf('dvr.retention_hours', 6, s)).toBe('6 h');
    expect(formatLeaf('inputs[].timeout_sec', 0, s)).toBe('10 s (default)');
    expect(formatLeaf('outputs.srt_passphrase', 'xxxxx', s)).toBe('Set');
    expect(formatLeaf('transcode.renditions[].b_frames', -1, s)).toBe('None');
    const nv: Stream = { name: 'a', transcode: { renditions: [{ label: 'x' }, { label: 'n', encoder: 'nvenc' }] } };
    expect(formatLeaf('transcode.renditions.1.preset', '', nv)).toBe('p4 (default)');
    expect(formatLeaf('transcode.renditions.0.preset', '', nv)).toBe('veryfast (default)');
  });

  it('formatLeaf words B-frames by codec and profile', () => {
    const b = (v: number | undefined, rung: object) =>
      formatLeaf('transcode.renditions.0.b_frames', v, {
        name: 'a',
        transcode: { renditions: [{ label: 'x', ...rung }] },
      });
    expect(b(undefined, {})).toBe('Encoder default (2)');
    expect(b(undefined, { profile: 'high' })).toBe('Encoder default (2)');
    expect(b(undefined, { codec: 'h265' })).toBe('Encoder default (2)');
    expect(b(undefined, { profile: 'baseline' })).toBe('None (baseline has no B-frames)');
    expect(b(undefined, { codec: 'av1' })).toBe('None (AV1 has no B-frames)');
    // 0 is written, and means none: never the default.
    expect(b(0, {})).toBe('None');
    expect(b(0, { codec: 'av1' })).toBe('None');
    expect(b(-1, { profile: 'baseline' })).toBe('None');
    expect(b(3, {})).toBe('3');
  });

  it('formatLeaf words a size and a fit', () => {
    const s = (rung: object): Stream => ({ name: 'a', transcode: { renditions: [{ label: 'x', ...rung }] } });
    const at = 'transcode.renditions.0';
    expect(formatLeaf(`${at}.width`, 1280, s({}))).toBe('1280 px');
    expect(formatLeaf(`${at}.width`, undefined, s({}))).toBe('Not set');
    expect(formatLeaf(`${at}.resize_mode`, undefined, s({ height: 720 }))).toBe('Not set');
    expect(formatLeaf(`${at}.resize_mode`, undefined, s({ height: 720, width: 1280 }))).toBe('Pad (default)');
    expect(formatLeaf(`${at}.resize_mode`, 'fit', s({ height: 720, width: 1280 }))).toBe('Fit inside');
    expect(formatLeaf(`${at}.codec`, 'vp9', s({}))).toBe('vp9');
  });

  it('formatLeaf words an absent leaf as its zero value: audio_language undefined is "Not declared", outputs.hls undefined is "Off"', () => {
    const s: Stream = { name: 'a' };
    expect(formatLeaf('audio_language', undefined, s)).toBe('Not declared');
    expect(formatLeaf('outputs.hls', undefined, s)).toBe('Off');
    expect(formatLeaf('inputs[].timeout_sec', undefined, s)).toBe('10 s (default)');
    expect(formatLeaf('layout', undefined, s)).toBe('Video and audio');
    expect(formatLeaf('outputs.srt_passphrase', undefined, s)).toBe('Not set');
  });

  it('every FIELD_PATHS leaf has a wording', () => {
    for (const p of FIELD_PATHS) expect(typeof formatLeaf(p, undefined, { name: 'a' }), p).toBe('string');
  });
});

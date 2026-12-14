import { describe, expect, it } from 'vitest';
import type { Stream } from '../../../api/queries';
import { status } from '../../../test/streams';
import { FIELD_PATHS } from './sections';
import {
  CODEC_TEXT,
  codecText,
  formatLeaf,
  INPUT_COLUMNS,
  type LiveFacts,
  PUSH_COLUMNS,
  RUNG_COLUMNS,
  type SectionView,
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

describe('viewOf', () => {
  it('defaults are worded, not shown as 0', () => {
    const s: Stream = {
      name: 'cam1',
      inputs: [{ url: 'rtsp://cam/1', timeout_sec: 0, program: 0 }],
      layout: [],
      audio_language: '',
      transcode: {
        renditions: [
          { label: 'hd', height: 720, bitrate_kbps: 2500, encoder: '', preset: '', max_bitrate_kbps: 0, b_frames: 0 },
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
    const paths = (cols: readonly { path?: string }[]) => cols.flatMap((c) => (c.path === undefined ? [] : [c.path]));
    expect(paths(INPUT_COLUMNS)).toEqual(FIELD_PATHS.filter((p) => p.startsWith('inputs[].')));
    expect(paths(PUSH_COLUMNS)).toEqual(['outputs.push[].url']);
    expect(paths(RUNG_COLUMNS)).toEqual(FIELD_PATHS.filter((p) => p.startsWith('transcode.renditions[].')));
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

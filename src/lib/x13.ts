/**
 * Template inheritance (X13), as the console explains it. A stream that
 * names a template inherits every unit it leaves out; a unit it writes,
 * its off value included, replaces the template's whole unit. Lists are
 * never merged, and `outputs` carries its protection (play_auth and
 * srt_passphrase) with it, but not the playback policy, a unit of its own.
 * `name`, `title`, `description`, `tags`, `disabled` and `template` are
 * always the stream's own.
 */
export type Unit =
  | 'inputs'
  | 'layout'
  | 'audio_language'
  | 'transcode.renditions'
  | 'transcode.audio'
  | 'transcode.watermark'
  | 'transcode.video'
  | 'thumbnail'
  | 'dvr'
  | 'live'
  | 'outputs'
  | 'playback_policy';

/** The units in the server's order, each with the value that turns it off and a note where it needs one. */
export const X13_UNITS: { unit: Unit; off: string; note?: string }[] = [
  { unit: 'inputs', off: 'none', note: 'A stream that writes no inputs runs its template’s.' },
  { unit: 'layout', off: 'layout: [video, audio]', note: 'Both tracks, as with no layout.' },
  { unit: 'audio_language', off: 'audio_language: ""', note: 'No language declared.' },
  {
    unit: 'transcode.renditions',
    off: 'transcode: {renditions: []}',
    note: 'No ladder: the source is served as it comes.',
  },
  { unit: 'transcode.audio', off: 'transcode: {audio: {copy: true}}', note: 'The source’s audio, copied.' },
  { unit: 'transcode.watermark', off: 'transcode: {watermark: {}}', note: 'No watermark.' },
  {
    unit: 'transcode.video',
    off: 'transcode: {video: {}}',
    note: 'Progressive pictures, keys where the source has them.',
  },
  { unit: 'thumbnail', off: 'thumbnail: {}', note: 'A thumbnail is made only with interval_sec above 0.' },
  { unit: 'dvr', off: 'dvr: {}', note: 'No recording; what was recorded ages out.' },
  { unit: 'live', off: 'live: {}', note: 'The default segments: 2 seconds, and 6 of them listed.' },
  {
    unit: 'outputs',
    off: 'outputs: {}',
    note: 'Writing outputs replaces the template’s protection too: play_auth and srt_passphrase go with it.',
  },
  {
    unit: 'playback_policy',
    off: 'playback_policy: ""',
    note: 'No policy: anyone may play, unless play_auth asks for a token.',
  },
];

/** The units in X13's order. */
export const UNITS: readonly Unit[] = X13_UNITS.map((u) => u.unit);

/** The unit that holds the key at path (dvr.x, inputs[].x), if one does. */
export const unitAt = (path: string): Unit | undefined =>
  UNITS.find((u) => path.startsWith(`${u}.`) || path.startsWith(`${u}[]`));

/** The units that arrived with server v2.0.1: an older server refuses their keys. */
const V201_UNITS: ReadonlySet<Unit> = new Set(['transcode.video', 'live', 'playback_policy']);
const V200 = X13_UNITS.filter((u) => !V201_UNITS.has(u.unit));

/** X13_UNITS as the server knows them: without v2.0.1's units when v201 is false (useV201). */
export const unitsFor = (v201: boolean) => (v201 ? X13_UNITS : V200);

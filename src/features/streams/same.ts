import type { InputStat } from '../../api/contract';
import type { Status } from '../../api/queries';
import { isProtected } from './preview';
import type { StreamRow } from './rows';
import { formatKbps, lossText, qualityOf } from './stats';

/**
 * Whether two reads of a stream draw the same: a Streams row or card whose
 * values did not change keeps its elements and skips rendering on the
 * 5-second refresh, so 1000 streams stay smooth.
 */

const sameList = <T>(a: readonly T[] | undefined, b: readonly T[] | undefined, eq = (x: T, y: T) => x === y) =>
  a === b || (a !== undefined && b !== undefined && a.length === b.length && a.every((x, i) => eq(x, b[i] as T)));

type StatusPush = NonNullable<Status['pushes']>[number];
const samePush = (a: StatusPush, b: StatusPush) =>
  a.id === b.id &&
  a.name === b.name &&
  a.target === b.target &&
  a.state === b.state &&
  a.connects === b.connects &&
  a.failures === b.failures &&
  a.last_error === b.last_error;

/**
 * Whether two inputs' statistics show the same: the state, the rate as it
 * is written (a rate that moves inside its shown precision is the same),
 * the loss text, the error count and the newest error. These are what the
 * rate, the dots' titles and the switch menu show.
 */
function sameInputStat(a: InputStat, b: InputStat): boolean {
  if (a.index !== b.index || a.state !== b.state) return false;
  if (a.bitrate_kbps !== b.bitrate_kbps && formatKbps(a.bitrate_kbps) !== formatKbps(b.bitrate_kbps)) return false;
  if ((a.packet_loss && lossText(a.packet_loss)) !== (b.packet_loss && lossText(b.packet_loss))) return false;
  if (a.errors.length !== b.errors.length) return false;
  const x = a.errors[a.errors.length - 1];
  const y = b.errors[b.errors.length - 1];
  return x?.at === y?.at && x?.message === y?.message;
}

/**
 * Whether two reads show the same live statistics (server v2.0.1): the
 * pin, each input's statistics (sameInputStat), the quality word and size
 * of the tallest video, and the renditions' labels in order (the ladder
 * chip's count and title). A v2.0.0 read has none of them, so two such
 * reads are the same here.
 */
function sameStats(a: Status, b: Status): boolean {
  if (a.pinned_input !== b.pinned_input) return false;
  if (!sameList(a.input_stats, b.input_stats, sameInputStat)) return false;
  const qa = qualityOf(a.tracks);
  const qb = qualityOf(b.tracks);
  if (qa?.label !== qb?.label || qa?.title !== qb?.title) return false;
  return sameList(
    a.renditions?.map((r) => r.label),
    b.renditions?.map((r) => r.label),
  );
}

/** Whether two reads show the same in the State, Input and Health cells, and in the live statistics (sameStats). */
function sameStatus(a: Status | undefined, b: Status | undefined): boolean {
  if (a === b) return true;
  if (a === undefined || b === undefined) return false;
  return (
    a.since === b.since &&
    a.restarts === b.restarts &&
    a.rebuilds === b.rebuilds &&
    a.last_error === b.last_error &&
    a.last_error_at === b.last_error_at &&
    a.active_input === b.active_input &&
    a.input_switches === b.input_switches &&
    sameList(a.inputs, b.inputs) &&
    sameList(a.pushes, b.pushes, samePush) &&
    sameStats(a, b)
  );
}

type StatusTrack = Status['tracks'][number];
const sameTrack = (a: StatusTrack, b: StatusTrack) => a.track === b.track && a.kind === b.kind && a.codec === b.codec;

/**
 * Whether two rows draw the same, in the list and in the grid (whose cards
 * also show tracks and play_auth): the row's own fields, measuring
 * included, and its status by value (sameStatus, with the live statistics
 * of sameStats). The read time is not a row field, so a newer read with
 * nothing shown changed is the same row.
 */
export function sameRow(a: StreamRow, b: StreamRow): boolean {
  return (
    a === b ||
    (a.name === b.name &&
      a.kind === b.kind &&
      a.disabled === b.disabled &&
      a.template === b.template &&
      a.title === b.title &&
      sameList(a.tags, b.tags) &&
      a.state === b.state &&
      a.activeInput === b.activeInput &&
      a.viewers === b.viewers &&
      a.lastError === b.lastError &&
      a.served.length === b.served.length &&
      a.served.every((s, i) => s === b.served[i]) &&
      a.outputs.length === b.outputs.length &&
      a.outputs.every((o, i) => o === b.outputs[i]) &&
      sameStatus(a.status, b.status) &&
      sameList(a.status?.tracks, b.status?.tracks, sameTrack) &&
      isProtected(a) === isProtected(b) &&
      sameList(a.failed, b.failed) &&
      a.health?.label === b.health?.label &&
      a.recording === b.recording &&
      a.measuring === b.measuring &&
      sameList(a.health?.reasons, b.health?.reasons))
  );
}

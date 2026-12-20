import type { Status } from '../../api/queries';
import type { StreamRow } from './rows';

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
  a.target === b.target &&
  a.state === b.state &&
  a.connects === b.connects &&
  a.failures === b.failures &&
  a.last_error === b.last_error;

/** Whether two reads show the same in the State, Input and Health cells. */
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
    sameList(a.pushes, b.pushes, samePush)
  );
}

type StatusTrack = Status['tracks'][number];
const sameTrack = (a: StatusTrack, b: StatusTrack) => a.track === b.track && a.kind === b.kind && a.codec === b.codec;
const playAuth = (r: StreamRow) => (r.status?.outputs as { play_auth?: boolean } | undefined)?.play_auth === true;

/** Whether two rows draw the same, in the list and in the grid (whose cards also show tracks and play_auth). */
export function sameRow(a: StreamRow, b: StreamRow): boolean {
  return (
    a === b ||
    (a.name === b.name &&
      a.kind === b.kind &&
      a.disabled === b.disabled &&
      a.template === b.template &&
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
      playAuth(a) === playAuth(b) &&
      sameList(a.failed, b.failed) &&
      a.health?.label === b.health?.label &&
      a.recording === b.recording &&
      sameList(a.health?.reasons, b.health?.reasons))
  );
}

import type { JSX } from 'react';
import type { Status, Stream } from '../../api/queries';

/**
 * A stream's players and play URLs. A stub until its task builds it: it
 * renders nothing, hence the `| null` the final version drops.
 */
export function PlayPanel(_p: { name: string; resolved: Stream; status: Status }): JSX.Element | null {
  return null;
}

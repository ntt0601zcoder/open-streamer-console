import type { JSX } from 'react';

/** REC beside a stream's protocols while its recording gets media: a red dot and the word, never colour alone. */
export function RecChip(): JSX.Element {
  return (
    <span className="badge rec-chip" title="Recording (DVR)">
      <span className="rec-dot" aria-hidden="true" />
      REC
    </span>
  );
}

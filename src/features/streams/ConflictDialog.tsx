import type { Stream } from '../../api/queries';
import { Button } from '../../ui/Button';
import { Dialog } from '../../ui/Dialog';
import { DiffView } from '../../ui/DiffView';
import { ErrorBanner } from '../../ui/ErrorBanner';

const pretty = (s: Stream) => `${JSON.stringify(s, null, 2)}\n`;

/**
 * A 412 (R-CN13): the stream changed since it was opened. It shows the
 * stored document against yours, both read-only. "Overwrite with mine"
 * judges yours again against the fresh stored record and its /resolved,
 * with the same confirms as a first save, then writes it with the fresh
 * ETag; "Discard mine" drops your edit and reloads. To merge, discard or
 * cancel and edit in the form or the JSON tab.
 */
export function ConflictDialog({
  stored,
  mine,
  busy,
  error,
  onOverwrite,
  onDiscard,
  onCancel,
}: {
  stored: Stream;
  mine: Stream;
  busy: boolean;
  error: unknown;
  onOverwrite(): void;
  onDiscard(): void;
  onCancel(): void;
}) {
  return (
    <Dialog
      open
      title="Changed since you opened it"
      onClose={onCancel}
      footer={
        <>
          <Button variant="quiet" onClick={onCancel}>
            Cancel
          </Button>
          <Button onClick={onDiscard}>Discard mine</Button>
          <Button variant="primary" busy={busy} onClick={onOverwrite}>
            Overwrite with mine
          </Button>
        </>
      }
    >
      <p>
        Someone saved this stream after you opened it. The stored document is on the left and yours on the right.
        Overwriting checks yours again against what is stored now.
      </p>
      <DiffView a={pretty(stored)} b={pretty(mine)} aLabel="Stored" bLabel="Yours" language="json" />
      {error !== null && error !== undefined && <ErrorBanner error={error} />}
    </Dialog>
  );
}

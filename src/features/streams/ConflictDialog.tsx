import { useEffect, useState } from 'react';
import type { Stream } from '../../api/queries';
import { Button } from '../../ui/Button';
import { Dialog } from '../../ui/Dialog';
import { DiffView } from '../../ui/DiffView';
import { ErrorBanner } from '../../ui/ErrorBanner';

const pretty = (s: Stream) => `${JSON.stringify(s, null, 2)}\n`;

/**
 * A 412 (R-CN13): the stream changed since it was opened. It shows the
 * stored document against yours, and yours can be edited in place to
 * merge. "Overwrite with mine" writes yours with the stored ETag;
 * "Discard mine" drops your edit and reloads.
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
  onOverwrite(doc: Stream): void;
  onDiscard(): void;
  onCancel(): void;
}) {
  const [text, setText] = useState(() => pretty(mine));
  const [parseError, setParseError] = useState<string | null>(null);
  useEffect(() => setText(pretty(mine)), [mine]);

  const overwrite = () => {
    let doc: unknown;
    try {
      doc = JSON.parse(text);
    } catch {
      setParseError('Your side is not valid JSON. Fix it, or discard it.');
      return;
    }
    if (doc === null || typeof doc !== 'object' || Array.isArray(doc)) {
      setParseError('Your side must be one JSON object.');
      return;
    }
    setParseError(null);
    onOverwrite(doc as Stream);
  };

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
          <Button variant="primary" busy={busy} onClick={overwrite}>
            Overwrite with mine
          </Button>
        </>
      }
    >
      <p>
        Someone saved this stream after you opened it. The stored document is on the left and yours on the right; you
        can edit yours before you overwrite.
      </p>
      <DiffView a={pretty(stored)} b={text} aLabel="Stored" bLabel="Yours" language="json" onChange={setText} />
      {parseError !== null && <ErrorBanner error={parseError} />}
      {error !== null && error !== undefined && <ErrorBanner error={error} />}
    </Dialog>
  );
}

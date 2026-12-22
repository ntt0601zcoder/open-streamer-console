import { type JSX, useId, useState } from 'react';
import { redactText } from '../../lib/redact';

/** A description longer than this many lines or characters opens folded. */
const LINES = 4;
const CHARS = 320;

/**
 * A stream's description (server v2.0.1) as its operator wrote it: plain
 * text with its line breaks, never markup, redacted. A long one is folded
 * to its first lines, with a button for the rest. Nothing for a blank one.
 */
export function Description({ text = '' }: { text?: string | undefined }): JSX.Element | null {
  const id = useId();
  const [open, setOpen] = useState(false);
  const shown = redactText(text).trim();
  if (shown === '') return null;
  const long = shown.length > CHARS || shown.split(/\r\n|\r|\n/).length > LINES;
  return (
    <div className="sd-description">
      <p id={id} dir="auto" data-folded={long && !open ? '' : undefined}>
        {shown}
      </p>
      {long && (
        <button
          type="button"
          className="btn btn-link btn-sm"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((o) => !o)}
        >
          {open ? 'Show less' : 'Show the whole description'}
        </button>
      )}
    </div>
  );
}

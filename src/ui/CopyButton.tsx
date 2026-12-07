import { useEffect, useId, useRef, useState } from 'react';
import { Icon } from './icons';
import { useAnnounce } from './Toasts';

/** What a page without the async clipboard (plain HTTP on a LAN, P-9) asks the user to do. */
export const COPY_HINT = 'Press Ctrl+C (Cmd+C on a Mac) to copy.';
const COPIED_MS = 2_000;

function clipboardWrite(): ((t: string) => Promise<void>) | null {
  if (!window.isSecureContext) return null;
  const c = navigator.clipboard as Clipboard | undefined;
  return c?.writeText === undefined ? null : (t) => c.writeText(t);
}

function selectContents(el: HTMLElement) {
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    el.focus();
    el.select();
    return;
  }
  const range = document.createRange();
  range.selectNodeContents(el);
  const sel = window.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);
}

/**
 * Copies text. In a secure context it uses the clipboard and says
 * "Copied". Where the page has no navigator.clipboard (P-9), or the write
 * is refused, it selects the text, the element selectId names or a
 * read-only box it shows, and tells the user to press Ctrl/Cmd+C.
 */
export function CopyButton({
  text,
  label = 'Copy',
  selectId,
  name,
}: {
  text: string;
  label?: string;
  selectId?: string;
  /** The button's accessible name when the visible label is not enough (a column of Copy buttons). */
  name?: string;
}) {
  const [mode, setMode] = useState<'idle' | 'copied' | 'manual'>('idle');
  const announce = useAnnounce();
  const box = useRef<HTMLInputElement>(null);
  const hintId = useId();

  useEffect(() => {
    if (mode !== 'copied') return;
    const t = setTimeout(() => setMode('idle'), COPIED_MS);
    return () => clearTimeout(t);
  }, [mode]);

  useEffect(() => {
    if (mode !== 'manual') return;
    const target = selectId === undefined ? box.current : document.getElementById(selectId);
    if (target !== null) selectContents(target);
  }, [mode, selectId]);

  const manual = () => {
    setMode('manual');
    announce(COPY_HINT);
  };

  const copy = async () => {
    const write = clipboardWrite();
    if (write === null) {
      manual();
      return;
    }
    try {
      await write(text);
      setMode('copied');
      announce('Copied');
    } catch {
      manual();
    }
  };

  return (
    <span className="copy">
      <button
        type="button"
        className="btn btn--secondary"
        aria-label={name === undefined || mode === 'copied' ? undefined : name}
        onClick={() => void copy()}
      >
        <Icon name={mode === 'copied' ? 'check' : 'copy'} />
        {mode === 'copied' ? 'Copied' : label}
      </button>
      {mode === 'manual' && (
        <>
          {selectId === undefined && (
            <input
              ref={box}
              className="input input--mono copy-box"
              readOnly
              aria-label={name ?? label}
              aria-describedby={hintId}
              value={text}
              onFocus={(e) => e.currentTarget.select()}
            />
          )}
          <span className="copy-hint" id={hintId}>
            {COPY_HINT}
          </span>
        </>
      )}
    </span>
  );
}

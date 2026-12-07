import { useEffect, useRef, useState } from 'react';
import type { Stream } from '../../api/queries';
import { CodeEditor } from '../../ui/CodeEditor';
import { canonical } from './inherit';
import { EditorBar, type StreamEditor } from './SaveFlow';
import { RebuildHint } from './StreamForm';

const pretty = (s: Stream) => `${JSON.stringify(s, null, 2)}\n`;

/** text as one JSON object, or the reason it is not one. */
export function parseDoc(text: string): { doc: Stream } | { error: string } {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return { error: 'This is not valid JSON yet.' };
  }
  if (v === null || typeof v !== 'object' || Array.isArray(v))
    return { error: 'The document must be one JSON object.' };
  return { doc: v as Stream };
}

/**
 * The whole document as JSON (R-CN13). It edits the same draft as the
 * form, and its save goes through the same checks: a unit added here that
 * the stream inherited asks "stop inheriting" exactly as the form does
 * (N-5), and a template change with such a unit is refused.
 */
export function JsonTab({ ed }: { ed: StreamEditor }) {
  const [text, setText] = useState(() => pretty(ed.doc));
  const [parseError, setParseError] = useState<string | null>(null);
  const last = useRef(canonical(ed.doc));

  // A change from outside (the form, Keep inheriting, a save) replaces the text.
  useEffect(() => {
    const c = canonical(ed.doc);
    if (c === last.current) return;
    last.current = c;
    setText(pretty(ed.doc));
    setParseError(null);
  }, [ed.doc]);

  const onChange = (t: string) => {
    setText(t);
    const r = parseDoc(t);
    if ('error' in r) {
      setParseError(r.error);
      return;
    }
    setParseError(null);
    last.current = canonical(r.doc);
    ed.setDoc(r.doc);
  };

  const save = () => {
    const r = parseDoc(text);
    if ('error' in r) {
      setParseError(r.error);
      return;
    }
    ed.save(r.doc);
  };

  return (
    <div className="jsontab">
      <p className="page-note">
        The whole document as stored. Secrets show as xxxxx: leave them as they are to keep them.
      </p>
      <p className="field-hint">
        <span className="mono">transcode</span>, <span className="mono">layout</span> and{' '}
        <span className="mono">thumbnail</span>: <RebuildHint />
      </p>
      <CodeEditor label="Stream document (JSON)" language="json" value={text} onChange={onChange} />
      {parseError !== null && (
        <p className="field-error" role="status">
          {parseError}
        </p>
      )}
      <EditorBar ed={ed} onSave={save} />
    </div>
  );
}

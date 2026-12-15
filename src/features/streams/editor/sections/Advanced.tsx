import type { Ref } from 'react';
import type { Stream } from '../../../../api/queries';
import { Button } from '../../../../ui/Button';
import { Card } from '../../../../ui/Card';
import { CodeEditor } from '../../../../ui/CodeEditor';
import { RebuildHint } from '../fields';
import type { EditorModel } from '../model';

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
 * Advanced (JSON): the whole document as JSON, an editing mode of the
 * same page (R-CN13, Task 8b). The form and the JSON edit one draft, one
 * at a time, so neither shows a stale copy of the other. In the form the
 * card offers Edit as JSON; in JSON it holds the editor and Back to the
 * form, which refuses while the text has an error or holds what the form
 * can't show. Save works here too, with the same review.
 */
export function AdvancedSection({ model, titleRef }: { model: EditorModel; titleRef?: Ref<HTMLHeadingElement> }) {
  const json = model.surface === 'json';
  const parsed = json ? parseDoc(model.jsonText) : null;
  const parseError = parsed !== null && 'error' in parsed ? parsed.error : null;
  return (
    <Card
      id="sec-advanced"
      title="Advanced (JSON)"
      className="editor-card editor-json"
      focusableTitle
      {...(titleRef === undefined ? {} : { titleRef })}
    >
      {json ? (
        <div className="jsontab">
          <p className="text-secondary">
            The whole document as stored. Secrets show as xxxxx: leave them as they are to keep them.
          </p>
          <p className="field-hint">
            <span className="font-monospace">transcode</span>, <span className="font-monospace">layout</span> and{' '}
            <span className="font-monospace">thumbnail</span>: <RebuildHint />
          </p>
          <CodeEditor
            label="Stream document (JSON)"
            language="json"
            value={model.jsonText}
            onChange={model.setJsonText}
          />
          {parseError !== null && (
            <p className="field-error" role="status">
              {parseError}
            </p>
          )}
          <div className="btn-list mt-3">
            <Button onClick={model.toForm}>Back to the form</Button>
          </div>
        </div>
      ) : (
        <div className="d-flex flex-wrap align-items-center gap-3">
          <p className="text-secondary m-0">Edit the whole document as JSON.</p>
          <Button onClick={model.toJson}>Edit as JSON</Button>
        </div>
      )}
    </Card>
  );
}

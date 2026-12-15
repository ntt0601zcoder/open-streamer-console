import { type ReactNode, useState } from 'react';
import type { Stream } from '../../../api/queries';
import { type Draft, newRowId } from './draft';
import { EditorPage } from './EditorPage';
import { useEditModel, useNewModel } from './model';

/*
 * The stream editor's entry points. The pages load this module lazily
 * (R-CN14's budget): the draft model, the checks and the review are only
 * fetched by a page that edits a stream.
 */

/** A new stream's first draft: no input row, or one holding ?input=. */
export function firstDraft(input: string | null): Draft {
  const d: Draft = { name: '', template: '', disabled: false };
  if (input !== null && input !== '')
    d.inputs = [{ id: newRowId(), url: input, timeout: '', program: '', pids: '', headers: [] }];
  return d;
}

/** Editing a stored stream, once its record and /resolved are read. */
export function EditEditor(p: {
  name: string;
  raw: Stream;
  etag: string | undefined;
  resolved: Stream;
  /** A non-blocking note under the header, such as a failed later read. */
  banner?: ReactNode;
}) {
  const model = useEditModel(p.name, p.raw, p.etag, p.resolved);
  return <EditorPage model={model} banner={p.banner} />;
}

/** A new stream; input is ?input= as the page was opened with it. */
export function NewEditor({ input }: { input: string | null }) {
  // The first draft is made once, on mount: the prefill is part of it, so a prefilled page is not dirty.
  const model = useNewModel(useFirst(() => firstDraft(input)));
  return <EditorPage model={model} />;
}

function useFirst<T>(make: () => T): T {
  const [v] = useState(make);
  return v;
}

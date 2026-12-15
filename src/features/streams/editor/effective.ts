import type { Stream } from '../../../api/queries';
import type { Unit } from '../../../lib/x13';
import { unitValue, writes } from '../inherit';

/**
 * The server judges the rules across units on the resolved stream (Unmask
 * and Validate in internal/server/apply.go take the stream as its template
 * resolves it). The editor does the same on the document it would send:
 * each unit is the draft's own value, absent, the template's as /resolved
 * shows it, or unknown, when the console has not read what the stream
 * would inherit after the save.
 */

export interface CheckContext {
  isNew: boolean;
  /** The model's base: the stored raw record the edit is pinned to, or {} for a new stream. */
  base: Stream;
  /** /resolved of the stored record; undefined for a new stream. */
  resolved: Stream | undefined;
}

export type Effective = { known: true; value: unknown } | { known: false };

/**
 * The unit's value as the stream would run it after a save of doc, in
 * this order:
 * 1. doc writes it: doc's value;
 * 2. doc has no template: absent;
 * 3. no /resolved, or doc's template differs from the base's: unknown
 *    (a new stream with a template, an edit that changes the template);
 * 4. the base writes it and doc does not: unknown (/resolved still holds
 *    the stream's own value, not the template's, which comes after the
 *    save: Reset to template, or the last input removed);
 * 5. otherwise: /resolved's value.
 */
export function effectiveUnit(doc: Stream, ctx: CheckContext, unit: Unit): Effective {
  if (writes(doc, unit)) return { known: true, value: unitValue(doc, unit) };
  if ((doc.template ?? '') === '') return { known: true, value: undefined };
  if (ctx.resolved === undefined || (ctx.base.template ?? '') !== (doc.template ?? '')) return { known: false };
  if (writes(ctx.base, unit)) return { known: false };
  return { known: true, value: unitValue(ctx.resolved, unit) };
}

/** The stored inputs' URLs, in the masked form the API sends them. */
export function storedInputUrls(ctx: CheckContext): string[] {
  return ctx.resolved?.inputs?.map((i) => i.url) ?? [];
}

import type { Push } from '../../../api/contract';
import type { Stream } from '../../../api/queries';
import { MASK } from '../../../lib/redact';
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
  /** The names in Assets, when the list was read; absent when it is off, failed or not read yet. */
  assets?: ReadonlySet<string>;
  /** false when the server is older than v2.0.1 (useV201): the checks are then v2.0.0's. */
  v201?: boolean;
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

/**
 * Whether the server holds an SRT passphrase that xxxxx, sent back, keeps:
 * the server unmasks against the resolved stream, so a passphrase the
 * stream writes or inherits from its template counts.
 */
export function storedPassphrase(ctx: CheckContext): boolean {
  return ctx.resolved?.outputs?.srt_passphrase === MASK;
}

/** The stored push targets, their URLs in the masked form the API sends them. */
export function storedPushes(ctx: CheckContext): readonly Push[] {
  return ctx.resolved?.outputs?.push ?? [];
}

/** ASCII lower case: header names are compared with only their ASCII case folded, as the server does. */
export const asciiLower = (s: string) => s.replace(/[A-Z]/g, (c) => c.toLowerCase());

/**
 * Whether xxxxx sent as header name's value under url keeps a stored value:
 * some stored input has exactly this URL (as text, in the masked form both
 * sides use) and holds a header of that name, its ASCII case ignored
 * (spec.KeepHeaders' candidate rule, internal/spec/unmask.go).
 */
export function storedHeader(ctx: CheckContext, url: string, name: string): boolean {
  if (name === '') return false;
  const want = asciiLower(name);
  return (ctx.resolved?.inputs ?? []).some(
    (i) => i.url === url && Object.keys(i.headers ?? {}).some((h) => asciiLower(h) === want),
  );
}

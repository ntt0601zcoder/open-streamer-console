/**
 * The event families a `*` pattern leaves out, as the server's
 * events.Match does (R-CN12, R3-2d): a tab sees them only when it names
 * them, as `session.*` or a full type. The list is kept here once.
 */
export const OPT_IN_FAMILIES: readonly string[] = ['session'];

/** The family of an event type: the text before its first '.'. */
export function familyOf(type: string): string {
  const dot = type.indexOf('.');
  return dot < 0 ? type : type.slice(0, dot);
}

/**
 * Whether type matches one M6.3 pattern: `*` takes every type outside
 * OPT_IN_FAMILIES, `family.*` takes that family, anything else is a type.
 */
export function matchPattern(pattern: string, type: string): boolean {
  if (pattern === '*') return !OPT_IN_FAMILIES.includes(familyOf(type));
  if (pattern.endsWith('.*')) return familyOf(type) === pattern.slice(0, -2);
  return pattern === type;
}

/** Whether type matches any of patterns. */
export function matchAny(patterns: readonly string[], type: string): boolean {
  return patterns.some((p) => matchPattern(p, type));
}

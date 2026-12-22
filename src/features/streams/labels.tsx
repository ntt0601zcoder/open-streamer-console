import type { JSX } from 'react';
import { Link } from 'wouter';
import { redactText } from '../../lib/redact';
import type { StreamRow } from './rows';
import { TitledChip } from './StatChips';

/**
 * A stream's title and tags (server v2.0.1): operators' own words, in any
 * script. The name stays the identifier, so it shows beside the title
 * everywhere, and a stream without a title shows as it always did.
 */

const byTag = new Intl.Collator(undefined, { numeric: true });

/**
 * s for a search: small letters, one Unicode form (the server keeps the one
 * that was typed), and no Latin, Greek or Cyrillic accents, so "bong da"
 * finds "Bóng đá". Marks of other scripts are letters there and stay.
 */
export function fold(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replaceAll('đ', 'd');
}

/** The address's parameter that a tag filter is kept in, once per tag. */
export const TAG_PARAM = 'tag';

/** The tags an address filters by, each once. */
export function tagsIn(q: URLSearchParams): string[] {
  return [...new Set(q.getAll(TAG_PARAM))].filter((t) => t !== '');
}

/** The address of the Streams list filtered by tag. */
export const tagHref = (tag: string) => `/streams?${new URLSearchParams({ [TAG_PARAM]: tag })}`;

/** Every tag of rows with how many rows have it, in natural order; a chosen tag that none has counts 0. */
export function tagCounts(rows: readonly Pick<StreamRow, 'tags'>[], chosen: readonly string[]): [string, number][] {
  const n = new Map<string, number>(chosen.map((t) => [t, 0]));
  for (const r of rows) for (const t of r.tags ?? []) n.set(t, (n.get(t) ?? 0) + 1);
  return [...n].sort(([a], [b]) => byTag.compare(a, b));
}

/** The title and tags of a document as the console shows them, redacted; a blank title is none. */
export function labelsOf(s: { title?: string; tags?: readonly string[] }): { title?: string; tags?: string[] } {
  const title = redactText(s.title ?? '');
  return {
    ...(title.trim() === '' ? {} : { title }),
    ...(s.tags === undefined || s.tags.length === 0 ? {} : { tags: s.tags.map(redactText) }),
  };
}

/** The title with the name beside it, or the name alone. */
export function StreamTitle({ name, title }: { name: string; title?: string | undefined }): JSX.Element {
  if (title === undefined) return <>{name}</>;
  return (
    <>
      <bdi>{title}</bdi> <span className="mono st-title-name">{name}</span>
    </>
  );
}

/** How many of a stream's tags a row or a card shows; the rest are counted. */
export const TAGS_SHOWN = 3;

/** The tags as quiet chips: at most max, then how many more, named in full; links filters the list by each. */
export function TagChips({
  tags = [],
  max = Number.POSITIVE_INFINITY,
  links = false,
}: {
  tags?: readonly string[] | undefined;
  max?: number;
  links?: boolean;
}): JSX.Element | null {
  if (tags.length === 0) return null;
  const rest = tags.slice(max);
  return (
    <ul className="st-tags" aria-label="Tags">
      {tags.slice(0, max).map((t) => (
        <li key={t}>
          {links ? (
            <Link href={tagHref(t)} className="badge os-chip st-tag" title={`Streams tagged ${t}`}>
              <bdi>{t}</bdi>
            </Link>
          ) : (
            <span className="badge os-chip st-tag" title={t}>
              <bdi>{t}</bdi>
            </span>
          )}
        </li>
      ))}
      {rest.length > 0 && (
        <li>
          <TitledChip title={rest.join(', ')}>{`+${rest.length}`}</TitledChip>
        </li>
      )}
    </ul>
  );
}

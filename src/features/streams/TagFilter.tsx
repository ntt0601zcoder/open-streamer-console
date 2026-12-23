import { type JSX, useId } from 'react';
import { formatCount } from '../../ui/format';
import { Menu } from '../../ui/Menu';
import { tagCounts } from './labels';
import type { StreamRow } from './rows';

/**
 * The list's tag filter: a panel with a box per tag of rows and how many
 * streams have it. A stream passes with every ticked tag. Nothing on a
 * server where no stream has a tag, unless the address asks for one.
 */
export function TagFilter({
  rows,
  chosen,
  onChange,
}: {
  rows: readonly StreamRow[];
  chosen: readonly string[];
  onChange(tags: string[]): void;
}): JSX.Element | null {
  const id = useId();
  const tags = tagCounts(rows, chosen);
  if (tags.length === 0) return null;
  return (
    <Menu
      label={chosen.length === 0 ? 'Tags' : `Tags: ${formatCount(chosen.length)}`}
      className="tag-filter"
      toggleClassName="btn"
      placement="clamped"
    >
      {() => (
        <fieldset aria-describedby={id}>
          <legend className="visually-hidden">Filter by tag</legend>
          <p id={id} className="text-secondary tag-filter-hint">
            Streams with every ticked tag
          </p>
          {tags.map(([tag, n]) => (
            <label key={tag} className="dropdown-item tag-filter-item">
              <input
                type="checkbox"
                className="form-check-input m-0"
                checked={chosen.includes(tag)}
                onChange={(e) => onChange(e.target.checked ? [...chosen, tag] : chosen.filter((t) => t !== tag))}
              />
              <bdi className="tag-filter-name">{tag}</bdi>{' '}
              <span className="text-secondary tag-filter-count">{formatCount(n)}</span>
            </label>
          ))}
        </fieldset>
      )}
    </Menu>
  );
}

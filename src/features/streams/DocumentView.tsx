import { useId } from 'react';
import type { Stream } from '../../api/queries';
import { unitsFor, X13_UNITS } from '../../lib/x13';
import { TableScroll } from '../../ui/TableScroll';
import { inheritedUnits, writes } from './inherit';

/** How a unit stands in a stream: written by it, inherited from its template, or set by neither. */
export type UnitSource = 'own' | 'inherited' | 'unset';

/** Each X13 unit's source in raw, judged against resolved. */
export function unitSources(raw: Stream, resolved: Stream): Record<string, UnitSource> {
  const inherited = new Set(inheritedUnits(raw, resolved));
  const out: Record<string, UnitSource> = {};
  for (const { unit } of X13_UNITS) out[unit] = writes(raw, unit) ? 'own' : inherited.has(unit) ? 'inherited' : 'unset';
  return out;
}

/** A unit's mark: "own", "inherited from t" or "not set". */
export function SourceMark({ source, template }: { source: UnitSource; template: string }) {
  if (source === 'inherited')
    return <span className="src-mark" data-src="inherited">{`inherited from ${template}`}</span>;
  if (source === 'own')
    return (
      <span className="src-mark" data-src="own">
        own
      </span>
    );
  return (
    <span className="src-mark" data-src="unset">
      not set
    </span>
  );
}

const pretty = (s: Stream) => JSON.stringify(s, null, 2);

/**
 * The raw record beside the resolved one (R-CN13, M6.5's hand-over). The
 * unit table says where each X13 unit comes from, with its off value as
 * help. Both documents are as the server sent them: every secret is
 * already the mask. A runtime stream has no record; its raw document is
 * {name, template}, so every unit it runs is inherited. v201 false leaves
 * out the units a server older than v2.0.1 refuses.
 */
export function DocumentView({
  raw,
  resolved,
  runtime = false,
  v201 = true,
}: {
  raw: Stream;
  resolved: Stream;
  runtime?: boolean;
  v201?: boolean;
}) {
  const template = raw.template ?? '';
  const sources = unitSources(raw, resolved);
  const id = useId();
  return (
    <div className="docview">
      {runtime && (
        <p className="page-note">
          A runtime stream has no record of its own: a publish to template <span className="mono">{template}</span> made
          it, and it lives in memory. Every unit it runs comes from the template.
        </p>
      )}
      <TableScroll
        label={template === '' ? 'Units' : `Units, and which come from template ${template}`}
        className="table-wrap"
      >
        <table className="table unit-table">
          <caption className="table-caption">
            {template === '' ? 'Units' : `Units, and which come from template ${template}`}
          </caption>
          <thead>
            <tr>
              <th scope="col">Unit</th>
              <th scope="col">Source</th>
              <th scope="col">To turn it off, write</th>
            </tr>
          </thead>
          <tbody>
            {unitsFor(v201).map(({ unit, off, note }) => (
              <tr key={unit} data-unit={unit}>
                <th scope="row" className="mono">
                  {unit}
                </th>
                <td>
                  <SourceMark source={sources[unit] ?? 'unset'} template={template} />
                </td>
                <td>
                  {off === 'none' ? 'It has no off value.' : <span className="mono">{off}</span>}
                  {note !== undefined && <span className="unit-note"> {note}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableScroll>
      <div className="docpair">
        <section aria-labelledby={`${id}-raw`}>
          <h2 id={`${id}-raw`} className="docpair-title">
            As written
          </h2>
          <p className="page-note">
            {runtime ? 'What the publish made: no record in the config.' : 'The record in the config, with its ETag.'}
          </p>
          {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region must be reachable by keyboard. */}
          <pre className="doc mono" tabIndex={0}>
            {pretty(raw)}
          </pre>
        </section>
        <section aria-labelledby={`${id}-res`}>
          <h2 id={`${id}-res`} className="docpair-title">
            As it runs
          </h2>
          <p className="page-note">
            {template === '' ? 'The same document: it names no template.' : `Filled in from template ${template}.`}
          </p>
          {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region must be reachable by keyboard. */}
          <pre className="doc mono" tabIndex={0}>
            {pretty(resolved)}
          </pre>
        </section>
      </div>
    </div>
  );
}

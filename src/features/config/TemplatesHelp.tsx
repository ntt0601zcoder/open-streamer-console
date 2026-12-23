import { useId } from 'react';
import { unitsFor } from '../../lib/x13';
import { Button } from '../../ui/Button';
import { Icon } from '../../ui/icons';
import { TableScroll } from '../../ui/TableScroll';
import type { OutlineItem } from './outline';

/** How many streams name each template: configured ones and runtime ones apart. */
export interface TemplateUse {
  streams: number;
  runtime: number;
}

/** X13_UNITS writes a unit with no off value (inputs) as 'none'; '' is read the same way. */
const noOff = (off: string) => off === '' || off === 'none';

/** "used by 3 streams, 1 of them runtime", from the stored streams (GET /streams), not the text. */
function usedBy(u: TemplateUse | undefined): string {
  if (u === undefined || u.streams === 0) return 'used by no stream';
  const n = u.streams === 1 ? 'used by 1 stream' : `used by ${u.streams} streams`;
  return u.runtime === 0 ? n : `${n}, ${u.runtime} of them runtime`;
}

/**
 * Templates are edited in the config text (M6.5: no route of their own).
 * This panel lists the config's templates with a jump to each, and X13 as
 * help: each unit a stream inherits whole and the value that turns it off.
 * The units come from X13_UNITS (P-14), never written out again here;
 * v201 false leaves out those a server older than v2.0.1 refuses.
 */
export function TemplatesHelp({
  templates,
  usage,
  missing,
  v201 = true,
  onJump,
}: {
  templates: OutlineItem[];
  /** Streams per template name; absent until GET /streams is read. */
  usage?: ReadonlyMap<string, TemplateUse>;
  /** A template a link asked for (?t=) that the text does not have. */
  missing?: string;
  /** Whether the server has v2.0.1's units (useV201). */
  v201?: boolean;
  onJump(from: number): void;
}) {
  const titleId = useId();
  return (
    <div className="cfg-help">
      {missing !== undefined && (
        <div className="alert banner" data-tone="warn" role="status">
          <Icon name="warn" />
          <p>
            This config has no template named <span className="mono">{missing}</span>.
          </p>
        </div>
      )}
      <h3 className="cfg-side-title" id={titleId}>
        Templates in this config
      </h3>
      {templates.length === 0 ? (
        <p className="page-note">
          None. Add a <code className="mono">templates:</code> list to the config text.
        </p>
      ) : (
        <ul className="cfg-jumps" aria-labelledby={titleId}>
          {templates.map((t) => (
            <li key={`${t.label}@${t.from}`}>
              <Button size="sm" variant="quiet" className="cfg-jump" onClick={() => onJump(t.from)}>
                <span className="mono">{t.label}</span>
              </Button>
              {usage !== undefined && <span className="cfg-used">{usedBy(usage.get(t.label))}</span>}
            </li>
          ))}
        </ul>
      )}

      <h3 className="cfg-side-title">How a stream inherits</h3>
      <p>
        A stream that names a template (<code className="mono">template: cams</code>) takes each unit below from it,
        whole, unless it writes that unit itself. Write a unit's off value to turn an inherited unit off. A stream's
        page shows what it runs beside what it writes.
        {v201 && ' A template gives no title, description or tags: they are each stream’s own.'}
      </p>
      <div className="alert banner" data-tone="warn" role="note">
        <Icon name="warn" />
        <p>
          <strong>outputs is one unit.</strong> A stream that writes its own outputs replaces all of the template's: its
          switches, push targets, play_auth and srt_passphrase. Under a protected template, such a stream plays without
          a token unless it sets play_auth itself.
        </p>
      </div>
      <h3 className="cfg-side-title">Auto-publish</h3>
      <p>
        A template with prefixes takes publishes: a publish to <code className="mono">prefix/name</code> makes a runtime
        stream from the template, named after the path with <code className="mono">-</code> for each{' '}
        <code className="mono">/</code>. Its inputs are one <code className="mono">publish://</code> input. With{' '}
        <code className="mono">publish_auth: true</code> such a publish needs a publish token, which needs{' '}
        <code className="mono">sessions.token_secret</code>; without it, anyone who can reach the server can publish
        there, up to <code className="mono">max_streams</code> at once.
      </p>
      <TableScroll label="Units a stream inherits from its template, and their off values">
        <table className="table cfg-units">
          <caption className="visually-hidden">Units a stream inherits from its template, and their off values</caption>
          <thead>
            <tr>
              <th scope="col">Unit</th>
              <th scope="col">Off value</th>
            </tr>
          </thead>
          <tbody>
            {unitsFor(v201).map((u) => (
              <tr key={u.unit}>
                <th scope="row" className="mono">
                  {u.unit}
                </th>
                <td>
                  {noOff(u.off) ? <span>No off value</span> : <code className="mono">{u.off}</code>}
                  {u.note !== undefined && <p className="cfg-unit-note">{u.note}</p>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableScroll>
    </div>
  );
}

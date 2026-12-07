import { X13_UNITS } from '../../lib/x13';
import { Button } from '../../ui/Button';
import type { OutlineItem } from './outline';

/**
 * Templates are edited in the config text (M6.5: no route of their own).
 * This panel lists the config's templates with a jump to each, and X13 as
 * help: each unit a stream inherits whole and the value that turns it off.
 * The units come from X13_UNITS (P-14), never written out again here.
 */
/** X13_UNITS writes a unit with no off value (inputs) as 'none'; '' is read the same way. */
const noOff = (off: string) => off === '' || off === 'none';

export function TemplatesHelp({ templates, onJump }: { templates: OutlineItem[]; onJump(from: number): void }) {
  return (
    <div className="cfg-help">
      <h3 className="cfg-side-title">Templates in this config</h3>
      {templates.length === 0 ? (
        <p className="page-note">
          None. Add a <code className="mono">templates:</code> list to the config text.
        </p>
      ) : (
        <ul className="cfg-jumps">
          {templates.map((t) => (
            <li key={`${t.label}@${t.from}`}>
              <Button variant="quiet" className="btn--compact cfg-jump" onClick={() => onJump(t.from)}>
                <span className="mono">{t.label}</span>
              </Button>
            </li>
          ))}
        </ul>
      )}

      <h3 className="cfg-side-title">How a stream inherits</h3>
      <p>
        A stream that names a template (<code className="mono">template: cams</code>) takes each unit below from it,
        whole, unless it writes that unit itself. Write a unit's off value to turn an inherited unit off. A stream's
        page shows what it runs beside what it writes.
      </p>
      <div className="cfg-warn" role="note">
        <p>
          <strong>outputs is one unit.</strong> A stream that writes its own outputs replaces all of the template's: its
          switches, push targets, play_auth and srt_passphrase. Under a protected template, such a stream plays without
          a token unless it sets play_auth itself.
        </p>
      </div>
      <table className="table cfg-units">
        <caption className="visually-hidden">Units a stream inherits from its template, and their off values</caption>
        <thead>
          <tr>
            <th scope="col">Unit</th>
            <th scope="col">Off value</th>
          </tr>
        </thead>
        <tbody>
          {X13_UNITS.map((u) => (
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
    </div>
  );
}

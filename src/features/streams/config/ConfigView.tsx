import { Fragment, useId } from 'react';
import { Link } from 'wouter';
import type { Stream } from '../../../api/queries';
import { usePolicies, useSession, useV201 } from '../../../api/queries';
import type { components } from '../../../api/schema';
import { allowed } from '../../../app/routes';
import type { Unit } from '../../../lib/x13';
import { Card } from '../../../ui/Card';
import { Icon } from '../../../ui/icons';
import { TableScroll } from '../../../ui/TableScroll';
import { SourceMark, unitSources } from '../DocumentView';
import { type SectionDef, type SectionId, sectionsFor } from './sections';
import {
  INPUT_COLUMNS,
  type LiveFacts,
  type SectionView,
  showsVideo,
  tableOf,
  type ViewCell,
  type ViewColumn,
  type ViewRow,
  viewOf,
} from './values';

type Input = components['schemas']['Input'];

/** The sections whose card takes the whole row: the three tables. */
const WIDE: ReadonlySet<SectionId> = new Set(['inputs', 'transcoder', 'push']);
/** The sections that are part of the outputs unit without being it. */
const PART_OF_OUTPUTS: ReadonlySet<SectionId> = new Set(['protection', 'push']);

function Cell({ c }: { c: ViewCell }) {
  if (c.details !== undefined)
    return (
      <details className="sc-details">
        <summary>{c.details.summary}</summary>
        <ul>
          {c.details.lines.map((l, i) => (
            // Lines may repeat (the same error twice): the position is the identity.
            // biome-ignore lint/suspicious/noArrayIndexKey: see above.
            <li key={i}>{l}</li>
          ))}
        </ul>
      </details>
    );
  return (
    <span className={c.mono === true ? 'font-monospace' : undefined} title={c.title}>
      {c.icon !== undefined && <Icon name={c.icon} size={16} />}
      {c.text}
    </span>
  );
}

function Row({ r, canOpen }: { r: ViewRow; canOpen(href: string): boolean }) {
  if (r.link !== undefined && !canOpen(r.link.href)) return null;
  return (
    <div
      className={r.prose === true && r.path === 'description' ? 'datagrid-item sc-wide' : 'datagrid-item'}
      data-path={r.path}
    >
      <div className="datagrid-title">{r.label}</div>
      <div
        className={['datagrid-content', r.mono === true ? 'font-monospace' : '', r.prose === true ? 'sc-prose' : '']
          .filter(Boolean)
          .join(' ')}
        dir={r.prose === true ? 'auto' : undefined}
      >
        {r.icon !== undefined && <Icon name={r.icon} size={16} />}
        {r.link === undefined ? r.text : <Link href={r.link.href}>{r.link.text}</Link>}
      </div>
    </div>
  );
}

function Marks({
  units,
  part,
  sources,
  template,
}: {
  units: readonly Unit[];
  part: boolean;
  sources: Record<string, string>;
  template: string;
}) {
  if (units.length === 0) return null;
  const mark = (u: Unit) => (
    <SourceMark source={(sources[u] ?? 'unset') as 'own' | 'inherited' | 'unset'} template={template} />
  );
  return (
    <span className="sc-marks">
      {part && <span>Part of outputs:</span>}
      {units.map((u) => (
        <Fragment key={u}>
          {units.length > 1 ? (
            <span className="sc-mark">
              <span className="font-monospace">{u}</span> {mark(u)}
            </span>
          ) : (
            mark(u)
          )}
        </Fragment>
      ))}
    </span>
  );
}

/**
 * The footer's lines: short notes share one line, joined by " · "; a note
 * that is a sentence (ends with a full stop) or holds " · " parts of its
 * own (a track's line) stands on its own line.
 */
export function noteLines(notes: readonly string[]): string[] {
  const out: string[] = [];
  let run: string[] = [];
  const flush = () => {
    if (run.length > 0) out.push(run.join(' · '));
    run = [];
  };
  for (const n of notes) {
    if (n.endsWith('.') || n.includes(' · ')) {
      flush();
      out.push(n);
    } else run.push(n);
  }
  flush();
  return out;
}

/** A section's read-only body: its rows, its table, its notes. The editor's Pending cards show it too. */
export function SectionBody({
  def,
  view,
  canOpen,
}: {
  def: SectionDef;
  view: SectionView;
  canOpen(href: string): boolean;
}) {
  const rows = view.rows.filter((r) => r.link === undefined || canOpen(r.link.href));
  return (
    <>
      {view.empty !== undefined && <p className="card-body text-secondary sc-empty">{view.empty}</p>}
      {rows.length > 0 && (
        <div className="card-body">
          <div className="datagrid">
            {rows.map((r) => (
              <Row key={`${r.path}-${r.label}`} r={r} canOpen={canOpen} />
            ))}
          </div>
        </div>
      )}
      {view.table !== undefined && (
        <TableScroll label={def.title} className="table-responsive">
          <table className="table table-vcenter card-table sc-table">
            <caption className="visually-hidden">{def.title}</caption>
            <thead>
              <tr>
                {view.table.columns.map((c) => (
                  <th key={c.id} scope="col" data-path={c.path}>
                    {c.header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {view.table.rows.map((r) => (
                <tr key={r.key}>
                  {r.cells.map((c, i) => (
                    <td key={view.table?.columns[i]?.id ?? i}>
                      <Cell c={c} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
      )}
      {((view.notes?.length ?? 0) > 0 || (view.warnings?.length ?? 0) > 0) && (
        <div className="card-footer sc-notes">
          {view.warnings?.map((w) => (
            <p key={w} className="sc-warn">
              <Icon name="warn" size={16} />
              {w}
            </p>
          ))}
          {noteLines(view.notes ?? []).map((n) => (
            <p key={n} className="text-secondary">
              {n}
            </p>
          ))}
        </div>
      )}
    </>
  );
}

/**
 * The stream's whole configuration as read-only cards (the amendment of
 * 2026-12-14): one card per section, values as the stream runs them
 * (resolved, defaults worded), each unit marked as the stream's own or
 * inherited from its template, with the live state beside the values
 * (the input in use, viewers per output, each push's state, the
 * transcoder's process). A runtime stream's raw document is {name,
 * template}, so every unit reads inherited. columns replaces the inputs
 * table's columns (for a test, and for a later column). An editor gets an
 * Edit link on each card of a configured stream, to that section of the
 * editor.
 */
export function ConfigView({
  name,
  raw,
  resolved,
  live,
  runtime,
  columns = INPUT_COLUMNS,
}: {
  name: string;
  raw: Stream;
  resolved: Stream;
  live: LiveFacts;
  runtime: boolean;
  columns?: readonly ViewColumn<Input>[];
}) {
  const session = useSession();
  const id = useId();
  const template = raw.template ?? resolved.template ?? '';
  const sources = unitSources(runtime ? { name, ...(template === '' ? {} : { template }) } : raw, resolved);
  const endpoints = session?.endpoints ?? {};
  const role = session?.role;
  const canOpen = (href: string) => role !== undefined && allowed(href, role);
  const editHref = (def: SectionDef) => `/streams/${encodeURIComponent(name)}/edit?section=${def.id}`;
  const editable = !runtime && canOpen(`/streams/${encodeURIComponent(name)}/edit`);

  // The policies' own read says whether the server has any: a v2.0.0 server answers its route with a plain 404.
  const hasPolicies = useV201();
  const read = usePolicies({ enabled: hasPolicies });
  const facts: LiveFacts = {
    ...live,
    v201: hasPolicies,
    policies: {
      list: read.data?.policies ?? null,
      missing: !hasPolicies,
      // An answer read before still shows when a later read fails.
      failed: read.data === undefined && read.error !== null,
    },
  };

  // A server older than v2.0.1 has no video settings, no live segments and no playback policy: no mark for them.
  const video = showsVideo(resolved, live);
  const unitsOf = (def: SectionDef) =>
    def.units.filter((u) => (u === 'transcode.video' ? video : u === 'playback_policy' ? hasPolicies : true));

  const viewFor = (def: SectionDef): SectionView => {
    const v = viewOf(def.id, resolved, facts, endpoints);
    if (def.id !== 'inputs' || columns === INPUT_COLUMNS || v.table === undefined) return v;
    return { ...v, table: tableOf(columns, resolved.inputs ?? [], live, (i) => `input-${i}`) };
  };

  return (
    <section className="sc" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="page-subtitle sc-title">
        Configuration
      </h2>
      <p className="text-secondary sc-intro">
        {template === ''
          ? 'Values as the stream runs them.'
          : `Values as the stream runs them. Each unit says whether this stream writes it or inherits it from template ${template}.`}
      </p>
      <div className="row row-cards sc-grid">
        {sectionsFor(hasPolicies).map((def) => (
          <div key={def.id} className={WIDE.has(def.id) ? 'col-12' : 'col-lg-6'} data-section={def.id}>
            <Card
              level={3}
              flush
              title={def.title}
              className="sc-card"
              subtitle={
                def.units.length === 0 ? undefined : (
                  <Marks
                    units={unitsOf(def)}
                    part={PART_OF_OUTPUTS.has(def.id)}
                    sources={sources}
                    template={template}
                  />
                )
              }
              actions={
                editable ? (
                  <Link href={editHref(def)} className="btn btn-sm" aria-label={`Edit ${def.title}`}>
                    Edit
                  </Link>
                ) : undefined
              }
            >
              <SectionBody def={def} view={viewFor(def)} canOpen={canOpen} />
            </Card>
          </div>
        ))}
      </div>
    </section>
  );
}

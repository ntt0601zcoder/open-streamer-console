import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'wouter';
import { api } from '../../api/client';
import type { Status } from '../../api/queries';
import { invalidate, useSession } from '../../api/queries';
import { useCan } from '../../app/useCan';
import { Button } from '../../ui/Button';
import { Card } from '../../ui/Card';
import { ConfirmDialog } from '../../ui/ConfirmDialog';
import { EmptyState } from '../../ui/EmptyState';
import { ErrorBanner } from '../../ui/ErrorBanner';
import { formatCount, formatDateTime, formatSince } from '../../ui/format';
import { Icon } from '../../ui/icons';
import { StatusLamp } from '../../ui/StatusLamp';
import { TableScroll } from '../../ui/TableScroll';
import { useAnnounce, useToast } from '../../ui/Toasts';
import { useNow } from '../../ui/useNow';
import { HealthBadge } from './HealthBadge';
import { InputDots } from './InputDots';
import { LastError } from './LastError';
import { PushStates } from './PushStates';
import { RowThumb } from './RowThumb';
import { nameOrder, OUTPUT_LABEL, type RowState, type StreamRow, stateRank } from './rows';

type SortKey = 'name' | 'state' | 'viewers';
type SortDir = 'ascending' | 'descending';
/** '' is every state; trouble is no_input and backoff. */
type StateFilter = '' | 'trouble' | RowState;
type KindFilter = '' | StreamRow['kind'];

const STATE_OPTIONS: readonly { value: StateFilter; label: string }[] = [
  { value: '', label: 'All states' },
  { value: 'trouble', label: 'No input or backoff' },
  { value: 'running', label: 'Running' },
  { value: 'starting', label: 'Starting' },
  { value: 'backoff', label: 'Backoff' },
  { value: 'no_input', label: 'No input' },
  { value: 'stopped', label: 'Stopped' },
  { value: 'disabled', label: 'Disabled' },
];

const KIND_OPTIONS: readonly { value: KindFilter; label: string }[] = [
  { value: '', label: 'All streams' },
  { value: 'configured', label: 'Configured' },
  { value: 'runtime', label: 'Runtime' },
];

const byName = (a: StreamRow, b: StreamRow) => nameOrder.compare(a.name, b.name);
const COMPARE: Record<SortKey, (a: StreamRow, b: StreamRow) => number> = {
  name: byName,
  state: (a, b) => stateRank(a.state) - stateRank(b.state) || byName(a, b),
  viewers: (a, b) => a.viewers - b.viewers || byName(a, b),
};

function matchesState(f: StateFilter, s: RowState): boolean {
  if (f === '') return true;
  if (f === 'trouble') return s === 'no_input' || s === 'backoff';
  return f === s;
}

const haystack = (r: StreamRow) => [r.name, r.template ?? '', ...r.served].join('\n').toLowerCase();

function countText(shown: number, total: number): string {
  const noun = total === 1 ? 'stream' : 'streams';
  return shown === total ? `${formatCount(total)} ${noun}` : `${formatCount(shown)} of ${formatCount(total)} ${noun}`;
}

const sameList = <T,>(a: readonly T[] | undefined, b: readonly T[] | undefined, eq = (x: T, y: T) => x === y) =>
  a === b || (a !== undefined && b !== undefined && a.length === b.length && a.every((x, i) => eq(x, b[i] as T)));

type StatusPush = NonNullable<Status['pushes']>[number];
const samePush = (a: StatusPush, b: StatusPush) =>
  a.id === b.id &&
  a.target === b.target &&
  a.state === b.state &&
  a.connects === b.connects &&
  a.failures === b.failures &&
  a.last_error === b.last_error;

/** Whether two reads show the same in the State, Input and Health cells. */
function sameStatus(a: Status | undefined, b: Status | undefined): boolean {
  if (a === b) return true;
  if (a === undefined || b === undefined) return false;
  return (
    a.since === b.since &&
    a.restarts === b.restarts &&
    a.rebuilds === b.rebuilds &&
    a.last_error === b.last_error &&
    a.last_error_at === b.last_error_at &&
    a.active_input === b.active_input &&
    a.input_switches === b.input_switches &&
    sameList(a.inputs, b.inputs) &&
    sameList(a.pushes, b.pushes, samePush)
  );
}

function sameRow(a: StreamRow, b: StreamRow): boolean {
  return (
    a === b ||
    (a.name === b.name &&
      a.kind === b.kind &&
      a.disabled === b.disabled &&
      a.template === b.template &&
      a.state === b.state &&
      a.activeInput === b.activeInput &&
      a.viewers === b.viewers &&
      a.lastError === b.lastError &&
      a.served.length === b.served.length &&
      a.served.every((s, i) => s === b.served[i]) &&
      a.outputs.length === b.outputs.length &&
      a.outputs.every((o, i) => o === b.outputs[i]) &&
      sameStatus(a.status, b.status) &&
      sameList(a.failed, b.failed) &&
      a.health?.label === b.health?.label &&
      sameList(a.health?.reasons, b.health?.reasons))
  );
}

const plural = (n: number, one: string, many: string) => `${formatCount(n)} ${n === 1 ? one : many}`;

/**
 * The State cell's second line: how long it has been up while running, or
 * between runs; nothing when stopped, nor while a generation waits for an
 * input (starting, no input), which is not up.
 */
function Uptime({ r, now }: { r: StreamRow; now: Date }) {
  const st = r.status;
  if (st === undefined || r.state === 'stopped' || r.state === 'disabled') return null;
  if (st.since === null) return <div className="st-sub text-secondary">between runs</div>;
  if (r.state !== 'running') return null;
  return (
    <div className="st-sub text-secondary">
      <time
        dateTime={st.since}
        title={`Up since ${formatDateTime(st.since)}`}
      >{`up ${formatSince(st.since, now)}`}</time>
    </div>
  );
}

/** The Health cell: the last error, the restarts and rebuilds when there were any, and each push. */
function HealthCell({ st, now }: { st: Status; now: Date }) {
  const churn = st.restarts > 0 || st.rebuilds > 0;
  return (
    <>
      <LastError status={st} now={now} compact />
      {churn && (
        <div className="st-sub text-secondary">
          {`${plural(st.restarts, 'restart', 'restarts')} · ${plural(st.rebuilds, 'rebuild', 'rebuilds')}`}
        </div>
      )}
      <PushStates status={st} compact />
    </>
  );
}

interface RowProps {
  r: StreamRow;
  /** A minute tick: a row redraws its relative times then even when nothing else changed. */
  now: number;
  canDelete: boolean;
  onDelete(name: string): void;
}

/**
 * One row. A refresh every 5 s hands new row objects; a row whose values
 * did not change keeps its elements and skips rendering, so 1000 rows
 * stay smooth.
 */
const Row = memo(
  function Row({ r, canDelete, onDelete }: RowProps) {
    // The clock at this render: a new read renders the row at once, and the now prop redraws it each minute.
    const at = new Date();
    return (
      <tr data-name={r.name}>
        <td className="st-thumb">
          <RowThumb name={r.name} />
        </td>
        <td className="st-name">
          <div className="st-name-line">
            <Link href={`/streams/${encodeURIComponent(r.name)}`} className="mono st-link">
              {r.name}
            </Link>
            {r.kind === 'runtime' && <span className="badge">Runtime</span>}
          </div>
          {r.template !== undefined && <div className="st-sub text-secondary mono">{r.template}</div>}
        </td>
        <td className="st-state">
          <span className="st-lamps">
            <StatusLamp state={r.state} />
            {r.health !== undefined && <HealthBadge health={r.health} />}
          </span>
          <Uptime r={r} now={at} />
        </td>
        <td className="st-protocols">
          <span className="st-chips">
            {r.outputs.map((o) => (
              <span key={o} className="badge os-chip">
                {OUTPUT_LABEL[o]}
              </span>
            ))}
          </span>
        </td>
        <td className="num">{formatCount(r.viewers)}</td>
        <td className="st-input">
          {r.status !== undefined && <InputDots status={r.status} failed={r.failed ?? []} compact />}
          {r.activeInput !== undefined && (
            <span className="st-url mono text-secondary" title={r.activeInput}>
              {r.activeInput}
            </span>
          )}
        </td>
        <td className="st-health">{r.status !== undefined && <HealthCell st={r.status} now={at} />}</td>
        {canDelete && (
          <td className="st-actions">
            {r.kind === 'configured' && (
              <Button
                variant="quiet"
                className="btn--compact"
                aria-label={`Delete ${r.name}`}
                onClick={() => onDelete(r.name)}
              >
                Delete
              </Button>
            )}
          </td>
        )}
      </tr>
    );
  },
  (a, b) => a.now === b.now && a.canDelete === b.canDelete && a.onDelete === b.onDelete && sameRow(a.r, b.r),
);

function SortHeader({
  k,
  label,
  sort,
  onSort,
  numeric = false,
  className,
}: {
  k: SortKey;
  label: string;
  sort: { key: SortKey; dir: SortDir } | undefined;
  onSort(k: SortKey): void;
  numeric?: boolean;
  className?: string;
}) {
  const dir = sort?.key === k ? sort.dir : undefined;
  const cls = [numeric ? 'num' : '', className ?? ''].filter(Boolean).join(' ');
  return (
    <th scope="col" aria-sort={dir} className={cls === '' ? undefined : cls}>
      <button type="button" className="sort" onClick={() => onSort(k)}>
        {label}
        <Icon name={dir === 'ascending' ? 'sort-up' : dir === 'descending' ? 'sort-down' : 'sort-both'} size={14} />
      </button>
    </th>
  );
}

/**
 * The Streams list (R-CN13): configured and runtime streams in one table,
 * filtered by text (name, template, served names), state and kind, and
 * sorted by name, state or viewers. A filter change says the new count
 * through the console's polite region. Each row shows the stream's
 * thumbnail (RowThumb: only rows on screen read theirs), its template,
 * state with Exhausted or Degraded and its uptime, protocols, viewers, the
 * input dots, and its health: the last error with its part and time,
 * restarts and rebuilds, and each push (Task 8a). Relative times follow a
 * clock read each minute. Editors get Delete on a configured
 * stream; a runtime stream has no record to delete. New stream is the
 * page's action (Streams).
 */
export function StreamTable({ rows }: { rows: StreamRow[] }) {
  const can = useCan();
  const announce = useAnnounce();
  const [text, setText] = useState('');
  const [state, setState] = useState<StateFilter>('');
  const [kind, setKind] = useState<KindFilter>('');
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir }>();
  const [deleting, setDeleting] = useState<string | null>(null);
  const q = useDeferredValue(text.trim().toLowerCase());
  const now = useNow(60_000);

  const indexed = useMemo(() => rows.map((r) => ({ r, hay: haystack(r) })), [rows]);
  const shown = useMemo(() => {
    const out: StreamRow[] = [];
    for (const { r, hay } of indexed) {
      if ((q === '' || hay.includes(q)) && matchesState(state, r.state) && (kind === '' || r.kind === kind))
        out.push(r);
    }
    if (sort !== undefined) {
      const by = COMPARE[sort.key];
      const sign = sort.dir === 'ascending' ? 1 : -1;
      out.sort((a, b) => sign * by(a, b));
    }
    return out;
  }, [indexed, q, state, kind, sort]);

  const count = countText(shown.length, rows.length);
  const countRef = useRef(count);
  countRef.current = count;
  // The count is said when the filter changes, not on a refresh and not on
  // mount: the effect compares the filter with the one last said, so
  // StrictMode's second run of the mount effect says nothing either.
  const filterKey = `${q}\n${state}\n${kind}`;
  const saidFor = useRef(filterKey);
  useEffect(() => {
    if (saidFor.current === filterKey) return;
    saidFor.current = filterKey;
    announce(countRef.current);
  }, [filterKey, announce]);

  const onSort = useCallback(
    (key: SortKey) =>
      setSort((s) => ({ key, dir: s?.key === key && s.dir === 'ascending' ? 'descending' : 'ascending' })),
    [],
  );
  const onDelete = useCallback((name: string) => setDeleting(name), []);
  const filtered = q !== '' || state !== '' || kind !== '';
  const clear = () => {
    setText('');
    setState('');
    setKind('');
  };

  const cols = can.write ? 8 : 7;
  return (
    <Card flush className="streams">
      <div className="card-body border-bottom toolbar">
        <input
          type="search"
          className="input toolbar-search"
          aria-label="Filter streams"
          placeholder="Name, template or served name"
          autoComplete="off"
          spellCheck={false}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <label className="toolbar-field">
          <span>State</span>
          <select className="input" value={state} onChange={(e) => setState(e.target.value as StateFilter)}>
            {STATE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <label className="toolbar-field">
          <span>Kind</span>
          <select className="input" value={kind} onChange={(e) => setKind(e.target.value as KindFilter)}>
            {KIND_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <p className="toolbar-count toolbar-end">{count}</p>
      </div>

      <TableScroll label="Streams">
        <table className="table table-vcenter card-table table-sm stream-table">
          <caption className="visually-hidden">Streams</caption>
          <thead>
            <tr>
              <th scope="col" className="st-thumb">
                <span className="visually-hidden">Thumbnail</span>
              </th>
              <SortHeader k="name" label="Name" sort={sort} onSort={onSort} />
              <SortHeader k="state" label="State" sort={sort} onSort={onSort} />
              <th scope="col" className="st-protocols">
                Protocols
              </th>
              <SortHeader k="viewers" label="Viewers" sort={sort} onSort={onSort} numeric />
              <th scope="col" className="st-input">
                Input
              </th>
              <th scope="col" className="st-health">
                Health<span className="visually-hidden">: last error, restarts and pushes</span>
              </th>
              {can.write && (
                <th scope="col" className="st-actions">
                  <span className="visually-hidden">Actions</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 ? (
              <tr>
                <td colSpan={cols} className="table-empty">
                  {filtered ? (
                    <span className="table-empty-line">
                      No stream matches this filter.
                      <Button variant="secondary" onClick={clear}>
                        Clear the filter
                      </Button>
                    </span>
                  ) : (
                    <EmptyState title="No streams yet." icon="streams">
                      {can.write ? 'Add one with New stream.' : 'An editor adds them.'}
                    </EmptyState>
                  )}
                </td>
              </tr>
            ) : (
              shown.map((r) => <Row key={r.name} r={r} now={now} canDelete={can.write} onDelete={onDelete} />)
            )}
          </tbody>
        </table>
      </TableScroll>

      {deleting !== null && <DeleteDialog name={deleting} onDone={() => setDeleting(null)} />}
    </Card>
  );
}

/** Asks for the stream's name, then deletes it. A refusal stays in the dialog. */
function DeleteDialog({ name, onDone }: { name: string; onDone(): void }) {
  const toast = useToast();
  const session = useSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const alive = useRef(true);
  useEffect(
    () => () => {
      alive.current = false;
    },
    [],
  );

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/v1/streams/${encodeURIComponent(name)}`, { method: 'DELETE' });
      toast({ text: `Deleted ${name}` });
      void invalidate(['streams']);
      void invalidate(['status']);
      if (alive.current) onDone();
    } catch (err) {
      if (alive.current) {
        setError(err);
        setBusy(false);
      }
    }
  };

  return (
    <ConfirmDialog
      open={session !== null}
      title={`Delete ${name}?`}
      confirmLabel="Delete"
      danger
      busy={busy}
      requireText={name}
      onConfirm={() => void confirm()}
      onCancel={onDone}
    >
      <p>Its viewers are cut off, and it leaves the config file.</p>
      {error !== null && <ErrorBanner error={error} />}
    </ConfirmDialog>
  );
}

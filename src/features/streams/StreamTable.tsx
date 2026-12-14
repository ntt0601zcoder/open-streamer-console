import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'wouter';
import { api } from '../../api/client';
import { invalidate, useSession } from '../../api/queries';
import { useCan } from '../../app/useCan';
import { Button } from '../../ui/Button';
import { ConfirmDialog } from '../../ui/ConfirmDialog';
import { ErrorBanner } from '../../ui/ErrorBanner';
import { formatCount } from '../../ui/format';
import { Icon } from '../../ui/icons';
import { StatusLamp } from '../../ui/StatusLamp';
import { useAnnounce, useToast } from '../../ui/Toasts';
import { nameOrder, type RowState, type StreamRow, stateRank } from './rows';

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
      a.served.every((s, i) => s === b.served[i]))
  );
}

interface RowProps {
  r: StreamRow;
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
    const others = r.served.filter((s) => s !== r.name);
    return (
      <tr data-name={r.name}>
        <td className="st-state">
          <StatusLamp state={r.state} />
        </td>
        <td className="st-name">
          <Link href={`/streams/${encodeURIComponent(r.name)}`} className="mono">
            {r.name}
          </Link>
          {r.kind === 'runtime' && <span className="badge">Runtime</span>}
        </td>
        <td className="st-template">{r.template ?? ''}</td>
        <td className="st-input mono" title={r.activeInput}>
          {r.activeInput ?? ''}
        </td>
        <td className="st-served mono">{others.join(', ')}</td>
        <td className="num">{formatCount(r.viewers)}</td>
        <td className="st-error">{r.state === 'running' ? '' : (r.lastError ?? '')}</td>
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
  (a, b) => a.canDelete === b.canDelete && a.onDelete === b.onDelete && sameRow(a.r, b.r),
);

function SortHeader({
  k,
  label,
  sort,
  onSort,
  numeric = false,
}: {
  k: SortKey;
  label: string;
  sort: { key: SortKey; dir: SortDir } | undefined;
  onSort(k: SortKey): void;
  numeric?: boolean;
}) {
  const dir = sort?.key === k ? sort.dir : undefined;
  return (
    <th scope="col" aria-sort={dir} className={numeric ? 'num' : undefined}>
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
 * through the console's polite region. Editors get New stream and, on a
 * configured stream, Delete; a runtime stream has no record to delete.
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

  return (
    <div className="streams">
      <div className="toolbar">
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
        <p className="toolbar-count">{count}</p>
        {can.write && (
          <Link href="/new-stream" className="btn btn-primary btn--primary toolbar-end">
            <Icon name="plus" />
            New stream
          </Link>
        )}
      </div>

      <div className="table-wrap">
        <table className="table stream-table">
          <caption className="visually-hidden">Streams</caption>
          <thead>
            <tr>
              <SortHeader k="state" label="State" sort={sort} onSort={onSort} />
              <SortHeader k="name" label="Name" sort={sort} onSort={onSort} />
              <th scope="col" className="st-template">
                Template
              </th>
              <th scope="col" className="st-input">
                Input
              </th>
              <th scope="col" className="st-served">
                Also served as
              </th>
              <SortHeader k="viewers" label="Viewers" sort={sort} onSort={onSort} numeric />
              <th scope="col" className="st-error">
                Last error
              </th>
              {can.write && (
                <th scope="col">
                  <span className="visually-hidden">Actions</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 ? (
              <tr>
                <td colSpan={can.write ? 8 : 7} className="table-empty">
                  {filtered ? (
                    <span className="table-empty-line">
                      No stream matches this filter.
                      <Button variant="secondary" onClick={clear}>
                        Clear the filter
                      </Button>
                    </span>
                  ) : (
                    'No streams yet.'
                  )}
                </td>
              </tr>
            ) : (
              shown.map((r) => <Row key={r.name} r={r} canDelete={can.write} onDelete={onDelete} />)
            )}
          </tbody>
        </table>
      </div>

      {deleting !== null && <DeleteDialog name={deleting} onDone={() => setDeleting(null)} />}
    </div>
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

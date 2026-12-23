import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'wouter';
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
import { Segmented } from '../../ui/Segmented';
import { StatusLamp } from '../../ui/StatusLamp';
import { TableScroll } from '../../ui/TableScroll';
import { useAnnounce, useToast } from '../../ui/Toasts';
import { useNow } from '../../ui/useNow';
import { HealthBadge } from './HealthBadge';
import { InputDots } from './InputDots';
import { InputSwitchMenu } from './InputSwitchMenu';
import { useSwitching } from './inputSwitch';
import { LastError } from './LastError';
import { fold, StreamTitle, TAG_PARAM, TAGS_SHOWN, TagChips, tagsIn } from './labels';
import { PushStates } from './PushStates';
import { RecChip } from './RecChip';
import { RowThumb } from './RowThumb';
import { nameOrder, OUTPUT_LABEL, type RowState, type StreamRow, stateRank } from './rows';
import { IngestRate, LadderChip, QualityChip } from './StatChips';
import { StreamGrid } from './StreamGrid';
import { sameRow } from './same';
import { TagFilter } from './TagFilter';

type SortKey = 'name' | 'state' | 'viewers';
type SortDir = 'ascending' | 'descending';
/** '' is every state; trouble is no_input and backoff. */
type StateFilter = '' | 'trouble' | RowState;
type KindFilter = '' | StreamRow['kind'];
/** The Streams page's two views: the table, or a grid of cards. */
export type StreamsView = 'list' | 'grid';

const VIEW_OPTIONS: readonly { value: StreamsView; label: string }[] = [
  { value: 'list', label: 'List' },
  { value: 'grid', label: 'Grid' },
];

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

const haystack = (r: StreamRow) =>
  fold([r.name, r.title ?? '', ...(r.tags ?? []), r.template ?? '', ...r.served].join('\n'));

function countText(shown: number, total: number): string {
  const noun = total === 1 ? 'stream' : 'streams';
  return shown === total ? `${formatCount(total)} ${noun}` : `${formatCount(shown)} of ${formatCount(total)} ${noun}`;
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
  /** The status read's time for a row with a switch pending (useSwitching), else 0: only that row redraws on each read. */
  switchAt: number;
  canDelete: boolean;
  onDelete(name: string): void;
}

/**
 * One row. A refresh every 5 s hands new row objects; a row whose values
 * did not change keeps its elements and skips rendering, so 1000 rows
 * stay smooth.
 */
const Row = memo(
  function Row({ r, switchAt, canDelete, onDelete }: RowProps) {
    // The clock at this render: a new read renders the row at once, and the now prop redraws it each minute.
    const at = new Date();
    return (
      <tr data-name={r.name}>
        <td className="st-thumb">
          <RowThumb name={r.name} />
        </td>
        <td className="st-name">
          <div className="st-name-line">
            <Link
              href={`/streams/${encodeURIComponent(r.name)}`}
              className={r.title === undefined ? 'mono st-link' : 'st-link'}
            >
              <StreamTitle name={r.name} title={r.title} />
            </Link>
            {r.kind === 'runtime' && <span className="badge">Runtime</span>}
          </div>
          {r.template !== undefined && <div className="st-sub text-secondary mono">{r.template}</div>}
          <TagChips tags={r.tags} max={TAGS_SHOWN} />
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
            {r.recording === true && <RecChip />}
            <QualityChip status={r.status} />
            <LadderChip status={r.status} />
          </span>
        </td>
        <td className="num">{formatCount(r.viewers)}</td>
        <td className="st-input">
          {r.status !== undefined && (
            <span className="st-input-line">
              <InputDots status={r.status} failed={r.failed ?? []} compact />
              <InputSwitchMenu
                name={r.name}
                read={{ status: r.status, at: switchAt }}
                timeouts={null}
                failed={r.failed ?? []}
                compact
              />
            </span>
          )}
          <IngestRate status={r.status} measuring={r.measuring} />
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
  (a, b) =>
    a.now === b.now &&
    a.switchAt === b.switchAt &&
    a.canDelete === b.canDelete &&
    a.onDelete === b.onDelete &&
    sameRow(a.r, b.r),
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
 * filtered by text (name, title, tags, template, served names; accents and
 * case do not matter), state, kind and tags, and sorted by name, state or
 * viewers. The tags are in the address (?tag=a&tag=b), so a link, Back and
 * a stream's own tags open the list filtered; a stream passes with every one. A filter change says the new count
 * through the console's polite region. Each row shows the stream's
 * thumbnail (RowThumb: only rows on screen read theirs), its template,
 * state with Exhausted or Degraded and its uptime, protocols (with the
 * source's quality and the ladder on a v2.0.1 server), viewers, the input
 * dots and the active input's rate, and its health: the last error with its part and time,
 * restarts and rebuilds, and each push (Task 8a). Relative times follow a
 * clock read each minute. Editors get Delete on a configured
 * stream; a runtime stream has no record to delete. New stream is the
 * page's action (Streams).
 *
 * view grid shows the same filtered streams as cards (StreamGrid), under
 * the same filter bar; onView, when given, adds the List / Grid switch.
 *
 * An editor's Input cell holds the compact Switch input menu (from 1200
 * px, where the column shows). statusAt is the rows' status read time; it
 * reaches only the rows with a switch pending (useSwitching), so a read
 * redraws them alone and every other row keeps its value comparison.
 */
export function StreamTable({
  rows,
  statusAt = 0,
  view = 'list',
  onView,
}: {
  rows: StreamRow[];
  statusAt?: number;
  view?: StreamsView;
  onView?(v: StreamsView): void;
}) {
  const can = useCan();
  const switching = useSwitching();
  const announce = useAnnounce();
  const [text, setText] = useState('');
  const [state, setState] = useState<StateFilter>('');
  const [kind, setKind] = useState<KindFilter>('');
  const [params, setParams] = useSearchParams();
  const tags = useMemo(() => tagsIn(params), [params]);
  const setTags = (next: string[]) =>
    setParams(
      (p) => {
        const n = new URLSearchParams(p);
        n.delete(TAG_PARAM);
        for (const t of next) n.append(TAG_PARAM, t);
        return n;
      },
      { replace: true },
    );
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir }>();
  const [deleting, setDeleting] = useState<string | null>(null);
  const q = useDeferredValue(fold(text.trim()));
  const now = useNow(60_000);

  const indexed = useMemo(() => rows.map((r) => ({ r, hay: haystack(r) })), [rows]);
  const shown = useMemo(() => {
    const out: StreamRow[] = [];
    for (const { r, hay } of indexed) {
      if (
        (q === '' || hay.includes(q)) &&
        matchesState(state, r.state) &&
        (kind === '' || r.kind === kind) &&
        tags.every((t) => r.tags?.includes(t) === true)
      )
        out.push(r);
    }
    if (sort !== undefined) {
      const by = COMPARE[sort.key];
      const sign = sort.dir === 'ascending' ? 1 : -1;
      out.sort((a, b) => sign * by(a, b));
    }
    return out;
  }, [indexed, q, state, kind, tags, sort]);

  const count = countText(shown.length, rows.length);
  const countRef = useRef(count);
  countRef.current = count;
  // The count is said when the filter changes, not on a refresh and not on
  // mount: the effect compares the filter with the one last said, so
  // StrictMode's second run of the mount effect says nothing either.
  const filterKey = [q, state, kind, ...tags].join('\n');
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
  const filtered = q !== '' || state !== '' || kind !== '' || tags.length > 0;
  const clear = () => {
    setText('');
    setState('');
    setKind('');
    if (tags.length > 0) setTags([]);
  };

  const cols = can.write ? 8 : 7;
  const empty = filtered ? (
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
  );
  const toolbar = (
    <div className={view === 'grid' ? 'card-body toolbar' : 'card-body border-bottom toolbar'}>
      <input
        type="search"
        className="input toolbar-search"
        aria-label="Filter streams"
        placeholder="Name, title, tag or template"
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
      <TagFilter rows={rows} chosen={tags} onChange={setTags} />
      {onView !== undefined && (
        <Segmented label="View" options={VIEW_OPTIONS} value={view} onChange={onView} className="toolbar-view" />
      )}
      <p className="toolbar-count toolbar-end">{count}</p>
    </div>
  );

  // One tree for both views: the wrapper, the card and its toolbar stay the same elements
  // when the view changes, so focus stays on the View switch (by arrow keys or a click).
  return (
    <div className="streams-view" data-view={view}>
      <Card flush className="streams">
        {toolbar}
        {view === 'list' ? (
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
                      {empty}
                    </td>
                  </tr>
                ) : (
                  shown.map((r) => (
                    <Row
                      key={r.name}
                      r={r}
                      now={now}
                      switchAt={switching.has(r.name) ? statusAt : 0}
                      canDelete={can.write}
                      onDelete={onDelete}
                    />
                  ))
                )}
              </tbody>
            </table>
          </TableScroll>
        ) : (
          shown.length === 0 && <div className="card-body border-top table-empty">{empty}</div>
        )}
        {deleting !== null && <DeleteDialog name={deleting} onDone={() => setDeleting(null)} />}
      </Card>
      {view === 'grid' && shown.length > 0 && <StreamGrid rows={shown} />}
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

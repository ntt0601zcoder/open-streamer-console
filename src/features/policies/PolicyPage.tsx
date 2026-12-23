import type { UseQueryResult } from '@tanstack/react-query';
import { type ReactNode, useId, useState } from 'react';
import { Link } from 'wouter';
import { type Policy, type PolicyStatus, REFUSAL_REASONS, routeMissing } from '../../api/contract';
import { usePolicy, usePolicyStatus, useSession } from '../../api/queries';
import { useCan } from '../../app/useCan';
import { redactText } from '../../lib/redact';
import { Button } from '../../ui/Button';
import { Card } from '../../ui/Card';
import { DataTable } from '../../ui/DataTable';
import { ErrorBanner, messageOf } from '../../ui/ErrorBanner';
import { formatCount } from '../../ui/format';
import { PageHeader } from '../../ui/PageHeader';
import { DeletePolicy } from './DeletePolicy';
import { NoPolicies, NoSuchPolicy, noSuchPolicy } from './PolicyNotes';
import { listsOf, REASON_TEXT, tokenText, unknownIn } from './rules';
import './policies.css';

/**
 * One playback policy (contract C): its token rule and lists, the streams
 * and templates that name it, and what it refused by reason, read live. The
 * secret is write-only: the page says only whose secret signs the tokens.
 */
export default function PolicyPage({ code }: { code: string }) {
  const read = usePolicy(code);
  const status = usePolicyStatus(code, { live: true });
  const can = useCan();
  const role = useSession()?.role;
  const [deleting, setDeleting] = useState(false);
  // A policy deleted elsewhere: the live status finds out first.
  const gone = noSuchPolicy(read.error) || noSuchPolicy(status.error);
  const policy = gone ? undefined : read.data?.data;

  let body: ReactNode;
  if (gone) body = <NoSuchPolicy code={code} />;
  else if (routeMissing(read.error)) body = <NoPolicies />;
  else
    body = (
      <>
        {read.error !== null && <ErrorBanner error={read.error} onRetry={() => void read.refetch()} />}
        {policy !== undefined && status.error !== null && status.data !== undefined && (
          <ErrorBanner
            error={`Used by and Refusals show the last good read: ${messageOf(status.error, role)}`}
            onRetry={() => void status.refetch()}
          />
        )}
        {policy !== undefined ? (
          <Cards policy={policy} status={status} />
        ) : (
          read.error === null && (
            <p className="page-note" aria-busy="true">
              Reading the policy…
            </p>
          )
        )}
      </>
    );

  const name = redactText(policy?.name ?? '');
  const description = redactText(policy?.description ?? '');
  return (
    <section className="os-page">
      <PageHeader
        pretitle="Playback policy"
        title={code}
        titleClassName="font-monospace sd-name"
        actions={
          can.write && policy !== undefined ? (
            <>
              <Link href={`/policies/${encodeURIComponent(code)}/edit`} className="btn btn-primary btn--primary">
                Edit
              </Link>
              <Button variant="quiet" icon="trash" onClick={() => setDeleting(true)}>
                Delete
              </Button>
            </>
          ) : undefined
        }
      >
        {name !== '' && <p className="page-subtitle pol-subtitle text-secondary mt-1 mb-0">{name}</p>}
      </PageHeader>
      {description !== '' && <p className="pol-description">{description}</p>}
      {body}
      {deleting && read.data !== undefined && (
        <DeletePolicy
          policy={read.data.data}
          {...(read.data.etag === undefined ? {} : { etag: read.data.etag })}
          onDone={() => setDeleting(false)}
        />
      )}
    </section>
  );
}

function Cards({ policy, status }: { policy: Policy; status: UseQueryResult<PolicyStatus> }) {
  return (
    <div className="row row-cards">
      <div className="col-lg-7">
        <RulesCard policy={policy} />
      </div>
      <div className="col-lg-5">
        <div className="row row-cards">
          <div className="col-12">
            <Card title="Used by">
              <StatusRead status={status}>{(st) => <UsedBy status={st} />}</StatusRead>
            </Card>
          </div>
          <div className="col-12">
            <Card
              title="Refusals"
              flush
              footer={
                <p className="text-secondary m-0">
                  Counted since the server started, or since this policy was created if later.
                </p>
              }
            >
              <StatusRead status={status} pad>
                {(st) => <Refusals refused={st.refused} />}
              </StatusRead>
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * What the status read gives, or that it is running, or its error; pad for
 * a flush card. A live read that fails later keeps the last good one, and
 * the page says so above the cards.
 */
function StatusRead({
  status,
  pad = false,
  children,
}: {
  status: UseQueryResult<PolicyStatus>;
  pad?: boolean;
  children(st: PolicyStatus): ReactNode;
}) {
  if (status.data !== undefined) return children(status.data);
  const note =
    status.error !== null ? (
      <ErrorBanner error={status.error} onRetry={() => void status.refetch()} />
    ) : (
      <p className="page-note m-0" aria-busy="true">
        Reading its status…
      </p>
    );
  return pad ? <div className="card-body">{note}</div> : note;
}

function RulesCard({ policy }: { policy: Policy }) {
  const lists = listsOf(policy);
  const unknown = Object.keys(unknownIn(policy));
  return (
    <Card title="Rules">
      <div className="datagrid pol-rules-grid">
        <div className="datagrid-item">
          <div className="datagrid-title">Token</div>
          <div className="datagrid-content">{tokenText(policy)}</div>
        </div>
        {lists.map((l) => (
          <Entries
            key={l.key}
            label={l.label}
            entries={l.key.endsWith('countries') ? l.entries.map((c) => c.toUpperCase()) : l.entries}
          />
        ))}
      </div>
      {unknown.length > 0 && (
        <p className="text-secondary mt-3 mb-0 pol-unknown">
          {`It has ${unknown.length === 1 ? 'a setting' : 'settings'} that this console does not know: ${unknown.join(', ')}.`}
        </p>
      )}
      {lists.length === 0 && unknown.length === 0 && (
        <p className="text-secondary mt-3 mb-0">No rules: every request passes, unless a token is required.</p>
      )}
    </Card>
  );
}

/** How many of a list's entries show before Show all: a list holds up to 256. */
const FIRST = 20;

/** One list: its entries as chips, the first 20 until Show all. The button stays, so focus does. */
function Entries({ label, entries }: { label: string; entries: readonly string[] }) {
  const id = useId();
  const [all, setAll] = useState(false);
  const shown = all ? entries : entries.slice(0, FIRST);
  return (
    <div className="datagrid-item">
      <div className="datagrid-title" id={id}>
        {label}
      </div>
      <div className="datagrid-content">
        <ul className="pol-chips" aria-labelledby={id}>
          {shown.map((e, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: an entry may repeat, and the list only grows at its end.
            <li key={i} className="badge os-chip font-monospace">
              {redactText(e)}
            </li>
          ))}
        </ul>
        {entries.length > FIRST && (
          <Button size="sm" className="mt-2" aria-describedby={id} onClick={() => setAll((a) => !a)}>
            {all ? `Show the first ${FIRST}` : `Show all ${formatCount(entries.length)}`}
          </Button>
        )}
      </div>
    </div>
  );
}

function UsedBy({ status }: { status: PolicyStatus }) {
  const id = useId();
  if (status.streams.length === 0 && status.templates.length === 0)
    return <p className="text-secondary m-0">No stream or template names it.</p>;
  return (
    <div className="datagrid pol-rules-grid">
      {status.streams.length > 0 && (
        <div className="datagrid-item">
          <div className="datagrid-title" id={`${id}-s`}>
            Streams
          </div>
          <div className="datagrid-content">
            <ul className="pol-names font-monospace" aria-labelledby={`${id}-s`}>
              {status.streams.map((s) => (
                <li key={s}>
                  <Link href={`/streams/${encodeURIComponent(s)}`}>{s}</Link>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
      {status.templates.length > 0 && (
        <div className="datagrid-item">
          <div className="datagrid-title" id={`${id}-t`}>
            Templates
          </div>
          <div className="datagrid-content">
            <ul className="pol-names font-monospace" aria-labelledby={`${id}-t`}>
              {status.templates.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}

/** A reason in words; one this console does not know shows as the server names it. */
const reasonText = (r: string) =>
  Object.hasOwn(REASON_TEXT, r) ? REASON_TEXT[r as keyof typeof REASON_TEXT] : redactText(r);

/** The reasons with a refusal by count, the contract's order between equals, and the rest folded under them. */
function Refusals({ refused }: { refused: Readonly<Record<string, number>> }) {
  const rows = [...new Set([...REFUSAL_REASONS, ...Object.keys(refused)])].map((reason) => ({
    reason,
    count: refused[reason] ?? 0,
  }));
  const some = rows.filter((r) => r.count > 0).sort((a, b) => b.count - a.count);
  const none = rows.filter((r) => r.count <= 0);
  return (
    <>
      <DataTable
        dense
        rows={some}
        columns={[
          { key: 'reason', header: 'Reason', cell: (r) => reasonText(r.reason) },
          { key: 'count', header: 'Count', cell: (r) => formatCount(r.count), numeric: true },
        ]}
        rowKey={(r) => r.reason}
        caption="Refusals by reason"
        empty="Nothing refused."
      />
      {none.length > 0 && (
        <details className="pol-none">
          <summary>{`Reasons with no refusal (${none.length})`}</summary>
          <ul className="text-secondary">
            {none.map((r) => (
              <li key={r.reason}>{reasonText(r.reason)}</li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

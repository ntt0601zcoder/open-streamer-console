import { useMemo, useState } from 'react';
import { Link } from 'wouter';
import type { Policy } from '../../api/contract';
import { usePolicies, useV201 } from '../../api/queries';
import { useCan } from '../../app/useCan';
import { redactText } from '../../lib/redact';
import { Card } from '../../ui/Card';
import { type Column, DataTable } from '../../ui/DataTable';
import { EmptyState } from '../../ui/EmptyState';
import { ErrorBanner } from '../../ui/ErrorBanner';
import { Menu } from '../../ui/Menu';
import { PageHeader } from '../../ui/PageHeader';
import { TableGhost } from '../../ui/TableGhost';
import { DeletePolicy } from './DeletePolicy';
import { NO_POLICIES, rulesSummary, tokenText } from './rules';
import './policies.css';

const HEADS = ['Code', 'Name', 'Token', 'Rules'];

const byCode = (a: Policy, b: Policy) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0);

/**
 * v1's Policies page (contract C): every playback policy with its token
 * rule and a line of its rules, each linked to its own page. An editor's
 * row actions sit in a menu, placed fixed because the table clips. A
 * server older than v2.0.1 has no policies, and the page says so.
 */
export default function PoliciesPage() {
  const v201 = useV201();
  const policies = usePolicies();
  const can = useCan();
  const [deleting, setDeleting] = useState<Policy | null>(null);

  const columns = useMemo(() => {
    const cols: Column<Policy>[] = [
      {
        key: 'code',
        header: 'Code',
        cell: (p) => (
          <Link href={`/policies/${encodeURIComponent(p.code)}`} className="font-monospace">
            {p.code}
          </Link>
        ),
        sort: byCode,
      },
      { key: 'name', header: 'Name', cell: (p) => redactText(p.name ?? ''), className: 'pol-name' },
      { key: 'token', header: 'Token', cell: tokenText, className: 'pol-token' },
      { key: 'rules', header: 'Rules', cell: (p) => redactText(rulesSummary(p)), className: 'pol-rules' },
    ];
    if (can.write)
      cols.push({
        key: 'actions',
        header: 'Actions',
        className: 'pol-actions',
        cell: (p) => (
          <Menu
            label="Actions"
            ariaLabel={`Actions for ${p.code}`}
            toggleClassName="btn btn-sm"
            placement="fixed"
            align="end"
          >
            {(close) => (
              <button
                type="button"
                className="dropdown-item"
                onClick={() => {
                  close(true);
                  setDeleting(p);
                }}
              >
                Delete
              </button>
            )}
          </Menu>
        ),
      });
    return cols;
  }, [can.write]);

  const list = policies.data?.policies;
  return (
    <section className="os-page">
      <PageHeader pretitle="Admin" title="Playback policies">
        <p className="page-subtitle text-secondary mt-1 mb-0">
          Rules that decide who may play a stream: addresses, countries, players, page domains and tokens. A stream
          names one in its Playback policy section.
        </p>
      </PageHeader>
      {!v201 ? (
        <Card flush>
          <EmptyState icon="policy" title={NO_POLICIES} />
        </Card>
      ) : (
        <>
          {policies.error !== null && <ErrorBanner error={policies.error} onRetry={() => void policies.refetch()} />}
          {list === undefined ? (
            policies.error === null && (
              <Card flush>
                <TableGhost heads={can.write ? [...HEADS, 'Actions'] : HEADS} label="Reading the policies…" />
              </Card>
            )
          ) : (
            <Card flush className="policies">
              {list.length === 0 ? (
                <EmptyState icon="policy" title="No playback policies yet." />
              ) : (
                <DataTable
                  rows={list}
                  columns={columns}
                  rowKey={(p) => p.code}
                  caption="Playback policies"
                  initialSort={{ key: 'code', dir: 'ascending' }}
                  empty={null}
                />
              )}
            </Card>
          )}
        </>
      )}
      {deleting !== null && <DeletePolicy key={deleting.code} policy={deleting} onDone={() => setDeleting(null)} />}
    </section>
  );
}

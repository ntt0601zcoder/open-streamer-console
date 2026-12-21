import { lazy, Suspense } from 'react';
import { Card } from '../ui/Card';
import { PageHeader } from '../ui/PageHeader';
import { TableGhost } from '../ui/TableGhost';

// The policy pages load only when one opens (R-CN14's budget).
const PoliciesPage = lazy(() => import('../features/policies/PoliciesPage'));

/** The playback policies (#/policies, viewers and editors): v1's Policies page. */
export function Policies() {
  return (
    <Suspense
      fallback={
        <section className="os-page">
          <PageHeader pretitle="Admin" title="Playback policies" />
          <Card flush>
            <TableGhost heads={['Code', 'Name', 'Token', 'Rules']} label="Reading the policies…" />
          </Card>
        </section>
      }
    >
      <PoliciesPage />
    </Suspense>
  );
}

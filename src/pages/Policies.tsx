import { lazy, Suspense } from 'react';
import { useCan } from '../app/useCan';
import { PoliciesHead, policyHeads } from '../features/policies/PoliciesHead';
import { Card } from '../ui/Card';
import { TableGhost } from '../ui/TableGhost';

// The policy pages load only when one opens (R-CN14's budget).
const PoliciesPage = lazy(() => import('../features/policies/PoliciesPage'));

/** The playback policies (#/policies, viewers and editors): v1's Policies page. */
export function Policies() {
  const can = useCan();
  return (
    <Suspense
      fallback={
        <section className="os-page">
          <PoliciesHead />
          <Card flush>
            <TableGhost heads={policyHeads(can.write)} label="Reading the policies…" />
          </Card>
        </section>
      }
    >
      <PoliciesPage />
    </Suspense>
  );
}

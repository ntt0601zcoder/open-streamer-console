import { lazy, Suspense } from 'react';
import { Card } from '../ui/Card';
import { PageHeader } from '../ui/PageHeader';
import { TableGhost } from '../ui/TableGhost';

const PolicyPage = lazy(() => import('../features/policies/PolicyPage'));

/** One playback policy (#/policies/<code>, viewers and editors): its rules, who uses it and what it refused. */
export function PolicyDetail({ code }: { code: string }) {
  return (
    <Suspense
      fallback={
        <section className="os-page">
          <PageHeader pretitle="Playback policy" title={code} titleClassName="font-monospace sd-name" />
          <Card flush>
            <TableGhost heads={['Rules']} label="Reading the policy…" />
          </Card>
        </section>
      }
    >
      <PolicyPage code={code} />
    </Suspense>
  );
}

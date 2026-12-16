import { SessionTable } from '../features/sessions/SessionTable';
import { PageHeader } from '../ui/PageHeader';

/**
 * Play and publish sessions (R-CN13): /sessions with the hash query's
 * filters, counts of what the list holds, and an editor's kick.
 */
export function Sessions() {
  return (
    <section className="os-page os-page--list">
      <PageHeader pretitle="Live" title="Sessions" />
      <SessionTable />
    </section>
  );
}

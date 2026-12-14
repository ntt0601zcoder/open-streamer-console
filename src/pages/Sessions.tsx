import { SessionTable } from '../features/sessions/SessionTable';

/**
 * Play and publish sessions (R-CN13): /sessions with the hash query's
 * filters, and an editor's kick.
 */
export function Sessions() {
  return (
    <section className="os-page">
      <h1>Sessions</h1>
      <SessionTable />
    </section>
  );
}

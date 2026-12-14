import { lazy, Suspense } from 'react';

// The editor, its outline, the users panel and CodeMirror load only when this page opens (R-CN14's budget).
const ConfigEditor = lazy(() => import('../features/config/Editor'));

/**
 * The config editor (R-CN13): the whole config as YAML, templates and
 * users included (M6.5: templates have no route of their own). Editors only.
 */
export function Config() {
  return (
    <section className="os-page">
      <h1>Config</h1>
      <Suspense
        fallback={
          <p className="page-note" aria-busy="true">
            Loading the editor…
          </p>
        }
      >
        <ConfigEditor />
      </Suspense>
    </section>
  );
}

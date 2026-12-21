import { lazy, Suspense } from 'react';
import { PolicyEditHead } from '../features/policies/PolicyEditHead';

// The editor loads lazily (R-CN14's budget): only a page that edits a policy fetches it.
const PolicyEditor = lazy(() => import('../features/policies/PolicyEditor'));

/** Editing a playback policy (#/policies/<code>/edit), or making one with no code (#/policies/new); editors only. */
export function PolicyEdit({ code }: { code?: string }) {
  const at = code === undefined ? {} : { code };
  return (
    <Suspense
      fallback={
        <section className="os-page sd-editor">
          <PolicyEditHead {...at} />
          <p className="text-secondary" aria-busy="true">
            Loading the editor…
          </p>
        </section>
      }
    >
      <PolicyEditor {...at} />
    </Suspense>
  );
}

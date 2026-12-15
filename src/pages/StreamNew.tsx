import { lazy, Suspense, useEffect, useState } from 'react';
import { Link, useLocation, useSearch } from 'wouter';
import { PageHeader } from '../ui/PageHeader';

// The editor loads lazily (R-CN14's budget): only a page that edits a stream fetches it.
const NewEditor = lazy(() => import('../features/streams/editor/Editors').then((m) => ({ default: m.NewEditor })));

/**
 * A new stream (#/new-stream, R-CN13, open question 4): the editor page
 * on an empty document. The name is checked at Create stream, then
 * GET /streams/{n} and its /status must both be 404, at the first press
 * and again at the second, and only then a PUT without If-Match creates
 * it. ?input=<url> prefills the first input; the prefill is part of the
 * first draft, so a prefilled page is not dirty.
 */
export function StreamNew() {
  const search = useSearch();
  const [, navigate] = useLocation();
  const [input] = useState(() => new URLSearchParams(search).get('input'));

  // The prefill is read once; the query leaves the address so it does not follow to other pages.
  // biome-ignore lint/correctness/useExhaustiveDependencies: on mount only.
  useEffect(() => {
    if (new URLSearchParams(search).has('input')) navigate('/new-stream', { replace: true });
  }, []);

  return (
    <Suspense
      fallback={
        <section className="os-page sd-editor">
          <PageHeader
            pretitle={
              <Link href="/streams" className="pretitle-link">
                Streams
              </Link>
            }
            title="New stream"
          />
          <p className="text-secondary" aria-busy="true">
            Loading the editor…
          </p>
        </section>
      }
    >
      <NewEditor input={input} />
    </Suspense>
  );
}

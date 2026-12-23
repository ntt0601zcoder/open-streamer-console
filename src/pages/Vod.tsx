import { lazy, Suspense } from 'react';
import { PageHeader } from '../ui/PageHeader';

// The browser and its uploads load only when this page opens (R-CN14's budget).
const VodBrowser = lazy(() => import('../features/vod/Browser').then((m) => ({ default: m.VodBrowser })));

/** A route parameter as written: the hash may hold it percent-encoded. A VOD path never holds '%', so decoding is safe. */
function decoded(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/**
 * The VOD library (R-CN13): /vod lists the mounts, /vod/<mount>/<dir>
 * a folder of one, its path from the mount's root.
 */
export function Vod({ mount, path }: { mount?: string; path?: string }) {
  const dir = path === undefined ? '' : decoded(path).replace(/^\/+|\/+$/g, '');
  return (
    <section className="os-page">
      <PageHeader pretitle="Library" title="VOD">
        <p className="page-subtitle text-secondary mt-1 mb-0">
          Video files on the server’s disk, read through the mounts of the config’s vod section. A stream plays one as
          an input, looped, written as mount://path.
        </p>
      </PageHeader>
      <Suspense
        fallback={
          <p className="page-note" aria-busy="true">
            Loading the library…
          </p>
        }
      >
        {mount === undefined ? <VodBrowser /> : <VodBrowser mount={decoded(mount)} dir={dir} />}
      </Suspense>
    </section>
  );
}

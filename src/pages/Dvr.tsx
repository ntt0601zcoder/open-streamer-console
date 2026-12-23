import { lazy, Suspense } from 'react';
import { Link } from 'wouter';
import { Icon } from '../ui/icons';
import { PageHeader } from '../ui/PageHeader';

// The timeline loads only when this page opens (R-CN14's budget).
const Timeline = lazy(() => import('../features/dvr/Timeline').then((m) => ({ default: m.Timeline })));

/** A stream's DVR timeline and playback (R-CN13), under Library. */
export function Dvr({ name }: { name: string }) {
  return (
    <section className="os-page">
      <PageHeader
        pretitle="Library"
        title={
          // One span: Tabler's .page-title is a flex box, which would drop the space before DVR.
          <span>
            <span className="mono">{name}</span> DVR
          </span>
        }
        actions={
          <Link href={`/streams/${encodeURIComponent(name)}`} className="btn btn--secondary">
            <Icon name="streams" />
            Back to the stream
          </Link>
        }
      />
      <Suspense
        fallback={
          <p className="page-note" aria-busy="true">
            Loading the timeline…
          </p>
        }
      >
        <Timeline name={name} />
      </Suspense>
    </section>
  );
}

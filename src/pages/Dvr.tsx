import { Link } from 'wouter';
import { Timeline } from '../features/dvr/Timeline';
import { Icon } from '../ui/icons';
import { PageHeader } from '../ui/PageHeader';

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
      <Timeline name={name} />
    </section>
  );
}

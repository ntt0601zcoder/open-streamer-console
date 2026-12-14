import { Link } from 'wouter';
import { Timeline } from '../features/dvr/Timeline';

/** A stream's DVR timeline and playback (R-CN13). */
export function Dvr({ name }: { name: string }) {
  return (
    <section className="os-page">
      <div className="dvr-title">
        <h1>
          <span className="mono">{name}</span> DVR
        </h1>
        <Link href={`/streams/${encodeURIComponent(name)}`}>Back to the stream</Link>
      </div>
      <Timeline name={name} />
    </section>
  );
}

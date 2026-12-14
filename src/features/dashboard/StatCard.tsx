import { type ReactNode, useId } from 'react';
import { Sparkline, type SparkTone } from '../../ui/Sparkline';

/**
 * One of the dashboard's stat cards, in Tabler's markup: a region named by
 * its title (a .subheader h2), the value large, a line under it, and the
 * sparkline across the card's foot once it has two points (its space is
 * kept before then, so the cards of a row stay level).
 */
export function StatCard({
  title,
  value,
  sub,
  points,
  sparkLabel,
  tone = 'primary',
}: {
  title: string;
  value: ReactNode;
  sub?: ReactNode;
  points?: readonly number[];
  sparkLabel?: string;
  tone?: SparkTone;
}) {
  const id = useId();
  const drawn = points !== undefined && points.length >= 2 && sparkLabel !== undefined;
  return (
    <section className="card stat-card" aria-labelledby={id} data-tone={tone}>
      <div className="card-body">
        <h2 id={id} className="subheader">
          {title}
        </h2>
        <div className="h1 mb-0 stat-value">{value}</div>
        {sub !== undefined && <div className="text-secondary stat-sub">{sub}</div>}
        <div className="stat-spark">{drawn && <Sparkline points={points} label={sparkLabel} tone={tone} />}</div>
      </div>
    </section>
  );
}

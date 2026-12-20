import type { JSX } from 'react';
import { Icon } from '../../ui/icons';
import { EXHAUSTED_LIMITS, type Health } from './health';

/**
 * The label the console derives (health.ts): Exhausted on red, Degraded on
 * yellow, each with its icon and its word, never colour alone. The
 * reasons (and, for Exhausted, the memory's limits) are in title, and the
 * reasons again in hidden text, so a screen reader hears them.
 */
export function HealthBadge({ health }: { health: Health }): JSX.Element | null {
  if (health.label === null) return null;
  const exhausted = health.label === 'exhausted';
  const reasons = health.reasons.join(' ');
  return (
    <span
      className={`badge health-badge ${exhausted ? 'bg-red-lt' : 'bg-yellow-lt'}`}
      data-health={health.label}
      title={exhausted ? `${reasons} ${EXHAUSTED_LIMITS}` : reasons}
    >
      <Icon name={exhausted ? 'warn' : 'info'} />
      {exhausted ? 'Exhausted' : 'Degraded'}
      <span className="visually-hidden">{`: ${reasons}`}</span>
    </span>
  );
}

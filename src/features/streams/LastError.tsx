import type { JSX } from 'react';
import type { Status } from '../../api/queries';
import { formatAgo, formatDateTime } from '../../ui/format';
import { partOf } from './health';

/**
 * A stream's last error: the part it came from as a chip, the text
 * (redacted again), and how long ago, with the exact time in title. In a
 * list row (compact) the text is one truncated line with the whole of it
 * in title, and no error shows nothing; elsewhere it reads "No error".
 */
export function LastError({
  status,
  now = new Date(),
  compact = false,
}: {
  status: Status;
  now?: Date;
  compact?: boolean;
}): JSX.Element | null {
  const raw = status.last_error ?? '';
  if (raw === '') return compact ? null : <span className="text-secondary">No error</span>;
  const { part, text } = partOf(raw);
  const at = status.last_error_at;
  return (
    <span className={compact ? 'last-error last-error--compact' : 'last-error'}>
      <span className="last-error-head">
        {part !== null && <span className="badge os-chip">{part}</span>}
        {part !== null && at !== undefined && ' '}
        {at !== undefined && (
          <time className="text-secondary last-error-time" dateTime={at} title={formatDateTime(at)}>
            {formatAgo(at, now)}
          </time>
        )}
      </span>{' '}
      {compact ? (
        <span className="last-error-text text-truncate" title={text}>
          {text}
        </span>
      ) : (
        <span className="last-error-text">{text}</span>
      )}
    </span>
  );
}

import { ApiError } from '../api/client';
import { useSession } from '../api/queries';
import type { Role } from '../api/session';
import { redactUrl } from '../lib/redact';
import { Button } from './Button';
import { Icon } from './icons';

/** Masks every URL secret in free text (R-CN9: every error shown passes through redactUrl). */
function redactText(s: string): string {
  return s.replace(/[a-z][a-z0-9+.-]*:\/\/[^\s"'<>]+/gi, (u) => redactUrl(u));
}

/** The text to show for err: R-CN7's 403 wording, else its message, redacted. */
export function messageOf(err: unknown, role: Role | undefined): string {
  if (err instanceof ApiError && err.status === 403 && role !== undefined) return `Your role (${role}) can't do this.`;
  if (typeof err === 'string') return redactText(err);
  if (err instanceof Error) return redactText(err.message);
  return 'Something went wrong.';
}

/** An error that blocks a view: role="alert" (R-CN16), with the server's details and an optional Retry. */
export function ErrorBanner({ error, onRetry }: { error: unknown; onRetry?(): void }) {
  const role = useSession()?.role;
  const details = error instanceof ApiError && !(error.status === 403) ? error.details : [];
  return (
    <div className="banner" data-tone="error" role="alert">
      <Icon name="warn" />
      <div className="banner-body">
        <p>{messageOf(error, role)}</p>
        {details.length > 0 && (
          <ul className="banner-details">
            {details.map((d, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: details are plain lines that can repeat.
              <li key={i}>{redactText(d)}</li>
            ))}
          </ul>
        )}
      </div>
      {onRetry !== undefined && (
        <Button variant="secondary" onClick={onRetry}>
          Retry
        </Button>
      )}
    </div>
  );
}

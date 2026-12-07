import { Fragment } from 'react';
import { Link } from 'wouter';
import { ApiError } from '../../api/client';
import { redactText } from '../../lib/redact';
import { Icon } from '../../ui/icons';

/** The streams that use a file, as links to them; "None" when none does. */
export function UsedBy({ streams }: { streams: readonly string[] }) {
  if (streams.length === 0) return <span className="media-unused">None</span>;
  return (
    <span className="media-used">
      {streams.map((s, i) => (
        <Fragment key={s}>
          {i > 0 && ', '}
          <Link href={`/streams/${encodeURIComponent(s)}`} className="mono">
            {s}
          </Link>
        </Fragment>
      ))}
    </span>
  );
}

/** Whether err is the server's refusal to delete a file that something uses. */
export function isInUse(err: unknown): err is ApiError {
  return err instanceof ApiError && (err.code === 'asset_in_use' || err.code === 'vod_file_in_use');
}

/**
 * The users a 409 asset_in_use or vod_file_in_use names: stream names,
 * "template <name>" for each template (assets only), and the server's
 * "and N more" when it capped the list.
 */
export function usersOf(err: ApiError): { streams: string[]; templates: string[]; more: string | null } {
  const out = { streams: [] as string[], templates: [] as string[], more: null as string | null };
  // Every text of an error is shown redacted (R-CN9), names included.
  for (const d of err.details.map(redactText)) {
    if (/^and \d+ more$/.test(d)) out.more = d;
    else if (d.startsWith('template ')) out.templates.push(d.slice('template '.length));
    else out.streams.push(d);
  }
  return out;
}

/**
 * A delete refused because streams or templates use the file: what to
 * do, then each group by name (R-CN13). role="alert", like ErrorBanner.
 */
export function InUseBanner({ error, file, advice }: { error: ApiError; file: string; advice: string }) {
  const u = usersOf(error);
  const groups: { title: string; names: string[]; streams: boolean }[] = [];
  if (u.streams.length > 0) groups.push({ title: 'Streams', names: u.streams, streams: true });
  if (u.templates.length > 0) groups.push({ title: 'Templates', names: u.templates, streams: false });
  return (
    <div className="banner" data-tone="error" role="alert">
      <Icon name="warn" />
      <div className="banner-body">
        <p>
          {file} is in use, so it was not deleted. {advice}
        </p>
        {groups.length > 0 ? (
          <dl className="media-in-use">
            {groups.map((g) => (
              <div key={g.title}>
                <dt>{g.title}</dt>
                <dd>{g.streams ? <UsedBy streams={g.names} /> : g.names.join(', ')}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p>{redactText(error.message)}</p>
        )}
        {/* The server caps the list; the users it left out may be streams or templates, so the rest stands alone. */}
        {u.more !== null && (
          <p className="media-in-use-more">{`${u.more.charAt(0).toUpperCase()}${u.more.slice(1)}.`}</p>
        )}
      </div>
    </div>
  );
}

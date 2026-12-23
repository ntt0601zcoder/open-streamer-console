import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { ApiError } from '../../api/client';
import type { Policy } from '../../api/contract';
import { Button } from '../../ui/Button';
import { ConfirmDialog } from '../../ui/ConfirmDialog';
import { Dialog } from '../../ui/Dialog';
import { ErrorBanner } from '../../ui/ErrorBanner';
import { formatCount } from '../../ui/format';
import { useToast } from '../../ui/Toasts';
import { deletePolicy, forgetPolicy, inUseOf, refreshPolicy, tagOf } from './actions';
import { placePolicyErrors } from './check';

const LIST = '/policies';

/**
 * Asks, then deletes a policy with If-Match and goes to the list. etag is
 * the one the policy's page read when the dialog opened; the list has
 * none, so there the policy is read first and must still be what its row
 * showed (tagOf). A refusal stays in the dialog: who still names the
 * policy, with links (the policy's page has them all when the server cut
 * its list), that it changed, with Read again, or what else is wrong in the
 * config (a 422), with the way to Config.
 */
export function DeletePolicy({ policy, etag, onDone }: { policy: Policy; etag?: string; onDone(): void }) {
  const { code } = policy;
  const toast = useToast();
  const client = useQueryClient();
  const [path, navigate] = useLocation();
  // What the user saw when the dialog opened: a later read of the page must not renew it.
  const [seen] = useState({ policy, etag });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const leave = (text: string) => {
    toast({ text });
    if (!alive.current) return;
    onDone();
    if (path !== LIST) navigate(LIST);
  };

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      await deletePolicy(code, seen.etag ?? (await tagOf(seen.policy)), client);
      leave(`Deleted policy ${code}.`);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        await forgetPolicy(code, client);
        leave(`Policy ${code} was already deleted.`);
        return;
      }
      if (!alive.current) return;
      setBusy(false);
      setError(err);
    }
  };

  const title = `Delete policy ${code}?`;
  const users = inUseOf(error);
  if (users !== null && users.streams.length + users.templates.length > 0)
    return (
      <Dialog open title={title} onClose={onDone} footer={<Button onClick={onDone}>Close</Button>}>
        <p role="alert" className="m-0">{`Policy ${code} is in use. Remove it from these first:`}</p>
        <ul className="pol-users">
          {users.streams.map((s) => (
            <li key={`s-${s}`}>
              <Link href={`/streams/${encodeURIComponent(s)}/edit`}>{`Stream ${s}`}</Link>
            </li>
          ))}
          {users.templates.map((t) => (
            <li key={`t-${t}`}>
              <Link href="/config">{`Template ${t} (in Config)`}</Link>
            </li>
          ))}
          {users.more > 0 && (
            <li>
              <Link href={`/policies/${encodeURIComponent(code)}`} onClick={onDone}>
                {`and ${formatCount(users.more)} more: see the policy's page`}
              </Link>
            </li>
          )}
        </ul>
      </Dialog>
    );

  const stale =
    error instanceof ApiError && error.status === 412
      ? `Someone changed policy ${code} since you opened it. Read it again before deleting.`
      : error instanceof ApiError && error.code === 'config_changed'
        ? 'The config changed on the server: read the policy again, then delete.'
        : null;
  const elsewhere =
    error instanceof ApiError && error.status === 422 && placePolicyErrors(error.details, code).elsewhere;
  return (
    <ConfirmDialog
      open
      title={title}
      confirmLabel={stale === null ? 'Delete' : 'Read again'}
      danger={stale === null}
      busy={busy}
      onConfirm={() => {
        if (stale === null) {
          void confirm();
          return;
        }
        void refreshPolicy(code, client);
        onDone();
      }}
      onCancel={onDone}
    >
      {stale === null && <p>This cannot be undone. A stream or template that names it must stop naming it first.</p>}
      {error !== null && <ErrorBanner error={stale ?? error} />}
      {elsewhere && (
        <p>
          The config has errors outside this policy. Fix them in <Link href="/config">Config</Link>, then delete again.
        </p>
      )}
    </ConfirmDialog>
  );
}

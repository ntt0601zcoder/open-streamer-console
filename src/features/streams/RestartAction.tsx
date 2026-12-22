import { useQueryClient } from '@tanstack/react-query';
import { type JSX, useState } from 'react';
import { Link } from 'wouter';
import { ApiError } from '../../api/client';
import { Button } from '../../ui/Button';
import { ConfirmDialog } from '../../ui/ConfirmDialog';
import { ErrorBanner } from '../../ui/ErrorBanner';
import { useToast } from '../../ui/Toasts';
import { restartStream } from './actions';

/** What a refused restart says: the server's codes in the page's words, or its own message. */
function refusalOf(err: unknown, name: string): unknown {
  if (!(err instanceof ApiError)) return err;
  if (err.code === 'not_found') return `${name} isn't there any more: it was deleted, or its publisher left.`;
  // The server says both with not_running; the message tells a disabled stream from one that cannot run.
  if (err.code === 'disabled' || (err.code === 'not_running' && /disabled/.test(err.message)))
    return `${name} is disabled: enable it to run it.`;
  if (err.code === 'not_running')
    return `${name} can't run as it is configured. Its last error, on this page, says why.`;
  return err;
}

/** Whether the config itself is what refuses: a stream left stopped is started by applying the config again. */
const inConfig = (err: unknown) =>
  err instanceof ApiError && (err.code === 'config_invalid_entries' || err.code === 'invalid_config');

/**
 * Restart on the stream page (server v2.0.1): the running generation ends
 * and the server builds the stream again from the same configuration. It
 * asks first, as the page's other actions do. The server answers before
 * the stream is up, and its answer may still show the old run, so the toast
 * only says that it began; the status is read again, now and at the event
 * stream.restarted. A refusal stays in the dialog.
 */
export function RestartAction({ name }: { name: string }): JSX.Element {
  const toast = useToast();
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      await restartStream(name, client);
      toast({ text: `Restarting ${name}: it runs again as soon as an input delivers.` });
      setOpen(false);
    } catch (err) {
      setError(refusalOf(err, name));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button onClick={() => setOpen(true)}>Restart</Button>
      <ConfirmDialog
        open={open}
        title={`Restart ${name}?`}
        confirmLabel="Restart"
        danger
        busy={busy}
        onConfirm={() => void run()}
        onCancel={() => {
          setOpen(false);
          setError(null);
        }}
      >
        <p>
          Viewers lose the picture for some seconds, and a player that does not reconnect by itself has to be started
          again. A recording has a gap of the same length.
        </p>
        <p>
          The stream starts again with the same configuration: its inputs and push destinations connect anew. A
          publisher stays connected.
        </p>
        {error !== null && <ErrorBanner error={error} />}
        {inConfig(error) && (
          <p>
            Fix it in <Link href="/config">Config</Link>, then restart again.
          </p>
        )}
      </ConfirmDialog>
    </>
  );
}

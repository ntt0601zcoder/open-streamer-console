import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ApiError } from '../../api/client';
import type { Stream } from '../../api/queries';
import { Button } from '../../ui/Button';
import { ConfirmDialog } from '../../ui/ConfirmDialog';
import { ErrorBanner } from '../../ui/ErrorBanner';
import { useToast } from '../../ui/Toasts';
import { OUTCOME_TEXT, refreshStream, saveStream } from './actions';

const CHANGED = 'This stream was changed after you opened it. Look at the change, then try again.';

/**
 * Disable or Enable on the stream page (the v1 console's Start/Stop, as
 * the server has it): a PUT of the raw record with disabled set, or with
 * it left out, and If-Match. Only raw's own keys go, so no inherited unit
 * is written. Each asks first, in one ConfirmDialog that says what
 * happens. A refusal stays in the dialog: a 412 says the stream changed
 * and reads it again; a 422 (Enable is when the server first checks a
 * disabled stream: listeners, the transcoder, assets), a 409
 * config_changed (which reads it again too) or a network error shows the
 * server's reason, and Confirm stays to try again.
 */
export function StateAction({ name, raw, etag }: { name: string; raw: Stream; etag: string | undefined }) {
  const toast = useToast();
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const disabling = raw.disabled !== true;
  const verb = disabling ? 'Disable' : 'Enable';

  const run = async () => {
    const next: Stream = { ...raw };
    if (disabling) next.disabled = true;
    else delete next.disabled;
    setBusy(true);
    setError(null);
    try {
      const { applied } = await saveStream(name, next, etag, client);
      toast({ text: OUTCOME_TEXT[applied] });
      setOpen(false);
    } catch (err) {
      if (err instanceof ApiError && err.status === 412) {
        setError(CHANGED);
        void refreshStream(name, client);
      } else {
        setError(err);
        if (err instanceof ApiError && err.code === 'config_changed') void refreshStream(name, client);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button onClick={() => setOpen(true)}>{verb}</Button>
      <ConfirmDialog
        open={open}
        title={`${verb} ${name}?`}
        confirmLabel={verb}
        danger={disabling}
        busy={busy}
        onConfirm={() => void run()}
        onCancel={() => {
          setOpen(false);
          setError(null);
        }}
      >
        <p>
          {disabling
            ? 'It stops: its viewers and publisher are cut off. It stays in the config.'
            : 'It starts with the configuration shown on this page. The server checks it first (listeners, transcoder, assets) and can refuse it.'}
        </p>
        {error !== null && <ErrorBanner error={error} />}
      </ConfirmDialog>
    </>
  );
}

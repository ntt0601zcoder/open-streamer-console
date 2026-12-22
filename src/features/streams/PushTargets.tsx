import { useQueryClient } from '@tanstack/react-query';
import { type JSX, useId, useState } from 'react';
import { ApiError } from '../../api/client';
import type { Push, StatusPush } from '../../api/contract';
import type { Status, Stream } from '../../api/queries';
import { useCan } from '../../app/useCan';
import { redactText, redactUrl } from '../../lib/redact';
import { ConfirmDialog } from '../../ui/ConfirmDialog';
import { ErrorBanner } from '../../ui/ErrorBanner';
import { useToast } from '../../ui/Toasts';
import { refreshStream, saveStream } from './actions';
import { clone, seedUnit, stopInheritingText, unitValue } from './inherit';
import { pushCounts, pushName } from './PushStates';

/**
 * Each target's entry of the status, or undefined. An entry is a target's
 * when it shows the same URL; among those shown alike, the one of its name,
 * and then the first that is left, since both lists have one order.
 */
function liveOf(targets: readonly Push[], entries: readonly StatusPush[]): (StatusPush | undefined)[] {
  const free = [...entries];
  const named = targets.map((t) => (t.name ?? '') !== '');
  const out: (StatusPush | undefined)[] = targets.map(() => undefined);
  const take = (i: number, alike: (e: StatusPush, t: Push) => boolean) => {
    const t = targets[i] as Push;
    const at = free.findIndex((e) => e.target === redactUrl(t.url) && alike(e, t));
    if (at >= 0) out[i] = free.splice(at, 1)[0];
  };
  for (const i of targets.keys()) if (named[i]) take(i, (e, t) => e.name === t.name);
  for (const i of targets.keys()) if (out[i] === undefined) take(i, () => true);
  return out;
}

/** What the open question is about: the record as it was then, so a change made meanwhile is met by its ETag. */
interface Asked {
  raw: Stream;
  resolved: Stream;
  etag: string | undefined;
  i: number;
  off: boolean;
  label: string;
  url: string;
}

/** The record with target i switched: its own outputs, or the template's copied in whole, secrets kept as their masks. */
function switched(a: Asked): Stream {
  const doc = inherits(a.raw) ? seedUnit(a.raw, a.resolved, 'outputs') : clone(a.raw);
  const p = doc.outputs?.push?.[a.i];
  if (p === undefined) return doc;
  if (a.off) p.disabled = true;
  else delete p.disabled;
  return doc;
}

const inherits = (raw: Stream) => unitValue(raw, 'outputs') === undefined;

/**
 * The stream's push destinations on the Now card (server v2.0.1): each with its
 * name, URL (redacted), state, counts and last error; one that is switched
 * off says so, and is no failure. An editor of a configured stream gets a
 * switch on each. Like Disable on this page, a switch writes the record
 * after one question, in a PUT with If-Match, without the editor's review:
 * one key changes, and the question says what that does. raw is absent for
 * a runtime stream, which has no record to edit. Nothing without targets.
 */
export function PushTargets({
  name,
  raw,
  etag,
  resolved,
  status,
}: {
  name: string;
  raw?: Stream | undefined;
  etag?: string | undefined;
  resolved: Stream;
  status: Status | undefined;
}): JSX.Element | null {
  const can = useCan();
  const toast = useToast();
  const client = useQueryClient();
  const id = useId();
  const [asked, setAsked] = useState<Asked | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  // The record's own list when it writes one: the resolved read may be older than the record's.
  const targets = (raw === undefined || inherits(raw) ? resolved : raw).outputs?.push ?? [];
  if (targets.length === 0) return null;
  const live = liveOf(targets, status?.pushes ?? []);

  const close = () => {
    setAsked(null);
    setError(null);
  };
  const run = async (a: Asked) => {
    setBusy(true);
    setError(null);
    try {
      await saveStream(name, switched(a), a.etag, client);
      toast({ text: `${a.label} is switched ${a.off ? 'off' : 'on'}.` });
      close();
    } catch (err) {
      const stale = err instanceof ApiError && err.status === 412;
      if (stale || (err instanceof ApiError && err.code === 'config_changed')) void refreshStream(name, client);
      if (!stale) {
        setError(err);
        return;
      }
      toast({
        text: `${name} was changed meanwhile, so nothing was switched. Look at its push destinations, then try again.`,
        tone: 'error',
      });
      close();
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <ul className="push-targets" aria-label="Push destinations">
        {targets.map((t, i) => {
          const label = pushName(t.name, i);
          const url = redactUrl(t.url);
          const off = t.disabled === true;
          const entry = live[i];
          // The status may still be a read from before the switch: the record says whether it is on.
          const state = off
            ? pushCounts({ state: 'disabled' })
            : pushCounts(entry === undefined || entry.state === 'disabled' ? { state: '' } : entry);
          const err = off ? '' : (entry?.last_error ?? '');
          return (
            // Targets are positional, and may look alike: the index is the identity.
            // biome-ignore lint/suspicious/noArrayIndexKey: see above.
            <li key={i} className="push-target" data-off={off ? '' : undefined}>
              {can.write && raw !== undefined ? (
                <label className="form-check form-switch push-switch">
                  <input
                    type="checkbox"
                    className="form-check-input"
                    checked={!off}
                    aria-describedby={`${id}-${i}`}
                    onChange={() => setAsked({ raw, resolved, etag, i, off: !off, label, url })}
                  />
                  <bdi className="form-check-label push-name">{label}</bdi>
                </label>
              ) : (
                <bdi className="push-name">{label}</bdi>
              )}
              <div id={`${id}-${i}`} className="push-facts">
                <span className="font-monospace push-url">{url}</span>{' '}
                <span className="text-secondary push-state">{state}</span>
                {err !== '' && <span className="text-secondary push-error">{redactText(err)}</span>}
              </div>
            </li>
          );
        })}
      </ul>
      {asked !== null && (
        <ConfirmDialog
          open
          title={`Switch ${asked.off ? 'off' : 'on'} ${asked.label}?`}
          confirmLabel={asked.off ? 'Switch off' : 'Switch on'}
          danger={asked.off}
          busy={busy}
          onConfirm={() => void run(asked)}
          onCancel={close}
        >
          <p>
            {asked.off
              ? `The server stops sending ${name} to ${asked.url}. The destination stays in the configuration with its key.`
              : `The server connects to ${asked.url} and sends ${name} to it.`}{' '}
            No viewer and no other destination is touched.
          </p>
          {inherits(asked.raw) && (
            <p>
              {stopInheritingText('outputs', asked.raw.template ?? '')} It writes all of them itself, as they are now.
            </p>
          )}
          {error !== null && <ErrorBanner error={error} />}
        </ConfirmDialog>
      )}
    </>
  );
}

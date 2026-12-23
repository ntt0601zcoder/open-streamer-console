import { type CSSProperties, useEffect, useId, useRef, useState } from 'react';
import { ApiError, type ApiResult, uploadWithProgress } from '../../api/client';
import { Button } from '../../ui/Button';
import { Dialog } from '../../ui/Dialog';
import { ErrorBanner } from '../../ui/ErrorBanner';
import { Field } from '../../ui/Field';
import { formatBytes } from '../../ui/format';
import { Icon } from '../../ui/icons';
import { useAnnounce } from '../../ui/Toasts';
import './media.css';

/** Where an upload goes. */
export interface UploadTarget {
  /** The API path of the PUT. */
  path: string;
  /** How the page names the file: an asset's name, or a path from a mount's root. Never a host path. */
  label: string;
  /** A replace: the ETag of the version it replaces (If-Match). Absent: a creation only (If-None-Match: *). */
  ifMatch?: string;
}

/** Why a form can't be sent yet, per field. */
export interface UploadProblems {
  name?: string;
  file?: string;
}

/** What an upload dialog needs to know of its kind of file (an asset, a VOD file). */
export interface UploadSpec {
  title: string;
  /** The file picker's accept list. */
  accept: string;
  /** The limits, said under the file field before anything is sent. */
  rules: string;
  nameLabel: string;
  nameHint: string;
  /** A replace from a row: the name is fixed. */
  fixedName?: string;
  /** The name a picked file suggests. */
  nameOf(file: File): string;
  /** Whether a picked file gets a local preview (an image asset): read from the file itself, nothing is sent. */
  preview?(file: File): boolean;
  /** The problems of name and file, checked before sending: the name's rules and the size limit. */
  check(name: string, file: File): UploadProblems;
  target(name: string): UploadTarget;
  /**
   * The message of a 413 for a file of size bytes: fromServer when the
   * server's own error document said too_large, else a proxy in front of
   * it refused the body (tooLargeText writes both).
   */
  tooLarge(name: string, size: number, fromServer: boolean): string;
  onUploaded(result: ApiResult<unknown>, target: UploadTarget): void;
  /** A cancel after the whole body was sent: the server may have stored it, so the list is read again. */
  onMaybeStored(target: UploadTarget): void;
  onClose(): void;
}

const NOTHING_STORED = 'Upload cancelled. Nothing was stored.';
const MAYBE_STORED =
  'Upload cancelled after the whole file was sent, so the server may have stored it. The list was read again.';

/** Progress is said at each of these steps, so a long upload is not a stream of announcements. */
const STEP = 25;

type Phase = { kind: 'idle' } | { kind: 'sending'; target: UploadTarget; pct: number };

/**
 * A 413's text. From the server (its too_large document) the file is over
 * the server's limit, which limit states. Without that document the 413
 * came from something in front of the server with a lower limit: the page
 * already refuses a file over the server's limit before sending, so the
 * fix is the proxy's body limit, not the file.
 */
export function tooLargeText(name: string, size: number, fromServer: boolean, limit: string): string {
  if (fromServer) return `${name} is too large: ${limit}.`;
  return (
    `${name} (${formatBytes(size)}) was refused as too large before it reached the server: a proxy in front of it ` +
    `allows less than the server does (${limit}). Raise the proxy's body limit, such as nginx's client_max_body_size.`
  );
}

/** The message of a failed upload: 413 and 412 in the page's words, anything else as the server said it. */
function failure(err: unknown, t: UploadTarget, spec: UploadSpec, name: string, size: number): unknown {
  if (!(err instanceof ApiError)) return err;
  // too_large is the server's own error document; http_413 (an HTML or
  // empty body) is a proxy's. A cross-origin proxy's 413 without CORS
  // headers never reaches the page at all: the browser reports a network
  // failure, which reads as unreachable.
  if (err.status === 413) return spec.tooLarge(name, size, err.code === 'too_large');
  if (err.status === 412)
    return t.ifMatch === undefined
      ? `${t.label} exists now: it was created after this page read the list. Close this, and replace it from its row.`
      : `${t.label} changed since this page read it. Close this to read it again, then replace it.`;
  return err;
}

/**
 * Uploads one file with progress (R-CN7: no timeout, a Cancel). The
 * file goes to the XHR as it is, so the browser streams it from disk and
 * the page never holds its bytes.
 * A new name is sent with If-None-Match: *, a replace with the If-Match
 * of the version it replaces. Progress is said through the polite
 * region at each quarter; Cancel, and closing the dialog, abort the
 * request. The server keeps nothing of a cut body; a cancel after the
 * whole body was sent may come too late, and says so.
 */
export function UploadDialog(spec: UploadSpec) {
  const announce = useAnnounce();
  const fileHint = useId();
  const [file, setFile] = useState<File | null>(null);
  const [name, setName] = useState(spec.fixedName ?? '');
  const [touched, setTouched] = useState(false);
  const [problems, setProblems] = useState<UploadProblems>({});
  const [error, setError] = useState<unknown>(null);
  const [cancelled, setCancelled] = useState<'no' | 'nothing-stored' | 'maybe-stored'>('no');
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  const abort = useRef<AbortController | null>(null);
  const said = useRef(0);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      abort.current?.abort(new DOMException('The upload was cancelled.', 'AbortError'));
    };
  }, []);

  // A picked image's local preview: an object URL of the file itself (img-src allows blob:), revoked on a new pick and on close.
  const wantsPreview = file !== null && spec.preview?.(file) === true;
  const [local, setLocal] = useState<string | null>(null);
  useEffect(() => {
    if (file === null || !wantsPreview) {
      setLocal(null);
      return;
    }
    const u = URL.createObjectURL(file);
    setLocal(u);
    return () => URL.revokeObjectURL(u);
  }, [file, wantsPreview]);

  const trimmed = name.trim();
  const target = trimmed === '' ? null : spec.target(trimmed);
  const replacing = target?.ifMatch !== undefined;
  const sending = phase.kind === 'sending';

  const pick = (f: File | null) => {
    setFile(f);
    setProblems((p) => ({ ...p, file: undefined }));
    setCancelled('no');
    if (f !== null && spec.fixedName === undefined && !touched) setName(spec.nameOf(f));
  };

  const send = async () => {
    setError(null);
    setCancelled('no');
    if (file === null) {
      setProblems({ file: 'Choose a file to upload.' });
      return;
    }
    const found = trimmed === '' ? { name: `Write a ${spec.nameLabel.toLowerCase()}.` } : spec.check(trimmed, file);
    setProblems(found);
    if (found.name !== undefined || found.file !== undefined || target === null) return;
    const t = target;
    const ac = new AbortController();
    abort.current = ac;
    said.current = 0;
    let sentAll = false;
    setPhase({ kind: 'sending', target: t, pct: 0 });
    announce(`Uploading ${t.label}`);
    const onProgress = (f: number) => {
      if (!alive.current || ac.signal.aborted) return;
      if (f >= 1) sentAll = true;
      const pct = Math.min(100, Math.floor(f * 100));
      setPhase({ kind: 'sending', target: t, pct });
      const step = Math.floor(pct / STEP) * STEP;
      if (step > said.current && step < 100) {
        said.current = step;
        announce(`Uploading ${t.label}: ${step} %`);
      }
    };
    try {
      // The browser streams the file from disk; uploadWithProgress sends it as application/octet-stream.
      const r = await uploadWithProgress(t.path, file, {
        ...(t.ifMatch === undefined ? { ifNoneMatch: '*' as const } : { ifMatch: t.ifMatch }),
        onProgress,
        signal: ac.signal,
      });
      abort.current = null;
      if (alive.current) setPhase({ kind: 'idle' });
      spec.onUploaded(r, t);
    } catch (err) {
      abort.current = null;
      // Once the whole body was sent the server may be storing it: a
      // cancel can no longer promise that nothing was stored, so the list
      // is read again (also when the dialog was closed).
      if (ac.signal.aborted && sentAll) spec.onMaybeStored(t);
      if (!alive.current) return;
      setPhase({ kind: 'idle' });
      if (ac.signal.aborted) {
        const how = sentAll ? 'maybe-stored' : 'nothing-stored';
        setCancelled(how);
        announce(how === 'maybe-stored' ? MAYBE_STORED : NOTHING_STORED);
        return;
      }
      setError(failure(err, t, spec, trimmed, file.size));
    }
  };

  const cancel = () => abort.current?.abort(new DOMException('The upload was cancelled.', 'AbortError'));
  const close = () => {
    cancel();
    spec.onClose();
  };

  const footer = sending ? (
    <Button variant="secondary" onClick={cancel}>
      Cancel upload
    </Button>
  ) : (
    <>
      <Button variant="quiet" onClick={close}>
        Cancel
      </Button>
      <Button variant="primary" onClick={() => void send()}>
        {replacing ? 'Replace' : 'Upload'}
      </Button>
    </>
  );

  return (
    <Dialog open title={spec.title} onClose={close} footer={footer}>
      <Field label="File" hint={spec.rules} {...(problems.file === undefined ? {} : { error: problems.file })}>
        {(p) => (
          <input
            {...p}
            type="file"
            className="form-control input upload-file"
            accept={spec.accept}
            disabled={sending}
            data-autofocus
            onChange={(e) => pick(e.target.files?.[0] ?? null)}
          />
        )}
      </Field>
      {file !== null && (
        <div className="upload-chosen">
          {local !== null && wantsPreview && (
            <div className="asset-preview" data-state="ok" style={{ '--asset-preview-size': '64px' } as CSSProperties}>
              <img src={local} alt="" />
            </div>
          )}
          <p className="upload-chosen-file m-0">
            <span className="mono">{file.name}</span>
            <span className="text-secondary">{formatBytes(file.size)}</span>
          </p>
        </div>
      )}
      <Field
        label={spec.nameLabel}
        hint={spec.nameHint}
        {...(problems.name === undefined ? {} : { error: problems.name })}
      >
        {(p) => (
          <input
            {...p}
            className="input input--mono"
            autoComplete="off"
            spellCheck={false}
            readOnly={spec.fixedName !== undefined}
            disabled={sending}
            value={name}
            onChange={(e) => {
              setTouched(true);
              setName(e.target.value);
              setProblems((x) => ({ ...x, name: undefined }));
            }}
          />
        )}
      </Field>
      {replacing && spec.fixedName === undefined && target !== null && !sending && (
        <div className="banner" data-tone="warn">
          <Icon name="warn" />
          <p className="banner-body">{target.label} exists. Uploading replaces it.</p>
        </div>
      )}
      {phase.kind === 'sending' && (
        <div className="upload-meter">
          <div className="upload-meter-line">
            <span className="mono upload-meter-name">{phase.target.label}</span>
            <span className="upload-meter-pct">{phase.pct} %</span>
          </div>
          <progress
            className="upload-bar"
            max={100}
            value={phase.pct}
            aria-label={`Uploading ${phase.target.label}`}
            aria-describedby={fileHint}
          />
          <p className="upload-meter-note" id={fileHint}>
            {phase.pct < 100 && file !== null
              ? `${formatBytes(Math.round((file.size * phase.pct) / 100))} of ${formatBytes(file.size)} sent. Keep this tab open.`
              : 'Sent. The server is checking and storing it.'}
          </p>
        </div>
      )}
      {cancelled !== 'no' && (
        <p className="page-note">{cancelled === 'maybe-stored' ? MAYBE_STORED : NOTHING_STORED}</p>
      )}
      {error !== null && <ErrorBanner error={error} />}
    </Dialog>
  );
}

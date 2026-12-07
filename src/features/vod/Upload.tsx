import { useEffect, useId, useRef, useState } from 'react';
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
  /** The problems of name and file, checked before sending: the name's rules and the size limit. */
  check(name: string, file: File): UploadProblems;
  target(name: string): UploadTarget;
  /** The message of a 413. */
  tooLarge(name: string): string;
  onUploaded(result: ApiResult<unknown>, target: UploadTarget): void;
  onClose(): void;
}

/** Progress is said at each of these steps, so a long upload is not a stream of announcements. */
const STEP = 25;

type Phase = { kind: 'idle' } | { kind: 'sending'; target: UploadTarget; pct: number };

/** The message of a failed upload: 413 and 412 in the page's words, anything else as the server said it. */
function failure(err: unknown, t: UploadTarget, tooLarge: (name: string) => string, name: string): unknown {
  if (!(err instanceof ApiError)) return err;
  if (err.status === 413) return tooLarge(name);
  if (err.status === 412)
    return t.ifMatch === undefined
      ? `${t.label} exists now: it was created after this page read the list. Close this, and replace it from its row.`
      : `${t.label} changed since this page read it. Close this to read it again, then replace it.`;
  return err;
}

/**
 * Uploads one file with progress (R-CN7: no timeout, a Cancel). The
 * file goes to the XHR as a slice typed application/octet-stream, so
 * the browser streams it from disk and the page never holds its bytes.
 * A new name is sent with If-None-Match: *, a replace with the If-Match
 * of the version it replaces. Progress is said through the polite
 * region at each quarter; Cancel, and closing the dialog, abort the
 * request, and the server keeps nothing of a cut body.
 */
export function UploadDialog(spec: UploadSpec) {
  const announce = useAnnounce();
  const fileHint = useId();
  const [file, setFile] = useState<File | null>(null);
  const [name, setName] = useState(spec.fixedName ?? '');
  const [touched, setTouched] = useState(false);
  const [problems, setProblems] = useState<UploadProblems>({});
  const [error, setError] = useState<unknown>(null);
  const [cancelled, setCancelled] = useState(false);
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

  const trimmed = name.trim();
  const target = trimmed === '' ? null : spec.target(trimmed);
  const replacing = target?.ifMatch !== undefined;
  const sending = phase.kind === 'sending';

  const pick = (f: File | null) => {
    setFile(f);
    setProblems((p) => ({ ...p, file: undefined }));
    setCancelled(false);
    if (f !== null && spec.fixedName === undefined && !touched) setName(spec.nameOf(f));
  };

  const send = async () => {
    setError(null);
    setCancelled(false);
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
    setPhase({ kind: 'sending', target: t, pct: 0 });
    announce(`Uploading ${t.label}`);
    const onProgress = (f: number) => {
      if (!alive.current || ac.signal.aborted) return;
      const pct = Math.min(100, Math.floor(f * 100));
      setPhase({ kind: 'sending', target: t, pct });
      const step = Math.floor(pct / STEP) * STEP;
      if (step > said.current && step < 100) {
        said.current = step;
        announce(`Uploading ${t.label}: ${step} %`);
      }
    };
    // A slice is a view of the file, not a copy: the browser streams it.
    const body = file.slice(0, file.size, 'application/octet-stream');
    try {
      const r = await uploadWithProgress(t.path, body, {
        ...(t.ifMatch === undefined ? { ifNoneMatch: '*' as const } : { ifMatch: t.ifMatch }),
        onProgress,
        signal: ac.signal,
      });
      abort.current = null;
      if (alive.current) setPhase({ kind: 'idle' });
      spec.onUploaded(r, t);
    } catch (err) {
      abort.current = null;
      if (!alive.current) return;
      setPhase({ kind: 'idle' });
      if (ac.signal.aborted) {
        setCancelled(true);
        announce('Upload cancelled. Nothing was stored.');
        return;
      }
      setError(failure(err, t, spec.tooLarge, trimmed));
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
            className="upload-file"
            accept={spec.accept}
            disabled={sending}
            data-autofocus
            onChange={(e) => pick(e.target.files?.[0] ?? null)}
          />
        )}
      </Field>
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
      {cancelled && <p className="page-note">Upload cancelled. Nothing was stored.</p>}
      {error !== null && <ErrorBanner error={error} />}
    </Dialog>
  );
}

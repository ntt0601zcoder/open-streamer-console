import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { onSession } from '../api/session';
import { redactText } from '../lib/redact';
import { Icon } from './icons';

export type ToastTone = 'ok' | 'warn' | 'error';
export interface ToastInput {
  text: string;
  tone?: ToastTone;
}

/** How long an ok or warn toast stays. An error stays until dismissed. */
export const TOAST_MS = 8_000;

interface Ctx {
  toast(t: ToastInput): void;
  announce(text: string): void;
}

const ToastCtx = createContext<Ctx | null>(null);

/**
 * The console's one aria-live="polite" region (R-CN16): toasts, and
 * announcements of async results that need no toast (useAnnounce).
 * Errors that block a view use ErrorBanner (role="alert") instead.
 * Every sign-out (user, idle, expired, switch) empties it.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<{ id: number; text: string; tone: ToastTone }[]>([]);
  const [said, setSaid] = useState('');
  const next = useRef(0);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  const dismiss = useCallback((id: number) => {
    const t = timers.current.get(id);
    if (t !== undefined) clearTimeout(t);
    timers.current.delete(id);
    setToasts((ts) => ts.filter((x) => x.id !== id));
  }, []);

  const toast = useCallback(
    ({ text: raw, tone = 'ok' }: ToastInput) => {
      // A message may quote a URL from an error; its secrets never reach the page (R-CN9).
      const text = redactText(raw);
      const id = ++next.current;
      setToasts((ts) => [...ts, { id, text, tone }]);
      if (tone !== 'error')
        timers.current.set(
          id,
          setTimeout(() => dismiss(id), TOAST_MS),
        );
    },
    [dismiss],
  );

  // A repeated announcement must still change the region's text to be read.
  const announce = useCallback((raw: string) => {
    const text = redactText(raw);
    setSaid((s) => (s === text ? `${text}\u00a0` : text));
  }, []);

  // Sign-out clears everything (R-CN7): no toast or announcement of one
  // session is left on the login page, or carried into the next session.
  useEffect(() => {
    const t = timers.current;
    const clearAll = () => {
      for (const id of t.values()) clearTimeout(id);
      t.clear();
    };
    const off = onSession((s) => {
      if (s !== null) return;
      clearAll();
      setToasts([]);
      setSaid('');
    });
    return () => {
      off();
      clearAll();
    };
  }, []);

  const value = useMemo(() => ({ toast, announce }), [toast, announce]);
  return (
    <ToastCtx.Provider value={value}>
      {children}
      <section className="toasts" aria-label="Notifications">
        <div role="status" aria-live="polite">
          <span className="visually-hidden">{said}</span>
          {toasts.map((t) => (
            <div key={t.id} className="toast show" data-tone={t.tone}>
              <div className="toast-body">
                <Icon name={t.tone === 'ok' ? 'check' : 'warn'} />
                <span className="toast-text">{t.text}</span>
                <button
                  type="button"
                  className="btn btn-ghost-secondary btn-icon btn-sm toast-dismiss"
                  aria-label={`Dismiss: ${t.text}`}
                  onClick={() => dismiss(t.id)}
                >
                  <Icon name="close" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>
    </ToastCtx.Provider>
  );
}

function useCtx(): Ctx {
  const c = useContext(ToastCtx);
  if (c === null) throw new Error('toasts: useToast and useAnnounce need a ToastProvider above them');
  return c;
}

/** Shows a toast in the polite region. */
export function useToast(): (t: ToastInput) => void {
  return useCtx().toast;
}

/** Says text through the polite region, with no toast (progress, copy results, counts). */
export function useAnnounce(): (text: string) => void {
  return useCtx().announce;
}

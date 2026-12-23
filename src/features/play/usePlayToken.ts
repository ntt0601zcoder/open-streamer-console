import { useCallback, useEffect, useRef, useState } from 'react';
import { useSession } from '../../api/queries';
import { mintErrorText, mintToken } from '../tokens/mint';
import { NEEDS_TOKEN, PREVIEW_ID, PREVIEW_TTL_SEC } from './usePreviewToken';

export interface PlayToken {
  state: 'open' | 'forbidden' | 'idle' | 'minting' | 'ready' | 'expired' | 'error';
  token?: string;
  error?: string;
  mint(): void;
}

type Held =
  | { state: 'idle' | 'minting' | 'expired' }
  | { state: 'ready'; token: string }
  | { state: 'error'; error: string };

/**
 * The play token of an editor's in-page preview of name (R-CN9, issue
 * open-streamer#61). It never mints on its own: mint(), the editor's
 * click on Play preview, posts {ttl_sec: 900, id: "console"} once, and the
 * token is held in this hook's state only (never a query, storage or the
 * DOM), so every protocol the panel plays in the visit reuses it. At
 * expires_at (bounded by the TTL, so a browser clock that is off can't end
 * it at once nor keep it past 15 minutes) the state is expired and the
 * token is dropped; mint() from expired or error mints again. Unmounting
 * aborts a mint in flight and clears the timer.
 *
 * An open stream is open (no token); a protected one is forbidden, with
 * NEEDS_TOKEN, for anyone but an editor.
 */
export function usePlayToken(name: string, needsToken: boolean): PlayToken {
  const role = useSession()?.role;
  const editor = role === 'editor';
  const [held, setHeld] = useState<Held>({ state: 'idle' });
  const inflight = useRef<AbortController | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const busy = useRef(false);

  const drop = useCallback(() => {
    inflight.current?.abort();
    inflight.current = null;
    clearTimeout(timer.current);
    timer.current = undefined;
    busy.current = false;
  }, []);

  // Another stream, or another role, starts afresh; unmounting aborts and clears.
  // biome-ignore lint/correctness/useExhaustiveDependencies: name, needsToken and editor are what resets the token.
  useEffect(() => {
    setHeld({ state: 'idle' });
    return drop;
  }, [name, needsToken, editor, drop]);

  const allowed = needsToken && editor;
  const mint = useCallback(() => {
    if (!allowed || busy.current) return;
    busy.current = true;
    clearTimeout(timer.current);
    const ac = new AbortController();
    inflight.current = ac;
    setHeld({ state: 'minting' });
    mintToken(name, { ttl_sec: PREVIEW_TTL_SEC, id: PREVIEW_ID }, ac.signal).then(
      (m) => {
        if (ac.signal.aborted) return;
        inflight.current = null;
        setHeld({ state: 'ready', token: m.token });
        const left = m.expiresAt.getTime() - Date.now();
        const delay = left > 0 && left <= (PREVIEW_TTL_SEC + 1) * 1000 ? left : PREVIEW_TTL_SEC * 1000;
        timer.current = setTimeout(() => {
          timer.current = undefined;
          busy.current = false;
          setHeld({ state: 'expired' });
        }, delay);
      },
      (err: unknown) => {
        if (ac.signal.aborted) return;
        inflight.current = null;
        busy.current = false;
        setHeld({ state: 'error', error: mintErrorText(err, 'play', name, role) });
      },
    );
  }, [allowed, name, role]);

  if (!needsToken) return { state: 'open', mint };
  if (!editor) return { state: 'forbidden', error: NEEDS_TOKEN, mint };
  return { ...held, mint };
}

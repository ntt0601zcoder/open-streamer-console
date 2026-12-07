import { useEffect, useState } from 'react';
import { useSession } from '../../api/queries';
import { mintErrorText, mintToken } from '../tokens/mint';

/** What a protected stream's player shows to a user who cannot mint (R-CN9). */
export const NEEDS_TOKEN = 'This stream needs a play token. An editor or a token user can mint one.';
/** What a preview shows once its token has expired (M-11). */
export const PREVIEW_ENDED = 'Preview ended: its token expired. Play again.';

/** A preview token's life and label (R-CN9). */
export const PREVIEW_TTL_SEC = 900;
export const PREVIEW_ID = 'console';

export interface PreviewToken {
  token?: string;
  error?: string;
  expired: boolean;
}

/**
 * A play token for an editor's in-page preview of name (R-CN9). While
 * needed, an editor's mount mints {ttl_sec: 900, id: "console"} once and
 * holds the token in this hook's state only: never a query, storage or
 * the DOM. At expires_at, expired turns true and the token is dropped, so
 * the player stops. To mint again, the caller remounts. Anyone else gets
 * NEEDS_TOKEN and no request.
 *
 * The timer uses the server's expires_at, bounded by the lifetime asked
 * for: a browser clock that is off by more than that cannot end a
 * preview at once, nor keep it past 15 minutes.
 */
export function usePreviewToken(name: string, needed: boolean): PreviewToken {
  const role = useSession()?.role;
  const editor = role === 'editor';
  const [state, setState] = useState<PreviewToken>({ expired: false });

  useEffect(() => {
    if (!needed || !editor) return;
    const ac = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    setState({ expired: false });
    mintToken(name, { ttl_sec: PREVIEW_TTL_SEC, id: PREVIEW_ID }, ac.signal).then(
      (m) => {
        if (ac.signal.aborted) return;
        setState({ token: m.token, expired: false });
        const left = m.expiresAt.getTime() - Date.now();
        const delay = left > 0 && left <= (PREVIEW_TTL_SEC + 1) * 1000 ? left : PREVIEW_TTL_SEC * 1000;
        timer = setTimeout(() => setState({ expired: true }), delay);
      },
      (err: unknown) => {
        if (ac.signal.aborted) return;
        setState({ error: mintErrorText(err, 'play', name, role), expired: false });
      },
    );
    return () => {
      ac.abort();
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [name, needed, editor, role]);

  if (!needed) return { expired: false };
  if (!editor) return { error: NEEDS_TOKEN, expired: false };
  return state;
}

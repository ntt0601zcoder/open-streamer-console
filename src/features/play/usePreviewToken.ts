/**
 * The texts and the token shape of an editor's in-page preview (R-CN9).
 * The token itself is usePlayToken's: it mints only on PLAY_PREVIEW.
 */

/** What a protected stream's player shows to a user who cannot mint (R-CN9). */
export const NEEDS_TOKEN = 'This stream needs a play token. An editor or a token user can mint one.';
/** What a preview shows once its token has expired (M-11). */
export const PREVIEW_ENDED = 'Preview ended: its token expired. Play again.';
/** The protected stream's button: it says what the click does before it does it. */
export const PLAY_PREVIEW = 'Play preview (mints a 15-min token)';

/** A preview token's life and label (R-CN9). */
export const PREVIEW_TTL_SEC = 900;
export const PREVIEW_ID = 'console';

/**
 * The users panel's password hash (R-CN13): WebCrypto PBKDF2-SHA-256 with
 * 600000 iterations, a 16-byte salt and a 32-byte key, written as
 * pbkdf2-sha256$600000$<salt>$<key> in unpadded standard base64, the form
 * `openstreamer hash-password` prints and the server's auth.ParseHash reads.
 *
 * The password stays in the caller's memory: it is hashed here and never
 * sent anywhere. crypto.subtle exists only in a secure context (HTTPS or
 * localhost, P-9). Without it hashing is refused; there is no fallback that
 * would send or store the password in clear.
 */

export const ITERATIONS = 600_000;
export const SALT_BYTES = 16;
export const KEY_BITS = 256;
/** The server's floor, in UTF-8 bytes (README: "Passwords are at least 12 bytes"). */
export const MIN_PASSWORD_BYTES = 12;

/** P-9's text, shown where hashing would be offered. */
export const NO_SECURE_CONTEXT =
  'Hashing a password needs HTTPS or localhost. Use openstreamer hash-password and paste the hash.';
export const TOO_SHORT = `A password is at least ${MIN_PASSWORD_BYTES} bytes.`;

/** Why a hash was not made: no secure context, a short password, or a bad salt. */
export class HashError extends Error {
  readonly kind: 'insecure' | 'short' | 'salt';
  constructor(kind: 'insecure' | 'short' | 'salt', message: string) {
    super(message);
    this.name = 'HashError';
    this.kind = kind;
  }
}

/** Whether this page can hash: a secure context with crypto.subtle (P-9). */
export function canHash(): boolean {
  if (globalThis.isSecureContext === false) return false;
  const c = globalThis.crypto as Crypto | undefined;
  return c?.subtle !== undefined && typeof c.subtle.importKey === 'function';
}

/** Unpadded standard base64 of b (btoa is in every target browser, Safari 16 included). */
function b64(b: Uint8Array): string {
  let s = '';
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s).replace(/=+$/, '');
}

/** The UTF-8 length of password, as the server counts it. */
export function passwordBytes(password: string): number {
  return new TextEncoder().encode(password).length;
}

/**
 * The hash of password, with salt (16 random bytes when absent). Refuses a
 * password under 12 bytes, a salt that is not 16 bytes, and a page without
 * crypto.subtle (HashError).
 */
export async function hashPassword(password: string, salt?: Uint8Array): Promise<string> {
  if (!canHash()) throw new HashError('insecure', NO_SECURE_CONTEXT);
  const pw = new TextEncoder().encode(password);
  if (pw.length < MIN_PASSWORD_BYTES) throw new HashError('short', TOO_SHORT);
  const s = salt ?? crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  if (s.length !== SALT_BYTES) throw new HashError('salt', `The salt must be ${SALT_BYTES} bytes.`);
  const key = await crypto.subtle.importKey('raw', pw, 'PBKDF2', false, ['deriveBits']);
  pw.fill(0);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: s as BufferSource, iterations: ITERATIONS },
    key,
    KEY_BITS,
  );
  return `pbkdf2-sha256$${ITERATIONS}$${b64(s)}$${b64(new Uint8Array(bits))}`;
}

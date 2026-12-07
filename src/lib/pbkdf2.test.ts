import { afterEach, describe, expect, it, vi } from 'vitest';
import { canHash, HashError, hashPassword, NO_SECURE_CONTEXT, passwordBytes, TOO_SHORT } from './pbkdf2';

const SALT = Uint8Array.from({ length: 16 }, (_, i) => i);

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('hashPassword', () => {
  it("matches the server's vector", async () => {
    expect(await hashPassword('console-test-password', SALT)).toBe(
      'pbkdf2-sha256$600000$AAECAwQFBgcICQoLDA0ODw$5KhOTK8U508UE3VAmwEwDQoXn1tpQp28FGZ3rIs2g6I',
    );
  });

  it('11 bytes refused', async () => {
    await expect(hashPassword('elevenbytes', SALT)).rejects.toThrow(TOO_SHORT);
    // Twelve bytes in UTF-8 but six characters: accepted, as the server counts bytes.
    expect(passwordBytes('éééééé')).toBe(12);
    await expect(hashPassword('éééééé', SALT)).resolves.toMatch(/^pbkdf2-sha256\$600000\$/);
  });

  it('a random 16-byte salt by default, so two hashes of one password differ', async () => {
    const a = await hashPassword('console-test-password');
    const b = await hashPassword('console-test-password');
    expect(a).not.toBe(b);
    const salt = a.split('$')[2] ?? '';
    expect(atob(salt.padEnd(24, '='))).toHaveLength(16);
  });

  it('a salt of another length is refused', async () => {
    await expect(hashPassword('console-test-password', new Uint8Array(8))).rejects.toMatchObject({ kind: 'salt' });
  });

  it('refuses without a secure context and never falls back (P-9)', async () => {
    vi.stubGlobal('isSecureContext', false);
    expect(canHash()).toBe(false);
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const err = await hashPassword('console-test-password', SALT).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(HashError);
    expect((err as HashError).kind).toBe('insecure');
    expect((err as HashError).message).toBe(NO_SECURE_CONTEXT);
    expect((err as HashError).message).not.toContain('console-test-password');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('refuses without crypto.subtle (P-9)', async () => {
    vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) });
    expect(canHash()).toBe(false);
    await expect(hashPassword('console-test-password', SALT)).rejects.toThrow(NO_SECURE_CONTEXT);
  });
});

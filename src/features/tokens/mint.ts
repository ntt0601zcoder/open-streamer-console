import { ApiError, api } from '../../api/client';
import type { components } from '../../api/schema';
import type { Role } from '../../api/session';
import { messageOf } from '../../ui/ErrorBanner';

/**
 * The mint route (R-CN9). A plain api() call, never a TanStack query or
 * mutation, whose cache would keep the token. The caller holds the result
 * in component state only, shows it once, and drops it on close.
 */

export type MintAction = 'play' | 'publish';

export interface Minted {
  token: string;
  expiresAt: Date;
}

/** The server's bounds: ttl_sec 0 to 86400 (0 is its default), an id of 1 to 64 of A-Z a-z 0-9 _ -. */
export const MAX_TTL_SEC = 86_400;
const ID = /^[A-Za-z0-9_-]{1,64}$/;
/** spec.ValidName's pattern; the device names are left to the server. */
const NAME = /^[a-z0-9][a-z0-9-]{0,62}$/;

export const TEXT = {
  noName: 'Name the stream.',
  choose: 'Choose a stream.',
  badName: 'A stream name is 1 to 63 of a-z, 0-9 and -, and starts with a letter or digit.',
  badTtl: `The lifetime is 1 to ${MAX_TTL_SEC} seconds.`,
  badId: 'An ID is 1 to 64 of A-Z, a-z, 0-9, _ and -.',
  forbidden: "You can't mint for this stream.",
  noSecret: "This server has no token secret, so it can't mint. Set sessions.token_secret in its config.",
} as const;

export interface MintInput {
  stream: string;
  action: MintAction;
  ttlSec: number;
  /** Empty for none. */
  id: string;
}

/** The field errors of in, before any request; empty when it can be sent. */
export function checkMint(input: MintInput): Partial<Record<'stream' | 'ttl' | 'id', string>> {
  const e: Partial<Record<'stream' | 'ttl' | 'id', string>> = {};
  if (input.stream === '') e.stream = TEXT.noName;
  else if (!NAME.test(input.stream)) e.stream = TEXT.badName;
  if (!Number.isInteger(input.ttlSec) || input.ttlSec < 1 || input.ttlSec > MAX_TTL_SEC) e.ttl = TEXT.badTtl;
  if (input.id !== '' && !ID.test(input.id)) e.id = TEXT.badId;
  return e;
}

/** POST /api/v1/streams/{stream}/token. */
export async function mintToken(
  stream: string,
  body: { action?: MintAction; ttl_sec: number; id?: string },
  signal?: AbortSignal,
): Promise<Minted> {
  const r = await api<components['schemas']['Token']>(`/api/v1/streams/${encodeURIComponent(stream)}/token`, {
    method: 'POST',
    json: body,
    ...(signal === undefined ? {} : { signal }),
  });
  const expiresAt = new Date(r.data.expires_at);
  if (typeof r.data.token !== 'string' || r.data.token === '' || Number.isNaN(expiresAt.getTime())) {
    throw new ApiError(r.status, 'bad-response', 'The server sent a reply the console cannot read.');
  }
  return { token: r.data.token, expiresAt };
}

/** What a failed mint tells the user, by the route's answers. Every text is redacted (messageOf). */
export function mintErrorText(err: unknown, action: MintAction, stream: string, role: Role | undefined): string {
  if (err instanceof ApiError) {
    switch (err.status) {
      case 400:
        return `The server refused the request: ${messageOf(err.message, role).replace(/\.$/, '')}.`;
      case 403:
        return TEXT.forbidden;
      case 404:
        return action === 'publish'
          ? `${stream} takes no publish token: that needs a stream with a publish:// input, or a template prefix with publish_auth that makes the name.`
          : `There is no stream named ${stream}, and no template prefix makes that name.`;
      case 409:
        if (err.code === 'no_token_secret') return TEXT.noSecret;
        break;
    }
  }
  return messageOf(err, role);
}

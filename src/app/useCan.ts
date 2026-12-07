import { useSession } from '../api/queries';
import type { Role } from '../api/session';

export interface Can {
  /** Every write: streams, config, assets, VOD, kicks. */
  write: boolean;
  /** Minting a play token. */
  mint: boolean;
  /** Minting a publish token. */
  mintPublish: boolean;
}

/** What a role may do in the UI (R-CN8). The server still decides; a 403 is shown as R-CN7 says. */
export function canOf(role: Role | undefined): Can {
  switch (role) {
    case 'editor':
      return { write: true, mint: true, mintPublish: true };
    case 'token':
      return { write: false, mint: true, mintPublish: false };
    default:
      return { write: false, mint: false, mintPublish: false };
  }
}

/** What the signed-in user may do; nothing when signed out. */
export function useCan(): Can {
  return canOf(useSession()?.role);
}

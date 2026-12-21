import { Link } from 'wouter';
import { ApiError } from '../../api/client';
import { Card } from '../../ui/Card';
import { EmptyState } from '../../ui/EmptyState';
import { NO_POLICIES } from './rules';

/** Whether e is a v2.0.1 server's answer for a code no policy has. */
export const noSuchPolicy = (e: unknown) => e instanceof ApiError && e.status === 404 && e.code === 'not_found';

/** In place of a policy that is not there: its code, and the way to the list. */
export function NoSuchPolicy({ code }: { code: string }) {
  return (
    <Card flush>
      <EmptyState
        icon="policy"
        title={`No policy named ${code}.`}
        action={
          <Link href="/policies" className="btn btn-primary btn--primary">
            All playback policies
          </Link>
        }
      />
    </Card>
  );
}

/** In place of the policies on a server older than v2.0.1. */
export function NoPolicies() {
  return (
    <Card flush>
      <EmptyState icon="policy" title={NO_POLICIES} />
    </Card>
  );
}

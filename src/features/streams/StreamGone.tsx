import { Link } from 'wouter';
import { EmptyState } from '../../ui/EmptyState';

/** A stream name that names nothing: no record, and no runtime stream by it. */
export function StreamGone({ name }: { name: string }) {
  return (
    <EmptyState
      title={`No stream named ${name}`}
      icon="streams"
      action={
        <Link href="/streams" className="btn btn-primary btn--primary">
          See every stream
        </Link>
      }
    >
      It may have been deleted, or, for a runtime stream, ended 30 s after its publisher left.
    </EmptyState>
  );
}

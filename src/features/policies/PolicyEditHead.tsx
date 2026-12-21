import type { ReactNode } from 'react';
import { Link } from 'wouter';
import { PageHeader } from '../../ui/PageHeader';

/** The policy editor's header, the same while its chunk loads as after: a new policy without a code. */
export function PolicyEditHead({ code, children }: { code?: string; children?: ReactNode }) {
  if (code === undefined)
    return (
      <PageHeader
        pretitle={
          <Link href="/policies" className="pretitle-link">
            Playback policies
          </Link>
        }
        title="New policy"
      >
        {children}
      </PageHeader>
    );
  const page = `/policies/${encodeURIComponent(code)}`;
  return (
    <PageHeader
      pretitle={
        <Link href={page} className="pretitle-link">
          <span className="font-monospace">{code}</span>
        </Link>
      }
      title={`Edit ${code}`}
      titleClassName="sd-name"
      actions={
        <Link href={page} className="btn">
          View policy
        </Link>
      }
    >
      {children}
    </PageHeader>
  );
}

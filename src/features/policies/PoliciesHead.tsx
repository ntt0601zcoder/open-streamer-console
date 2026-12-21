import { Link } from 'wouter';
import { useV201 } from '../../api/queries';
import { useCan } from '../../app/useCan';
import { Icon } from '../../ui/icons';
import { PageHeader } from '../../ui/PageHeader';

/** The table's columns, for its placeholder: an editor's has the row actions. */
export const policyHeads = (write: boolean): string[] => [
  'Code',
  'Name',
  'Token',
  'Rules',
  ...(write ? ['Actions'] : []),
];

/** The Policies page's header, the same while its chunk loads as after, so nothing moves; an editor's action is New policy, which an older server lacks. */
export function PoliciesHead() {
  const can = useCan();
  const v201 = useV201();
  return (
    <PageHeader
      pretitle="Admin"
      title="Playback policies"
      actions={
        can.write && v201 ? (
          <Link href="/policies/new" className="btn btn-primary btn--primary">
            <Icon name="plus" />
            New policy
          </Link>
        ) : undefined
      }
    >
      <p className="page-subtitle text-secondary mt-1 mb-0">
        Rules that decide who may play a stream: addresses, countries, players, page domains and tokens. A stream names
        one in its Playback policy section.
      </p>
    </PageHeader>
  );
}

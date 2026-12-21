import { PageHeader } from '../../ui/PageHeader';

/** The table's columns, for its placeholder: an editor's has the row actions. */
export const policyHeads = (write: boolean): string[] => [
  'Code',
  'Name',
  'Token',
  'Rules',
  ...(write ? ['Actions'] : []),
];

/** The Policies page's header, the same while its chunk loads as after, so nothing moves. */
export function PoliciesHead() {
  return (
    <PageHeader pretitle="Admin" title="Playback policies">
      <p className="page-subtitle text-secondary mt-1 mb-0">
        Rules that decide who may play a stream: addresses, countries, players, page domains and tokens. A stream names
        one in its Playback policy section.
      </p>
    </PageHeader>
  );
}

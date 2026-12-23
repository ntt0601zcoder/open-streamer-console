import { SessionTable } from '../sessions/SessionTable';

/**
 * The stream page's Sessions card (inventory item 5): the stream's own
 * play and publish sessions, for viewers and editors, with Kick for
 * editors as on the Sessions page. The page's always-on player is one of
 * them, which the note says (H5).
 */
export function StreamSessions({ name }: { name: string }) {
  return (
    <SessionTable
      stream={name}
      heading={{ title: 'Sessions', note: "This page's own player is one of these sessions." }}
    />
  );
}

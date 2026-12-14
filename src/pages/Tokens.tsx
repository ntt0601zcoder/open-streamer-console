import { useId } from 'react';
import { useSession } from '../api/queries';
import { MintPanel } from '../features/tokens/MintDialog';

/** "cam1", "cam1 and cam2", "cam1, cam2 and cam3". */
function listOf(names: string[]): string {
  if (names.length < 2) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/**
 * Token minting (R-CN9, R-CN13): the landing page of token users, and an
 * editor's way to mint for any stream. The form is inline, since minting
 * is the page's whole job; its result is shown once and cleared by Done
 * or by leaving the page.
 */
export function Tokens() {
  const session = useSession();
  const headingId = useId();
  const streams = session?.streams ?? null;
  const what = session?.role === 'editor' ? 'play and publish tokens' : 'play tokens';
  return (
    <section className="os-page tokens-page">
      <h1>Tokens</h1>
      <p className="page-note">
        A play token lets a viewer play a protected stream (outputs.play_auth); a publish token lets an encoder publish.
        The server shows a token once, when it is minted, and never again.
      </p>
      <p className="page-note">
        {streams === null ? `You can mint ${what} for every stream.` : `You can mint ${what} for ${listOf(streams)}.`}
      </p>
      <section className="tokens-panel" aria-labelledby={headingId}>
        <h2 id={headingId}>Mint a token</h2>
        <MintPanel />
      </section>
    </section>
  );
}

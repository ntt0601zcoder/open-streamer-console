import { useSession } from '../api/queries';
import { MintPanel } from '../features/tokens/MintDialog';
import { Card } from '../ui/Card';
import { PageHeader } from '../ui/PageHeader';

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
  const streams = session?.streams ?? null;
  const editor = session?.role === 'editor';
  const what = editor ? 'play and publish tokens' : 'play tokens';
  return (
    <section className="os-page tokens-page">
      <PageHeader pretitle="Admin" title="Tokens">
        <p className="page-subtitle text-secondary mt-1 mb-0">
          The server shows a token once, when it is minted, and never again.
        </p>
      </PageHeader>
      <div className="row row-cards">
        <div className="col-12 col-lg-7 col-xxl-6">
          <Card
            title="Mint a token"
            subtitle={
              streams === null
                ? `You can mint ${what} for every stream.`
                : `You can mint ${what} for ${listOf(streams)}.`
            }
            className="tokens-panel"
          >
            <MintPanel />
          </Card>
        </div>
        <div className="col-12 col-lg-5 col-xxl-6">
          <Card title="How tokens work" className="tokens-help">
            <dl className="tokens-facts">
              <dt>Play token</dt>
              <dd>
                Lets a viewer play a protected stream: one with outputs.play_auth on, or one under a playback policy
                that requires a token.
              </dd>
              {editor && (
                <>
                  <dt>Publish token</dt>
                  <dd>
                    Lets an encoder publish: to a stream with a publish:// input, or to a name a template prefix with
                    publish_auth makes.
                  </dd>
                </>
              )}
              <dt>Shown once</dt>
              <dd>Copy the token before you close the result: the console keeps no copy.</dd>
              <dt>Lifetime</dt>
              <dd>Up to 24 h. The server's sessions.max_token_ttl_sec can make it shorter.</dd>
              <dt>ID</dt>
              <dd>Optional. Sessions show it as the token ID, so you can tell who is playing.</dd>
            </dl>
          </Card>
        </div>
      </div>
    </section>
  );
}

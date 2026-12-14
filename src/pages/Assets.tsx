import { Link } from 'wouter';
import { ApiError } from '../api/client';
import { useAssets } from '../api/queries';
import { useCan } from '../app/useCan';
import { AssetTable } from '../features/assets/AssetTable';
import { EmptyState } from '../ui/EmptyState';
import { ErrorBanner } from '../ui/ErrorBanner';

/**
 * Watermark images and fonts (R-CN13): GET /assets for everyone, uploads
 * and deletes for editors. A server without server.assets_dir answers
 * 409 assets_off, which the page explains instead of showing an error.
 */
export function Assets() {
  const assets = useAssets();
  const can = useCan();
  const off = assets.error instanceof ApiError && assets.error.code === 'assets_off';
  return (
    <section className="os-page">
      <h1>Assets</h1>
      <p className="page-note">
        Watermark images and fonts, kept in the server’s assets directory. A stream’s watermark names them, and an
        upload reaches the streams that use it without a restart.
      </p>
      {off ? (
        <EmptyState
          title="Assets are off on this server"
          action={
            can.write ? (
              <Link href="/config" className="btn btn--secondary">
                Open the config
              </Link>
            ) : undefined
          }
        >
          Set server.assets_dir in the config to upload watermark images and fonts.
        </EmptyState>
      ) : (
        assets.error !== null && <ErrorBanner error={assets.error} onRetry={() => void assets.refetch()} />
      )}
      {assets.data !== undefined && !off ? (
        <AssetTable assets={assets.data.assets} />
      ) : (
        assets.error === null && (
          <p className="page-note" aria-busy="true">
            Reading the assets…
          </p>
        )
      )}
    </section>
  );
}

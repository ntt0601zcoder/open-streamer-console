import { lazy, Suspense } from 'react';
import { Link } from 'wouter';
import { ApiError } from '../api/client';
import { useAssets } from '../api/queries';
import { useCan } from '../app/useCan';
import { EmptyState } from '../ui/EmptyState';
import { ErrorBanner } from '../ui/ErrorBanner';
import { PageHeader } from '../ui/PageHeader';

// The table and its uploads load only when this page opens (R-CN14's budget).
const AssetTable = lazy(() => import('../features/assets/AssetTable').then((m) => ({ default: m.AssetTable })));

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
      <PageHeader pretitle="Library" title="Assets">
        <p className="page-subtitle text-secondary mt-1 mb-0">
          Watermark images and fonts, kept in the server’s assets directory. A stream’s watermark names them, and an
          upload reaches the streams that use it without a restart.
        </p>
      </PageHeader>
      {off ? (
        <div className="card">
          <EmptyState
            icon="assets"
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
        </div>
      ) : (
        assets.error !== null && <ErrorBanner error={assets.error} onRetry={() => void assets.refetch()} />
      )}
      {!off && (assets.data !== undefined || assets.error === null) && (
        <Suspense
          fallback={
            <p className="page-note" aria-busy="true">
              Loading the assets…
            </p>
          }
        >
          <AssetTable assets={assets.data?.assets} />
        </Suspense>
      )}
    </section>
  );
}

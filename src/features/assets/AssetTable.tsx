import { type CSSProperties, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, type ApiResult, api } from '../../api/client';
import { type AssetList, invalidate, useSession } from '../../api/queries';
import type { components } from '../../api/schema';
import { useCan } from '../../app/useCan';
import { Button } from '../../ui/Button';
import { Card } from '../../ui/Card';
import { ConfirmDialog } from '../../ui/ConfirmDialog';
import { CopyButton } from '../../ui/CopyButton';
import { type Column, DataTable } from '../../ui/DataTable';
import { ErrorBanner } from '../../ui/ErrorBanner';
import { formatBytes, formatCount, formatDateTime } from '../../ui/format';
import { Icon } from '../../ui/icons';
import { TableGhost } from '../../ui/TableGhost';
import { useToast } from '../../ui/Toasts';
import { tooLargeText, UploadDialog, type UploadSpec, type UploadTarget } from '../vod/Upload';
import '../vod/media.css';
import { AssetPreview } from './AssetPreview';
import { InUseBanner, isInUse, UsedBy } from './used';

export type Asset = AssetList['assets'][number];
type AssetPut = components['schemas']['AssetPut'];
type Kind = Asset['kind'];

/** The largest asset of each kind (README, Assets): picture.MaxImageBytes and MaxFontBytes. */
export const ASSET_MAX: Record<Kind, number> = { image: 1 << 20, font: 24 << 20 };

/** What the server accepts, said before anything is sent. */
export const ASSET_RULES =
  'An image is a PNG or JPEG of at most 1 MiB and 2048 pixels a side. A font is one TTF or OTF face of at most 24 MiB.';

const NAME_RULES =
  'Lower case: a letter or digit, then up to 63 letters, digits, _ or -, then .png, .jpg, .jpeg, .ttf or .otf.';

const IMAGE_NAME = /^[a-z0-9][a-z0-9_-]{0,63}\.(png|jpg|jpeg)$/;
const FONT_NAME = /^[a-z0-9][a-z0-9_-]{0,63}\.(ttf|otf)$/;

/** The kind a name gives an asset, or null for a name no asset can have (the server's picture.ImageName and FontName). */
export function assetKind(name: string): Kind | null {
  if (IMAGE_NAME.test(name)) return 'image';
  if (FONT_NAME.test(name)) return 'font';
  return null;
}

const KIND_WORD: Record<Kind, string> = { image: 'Image', font: 'Font' };
const LIMIT_TEXT: Record<Kind, string> = { image: 'an image is at most 1 MiB', font: 'a font is at most 24 MiB' };

/** "cam1", "cam1 and cam2", "cam1, cam2 and cam3". */
function listOf(names: string[]): string {
  if (names.length < 2) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** The toast after an upload: what was stored, and what the streams that name it did with it. */
export function uploadSummary(r: AssetPut, replaced: boolean): { text: string; tone: 'ok' | 'warn' } {
  const parts = [`${replaced ? 'Replaced' : 'Uploaded'} ${r.name}.`];
  const took = r.refreshed.filter((x) => x.ok).map((x) => x.stream);
  if (took.length > 0) parts.push(`${listOf(took)} took the new file.`);
  const failed = r.refreshed.filter((x) => !x.ok);
  for (const f of failed) parts.push(`${f.stream} didn't take it: ${f.error ?? 'no reason given'}.`);
  if (r.retried.length > 0) parts.push(`Tried again: ${r.retried.map((o) => `${o.name} (${o.applied})`).join(', ')}.`);
  return { text: parts.join(' '), tone: failed.length > 0 ? 'warn' : 'ok' };
}

/** Lower case, spaces as '-': the asset name a picked file suggests. */
const suggestName = (f: File) => f.name.trim().toLowerCase().replace(/\s+/g, '-');

const byName = (a: Asset, b: Asset) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

/** The preview column's side, in px. */
const PREVIEW_PX = 48;
const PREVIEW_STYLE = { '--asset-preview-size': `${PREVIEW_PX}px` } as CSSProperties;

/** A picked file that gets a local preview in the upload dialog: a PNG or JPEG. */
const isImageFile = (f: File) => f.type === 'image/png' || f.type === 'image/jpeg' || /\.(png|jpe?g)$/i.test(f.name);

/**
 * An asset's preview cell: an image read only once its row is on screen
 * (and again after a replace, by its ETag), a font as the typography icon.
 * Decorative: the name in the next cell says which asset it is.
 */
function Preview({ a }: { a: Asset }) {
  if (a.kind === 'image') return <AssetPreview name={a.name} size={PREVIEW_PX} lazy version={a.etag} />;
  return (
    <span className="asset-preview asset-preview-font" style={PREVIEW_STYLE} data-state="font">
      <Icon name="font" />
    </span>
  );
}

const HEADS = ['Preview', 'Name', 'Kind', 'Type', 'Size', 'Modified', 'Used by'];

/**
 * The assets (R-CN13): watermark images and fonts in server.assets_dir,
 * in a flush card with the count and Upload in its header. Everyone reads
 * the list, with a preview of each image and a Copy of each name (a
 * watermark's image or font field takes it); editors upload
 * (If-None-Match: * for a new name, If-Match for a replace) and delete
 * (If-Match). A delete the server refuses because a stream or a template
 * names the asset lists them. assets undefined: the first read is running,
 * and placeholder rows stand in.
 */
export function AssetTable({ assets }: { assets: Asset[] | undefined }) {
  const can = useCan();
  const toast = useToast();
  const [upload, setUpload] = useState<{ replace?: Asset } | null>(null);
  const [deleting, setDeleting] = useState<Asset | null>(null);

  const columns = useMemo(() => {
    const cols: Column<Asset>[] = [
      { key: 'preview', header: 'Preview', cell: (a) => <Preview a={a} /> },
      {
        key: 'name',
        header: 'Name',
        cell: (a) => (
          <span className="asset-name">
            <span className="mono media-name">{a.name}</span>
            <CopyButton text={a.name} name={`Copy ${a.name}`} />
          </span>
        ),
        sort: byName,
      },
      { key: 'kind', header: 'Kind', cell: (a) => KIND_WORD[a.kind], sort: (a, b) => a.kind.localeCompare(b.kind) },
      { key: 'type', header: 'Type', cell: (a) => <span className="mono">{a.type}</span> },
      {
        key: 'size',
        header: 'Size',
        cell: (a) => formatBytes(a.size),
        sort: (a, b) => a.size - b.size,
        numeric: true,
      },
      {
        key: 'modified',
        header: 'Modified',
        cell: (a) => formatDateTime(a.modified),
        sort: (a, b) => Date.parse(a.modified) - Date.parse(b.modified),
      },
      { key: 'used', header: 'Used by', cell: (a) => <UsedBy streams={a.used_by} /> },
    ];
    if (can.write)
      cols.push({
        key: 'actions',
        header: 'Actions',
        cell: (a) => (
          <span className="media-actions-row">
            <Button
              variant="quiet"
              className="btn--compact"
              aria-label={`Replace ${a.name}`}
              onClick={() => setUpload({ replace: a })}
            >
              Replace
            </Button>
            <Button
              variant="quiet"
              className="btn--compact"
              aria-label={`Delete ${a.name}`}
              onClick={() => setDeleting(a)}
            >
              Delete
            </Button>
          </span>
        ),
      });
    return cols;
  }, [can.write]);

  const fixed = upload?.replace?.name;
  const spec: UploadSpec = {
    title: fixed === undefined ? 'Upload an asset' : `Replace ${fixed}`,
    accept: '.png,.jpg,.jpeg,.ttf,.otf,image/png,image/jpeg,font/ttf,font/otf',
    rules: ASSET_RULES,
    nameLabel: 'Name',
    nameHint: `${NAME_RULES} A watermark names the asset by it.`,
    ...(fixed === undefined ? {} : { fixedName: fixed }),
    nameOf: suggestName,
    preview: isImageFile,
    check: (name, file) => {
      const kind = assetKind(name);
      if (kind === null) return { name: `No asset can have this name. ${NAME_RULES}` };
      if (file.size > ASSET_MAX[kind])
        return { file: `This file is ${formatBytes(file.size)}, and ${LIMIT_TEXT[kind]}. Nothing was sent.` };
      return {};
    },
    target: (name): UploadTarget => {
      const old = assets?.find((a) => a.name === name);
      return {
        path: `/api/v1/assets/${encodeURIComponent(name)}`,
        label: name,
        ...(old === undefined ? {} : { ifMatch: old.etag }),
      };
    },
    tooLarge: (name, size, fromServer) => {
      const kind = assetKind(name);
      const limit = kind === null ? 'an image is at most 1 MiB, a font at most 24 MiB' : LIMIT_TEXT[kind];
      return tooLargeText(name, size, fromServer, limit);
    },
    onUploaded: (r: ApiResult<unknown>, t) => {
      setUpload(null);
      toast(uploadSummary(r.data as AssetPut, t.ifMatch !== undefined));
      void invalidate(['assets']);
      void invalidate(['status']);
    },
    onMaybeStored: () => {
      void invalidate(['assets']);
      void invalidate(['status']);
    },
    onClose: () => setUpload(null),
  };

  const count =
    assets === undefined ? undefined : `${formatCount(assets.length)} ${assets.length === 1 ? 'asset' : 'assets'}`;
  return (
    <>
      <Card
        title="Images and fonts"
        subtitle={count}
        className="assets"
        flush
        actions={
          can.write && assets !== undefined ? (
            <Button variant="primary" icon="upload" onClick={() => setUpload({})}>
              Upload an asset
            </Button>
          ) : undefined
        }
      >
        {assets === undefined ? (
          <TableGhost heads={can.write ? [...HEADS, 'Actions'] : HEADS} label="Reading the assets…" />
        ) : (
          <DataTable
            rows={assets}
            columns={columns}
            rowKey={(a) => a.name}
            caption="Assets"
            initialSort={{ key: 'name', dir: 'ascending' }}
            empty={
              can.write
                ? 'No assets yet. Upload a watermark image or a font, then name it in a stream’s watermark.'
                : 'No assets yet.'
            }
          />
        )}
      </Card>
      {upload !== null && <UploadDialog key={fixed ?? ''} {...spec} />}
      {deleting !== null && <DeleteAsset asset={deleting} onDone={() => setDeleting(null)} />}
    </>
  );
}

/** Asks, then deletes the asset with its ETag. A refusal stays in the dialog. */
function DeleteAsset({ asset, onDone }: { asset: Asset; onDone(): void }) {
  const toast = useToast();
  const session = useSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const alive = useRef(true);
  useEffect(
    () => () => {
      alive.current = false;
    },
    [],
  );

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/v1/assets/${encodeURIComponent(asset.name)}`, { method: 'DELETE', ifMatch: asset.etag });
      toast({ text: `Deleted ${asset.name}` });
      void invalidate(['assets']);
      if (alive.current) onDone();
    } catch (err) {
      if (!alive.current) return;
      setBusy(false);
      setError(
        err instanceof ApiError && err.status === 412
          ? `${asset.name} changed since this page read it. Close this to read it again.`
          : err,
      );
    }
  };

  return (
    <ConfirmDialog
      open={session !== null}
      title={`Delete ${asset.name}?`}
      confirmLabel="Delete"
      danger
      busy={busy}
      onConfirm={() => void confirm()}
      onCancel={onDone}
    >
      <p>It leaves the assets directory. The server refuses while a stream or a template names it.</p>
      {error !== null &&
        (isInUse(error) ? (
          <InUseBanner error={error} file={asset.name} advice="Take it out of their watermarks first." />
        ) : (
          <ErrorBanner error={error} />
        ))}
    </ConfirmDialog>
  );
}

import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'wouter';
import { ApiError, type ApiResult, api } from '../../api/client';
import { invalidate, useSession, useVodDir, useVodMounts, type VodListing, type VodMounts } from '../../api/queries';
import { useCan } from '../../app/useCan';
import { Button } from '../../ui/Button';
import { Card } from '../../ui/Card';
import { ConfirmDialog } from '../../ui/ConfirmDialog';
import { CopyButton } from '../../ui/CopyButton';
import { type Column, DataTable } from '../../ui/DataTable';
import { EmptyState } from '../../ui/EmptyState';
import { ErrorBanner } from '../../ui/ErrorBanner';
import { formatBytes, formatCount, formatDateTime } from '../../ui/format';
import { Icon } from '../../ui/icons';
import { TableGhost } from '../../ui/TableGhost';
import { useToast } from '../../ui/Toasts';
import { InUseBanner, isInUse, UsedBy } from '../assets/used';
import { tooLargeText, UploadDialog, type UploadSpec, type UploadTarget } from './Upload';
import './media.css';

type Mount = VodMounts['mounts'][number];
type Entry = VodListing['entries'][number];

/** The largest VOD upload (vod.MaxFileBytes): 32 GiB. */
export const VOD_MAX = 32 * 2 ** 30;

const seg = encodeURIComponent;
const segs = (rel: string) => rel.split('/').map(seg).join('/');

/** The console's address of a mount's folder; dir is from the mount's root, '' for the root. */
export function vodHref(mount: string, dir = ''): string {
  return `/vod/${seg(mount)}${dir === '' ? '' : `/${segs(dir)}`}`;
}

/** The API path of a file of a mount; rel is from the mount's root. */
export function vodFilePath(mount: string, rel: string): string {
  return `/api/v1/vod/${seg(mount)}/files/${segs(rel)}`;
}

/** New stream, with the file as its first input (Task 13 reads ?input=). */
export function inputHref(input: string): string {
  return `/new-stream?input=${seg(input)}`;
}

/** dir and name joined by '/', from the mount's root. */
export const joinPath = (dir: string, name: string) => (dir === '' ? name : `${dir}/${name}`);

const utf8 = new TextEncoder();
// Control and invisible formatting characters: C0, DEL, C1, the line and
// paragraph separators and the bidirectional controls.
function invisible(s: string): boolean {
  for (const ch of s) {
    const c = ch.codePointAt(0) ?? 0;
    if (
      c <= 0x1f ||
      (c >= 0x7f && c <= 0x9f) ||
      c === 0x2028 ||
      c === 0x2029 ||
      c === 0x200e ||
      c === 0x200f ||
      (c >= 0x202a && c <= 0x202e) ||
      (c >= 0x2066 && c <= 0x2069)
    )
      return true;
  }
  return false;
}
const FORBIDDEN = /[%?#@=\\]/;
const VIDEO = /\.(mp4|m4v|mov|ts)$/i;

/**
 * Why rel (from the mount's root) is no VOD file's path, as the server's
 * path rule says (README, VOD library), or undefined. The server checks
 * again; this saves sending a file it would refuse.
 */
export function vodPathProblem(rel: string): string | undefined {
  if (rel.startsWith('/')) return "The path starts in this folder: drop the leading '/'.";
  const parts = rel.split('/');
  if (parts.some((p) => p === '')) return "A path has no empty folder name ('//' or a trailing '/').";
  if (parts.some((p) => p.startsWith('.'))) return "No file or folder name may start with '.'.";
  if (FORBIDDEN.test(rel)) return 'A path may not hold %, ?, #, @, = or \\.';
  if (invisible(rel)) return 'A path may not hold control or invisible formatting characters.';
  if (utf8.encode(rel).length > 1024) return 'A path is at most 1024 bytes.';
  if (parts.some((p) => utf8.encode(p).length > 255)) return 'A file or folder name is at most 255 bytes.';
  if (parts.length > 32) return 'A path has at most 32 parts.';
  if (!VIDEO.test(rel)) return 'A VOD file ends in .mp4, .m4v, .mov or .ts.';
  return undefined;
}

/** "3 folders and 12 files", "1 file", "Empty". */
function countText(entries: Entry[]): string {
  const dirs = entries.filter((e) => e.dir).length;
  const files = entries.length - dirs;
  const part = (n: number, one: string, many: string) => `${formatCount(n)} ${n === 1 ? one : many}`;
  if (dirs > 0 && files > 0) return `${part(dirs, 'folder', 'folders')} and ${part(files, 'file', 'files')}`;
  if (dirs > 0) return part(dirs, 'folder', 'folders');
  return part(files, 'file', 'files');
}

/** A mount's state: a shape, a colour and a word (R-CN15), never colour alone; a badge like StatusLamp. */
function MountLamp({ available }: { available: boolean }) {
  return (
    <span className="lamp badge" data-tone={available ? 'program' : 'tally'}>
      <svg width={12} height={12} viewBox="0 0 12 12" aria-hidden="true" focusable="false">
        {available ? (
          <circle cx="6" cy="6" r="5" fill="currentColor" />
        ) : (
          <>
            <circle cx="6" cy="6" r="4.25" fill="none" stroke="currentColor" strokeWidth="2" />
            <path d="M4 4l4 4M8 4l-4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </>
        )}
      </svg>
      <span className="lamp-word">{available ? 'Available' : "Can't open its folder"}</span>
    </span>
  );
}

/**
 * The VOD library (R-CN13): without a mount, the mounts; with one, a
 * folder of it. Every path the page shows or builds is from the mount's
 * root, or the input form <mount>://<path>: the server never sends a
 * host path, and the page never makes one.
 */
export function VodBrowser({ mount, dir = '' }: { mount?: string; dir?: string }) {
  if (mount === undefined) return <Mounts />;
  return <Folder key={`${mount}\n${dir}`} mount={mount} dir={dir} />;
}

function NoLibrary() {
  const can = useCan();
  return (
    <div className="card">
      <EmptyState
        icon="vod"
        title="No VOD library on this server"
        action={
          can.write ? (
            <Link href="/config" className="btn btn--secondary">
              Open the config
            </Link>
          ) : undefined
        }
      >
        Add a mount under vod: in the config to play video files from the server’s disk as stream inputs.
      </EmptyState>
    </div>
  );
}

const MOUNT_HEADS = ['Mount', 'State', 'Used by'];

function Mounts() {
  const mounts = useVodMounts();
  const err = mounts.error;
  const none = err instanceof ApiError && err.status === 404;
  const columns = useMemo<Column<Mount>[]>(
    () => [
      {
        key: 'name',
        header: 'Mount',
        cell: (m) => (
          <Link href={vodHref(m.name)} className="mono">
            {m.name}
          </Link>
        ),
      },
      { key: 'state', header: 'State', cell: (m) => <MountLamp available={m.available} /> },
      { key: 'used', header: 'Used by', cell: (m) => <UsedBy streams={m.used_by} /> },
    ],
    [],
  );
  if (none) return <NoLibrary />;
  const list = mounts.data?.mounts;
  if (list !== undefined && list.length === 0) return <NoLibrary />;
  return (
    <>
      {err !== null && <ErrorBanner error={err} onRetry={() => void mounts.refetch()} />}
      {(list !== undefined || err === null) && (
        <Card
          title="Mounts"
          subtitle={
            list === undefined ? undefined : `${formatCount(list.length)} ${list.length === 1 ? 'mount' : 'mounts'}`
          }
          className="vod-mounts"
          flush
        >
          {list === undefined ? (
            <TableGhost heads={MOUNT_HEADS} label="Reading the VOD mounts…" />
          ) : (
            <DataTable
              rows={list}
              columns={columns}
              rowKey={(m) => m.name}
              caption="VOD mounts"
              empty="No VOD mounts."
            />
          )}
        </Card>
      )}
    </>
  );
}

/**
 * Where the folder is, as Tabler's breadcrumb: all mounts, the mount, then
 * each folder from its root. The last one is the page (aria-current).
 */
function Crumbs({ mount, dir }: { mount: string; dir: string }) {
  const parts = dir === '' ? [] : dir.split('/');
  const crumbs = [
    { label: `${mount}://`, href: vodHref(mount) },
    ...parts.map((p, i) => ({ label: p, href: vodHref(mount, parts.slice(0, i + 1).join('/')) })),
  ];
  return (
    <nav className="vod-crumbs" aria-label="Folder">
      <ol className="breadcrumb">
        <li className="breadcrumb-item">
          <Link href="/vod">All mounts</Link>
        </li>
        {crumbs.map((c, i) =>
          i === crumbs.length - 1 ? (
            // biome-ignore lint/suspicious/noArrayIndexKey: a path's parts are positional and can repeat.
            <li key={i} className="breadcrumb-item active mono" aria-current="page">
              {c.label}
            </li>
          ) : (
            // biome-ignore lint/suspicious/noArrayIndexKey: a path's parts are positional and can repeat.
            <li key={i} className="breadcrumb-item mono">
              <Link href={c.href}>{c.label}</Link>
            </li>
          ),
        )}
      </ol>
    </nav>
  );
}

/** The folder above dir ('' is the mount's root), from the mount's root. */
const parentOf = (dir: string) => (dir.includes('/') ? dir.slice(0, dir.lastIndexOf('/')) : '');

function Folder({ mount, dir }: { mount: string; dir: string }) {
  const can = useCan();
  const toast = useToast();
  const listing = useVodDir(mount, dir);
  const [upload, setUpload] = useState<{ replace?: Entry } | null>(null);
  const [deleting, setDeleting] = useState<Entry | null>(null);
  const entries = listing.data?.entries;
  const here = `${mount}://${dir === '' ? '' : `${dir}/`}`;

  const columns = useMemo(() => {
    const cols: Column<Entry>[] = [
      {
        key: 'name',
        header: 'Name',
        cell: (e) =>
          e.dir ? (
            <Link href={vodHref(mount, e.path)} className="media-dir mono">
              <Icon name="folder" />
              {e.name}/
            </Link>
          ) : (
            <span className="mono media-name">{e.name}</span>
          ),
      },
      { key: 'size', header: 'Size', cell: (e) => (e.dir ? '' : formatBytes(e.size)), numeric: true },
      { key: 'modified', header: 'Modified', cell: (e) => formatDateTime(e.modified) },
      { key: 'used', header: 'Used by', cell: (e) => (e.dir ? '' : <UsedBy streams={e.used_by} />) },
      {
        key: 'input',
        header: 'Input',
        cell: (e) =>
          e.dir ? (
            ''
          ) : (
            <span className="media-input">
              <span className="mono">{e.input}</span>
              <CopyButton text={e.input} label="Copy" name={`Copy ${e.input}`} />
            </span>
          ),
      },
    ];
    if (can.write)
      cols.push({
        key: 'actions',
        header: 'Actions',
        cell: (e) =>
          e.dir ? (
            ''
          ) : (
            <span className="media-actions-row">
              <Link
                href={inputHref(e.input)}
                className="btn btn-ghost-secondary btn--quiet btn--compact"
                aria-label={`Use as input: ${e.path}`}
              >
                Use as input
              </Link>
              <Button
                variant="quiet"
                className="btn--compact"
                aria-label={`Replace ${e.path}`}
                onClick={() => setUpload({ replace: e })}
              >
                Replace
              </Button>
              <Button
                variant="quiet"
                className="btn--compact"
                aria-label={`Delete ${e.path}`}
                onClick={() => setDeleting(e)}
              >
                Delete
              </Button>
            </span>
          ),
      });
    return cols;
  }, [can.write, mount]);

  const fixed = upload?.replace?.name;
  const spec: UploadSpec = {
    title: fixed === undefined ? `Upload a video to ${here}` : `Replace ${here}${fixed}`,
    accept: '.mp4,.m4v,.mov,.ts,video/mp4,video/x-m4v,video/quicktime,video/mp2t',
    rules: `An MP4, M4V, MOV or MPEG-TS (.ts) file of at most 32 GiB, whose first bytes are of its type. The page streams it from your disk: keep this tab open until it is done.`,
    nameLabel: 'Name',
    nameHint:
      "The file's name in this folder. Write folder/name.mp4 to put it in a new folder; missing folders are made.",
    ...(fixed === undefined ? {} : { fixedName: fixed }),
    nameOf: (f) => f.name,
    check: (name, file) => {
      const rel = joinPath(dir, name);
      const problem = vodPathProblem(rel);
      if (problem !== undefined) return { name: problem };
      if (entries?.some((e) => e.dir && e.path === rel)) return { name: 'A folder here has this name.' };
      if (file.size > VOD_MAX)
        return {
          file: `This file is ${formatBytes(file.size)}, and a VOD file is at most 32 GiB. Nothing was sent.`,
        };
      return {};
    },
    target: (name): UploadTarget => {
      const rel = joinPath(dir, name);
      const old = entries?.find((e) => !e.dir && e.path === rel);
      return {
        path: vodFilePath(mount, rel),
        label: `${mount}://${rel}`,
        ...(old === undefined || old.etag === '' ? {} : { ifMatch: old.etag }),
      };
    },
    tooLarge: (name, size, fromServer) => tooLargeText(name, size, fromServer, 'a VOD file is at most 32 GiB'),
    onUploaded: (_r: ApiResult<unknown>, t) => {
      setUpload(null);
      toast({ text: `${t.ifMatch === undefined ? 'Uploaded' : 'Replaced'} ${t.label}` });
      void invalidate(['vod']);
    },
    onMaybeStored: () => void invalidate(['vod']),
    onClose: () => setUpload(null),
  };

  const error = listing.error;
  const heads = ['Name', 'Size', 'Modified', 'Used by', 'Input', ...(can.write ? ['Actions'] : [])];
  const parent =
    dir === '' ? undefined : (
      <tr className="media-parent">
        <td colSpan={columns.length}>
          <Link href={vodHref(mount, parentOf(dir))} className="media-dir">
            <Icon name="parent" />
            Parent folder
          </Link>
        </td>
      </tr>
    );
  return (
    <>
      <div className="card vod-folder">
        <div className="card-header vod-folder-head">
          <Crumbs mount={mount} dir={dir} />
          <div className="card-actions vod-folder-actions">
            {entries !== undefined && (
              <span className="text-secondary vod-count">{entries.length === 0 ? 'Empty' : countText(entries)}</span>
            )}
            {can.write && entries !== undefined && (
              <Button variant="primary" icon="upload" onClick={() => setUpload({})}>
                Upload a video
              </Button>
            )}
          </div>
        </div>
        {error !== null && (
          <div className="card-body border-bottom">
            <ErrorBanner error={error} onRetry={() => void listing.refetch()} />
          </div>
        )}
        {listing.data?.truncated === true && entries !== undefined && (
          <div className="card-body border-bottom">
            <p className="text-secondary m-0">
              This folder holds more than {formatCount(entries.length)} entries; only the first{' '}
              {formatCount(entries.length)} are listed. Move files into subfolders to see the rest.
            </p>
          </div>
        )}
        {entries !== undefined ? (
          <>
            <DataTable
              rows={entries}
              columns={columns}
              rowKey={(e) => e.path}
              caption={`Folder ${here}`}
              before={parent}
              empty={
                can.write
                  ? 'This folder has no videos yet. Upload one, or copy files into the mount on the server.'
                  : 'This folder has no videos yet.'
              }
            />
            <div className="card-footer">
              <p className="text-secondary m-0">To watch a file, use it as a stream's input and open that stream.</p>
            </div>
          </>
        ) : (
          error === null && <TableGhost heads={heads} label={`Reading ${here}…`} />
        )}
      </div>
      {upload !== null && <UploadDialog key={fixed ?? ''} {...spec} />}
      {deleting !== null && <DeleteFile mount={mount} entry={deleting} onDone={() => setDeleting(null)} />}
    </>
  );
}

/** Asks, then deletes one file with its ETag. A refusal stays in the dialog. */
function DeleteFile({ mount, entry, onDone }: { mount: string; entry: Entry; onDone(): void }) {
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
      await api(vodFilePath(mount, entry.path), {
        method: 'DELETE',
        ...(entry.etag === '' ? {} : { ifMatch: entry.etag }),
      });
      toast({ text: `Deleted ${entry.input}` });
      void invalidate(['vod']);
      if (alive.current) onDone();
    } catch (err) {
      if (!alive.current) return;
      setBusy(false);
      setError(
        err instanceof ApiError && err.status === 412
          ? `${entry.input} changed since this page read it. Close this to read it again.`
          : err,
      );
    }
  };

  return (
    <ConfirmDialog
      open={session !== null}
      title={`Delete ${entry.input}?`}
      confirmLabel="Delete"
      danger
      busy={busy}
      onConfirm={() => void confirm()}
      onCancel={onDone}
    >
      <p>
        The file leaves the server’s disk. This can’t be undone. The server refuses while a stream’s input names it.
      </p>
      {error !== null &&
        (isInUse(error) ? (
          <InUseBanner error={error} file={entry.input} advice="Take it out of their inputs first." />
        ) : (
          <ErrorBanner error={error} />
        ))}
    </ConfirmDialog>
  );
}

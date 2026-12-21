import type { ConfigStatus, Status, Webhooks } from '../../api/queries';
import type { components } from '../../api/schema';
import { redactText } from '../../lib/redact';
import type { MetricFamily } from '../metrics/parse';

export type WebhooksStatus = Webhooks;
type StatusPush = components['schemas']['StatusPush'];

/**
 * One line of the dashboard's "Needs attention" (R-CN15). text says what is
 * wrong on its own; href is the page that shows more; since is when it
 * began, when the server says. A stream line also carries its state, for
 * its tally lamp.
 */
export interface Attention {
  kind: 'stream' | 'push' | 'load' | 'policy' | 'stale' | 'restart' | 'cert' | 'webhook';
  text: string;
  href?: string;
  since?: string;
  state?: 'no_input' | 'backoff';
}

/** A certificate this close to its end, or closer, needs attention. */
export const CERT_WARN_DAYS = 14;
/** How many restart keys a line names before it counts the rest. */
const RESTART_NAMED = 5;
const DAY_MS = 86_400_000;
/** Contract G's policy refusals, by policy and reason; it never resets while a code is in force. */
const POLICY_REFUSED = 'openstreamer_policy_refused_total';

/**
 * The severity tiers, most severe first. A stream with no input is off
 * air; an expired certificate refuses every TLS client; backoff is still
 * trying; then what can't run, what isn't delivered, what blocks an edit,
 * what will expire, and what waits for a restart.
 */
const TIER = {
  noInput: 0,
  certExpired: 1,
  backoff: 2,
  load: 3,
  push: 4,
  stale: 5,
  cert: 6,
  webhook: 7,
  restart: 8,
} as const;

const pad = (n: number) => String(n).padStart(2, '0');
const day = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const streamHref = (name: string) => `/streams/${encodeURIComponent(name)}`;
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function withSince(a: Attention, since: string | null | undefined): Attention {
  if (since !== null && since !== undefined && since !== '') a.since = since;
  return a;
}

function streamItems(st: Status, out: [number, Attention][]) {
  if (st.state === 'no_input' || st.state === 'backoff') {
    // An error older than the running generation is not why it is down now:
    // the line then gives no error and counts from the generation's start.
    const stale =
      st.last_error_at !== undefined && st.since !== null && Date.parse(st.last_error_at) < Date.parse(st.since);
    const err = !stale && st.last_error !== undefined && st.last_error !== '' ? `: ${redactText(st.last_error)}` : '';
    const a: Attention = { kind: 'stream', state: st.state, text: `${st.name}${err}`, href: streamHref(st.name) };
    const since = stale ? st.since : (st.last_error_at ?? st.since);
    out.push([st.state === 'no_input' ? TIER.noInput : TIER.backoff, withSince(a, since)]);
  }
  for (const p of st.pushes ?? []) {
    if (!pushFailing(p)) continue;
    const err = p.last_error !== undefined && p.last_error !== '' ? `: ${redactText(p.last_error)}` : '';
    // A backoff with no failure is the pusher holding back a republish after repeated codec changes.
    const what =
      p.failures > 0
        ? `is failing (${plural(p.failures, 'failure', 'failures')})`
        : 'is waiting after repeated codec changes';
    out.push([
      TIER.push,
      {
        kind: 'push',
        text: `${st.name}: the push to ${redactText(p.target)} ${what}${err}`,
        href: streamHref(st.name),
      },
    ]);
  }
}

/**
 * Whether a push needs attention now, by the pusher's states (rtmppush.go:
 * idle, waiting, connecting, publishing, backoff, stopped). failures only
 * grows, so it alone says nothing about now.
 * - backoff: waiting after a failure, or, with no failure, a republish
 *   held back after repeated codec changes (3 in 60 s); either way it isn't
 *   sending.
 * - connecting with a failure behind it: retrying, whether or not it once
 *   connected. A dial to a dark target can take seconds, so dropping these
 *   would make a failing push blink in and out between polls. The cost is a
 *   rare republish after a codec change caught mid-handshake.
 * - waiting and stopped follow the stream's generation, which the stream's
 *   own line reports.
 */
export function pushFailing(p: StatusPush): boolean {
  if (p.state === 'backoff') return true;
  return p.state === 'connecting' && p.failures > 0;
}

function configItems(c: ConfigStatus, now: Date, out: [number, Attention][]) {
  for (const e of c.load_errors) {
    out.push([TIER.load, { kind: 'load', text: `Not loaded: ${redactText(e)}`, href: '/config' }]);
  }
  if (c.last_reload_error !== undefined && c.last_reload_error !== '') {
    const a: Attention = {
      kind: 'load',
      text: `The last reload failed: ${redactText(c.last_reload_error)}`,
      href: '/config',
    };
    out.push([TIER.load, withSince(a, c.last_reload_at)]);
  }
  if (c.stale) {
    out.push([
      TIER.stale,
      { kind: 'stale', text: 'The config file changed on disk: reload it before the next edit.', href: '/config' },
    ]);
  }
  if (c.restart_required.length > 0) {
    const named = c.restart_required.slice(0, RESTART_NAMED).join(', ');
    const rest = c.restart_required.length - RESTART_NAMED;
    out.push([
      TIER.restart,
      {
        kind: 'restart',
        text: `Restart the server to apply: ${named}${rest > 0 ? ` and ${rest} more` : ''}`,
        href: '/config',
      },
    ]);
  }
  const cert = c.certificate;
  if (cert !== undefined) {
    const end = new Date(cert.not_after);
    const left = end.getTime() - now.getTime();
    if (left <= 0) {
      out.push([TIER.certExpired, { kind: 'cert', text: `The TLS certificate expired ${day(end)}` }]);
    } else if (left <= CERT_WARN_DAYS * DAY_MS) {
      out.push([TIER.cert, { kind: 'cert', text: `The TLS certificate expires ${day(end)}` }]);
    }
    if (cert.last_error !== undefined && cert.last_error !== '') {
      out.push([
        TIER.cert,
        { kind: 'cert', text: `The TLS certificate failed to reload: ${redactText(cert.last_error)}` },
      ]);
    }
  }
}

function webhookItems(w: WebhooksStatus, out: [number, Attention][]) {
  for (const t of w.targets) {
    if (t.disabled || t.last_error_at === undefined) continue;
    // Failing: its latest attempt failed, so no delivery has ended since.
    if (t.last_delivered_at !== undefined && Date.parse(t.last_delivered_at) >= Date.parse(t.last_error_at)) continue;
    const err = t.last_error !== undefined && t.last_error !== '' ? `: ${redactText(t.last_error)}` : '';
    out.push([
      TIER.webhook,
      { kind: 'webhook', text: `Webhook ${t.name} is failing${err}`, href: '/webhooks', since: t.last_error_at },
    ]);
  }
}

/** Each policy's geoip_unavailable refusals (geoipRefusals) in the last two /metrics reads: now, and the one before (null on the first read). */
export interface GeoipReads {
  now: ReadonlyMap<string, number>;
  before: ReadonlyMap<string, number> | null;
}

/** Each policy's geoip_unavailable refusals in one read, by its code. */
export function geoipRefusals(families: readonly MetricFamily[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const s of families.find((f) => f.name === POLICY_REFUSED)?.samples ?? []) {
    const code = s.labels.policy;
    if (code === undefined || s.labels.reason !== 'geoip_unavailable' || !Number.isFinite(s.value)) continue;
    out.set(code, (out.get(code) ?? 0) + s.value);
  }
  return out;
}

/**
 * A line per policy whose geoip_unavailable count grew between the two
 * reads: it names countries, and no GeoIP database is in force, so it
 * refuses every play. The counter never resets while a code is in force,
 * so the line shows only while it grows. A code new since the read before
 * counts from 0; a count that went back (a server restart) says nothing.
 */
function policyItems(m: GeoipReads, out: [number, Attention][]) {
  if (m.before === null) return;
  for (const [code, n] of m.now) {
    const grew = n - (m.before.get(code) ?? 0);
    if (!(grew > 0)) continue;
    out.push([
      TIER.load,
      {
        kind: 'policy',
        text: `Playback policy ${redactText(code)} refused ${plural(grew, 'play', 'plays')} since the last read: no GeoIP database is in force (sessions.geoip_db).`,
        href: `/policies/${encodeURIComponent(code)}`,
      },
    ]);
  }
}

/**
 * What needs an operator, most severe first (R-CN15): streams with no
 * input or in backoff, failing pushes, entries that did not load and a
 * failed reload, a playback policy refusing plays for want of a GeoIP
 * database (metrics: the last two /metrics reads; null while they fail), a stale config file, a
 * certificate within CERT_WARN_DAYS of its end (or past it, or failing to
 * reload), failing webhook targets, and keys waiting for a restart. Within a tier the
 * order is the input's (statuses come sorted by name). Every server text
 * is redacted again (R-CN9).
 */
export function attention(s: {
  statuses: Status[];
  config: ConfigStatus;
  webhooks: WebhooksStatus;
  now: Date;
  metrics?: GeoipReads | null;
}): Attention[] {
  const out: [number, Attention][] = [];
  for (const st of s.statuses) streamItems(st, out);
  configItems(s.config, s.now, out);
  if (s.metrics !== undefined && s.metrics !== null) policyItems(s.metrics, out);
  webhookItems(s.webhooks, out);
  // Array.prototype.sort is stable, so each tier keeps the input's order.
  return out.sort((a, b) => a[0] - b[0]).map(([, a]) => a);
}

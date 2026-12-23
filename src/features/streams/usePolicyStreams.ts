import { useMemo } from 'react';
import type { Policy } from '../../api/contract';
import { usePolicies, usePolicyUsers, useV201 } from '../../api/queries';
import type { StreamRow } from './rows';

/** Every stream and template that a playback policy names, with that policy. */
export interface PolicyStreams {
  streams: ReadonlyMap<string, Policy>;
  templates: ReadonlyMap<string, Policy>;
}

/** The most policies whose status the grid reads; above it, who names what is unknown. */
export const MAX_POLICIES = 20;

const NONE: PolicyStreams = { streams: new Map(), templates: new Map() };
const NO_POLICIES: readonly Policy[] = [];

/**
 * Which playback policy each stream and template is under, for the grid's
 * previews: the list of policies, then each one's status route, which
 * names its streams and templates, all read live. Null while a read is
 * missing or with more than MAX_POLICIES, meaning unknown; empty maps on a
 * server without policies (the older-server rule).
 */
export function usePolicyStreams(): PolicyStreams | null {
  const v201 = useV201();
  const list = usePolicies({ live: true, enabled: v201 }).data?.policies;
  const known = v201 && list !== undefined && list.length <= MAX_POLICIES;
  const policies = known ? list : NO_POLICIES;
  const users = usePolicyUsers(policies.map((p) => p.code));
  return useMemo(() => {
    if (!v201) return NONE;
    if (!known || users === null) return null;
    const streams = new Map<string, Policy>();
    const templates = new Map<string, Policy>();
    const byCode = new Map(policies.map((p) => [p.code, p]));
    for (const u of users) {
      const p = byCode.get(u.code);
      if (p === undefined) continue;
      for (const s of u.streams) streams.set(s, p);
      for (const t of u.templates) templates.set(t, p);
    }
    return { streams, templates };
  }, [v201, known, policies, users]);
}

/**
 * The policy r is under, or undefined. A status lists every stream whose
 * resolved document names the policy, its template's included, so a
 * configured row it leaves out has none (playback_policy "" turns its
 * template's off). Only a runtime row falls back to its template's: it may
 * have started since the read.
 */
export function policyOfRow(ps: PolicyStreams, r: StreamRow): Policy | undefined {
  const own = ps.streams.get(r.name);
  if (own !== undefined || r.kind !== 'runtime' || r.template === undefined) return own;
  return ps.templates.get(r.template);
}

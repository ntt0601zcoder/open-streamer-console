/**
 * The Prometheus text format 0.0.4, as the server writes it
 * (internal/metrics): # HELP and # TYPE before each family's samples,
 * name{label="value",…} value. It is read leniently: a line it cannot read
 * is skipped, a sample with no HELP or TYPE gets a family of its own with
 * type "untyped", and a histogram's or summary's _bucket, _sum and _count
 * samples join their family.
 */

export interface MetricSample {
  labels: Record<string, string>;
  value: number;
}

export interface MetricFamily {
  name: string;
  help: string;
  type: string;
  samples: MetricSample[];
}

const SUFFIXES = ['_bucket', '_sum', '_count'];

/** HELP text escapes \\ and \n; a label value also \". */
function unescapeText(s: string): string {
  return s.replace(/\\(.)/g, (_, c: string) => (c === 'n' ? '\n' : c));
}

function parseValue(s: string): number | null {
  switch (s) {
    case 'NaN':
      return Number.NaN;
    case '+Inf':
    case 'Inf':
      return Number.POSITIVE_INFINITY;
    case '-Inf':
      return Number.NEGATIVE_INFINITY;
  }
  if (!/^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(s)) return null;
  return Number(s);
}

/** name{labels} value [timestamp] → its parts, or null. */
function parseSample(line: string): { name: string; labels: Record<string, string>; value: number } | null {
  const m = /^([a-zA-Z_:][a-zA-Z0-9_:]*)/.exec(line);
  if (m === null) return null;
  const name = m[1] as string;
  let rest = line.slice(name.length);
  const labels: Record<string, string> = {};
  if (rest.startsWith('{')) {
    rest = rest.slice(1);
    for (;;) {
      rest = rest.replace(/^[\s,]+/, '');
      if (rest.startsWith('}')) {
        rest = rest.slice(1);
        break;
      }
      const l = /^([a-zA-Z_][a-zA-Z0-9_]*)\s*=\s*"((?:[^"\\]|\\.)*)"/.exec(rest);
      if (l === null) return null;
      labels[l[1] as string] = unescapeText(l[2] as string);
      rest = rest.slice(l[0].length);
    }
  }
  const parts = rest.trim().split(/\s+/);
  const value = parts[0] === undefined ? null : parseValue(parts[0]);
  if (value === null) return null;
  return { name, labels, value };
}

export function parseMetrics(text: string): MetricFamily[] {
  const out: MetricFamily[] = [];
  const byName = new Map<string, MetricFamily>();
  const family = (name: string): MetricFamily => {
    let f = byName.get(name);
    if (f === undefined) {
      f = { name, help: '', type: 'untyped', samples: [] };
      byName.set(name, f);
      out.push(f);
    }
    return f;
  };

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === '') continue;
    if (line.startsWith('#')) {
      const m = /^#\s*(HELP|TYPE)\s+([a-zA-Z_:][a-zA-Z0-9_:]*)\s?(.*)$/.exec(line);
      if (m === null) continue;
      const f = family(m[2] as string);
      if (m[1] === 'HELP') f.help = unescapeText(m[3] ?? '');
      else f.type = (m[3] ?? '').trim() || 'untyped';
      continue;
    }
    const s = parseSample(line);
    if (s === null) continue;
    let f = byName.get(s.name);
    if (f === undefined) {
      const suffix = SUFFIXES.find((x) => s.name.endsWith(x));
      const base = suffix === undefined ? undefined : byName.get(s.name.slice(0, -suffix.length));
      f = base !== undefined && (base.type === 'histogram' || base.type === 'summary') ? base : family(s.name);
    }
    f.samples.push(
      f.name === s.name
        ? { labels: s.labels, value: s.value }
        : { labels: { ...s.labels, __name__: s.name }, value: s.value },
    );
  }
  return out;
}

/** The families whose name starts with prefix (all when it is empty). */
export function filterByPrefix(families: MetricFamily[], prefix: string): MetricFamily[] {
  const p = prefix.trim();
  return p === '' ? families : families.filter((f) => f.name.startsWith(p));
}

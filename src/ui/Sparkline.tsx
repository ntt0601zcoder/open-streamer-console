export type SparkTone = 'primary' | 'green' | 'azure' | 'orange';

const W = 120;
const H = 40;

const n2 = (v: number) => String(Math.round(v * 100) / 100);

/**
 * A sparkline's paths in a w×h box: the points scaled from their min (y = h)
 * to their max (y = 0), evenly spaced from x 0 to w. A flat series is drawn
 * at h/2, a single point as a flat line across, and no point as nothing.
 */
export function sparkPath(points: readonly number[], w: number, h: number): { line: string; area: string } {
  if (points.length === 0) return { line: '', area: '' };
  const pts = points.length === 1 ? [points[0] as number, points[0] as number] : points;
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (const p of pts) {
    if (p < min) min = p;
    if (p > max) max = p;
  }
  const span = max - min;
  const step = w / (pts.length - 1);
  const line = pts
    .map((p, i) => {
      const y = span === 0 || !Number.isFinite(span) ? h / 2 : h - ((p - min) / span) * h;
      return `${i === 0 ? 'M' : 'L'}${n2(i * step)},${n2(y)}`;
    })
    .join('');
  return { line, area: `${line}L${n2(w)},${n2(h)}L0,${n2(h)}Z` };
}

/**
 * A plain-SVG sparkline (no chart library): the line in the tone over a
 * 12 % fill of it. It stretches to its box (preserveAspectRatio none) and
 * keeps a 2 px stroke at any width. It is an image named by label, which
 * says what it draws and over how many reads.
 */
export function Sparkline({
  points,
  label,
  tone = 'primary',
}: {
  points: readonly number[];
  label: string;
  tone?: SparkTone;
}) {
  const { line, area } = sparkPath(points, W, H);
  const colour = `var(--tblr-${tone})`;
  return (
    <svg
      className="sparkline"
      role="img"
      aria-label={label}
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="none"
      focusable="false"
    >
      <path className="sparkline-area" d={area} fill={colour} fillOpacity={0.12} stroke="none" />
      <path
        className="sparkline-line"
        d={line}
        fill="none"
        stroke={colour}
        strokeWidth={2}
        strokeLinejoin="round"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

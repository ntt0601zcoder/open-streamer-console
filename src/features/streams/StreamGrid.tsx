import { type FocusEvent, type JSX, memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'wouter';
import { useSession } from '../../api/queries';
import { useCan } from '../../app/useCan';
import { readPrefs } from '../../lib/prefs';
import { Icon } from '../../ui/icons';
import { StatusLamp } from '../../ui/StatusLamp';
import { useMediaQuery } from '../../ui/useMediaQuery';
import { useNow } from '../../ui/useNow';
import type { PlayType } from '../play/choose';
import { detectSupport } from '../play/choose';
import { mediaHost } from '../play/urls';
import { CardPreview } from './CardPreview';
import { codecText } from './config/values';
import { HealthBadge } from './HealthBadge';
import { LastError } from './LastError';
import { CAN_HOVER, isProtected, type PreviewMode, previewMode, previewSource, REDUCED_MOTION } from './preview';
import { RecChip } from './RecChip';
import { RowThumb } from './RowThumb';
import { OUTPUT_LABEL, type StreamRow } from './rows';
import { sameRow } from './same';

/** How long the pointer rests on a card before it plays: a pass across the grid starts nothing. */
export const HOVER_MS = 250;

type Source = { type: PlayType; url: string } | null;

interface CardProps {
  r: StreamRow;
  src: Source;
  mode: PreviewMode;
  active: boolean;
  canEdit: boolean;
  /** A minute tick: the card redraws its relative times then. */
  now: number;
  onStart(name: string): void;
  onStop(name: string): void;
}

const sameSrc = (a: Source, b: Source) => a === b || (a !== null && b !== null && a.type === b.type && a.url === b.url);

/**
 * One card: the thumbnail (and the live preview over it), the name and
 * template, the lamp with Exhausted or Degraded, the last error, the
 * protocol, REC and track chips, and Open, Edit and Preview. A refresh
 * with the same values keeps its elements (sameRow).
 */
const StreamCard = memo(
  function StreamCard({ r, src, mode, active, canEdit, onStart, onStop }: CardProps) {
    const at = new Date();
    const ref = useRef<HTMLLIElement | null>(null);
    const [hover, setHover] = useState(false);
    const [focus, setFocus] = useState(false);
    const [onScreen, setOnScreen] = useState(true);
    const playable = src !== null;
    const name = r.name;
    const href = `/streams/${encodeURIComponent(name)}`;

    useEffect(() => {
      const el = ref.current;
      if (el === null || typeof IntersectionObserver === 'undefined') return;
      const io = new IntersectionObserver((entries) => {
        for (const e of entries) if (e.target === el) setOnScreen(e.isIntersecting);
      });
      io.observe(el);
      return () => io.disconnect();
    }, []);

    // Hover mode: the card plays while pointed at (after HOVER_MS) or focused, on screen.
    const want = mode === 'hover' && playable && onScreen && (hover || focus);
    const delay = focus ? 0 : HOVER_MS;
    useEffect(() => {
      if (mode !== 'hover') return;
      if (!want) {
        onStop(name);
        return;
      }
      const t = setTimeout(() => onStart(name), delay);
      return () => clearTimeout(t);
    }, [mode, want, delay, name, onStart, onStop]);

    // Either mode: a card scrolled away, or no longer playable (stopped, now protected), stops.
    useEffect(() => {
      if (active && (!onScreen || !playable)) onStop(name);
    }, [active, onScreen, playable, name, onStop]);

    const onBlur = (e: FocusEvent<HTMLLIElement>) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocus(false);
    };
    const tracks = r.status?.tracks ?? [];
    const locked = isProtected(r);

    return (
      <li
        ref={ref}
        className="card stream-card"
        data-name={name}
        data-previewing={active && playable ? '' : undefined}
        onMouseEnter={() => setHover(true)}
        onMouseLeave={() => setHover(false)}
        onFocus={() => setFocus(true)}
        onBlur={onBlur}
      >
        <div className="stream-card-media">
          <RowThumb name={name} size="card" />
          {active && src !== null && <CardPreview src={src} label={`Live preview of ${name}`} />}
        </div>
        <div className="card-body stream-card-body">
          <div className="stream-card-title">
            <Link href={href} className="mono st-link stream-card-name">
              {name}
            </Link>
            {r.kind === 'runtime' && <span className="badge">Runtime</span>}
          </div>
          {r.template !== undefined && <div className="st-sub text-secondary mono">{r.template}</div>}
          <div className="st-lamps stream-card-state">
            <StatusLamp state={r.state} />
            {r.health !== undefined && <HealthBadge health={r.health} />}
          </div>
          {r.status !== undefined && <LastError status={r.status} now={at} compact />}
          {(r.outputs.length > 0 || r.recording === true || locked || tracks.length > 0) && (
            <div className="st-chips stream-card-chips">
              {r.outputs.map((o) => (
                <span key={o} className="badge os-chip">
                  {OUTPUT_LABEL[o]}
                </span>
              ))}
              {r.recording === true && <RecChip />}
              {locked && (
                <span className="badge os-chip">
                  <Icon name="lock" />
                  Needs a token
                </span>
              )}
              {tracks.map((t) => (
                <span key={`t${t.track}`} className="badge os-chip text-secondary">
                  <Icon name={t.kind === 'video' ? 'video' : 'volume'} />
                  {codecText(t.codec)}
                </span>
              ))}
            </div>
          )}
        </div>
        <div className="card-footer stream-card-actions">
          <Link href={href} className="btn btn-sm" aria-label={`Open ${name}`}>
            Open
          </Link>
          {canEdit && r.kind === 'configured' && (
            <Link href={`${href}/edit`} className="btn btn-sm" aria-label={`Edit ${name}`}>
              Edit
            </Link>
          )}
          {mode === 'button' && playable && (
            <button
              type="button"
              className="btn btn-sm stream-card-preview"
              aria-pressed={active}
              aria-label={`Preview ${name}`}
              onClick={() => (active ? onStop(name) : onStart(name))}
            >
              <Icon name={active ? 'pause' : 'play'} />
              Preview
            </button>
          )}
        </div>
      </li>
    );
  },
  (a, b) =>
    a.now === b.now &&
    a.mode === b.mode &&
    a.active === b.active &&
    a.canEdit === b.canEdit &&
    a.onStart === b.onStart &&
    a.onStop === b.onStop &&
    sameSrc(a.src, b.src) &&
    sameRow(a.r, b.r),
);

/**
 * The Streams grid (2026-12-20; v1 inventory item 4): the filtered streams
 * as cards, one column on a phone and more as the window widens, so a wide
 * screen gains columns rather than stretching cards.
 *
 * An open stream that is running plays live, muted, in its card (at most
 * one card at a time): while pointed at or focused when Autoplay previews
 * is on, the pointer hovers and no reduced motion is asked for (hover
 * mode); else only after its Preview button is pressed, which is how a
 * touch screen previews: a tap on Preview, never on the card, so a tap on
 * the name still opens the stream. A protected stream never plays here
 * and never mints a token. A preview stops when the pointer or focus
 * leaves, the card scrolls out of view, or the tab is hidden.
 */
export function StreamGrid({ rows }: { rows: StreamRow[] }): JSX.Element {
  const can = useCan();
  const session = useSession();
  const canHover = useMediaQuery(CAN_HOVER);
  const reducedMotion = useMediaQuery(REDUCED_MOTION);
  const mode = previewMode({ autoplay: readPrefs().autoplay, canHover, reducedMotion });
  const support = useMemo(detectSupport, []);
  const now = useNow(60_000);
  const [previewing, setPreviewing] = useState<string | null>(null);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState !== 'visible') setPreviewing(null);
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  const onStart = useCallback((name: string) => setPreviewing(name), []);
  const onStop = useCallback((name: string) => setPreviewing((p) => (p === name ? null : p)), []);
  const where =
    session === null
      ? null
      : {
          host: mediaHost(session.server),
          endpoints: session.endpoints,
          pageHttps: location.protocol === 'https:',
          support,
        };

  return (
    <ul className="stream-grid" aria-label="Streams">
      {rows.map((r) => (
        <StreamCard
          key={r.name}
          r={r}
          src={where === null ? null : previewSource(r, where)}
          mode={mode}
          active={previewing === r.name}
          canEdit={can.write}
          now={now}
          onStart={onStart}
          onStop={onStop}
        />
      ))}
    </ul>
  );
}

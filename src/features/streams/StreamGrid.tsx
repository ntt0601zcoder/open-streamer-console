import {
  type FocusEvent,
  type JSX,
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { Link } from 'wouter';
import { usePolicies, useSession } from '../../api/queries';
import { useCan } from '../../app/useCan';
import { readPrefs, subscribePrefs } from '../../lib/prefs';
import { formatCount } from '../../ui/format';
import { Icon } from '../../ui/icons';
import { StatusLamp } from '../../ui/StatusLamp';
import { useAnnounce } from '../../ui/Toasts';
import { useMediaQuery } from '../../ui/useMediaQuery';
import { useNow } from '../../ui/useNow';
import { detectSupport } from '../play/choose';
import { mediaHost } from '../play/urls';
import { CardPreview } from './CardPreview';
import { codecText } from './config/values';
import { HealthBadge } from './HealthBadge';
import { LastError } from './LastError';
import { StreamTitle, TAGS_SHOWN, TagChips } from './labels';
import {
  CAN_HOVER,
  isProtected,
  type PreviewMode,
  type PreviewSource,
  previewMode,
  previewSource,
  REDUCED_MOTION,
} from './preview';
import { RecChip } from './RecChip';
import { RowThumb } from './RowThumb';
import { OUTPUT_LABEL, type StreamRow } from './rows';
import { IngestRate, LadderChip, QualityChip, TitledChip } from './StatChips';
import { sameRow } from './same';
import { ladderOf } from './stats';
import { usePolicyStreams } from './usePolicyStreams';

/** How long the pointer rests on a card before it plays: a pass across the grid starts nothing. */
export const HOVER_MS = 250;
/**
 * How long keyboard focus rests on one element of a card before it plays.
 * Each move of focus restarts the wait, so a Tab pass across the grid
 * opens no viewer session (an HLS or DASH one would last until the
 * server's idle timeout).
 */
export const FOCUS_MS = 600;

/** Watches el on the grid's one IntersectionObserver; returns the unwatch. */
type Observe = (el: Element, onScreen: (on: boolean) => void) => () => void;

interface CardProps {
  r: StreamRow;
  src: PreviewSource;
  mode: PreviewMode;
  active: boolean;
  /** Whether the tab is visible: a hidden tab plays nothing, and a card still pointed at plays again on return. */
  visible: boolean;
  canEdit: boolean;
  /** A minute tick: the card redraws its relative times then. */
  now: number;
  onStart(name: string): void;
  onStop(name: string): void;
  observe: Observe;
}

/** Whether two sources draw the same: both play the same URL, or both skip for the same reason. */
function sameSrc(a: PreviewSource, b: PreviewSource): boolean {
  if (a === b) return true;
  if (a === null || b === null) return false;
  if ('skip' in a || 'skip' in b) return 'skip' in a && 'skip' in b && a.skip === b.skip && a.title === b.title;
  return a.type === b.type && a.url === b.url;
}

/**
 * One card: the thumbnail (and the live preview over it), the title with
 * the name, the template and the tags, the lamp with Exhausted or Degraded, the active input's rate
 * (a v2.0.1 server), the last error, the protocol, REC, quality, ladder
 * and track chips, and Open, Edit and Preview. A refresh
 * with the same values keeps its elements (sameRow).
 */
const StreamCard = memo(
  function StreamCard({ r, src, mode, active, visible, canEdit, onStart, onStop, observe }: CardProps) {
    const at = new Date();
    const ref = useRef<HTMLLIElement | null>(null);
    const announce = useAnnounce();
    const [hover, setHover] = useState(false);
    const [focus, setFocus] = useState(false);
    // Counts focus moves into and within the card: each one restarts FOCUS_MS.
    const [moves, setMoves] = useState(0);
    // Whether focus in the card came from a press (true) or the keyboard. pressed marks a pointerdown
    // whose focus has not come yet: the focus that follows it (same task) is the press's, any other is not.
    const pointerFocus = useRef(false);
    const pressed = useRef(false);
    const [onScreen, setOnScreen] = useState(true);
    const play = src !== null && !('skip' in src) ? src : null;
    const skip = src !== null && 'skip' in src ? src : null;
    const playable = play !== null;
    const name = r.name;
    const href = `/streams/${encodeURIComponent(name)}`;

    useEffect(() => {
      const el = ref.current;
      if (el === null) return;
      return observe(el, setOnScreen);
    }, [observe]);

    // Hover mode: the card plays while pointed at (after HOVER_MS) or while focus rests in it
    // (FOCUS_MS on one element), on screen, in a visible tab.
    const want = mode === 'hover' && playable && onScreen && visible && (hover || focus);
    const delay = hover ? HOVER_MS : FOCUS_MS;
    const restart = hover ? 0 : moves;
    // biome-ignore lint/correctness/useExhaustiveDependencies: restart is a dependency on purpose, so each focus move restarts the wait.
    useEffect(() => {
      if (mode !== 'hover') return;
      if (!want) {
        onStop(name);
        return;
      }
      const t = setTimeout(() => onStart(name), delay);
      return () => clearTimeout(t);
    }, [mode, want, delay, restart, name, onStart, onStop]);

    // Either mode: a card scrolled away, or no longer playable (stopped, now protected), stops.
    useEffect(() => {
      if (active && (!onScreen || !playable)) onStop(name);
    }, [active, onScreen, playable, name, onStop]);

    const onBlur = (e: FocusEvent<HTMLLIElement>) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocus(false);
    };
    const onFail = useCallback(() => announce(`Couldn't play the preview of ${name}`), [announce, name]);
    const tracks = r.status?.tracks ?? [];
    const locked = isProtected(r) || skip?.skip === 'token';

    return (
      <li
        ref={ref}
        className="card stream-card"
        data-name={name}
        data-previewing={active && playable ? '' : undefined}
        onMouseEnter={() => setHover(true)}
        // And any move over it: a card that slid under a resting pointer (the card there before
        // was filtered out or deleted) may get no mouseenter, depending on how the browser
        // reports the next move; a move within the card is what says it is pointed at.
        onMouseOver={() => setHover(true)}
        // The pointer leaving stops a preview that a click focused; keyboard focus keeps its own.
        onMouseLeave={() => {
          setHover(false);
          if (pointerFocus.current) setFocus(false);
        }}
        onPointerDown={() => {
          pointerFocus.current = true;
          pressed.current = true;
          // A press that moves no focus (on the picture, or on what already has it) is not left pending.
          setTimeout(() => {
            pressed.current = false;
          }, 0);
        }}
        onFocus={() => {
          pointerFocus.current = pressed.current;
          pressed.current = false;
          setFocus(true);
          setMoves((n) => n + 1);
        }}
        onBlur={onBlur}
      >
        <div className="stream-card-media">
          <RowThumb name={name} size="card" />
          {active && play !== null && <CardPreview src={play} label={`Live preview of ${name}`} onFail={onFail} />}
        </div>
        <div className="card-body stream-card-body">
          <div className="stream-card-title">
            <Link
              href={href}
              className={r.title === undefined ? 'mono st-link stream-card-name' : 'st-link stream-card-name'}
            >
              <StreamTitle name={name} title={r.title} />
            </Link>
            {r.kind === 'runtime' && <span className="badge">Runtime</span>}
          </div>
          {r.template !== undefined && <div className="st-sub text-secondary mono">{r.template}</div>}
          <TagChips tags={r.tags} max={TAGS_SHOWN} />
          <div className="stream-card-state">
            <span className="st-lamps">
              <StatusLamp state={r.state} />
              {r.health !== undefined && <HealthBadge health={r.health} />}
            </span>
            <span className="stream-card-viewers text-secondary">
              <Icon name="users" size={14} />
              {`${formatCount(r.viewers)} ${r.viewers === 1 ? 'viewer' : 'viewers'}`}
            </span>
          </div>
          <IngestRate status={r.status} measuring={r.measuring} />
          {r.status !== undefined && <LastError status={r.status} now={at} compact />}
          {(r.outputs.length > 0 ||
            r.recording === true ||
            locked ||
            skip !== null ||
            tracks.length > 0 ||
            ladderOf(r.status).length > 0) && (
            <div className="st-chips stream-card-chips">
              {r.outputs.map((o) => (
                <span key={o} className="badge os-chip">
                  {OUTPUT_LABEL[o]}
                </span>
              ))}
              {r.recording === true && <RecChip />}
              <QualityChip status={r.status} />
              <LadderChip status={r.status} />
              {locked && (
                <span className="badge os-chip">
                  <Icon name="lock" />
                  Needs a token
                </span>
              )}
              {skip?.title !== undefined && (
                <TitledChip title={skip.title}>
                  <Icon name={skip.skip === 'policy' ? 'policy' : 'info'} />
                  {skip.skip === 'policy' ? 'No preview: policy' : "Can't play here"}
                </TitledChip>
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
    a.visible === b.visible &&
    a.canEdit === b.canEdit &&
    a.observe === b.observe &&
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
 * one card at a time): while pointed at (HOVER_MS) or while keyboard focus
 * rests in it (FOCUS_MS) when Autoplay previews is on (read live from the
 * prefs), the pointer hovers and no reduced motion is asked for (hover
 * mode); else only after its Preview button is pressed, which is how a
 * touch screen previews: a tap on Preview, never on the card, so a tap on
 * the name still opens the stream. A protected stream never plays here
 * and never mints a token, and neither does one under a playback policy
 * (previewSource) or with codecs this browser cannot decode, whose card
 * says so. A preview stops when focus leaves, when the
 * pointer leaves (unless keyboard focus rests in the card: a click's focus
 * goes with the pointer), when the card scrolls out of view (one
 * IntersectionObserver for the grid), or when the tab is hidden; a card
 * still pointed at plays again when the tab is shown. A failed preview is
 * said through the polite region.
 */
export function StreamGrid({ rows }: { rows: StreamRow[] }): JSX.Element {
  const can = useCan();
  const session = useSession();
  const canHover = useMediaQuery(CAN_HOVER);
  const reducedMotion = useMediaQuery(REDUCED_MOTION);
  // Settings' switch applies at once, as does one in another tab.
  const autoplay = useSyncExternalStore(subscribePrefs, () => readPrefs().autoplay);
  const mode = previewMode({ autoplay, canHover, reducedMotion });
  const support = useMemo(detectSupport, []);
  const now = useNow(60_000);
  const [previewing, setPreviewing] = useState<string | null>(null);
  const [visible, setVisible] = useState(() => document.visibilityState === 'visible');

  useEffect(() => {
    const onVisibility = () => {
      const v = document.visibilityState === 'visible';
      setVisible(v);
      if (!v) setPreviewing(null);
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  // One IntersectionObserver for every card, made on the first card's watch.
  const io = useRef<IntersectionObserver | null>(null);
  const watchers = useRef(new Map<Element, (on: boolean) => void>());
  const observe = useCallback<Observe>((el, cb) => {
    if (typeof IntersectionObserver === 'undefined') return () => {};
    if (io.current === null)
      io.current = new IntersectionObserver((entries) => {
        for (const e of entries) watchers.current.get(e.target)?.(e.isIntersecting);
      });
    watchers.current.set(el, cb);
    io.current.observe(el);
    return () => {
      watchers.current.delete(el);
      io.current?.unobserve(el);
    };
  }, []);
  useEffect(
    () => () => {
      io.current?.disconnect();
      io.current = null;
    },
    [],
  );

  const onStart = useCallback((name: string) => setPreviewing(name), []);
  const onStop = useCallback((name: string) => setPreviewing((p) => (p === name ? null : p)), []);
  const policies = usePolicyStreams();
  // Until the list of policies answers there may be none: no card plays, and none blames a policy.
  // A read that failed (counted, since each new try clears its error) makes every card say why.
  const list = usePolicies({ enabled: false });
  const listed = list.data !== undefined || list.errorUpdateCount > 0;
  const where =
    session === null || (policies === null && !listed)
      ? null
      : {
          host: mediaHost(session.server),
          endpoints: session.endpoints,
          pageHttps: location.protocol === 'https:',
          support,
          policies,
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
          visible={visible}
          canEdit={can.write}
          now={now}
          onStart={onStart}
          onStop={onStop}
          observe={observe}
        />
      ))}
    </ul>
  );
}

import type { JSX } from 'react';
import type { Status } from '../../api/contract';
import { useResolved } from '../../api/queries';
import { useCan } from '../../app/useCan';
import { Icon } from '../../ui/icons';
import { Menu } from '../../ui/Menu';
import { type InputSwitch, useInputSwitch } from './inputSwitch';
import { canSwitch, formatKbps, inputWord } from './stats';

type Timeouts = readonly (number | undefined)[];

/**
 * v1's manual input switch (contract B) as a menu: one item per input with
 * its state and rate, the one in use disabled, and Back to automatic while
 * an input is pinned. It renders only for an editor, on a running stream
 * with two inputs or more, on a server that takes the switch (canSwitch:
 * the status carries pinned_input). The inputs are the status's, so
 * template-inherited inputs count.
 *
 * timeouts are the resolved inputs' timeout_sec (the stream page); null
 * makes the open panel read the resolved stream itself (the list, where
 * nothing else reads it), and an item chosen before that read answers
 * passes null: the deadline is then not known. compact is the list's
 * icon-only toggle, placed fixed because the list's table clips. The
 * stream page's menu is clamped: the Now card may be the right-hand column
 * with the toggle near the window's edge (1200 to 1366 px), where an
 * unclamped panel widened the page; it is not fixed, because a fixed panel
 * closes on any scroll, and the scroll that brings the toggle into view
 * (a tap during a phone's momentum scroll) would close it as it opens.
 */
export function InputSwitchMenu(p: {
  name: string;
  read: { status: Status; at: number };
  timeouts: Timeouts | null;
  /** The idle inputs that failed (health.ts's failedOf): their items say so. */
  failed?: readonly number[];
  compact?: boolean;
}): JSX.Element | null {
  const can = useCan();
  if (!can.write || !canSwitch(p.read.status)) return null;
  return <SwitchMenu {...p} />;
}

function SwitchMenu({
  name,
  read,
  timeouts,
  failed = [],
  compact = false,
}: {
  name: string;
  read: { status: Status; at: number };
  timeouts: Timeouts | null;
  failed?: readonly number[];
  compact?: boolean;
}): JSX.Element | null {
  const sw = useInputSwitch(name, read);
  const st = read.status;
  if (st.state !== 'running' || st.inputs.length < 2) return null;
  const pending = sw.pending;
  const label = pending === null ? 'Switch input' : `Switching to input ${pending.input + 1}…`;
  return (
    <span className={compact ? 'input-switch input-switch--compact' : 'input-switch'}>
      <Menu
        label={compact ? null : label}
        {...(compact ? { ariaLabel: pending === null ? `Switch input of ${name}` : label } : {})}
        icon="exchange"
        className="input-switch-menu"
        toggleClassName={compact ? 'btn btn-sm btn-icon btn-ghost-secondary' : 'btn btn-sm'}
        placement={compact ? 'fixed' : 'clamped'}
      >
        {(close) =>
          timeouts === null ? (
            <ResolvedItems name={name} st={st} failed={failed} sw={sw} close={close} />
          ) : (
            <Items st={st} failed={failed} sw={sw} close={close} timeoutOf={(i) => timeouts[i]} />
          )
        }
      </Menu>
      {compact && pending !== null && (
        // The toggle's name already says it: shown, not said twice.
        <span className="input-switch-note text-secondary" aria-hidden="true">
          {label}
        </span>
      )}
    </span>
  );
}

/** The list's items: the resolved stream is read when the panel opens, for the inputs' start limits. */
function ResolvedItems({
  name,
  st,
  failed,
  sw,
  close,
}: {
  name: string;
  st: Status;
  failed: readonly number[];
  sw: InputSwitch;
  close(focusToggle?: boolean): void;
}) {
  const resolved = useResolved(name);
  const inputs = resolved.data?.inputs;
  return (
    <Items
      st={st}
      failed={failed}
      sw={sw}
      close={close}
      timeoutOf={(i) => (resolved.data === undefined ? null : inputs?.[i]?.timeout_sec)}
    />
  );
}

/** The second line of input i's item: In use (and pinned), or its state; then its rate when it has one. */
function itemLine(st: Status, i: number, failed: boolean): string {
  const stat = st.input_stats?.find((s) => s.index === i);
  const rate = stat !== undefined && stat.bitrate_kbps > 0 ? formatKbps(stat.bitrate_kbps) : null;
  const words =
    i === st.active_input
      ? ['In use', st.pinned_input === i ? 'pinned' : null]
      : [stat === undefined ? null : inputWord(stat.state, failed)];
  return [...words, rate].filter((w): w is string => w !== null).join(' · ');
}

/**
 * The menu's items. Each is named by its content, both lines, with a real
 * space between them: a name from the first line alone would not hold the
 * label it shows (WCAG 2.5.3, axe's label-content-name-mismatch).
 */
function Items({
  st,
  failed,
  sw,
  close,
  timeoutOf,
}: {
  st: Status;
  failed: readonly number[];
  sw: InputSwitch;
  close(focusToggle?: boolean): void;
  timeoutOf(i: number): number | undefined | null;
}) {
  const locked = sw.busy || sw.pending !== null;
  const choose = (i: number) => {
    if (locked) return;
    close(true);
    sw.activate(i, timeoutOf(i));
  };
  const pinned = (st.pinned_input ?? -1) >= 0;
  return (
    <>
      {st.inputs.map((_, i) => {
        const inUse = i === st.active_input;
        const line = itemLine(st, i, failed.includes(i));
        return (
          <button
            // Inputs are positional: the index is the input's identity.
            // biome-ignore lint/suspicious/noArrayIndexKey: see above.
            key={i}
            type="button"
            className="dropdown-item input-switch-item"
            aria-disabled={inUse || locked ? 'true' : undefined}
            onClick={() => {
              if (!inUse) choose(i);
            }}
          >
            <span className="input-switch-name">{`Input ${i + 1}`}</span>
            {line !== '' && (
              <>
                {' '}
                <span className="input-switch-line text-secondary">{line}</span>
              </>
            )}
          </button>
        );
      })}
      {pinned && (
        <>
          <div className="dropdown-divider" />
          <button
            type="button"
            className="dropdown-item input-switch-item"
            aria-disabled={locked ? 'true' : undefined}
            onClick={() => choose(0)}
          >
            <span className="input-switch-name">
              <Icon name="refresh" />
              Back to automatic
            </span>{' '}
            <span className="input-switch-line text-secondary">Input 1 first, then failover as configured</span>
          </button>
        </>
      )}
    </>
  );
}

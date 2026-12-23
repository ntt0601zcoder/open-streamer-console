import { useEffect, useId, useState } from 'react';
import { survivesReload } from '../api/session';
import { IDLE_CHOICES, type Prefs, readPrefs, writePrefs } from '../lib/prefs';
import { touchSessions } from '../lib/sessionStore';
import { Dialog } from '../ui/Dialog';
import { Segmented } from '../ui/Segmented';
import { restartIdle } from './idleControl';
import { applyTheme } from './theme';

type ThemeChoice = 'system' | 'light' | 'dark';
const THEMES: { value: ThemeChoice; label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

/**
 * Settings (a dialog, opened from Admin or the user menu): the theme, which
 * the top bar's switch also pins and only this can set back to the
 * system's, "Sign out after inactivity" (R-CN7, I-6), Off by default, and
 * "Autoplay previews", on by default. All are kept per browser in
 * osc.prefs; turning the inactivity limit on also marks the kept sessions as
 * used now. Nothing else is written. Changes apply at once.
 */
export function Settings({ open, onClose }: { open: boolean; onClose(): void }) {
  const [prefs, setPrefs] = useState<Prefs>(readPrefs);
  const idleHint = useId();
  const autoplayHint = useId();

  useEffect(() => {
    if (open) setPrefs(readPrefs());
  }, [open]);

  // Each change rereads the stored prefs, so a field written elsewhere (the last server) is kept.
  const save = (change: Partial<Pick<Prefs, 'theme' | 'idleMinutes' | 'autoplay'>>) => {
    const next: Prefs = { ...readPrefs(), ...change };
    if ('theme' in change && change.theme === undefined) delete next.theme;
    writePrefs(next);
    setPrefs(next);
    return next;
  };

  const theme: ThemeChoice = prefs.theme ?? 'system';

  return (
    <Dialog open={open} onClose={onClose} title="Settings">
      <div className="settings">
        <div className="field">
          {/* The group's name is its aria-label; this is the same word, seen. */}
          <span className="field-label" aria-hidden="true">
            Theme
          </span>
          <Segmented
            label="Theme"
            className="settings-theme"
            options={THEMES}
            value={theme}
            onChange={(v) => {
              const pin = v === 'system' ? undefined : v;
              save({ theme: pin });
              applyTheme(pin);
            }}
          />
        </div>
        <div className="field">
          <label className="field-label" htmlFor={`${idleHint}-select`}>
            Sign out after inactivity
          </label>
          <select
            id={`${idleHint}-select`}
            className="input"
            aria-describedby={idleHint}
            value={String(prefs.idleMinutes)}
            onChange={(e) => {
              // The limit counts from now, for the servers no tab is on too.
              if (readPrefs().idleMinutes === 0) touchSessions(Date.now());
              save({ idleMinutes: Number(e.target.value) as Prefs['idleMinutes'] });
              restartIdle();
            }}
          >
            {IDLE_CHOICES.map((m) => (
              <option key={m} value={String(m)}>
                {m === 0 ? 'Off' : `${m} min`}
              </option>
            ))}
          </select>
          <p className="field-hint" id={idleHint}>
            {survivesReload()
              ? 'With no pointer or key input for this long, in any tab, the console signs out. Time with the browser closed counts.'
              : 'With no pointer or key input in this tab for this long, the console signs out.'}
          </p>
        </div>
        <div className="field">
          <label className="form-check form-switch">
            <input
              type="checkbox"
              className="form-check-input"
              aria-describedby={autoplayHint}
              checked={prefs.autoplay}
              onChange={(e) => save({ autoplay: e.target.checked })}
            />
            <span className="form-check-label">Autoplay previews</span>
          </label>
          <p className="field-hint" id={autoplayHint}>
            Open streams start playing, muted, when you open their page, and in the Streams grid when you point at or
            focus their card. Streams that need a token never start on their own. Each preview counts as a viewer
            session; an HLS or DASH one lasts until the server's idle timeout.
          </p>
        </div>
        <p className="settings-note">These settings apply at once and are kept in this browser only.</p>
      </div>
    </Dialog>
  );
}

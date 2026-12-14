import { useEffect, useId, useState } from 'react';
import { IDLE_CHOICES, type Prefs, readPrefs, writePrefs } from '../lib/prefs';
import { Dialog } from '../ui/Dialog';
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
 * osc.prefs; nothing else is written. Changes apply at once.
 */
export function Settings({ open, onClose }: { open: boolean; onClose(): void }) {
  const [prefs, setPrefs] = useState<Prefs>(readPrefs);
  const themeName = useId();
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
        <fieldset className="settings-group">
          <legend>Theme</legend>
          <div className="radios">
            {THEMES.map((t) => (
              <label key={t.value} className="radio">
                <input
                  type="radio"
                  name={themeName}
                  value={t.value}
                  checked={theme === t.value}
                  onChange={() => {
                    const v = t.value === 'system' ? undefined : t.value;
                    save({ theme: v });
                    applyTheme(v);
                  }}
                />
                {t.label}
              </label>
            ))}
          </div>
        </fieldset>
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
            With no pointer or key input for this long, the console signs out.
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
            Open streams start playing, muted, when you open their page. Streams that need a token never start on their
            own.
          </p>
        </div>
        <p className="settings-note">These settings apply at once and are kept in this browser only.</p>
      </div>
    </Dialog>
  );
}

import { Icon } from '../ui/icons';
import { toggleTheme, useTheme } from './theme';

/**
 * The top bar's light/dark switch (R-CN15 as amended 2026-12-14). It pins
 * the other theme in osc.prefs; Settings can set it back to the system's.
 * The moon offers the dark theme, the sun the light one.
 */
export function ThemeToggle() {
  const theme = useTheme();
  const next = theme === 'dark' ? 'light' : 'dark';
  return (
    <button type="button" className="nav-link theme-toggle" title={`Switch to ${next} theme`} onClick={toggleTheme}>
      <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
      <span className="visually-hidden">Switch to {next} theme</span>
    </button>
  );
}

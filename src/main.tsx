import '@tabler/core/dist/css/tabler.min.css';
import './styles/fonts.css';
import './styles/theme.css';
import './styles/base.css';
import './styles/ui.css';
import './styles/shell.css';
import './styles/streams.css';
import './styles/editor.css';
import { StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { App } from './app/App';
import { restoreSession } from './app/restore';
import { applyTheme, followSystemTheme } from './app/theme';
import { readPrefs } from './lib/prefs';

export function mount(el: Element): Root {
  // Before the first render, so Tabler's data-bs-theme is right from the first paint.
  applyTheme(readPrefs().theme);
  followSystemTheme();
  // Before it too, so a page with a kept session never shows the sign-in form first.
  void restoreSession();
  const root = createRoot(el);
  root.render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
  return root;
}

const el = document.getElementById('root');
if (el !== null) mount(el);

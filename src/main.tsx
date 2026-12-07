import { StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { App } from './app/App';
import { applyTheme } from './app/theme';
import { readPrefs } from './lib/prefs';
import './styles/fonts.css';
import './styles/tokens.css';
import './styles/base.css';
import './styles/ui.css';
import './styles/shell.css';
import './styles/streams.css';

export function mount(el: Element): Root {
  applyTheme(readPrefs().theme);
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

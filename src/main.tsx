import { StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import './styles/fonts.css';
import './styles/tokens.css';
import './styles/base.css';
import './main.css';

/** The scaffold's page. Task 9 replaces it with the app shell (src/app/). */
export function App() {
  return (
    <main className="boot">
      <div className="boot-slate">
        <h1>Open Streamer console</h1>
        <p>This build has the foundation only. Sign-in and the pages come next.</p>
      </div>
    </main>
  );
}

export function mount(el: Element): Root {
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

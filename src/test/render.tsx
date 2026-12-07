import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { Router } from 'wouter';
import { memoryLocation } from 'wouter/memory-location';
import type { ServerChoice } from '../api/session';
import { ToastProvider } from '../ui/Toasts';
import { ME, signInForTest } from './http';

/**
 * Renders ui the way the app does: a fresh query client, the toast region
 * and a memory router at path. Returns the render result (its rerender
 * keeps the providers) and the router's history, so a test can see where
 * a component navigated.
 */
export function renderUi(ui: ReactNode, { path = '/' }: { path?: string } = {}) {
  const loc = memoryLocation({ path, record: true });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <ToastProvider>
        <Router hook={loc.hook}>{children}</Router>
      </ToastProvider>
    </QueryClientProvider>
  );
  const result = render(ui, { wrapper });
  return { ...result, history: loc.history, navigate: loc.navigate, client };
}

/** Signs in as alice with role on server (Lab, a listed http server, by default). */
export function signInAs(role: 'viewer' | 'editor' | 'token', server?: ServerChoice, extra: object = {}) {
  return signInForTest(server, { ...ME, role, streams: role === 'viewer' ? null : ME.streams, ...extra });
}

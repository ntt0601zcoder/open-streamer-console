import { Component, type ReactNode } from 'react';
import { survivesReload } from '../api/session';
import { Button } from '../ui/Button';

/**
 * Catches a page that fails to load or to draw, in place of a blank
 * console: its code is gone from the server after a console upgrade, or
 * the network dropped. It says so and offers Reload, which comes back to
 * the address: signed in, or, from a server without login (v2.0.1 and
 * older), after signing in again. The top bar and the navigation stay, and another address (at) tries
 * again. A part that an editor loads later has a boundary of its own
 * (ui/LazyPart.tsx), so its draft stays.
 */
export class PageBoundary extends Component<{ at: string; children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  override componentDidUpdate(prev: { at: string }): void {
    if (this.state.failed && prev.at !== this.props.at) this.setState({ failed: false });
  }

  override render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return (
      <section className="os-page">
        <div className="empty" role="alert">
          <h1 className="empty-title">This page didn't load</h1>
          <p className="empty-subtitle text-secondary">
            The console may have been upgraded since you opened it, or the connection dropped. Reload to get it again:{' '}
            {survivesReload()
              ? 'you stay signed in and come back here.'
              : 'you sign in once more, then come back here.'}
          </p>
          <div className="empty-action">
            <Button variant="primary" onClick={() => location.reload()}>
              Reload
            </Button>
          </div>
        </div>
      </section>
    );
  }
}

import { Component, type ReactNode, Suspense } from 'react';
import { survivesReload } from '../api/session';
import { Icon } from './icons';

interface Props {
  /** What it is, in a sentence: "The comparison". */
  what: string;
  /** Shown while its code loads. */
  loading: string;
  children: ReactNode;
}

/**
 * A part of a page whose code loads on its own (CodeMirror), inside an
 * editor that holds a draft. When it fails (the code is gone from the
 * server after a console upgrade, or the network dropped) it says so in
 * its own place: the page's boundary (app/PageBoundary.tsx) would take the
 * editor away, and the draft with it. Like there, a reload stays signed in,
 * except from a server without login (v2.0.1 and older).
 */
export class LazyPart extends Component<Props, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  override render(): ReactNode {
    const { what, loading, children } = this.props;
    if (this.state.failed)
      return (
        <div className="alert alert-danger banner" data-tone="error" role="alert">
          <span className="alert-icon" aria-hidden="true">
            <Icon name="warn" />
          </span>
          <div className="banner-body">
            <p>
              {what} didn't load. The console may have been upgraded since you opened it, or the connection dropped. Any
              edits are kept here; reloading gets it again, but loses them
              {survivesReload() ? '.' : ' and asks you to sign in.'}
            </p>
          </div>
        </div>
      );
    return <Suspense fallback={<p className="editor-loading">{loading}</p>}>{children}</Suspense>;
  }
}

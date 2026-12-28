import { Component, type ReactNode } from 'react';

/** Keeps the page alive if one part fails: shows `fallback` in its place. */
export class ErrorBoundary extends Component<{ children: ReactNode; fallback?: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      this.props.fallback ?? (
        <div className="ht-page" role="alert">
          <h1>Something went wrong on this page</h1>
          <p>Your data is safe. Reload the page to try again.</p>
          <button type="button" className="ht-btn ht-btn-primary" onClick={() => window.location.reload()}>Reload</button>
        </div>
      )
    );
  }
}

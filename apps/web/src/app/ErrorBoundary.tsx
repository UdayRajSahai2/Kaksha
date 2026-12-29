/** Catches a view that failed to load or render, so the rest of the app stays usable. */
import { Component, type ReactNode } from 'react';

type Props = { readonly children: ReactNode };
type State = { readonly error: Error | null };

export class ErrorBoundary extends Component<Props, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override render() {
    if (this.state.error === null) return this.props.children;
    return (
      <main id="main" className="container main">
        <section className="panel">
          <div className="state" role="alert">
            <p className="state__title">This page stopped working</p>
            <p className="field__error">{this.state.error.message}</p>
            <button type="button" className="btn" onClick={() => window.location.reload()}>
              Reload the page
            </button>
          </div>
        </section>
      </main>
    );
  }
}

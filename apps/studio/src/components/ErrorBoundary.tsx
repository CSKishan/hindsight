/** Catches a crash in a panel and offers a way out instead of a blank page. */
import { Component, type ReactNode } from 'react';
import { saveProjectFile } from '../persist/project.ts';

interface State {
  error: Error | null;
}

export class ErrorBoundary extends Component<{ children: ReactNode; label: string }, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override render() {
    if (!this.state.error) return this.props.children;
    return (
      <section className="card error-card" role="alert" aria-label={`${this.props.label} failed`}>
        <h2>Something went wrong in {this.props.label}</h2>
        <p>
          {this.state.error.message || 'An unexpected error.'} Your project is autosaved in this
          browser. Save a copy, then reload the page.
        </p>
        <div className="row">
          <button type="button" className="btn" onClick={() => void saveProjectFile()}>
            Save a copy
          </button>
          <button type="button" className="btn" onClick={() => this.setState({ error: null })}>
            Try again
          </button>
          <button type="button" className="btn primary" onClick={() => location.reload()}>
            Reload
          </button>
        </div>
      </section>
    );
  }
}

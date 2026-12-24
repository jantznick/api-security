import { Component } from 'react';

/** Something in the page broke: say so and offer a way on, instead of a blank screen. */
export default class ErrorBoundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="page-shell flex min-h-screen max-w-xl flex-col justify-center py-24">
        <h1 className="font-display text-4xl font-bold tracking-tight">This page didn’t load</h1>
        <p className="mt-5 text-lg leading-relaxed">
          Something went wrong on our side. Reload to try again.
        </p>
        <div className="mt-10 flex flex-wrap gap-3">
          <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
            Reload
          </button>
          <a href="/" className="btn btn-secondary">
            Home
          </a>
        </div>
      </div>
    );
  }
}

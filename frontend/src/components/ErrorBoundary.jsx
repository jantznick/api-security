import { Component } from 'react';
import Button from './Button';

/** Something in the page broke: say so and offer a way on, instead of a blank screen. */
export default class ErrorBoundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="mx-auto flex min-h-screen max-w-xl px-6 flex-col justify-center py-24">
        <h1 className="font-display text-4xl font-bold tracking-tight">This page didn’t load</h1>
        <p className="mt-5 text-lg leading-relaxed">
          Something went wrong on our side. Reload to try again.
        </p>
        <div className="mt-10 flex flex-wrap gap-3">
          <Button type="button" onClick={() => window.location.reload()}>
            Reload
          </Button>
          <a href="/" className="inline-flex items-center px-3 text-sm font-medium text-signal-600 hover:text-signal-800">
            Home
          </a>
        </div>
      </div>
    );
  }
}

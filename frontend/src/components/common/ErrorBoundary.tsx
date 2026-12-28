import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Button } from './Button';

/** Shows a message instead of a blank page when a screen breaks. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { broken: boolean }> {
  override state = { broken: false };

  static getDerivedStateFromError() {
    return { broken: true };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('A screen stopped working', error, info.componentStack);
  }

  override render() {
    if (!this.state.broken) return this.props.children;
    return (
      <main className="mx-auto flex max-w-xl flex-col items-start gap-4 p-4 pt-12">
        <h1 className="page-title">This page stopped working</h1>
        <p className="text-muted">Reload the page. If it happens again, please tell support what you were doing.</p>
        <Button onClick={() => window.location.reload()}>Reload</Button>
      </main>
    );
  }
}

import React from 'react';
import { Button, Surface } from './ui.tsx';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let message = error.message || 'An unexpected error occurred.';
    try {
      const parsed = JSON.parse(message) as { error?: string; path?: string | null };
      if (parsed.error) {
        message = parsed.path
          ? `${parsed.error} (path: ${parsed.path})`
          : parsed.error;
      }
    } catch {
      // Plain error message
    }
    return { hasError: true, message };
  }

  componentDidCatch(error: Error): void {
    console.error('Application error caught by ErrorBoundary:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#FBF9F2] flex items-center justify-center p-6">
          <Surface className="max-w-md w-full p-6 space-y-4">
            <h1 className="text-base font-semibold text-[#0F172A]">
              Something went wrong
            </h1>
            <p className="text-xs text-[#475569] break-words">
              {this.state.message}
            </p>
            <Button
              size="sm"
              onClick={() => {
                this.setState({ hasError: false, message: '' });
                window.location.reload();
              }}
            >
              Reload App
            </Button>
          </Surface>
        </div>
      );
    }
    return this.props.children;
  }
}

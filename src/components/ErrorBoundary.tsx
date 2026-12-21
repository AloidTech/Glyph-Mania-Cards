import React from 'react';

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
    return {
      hasError: true,
      message: error?.message || 'An unexpected error occurred.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('ErrorBoundary caught error:', error, info);
  }

  render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#f4f4f5] text-[#111] flex items-center justify-center p-4">
          <div className="max-w-md w-full border-[3px] border-[#111] bg-white p-5 pixel-shadow text-center space-y-3">
            <h1 className="font-px text-[12px] text-[#d62828]">GLYPH MANIA RECOVERED</h1>
            <p className="text-[18px] leading-snug text-[#333]">
              Something went wrong while rendering the duel screen.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="font-px text-[9px] px-4 py-2.5 border-[3px] border-[#111] bg-[#111] text-white cursor-pointer"
            >
              RELOAD ARENA
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

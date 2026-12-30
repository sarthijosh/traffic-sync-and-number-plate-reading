import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  public state: State = { hasError: false, message: '' };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'An unexpected interface error occurred.' };
  }

  public componentDidCatch(error: Error) {
    console.error('UI ErrorBoundary caught:', error);
  }

  private handleReset = () => {
    this.setState({ hasError: false, message: '' });
  };

  public render() {
    if (this.state.hasError) {
      let readable = this.state.message;
      try {
        const parsed = JSON.parse(this.state.message) as { error?: string; path?: string; operationType?: string };
        if (parsed?.error) {
          readable = `${parsed.operationType ? `${parsed.operationType.toUpperCase()} ` : ''}${parsed.path || ''}: ${parsed.error}`.trim();
        }
      } catch {
        // plain error string
      }

      return (
        <div className="min-h-screen bg-[#0B0F14] text-[#E6EDF3] flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-[#11161D] border border-[#242E3A] rounded-xl p-6 space-y-4">
            <div className="flex items-center gap-3 text-[#EF4444]">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h2 className="text-lg font-semibold text-[#E6EDF3]">Workspace interrupted</h2>
            </div>
            <p className="text-sm text-[#8B98A8] leading-relaxed break-words">
              {readable}
            </p>
            <div className="flex items-center gap-3 pt-2">
              <button
                onClick={this.handleReset}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-[#F59E0B] text-[#0B0F14] rounded-lg hover:bg-[#D97706] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                Retry View
              </button>
              <button
                onClick={() => window.location.reload()}
                className="px-4 py-2 text-sm font-medium border border-[#242E3A] text-[#E6EDF3] rounded-lg hover:bg-[#161C24] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Reload App
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

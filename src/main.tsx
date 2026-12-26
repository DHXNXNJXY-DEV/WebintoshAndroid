import './index.css';
import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { initTouchContextMenu } from './utils/touchContextMenu';

initTouchContextMenu();

interface ErrorBoundaryState {
  error: Error | null;
}

class RootErrorBoundary extends React.Component<{ children: React.ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error('Webintosh runtime error:', error);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="fixed inset-0 bg-black text-white flex flex-col items-center justify-center p-6 text-center gap-4">
          <h1 className="text-lg font-semibold">Webintosh encountered an error</h1>
          <p className="text-xs text-neutral-400 max-w-md break-words font-mono">
            {this.state.error.message}
          </p>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-1.5 rounded-md bg-white text-black text-xs font-medium cursor-pointer"
            >
              Reload
            </button>
            <button
              type="button"
              onClick={() => {
                try {
                  localStorage.removeItem('catalina_v4_settings');
                  localStorage.removeItem('catalina_v3_files');
                  localStorage.removeItem('catalina_v2_bookmarks');
                } catch {
                  // ignore
                }
                window.location.reload();
              }}
              className="px-4 py-1.5 rounded-md bg-neutral-800 text-white border border-white/20 text-xs font-medium cursor-pointer"
            >
              Reset &amp; Reload
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <RootErrorBoundary>
    <App />
  </RootErrorBoundary>
);

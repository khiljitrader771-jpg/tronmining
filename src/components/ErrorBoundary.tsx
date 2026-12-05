import { Component, type ErrorInfo, type ReactNode } from 'react';
import { firebaseAppConfig } from '../lib/firebase';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
  isQuotaError: boolean;
  details: string | null;
}

export class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = {
      hasError: false,
      message: '',
      isQuotaError: false,
      details: null,
    };
  }

  static getDerivedStateFromError(error: Error): State {
    const raw = error.message || 'An unexpected application error occurred.';
    let parsedMessage = raw;
    let details: string | null = null;

    try {
      const parsed = JSON.parse(raw) as { error?: string; operationType?: string; path?: string };
      if (parsed && typeof parsed.error === 'string') {
        parsedMessage = parsed.error;
        details = `Operation: ${parsed.operationType ?? 'unknown'} · Path: ${parsed.path ?? 'n/a'}`;
      }
    } catch {
      // Plain error message
    }

    const isQuotaError =
      parsedMessage.includes('Quota exceeded') || parsedMessage.includes('Free daily');

    return {
      hasError: true,
      message: parsedMessage,
      isQuotaError,
      details,
    };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    console.error('TronRig Vault ErrorBoundary caught error:', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      const upgradeUrl = `https://console.firebase.google.com/project/${firebaseAppConfig.projectId}/firestore/databases/${firebaseAppConfig.firestoreDatabaseId}/data?openUpgradeDialog=true`;

      return (
        <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-[#0B111E] p-6 text-slate-900 dark:text-slate-100">
          <div className="max-w-lg w-full bg-white dark:bg-[#11192B] border border-red-500/30 rounded-xl p-6 space-y-4 shadow-xl">
            <h1 className="font-display text-lg font-semibold text-red-600 dark:text-red-400">
              {this.state.isQuotaError ? 'Firestore Daily Quota Exceeded' : 'Vault Sync Error'}
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300 break-words">
              {this.state.message}
            </p>
            {this.state.details && (
              <div className="text-xs font-mono text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-900 rounded-lg p-3">
                {this.state.details}
              </div>
            )}
            {this.state.isQuotaError && (
              <div className="text-xs text-slate-600 dark:text-slate-400 space-y-2">
                <p>
                  Free-tier daily quota resets at midnight Pacific. You can review your database
                  quota or upgrade in the Firebase Console:
                </p>
                <a
                  href={upgradeUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-block font-medium text-red-500 hover:underline"
                >
                  Open Firestore Database in Firebase Console
                </a>
              </div>
            )}
            <div className="pt-2 flex items-center gap-3">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-red-600 hover:bg-red-500 text-white transition-colors cursor-pointer"
              >
                Reload Console
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

import {Component, type ErrorInfo, type ReactNode} from 'react';
import {translations, type Language} from '@/i18n';
import {analytics} from '@/analytics';

/** The boundary sits outside the language context, so read the language App set on <html>. */
function getPageLanguage(): Language {
  return document.documentElement.lang === 'nl' ? 'nl' : 'en';
}

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
}

/**
 * Catches render-time failures (e.g. a malformed election resource throwing
 * inside a loader invoked during render) and shows a diagnostic instead of a
 * permanently blank page.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = {error: null};

  /** Store a render failure so the fallback screen can display it. */
  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {error};
  }

  /** Log render failures with their React component stack. */
  override componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    console.error('[app] Failed to render the application', error, errorInfo);
    // Counted without the message, which may name files or values.
    analytics.event('error');
  }

  /** Render either the application children or a diagnostic fallback. */
  override render(): ReactNode {
    if (this.state.error) {
      return (
        <div className="min-h-screen flex items-center justify-center p-6"
          style={{backgroundColor: 'var(--c-bg)', color: 'var(--c-text)'}}>
          <div className="max-w-xl text-center">
            <h1 className="text-xl font-bold mb-2">{translations[getPageLanguage()].somethingWrong}</h1>
            <p className="text-sm wrap-break-word" style={{color: 'var(--c-text-muted)'}}>{this.state.error.message}</p>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

import { Component, type ReactNode } from "react";

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

/**
 * Top-level ErrorBoundary (OBS-2): catches render crashes, keeps brand chrome
 * visible, and offers a plain-language Retry/Home recovery path.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, message: "" };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || "Something went wrong on this screen.",
    };
  }

  componentDidCatch(): void {
    // Error details remain client-logged only; user sees plain recovery UI.
  }

  private handleRetry = () => {
    this.setState({ hasError: false, message: "" });
  };

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="hl-shell">
        <header className="hl-header">
          <a href="/" className="hl-brand">
            Hookline
          </a>
        </header>
        <main className="hl-panel-card hl-panel-card--raised" role="alert">
          <h1 className="hl-page-title">Something interrupted this screen</h1>
          <p className="hl-muted-text" style={{ marginBottom: "var(--s4)" }}>
            {this.state.message}
          </p>
          <div className="hl-inline-row">
            <button type="button" className="hl-primary-btn" onClick={this.handleRetry}>
              Retry
            </button>
            <a href="/" className="hl-secondary-btn">
              Back to Home
            </a>
          </div>
        </main>
      </div>
    );
  }
}

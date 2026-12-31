import { Component, type ReactNode } from "react";
import { captureError } from "@/lib/errorReporting";
import { isChunkError } from "@/lib/lazyRetry";
import { restartApp } from "@/lib/restartApp";
import { Button } from "@/components/ui/Button";

interface Props {
  children: ReactNode;
  fallbackTitle?: string;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export default class RouteErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: { componentStack: string }) {
    // Route the crash to the error-reporting pipeline so we capture
    // it in the structured log rather than a raw console.error that
    // users can see in DevTools. Dev mode still surfaces the full
    // componentStack via the built-in React overlay.
    captureError(error, "component", { componentStack: info.componentStack });
  }

  private triedAgain = false;

  /** Draws the screen again. A screen whose code did not arrive keeps that
   *  failure for as long as the page is open (`React.lazy`), and one that
   *  broke twice will not mend by being drawn a third time, so those start
   *  the app again instead. */
  private tryAgain = () => {
    if (this.triedAgain || isChunkError(this.state.error)) {
      window.location.reload();
      return;
    }
    this.triedAgain = true;
    this.setState({ hasError: false, error: null });
  };

  render() {
    if (this.state.hasError) {
      // Raw error.message can leak implementation detail ("Firestore:
      // Missing or insufficient permissions", SDK internal paths).
      // Keep it visible in dev for debugging, collapse to a generic
      // retry line in production.
      const isDev = import.meta.env.DEV;
      const errorText = isDev
        ? this.state.error?.message || "This page couldn’t load."
        : "Try again. If the problem keeps happening, restart Tropos.";
      return (
        <div
          className="flex-1 flex items-center justify-center px-6 py-12"
          role="alert"
        >
          <div className="text-center space-y-4 max-w-sm w-full">
            <div
              className="size-14 mx-auto rounded-full flex items-center justify-center"
              style={{ background: "hsl(var(--destructive) / 0.08)" }}
            >
              <svg
                width="24"
                height="24"
                viewBox="0 0 24 24"
                fill="none"
                stroke="hsl(var(--destructive))"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="8" x2="12" y2="12" />
                <line x1="12" y1="16" x2="12.01" y2="16" />
              </svg>
            </div>
            <h2 className="text-h3 font-semibold text-foreground">
              {this.props.fallbackTitle || "Couldn’t load this screen"}
            </h2>
            <p className="text-sm text-muted-foreground">{errorText}</p>
            <div className="flex flex-wrap gap-2 justify-center">
              <Button variant="secondary" onClick={this.tryAgain}>
                Try again
              </Button>
              <Button onClick={() => restartApp()}>Go home</Button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

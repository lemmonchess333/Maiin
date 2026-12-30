/**
 * Tropos design-system ErrorState primitive.
 *
 * Sprint 4 — companion to EmptyState. Used for the load-failed-
 * retry pattern: a section couldn't fetch its data, so render a
 * destructive-tinted card with a title, an optional description,
 * and an optional retry button. This is the presentational
 * counterpart to SectionErrorBoundary (which is a React error
 * boundary — catches render-time exceptions). ErrorState is the
 * surface a parent renders when its data fetch resolves to an
 * error object.
 *
 * Pre-Sprint-4 callsites that did this hand-rolled (each with
 * slightly different padding / border / button styling):
 *   - Social.tsx Explore-feed error banner
 *   - SectionErrorBoundary fallback ("This section couldn't load")
 *
 * The visual idiom mirrors EmptyState — centred icon + title +
 * description + CTA — but with the destructive token rather than
 * the brand purple accent. The icon defaults to AlertTriangle from
 * lucide; callers can override.
 *
 * Accessibility:
 *   role="alert" + aria-live="assertive" so screen readers
 *   announce the failure when it appears. The retry button uses
 *   the canonical Button primitive (secondary variant — the
 *   destructive accent is on the icon, not the CTA, to avoid
 *   making "try again" feel like the dangerous action).
 */
import type { ReactNode } from "react";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/Button";

interface ErrorStateProps {
  title: string;
  description?: string;
  retry?: {
    label?: string;
    onClick: () => void;
  };
  /** Override the default AlertTriangle icon. */
  icon?: ReactNode;
  /** Where the state is all the page has, as EmptyState's. */
  pageTitle?: boolean;
}

export function ErrorState({
  title,
  description,
  retry,
  icon,
  pageTitle = false,
}: ErrorStateProps) {
  return (
    <div
      className="bg-card rounded-2xl p-4 text-center space-y-3 surface-flat"
      role="alert"
      aria-live="assertive"
    >
      <div
        className="size-12 rounded-2xl flex items-center justify-center mx-auto bg-destructive/10"
        aria-hidden="true"
      >
        <span className="text-destructive-strong inline-flex">
          {icon ?? <AlertTriangle className="size-5" />}
        </span>
      </div>
      <div className="space-y-1">
        <p
          {...(pageTitle && { role: "heading", "aria-level": 1 })}
          className="text-sm font-semibold text-foreground"
        >
          {title}
        </p>
        {description ? (
          <p className="text-xs text-muted-foreground max-w-[280px] mx-auto leading-relaxed">
            {description}
          </p>
        ) : null}
      </div>
      {/* The default size, for the 44px target; the edge because the
          muted pill is 1.06:1 against this card in light. */}
      {retry ? (
        <Button onClick={retry.onClick} variant="secondary">
          {retry.label ?? "Try again"}
        </Button>
      ) : null}
    </div>
  );
}

export default ErrorState;

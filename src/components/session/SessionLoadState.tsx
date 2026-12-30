/**
 * The three non-ready states of a saved-session detail page.
 *
 * One component so the two pages cannot drift: they had different bugs
 * from the same cause, and a fix applied twice is a fix that gets applied
 * once next time.
 *
 * MISSING and FAILED are deliberately different in both wording and
 * action. Missing is terminal — the session is gone or was never the
 * caller's — so the only honest action is to leave. Failed is transient,
 * so Retry is the action and the copy says the read failed rather than
 * accusing the user of following someone else's link. Offering Retry on
 * a deleted session would be a control that can never succeed; offering
 * only "History" on a dropped connection makes the user re-navigate to
 * do what one tap should.
 */
import type { TroposIcon } from "@/components/icons/TroposIcons";
import { useNavigate } from "react-router-dom";
import { ChevronLeft, type LucideIcon } from "lucide-react";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { IconButton } from "@/components/ui/IconButton";
import { Spinner } from "@/components/ui/Spinner";
import { goBackOr } from "@/lib/backNavigation";
import { haptic } from "@/lib/haptic";
import type { SessionDocStatus } from "@/hooks/useSessionDoc";

export default function SessionLoadState({
  status,
  icon,
  loadingLabel,
  missingHeadline,
  missingSub,
  failedHeadline,
  failedSub,
  onRetry,
  backHref,
  backLabel,
  accent,
}: {
  status: SessionDocStatus;
  icon: LucideIcon | TroposIcon;
  loadingLabel: string;
  missingHeadline: string;
  missingSub: string;
  failedHeadline: string;
  failedSub: string;
  onRetry: () => void;
  backHref: string;
  backLabel: string;
  accent?: string;
}) {
  const navigate = useNavigate();

  if (status === "loading") {
    return (
      <div className="min-h-[60vh] flex items-center justify-center">
        <Spinner size="lg" variant="primary" label={loadingLabel} />
      </div>
    );
  }

  const failed = status === "failed";
  return (
    <div className="space-y-4">
      <IconButton
        icon={<ChevronLeft className="size-5" />}
        aria-label="Back"
        variant="ghost"
        className="-ml-2"
        onClick={() => {
          haptic("light");
          goBackOr(navigate, backHref);
        }}
      />
      {failed ? (
        <ErrorState
          pageTitle
          title={failedHeadline}
          description={failedSub}
          retry={{ label: "Try again", onClick: onRetry }}
        />
      ) : (
        <EmptyState
          pageTitle
          icon={icon}
          accent={accent}
          headline={missingHeadline}
          sub={missingSub}
          action={{ label: backLabel, href: backHref }}
        />
      )}
    </div>
  );
}

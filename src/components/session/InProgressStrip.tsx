import { ArrowRight, Play } from "lucide-react";
import { Button } from "@/components/ui/Button";
import MetaLine from "@/components/ui/MetaLine";
import { haptic } from "@/lib/haptic";
import { unlockSpeech } from "@/lib/speechUnlock";
import { cn } from "@/lib/utils";
import { formatClock } from "@/utils/formatters";
import type { SessionInProgress } from "@/lib/sessionsInFlight";

/**
 * A session under way, said where the day's session is: "In progress ·
 * Pull B · 5 sets · 18:40" and Resume, as Hevy and Strong show a workout
 * left open. Home's session card and Train's day card draw it in place of
 * Start when the session under way is theirs, and on its own above them
 * when it is another.
 *
 * On its own card the strip leaves the name out: the card's title already
 * says it. The figures are what was done, and stand still: time away from
 * the session is not counted when it resumes.
 */
export default function InProgressStrip({
  session,
  onCard = false,
  raised = !onCard,
  onResume,
  className,
}: {
  session: SessionInProgress;
  /** Drawn on the session's own card, in Start's place. */
  onCard?: boolean;
  /** Raised as a card is, the lit edge on dark. Inside a card it sits
   *  flush, a panel of that card. Home's hero stands on the page with no
   *  card behind it (owner, 23 November 2026), so its strip is raised:
   *  drawn flush there it read as the one flat card among raised ones (the
   *  owner's recording, 1 December 2026). */
  raised?: boolean;
  onResume: () => void;
  className?: string;
}) {
  const isRun = session.sport === "run";
  const reviewPending = isRun && session.reviewPending === true;
  const hasTotal =
    typeof session.totalSets === "number" && session.totalSets > 0;
  const allSetsTicked =
    !isRun &&
    hasTotal &&
    typeof session.sets === "number" &&
    session.sets >= session.totalSets!;
  const setsLabel =
    hasTotal && typeof session.sets === "number"
      ? `${session.sets}/${session.totalSets} sets`
      : session.sets
        ? `${session.sets} ${session.sets === 1 ? "set" : "sets"}`
        : null;
  const items = [
    ...(onCard ? [] : [session.name]),
    ...(setsLabel ? [setsLabel] : []),
    formatClock(session.elapsedSeconds),
  ];
  const ctaLabel = reviewPending
    ? "Review run"
    : allSetsTicked
      ? "Finish"
      : "Resume";
  const ctaAriaLabel = reviewPending
    ? `Review ${session.name}`
    : allSetsTicked
      ? `Finish ${session.name}`
      : `Resume ${session.name}`;
  return (
    <div
      role="group"
      aria-label={
        reviewPending
          ? `${session.name} ready to review`
          : `${session.name} in progress`
      }
      className={cn(
        "flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-card p-3",
        raised && "surface-flat",
        className
      )}
    >
      {/* Resume sits beside the words while they have 9em, and below them
          when they do not. The floor stops at the strip's own width, which
          9em passes at large text on a small phone. */}
      <div className="min-w-[min(9em,100%)] flex-1">
        <p
          className={cn(
            "text-sm font-bold",
            isRun ? "text-running-strong" : "text-lifting-strong"
          )}
        >
          {reviewPending
            ? "Ready to review"
            : allSetsTicked
              ? "Ready to finish"
              : "In progress"}
        </p>
        <MetaLine items={items} />
      </div>
      <Button
        variant={isRun ? "sport" : "primary"}
        aria-label={ctaAriaLabel}
        leftIcon={
          reviewPending || allSetsTicked ? (
            <ArrowRight className="size-4" />
          ) : (
            <Play className="size-4 fill-current" />
          )
        }
        className="pointer-events-auto shrink-0"
        onClick={() => {
          // A run carries on as its page opens, so its voice cues are
          // unlocked inside this tap, as Start's are.
          if (isRun && !reviewPending) unlockSpeech();
          haptic();
          onResume();
        }}
      >
        {ctaLabel}
      </Button>
    </div>
  );
}

import ResumeButton from "@/components/session/ResumeButton";
import MetaLine from "@/components/ui/MetaLine";
import type { SessionInProgress } from "@/lib/sessionsInFlight";
import { standingWords } from "@/lib/sessionStanding";
import { cn } from "@/lib/utils";

/**
 * A session under way, said where the day's session is: "In progress ·
 * Pull B · 5 sets · 18:40" and Resume, as Hevy and Strong show a workout
 * left open. Train's day card draws it in place of Start when the session
 * under way is its own, and Home and Train on its own above their cards
 * when it is another. Home's own cards say it in their own lines instead
 * (`HeroInProgress`, and the compact card's kicker and button).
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
  const { state, facts } = standingWords(session);
  return (
    <div
      role="group"
      aria-label={`${session.name} ${state === "Ready to review" ? "ready to review" : "in progress"}`}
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
          {state}
        </p>
        <MetaLine items={onCard ? facts : [session.name, ...facts]} />
      </div>
      <ResumeButton session={session} onResume={onResume} />
    </div>
  );
}

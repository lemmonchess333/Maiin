import { Play } from "lucide-react";
import { Button } from "@/components/ui/Button";
import DotPair from "@/components/ui/DotPair";
import InlineNumerals from "@/components/ui/InlineNumerals";
import ExerciseThumb from "@/components/program/ExerciseThumb";
import { nextSetLoad } from "@/features/program/setLoad";
import { haptic } from "@/lib/haptic";
import type { LiftUnit } from "@/lib/liftLoad";
import type { SessionInProgress } from "@/lib/sessionsInFlight";
import { standing, type Standing } from "@/lib/sessionStanding";
import { unlockSpeech } from "@/lib/speechUnlock";
import { cn } from "@/lib/utils";
import { formatClock } from "@/utils/formatters";

const ACTION: Record<SessionInProgress["sport"], Record<Standing, string>> = {
  lift: {
    going: "Resume workout",
    "ready to finish": "Finish workout",
    "not saved": "Resume workout",
  },
  run: {
    going: "Resume run",
    "ready to finish": "Resume run",
    "not saved": "Review & save",
  },
};

/**
 * Home's hero while its session is under way (owner, 26 December 2026,
 * DESIGN_DECISIONS §14bd): the set to go back to, with its lift drawn, how
 * far through the session is, and one full-width Resume, which goes
 * straight there. It stands where the day's numbers and Start do, so the
 * photograph and the name stay and the page does not become another one. It
 * was a card of its own on the photograph, with the button at its end.
 *
 * The figures stand still: time away from the session is not counted when
 * it resumes. A run has no sets, so it says its time.
 */
export default function HeroInProgress({
  session,
  unit = "kg",
  onResume,
}: {
  session: SessionInProgress;
  unit?: LiftUnit;
  onResume: () => void;
}) {
  const { sport, next, sets, totalSets } = session;
  const at = standing(session);
  const clock = formatClock(session.elapsedSeconds);
  const share =
    typeof totalSets === "number" && totalSets > 0
      ? Math.min(1, (sets ?? 0) / totalSets)
      : null;
  // The load stays whole where the line wraps.
  const load = next
    ? nextSetLoad(next, next, unit).replaceAll(" ", "\u00a0")
    : "";
  return (
    <div role="group" aria-label={`${session.name} in progress`}>
      {next && (
        <div className="-mt-1 flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-base font-bold leading-snug text-foreground">
              <DotPair
                first={<InlineNumerals>{next.name}</InlineNumerals>}
                second={
                  load && (
                    <span className="whitespace-nowrap">
                      <InlineNumerals>{load}</InlineNumerals>
                    </span>
                  )
                }
              />
            </p>
            <p className="mt-0.5 text-sm font-medium text-foreground/80">
              <InlineNumerals>{next.place}</InlineNumerals>
            </p>
          </div>
          <ExerciseThumb
            exerciseId={next.exerciseId || next.name}
            className="-my-2 h-[70px] w-[88px] overflow-visible rounded-none"
          />
        </div>
      )}
      <div
        className={cn(
          "flex flex-wrap items-center gap-x-3 gap-y-1 text-sm font-semibold text-foreground",
          next && "mt-3"
        )}
      >
        {share !== null && (
          <span
            aria-hidden="true"
            className="h-1 min-w-[4em] flex-1 overflow-hidden rounded-full bg-foreground/18"
          >
            <span
              className="block h-full rounded-full bg-linear-to-r from-lifting to-lifting-strong"
              style={{ width: `${share * 100}%` }}
            />
          </span>
        )}
        <p className="whitespace-nowrap">
          <InlineNumerals>
            {share !== null ? `${sets}/${totalSets} sets · ${clock}` : clock}
          </InlineNumerals>
        </p>
      </div>
      <Button
        variant="neutral"
        fullWidth
        className="pointer-events-auto mt-4 text-base"
        onClick={() => {
          // A run carries on as its page opens, so its voice cues are
          // unlocked inside this tap, as Start's are.
          if (sport === "run" && at === "going") unlockSpeech();
          haptic();
          onResume();
        }}
      >
        {at === "going" && (
          <Play className="size-4 fill-current" aria-hidden="true" />
        )}
        {ACTION[sport][at]}
      </Button>
    </div>
  );
}

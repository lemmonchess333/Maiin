import SectionLabel from "@/components/ui/SectionLabel";
import { Dumbbell, Footprints, Flame } from "lucide-react";
import type { WeekPulse } from "@/lib/weeklyReviewViewModel";
import { storedKmLabel } from "@/lib/runLabels";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import { THEME } from "@/lib/theme";

/**
 * "Your week so far" for a week already read: the run finish screen's,
 * which reads the week itself, once, because its plan row counts the same
 * runs. The lift's finish screen draws its week as Home's segments on its
 * first screen instead (`FinishWeek`, owner, 29 November 2026).
 *
 * Its own file because the run finish screen loads it lazily: from the
 * card that read the week for the lift's finish it brought the hook's
 * chunk with it, and with that the workout finish screen's files, all
 * preloaded on a run's screen.
 */
export default function WeekPulseView({ pulse }: { pulse: WeekPulse | null }) {
  // Before the early return — a hook cannot sit behind one.
  const unit = useDistanceUnit();
  if (!pulse) return null;

  return (
    <div className="p-4 rounded-2xl bg-card space-y-2 surface-flat">
      <SectionLabel>Your week so far</SectionLabel>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
        {pulse.lifts && (
          <span className="inline-flex items-center gap-1.5 text-sm text-foreground">
            <Dumbbell className="size-4 text-lifting" aria-hidden="true" />
            <span>
              <span className="font-mono tabular-nums">
                {pulse.lifts.done}
                {pulse.lifts.planned !== null && ` of ${pulse.lifts.planned}`}
              </span>{" "}
              <span className="text-muted-foreground">
                {pulse.lifts.done === 1 && pulse.lifts.planned === null
                  ? "lift"
                  : "lifts"}
              </span>
            </span>
          </span>
        )}
        {pulse.runs && (
          <span className="inline-flex items-center gap-1.5 text-sm text-foreground">
            <Footprints className="size-4 text-running" aria-hidden="true" />
            <span>
              <span className="font-mono tabular-nums">
                {/* Stored KILOMETRES — a bare `km` here showed a miles
                    reader the metric figure. */}
                {storedKmLabel(pulse.runs.km, unit, true, 1)}
                {pulse.runs.planned !== null &&
                  ` · ${pulse.runs.count} of ${pulse.runs.planned}`}
              </span>{" "}
              <span className="text-muted-foreground">
                {pulse.runs.planned !== null
                  ? "runs"
                  : pulse.runs.count === 1
                    ? "run"
                    : "runs"}
              </span>
            </span>
          </span>
        )}
        {pulse.streak !== null && (
          <span className="inline-flex items-center gap-1.5 text-sm text-foreground">
            {/* The streak's flame is brand purple, as Home's streak pill
                draws it (StreakFlame). Amber is the warning register and
                orange the food's. */}
            <Flame
              className="size-4"
              style={{ color: THEME.brand }}
              aria-hidden="true"
            />
            <span>
              <span className="font-mono tabular-nums">{pulse.streak}</span>{" "}
              <span className="text-muted-foreground">day streak</span>
            </span>
          </span>
        )}
      </div>
    </div>
  );
}

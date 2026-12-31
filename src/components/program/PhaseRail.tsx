/**
 * PhaseRail — the Base · Build · Taper · Race rail.
 *
 * The planner's preview, before the plan has weeks to draw
 * (RaceGoalPlanner, highlights week 0). The saved race card draws the same
 * phases a week at a time (`SeasonRail`, below).
 *
 * The labels mirror the engine's real phases (getPhaseForWeek) — no invented
 * "Peak" segment, so the active highlight always maps to a phase the scheduler
 * can emit. Coral (running) accent only.
 */
import { cn } from "@/lib/utils";

/** The engine's real phases (getPhaseForWeek), ordered for the rail. */
const PHASE_RAIL = ["Base", "Build", "Taper", "Race"] as const;

interface PhaseRailProps {
  /** Phase to highlight ("Base" | "Build" | "Taper" | "Race"), or null for none. */
  activePhase: string | null;
  className?: string;
}

export default function PhaseRail({ activePhase, className }: PhaseRailProps) {
  return (
    <div
      className={cn(
        "grid grid-cols-4 gap-1 text-micro text-muted-foreground",
        className
      )}
      aria-hidden="true"
    >
      {PHASE_RAIL.map((label) => (
        <span
          key={label}
          className={cn(
            "text-center",
            label === activePhase && "font-bold text-running-strong"
          )}
        >
          {label}
        </span>
      ))}
    </div>
  );
}

/**
 * The season on the saved race card: a segment a week, in its phase, with
 * the phase named under its own weeks. Four equal columns under a plain bar
 * put "Taper" at three quarters of a plan whose taper is its last tenth, so
 * the bar and its names disagreed about where the runner was.
 */
export function SeasonRail({
  phases,
  currentWeek,
  namesPhase = true,
}: {
  phases: readonly { label: string; weeks: number }[];
  /** 0-based. */
  currentWeek: number;
  /** False in a week that is not trained as its phase: the ones kept easy
   *  after a marathon. The week is still marked, and no phase is. */
  namesPhase?: boolean;
}) {
  const starts = phases.map((_, i) =>
    phases.slice(0, i).reduce((sum, phase) => sum + phase.weeks, 0)
  );
  return (
    <div className="flex gap-[2px]" aria-hidden="true">
      {phases.map((phase, i) => {
        const active =
          namesPhase &&
          currentWeek >= starts[i] &&
          currentWeek < starts[i] + phase.weeks;
        return (
          /* As wide as its weeks, and never narrower than its name: race
             week is one of twenty. */
          <div
            key={phase.label + starts[i]}
            className="min-w-max space-y-2"
            style={{ flex: `${phase.weeks} 1 0px` }}
          >
            <div className="flex gap-[2px]">
              {Array.from({ length: phase.weeks }, (_, w) => {
                const week = starts[i] + w;
                return (
                  <span
                    key={week}
                    data-season-week={
                      week === currentWeek
                        ? "now"
                        : week < currentWeek
                          ? "done"
                          : "ahead"
                    }
                    className={cn(
                      "h-2 min-w-px flex-1 rounded-[2px]",
                      week === currentWeek
                        ? "bg-running"
                        : week < currentWeek
                          ? "bg-running/45"
                          : "track-cut"
                    )}
                  />
                );
              })}
            </div>
            <p
              /* No larger than 16 px: at twice the text on a 320 px phone
                 the four names ran into each other and past the card. The
                 week's own name stands under them at full size. */
              className={cn(
                "pe-1 text-[length:min(var(--text-xs),16px)] leading-[1.35]",
                active
                  ? "font-semibold text-running-strong"
                  : "text-muted-foreground"
              )}
            >
              {phase.label}
            </p>
          </div>
        );
      })}
    </div>
  );
}

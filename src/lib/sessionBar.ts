import type { SessionsInFlight } from "@/hooks/useSessionsInFlight";
import { RESUME_PARAM } from "@/lib/resumeParam";
import type { SessionInProgress } from "@/lib/sessionsInFlight";
import { standing } from "@/lib/sessionStanding";
import { formatClock } from "@/utils/formatters";

/** What the bar over the tabs says of the session that waits. */
export interface SessionBar {
  sport: "run" | "lift";
  title: string;
  detail: string;
  /** What the tap does, and where it goes. A finished run is the one that
   *  can be lost, so its button is the solid one. */
  action: "Review & save" | "Resume" | "Finish" | "View";
  to: string;
  /** Still going: its clock ticks and its icon breathes. */
  live: boolean;
  /** 0 to 1, when there is something to measure against. */
  progress: number | null;
}

type Run = NonNullable<SessionsInFlight["run"]>;

/** Whether the run's clock is moving now, from its own last word. */
export function runTicks(run: Run | null): boolean {
  return (
    run?.phase === "active" &&
    run.isRunning === true &&
    Number.isFinite(run.lastWriteAt)
  );
}

function runBar(run: Run, now: number): SessionBar {
  const live = runTicks(run);
  const seconds = live
    ? run.accumulatedSeconds +
      Math.max(0, Math.floor((now - run.lastWriteAt) / 1000))
    : run.accumulatedSeconds;
  const clock = formatClock(seconds);
  if (run.phase === "finished")
    return {
      sport: "run",
      title: "Run finished",
      detail: `${clock}\u00a0· not\u00a0saved`,
      action: "Review & save",
      to: "/run-summary",
      live: false,
      progress: null,
    };
  const target = run.config?.target;
  const goal =
    target?.type === "time" &&
    typeof target.value === "number" &&
    target.value > 0
      ? target.value
      : null;
  return {
    sport: "run",
    title: run.phase === "paused" ? "Run paused" : "Run in progress",
    detail: clock,
    action: live ? "View" : "Resume",
    to: `/run?${RESUME_PARAM}=1`,
    live,
    progress: goal === null ? null : Math.min(1, seconds / goal),
  };
}

function workoutBar(workout: SessionInProgress): SessionBar {
  const done = workout.sets ?? 0;
  const total = workout.totalSets ?? 0;
  const clock = formatClock(workout.elapsedSeconds);
  return {
    sport: "lift",
    title: workout.name,
    detail: done > 0 ? `${done}/${total}\u00a0sets\u00a0· ${clock}` : clock,
    // Every set done: what is left is to finish it, as Home and Train say.
    action: standing(workout) === "ready to finish" ? "Finish" : "Resume",
    to: workout.resumeTarget,
    live: false,
    progress: total > 0 ? done / total : null,
  };
}

/** The session that waits, a run before a workout, or nothing. The workout
 *  is one Resume can open (`useWorkoutToResume`). */
export function sessionBar(
  { run, workout }: { run: Run | null; workout: SessionInProgress | null },
  now: number
): SessionBar | null {
  if (run) return runBar(run, now);
  return workout && workoutBar(workout);
}

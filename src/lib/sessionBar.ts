import type { SessionsInFlight } from "@/hooks/useSessionsInFlight";
import { emptyWorkoutDraftSession } from "@/features/program/emptyWorkout";
import { draftRoutineId } from "@/features/program/routineSession";
import { liftDayTitle } from "@/lib/liftDayLabel";
import { RESUME_PARAM } from "@/lib/resumeParam";
import { formatClock } from "@/utils/formatters";

/** What the bar over the tabs says of the session that waits. */
export interface SessionBar {
  sport: "run" | "lift";
  title: string;
  detail: string;
  /** What the tap does, and where it goes. A finished run is the one that
   *  can be lost, so its button is the solid one. */
  action: "Review & save" | "Resume" | "View";
  to: string;
  /** Still going: its clock ticks and its icon breathes. */
  live: boolean;
  /** 0 to 1, when there is something to measure against. */
  progress: number | null;
}

type Run = NonNullable<SessionsInFlight["run"]>;
type Draft = SessionsInFlight["drafts"][number];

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

function draftBar(
  draft: Draft,
  routines: SessionsInFlight["routines"]
): SessionBar | null {
  const sets = (draft.setLogs ?? []).flat().filter((s) => s.type !== "warmup");
  const done = sets.filter((s) => s.completed).length;
  const clock = formatClock(draft.elapsedSeconds);
  const bar = (title: string, to: string): SessionBar => ({
    sport: "lift",
    title,
    detail:
      done > 0 ? `${done}/${sets.length}\u00a0sets\u00a0· ${clock}` : clock,
    action: "Resume",
    to,
    live: false,
    progress: sets.length > 0 ? done / sets.length : null,
  });
  const name =
    draft.dayLabel ||
    liftDayTitle(draft.prescription?.dayName ?? "").title ||
    "Workout in progress";
  const empty = emptyWorkoutDraftSession(draft);
  if (empty)
    return bar(
      name,
      `/empty-workout?session=${encodeURIComponent(empty)}&${RESUME_PARAM}=1`
    );
  const routineId = draftRoutineId(draft);
  if (routineId) {
    const routine = routines.get(routineId);
    return routine
      ? bar(
          routine.name,
          `/routine/${encodeURIComponent(routineId)}?${RESUME_PARAM}=1`
        )
      : null;
  }
  return typeof draft.dayIndex === "number" && draft.dayIndex >= 0
    ? bar(name, `/program?day=${draft.dayIndex}&${RESUME_PARAM}=1`)
    : null;
}

/** The session that waits, a run before a workout, or nothing. */
export function sessionBar(
  {
    run,
    drafts,
    routines,
  }: Pick<SessionsInFlight, "run" | "drafts" | "routines">,
  now: number
): SessionBar | null {
  if (run) return runBar(run, now);
  const newest = drafts
    .filter((d) => !d.completionPending)
    .sort((a, b) => (b.savedAt ?? 0) - (a.savedAt ?? 0))[0];
  return newest ? draftBar(newest, routines) : null;
}

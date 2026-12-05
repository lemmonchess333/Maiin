import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import { useSessionsInFlight } from "@/hooks/useSessionsInFlight";
import { emptyWorkoutDraftSession } from "@/features/program/emptyWorkout";
import { draftRoutineId } from "@/features/program/routineSession";
import { RESUME_PARAM } from "@/lib/resumeParam";
import { haptic } from "@/lib/haptic";

function formatElapsed(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds || 0));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  if (h > 0) return `${h}h ${m}m`;
  return m > 0 ? `${m}m` : "<1m";
}

function isHiddenPath(pathname: string): boolean {
  return (
    pathname === "/" ||
    pathname === "/program" ||
    pathname === "/run" ||
    pathname === "/upgrade" ||
    pathname.startsWith("/empty-workout") ||
    pathname.startsWith("/routine/")
  );
}

/**
 * Global active-session mini-bar docked above the bottom tab bar whenever a
 * lift or run is in flight and the athlete switches to another tab (Food,
 * Progress, Social, Settings). Home and Train already render their full
 * in-progress strips, so the bar stays quiet on those routes.
 */
export default function ActiveSessionMiniBar({
  uid,
  pathname,
}: {
  uid: string | null;
  pathname: string;
}) {
  const inFlight = useSessionsInFlight(uid);

  if (!uid || isHiddenPath(pathname)) return null;

  let target: {
    sport: "run" | "lift";
    label: string;
    detail: string;
    to: string;
  } | null = null;

  if (inFlight.run) {
    const reviewPending = inFlight.run.phase === "finished";
    target = {
      sport: "run",
      label: reviewPending ? "Finish saving run" : "Run in progress",
      detail: formatElapsed(inFlight.run.accumulatedSeconds),
      to: reviewPending ? "/run-summary" : `/run?${RESUME_PARAM}=1`,
    };
  } else {
    const activeDraft = [...inFlight.drafts]
      .filter((d) => !d.completionPending)
      .sort((a, b) => (b.savedAt ?? 0) - (a.savedAt ?? 0))[0];

    if (activeDraft) {
      const setsDone = (activeDraft.setLogs ?? []).reduce(
        (sum, exSets) =>
          sum +
          exSets.filter((s) => s.completed && s.type !== "warmup").length,
        0
      );
      const detail =
        setsDone > 0
          ? `${setsDone} ${setsDone === 1 ? "set" : "sets"} · ${formatElapsed(activeDraft.elapsedSeconds)}`
          : formatElapsed(activeDraft.elapsedSeconds);
      const emptySessionId = emptyWorkoutDraftSession(activeDraft);
      const routineId = draftRoutineId(activeDraft);

      if (emptySessionId) {
        target = {
          sport: "lift",
          label: activeDraft.prescription?.dayName || "Workout in progress",
          detail,
          to: `/empty-workout?session=${encodeURIComponent(emptySessionId)}&${RESUME_PARAM}=1`,
        };
      } else if (routineId) {
        const routine = inFlight.routines.get(routineId);
        if (routine) {
          target = {
            sport: "lift",
            label: routine.name,
            detail,
            to: `/routine/${encodeURIComponent(routineId)}?${RESUME_PARAM}=1`,
          };
        }
      } else if (
        typeof activeDraft.dayIndex === "number" &&
        activeDraft.dayIndex >= 0
      ) {
        target = {
          sport: "lift",
          label: activeDraft.prescription?.dayName || "Workout in progress",
          detail,
          to: `/program?day=${activeDraft.dayIndex}&${RESUME_PARAM}=1`,
        };
      }
    }
  }

  if (!target) return null;

  return (
    <div
      className="fixed left-0 right-0 z-30 lg:left-56 px-4 pointer-events-none"
      style={{
        bottom: "calc(var(--tab-bar-height) + var(--safe-bottom) + 8px)",
      }}
    >
      <div className="max-w-md md:max-w-lg lg:max-w-2xl mx-auto">
        <Link
          to={target.to}
          onClick={() => haptic("light")}
          className="pointer-events-auto flex min-h-[44px] items-center gap-2.5 rounded-xl bg-card px-3.5 py-2 border border-border/70 shadow-sm active:scale-[0.98] transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span
            aria-hidden="true"
            className={
              target.sport === "run"
                ? "size-2.5 shrink-0 rounded-full bg-running"
                : "size-2.5 shrink-0 rounded-full bg-lifting"
            }
          />
          <span className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">
            {target.label}
          </span>
          <span className="shrink-0 text-xs font-mono tabular-nums text-muted-foreground">
            {target.detail}
          </span>
          <span className="shrink-0 text-xs font-semibold text-foreground">
            Resume
          </span>
          <ChevronRight
            className="size-4 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
        </Link>
      </div>
    </div>
  );
}

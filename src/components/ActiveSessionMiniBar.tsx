import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import { useSessionsInFlight } from "@/hooks/useSessionsInFlight";
import { emptyWorkoutDraftSession } from "@/features/program/emptyWorkout";
import { draftRoutineId } from "@/features/program/routineSession";
import { RESUME_PARAM } from "@/lib/resumeParam";
import { liftDayTitle } from "@/lib/liftDayLabel";
import { haptic } from "@/lib/haptic";
import { cn } from "@/lib/utils";
import { formatClock, formatDuration } from "@/utils/formatters";

function isHiddenPath(pathname: string): boolean {
  return (
    pathname === "/" ||
    pathname === "/program" ||
    pathname.startsWith("/program/lift") ||
    pathname.startsWith("/program/run") ||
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
 *
 * When a run is actively running (not paused or waiting for finish review),
 * the elapsed timer ticks live every second from `accumulatedSeconds` +
 * `lastWriteAt`, and a 2px sport-coded progress hairline tracks sets done
 * (lifts) or target duration (timed runs).
 */
export default function ActiveSessionMiniBar({
  uid,
  pathname,
}: {
  uid: string | null;
  pathname: string;
}) {
  const inFlight = useSessionsInFlight(uid);
  const hidden = !uid || isHiddenPath(pathname);
  const activeRun = !hidden ? inFlight.run : null;
  const runIsTicking = Boolean(
    activeRun &&
      activeRun.phase === "active" &&
      activeRun.isRunning &&
      typeof activeRun.lastWriteAt === "number" &&
      Number.isFinite(activeRun.lastWriteAt)
  );

  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (!runIsTicking) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [runIsTicking]);

  let target: {
    sport: "run" | "lift";
    label: string;
    detail: string;
    to: string;
    live: boolean;
    progress: number | null;
  } | null = null;

  if (!hidden && activeRun) {
    const reviewPending = activeRun.phase === "finished";
    const liveSeconds = runIsTicking
      ? activeRun.accumulatedSeconds +
        Math.max(0, Math.floor((nowMs - activeRun.lastWriteAt) / 1000))
      : activeRun.accumulatedSeconds;
    const targetTimeSeconds =
      activeRun.config?.target?.type === "time" &&
      typeof activeRun.config.target.value === "number" &&
      activeRun.config.target.value > 0
        ? activeRun.config.target.value
        : null;
    target = {
      sport: "run",
      label: reviewPending
        ? "Finish saving run"
        : activeRun.phase === "paused"
          ? "Run paused"
          : "Run in progress",
      detail: runIsTicking
        ? formatClock(liveSeconds)
        : formatDuration(activeRun.accumulatedSeconds),
      to: reviewPending ? "/run-summary" : `/run?${RESUME_PARAM}=1`,
      live: runIsTicking,
      progress:
        targetTimeSeconds !== null
          ? Math.min(1, Math.max(0, liveSeconds / targetTimeSeconds))
          : null,
    };
  } else if (!hidden) {
    const activeDraft = [...inFlight.drafts]
      .filter((d) => !d.completionPending)
      .sort((a, b) => (b.savedAt ?? 0) - (a.savedAt ?? 0))[0];

    if (activeDraft) {
      let setsDone = 0;
      let totalWorkingSets = 0;
      for (const exSets of activeDraft.setLogs ?? []) {
        for (const s of exSets) {
          if (s.type === "warmup") continue;
          totalWorkingSets += 1;
          if (s.completed) setsDone += 1;
        }
      }
      const elapsed = formatDuration(activeDraft.elapsedSeconds);
      const detail =
        setsDone > 0 && totalWorkingSets > 0
          ? `${setsDone}/${totalWorkingSets} sets · ${elapsed}`
          : setsDone > 0
            ? `${setsDone} ${setsDone === 1 ? "set" : "sets"} · ${elapsed}`
            : elapsed;
      const progress =
        totalWorkingSets > 0
          ? Math.min(1, Math.max(0, setsDone / totalWorkingSets))
          : null;
      const emptySessionId = emptyWorkoutDraftSession(activeDraft);
      const routineId = draftRoutineId(activeDraft);
      const cleanLiftLabel =
        liftDayTitle(activeDraft.prescription?.dayName ?? "").title ||
        "Workout in progress";

      if (emptySessionId) {
        target = {
          sport: "lift",
          label: cleanLiftLabel,
          detail,
          to: `/empty-workout?session=${encodeURIComponent(emptySessionId)}&${RESUME_PARAM}=1`,
          live: false,
          progress,
        };
      } else if (routineId) {
        const routine = inFlight.routines.get(routineId);
        if (routine) {
          target = {
            sport: "lift",
            label: routine.name,
            detail,
            to: `/routine/${encodeURIComponent(routineId)}?${RESUME_PARAM}=1`,
            live: false,
            progress,
          };
        }
      } else if (
        typeof activeDraft.dayIndex === "number" &&
        activeDraft.dayIndex >= 0
      ) {
        target = {
          sport: "lift",
          label: cleanLiftLabel,
          detail,
          to: `/program?day=${activeDraft.dayIndex}&${RESUME_PARAM}=1`,
          live: false,
          progress,
        };
      }
    }
  }

  const visible = target !== null;
  useEffect(() => {
    if (typeof document === "undefined") return;
    if (visible) {
      document.documentElement.style.setProperty("--mini-bar-height", "60px");
    } else {
      document.documentElement.style.removeProperty("--mini-bar-height");
    }
    return () => {
      document.documentElement.style.removeProperty("--mini-bar-height");
    };
  }, [visible]);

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
          className="bottom-nav-frost pointer-events-auto relative overflow-hidden flex min-h-[44px] items-center gap-2.5 rounded-2xl px-3.5 py-2 motion-safe:active:scale-[0.98] motion-safe:transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <span
            aria-hidden="true"
            className={cn(
              "size-2.5 shrink-0 rounded-full",
              target.sport === "run" ? "bg-running" : "bg-lifting",
              target.live && "motion-safe:animate-pulse"
            )}
          />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold leading-tight text-foreground">
              {target.label}
            </span>
            <span
              data-testid="mini-bar-detail"
              className="mt-0.5 block truncate text-xs font-mono tabular-nums leading-tight text-muted-foreground"
            >
              {target.detail}
            </span>
          </span>
          <span className="shrink-0 text-xs font-semibold text-foreground">
            Resume
          </span>
          <ChevronRight
            className="size-4 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
          {target.progress !== null && target.progress > 0 && (
            <span
              aria-hidden="true"
              data-testid="mini-bar-progress"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] bg-muted/60"
            >
              <span
                className={cn(
                  "block h-full motion-safe:transition-[width] motion-safe:duration-300",
                  target.sport === "run" ? "bg-running" : "bg-lifting"
                )}
                style={{ width: `${Math.round(target.progress * 100)}%` }}
              />
            </span>
          )}
        </Link>
      </div>
    </div>
  );
}

/**
 * Pure view-model helpers for the Hybrid Training Path (Move #4):
 *
 *  - `weekRoleNote`: concise 1-line coaching context for any scrubbed week on
 *    `PlanShapeChart` (race week, taper trim, lighter/step-back trough, build).
 *  - `buildWeekRhythm`: maps `WorkspaceDay[]` into the week's relative
 *    lift/run loads, completion flags, double-day markers, and a calm 1-line
 *    leg-spacing / hybrid balance insight. `/program/plan` says the insight
 *    when it is a warning.
 *  - `buildMoveRunPreview`: projects the 7-day week rhythm when moving a
 *    scheduled run to a candidate weekday in `MoveRunSheet`.
 *
 * Zero Firestore reads — derived strictly from already-fetched plan state.
 */
import type {
  PlanShapeOutline,
  PlanShapeWeek,
} from "@/features/program/planShapeLayout";
import type { ScheduledRunDay } from "@/features/program/programTypes";
import { parseLocalDate, weekPosition } from "@/lib/dateHelpers";
import { getScheduledRunStatus, isNotThisWeek } from "@/lib/scheduledRunStatus";
import {
  isDemandingScheduledRun,
  isLongScheduledRun,
  runTypeOnTheDay,
} from "@/lib/runSpacing";
import type { ScheduleDay } from "@/lib/scheduleUtils";
import type {
  WorkspaceActivity,
  WorkspaceDay,
} from "@/lib/trainingPlanWorkspace";
import { formatShortWeekday } from "@/utils/formatters";

/** Relative visual weight (0..1) of a planned/completed activity for the
 *  7-day choreography capsules. */
function activityWeight(activity: WorkspaceActivity): number {
  if (activity.kind === "lift") return 0.68;
  const t = activity.runDay && runTypeOnTheDay(activity.runDay);
  if (t === "race" || t === "long") return 1;
  if (t === "tempo" || t === "intervals") return 0.76;
  return 0.46;
}

function isHardRunActivity(activity: WorkspaceActivity): boolean {
  if (activity.kind !== "run") return false;
  return (
    !!activity.runDay &&
    (isDemandingScheduledRun(activity.runDay) ||
      isLongScheduledRun(activity.runDay))
  );
}

export interface WeekRhythmDay {
  dateKey: string;
  dayIndex: number;
  shortLabel: string;
  dayNumber: number;
  isToday: boolean;
  beforeStart: boolean;
  hasLift: boolean;
  hasRun: boolean;
  isDouble: boolean;
  isRest: boolean;
  liftDone: boolean;
  runDone: boolean;
  allDone: boolean;
  hasHardRun: boolean;
  /** Normalised capsule heights (0..1) relative to the week's heaviest day. */
  liftRatio: number;
  runRatio: number;
}

export interface WeekSpacingInsight {
  tone: "hybrid" | "lift" | "run" | "warn";
  text: string;
}

export interface WeekRhythmModel {
  days: WeekRhythmDay[];
  hasAnyLift: boolean;
  hasAnyRun: boolean;
  spacingInsight: WeekSpacingInsight | null;
}

/**
 * Concise 1-line coaching summary for any scrubbed week in `PlanShapeChart`.
 * Grounded purely in the real `PlanShapeWeek` flags emitted by the engine.
 */
export function weekRoleNote(
  outline: Pick<PlanShapeOutline, "kind">,
  week: Pick<
    PlanShapeWeek,
    | "phase"
    | "raceWeek"
    | "lighter"
    | "runStepBack"
    | "returnNote"
    | "easing"
    | "liftSessions"
    | "runs"
    | "longKm"
  >
): string | null {
  const hasLift = week.liftSessions > 0;
  const hasRun = week.runs > 0;
  // The week off after a marathon has no run, and says why.
  if (week.returnNote && week.easing) return week.returnNote;
  if (!hasLift && !hasRun) return null;

  if (week.raceWeek || week.phase === "race") {
    return hasLift
      ? "Race week: one short maintenance lift and light shakeouts before race day."
      : "Race week: short shakeouts to stay sharp for race day.";
  }

  if (week.returnNote && hasRun) return week.returnNote;

  if (week.phase === "taper") {
    return hasLift
      ? "Taper: running mileage and lifting sets both trim back so legs arrive fresh."
      : "Taper: mileage drops while intensity stays crisp so legs arrive fresh.";
  }

  if (week.lighter && week.runStepBack && hasLift && hasRun) {
    return "Step-back week: fewer lifting sets and lighter running to absorb recent load.";
  }

  if (week.lighter && hasLift) {
    return hasRun
      ? "Lighter lifting week: fewer sets at working weights while running stays on track."
      : "Lighter week: fewer sets at working weights to clear fatigue and lock in strength.";
  }

  if (week.runStepBack && hasRun) {
    return hasLift
      ? "Run step-back week: mileage eases slightly while strength holds steady."
      : "Step-back week: mileage eases slightly to absorb recent aerobic load.";
  }

  if (week.phase === "build") {
    return hasLift && hasRun
      ? "Build week: endurance volume climbs while compound strength holds steady."
      : "Build week: key race-specific workouts and aerobic volume climb.";
  }

  if (week.phase === "base") {
    return hasLift && hasRun
      ? "Base week: steady lifting rhythm paired with aerobic mileage."
      : "Base week: building consistent aerobic foundation.";
  }

  if (outline.kind === "rolling") {
    return hasLift && hasRun
      ? "Balanced hybrid week across strength and running."
      : "Steady aerobic progression inside your 4-week cycle.";
  }

  return "Progressive strength week inside your 4-week cycle.";
}

/** A run taken out of a crowded week is not on its day any more (D1). */
const inTheWeek = (activity: WorkspaceActivity) =>
  activity.completed || !activity.runDay || !isNotThisWeek(activity.runDay);

/**
 * Builds the 7-day Mon–Sun hybrid choreography strip model and a calm 1-line
 * spacing insight directly from `buildTrainingPlanWorkspace`'s days.
 */
export function buildWeekRhythm(
  days: readonly WorkspaceDay[]
): WeekRhythmModel {
  const raw = days.map((day) => {
    const active = day.beforeStart
      ? []
      : day.activities.filter((a) => !a.notDone && inTheWeek(a));
    const lifts = active.filter((a) => a.kind === "lift");
    const runs = active.filter((a) => a.kind === "run");
    const liftLoad = lifts.reduce((sum, a) => sum + activityWeight(a), 0);
    const runLoad = runs.reduce((sum, a) => sum + activityWeight(a), 0);
    const hasLift = lifts.length > 0;
    const hasRun = runs.length > 0;
    const isRest = !hasLift && !hasRun;
    const liftDone = hasLift && lifts.every((a) => a.completed);
    const runDone = hasRun && runs.every((a) => a.completed);
    const allDone = !isRest && active.every((a) => a.completed);
    const hasHardRun = runs.some(isHardRunActivity);
    const legsToDo = lifts.some((a) => a.loadsLegs && !a.completed);
    const parsed = parseLocalDate(day.dateKey);

    return {
      dateKey: day.dateKey,
      dayIndex: day.dayIndex,
      shortLabel: formatShortWeekday(parsed),
      dayNumber: parsed.getDate(),
      isToday: day.isToday,
      beforeStart: day.beforeStart,
      hasLift,
      hasRun,
      isDouble: hasLift && hasRun,
      isRest,
      liftDone,
      runDone,
      allDone,
      hasHardRun,
      legsToDo,
      liftLoad,
      runLoad,
    };
  });

  const maxLoad = Math.max(1, ...raw.map((d) => d.liftLoad + d.runLoad));

  const rhythmDays: WeekRhythmDay[] = raw.map((d) => ({
    dateKey: d.dateKey,
    dayIndex: d.dayIndex,
    shortLabel: d.shortLabel,
    dayNumber: d.dayNumber,
    isToday: d.isToday,
    beforeStart: d.beforeStart,
    hasLift: d.hasLift,
    hasRun: d.hasRun,
    isDouble: d.isDouble,
    isRest: d.isRest,
    liftDone: d.liftDone,
    runDone: d.runDone,
    allDone: d.allDone,
    hasHardRun: d.hasHardRun,
    liftRatio: d.liftLoad > 0 ? Math.max(0.26, d.liftLoad / maxLoad) : 0,
    runRatio: d.runLoad > 0 ? Math.max(0.26, d.runLoad / maxLoad) : 0,
  }));

  const hasAnyLift = rhythmDays.some((d) => d.hasLift);
  const hasAnyRun = rhythmDays.some((d) => d.hasRun);
  // What the plan put on each day, whether or not it was done. A lift not
  // done draws no capsule, but the day was its day all the same: left out,
  // a lift and a run on one Tuesday read as "separate days", and its own
  // day as a recovery day.
  const kindsOn = (day: WorkspaceDay) =>
    new Set(
      day.beforeStart
        ? []
        : day.activities.filter(inTheWeek).map((activity) => activity.kind)
    );
  const spacingInsight = computeSpacingInsight(
    rhythmDays,
    hasAnyLift,
    hasAnyRun,
    {
      clearDays: days.filter((d) => !d.beforeStart && kindsOn(d).size === 0)
        .length,
      separate: days.every((d) => kindsOn(d).size < 2),
      legs: raw.map((d) => d.legsToDo),
      legsAfterRun: raw.some(
        (d, i) => d.isToday && d.legsToDo && days[i].hardRunYesterday
      ),
    }
  );

  return {
    days: rhythmDays,
    hasAnyLift,
    hasAnyRun,
    spacingInsight,
  };
}

function computeSpacingInsight(
  days: readonly WeekRhythmDay[],
  hasAnyLift: boolean,
  hasAnyRun: boolean,
  planned: {
    /** Days the plan put nothing on. */
    clearDays: number;
    /** No day held both a lift and a run. */
    separate: boolean;
    legs: readonly boolean[];
    legsAfterRun: boolean;
  }
): WeekSpacingInsight | null {
  if (!hasAnyLift && !hasAnyRun) return null;

  // A real effort followed by leg work today comes before advice
  // about the rest of the week. A plan alone can't tell us it happened.
  if (planned.legsAfterRun)
    return {
      tone: "warn",
      text: "You ran hard yesterday. You can take today’s leg workout easier.",
    };

  // Back-to-back demanding runs.
  for (let i = 0; i < days.length - 1; i++) {
    if (days[i].hasHardRun && days[i + 1].hasHardRun) {
      return {
        tone: "warn",
        text: `Demanding runs are on days in a row (${days[i].shortLabel} and ${days[i + 1].shortLabel}). Moving one leaves fresher legs.`,
      };
    }
  }

  const restCount = planned.clearDays;

  if (hasAnyLift && hasAnyRun) {
    for (const [i, day] of days.entries()) {
      if (!planned.legs[i]) continue;
      if (day.hasHardRun)
        return {
          tone: "warn",
          text: `${day.shortLabel} has a hard run and a leg workout. Leave time to recover between them.`,
        };
      const next = days[i + 1];
      if (next?.hasHardRun && !next.runDone)
        return {
          tone: "warn",
          text: `${day.shortLabel} works your legs before ${next.shortLabel}’s hard run. Keep the lift lighter if you need to.`,
        };
      const previous = days[i - 1];
      if (previous?.hasHardRun && !previous.runDone)
        return {
          tone: "warn",
          text: `${previous.shortLabel}’s hard run comes just before ${day.shortLabel}’s leg workout. Go lighter if you need to.`,
        };
    }
    const stackedHard = days.find((d) => d.hasLift && d.hasHardRun);
    if (stackedHard) {
      const nextDay = days[days.indexOf(stackedHard) + 1];
      if (nextDay?.isRest) {
        return {
          tone: "hybrid",
          text: `${stackedHard.shortLabel} pairs a demanding run and a lift so ${nextDay.shortLabel} stays full recovery.`,
        };
      }
      return {
        tone: "hybrid",
        text: `${stackedHard.shortLabel} shares a demanding run and a lift. Keep the effort steady and eat between them.`,
      };
    }

    const doubleDay = days.find((d) => d.isDouble);
    if (doubleDay) {
      return {
        tone: "hybrid",
        text: `${doubleDay.shortLabel} pairs an easy run with lifting, keeping ${restCount} ${restCount === 1 ? "day" : "days"} clear for recovery.`,
      };
    }

    if (!planned.separate)
      return restCount > 0
        ? {
            tone: "hybrid",
            text: `${restCount} recovery ${restCount === 1 ? "day" : "days"} built in this week.`,
          }
        : null;

    return {
      tone: "hybrid",
      text:
        restCount > 0
          ? `Lifts and runs sit on separate days with ${restCount} recovery ${restCount === 1 ? "day" : "days"} built in.`
          : "Lifts and runs alternate on separate days across the week.",
    };
  }

  if (hasAnyLift) {
    const liftCount = days.filter((d) => d.hasLift).length;
    return {
      tone: "lift",
      text:
        restCount > 0
          ? `${liftCount} ${liftCount === 1 ? "lift" : "lifts"} spaced around ${restCount} recovery ${restCount === 1 ? "day" : "days"}.`
          : `${liftCount} lifting ${liftCount === 1 ? "session" : "sessions"} scheduled across the week.`,
    };
  }

  const hardRuns = days.filter((d) => d.hasHardRun);
  if (hardRuns.length >= 2) {
    return {
      tone: "run",
      text: `Demanding runs (${hardRuns[0].shortLabel} and ${hardRuns[hardRuns.length - 1].shortLabel}) have easy or rest days between them.`,
    };
  }
  return {
    tone: "run",
    text:
      restCount > 0
        ? `Runs spaced across the week with ${restCount} rest ${restCount === 1 ? "day" : "days"}.`
        : "Balanced aerobic mileage across the week.",
  };
}

export interface MoveRunPreviewSlot {
  dayIndex: number;
  shortLabel: string;
  hasLift: boolean;
  hasRun: boolean;
  isSource: boolean;
  isTarget: boolean;
}

const WEEKDAY_SHORT = [
  "Sun",
  "Mon",
  "Tue",
  "Wed",
  "Thu",
  "Fri",
  "Sat",
] as const;

/**
 * Projects a 7-day Mon–Sun preview strip for `MoveRunSheet` showing where
 * lifts and runs land when moving `source` to `targetDayIndex`.
 */
export function buildMoveRunPreview(
  allRuns: readonly ScheduledRunDay[],
  weekSchedule: readonly ScheduleDay[],
  source: ScheduledRunDay | undefined,
  targetDayIndex: number | null
): MoveRunPreviewSlot[] {
  const ordered = [1, 2, 3, 4, 5, 6, 0]; // Mon..Sun
  const liftDays = new Set(
    weekSchedule
      .filter((s) => s.type === "lift" || s.type === "both")
      .map((s) => s.day)
  );
  const otherRunDays = new Set(
    allRuns.filter((r) => r.id !== source?.id).map((r) => r.dayIndex)
  );
  // D4: a run on the day it moves to takes the day it leaves.
  if (
    source &&
    targetDayIndex !== null &&
    allRuns.some(
      (r) =>
        r.id !== source.id &&
        r.dayIndex === targetDayIndex &&
        getScheduledRunStatus(r) === "planned"
    )
  )
    otherRunDays.add(source.dayIndex);
  const effectiveTarget = targetDayIndex ?? source?.dayIndex ?? null;

  return ordered
    .slice()
    .sort((a, b) => weekPosition(a) - weekPosition(b))
    .map((dayIndex) => {
      const isTarget = targetDayIndex !== null && dayIndex === targetDayIndex;
      const isSource =
        source?.dayIndex === dayIndex &&
        targetDayIndex !== null &&
        targetDayIndex !== dayIndex;
      const hasRun = otherRunDays.has(dayIndex) || effectiveTarget === dayIndex;
      return {
        dayIndex,
        shortLabel: WEEKDAY_SHORT[dayIndex],
        hasLift: liftDays.has(dayIndex),
        hasRun,
        isSource,
        isTarget,
      };
    });
}

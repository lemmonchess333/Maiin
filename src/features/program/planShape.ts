/**
 * The plan's shape (owner, 29 November 2026): its weeks, each with the
 * lifting and the running it plans, for Train's strip and the chart on
 * Your plan. Borrowed from a reference app's plan picture, and drawn only
 * from what the engine plans: lifting has no prescribed ramp (every 4th
 * week lighter is its whole periodisation, `weekPrescription.ts`), so its
 * bars are planned time and never a climb.
 *
 * NO SECOND ENGINE. Every week is the one the rollover builds when the
 * calendar reaches it (`rollRunWeek`, or `advanceLiftWeek` for a plan that
 * follows its lifts), walked from the plan as it stands, as the race
 * plan's outline is (`raceWeeksAhead`):
 *
 *   - this week is the plan as it is, the person's swaps and skips with it,
 *     and in the week the account began only what the days left hold, as
 *     every count of that week says it (`firstWeekOf`);
 *   - the weeks after it, the walk from it, as if each week were followed
 *     (its sessions done, so the lighter weeks, which count trained weeks,
 *     come where the calendar puts them);
 *   - the weeks before it in the picture, the same walk from the week
 *     before the first, at this plan's own sets and weights. They are the
 *     plan's weeks as it stands today, not a record of what was done: a
 *     plan rebuilt partway (new run days, a new race date) draws its
 *     earlier weeks as the rebuilt plan lays them out. Nothing stores the
 *     weeks a plan held before; the history of what was done is History's.
 *
 * Each week's figures are the engine's own: a lift session's minutes are
 * the estimate Train's "about 59 min" and the plan's time fit use
 * (`estimateSessionMinutes`), and a run's are `runMinutesAtPace`, at the
 * pace the plan sizes its distances at. The lighter week is the lift
 * side's own flag (`currentPhase`, which `advanceWeek` sets), the run
 * plan's easier week the generator's own test (`isRunStepBackWeek`,
 * `isRollingStepBack`), and the phase the run plan's (`getPhaseForWeek`).
 *
 * Which picture a plan gets, and where its weeks fall, is the layout's
 * (`planShapeLayout`, with the list of what each plan draws).
 *
 * COST. The walk regenerates a race plan's remaining weeks at each step
 * (`raceWeeksAhead`'s cost, 2 to 4 ms a step): about 50 ms for a 16-week
 * block, measured warm in Node, and `MAX_SHAPE_WEEKS` bounds it. A screen
 * runs it after its first paint, from its own chunk.
 */
import { easyWeekNote } from "@/lib/easyWeeksAfterRace";
import type { UserProfile } from "@/lib/auth";
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";
import {
  beforeStart,
  scheduledDaysSinceStart,
  startDayKey,
} from "@/lib/startDay";
import { weekScheduleFor } from "@/lib/trainingResolver";
import { returnSpokenOf, returnWeekNote } from "@/lib/returnRunWhy";
import { isNotThisWeek } from "@/lib/scheduledRunStatus";
import { longRunPaceSPerKm } from "@/lib/sizingPace";
import { RUN_TEMPLATES, type RunTemplate } from "@/lib/workoutTemplates";
import { estimateSessionMinutes } from "./expressSession";
import {
  planShapeLayout,
  weekKeyAt,
  type PlanShape,
  type PlanShapeFrame,
  type PlanShapeInput,
  type PlanShapeSlot,
  type PlanShapeWeek,
} from "./planShapeLayout";
import type { ProgramState, ScheduledRunDay } from "./programTypes";
import type { RestContext } from "./restTime";
import { asIfBetter, withoutPause } from "./pausedRunWeek";
import { advanceLiftWeek, rollRunWeek } from "./weekRollover";

const templateOf = (id: string | null | undefined): RunTemplate | undefined =>
  id ? RUN_TEMPLATES.find((t) => t.id === id) : undefined;

/**
 * The minutes a planned run takes at `easyPaceSPerKm`: a distance at that
 * pace, a set time, or the session's own estimate. The plan's shape and
 * the simulator's "plan N min" (`src/test/sim/runSeason.ts`) both read
 * it, so the picture and the trace cannot disagree. A distance with no
 * pace to size it takes the session's estimate, as the run time limits do
 * (`plannedRunMinutes` in `runTimeLimits.ts`).
 */
export function runMinutesAtPace(
  templateId: string,
  easyPaceSPerKm: number | null | undefined
): number {
  const template = templateOf(templateId);
  if (!template) return 0;
  const { targetDistanceKm, targetDurationMinutes } = template.config;
  if (
    targetDistanceKm &&
    typeof easyPaceSPerKm === "number" &&
    Number.isFinite(easyPaceSPerKm) &&
    easyPaceSPerKm > 0
  )
    return (targetDistanceKm * easyPaceSPerKm) / 60;
  if (targetDurationMinutes) return targetDurationMinutes;
  return template.estimatedDuration;
}

/**
 * The easy pace a run by time is measured at when the runner has confirmed
 * none: 7:00 /km. A Tropos heuristic, on the slow side on purpose: a run by
 * time costs less energy the slower it is, so a pace nobody gave never
 * counts running the person may not do.
 */
const UNCONFIRMED_EASY_PACE_S_PER_KM = 420;

/**
 * The km a planned run covers: its own distance, or its minutes at the
 * runner's easy pace. A hard session's minutes are taken at the easy pace
 * too, which is a little short of what it covers.
 */
export function runKmAtPace(
  templateId: string,
  easyPaceSPerKm: number | null | undefined
): number {
  const km = templateOf(templateId)?.config.targetDistanceKm;
  if (km) return km;
  const pace =
    typeof easyPaceSPerKm === "number" && easyPaceSPerKm > 0
      ? easyPaceSPerKm
      : UNCONFIRMED_EASY_PACE_S_PER_KM;
  return (runMinutesAtPace(templateId, pace) * 60) / pace;
}

/** The pace a plan sizes its distances at: the runner's confirmed easy
 *  pace (`planningEasyPaceSPerKm`), else the pace of the runs the race
 *  block was sized from (`RaceBlockInputs.runsPaceSPerKm`), else that of
 *  the longest run the person gave (C1). */
export function planEasyPace(
  profile: Pick<UserProfile, "runFitness" | "runningBaseline">,
  state: Pick<ProgramState, "runPlan"> | null | undefined
): number | null {
  return longRunPaceSPerKm(profile, state?.runPlan);
}

/** A week's run days: those dated in it, or keyed to it undated. */
function runDaysIn(
  runDays: readonly ScheduledRunDay[] | undefined,
  weekKey: string
): ScheduledRunDay[] {
  const end = localDateString(addLocalDays(parseLocalDate(weekKey), 6));
  return (runDays ?? []).filter((day) =>
    day.date ? day.date >= weekKey && day.date <= end : day.weekKey === weekKey
  );
}

/** The plan in the week moved into, as if the week left were followed:
 *  its lift sessions done, so the week counts as trained. */
function followed(state: ProgramState): ProgramState {
  return {
    ...state,
    workouts: state.workouts.map((day) =>
      day.skipped ? day : { ...day, completed: true }
    ),
  };
}

/** One week of the walk, the rollover's own step for the plan's kind. */
function stepInto(
  state: ProgramState,
  frame: PlanShapeFrame,
  input: PlanShapeInput,
  weekKey: string,
  ahead: boolean
): ProgramState {
  const done = followed(state);
  if (frame.kind === "cycle")
    return advanceLiftWeek(done, input.profile, weekKey, null);
  // The weeks ahead climb as if followed, at the pace of the runs read
  // today (`raceWeeksAhead`); a week before this one is laid out from the
  // plan alone, since the runs read today came after it.
  return rollRunWeek(
    done,
    input.profile,
    { weekStart: weekKey, date: weekKey },
    ahead ? input.recentLayoff : "none",
    ahead ? (input.recentRuns ?? null) : null,
    ahead ? input.today : undefined
  ).state;
}

/**
 * The plan as it stood the week before the picture's first, for the walk
 * to lay out the weeks before this one: this plan, its counters taken back
 * `weeks`, with nothing of this week's own (no lighter week taken, no race
 * week, no return after a break).
 */
function rewound(
  state: ProgramState,
  frame: PlanShapeFrame,
  weeks: number
): ProgramState {
  const key = weekKeyAt(frame.nowKey, -weeks);
  const runPlan = state.runPlan;
  const {
    raceWeek: _raceWeek,
    easingBack: _easingBack,
    deloadSnapshot: _deloadSnapshot,
    nextWorkoutOverride: _override,
    ...kept
  } = state;
  return {
    ...kept,
    weekNumber: Math.max(0, state.weekNumber - weeks),
    currentPhase: "progression",
    liftWeekKey: key,
    workouts: state.workouts.map((day) => ({ ...day, skipped: false })),
    runDays: [],
    ...(runPlan && frame.kind !== "cycle"
      ? {
          runPlan: {
            ...withoutPause(runPlan),
            currentWeek: (runPlan.currentWeek ?? 0) - weeks,
            leadInWeek: undefined,
            ...(frame.kind === "rolling" ? { rollingWeekKey: key } : {}),
          },
        }
      : {}),
  };
}

/**
 * This week's plan, less what came before the account began. Someone who
 * joins on a Wednesday has their whole plan from that day (TrainWk1), but
 * the week has only its days from Wednesday, and the lifts those cannot
 * hold wait for the next. The week's count is of those days (`trainingWeek`),
 * so the chart read "3 sessions" over a list that said "Lifts 0 of 2". The
 * lifts kept are the ones done, then the next in order. Any later week is
 * the plan as it stands.
 */
function firstWeekOf(
  state: ProgramState,
  profile: PlanShapeInput["profile"],
  weekKey: string
): ProgramState {
  const startKey = startDayKey(profile.createdAt);
  if (!beforeStart(weekKey, startKey)) return state;
  const days = scheduledDaysSinceStart(
    weekScheduleFor(profile),
    ["lift", "both"],
    weekKey,
    startKey
  );
  const planned = state.workouts.filter((day) => day.skipped !== true);
  const done = planned.filter((day) => day.completed);
  return {
    ...state,
    workouts: [
      ...done,
      ...planned
        .filter((day) => !day.completed)
        .slice(0, Math.max(0, days - done.length)),
    ],
    runDays: (state.runDays ?? []).filter(
      (day) => !day.date || !beforeStart(day.date, startKey)
    ),
  };
}

/** What the picture reads of a week's sessions, from the plan in it. */
function figuresOf(
  state: ProgramState,
  frame: PlanShapeFrame,
  slot: PlanShapeSlot,
  rest: RestContext,
  pace: number | null
): PlanShapeWeek {
  const lifts = state.workouts.filter((day) => day.skipped !== true);
  const runDays =
    frame.kind === "cycle"
      ? []
      : // D1: a run a crowded week let go is no part of what the week holds.
        runDaysIn(state.runDays, slot.weekKey).filter(
          (day) => !isNotThisWeek(day)
        );
  const ids = runDays.map((day) => day.userOverride || day.templateId);
  const longs = ids
    .map(templateOf)
    .filter((t): t is RunTemplate => t?.type === "long")
    .map((t) => t.config.targetDistanceKm ?? 0)
    .filter((km) => km > 0);
  const returnNote =
    slot.when === "past"
      ? null
      : (easyWeekNote(state.runPlan, slot.weekKey, runDays.length > 0) ??
        returnWeekNote(returnSpokenOf(state.runPlan), slot.weekKey, runDays));
  return {
    ...slot,
    ...(returnNote ? { returnNote } : {}),
    liftSessions: lifts.length,
    liftMinutes: lifts.reduce(
      (sum, day) => sum + estimateSessionMinutes(day.exercises, rest),
      0
    ),
    runs: runDays.length,
    runMinutes: Math.round(
      ids.reduce((sum, id) => sum + runMinutesAtPace(id, pace), 0)
    ),
    runKm: ids.reduce((sum, id) => sum + runKmAtPace(id, pace), 0),
    longKm: longs.length ? Math.max(...longs) : null,
    lighter: state.currentPhase === "deload",
  };
}

/**
 * The running next week plans, or null where there is no week to say (the
 * layout's list, and a plan's last week). One step of the walk, so a few
 * ms where `planShape` takes about 50.
 */
export function nextRunWeek(
  input: PlanShapeInput
): (PlanShapeSlot & { runKm: number }) | null {
  const layout = planShapeLayout(input);
  const state = input.programState;
  const slot = layout?.outline.slots.find((week) => week.when === "ahead");
  if (!layout || !state || !slot || layout.frame.kind === "cycle") return null;
  const plan = stepInto(state, layout.frame, input, slot.weekKey, true);
  const pace = planEasyPace(input.profile, state);
  return {
    ...slot,
    runKm: runDaysIn(plan.runDays, slot.weekKey).reduce(
      (sum, day) => sum + runKmAtPace(day.userOverride || day.templateId, pace),
      0
    ),
  };
}

/**
 * The plan's weeks for the picture, with what each plans, or null where it
 * would say nothing (the header's list). Pure: the profile, the plan and
 * today's readings in, the weeks out. It walks the rollover a week at a
 * time (the header's cost); `planShapeLayout` is the cheap part.
 */
export function planShape(input: PlanShapeInput): PlanShape | null {
  const layout = planShapeLayout(input);
  const state = input.programState;
  if (!layout || !state) return null;
  const { frame } = layout;
  const { slots, ...outline } = layout.outline;
  const rest: RestContext = {
    fixedRest: input.profile.defaultRestSeconds,
    sessionMinutes: state.sessionMinutes,
    ...(state.settings?.loadUnit ? { loadUnit: state.settings.loadUnit } : {}),
  };
  const pace = planEasyPace(input.profile, state);
  const weeks: PlanShapeWeek[] = [];
  let past: ProgramState | null = null;
  // D2: a paused plan's weeks ahead, as if it were better on Monday.
  let ahead = asIfBetter(state, input.today, input.recentRuns ?? null);
  for (const slot of slots) {
    let plan: ProgramState;
    if (slot.when === "past") {
      // The weeks before this one, walked from the plan taken back to the
      // week before the picture's first.
      past = stepInto(
        past ?? rewound(state, frame, frame.before + 1),
        frame,
        input,
        slot.weekKey,
        false
      );
      plan = past;
    } else if (slot.when === "now") {
      // This week, as the plan holds it.
      plan = firstWeekOf(state, input.profile, slot.weekKey);
    } else {
      // The weeks after it, as the rollover will build them.
      ahead = stepInto(ahead, frame, input, slot.weekKey, true);
      plan = ahead;
    }
    weeks.push(figuresOf(plan, frame, slot, rest, pace));
  }
  if (weeks.every((w) => w.liftMinutes === 0 && w.runMinutes === 0))
    return null;
  return { ...outline, weeks };
}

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
 *   - this week is the plan as it is, the person's swaps and skips with it;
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
 * WHAT IT DRAWS (Tropos decisions, labelled in the PR):
 *
 *   - `race`: a race plan up to race day. The block's weeks, the race in
 *     the last; at most `MAX_SHAPE_WEEKS` of them, the window holding this
 *     week and, from its last stretch on, race week.
 *   - `rolling`: a run plan with no race date (Run24 (3)), which has no
 *     last week: this 4-week cycle of it and the next.
 *   - `cycle`: lifting whose calendar brings a lighter week every 4th
 *     trained week (`lighterWeeksScheduled`), with no run plan: this cycle
 *     and the next, numbered by the lifting week.
 *   - nothing (null) where the picture would say nothing: no plan; lifting
 *     with no lighter weeks scheduled (a new lifter, or one or two lift
 *     days) and no run plan, where every bar is the same; a starter goal,
 *     whose weeks move on only when each is done; a race already run, or
 *     its recovery; and a lead-in's plan whose figures are all zero.
 *
 * COST. The walk regenerates a race plan's remaining weeks at each step
 * (`raceWeeksAhead`'s cost): about 10 ms for a 16-week block, measured
 * warm in Node, and `MAX_SHAPE_WEEKS` bounds it.
 */
import type { UserProfile } from "@/lib/auth";
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "@/lib/dateHelpers";
import { racePlanWeek } from "@/lib/racePlanWeek";
import { planningEasyPaceSPerKm } from "@/lib/runPaces";
import { RUN_TEMPLATES, type RunTemplate } from "@/lib/workoutTemplates";
import { estimateSessionMinutes } from "./expressSession";
import type { DatedRun, LayoffClass } from "./layoffDetection";
import {
  isRunPlanFromNewerBuild,
  isStarterPlanRunning,
  rollingGoalOf,
  runWeekKeyOf,
} from "./programMaintenance";
import type {
  ProgramState,
  RaceDistance,
  ScheduledRunDay,
} from "./programTypes";
import type { RestContext } from "./restTime";
import {
  getPhaseForWeek,
  isRollingStepBack,
  isRunStepBackWeek,
  ROLLING_CYCLE_WEEKS,
} from "./runPlanTiming";
import {
  LIGHTER_WEEK_EVERY,
  lighterWeeksScheduled,
  raceBlockWeek,
} from "./weekPrescription";
import { advanceLiftWeek, rollRunWeek } from "./weekRollover";

/** The most weeks the picture holds: a race block is at most 20
 *  (`RACE_BLOCK_MAX_WEEKS`), and a race further out runs a rolling base
 *  before it. A Tropos heuristic: past six months a bar is a few pixels
 *  wide on a phone, and the walk's cost grows with the square of it. */
export const MAX_SHAPE_WEEKS = 24;

/** The weeks a plan with no last week shows: this cycle and the next. */
export const OPEN_PLAN_WEEKS = 2 * ROLLING_CYCLE_WEEKS;

export type PlanShapeKind = "race" | "rolling" | "cycle";

export type PlanPhase = "base" | "build" | "taper" | "race";

/** A week of the plan as its calendar places it: what the picture can say
 *  of a week before working out its sessions. */
export interface PlanShapeSlot {
  /** The week's Monday, "YYYY-MM-DD". */
  weekKey: string;
  /** The week as the plan counts it, from 1: the race block's week, the
   *  run plan's week, or the lifting week. */
  number: number;
  /** Where it stands against this week. */
  when: "past" | "now" | "ahead";
  /** The race plan's phase (`getPhaseForWeek`); null for a plan with no
   *  race date. */
  phase: PlanPhase | null;
  /** The race is in this week. */
  raceWeek: boolean;
  /** The run plan steps back: its long run and easy runs ease off
   *  (`isRunStepBackWeek`, `isRollingStepBack`). */
  runStepBack: boolean;
}

/** A week of the plan, as the picture draws it. */
export interface PlanShapeWeek extends PlanShapeSlot {
  /** The lift sessions the week plans, and their minutes
   *  (`estimateSessionMinutes`). Race week's one short session is one. */
  liftSessions: number;
  liftMinutes: number;
  /** The runs the week plans, and their minutes (`runMinutesAtPace`). */
  runs: number;
  runMinutes: number;
  /** The week's long run, km by its template; null with none. */
  longKm: number | null;
  /** The lifting's lighter week: half the sets at the same weights, and a
   *  race's last two weeks, race week and the week after (`advanceWeek`'s
   *  own flag). */
  lighter: boolean;
}

/** What the picture holds before its weeks are worked out: which picture,
 *  its weeks as the calendar places them and this week's place. */
export interface PlanShapeOutline {
  kind: PlanShapeKind;
  slots: PlanShapeSlot[];
  /** This week's place in `slots`; null in a race plan's lead-in, before
   *  its first week. */
  now: number | null;
  /** A race plan's length in weeks; null for a plan with no last week. */
  totalWeeks: number | null;
  /** The race's distance, for a race plan. */
  distance: RaceDistance | null;
}

export interface PlanShape extends Omit<PlanShapeOutline, "slots"> {
  weeks: PlanShapeWeek[];
}

export interface PlanShapeInput {
  profile: UserProfile;
  programState: ProgramState | null | undefined;
  /** Today's layoff reading (`useProgram`'s `recentLayoff`), which the
   *  rollover builds next week with. */
  recentLayoff: LayoffClass;
  /** The recent runs read with it (`useProgram`'s `recentRuns`). */
  recentRuns?: readonly DatedRun[] | null;
  /** Local "YYYY-MM-DD". */
  today: string;
}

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

/** The pace a plan sizes its distances at: the runner's confirmed easy
 *  pace (`planningEasyPaceSPerKm`), else the pace of the runs the race
 *  block was sized from (`RaceBlockInputs.runsPaceSPerKm`). */
export function planEasyPace(
  profile: Pick<UserProfile, "runFitness">,
  state: Pick<ProgramState, "runPlan"> | null | undefined
): number | null {
  return (
    planningEasyPaceSPerKm(profile.runFitness) ??
    state?.runPlan?.blockInputs?.runsPaceSPerKm ??
    null
  );
}

const weekKeyAt = (weekKey: string, weeks: number) =>
  localWeekKey(addLocalDays(parseLocalDate(weekKey), weeks * 7));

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

/** Which picture a plan gets, and where this week stands in it. */
interface Frame {
  kind: PlanShapeKind;
  /** This week's Monday in the plan: its runs' week, or its lifts'. */
  nowKey: string;
  /** This week's number, from 1 (the first week's when in a lead-in). */
  nowNumber: number;
  /** In a lead-in: the plan's first week is the one after `nowKey`. */
  leadIn: boolean;
  /** Weeks in the picture before this week's, and after it. */
  before: number;
  after: number;
  totalWeeks: number | null;
  distance: RaceDistance | null;
}

function frameOf(input: PlanShapeInput): Frame | null {
  const { profile, programState: state, today } = input;
  if (!state) return null;
  const runPlan = state.runPlan;
  if (isRunPlanFromNewerBuild(runPlan)) return null;
  if (isStarterPlanRunning(state, profile)) return null;

  if (profile.runMode === "race_prep") {
    // Up to race day, as Train counts the plan's weeks (`racePlanWeek`).
    // Past it, and in the recovery, there is no plan's shape to draw.
    const raceGoal = profile.raceGoal;
    if (!raceGoal || !runPlan || runPlan.mode !== "race_prep") return null;
    const block = raceBlockWeek(runPlan);
    const nowKey = runWeekKeyOf(state);
    if (!block || !nowKey) return null;
    // A lead-in (a plan made from a Thursday on) counts no week yet, and
    // the picture is the plan ahead of it.
    const leadIn = !!runPlan.leadInWeek && runPlan.leadInWeek === nowKey;
    if (
      !leadIn &&
      racePlanWeek({ raceGoal, runPlan, todayKey: today })?.kind !== "plan"
    )
      return null;
    const total = block.totalWeeks;
    // The plan's first week is week 0; a lead-in comes before it.
    const nowIndex = leadIn ? -1 : block.weekIndex;
    const first =
      total <= MAX_SHAPE_WEEKS
        ? 0
        : Math.max(
            0,
            Math.min(
              nowIndex - (Math.max(0, nowIndex) % LIGHTER_WEEK_EVERY),
              total - MAX_SHAPE_WEEKS
            )
          );
    const last = Math.min(total, first + MAX_SHAPE_WEEKS) - 1;
    return {
      kind: "race",
      nowKey,
      nowNumber: nowIndex + 1,
      leadIn,
      before: Math.max(0, nowIndex - first),
      after: last - nowIndex,
      totalWeeks: total,
      distance: block.distance,
    };
  }

  if (rollingGoalOf(state, profile)) {
    const nowKey = runWeekKeyOf(state);
    const week = runPlan?.currentWeek;
    if (!nowKey || typeof week !== "number" || week < 0) return null;
    const before = week % ROLLING_CYCLE_WEEKS;
    return {
      kind: "rolling",
      nowKey,
      nowNumber: week + 1,
      leadIn: false,
      before,
      after: OPEN_PLAN_WEEKS - 1 - before,
      totalWeeks: null,
      distance: null,
    };
  }

  // Lifting alone: a free runner's plan is its lifts.
  const liftDays = state.workouts?.length ?? 0;
  const week = state.weekNumber;
  if (
    liftDays === 0 ||
    !state.liftWeekKey ||
    !Number.isInteger(week) ||
    week < 1 ||
    !lighterWeeksScheduled(profile.experience, liftDays)
  )
    return null;
  const before = (week - 1) % LIGHTER_WEEK_EVERY;
  return {
    kind: "cycle",
    nowKey: state.liftWeekKey,
    nowNumber: week,
    leadIn: false,
    before,
    after: OPEN_PLAN_WEEKS - 1 - before,
    totalWeeks: null,
    distance: null,
  };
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
  frame: Frame,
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
  frame: Frame,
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
            ...runPlan,
            currentWeek: (runPlan.currentWeek ?? 0) - weeks,
            leadInWeek: undefined,
            ...(frame.kind === "rolling" ? { rollingWeekKey: key } : {}),
          },
        }
      : {}),
  };
}

/** The calendar's facts of the picture's week `offset` weeks from this
 *  one: its number, phase, race week and the run plan's step-back. */
function slotAt(
  frame: Frame,
  state: ProgramState,
  offset: number
): PlanShapeSlot {
  const weekKey = weekKeyAt(frame.nowKey, offset);
  const when =
    offset < 0 ? "past" : offset === 0 && !frame.leadIn ? "now" : "ahead";
  // A lead-in's next week is the plan's first.
  const number = frame.leadIn ? offset : frame.nowNumber + offset;
  if (frame.kind === "race" && frame.distance && frame.totalWeeks) {
    const index = number - 1;
    const phase = getPhaseForWeek(
      index,
      frame.totalWeeks,
      frame.distance,
      state.runPlan?.shortBase
    );
    return {
      weekKey,
      number,
      when,
      phase,
      raceWeek: phase === "race",
      runStepBack: isRunStepBackWeek(index, frame.totalWeeks, frame.distance),
    };
  }
  return {
    weekKey,
    number,
    when,
    phase: null,
    raceWeek: false,
    runStepBack: frame.kind === "rolling" && isRollingStepBack(number - 1),
  };
}

function outlineOf(frame: Frame, state: ProgramState): PlanShapeOutline {
  const slots: PlanShapeSlot[] = [];
  const first = frame.leadIn ? 1 : -frame.before;
  for (let offset = first; offset <= frame.after; offset++)
    slots.push(slotAt(frame, state, offset));
  return {
    kind: frame.kind,
    slots,
    now: frame.leadIn ? null : frame.before,
    totalWeeks: frame.totalWeeks,
    distance: frame.distance,
  };
}

/** What the picture reads of a week's sessions, from the plan in it. */
function figuresOf(
  state: ProgramState,
  frame: Frame,
  slot: PlanShapeSlot,
  rest: RestContext,
  pace: number | null
): PlanShapeWeek {
  const lifts = state.workouts.filter((day) => day.skipped !== true);
  const runDays =
    frame.kind === "cycle" ? [] : runDaysIn(state.runDays, slot.weekKey);
  const ids = runDays.map((day) => day.userOverride || day.templateId);
  const longs = ids
    .map(templateOf)
    .filter((t): t is RunTemplate => t?.type === "long")
    .map((t) => t.config.targetDistanceKm ?? 0)
    .filter((km) => km > 0);
  return {
    ...slot,
    liftSessions: lifts.length,
    liftMinutes: lifts.reduce(
      (sum, day) => sum + estimateSessionMinutes(day.exercises, rest),
      0
    ),
    runs: runDays.length,
    runMinutes: Math.round(
      ids.reduce((sum, id) => sum + runMinutesAtPace(id, pace), 0)
    ),
    longKm: longs.length ? Math.max(...longs) : null,
    lighter: state.currentPhase === "deload",
  };
}

/**
 * The plan's weeks for the picture, with what each plans, or null where it
 * would say nothing (the header's list). Pure: the profile, the plan and
 * today's readings in, the weeks out. It walks the rollover a week at a
 * time (the header's cost).
 */
export function planShape(input: PlanShapeInput): PlanShape | null {
  const frame = frameOf(input);
  const state = input.programState;
  if (!frame || !state) return null;
  const { slots, ...outline } = outlineOf(frame, state);
  const rest: RestContext = {
    fixedRest: input.profile.defaultRestSeconds,
    sessionMinutes: state.sessionMinutes,
  };
  const pace = planEasyPace(input.profile, state);
  const weeks: PlanShapeWeek[] = [];
  let past: ProgramState | null = null;
  let ahead = state;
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
      plan = state;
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

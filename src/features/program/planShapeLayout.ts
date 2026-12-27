/**
 * The plan's shape, laid out (owner, 29 November 2026): which picture a
 * plan gets, and its weeks as the calendar places them (each week's
 * number, phase, race week and the run plan's step-back, and which is this
 * week), without working out what each week plans. Cheap, so a screen lays
 * the picture out on its first paint; `planShape` walks the weeks for
 * their figures, and is loaded and run after it.
 *
 * WHAT IT DRAWS (Tropos decisions, labelled in the PR):
 *
 *   - `race`: a race plan up to race day. The block's weeks, the race in
 *     the last; at most `MAX_SHAPE_WEEKS` of them, the window holding this
 *     week and, from its last stretch on, race week. In a lead-in (a plan
 *     made from a Thursday) the picture starts at the plan's first week,
 *     and no week is this one.
 *   - `rolling`: a run plan with no race date (Run24 (3)), which has no
 *     last week: this 4-week cycle of it and the next.
 *   - `cycle`: lifting whose calendar brings a lighter week every 4th
 *     trained week (`lighterWeeksScheduled`), with no run plan: this cycle
 *     and the next, numbered by the lifting week.
 *   - nothing (null) where the picture would say nothing: no plan; lifting
 *     with no lighter weeks scheduled (a new lifter, or one or two lift
 *     days) and no run plan, where every bar is the same; a starter goal,
 *     whose weeks move on only when each is done; a race already run, or
 *     its recovery. (`planShape` adds one only its walk can tell: a plan
 *     whose every week plans nothing.)
 */
import { easingWeekName } from "@/lib/easyWeeksAfterRace";
import type { UserProfile } from "@/lib/auth";
import { addLocalDays, localWeekKey, parseLocalDate } from "@/lib/dateHelpers";
import { racePlanWeek } from "@/lib/racePlanWeek";
import type { DatedRun, LayoffClass } from "./layoffDetection";
import {
  isRunPlanFromNewerBuild,
  isStarterPlanRunning,
  rollingGoalOf,
  runWeekKeyOf,
} from "./programMaintenance";
import type { ProgramState, RaceDistance } from "./programTypes";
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

/** The most weeks the picture holds: a race block is at most 20
 *  (`RACE_BLOCK_MAX_WEEKS`), and a race further out runs a rolling base
 *  before it. A Tropos heuristic: past six months a bar is a few pixels
 *  wide on a phone, and the walk's cost grows with the square of it. */
export const MAX_SHAPE_WEEKS = 24;

/** The weeks a plan with no last week shows: this cycle and the next. */
export const OPEN_PLAN_WEEKS = 2 * ROLLING_CYCLE_WEEKS;

export type PlanShapeKind = "race" | "rolling" | "cycle";

export type PlanPhase = "base" | "build" | "taper" | "race";

/** Whether a picture belongs on one of Train's two tabs. Lifting's cycle
 *  is the lift plan's alone, so the Run tab leaves it off: a person who
 *  runs free would read the lifts' bars as their running. A race plan and
 *  a run plan with no race date shape the whole week, lifts included, so
 *  both tabs show them. */
export function planShapeBelongsOn(
  kind: PlanShapeKind,
  tab: "lift" | "run"
): boolean {
  return !(kind === "cycle" && tab === "run");
}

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
  /** One of the weeks a race plan keeps easy after a marathon or longer, or
   *  steps back up in after them (`easingWeekName`), whatever its phase. */
  easing?: "Recovery" | "Building back";
  /** The race is in this week. */
  raceWeek: boolean;
  /** The run plan steps back: its long run and easy runs ease off
   *  (`isRunStepBackWeek`, `isRollingStepBack`). */
  runStepBack: boolean;
}

/** A week of the plan, as the picture draws it. */
export interface PlanShapeWeek extends PlanShapeSlot {
  /** What the week is for a runner coming back (`returnWeekNote`), in place
   *  of the plan's own line for it. */
  returnNote?: string;
  /** The lift sessions the week plans, and their minutes
   *  (`estimateSessionMinutes`). Race week's one short session is one. */
  liftSessions: number;
  liftMinutes: number;
  /** The runs the week plans, and their minutes (`runMinutesAtPace`). */
  runs: number;
  runMinutes: number;
  /** The distance those runs come to, km (`runKmAtPace`): what a week costs
   *  in energy goes by its distance (`trainingActivityLevel.ts`). */
  runKm: number;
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

/** The Monday `weeks` weeks from the week of `weekKey`. */
export const weekKeyAt = (weekKey: string, weeks: number) =>
  localWeekKey(addLocalDays(parseLocalDate(weekKey), weeks * 7));

/** Which picture a plan gets, and where this week stands in it. */
export interface PlanShapeFrame {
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

function frameOf(input: PlanShapeInput): PlanShapeFrame | null {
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

/** The calendar's facts of the picture's week `offset` weeks from this
 *  one: its number, phase, race week and the run plan's step-back. */
function slotAt(
  frame: PlanShapeFrame,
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
    const easing =
      phase === "race" ? null : easingWeekName(state.runPlan, weekKey);
    return {
      weekKey,
      number,
      when,
      // The build starts once the weeks after the last race are over.
      phase: easing ? null : phase,
      ...(easing ? { easing } : {}),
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

function outlineOf(
  frame: PlanShapeFrame,
  state: ProgramState
): PlanShapeOutline {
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

/**
 * The picture a plan gets and its weeks as the calendar places them, or
 * null where it would say nothing (the header's list). `frame` is what the
 * walk reads (`planShape`); `outline` is what a screen draws first.
 */
export function planShapeLayout(
  input: PlanShapeInput
): { frame: PlanShapeFrame; outline: PlanShapeOutline } | null {
  const frame = frameOf(input);
  if (!frame || !input.programState) return null;
  return { frame, outline: outlineOf(frame, input.programState) };
}

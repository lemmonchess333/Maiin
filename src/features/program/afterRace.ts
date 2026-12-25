/**
 * The days after a race with no heavy leg lifting. Race week rests the legs
 * before the race (`raceRest.ts`); the week after opened on whatever session
 * came next, so a marathon runner's Monday was a deadlift at full weight.
 *
 * The rest-day rule is not made longer to cover it: that rule skips every
 * session still to do (`raceRestSkips`), and would take the whole week after
 * the race away. Here the week keeps its sessions. Those with no leg lifts
 * go on the days nearest the race, and where a leg lift still falls on one
 * of them (a plan of full-body sessions) it is at half its weight, as race
 * week's are. After a marathon or longer, one on a later day of that week
 * starts a step back, where the week after starts it too, so the weight only
 * climbs: at the plan's weight on day 6 the heaviest squats came before the
 * lighter ones on day 9.
 *
 * The number of days is a Tropos heuristic. After a half marathon runners
 * were back to normal within about two days, and the authors advise against
 * harder work for two (Wang 2025, doi 10.1186/s40798-025-00824-x); after a
 * marathon jump power was still 12% down at five days (Petersen 2007, doi
 * 10.1007/s00421-007-0504-x, eight elite runners). Neither tested lifting. A
 * 5K or a 10K has none: the plan already lifts legs the day after a long
 * run.
 */
import type { LiftUnit } from "@/lib/liftLoad";
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
  wholeWeeksBetween,
} from "@/lib/dateHelpers";
import { offOn } from "@/lib/runPause";
import {
  getScheduledRunStatus,
  isScheduledRunCompleted,
} from "@/lib/scheduledRunStatus";
import { isLowerBodyDay, loadsTheLegs } from "./easierToday";
import { legBackIn } from "./easedBack";
import { restingFrom, restingSince } from "./fullLoad";
import { lighterBy, loadGridFor, lowerWithinKit } from "./loadSteps";
import {
  loweringOf,
  weightAtRace,
  type ProgramExercise,
  type ProgramState,
  type RaceDistance,
  type WorkoutDay,
} from "./programTypes";
import { recoveryRaceOf } from "./recoveryRace";

const LEG_FREE_DAYS: Record<RaceDistance, number> = {
  "5k": 0,
  "10k": 0,
  half: 2,
  marathon: 5,
  "50k": 5,
  "50mi": 5,
  "100k": 5,
};

/** The days after a race of this distance with nothing heavy for the legs. */
export function legFreeDays(distance: string | null | undefined): number {
  return LEG_FREE_DAYS[distance as RaceDistance] ?? 0;
}

export interface LegFreeWindow {
  distance: RaceDistance;
  /** The first and last of the days, YYYY-MM-DD. */
  from: string;
  to: string;
}

/** What says which race a plan's week follows, and whether it was run. */
export type RacedPlan = Partial<
  Pick<
    ProgramState,
    | "raceWeek"
    | "raceRun"
    | "raceUnrun"
    | "liftWeekKey"
    | "runPlan"
    | "runDays"
    | "runsOff"
    | "manualCompletions"
  >
>;

/** The saved runs, null or absent when they weren't read. */
type SavedRuns = readonly { date?: string }[] | null | undefined;

type Race = NonNullable<ProgramState["raceUnrun"]>;

const weekKeyOf = (day: string) => localWeekKey(parseLocalDate(day));

const raceRow = (state: RacedPlan, raceDay: string) =>
  state.runDays?.find((run) => run.type === "race" && run.date === raceDay);

/** Whether the plan had the person's runs off, or on the run and walk steps
 *  (D2), on race day and since before it. Said on the day itself, it says
 *  nothing of a race that may be behind them: sore at the finish, or ill
 *  that evening. */
function runsWereOff(state: RacedPlan, raceDay: string): boolean {
  const pause = state.runPlan?.pause;
  const isOff = (day: string) =>
    offOn(state, day).runs || (pause?.kind === "ladder" && pause.since <= day);
  return (
    isOff(raceDay) &&
    isOff(localDateString(addLocalDays(parseLocalDate(raceDay), -1)))
  );
}

/**
 * Whether a race was run: the one rule for it, which everything below asks.
 *
 * - "run": any run saved that day, the race ticked by hand, or the recovery
 *   that logging it starts, whatever was said before it.
 * - "not-run": the person said so. The race's day was skipped, or their runs
 *   were off since before it (`runsWereOff`) and none was saved. Runs that
 *   couldn't be read are never taken for none, unless the server read them
 *   and marked the race.
 * - "no-show": nobody said anything, and the server found no run of it three
 *   days on (`race_no_show`).
 * - "unsaid": nothing said and nothing found yet.
 *
 * Someone who says nothing may have run it without the app, so the week after
 * is a light one for the last two as it is for "run" (`raceNotRun`). Only the
 * second week, after a marathon, is not laid for a "no-show" (`raceStands`).
 */
function raceVerdict(
  state: RacedPlan,
  raceDay: string,
  runs?: SavedRuns
): "run" | "not-run" | "no-show" | "unsaid" {
  const { runPlan: plan, raceRun } = state;
  const row = raceRow(state, raceDay);
  if (
    // The server's own answer, from a run it matched to the race.
    plan?.recoveryRace?.targetDate === raceDay ||
    (plan?.phase === "recovery" && plan.raceGoal?.targetDate === raceDay) ||
    // A run another phone read.
    (raceRun?.saved && raceRun.targetDate === raceDay) ||
    runs?.some((run) => run.date === raceDay) ||
    (row &&
      (isScheduledRunCompleted(getScheduledRunStatus(row)) ||
        (row.id && state.manualCompletions?.[row.id])))
  )
    return "run";
  const isMarked =
    row?.status === "race_no_show" ||
    (raceRun?.noShow && raceRun.targetDate === raceDay);
  if (
    row?.status === "skipped" ||
    ((runs || isMarked) && runsWereOff(state, raceDay))
  )
    return "not-run";
  return isMarked ? "no-show" : "unsaid";
}

/** The race day of the race week a plan is in. The race just run says it
 *  where a save has put the next one on the plan, and the week's own row
 *  where the server has let the race go and taken its goal off
 *  (`raceReconciliation.js`). */
function raceDayOfWeek(state: RacedPlan): string | undefined {
  return [
    state.raceRun?.targetDate,
    recoveryRaceOf(state.runPlan)?.targetDate,
    ...(state.runDays ?? []).map((run) =>
      run.type === "race" ? run.date : undefined
    ),
  ].find(
    (day) =>
      !!day && (!state.liftWeekKey || weekKeyOf(day) === state.liftWeekKey)
  );
}

/**
 * Whether the race of the race week a plan is in was not run (`raceVerdict`),
 * or was moved to a later date. There is nothing to recover from, so the
 * person's lifts go on as in any other week. Someone hurt for two weeks was
 * told "Your lifts don't change", and then given half weights for their legs
 * while they "recover from the race". False where the plan no longer says.
 */
export function raceNotRun(state: RacedPlan, runs?: SavedRuns): boolean {
  if (state.raceWeek !== "race") return false;
  const raceDay = raceDayOfWeek(state);
  if (raceDay) return raceVerdict(state, raceDay, runs) === "not-run";
  const next = recoveryRaceOf(state.runPlan)?.targetDate;
  return (
    !!next &&
    !!state.liftWeekKey &&
    state.runPlan?.phase !== "recovery" &&
    weekKeyOf(next) > state.liftWeekKey
  );
}

/** A race, unless the plan says it wasn't run or the server found no run of
 *  it: what the second week after one is laid from, and what the plan's own
 *  words name. */
export function raceStands(
  state: RacedPlan | null | undefined,
  race: ProgramState["raceRun"] | null,
  runs?: SavedRuns
): NonNullable<ProgramState["raceRun"]> | null {
  if (!race || !state) return race ?? null;
  const said = raceVerdict(state, race.targetDate, runs);
  return said === "not-run" || said === "no-show" ? null : race;
}

/** The race just run, as the plan keeps it (`raceRun`), or the run plan's
 *  own until then: the race of its last week, or of its recovery. */
function raceBehind(state: RacedPlan | null | undefined) {
  return raceStands(state, state?.raceRun ?? recoveryRaceOf(state?.runPlan));
}

/**
 * The race the leg-free days count from, once its day has passed: what the
 * week after a race and a plan saved on race day keep on the plan. Null while
 * the race is still ahead of `before`, and for one that wasn't run: someone
 * who skipped a marathon had two weeks of lighter legs for it, and was told
 * they were recovering (25 December 2026).
 */
export function raceRunBefore(
  state: RacedPlan,
  before: string,
  runs?: SavedRuns
): NonNullable<ProgramState["raceRun"]> | null {
  // The later one, where a race was run in the weeks after another.
  const [race] = [state.raceRun, recoveryRaceOf(state.runPlan)]
    .filter(
      (run) =>
        !!run &&
        run.targetDate < before &&
        raceVerdict(state, run.targetDate, runs) !== "not-run"
    )
    .sort((a, b) => (a!.targetDate < b!.targetDate ? 1 : -1));
  return race
    ? raceRunSaved(
        state,
        { distance: race.distance, targetDate: race.targetDate },
        runs
      )
    : null;
}

/** The race just run with what a plan built again would forget of it: that
 *  the server found no run, which its row on the week said. */
export function raceRunKnown(
  state: RacedPlan,
  race: NonNullable<ProgramState["raceRun"]>,
  runs?: SavedRuns
): NonNullable<ProgramState["raceRun"]> {
  const { distance, targetDate } = race;
  return raceVerdict(state, targetDate, runs) === "no-show"
    ? { distance, targetDate, noShow: true }
    : raceRunSaved(state, { distance, targetDate }, runs);
}

/** A race just run, known by a run saved that day where what was said would
 *  have it not run: a phone that hasn't read that run must not undo it. */
function raceRunSaved(
  state: RacedPlan,
  race: Race,
  runs: SavedRuns
): NonNullable<ProgramState["raceRun"]> {
  const day = race.targetDate;
  return (state.raceRun?.saved && state.raceRun.targetDate === day) ||
    (raceVerdict(state, day, []) === "not-run" &&
      raceVerdict(state, day, runs) === "run")
    ? { ...race, saved: true }
    : race;
}

/** A race just judged not run, for the plan to keep (`raceUnrun`). Null
 *  where the plan no longer names it, or has moved it. */
export function raceLeftUnrun(state: RacedPlan): Race | null {
  const day = raceDayOfWeek(state);
  const race = [state.raceRun, recoveryRaceOf(state.runPlan)].find(
    (named) => !!named && named.targetDate === day
  );
  return race ? { distance: race.distance, targetDate: race.targetDate } : null;
}

/** The race a plan keeps as not run into the week after its race week: the
 *  one that week left so, or that a save on race day moved on from. */
export const raceUnrunInto = (
  state: RacedPlan,
  isRaceNotRun: boolean
): ProgramState["raceUnrun"] | null =>
  isRaceNotRun
    ? raceLeftUnrun(state)
    : state.raceUnrun &&
        state.liftWeekKey === weekKeyOf(state.raceUnrun.targetDate)
      ? state.raceUnrun
      : null;

/** The Monday of the week after a race. */
export const weekAfterRace = (raceDay: string): string =>
  localDateString(addLocalDays(parseLocalDate(weekKeyOf(raceDay)), 7));

/**
 * What a plan now says of a race it judged as its week was left, where that
 * has changed since. A run of it saved late, from a watch that had not
 * synced, makes a race left as not run one that was: without this it changed
 * nothing. And one the lifts moved on from as run, before the day (they were
 * all done), with no runs to read or before its day was skipped, was not
 * after all. Null where the answer stands, or once the plan is in another
 * race's own week.
 *
 * `today` is given while the week is still going. Before the race is over,
 * what is said now decides it: better by race day, or the race back on its
 * day, they may run it.
 *
 * A race known by its saved run (`raceRun.saved`) stays run: a phone that
 * hasn't read that run yet must not undo what another wrote.
 */
export function raceSaidSince(
  state: RacedPlan,
  runs: SavedRuns,
  today?: string
): Pick<ProgramState, "raceWeek" | "raceRun" | "raceUnrun"> | null {
  const { raceWeek, raceRun, raceUnrun, liftWeekKey } = state;
  if (raceUnrun && raceWeek !== "race" && raceWeek !== "after") {
    const day = raceUnrun.targetDate;
    const said = raceVerdict(state, day, runs);
    const mayRunIt =
      !!today && today <= day && said !== "not-run" && !runsWereOff(state, day);
    if (said !== "run" && !mayRunIt) return null;
    return {
      raceWeek: liftWeekKey === weekKeyOf(day) ? "race" : "after",
      raceRun: said === "run" ? { ...raceUnrun, saved: true } : raceUnrun,
    };
  }
  return raceWeek === "after" &&
    raceRun &&
    raceVerdict(state, raceRun.targetDate, runs) === "not-run"
    ? {
        raceUnrun: {
          distance: raceRun.distance,
          targetDate: raceRun.targetDate,
        },
      }
    : null;
}

/**
 * What the plan can say of the race the week after a race follows: that it
 * was run, once it is logged; that it wasn't, once it is marked so; and until
 * then only that its day has passed.
 */
export function lastRaceWas(
  state: RacedPlan | null | undefined
): "run" | "past" | "not-run" {
  const race = state?.raceRun ?? recoveryRaceOf(state?.runPlan);
  if (!state || !race) return "past";
  const said = raceVerdict(state, race.targetDate);
  if (said === "run") return "run";
  return said === "unsaid" ? "past" : "not-run";
}

/**
 * Whether a week that isn't the one after a race still has its leg lifts a
 * step back from it: the second week after a marathon or longer (`back`), and
 * that week where it is the next race's taper already, which says so by still
 * keeping the race just run (`raceRun`).
 */
export function legsStillBack(
  state: Pick<RacedPlan, "raceRun"> & Partial<Pick<ProgramState, "raceWeek">>
): boolean {
  return (
    state.raceWeek === "back" ||
    (state.raceWeek === "taper" && stepsBackIn(state.raceRun?.distance))
  );
}

/** The weeks from the plan's lift week to the week of a race still to come,
 *  or null with none in the plan. */
export function weeksToNextRace(
  state:
    (RacedPlan & Partial<Pick<ProgramState, "liftWeekKey">>) | null | undefined
): number | null {
  const plan = state?.runPlan;
  const date = plan?.raceGoal?.targetDate;
  if (!state?.liftWeekKey || !date || plan?.phase === "recovery") return null;
  if (state.raceRun && date <= state.raceRun.targetDate) return null;
  const weeks = wholeWeeksBetween(
    state.liftWeekKey,
    localWeekKey(parseLocalDate(date))
  );
  return weeks > 0 ? weeks : null;
}

/** The days after the plan's race with nothing heavy for the legs, as its
 *  words name them. Null with no race that stands (`raceStands`), or one too
 *  short to have any. */
export const legFreeWindow = (
  state: RacedPlan | null | undefined
): LegFreeWindow | null => legFreeAfter(raceBehind(state));

/** The days a week after `race` is laid around, whether or not a run of it
 *  was found (`raceVerdict`). */
export function legFreeAfter(
  race: { distance: string; targetDate: string } | null | undefined
): LegFreeWindow | null {
  const days = legFreeDays(race?.distance);
  if (!race?.targetDate || days === 0) return null;
  const raceDay = parseLocalDate(race.targetDate);
  if (Number.isNaN(raceDay.getTime())) return null;
  return {
    distance: race.distance as RaceDistance,
    from: localDateString(addLocalDays(raceDay, 1)),
    to: localDateString(addLocalDays(raceDay, days)),
  };
}

function inWindow(window: LegFreeWindow, date: string): boolean {
  return date >= window.from && date <= window.to;
}

/**
 * Whether the leg lifts come back a step behind after a race of this
 * distance: a marathon and longer. They start there on the first week's days
 * past the race's own (`withLegsAStepBack`) and again in the second week
 * (`legsBackIn`). From half weights the plan went to its heaviest squats yet
 * on day 8, and in the lifting model 14 of a marathon runner's 22 leg lifts
 * that week missed. The weeks, and what they take off, are Tropos
 * heuristics: no trial of lifting after a marathon was found.
 */
export function stepsBackIn(distance: string | null | undefined): boolean {
  return legFreeDays(distance) >= LEG_FREE_DAYS.marathon;
}

/** "the two days after a half marathon": the days, in words. */
const LEG_FREE_WORDS: Record<RaceDistance, string | null> = {
  "5k": null,
  "10k": null,
  half: "the two days after a half marathon",
  marathon: "the five days after a marathon",
  "50k": "the five days after an ultra",
  "50mi": "the five days after an ultra",
  "100k": "the five days after an ultra",
};

/** What the week after a race says of the legs, or null when the race has
 *  no such days. True of both kinds of plan: a leg lift on one of the days
 *  is at half its weight. */
export function legFreeLine(
  state: RacedPlan | null | undefined
): string | null {
  const window = legFreeWindow(state);
  return window
    ? `Nothing heavy for your legs in ${LEG_FREE_WORDS[window.distance]}.`
    : null;
}

/** What the week after says of the one that follows it, where that week is
 *  not simply the plan again (`legsBackIn`). */
export function weekAfterNextLine(
  state: Parameters<typeof weeksToNextRace>[0]
): string | null {
  // The taper's two weeks and race week are lighter weeks of their own.
  if ((weeksToNextRace(state) ?? Infinity) <= 3)
    return "Next week is lighter too, before your next race.";
  return stepsBackIn(raceBehind(state)?.distance)
    ? "The plan is back next week, with your leg lifts still a little lighter to start."
    : null;
}

/** What a session in the week after a race says of the legs: that its leg
 *  lifts are at half weight or a step back, or why it has none on one of the
 *  days. Null on a later day at the plan's weights. */
export function legFreeSessionLine(
  state:
    (RacedPlan & Partial<Pick<ProgramState, "settings">>) | null | undefined,
  day: Partial<Pick<WorkoutDay, "exercises">>,
  date: string
): string | null {
  const legs = (day.exercises ?? []).filter(loadsTheLegs);
  // Marked not run partway through the week: its lifts stay as they are, and
  // the next week gives them their weights back.
  if (lastRaceWas(state) === "not-run")
    return legs.some(isUnderPlan)
      ? "This session’s leg lifts are lighter than your plan’s, whose weights are back next week."
      : null;
  const line = legFreeLine(state);
  const window = legFreeWindow(state);
  if (!line || !window) return null;
  const heavy = usualWeightLine(state ?? {}, day);
  if (heavy && inWindow(window, date))
    return `Your plan keeps your legs light in ${LEG_FREE_WORDS[window.distance]}. ${heavy}`;
  if (heavy && stepsBackIn(window.distance))
    return `Your plan has your leg lifts a little lighter while your legs recover. ${heavy}`;
  if (legsAtHalf(state ?? {}, day))
    return `${line} This session’s leg lifts are at about half weight.`;
  if (stepsBackIn(window.distance) && legs.some(isUnderPlan))
    return "This session’s leg lifts are a little lighter than your plan’s while your legs recover.";
  return inWindow(window, date) ? line : null;
}

/**
 * The leg lifts of a session the race's weeks would have made lighter and
 * haven't, by name: one added to the day since, at the weight an added lift
 * starts at. The lines on that session said all its leg lifts were at half
 * weight. Null with none, and for a lift with nothing lighter to go to.
 */
export function usualWeightLine(
  state: Partial<Pick<ProgramState, "settings">>,
  day: Partial<Pick<WorkoutDay, "exercises">>
): string | null {
  const smallPlates = state.settings?.smallPlates === true;
  const unit = state.settings?.loadUnit ?? "kg";
  const names = (day.exercises ?? []).flatMap((ex) =>
    loadsTheLegs(ex) &&
    ex.weight > 0 &&
    !isUnderPlan(ex) &&
    stepBackWeight(ex, ex.weight, smallPlates, unit) < ex.weight
      ? [ex.name]
      : []
  );
  if (names.length === 0) return null;
  const last = names[names.length - 1];
  return names.length === 1
    ? `${last} is at its usual weight.`
    : `${names.slice(0, -1).join(", ")} and ${last} are at their usual weights.`;
}

/** A session's leg lifts still on the way back from a race: in the taper of
 *  the next one, and in the weeks after the plan's own words for it stop. */
export function legsComingBack(
  day: Partial<Pick<WorkoutDay, "exercises">>
): boolean {
  return (day.exercises ?? []).some((ex) => {
    const climb = loadsTheLegs(ex) ? restingFrom(ex) : undefined;
    return climb?.rested === "race" && ex.weight < climb.from;
  });
}

/** Under the weight the plan goes back to, or climbs back to. A lift with no
 *  load to go back to never is. */
function isUnderPlan(ex: ProgramExercise): boolean {
  const lowering = loweringOf(ex);
  const plan = Math.max(
    ex.preDeloadWeight ?? 0,
    lowering?.unit === "kg" ? lowering.from : 0
  );
  return ex.weight < plan;
}

/** Well under the weight the plan goes back to, and nearer half of it than
 *  a step back. A lighter week can also hold a lift a step under its plan's
 *  weight (`applyDeload`); and where the steps are wide a step back is a
 *  fifth off or more, so the share alone does not tell the two apart. A lift
 *  with no load is never one: half of nothing says nothing. */
function isAtHalf(
  ex: ProgramExercise,
  smallPlates: boolean,
  unit: LiftUnit
): boolean {
  const full = ex.preDeloadWeight ?? 0;
  if (!(ex.weight > 0) || ex.weight > full * 0.8) return false;
  const half = halfWeight(ex.exerciseId, full, smallPlates, unit) ?? 0;
  const back = stepBackWeight(ex, full, smallPlates, unit);
  return ex.weight - half <= back - ex.weight;
}

/** Whether a session in the week after a race has a leg lift at half
 *  weight. */
export function legsAtHalf(
  state: Partial<Pick<ProgramState, "settings">>,
  day: Partial<Pick<WorkoutDay, "exercises">>
): boolean {
  return (day.exercises ?? []).some(
    (ex) =>
      loadsTheLegs(ex) &&
      isAtHalf(
        ex,
        state.settings?.smallPlates === true,
        state.settings?.loadUnit ?? "kg"
      )
  );
}

/** Whether a race has the leg lifts lighter now: the days after a marathon
 *  or longer, and the lifts it brought down that haven't been lifted since.
 *  What "Ease back in" says of them (`LiftReturnSheet`). */
export function raceHasLegsLighter(
  state: Pick<ProgramState, "workouts"> &
    RacedPlan &
    Partial<Pick<ProgramState, "raceWeek">>
): boolean {
  if (state.raceWeek === "after" && stepsBackIn(raceBehind(state)?.distance))
    return true;
  return state.workouts.some((day) =>
    day.exercises.some((ex) => restingSince(ex)?.rested === "race")
  );
}

/** Half a leg lift's weight on its own steps, or null with nothing lighter
 *  to go to. */
function halfWeight(
  exerciseId: string,
  full: number,
  smallPlates: boolean,
  unit: LiftUnit
): number | null {
  const half = lighterBy(loadGridFor(exerciseId, smallPlates, unit), full, 0.5);
  return lowerWithinKit(exerciseId, full, half, unit);
}

/** Where the second week after the race starts a leg lift that was at `full`
 *  before it (`legBackIn`, the one rule for both weeks). */
function stepBackWeight(
  ex: ProgramExercise,
  full: number,
  smallPlates: boolean,
  unit: LiftUnit
): number {
  const { preDeloadWeight: _stash, ...own } = ex;
  return legBackIn({ ...own, weight: full }, smallPlates, unit).weight;
}

/** A session with each leg lift at the weight `at` gives for its plan's own,
 *  and that weight stashed so the next week gives it back
 *  (`resetToBaseSets`). A lift already that light stays as it is, so a
 *  rebuild can apply it again. `toNone` lets the lightest plate come off a
 *  belt; without it the lift keeps it. */
function withLegsAt(
  day: WorkoutDay,
  at: (ex: ProgramExercise, full: number) => number | null,
  toNone: boolean
): WorkoutDay {
  return {
    ...day,
    exercises: day.exercises.map((ex) => {
      if (!loadsTheLegs(ex) || !(ex.weight > 0)) return ex;
      const full = Math.max(ex.weight, ex.preDeloadWeight ?? 0);
      const light = at(ex, full);
      return light !== null && light < ex.weight && (toNone || light > 0)
        ? { ...ex, preDeloadWeight: full, weight: light }
        : ex;
    }),
  };
}

/** A session with each leg lift at half the weight the plan goes back to.
 *  Race week's one session and the days after a race both use it. A belt's
 *  one lightest plate stays on, but for the days after a marathon or longer
 *  (`toNone`): the days that follow take it off, and the weight only
 *  climbs. */
export function withLightLegs(
  day: WorkoutDay,
  smallPlates: boolean,
  unit: LiftUnit,
  toNone = false
): WorkoutDay {
  return withLegsAt(
    day,
    (ex, full) => {
      // Half its own weight, where the last race still has it on the way up
      // to what that race found it at.
      const race = restingFrom(ex);
      const own =
        race?.rested === "race" ? Math.max(full, weightAtRace(race)) : full;
      return halfWeight(ex.exerciseId, own, smallPlates, unit);
    },
    toNone
  );
}

/** A session past the race's days in the first week after a marathon or
 *  longer: each leg lift where the next week starts it. The sets are the
 *  lighter week's already. The next week takes its own step from the
 *  stashed weight, never a step off this one. */
function withLegsAStepBack(
  day: WorkoutDay,
  smallPlates: boolean,
  unit: LiftUnit
): WorkoutDay {
  return withLegsAt(
    day,
    (ex, full) => stepBackWeight(ex, full, smallPlates, unit),
    true
  );
}

const toDo = (day: Pick<WorkoutDay, "completed" | "skipped">) =>
  !day.completed && day.skipped !== true;

/**
 * The order the sessions still to do take in the week after a race, as
 * indexes into `workouts`, and how many of them fall on the race's days.
 * `liftDates` are the week's days to lift, in date order. Tropos heuristic,
 * in order: the fewest sessions with leg lifts on the race's days; the
 * fewest on two days running; those that must fall on the race's days as
 * late in them as they can; then the plan's own pattern, as near as it can
 * be. Where every session left is on the race's days the second and third
 * change places: at half weight, another day off sore legs is worth more
 * than a day between two light sessions. Sessions with leg lifts keep their
 * order among themselves, and so do the others.
 */
export function afterRaceOrder(
  workouts: readonly WorkoutDay[],
  liftDates: readonly string[],
  window: LegFreeWindow | null
): { order: number[]; inside: number } {
  const waiting = workouts.flatMap((day, i) => (toDo(day) ? [i] : []));
  const dates = liftDates.slice(0, waiting.length);
  const near = dates.map((d) => window !== null && inWindow(window, d));
  const inside = near.filter(Boolean).length;
  if (inside === 0) return { order: waiting, inside };

  const legs = waiting.filter((i) => isLowerBodyDay(workouts[i]));
  const others = waiting.filter((i) => !isLowerBodyDay(workouts[i]));
  const nextDay = dates.map(
    (d, k) =>
      k > 0 &&
      localDateString(addLocalDays(parseLocalDate(dates[k - 1]), 1)) === d
  );
  let best: { slots: boolean[]; cost: number[] } | null = null;
  // Which slots take a session with leg lifts: at most seven, so 128 to try.
  for (let mask = 0; mask < 1 << waiting.length; mask++) {
    const slots = waiting.map((_, k) => (mask & (1 << k)) !== 0);
    if (slots.filter(Boolean).length !== legs.length) continue;
    const count = (test: (k: number) => boolean) =>
      slots.filter((leg, k) => leg && test(k)).length;
    const together = count((k) => nextDay[k] && slots[k - 1]);
    const early = -slots.reduce(
      (sum, leg, k) => sum + (leg && near[k] ? k : 0),
      0
    );
    const cost = [
      count((k) => near[k]),
      ...(inside === waiting.length ? [early, together] : [together, early]),
      slots.filter((leg, k) => leg !== legs.includes(waiting[k])).length,
    ];
    if (!best || comesBefore(cost, best.cost)) best = { slots, cost };
  }
  let leg = 0;
  let other = 0;
  return {
    order: best!.slots.map((takesLegs) =>
      takesLegs ? legs[leg++] : others[other++]
    ),
    inside,
  };
}

function comesBefore(cost: readonly number[], than: readonly number[]) {
  const k = cost.findIndex((c, i) => c !== than[i]);
  return k >= 0 && cost[k] < than[k];
}

/** The dates of the week starting `weekKey` the schedule lifts on, or every
 *  day of it for a plan with no stored schedule. */
export function liftDatesOf(
  weekKey: string,
  schedule: ReadonlyArray<{ day: number; type: string }> | null | undefined
): string[] {
  const start = parseLocalDate(weekKey);
  return Array.from({ length: 7 }, (_, i) => addLocalDays(start, i))
    .filter((date) => {
      const type = schedule?.find((d) => d.day === date.getDay())?.type;
      return !schedule?.length || type === "lift" || type === "both";
    })
    .map(localDateString);
}

/**
 * The week after a race: `afterRaceOrder`'s order, with the leg lifts that
 * still fall on the race's days at half their weight, and after a marathon or
 * longer those on the week's other days a step back. A day that moved
 * remembers where it was (`placeBeforeRace`), so the week after this one has
 * the plan's own order back (`withPlacesBack`). Days done keep their places.
 */
export function layAfterRace(
  workouts: WorkoutDay[],
  liftDates: readonly string[],
  window: LegFreeWindow | null,
  smallPlates: boolean,
  unit: LiftUnit,
  /** Only the weights: the sessions stay in the order they are in. */
  inPlace = false
): WorkoutDay[] {
  const laidOut = afterRaceOrder(workouts, liftDates, window);
  const inside = laidOut.inside;
  const order = inPlace
    ? workouts.flatMap((day, i) => (toDo(day) ? [i] : []))
    : laidOut.order;
  const stepBack = stepsBackIn(window?.distance);
  if (inside === 0 && !stepBack) return workouts;
  let slot = 0;
  const laid = workouts.map((day) => {
    if (!toDo(day)) return day;
    const next = workouts[order[slot++]];
    if (slot <= inside) return withLightLegs(next, smallPlates, unit, stepBack);
    return stepBack ? withLegsAStepBack(next, smallPlates, unit) : next;
  });
  const slots = workouts.flatMap((day, i) => (toDo(day) ? [i] : []));
  if (slots.every((at, k) => order[k] === at)) return laid;
  const from = new Map(slots.map((at, k) => [at, order[k]]));
  return laid.map((day, i) => ({
    ...day,
    placeBeforeRace: day.placeBeforeRace ?? from.get(i) ?? i,
  }));
}

/**
 * `layAfterRace` on a week already going (or not come yet): its days still
 * to lift on, from today. The plan doesn't hold which day a session was done
 * on, so today counts as done once as many are as the week has had days to
 * lift: counting it again put every session after it a day too near the race.
 */
export function layRestAfterRace(
  workouts: WorkoutDay[],
  week: {
    liftWeekKey: string | undefined;
    today: string;
    schedule: ReadonlyArray<{ day: number; type: string }> | null | undefined;
    raceRun: ProgramState["raceRun"];
    smallPlates: boolean;
    unit: LiftUnit;
    inPlace?: boolean;
  }
): WorkoutDay[] {
  const { liftWeekKey, today, schedule } = week;
  const thisWeek = weekKeyOf(today);
  const dates = liftDatesOf(
    liftWeekKey && liftWeekKey > thisWeek ? liftWeekKey : thisWeek,
    schedule
  );
  const doneToday =
    workouts.filter((day) => day.completed).length >=
    dates.filter((date) => date <= today).length;
  return layAfterRace(
    workouts,
    dates.filter((date) => date > today || (date === today && !doneToday)),
    legFreeAfter(week.raceRun),
    week.smallPlates,
    week.unit,
    week.inPlace
  );
}

/**
 * The order the next week opens in, as indexes into `workouts`: the plan's
 * own where this week moved it (`withPlacesBack`), from the session at
 * `upNext`. What a line read before the rollover names (`carriedLifts.ts`,
 * `liftsOpeningNextWeek`).
 */
export function openingOrder(
  workouts: readonly WorkoutDay[],
  upNext: number,
  weekWasTrained: boolean
): number[] {
  const places = workouts.map((day, i) => day.placeBeforeRace ?? i);
  const isMoved = workouts.some((day) => day.placeBeforeRace !== undefined);
  const order = places
    .map((_, i) => i)
    .sort((a, b) => places[a] - places[b] || a - b);
  const lead = isMoved && !weekWasTrained ? 0 : order.indexOf(upNext);
  return lead > 0 ? [...order.slice(lead), ...order.slice(0, lead)] : order;
}

/**
 * The plan's own order again, after a week `layAfterRace` moved, and where
 * the session at `upNext` is in it: the one the week didn't reach still
 * opens the next (Lift4 (11)). A week with nothing done opens as the plan
 * does. A week that moved nothing comes back as it was.
 */
export function withPlacesBack(
  workouts: WorkoutDay[],
  upNext: number,
  weekWasTrained: boolean
): { workouts: WorkoutDay[]; upNext: number } {
  if (workouts.every((day) => day.placeBeforeRace === undefined))
    return { workouts, upNext };
  const sorted = workouts
    .map((day, i) => ({ day, place: day.placeBeforeRace ?? i, i }))
    .sort((a, b) => a.place - b.place || a.i - b.i);
  return {
    workouts: sorted.map(({ day: { placeBeforeRace: _place, ...day } }) => day),
    upNext:
      weekWasTrained && upNext >= 0
        ? sorted.findIndex(({ i }) => i === upNext)
        : -1,
  };
}

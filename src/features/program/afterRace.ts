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
} from "@/lib/dateHelpers";
import { offOn } from "@/lib/runPause";
import {
  getScheduledRunStatus,
  isScheduledRunCompleted,
} from "@/lib/scheduledRunStatus";
import { isLowerBodyDay, loadsTheLegs } from "./easierToday";
import { legBackIn } from "./easedBack";
import { lighterBy, loadGridFor, lowerWithinKit } from "./loadSteps";
import {
  loweringOf,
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

/** What says which race a plan's week follows. */
type RacedPlan = Partial<Pick<ProgramState, "raceRun" | "runPlan">>;

/** The race just run, as the plan keeps it (`raceRun`), or the run plan's
 *  own until then: the race of its last week, or of its recovery. */
function raceBehind(state: RacedPlan | null | undefined) {
  return state?.raceRun ?? recoveryRaceOf(state?.runPlan);
}

/**
 * The race the leg-free days count from, once it has been run: what the week
 * after a race and a plan saved on race day keep on the plan. Null while the
 * race is still ahead of `before`.
 */
export function raceRunBefore(
  state: RacedPlan,
  before: string
): NonNullable<ProgramState["raceRun"]> | null {
  const race = raceBehind(state);
  return race && race.targetDate < before
    ? { distance: race.distance, targetDate: race.targetDate }
    : null;
}

/** What says whether the race of the week a plan is in was run. */
type RaceWeekPlan = Partial<
  Pick<
    ProgramState,
    | "raceWeek"
    | "liftWeekKey"
    | "runPlan"
    | "runDays"
    | "runsOff"
    | "manualCompletions"
  >
>;

/** The race day of the race week a plan is in, and its row in the week's
 *  runs. The row says it where the server has let the race go and taken its
 *  goal off the plan (`raceReconciliation.js`), or put the next one there. */
function raceDayOfWeek(state: RaceWeekPlan) {
  const isThisWeeks = (day: string | undefined): day is string =>
    !!day &&
    (!state.liftWeekKey ||
      localWeekKey(parseLocalDate(day)) === state.liftWeekKey);
  const row = state.runDays?.find(
    (run) => run.type === "race" && isThisWeeks(run.date)
  );
  const goal = recoveryRaceOf(state.runPlan)?.targetDate;
  return { date: isThisWeeks(goal) ? goal : row?.date, row };
}

/**
 * Whether the race of the week a plan is in was not run (decided on
 * 25 December 2026): on race day the plan had the person's runs off, or on
 * the run and walk steps (D2), and no run was saved on that date. Their
 * lifts then go on as in any other week. Someone hurt for two weeks was told
 * "Your lifts don't change", and then given half weights for their legs while
 * they "recover from the race".
 *
 * Any run saved that day says it was run, whatever was said before it. So
 * does silence: someone who said nothing and saved nothing may have run it
 * without the app. And runs that couldn't be read (`runs` null) are never
 * taken for none, unless the server read them and marked the race not run.
 */
export function raceNotRun(
  state: RaceWeekPlan,
  runs: readonly { date?: string }[] | null | undefined
): boolean {
  if (state.raceWeek !== "race" || state.runPlan?.phase === "recovery")
    return false;
  const { date, row } = raceDayOfWeek(state);
  if (!date) return false;
  const pause = state.runPlan?.pause;
  const wasOff =
    offOn(state, date).runs ||
    (pause?.kind === "ladder" && pause.since <= date);
  if (!wasOff) return false;
  if (
    row &&
    (isScheduledRunCompleted(getScheduledRunStatus(row)) ||
      (row.id && state.manualCompletions?.[row.id]))
  )
    return false;
  return runs
    ? !runs.some((run) => run.date === date)
    : row?.status === "race_no_show";
}

/** The days after the plan's race with nothing heavy for the legs. Null with
 *  no race, or a race too short to have any. */
export function legFreeWindow(
  state: RacedPlan | null | undefined
): LegFreeWindow | null {
  const race = raceBehind(state);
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
  state: RacedPlan | null | undefined
): string | null {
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
  const line = legFreeLine(state);
  const window = legFreeWindow(state);
  if (!line || !window) return null;
  const legs = (day.exercises ?? []).filter(loadsTheLegs);
  if (legsAtHalf(state ?? {}, day))
    return `${line} This session’s leg lifts are at about half weight.`;
  if (stepsBackIn(window.distance) && legs.some(isUnderPlan))
    return "This session’s leg lifts are a little lighter than your plan’s while your legs recover.";
  return inWindow(window, date) ? line : null;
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
    day.exercises.some((ex) => loweringOf(ex)?.rested === "race")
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
    (ex, full) => halfWeight(ex.exerciseId, full, smallPlates, unit),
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

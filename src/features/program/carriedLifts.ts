/**
 * The week's lifts around Sunday's long run done on the Monday (D4,
 * `carriedRun.ts`).
 *
 * The week with its long run on Sunday lifts on Monday, and where a leg
 * session opened it the run landed on it, with nothing said. The session
 * with no leg lifts goes first instead, where the split has one, and the
 * rest keep the plan's pattern as near as they can, by the rules it was laid
 * out by: heavy legs off a long run's eve and off two days running. Lifts
 * stay split-ordered (ADR-0002): only the order moves, for this one week.
 * Each session remembers its place (`placeBeforeRace`), so Undo and the next
 * rollover both give the plan's own order back.
 *
 * Where every session has leg lifts nothing moves, and the offer names the
 * one that stays (`liftBesideCarried`), before the person agrees. Nor does it
 * in a week with a session done or skipped, or one chosen to be next. All of
 * it is a Tropos heuristic.
 *
 * On the Monday the server decides what is stored: `functions/lib/
 * carriedRun.js` has its copy, held to this one by
 * `carriedRun.cross.test.ts`.
 */
import {
  parseLocalDate,
  addLocalDays,
  localDateString,
} from "@/lib/dateHelpers";
import { liftWeekDayNames } from "@/lib/liftDayLabel";
import { getScheduledRunStatus } from "@/lib/scheduledRunStatus";
import { liftDatesOf, openingOrder } from "./afterRace";
import { isLowerBodyDay } from "./easierToday";
import { nextUpIndex } from "./nextUpCursor";
import type { ProgramState, WorkoutDay } from "./programTypes";

/** What moving the lifts reads of the plan, and changes. */
export type CarriedLiftsState = Partial<
  Pick<
    ProgramState,
    "workouts" | "nextWorkoutOverride" | "raceWeek" | "liftWeekKey" | "runDays"
  >
>;
type Schedule = ReadonlyArray<{ day: number; type: string }>;

const toDo = (day: WorkoutDay) => !day.completed && day.skipped !== true;

/** The days, in the week of `monday`, before a long run of its own. */
function longRunEves(
  runDays: CarriedLiftsState["runDays"],
  monday: string
): string[] {
  return (runDays ?? [])
    .filter((run) => run.type === "long" && !run.carried && !!run.date)
    .map((run) => localDateString(addLocalDays(parseLocalDate(run.date!), -1)))
    .filter((eve) => eve > monday);
}

/**
 * The order a week still whole takes with the long run on its Monday, as
 * indexes into `workouts`; null where it is the one they are in, and where
 * Monday has no lift. In order: no session with leg lifts on the Monday,
 * where another can go there; the fewest on the eve of the week's own long
 * run or on two days running, which the plan's order is chosen by
 * (`orderForAdjacency`); then as few places changed as can be. Sessions with
 * leg lifts keep their order among themselves, and so do the others, but for
 * the one at `opensWith`, which goes first of them.
 */
function orderAroundCarried(
  workouts: readonly WorkoutDay[],
  monday: string,
  weekSchedule: Schedule,
  runDays: CarriedLiftsState["runDays"],
  opensWith?: number
): number[] | null {
  // With no stored layout, which day the first lift is on is not known.
  if (weekSchedule.length === 0) return null;
  const n = workouts.length;
  const dates = liftDatesOf(monday, weekSchedule).slice(0, n);
  if (dates[0] !== monday) return null;
  const eves = longRunEves(runDays, monday);
  const isEve = dates.map((date) => eves.includes(date));
  const isNextDay = dates.map(
    (date, k) =>
      k > 0 &&
      localDateString(addLocalDays(parseLocalDate(dates[k - 1]), 1)) === date
  );
  const wasLegs = workouts.map(isLowerBodyDay);
  const legs = workouts.flatMap((_, i) => (wasLegs[i] ? [i] : []));
  const others = workouts.flatMap((_, i) => (wasLegs[i] ? [] : [i]));
  const named = others.indexOf(opensWith ?? -1);
  if (named > 0) others.unshift(...others.splice(named, 1));
  let best: { slots: boolean[]; cost: number[] } | null = null;
  // Which places take a session with leg lifts: at most seven, so 128 to try.
  for (let mask = 0; mask < 1 << n; mask++) {
    const slots = workouts.map((_, k) => (mask & (1 << k)) !== 0);
    if (slots.filter(Boolean).length !== legs.length) continue;
    const count = (test: (k: number) => boolean) =>
      slots.filter((leg, k) => leg && test(k)).length;
    const cost = [
      slots[0] ? 1 : 0,
      count((k) => isEve[k]) + count((k) => isNextDay[k] && slots[k - 1]),
      slots.filter((leg, k) => leg !== wasLegs[k]).length,
    ];
    const at = best ? cost.findIndex((c, k) => c !== best!.cost[k]) : 0;
    if (!best || (at >= 0 && cost[at] < best.cost[at])) best = { slots, cost };
  }
  let leg = 0;
  let other = 0;
  const order = best!.slots.map((takesLegs) =>
    takesLegs ? legs[leg++] : others[other++]
  );
  return order.some((from, at) => from !== at) ? order : null;
}

/** Which lift the Monday takes, as an index into `workouts` in the order the
 *  week opens in: the first with no leg lifts, or the first there is. */
export function opensAroundCarried(workouts: readonly WorkoutDay[]): number {
  return Math.max(
    workouts.findIndex((day) => !isLowerBodyDay(day)),
    0
  );
}

/** Whether the lifts are this Monday's week with nothing done in it, skipped
 *  or chosen, and no race's order on it. */
function isWhole(state: CarriedLiftsState, monday: string): boolean {
  return (
    !!state.workouts?.length &&
    state.workouts.every(
      (day) => toDo(day) && day.placeBeforeRace === undefined
    ) &&
    typeof state.nextWorkoutOverride !== "number" &&
    state.raceWeek !== "race" &&
    state.raceWeek !== "after" &&
    !(state.liftWeekKey && state.liftWeekKey > monday)
  );
}

/** The plan with a session without leg lifts on the Monday the long run is
 *  done on, where it has one to put there. */
export function withLiftsAroundCarried<S extends CarriedLiftsState>(
  state: S,
  monday: string,
  weekSchedule: Schedule,
  /** The session Sunday said Monday takes, as an index into its lifts, where
   *  the rollover has ordered the week since (`advanceWeek`). */
  opensWith?: number
): S {
  if (!isWhole(state, monday)) return state;
  const workouts = state.workouts!;
  const order = orderAroundCarried(
    workouts,
    monday,
    weekSchedule,
    state.runDays,
    opensWith
  );
  if (!order) return state;
  return {
    ...state,
    workouts: order.map((from) => ({
      ...workouts[from],
      placeBeforeRace: from,
    })),
  };
}

/**
 * The same for a week whose lifts have just been built again (new lift days,
 * a new session length, a reset) on the Monday a carried long run is still to
 * do on: built again it opens as the plan does, on a leg session or not.
 */
export function withLiftsAroundTodaysCarried<
  S extends CarriedLiftsState & Pick<ProgramState, "manualCompletions">,
>(state: S, today: string, weekSchedule: Schedule): S {
  const isStillToDo = state.runDays?.some(
    (run) =>
      run.carried &&
      run.date === today &&
      getScheduledRunStatus(run) === "planned" &&
      !(run.id && state.manualCompletions?.[run.id])
  );
  return isStillToDo
    ? withLiftsAroundCarried(state, today, weekSchedule)
    : state;
}

/** The plan's own order again, once the long run has left Monday; as it is
 *  where a session has been done, skipped or chosen since. */
export function withLiftsBack<S extends CarriedLiftsState>(state: S): S {
  const { workouts } = state;
  if (
    !workouts?.length ||
    state.raceWeek === "after" ||
    typeof state.nextWorkoutOverride === "number" ||
    !workouts.every((day) => toDo(day) && day.placeBeforeRace !== undefined)
  )
    return state;
  return {
    ...state,
    workouts: [...workouts]
      .sort((a, b) => a.placeBeforeRace! - b.placeBeforeRace!)
      .map(({ placeBeforeRace: _place, ...day }) => day),
  };
}

/** The lift on the Monday a carried long run goes on, by its name in its
 *  week, where it has leg lifts: the one that stays, or the one that moves
 *  later in the week for the session named in `instead`. */
export interface LiftBesideCarried {
  lift: string;
  instead: string | null;
}

/**
 * What the offer and the confirmation say of Monday's lift; null when Monday
 * has none, or one with no leg lifts. `today` is the run's Sunday or the
 * Monday after it: on the Sunday the week isn't built, and this is the order
 * the rollover opens it in. On the Monday no lift moves while one is
 * `underWay`, open on the phone or not saved yet, so the offer says it stays.
 */
export function liftBesideCarried(
  state: CarriedLiftsState | null | undefined,
  today: string,
  weekSchedule: Schedule | null | undefined,
  underWay = false
): LiftBesideCarried | null {
  const plan = state?.workouts ?? [];
  if (!state || plan.length === 0 || !weekSchedule?.length) return null;
  const isSunday = parseLocalDate(today).getDay() === 0;
  const monday = isSunday
    ? localDateString(addLocalDays(parseLocalDate(today), 1))
    : today;
  if (!liftDatesOf(monday, weekSchedule).includes(monday)) return null;
  const names = liftWeekDayNames(plan.map((day) => day.dayName));
  // A week started early is already the one Monday is in.
  const isNextWeek =
    isSunday && !(state.liftWeekKey && state.liftWeekKey >= monday);
  const up = nextUpIndex(state as Pick<ProgramState, "workouts">);
  if (!isNextWeek) {
    if (up < 0 || !isLowerBodyDay(plan[up])) return null;
    // On the Monday, one done is that day's, and the next up is for another.
    // Done by the Sunday, in a week started early, it was not.
    if (
      !isSunday &&
      state.liftWeekKey === monday &&
      plan.some((day) => day.completed)
    )
      return null;
    // On the Monday, moved already.
    const moved =
      underWay && !isSunday
        ? state
        : withLiftsAroundCarried(state, monday, weekSchedule);
    const first = moved === state ? null : moved.workouts![0].placeBeforeRace!;
    return { lift: names[up], instead: first === null ? null : names[first] };
  }
  const rotated = openingOrder(
    plan,
    up,
    plan.some((day) => day.completed)
  );
  const opens = rotated[0];
  if (!isLowerBodyDay(plan[opens])) return null;
  const first = rotated[opensAroundCarried(rotated.map((i) => plan[i]))];
  return {
    lift: names[opens],
    instead: first === opens ? null : names[first],
  };
}

/** The same in the app's words. */
export function liftBesideCarriedLine(
  beside: LiftBesideCarried | null
): string | null {
  if (!beside) return null;
  return beside.instead
    ? `Monday’s lift becomes ${beside.instead}, and ${beside.lift} moves later in the week.`
    : `Monday’s lift stays: ${beside.lift}, which works your legs.`;
}

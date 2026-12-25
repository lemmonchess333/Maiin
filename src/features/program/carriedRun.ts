/**
 * Sunday's long run, done on the Monday after (D4).
 *
 * A run moves inside its own week (`runReschedule.ts`), so on Sunday the
 * long run had nowhere to go, and on Monday its card had gone: started then,
 * it was credited to Monday's easy 30 and the long run stayed missed. Two
 * ways to the same week:
 *
 *   on Sunday   "Tomorrow" puts the run on Monday. Next week isn't built
 *               yet, so the row waits in this week's run days, dated
 *               Monday, and the rollover lays it on the new week
 *               (`carriedWeek`).
 *   on Monday   "Do Sunday's long run today" takes it from the week the
 *               rollover kept (`runWeekHistory`).
 *
 * Either way it is one row, `ScheduledRunDay.carried`: the run keeps its id,
 * and it is planned and done on Monday, as any moved run is on its new day,
 * so no week counts it twice and last week isn't short of it. Monday's own
 * run comes out, so the two are never stacked. Monday only: from Tuesday the
 * run would crowd the new week's own sessions. A Tropos heuristic.
 *
 * Not offered: into race week, where the plan is already cut; while the
 * runs are eased or off (D2) or the week is one back from a break (A2),
 * which a full long run would undo; in recovery from a race; or to someone
 * who ran nothing in the long run's own week, for whom it is a jump.
 *
 * The server's half is `functions/lib/carriedRun.js`, which decides what is
 * stored; `carriedRun.cross.test.ts` pins the two. The rules above need the
 * runs and the templates, so they are this side's: the server holds the run
 * to its days, its status and the race.
 */
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "@/lib/dateHelpers";
import {
  adjacentDemandingRuns,
  isLongScheduledRun,
  runOccupiesDate,
} from "@/lib/runSpacing";
import { isVolumeEligible, type RunRecord } from "@/lib/runStatsEligibility";
import type { ScheduleDay } from "@/lib/scheduleUtils";
import {
  getScheduledRunStatus,
  isScheduledRunCompleted,
} from "@/lib/scheduledRunStatus";
import { RUN_TEMPLATES, isScheduledRaceRunDay } from "@/lib/workoutTemplates";
import {
  HARD_RUN_TYPES,
  type ManualCompletion,
  type ProgramState,
  type RunWeekSnapshot,
  type ScheduledRunDay,
} from "./programTypes";
import { runWeekKeyOf } from "./reductionWeek";
import { returnWeekOf } from "./returnWeek";

/** What a carry reads of the plan, and changes. */
export type CarryState = Pick<
  ProgramState,
  | "runDays"
  | "runPlan"
  | "runWeekHistory"
  | "manualCompletions"
  | "pendingFellBehindPrompt"
>;

/** The share of the long run a run has to cover to have been it: the claim
 *  map's own bar for a planned distance (`scheduledRunCompletion.ts`). */
const COVERS_SHARE = 0.7;

/** Behind is under half the week's runs done (`FELL_BEHIND_THRESHOLD`,
 *  functions/lib/fellBehindWeek.js). */
const FELL_BEHIND_BELOW = 0.5;

const dayAfter = (day: string, days = 1) =>
  localDateString(addLocalDays(parseLocalDate(day), days));
const weekOf = (day: string) => localWeekKey(parseLocalDate(day));
const dayOfWeek = (day: string) => parseLocalDate(day).getDay();

/** Whether a row is Sunday's run still waiting in its own week for the
 *  rollover, rather than one on this week's Monday. */
export function awaitsRollover(run: ScheduledRunDay): boolean {
  return !!run.carried && run.weekKey === weekOf(run.carried.from);
}

type Schedule = readonly Pick<ScheduleDay, "day" | "type">[];

/** Whether a run is a hard one on a lift day (`computeRunMove`). */
function clashes(run: ScheduledRunDay, day: number, weekSchedule: Schedule) {
  const dayType = weekSchedule.find((d) => d.day === day)?.type;
  return (
    HARD_RUN_TYPES.has(run.type) && (dayType === "lift" || dayType === "both")
  );
}

/** The run's row on the Monday after. */
function onMonday(
  run: ScheduledRunDay,
  weekSchedule: Schedule
): ScheduledRunDay {
  const from = run.date!;
  const monday = dayAfter(from);
  return {
    ...run,
    date: monday,
    dayIndex: 1,
    movedFromDate: run.movedFromDate ?? from,
    movedToDate: monday,
    clashesWithLift: clashes(run, 1, weekSchedule),
    carried: { from },
  };
}

/** The run's row back on Sunday, in its own week. */
function backOnSunday(
  run: ScheduledRunDay,
  weekSchedule: Schedule
): ScheduledRunDay {
  const { carried, movedToDate: _to, movedFromDate, ...rest } = run;
  const from = carried!.from;
  return {
    ...rest,
    date: from,
    dayIndex: dayOfWeek(from),
    weekKey: weekOf(from),
    clashesWithLift: clashes(run, dayOfWeek(from), weekSchedule),
    // Moved to Sunday from another day first: it still was.
    ...(movedFromDate && movedFromDate !== from
      ? { movedFromDate, movedToDate: from }
      : {}),
  };
}

const byDate = (a: ScheduledRunDay, b: ScheduledRunDay) =>
  (a.date ?? "").localeCompare(b.date ?? "") || a.dayIndex - b.dayIndex;

/** A run week with the carried run laid on its Monday, in Monday's own
 *  run's place. */
function laidOn(
  runDays: readonly ScheduledRunDay[],
  carried: ScheduledRunDay,
  weekKey: string,
  flag?: ProgramState["pendingFellBehindPrompt"]
): ScheduledRunDay[] {
  const monday = carried.date!;
  const inPlaceOf = runDays.find((rd) =>
    runOccupiesDate(rd, monday, 1, weekKey)
  );
  return [
    ...runDays.filter((rd) => rd !== inPlaceOf),
    {
      ...carried,
      weekKey,
      carried: {
        from: carried.carried!.from,
        ...(inPlaceOf ? { inPlaceOf } : {}),
        ...(flag ? { flag } : {}),
      },
    },
  ].sort(byDate);
}

/** Last week as the weekly check would grade it without the run that moved
 *  out of it: the flag it set before the run was carried goes, or says the
 *  runs left. */
function flagWithoutRun(
  flag: ProgramState["pendingFellBehindPrompt"],
  weekKey: string
): ProgramState["pendingFellBehindPrompt"] {
  if (!flag || flag.weekKey !== weekKey) return flag;
  const weeklyTarget = flag.weeklyTarget - 1;
  const completedRatio =
    weeklyTarget < 1 ? 1 : flag.realRunCount / weeklyTarget;
  return completedRatio < FELL_BEHIND_BELOW
    ? { ...flag, weeklyTarget, completedRatio }
    : undefined;
}

/** The flag once the run is back in its week: the one `flagWithoutRun` took
 *  away or changed, unless it has been answered since. */
function flagWithRun(
  now: ProgramState["pendingFellBehindPrompt"],
  carried: NonNullable<ScheduledRunDay["carried"]>
): ProgramState["pendingFellBehindPrompt"] {
  const { flag, from } = carried;
  if (!flag) return now;
  const left = flagWithoutRun(flag, weekOf(from));
  const isAsLeft = left ? now?.weekKey === left.weekKey : !now;
  return isAsLeft ? flag : now;
}

/** The plan with a run of Sunday's on the Monday after, or null when it
 *  can't be: `today` is that Sunday or that Monday. */
export function carriedToMonday<S extends CarryState>(
  state: S,
  runDayId: string,
  today: string,
  weekSchedule: Schedule
): S | null {
  // D2: no long run onto a Monday while something hurts, or ill.
  if (state.runPlan?.pause) return null;
  const movable = (run: ScheduledRunDay | undefined): run is ScheduledRunDay =>
    !!run?.date &&
    !run.carried &&
    dayOfWeek(run.date) === 0 &&
    (today === run.date || today === dayAfter(run.date)) &&
    !isScheduledRaceRunDay(run) &&
    getScheduledRunStatus(run) === "planned" &&
    !state.manualCompletions?.[runDayId] &&
    !raceInWeekOf(state, dayAfter(run.date));

  const live = state.runDays ?? [];
  if (live.some((rd) => rd.carried)) return null;
  const waiting = live.find((rd) => rd.id === runDayId);
  if (waiting)
    return movable(waiting)
      ? {
          ...state,
          runDays: live.map((rd) =>
            rd === waiting ? onMonday(waiting, weekSchedule) : rd
          ),
        }
      : null;

  const weeks = state.runWeekHistory ?? [];
  const ended = weeks.find((week) =>
    week.runDays.some((rd) => rd.id === runDayId)
  );
  const run = ended?.runDays.find((rd) => rd.id === runDayId);
  if (!ended || ended.manualCompletions?.[runDayId] || !movable(run))
    return null;
  // The week the rollover built, this one: the run goes on its Monday.
  const weekKey = weekOf(today);
  if (today !== dayAfter(run.date!) || runWeekKeyOf(state) !== weekKey)
    return null;
  const monday = live.find((rd) => runOccupiesDate(rd, today, 1, weekKey));
  if (
    monday &&
    (isScheduledRaceRunDay(monday) ||
      isScheduledRunCompleted(getScheduledRunStatus(monday)) ||
      (monday.id && state.manualCompletions?.[monday.id]))
  )
    return null;
  const flag = state.pendingFellBehindPrompt;
  return withFlag(
    {
      ...state,
      runDays: laidOn(
        live,
        onMonday(run, weekSchedule),
        weekKey,
        flag?.weekKey === ended.weekKey ? flag : undefined
      ),
      runWeekHistory: weeks.map((week) =>
        week === ended
          ? { ...week, runDays: week.runDays.filter((rd) => rd !== run) }
          : week
      ),
    },
    flagWithoutRun(flag, ended.weekKey)
  );
}

function withFlag<S extends CarryState>(
  state: S,
  flag: ProgramState["pendingFellBehindPrompt"]
): S {
  const { pendingFellBehindPrompt: _flag, ...rest } = state;
  return {
    ...rest,
    ...(flag ? { pendingFellBehindPrompt: flag } : {}),
  } as S;
}

/** The plan with a carried run back on its Sunday and Monday's own run back
 *  on Monday, or null when no such run is on the plan or its Monday has
 *  gone. */
export function carryUndone<S extends CarryState>(
  state: S,
  runDayId: string,
  today: string,
  weekSchedule: Schedule
): S | null {
  const live = state.runDays ?? [];
  const run = live.find((rd) => rd.id === runDayId);
  if (
    !run?.carried ||
    getScheduledRunStatus(run) !== "planned" ||
    state.manualCompletions?.[runDayId] ||
    today > run.date! ||
    // Monday's own run would come back as the plan had it (D2).
    state.runPlan?.pause
  )
    return null;
  const back = backOnSunday(run, weekSchedule);
  if (awaitsRollover(run))
    return {
      ...state,
      runDays: live.map((rd) => (rd === run ? back : rd)),
    };
  const { inPlaceOf } = run.carried;
  return withFlag(
    {
      ...state,
      runDays: [
        ...live.filter((rd) => rd !== run),
        ...(inPlaceOf ? [inPlaceOf] : []),
      ].sort(byDate),
      runWeekHistory: keptInWeek(state.runWeekHistory ?? [], back),
    },
    flagWithRun(state.pendingFellBehindPrompt, run.carried)
  );
}

/** The weeks kept, with a run back in the one it was planned in. */
function keptInWeek(
  weeks: readonly RunWeekSnapshot[],
  run: ScheduledRunDay
): RunWeekSnapshot[] {
  const weekKey = run.weekKey!;
  return weeks.some((week) => week.weekKey === weekKey)
    ? weeks.map((week) =>
        week.weekKey === weekKey
          ? { ...week, runDays: [...week.runDays, run].sort(byDate) }
          : week
      )
    : [...weeks, { weekKey, runDays: [run] }].sort((a, b) =>
        a.weekKey.localeCompare(b.weekKey)
      );
}

/** On Sunday, the long run already put on tomorrow, and the way back. */
export function movedToTomorrow(
  state: Pick<CarryState, "runDays"> | null | undefined,
  today: string
): ScheduledRunDay | null {
  return (
    state?.runDays?.find(
      (rd) =>
        rd.id &&
        awaitsRollover(rd) &&
        rd.carried?.from === today &&
        getScheduledRunStatus(rd) === "planned"
    ) ?? null
  );
}

// ── The rollover's half ──────────────────────────────────────────────

/** The run days of the week being left, and the run waiting in them for the
 *  week after, on its Monday. */
export function splitCarried(runDays: readonly ScheduledRunDay[]): {
  runDays: ScheduledRunDay[];
  carried: ScheduledRunDay | null;
} {
  const carried = runDays.find(awaitsRollover) ?? null;
  return { runDays: runDays.filter((rd) => rd !== carried), carried };
}

/**
 * The week the rollover built with Sunday's run on its Monday, or null when
 * it can't take one: the runs are eased or off (D2), the plan has moved past
 * that week, or its Monday is the race. The run then stays where it was
 * planned.
 */
export function carriedWeek(
  week: Pick<ProgramState, "runDays" | "runPlan">,
  carried: ScheduledRunDay,
  weekStart: string
): ScheduledRunDay[] | null {
  const runDays = week.runDays ?? [];
  if (
    week.runPlan?.pause ||
    runDays.length === 0 ||
    carried.date !== weekStart ||
    runDays.some(
      (rd) =>
        rd.weekKey !== weekStart ||
        (rd.date === weekStart && isScheduledRaceRunDay(rd))
    )
  )
    return null;
  return laidOn(runDays, carried, weekStart);
}

/** The week the plan lays again on a changed layout (`layoutRunWeek.ts`), with
 *  a run still to do on Monday kept in it: a change of lift days on that
 *  Monday, or on the Sunday before it, dropped the long run. `lay` builds the
 *  week from the days as they stood without it. */
export function layAroundCarried<
  T extends { runDays: ScheduledRunDay[]; runPlan?: unknown },
>(
  runDays: readonly ScheduledRunDay[],
  today: string,
  lay: (runDays: ScheduledRunDay[]) => T
): T {
  const carried = runDays.find(
    (rd) =>
      rd.carried && rd.date! >= today && getScheduledRunStatus(rd) === "planned"
  );
  if (!carried) return lay([...runDays]);
  const { inPlaceOf } = carried.carried!;
  const laid = lay([
    ...runDays.filter((rd) => rd !== carried),
    ...(inPlaceOf ? [inPlaceOf] : []),
  ]);
  if (!laid.runPlan) return laid;
  return {
    ...laid,
    runDays: awaitsRollover(carried)
      ? [...laid.runDays, carried].sort(byDate)
      : laidOn(laid.runDays, carried, carried.weekKey!, carried.carried!.flag),
  };
}

/** A run that couldn't be carried, back on its Sunday. */
export const notCarried = backOnSunday;

// ── The offer ────────────────────────────────────────────────────────

/** Whether the plan's race falls in the week of `day`. */
function raceInWeekOf(state: CarryState, day: string): boolean {
  const race = state.runPlan?.raceGoal?.targetDate;
  return !!race && weekOf(race) === weekOf(day);
}

/** What the offer reads of a saved run (`SavedRun`). */
export interface CarryRun extends RunRecord {
  day: string;
  scheduledRunId?: string;
}

function templateOf(run: ScheduledRunDay) {
  return RUN_TEMPLATES.find(
    (t) => t.id === (run.userOverride || run.templateId)
  );
}

/** Whether a run covered enough of a planned one to have been it. */
function covers(run: CarryRun, planned: ScheduledRunDay): boolean {
  const { targetDistanceKm, targetDurationMinutes } =
    templateOf(planned)?.config ?? {};
  if (targetDistanceKm)
    return (run.distance ?? 0) >= targetDistanceKm * 1000 * COVERS_SHARE;
  return (
    !!targetDurationMinutes &&
    (run.duration ?? 0) >= targetDurationMinutes * 60 * COVERS_SHARE
  );
}

/** Sunday's long run, offered on Monday. */
export interface LongRunOffer {
  run: ScheduledRunDay;
  /** "tomorrow" on the Sunday itself, "today" on the Monday. */
  when: "tomorrow" | "today";
  /** Monday's own run, which comes out. Null when it has none, and on
   *  Sunday, when the week isn't built. */
  comesOut: ScheduledRunDay | null;
  /** The run on the day after, when it is a hard one: said, not refused. */
  hardNext: ScheduledRunDay | null;
  /** They have run it already today, from another card: taking the offer
   *  counts it. */
  alreadyRun: boolean;
}

/** The long run the plan still holds for the Sunday of `today`, or for the
 *  day before when `today` is a Monday, whatever was run. */
function sundaysLongRun(
  state: CarryState | null | undefined,
  today: string
): { run: ScheduledRunDay; week: RunWeekSnapshot } | null {
  if (!state?.runPlan) return null;
  const weekday = dayOfWeek(today);
  const thisWeek = weekOf(today);
  if (runWeekKeyOf(state) !== thisWeek) return null;
  const week =
    weekday === 0
      ? {
          weekKey: thisWeek,
          runDays: state.runDays ?? [],
          manualCompletions: state.manualCompletions,
        }
      : weekday === 1
        ? state.runWeekHistory?.find(
            (w) => w.weekKey === dayAfter(thisWeek, -7)
          )
        : undefined;
  const sunday = weekday === 0 ? today : dayAfter(today, -1);
  const run = week?.runDays.find(
    (rd) =>
      rd.id &&
      rd.date === sunday &&
      rd.weekKey === week.weekKey &&
      !rd.carried &&
      isLongScheduledRun(rd) &&
      // An ultra's second long run is there for the day after the first.
      !templateOf(rd)?.config.backToBack &&
      getScheduledRunStatus(rd) === "planned"
  );
  return week && run ? { run, week } : null;
}

/** The first day of the week whose runs decide today's offer, so a screen
 *  reads them: last week's Monday, on a Monday whose Sunday held a long run.
 *  Null on any other day. */
export function lateLongRunSince(
  state: CarryState | null | undefined,
  today: string
): string | null {
  return sundaysLongRun(state, today)?.week.weekKey ?? null;
}

/**
 * Sunday's long run, as today can offer it: on Sunday for tomorrow, on
 * Monday for today. Null when there is none to offer (the header's list).
 * `runs` are the saved runs from `lateLongRunSince` on; without them read,
 * don't ask.
 */
export function longRunOffer(
  state: CarryState | null | undefined,
  today: string,
  runs: readonly CarryRun[]
): LongRunOffer | null {
  const found = sundaysLongRun(state, today);
  const plan = state?.runPlan;
  if (!found || !state || !plan) return null;
  const { run, week } = found;
  const monday = dayAfter(run.date!);
  if (
    plan.pause ||
    plan.phase === "recovery" ||
    returnWeekOf(plan.comingBack, weekOf(today)) !== null ||
    raceInWeekOf(state, monday)
  )
    return null;

  const marks: Readonly<Record<string, ManualCompletion>> = {
    ...week.manualCompletions,
    ...state.manualCompletions,
  };
  if (marks[run.id!]) return null;
  const counted = runs.filter((r) => isVolumeEligible(r));
  const itsWeek = counted.filter(
    (r) => r.day >= week.weekKey && r.day <= run.date!
  );
  const done = (r: CarryRun) => r.scheduledRunId === run.id || covers(r, run);
  if (itsWeek.some(done)) return null;
  // Nothing run all week: the long run would be the first run back.
  if (itsWeek.length === 0 && !week.runDays.some((rd) => rd.id && marks[rd.id]))
    return null;
  if (monday !== today)
    return {
      run,
      when: "tomorrow",
      comesOut: null,
      hardNext: null,
      alreadyRun: false,
    };

  const live = state.runDays ?? [];
  if (live.some((rd) => rd.carried)) return null;
  const comesOut =
    live.find((rd) => runOccupiesDate(rd, today, 1, weekOf(today))) ?? null;
  if (
    comesOut &&
    (isScheduledRunCompleted(getScheduledRunStatus(comesOut)) ||
      (comesOut.id && marks[comesOut.id]))
  )
    return null;
  // Run already today: the long run itself counts, and anything else is
  // Monday's run done.
  const ranToday = counted.filter((r) => r.day === today);
  const alreadyRun = ranToday.some(
    (r) => done(r) && (!comesOut?.id || r.scheduledRunId !== comesOut.id)
  );
  if (ranToday.length > 0 && !alreadyRun) return null;
  return {
    run,
    when: "today",
    comesOut:
      comesOut && getScheduledRunStatus(comesOut) === "planned"
        ? comesOut
        : null,
    hardNext: adjacentDemandingRuns({ ...run, date: today }, live)[0] ?? null,
    alreadyRun,
  };
}

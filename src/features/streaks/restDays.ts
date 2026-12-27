import type {
  ProgramState,
  RaceDistance,
} from "@/features/program/programTypes";
import { isRaceRestDay } from "@/features/program/raceRest";
import { RECOVERY_STEPS } from "@/features/program/recoverySteps";
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "@/lib/dateHelpers";
import { offOn, runsAreOff } from "@/lib/runPause";
import { isNotThisWeek } from "@/lib/scheduledRunStatus";
import { beforeStart } from "@/lib/startDay";
import {
  dayTypeFor,
  resolveTrainingDayForDate,
  runsWrittenForWeek,
  weekScheduleFor,
} from "@/lib/trainingResolver";

/**
 * The plan's rest days, which keep the streak (App1 Q32, 13 November 2026:
 * "the streak stays as days, with covered rest days").
 *
 * A day the person's plan holds as rest neither breaks the streak nor asks
 * for a session: it counts as a day of it, as a logged day does. A
 * three-day lifter who logs only their lifts keeps a streak through the
 * four days between, where before every one of those days needed a meal or
 * the week's one forgiven day.
 *
 * A rest day is a day the plan holds no session, read the way Home reads
 * today (`todaySession`): the person's week schedule for the lifts
 * (`weekScheduleFor`, ADR-0002's split order), and the plan's run days for
 * the runs, pinned to their dates, so a run moved to another day, or a
 * taper or crowded week that drops one, leaves its old day at rest. The two days
 * before a race and race day hold no lifting (`isRaceRestDay`), so a lift
 * on one of them is the plan's rest too. A past week's runs are read from
 * the pattern, but for the run weekdays the plan gave no run on, which the
 * rollover keeps (`ProgramState.restedRunDays`).
 *
 * A held day (D2) is one the plan asks nothing of because something hurts or
 * the person is ill (`offOn`): every day of an illness, whose lifts wait too,
 * and of runs taken off a plan with no lifts; on one that lifts, the run days
 * alone, since its lifts are still asked for and its rest days still earned.
 * The streak stands still over it: it is not broken and the day is not
 * counted, where a rest day is. Counted, one log and "I'm ill" made a year's
 * streak and its badge.
 *
 * Not a rest day:
 * - a planned session not done, skipped or not (a crowded week's removed
 *   run is no longer planned): a day off the plan is
 *   the Streak1 grace's (one in any seven), as it always was;
 * - any day for a person with no plan, one whose week holds no session:
 *   with nothing planned there is nothing to rest from, and every day
 *   would be covered. Their streak is Streak1's;
 * - a day before the account began.
 *
 * Pure. The streak hook builds the set over the days it reads; the server
 * never reads a plan for the streak, it reads `keptThrough`, which the app
 * stores from this (`useStreaks`).
 */

/** What the rest days are read from: the profile's week schedule, the day
 *  the account began and the programme's run days and race. */
export interface StreakPlan {
  /** The profile's schedule fields (`weekScheduleFor`); none before the
   *  profile has loaded, which plans nothing. */
  profile: Parameters<typeof weekScheduleFor>[0];
  /** The day the account began (`startDayKey`), null while not known. */
  startKey: string | null;
  programState: ProgramState | null | undefined;
  /** Read as if nothing had been said to hurt and nobody were ill
   *  (`withoutPause`). */
  pauseUnsaid?: true;
}

/**
 * The plan as other people's copy of the streak reads it: the days
 * "Something hurts" or "I'm ill" took off are days of the usual week again,
 * so nothing worked out from it says that anything was said. The same plan
 * where nothing was.
 */
export function withoutPause(plan: StreakPlan): StreakPlan {
  const state = plan.programState;
  const pause = state?.runPlan?.pause;
  return (pause && runsAreOff(pause)) || state?.runsOff?.length
    ? { ...plan, pauseUnsaid: true }
    : plan;
}

/** Whether the plan holds any session at all. */
export function planHoldsSessions(plan: StreakPlan): boolean {
  if (!plan.profile) return false;
  if ((plan.programState?.runDays?.length ?? 0) > 0) return true;
  return weekScheduleFor(plan.profile).some((d) => d.type !== "rest");
}

/** A day the streak needs no log on: the plan's rest, which counts, or a day
 *  held for being ill or hurt, which does not. */
type QuietDay = "rest" | "held";

/** The next week's runs may not yet be written when a race finishes. Use
 *  the scheduler's earliest return for the forecast. A booked race alone
 *  says nothing about recovery, and a second race still has its own slot. */
function restingAfterRace(plan: ProgramState["runPlan"], day: string): boolean {
  const race =
    plan?.phase === "recovery"
      ? (plan.raceGoal ?? plan.recoveryRace)
      : plan?.recoveryRace;
  if (!race || day <= race.targetDate || day === plan?.raceGoal?.targetDate)
    return false;
  const steps = RECOVERY_STEPS[race.distance as RaceDistance];
  return (
    !!steps &&
    day <
      localDateString(
        addLocalDays(parseLocalDate(race.targetDate), steps.firstRun)
      )
  );
}

/** What the plan makes of `dateKey`, read on `todayKey`; null for a day that
 *  asks for a session. */
export function quietDay(
  dateKey: string,
  plan: StreakPlan,
  todayKey: string
): QuietDay | null {
  const { profile, programState } = plan;
  if (!profile) return null;
  if (beforeStart(dateKey, plan.startKey)) return null;
  const off = offOn(programState, dateKey);
  // The person may now run freely with no weekly targets. The days they
  // already took off remain held, without turning every new day into rest.
  if (off.runs && !plan.pauseUnsaid && (off.lifts || !holdsLifts(profile)))
    return "held";
  if (!planHoldsSessions(plan)) return null;
  const currentWeekKey = localWeekKey(parseLocalDate(todayKey));
  const resolved = resolveTrainingDayForDate({
    dateKey,
    profile,
    programState: programState ?? null,
    currentWeekKey,
    todayKey,
  });
  const weekKey = localWeekKey(parseLocalDate(dateKey));
  if (off.runs && !plan.pauseUnsaid && resolved.scheduleType === "run")
    return "held";
  const heldNoRun = off.runs
    ? // Read as if it had not been taken off: the usual week's day.
      !plan.pauseUnsaid
    : weekKey < currentWeekKey
      ? programState?.restedRunDays?.includes(dateKey) === true
      : runsWrittenForWeek(
          plan.pauseUnsaid
            ? {
                runDays: programState?.runDays,
                runPlan: {
                  emptyRunWeekKey: programState?.runPlan?.emptyRunWeekKey,
                },
              }
            : programState,
          weekKey,
          currentWeekKey
        );
  let type = dayTypeFor(resolved, heldNoRun);
  // A deliberate plan change removes just the run. A hybrid day still asks
  // for its lift. An ordinary skipped run is still a missed session.
  if (
    (resolved.run.runDay && isNotThisWeek(resolved.run.runDay)) ||
    (!resolved.run.runDay && restingAfterRace(programState?.runPlan, dateKey))
  ) {
    type = type === "both" || type === "lift" ? "lift" : "rest";
  }
  if (type === "rest") return "rest";
  // A race's rest days hold no lifting, so a lift there is the plan's rest.
  return type === "lift" && isRaceRestDay(programState?.runPlan, dateKey)
    ? "rest"
    : null;
}

const holdsLifts = (profile: NonNullable<StreakPlan["profile"]>): boolean =>
  weekScheduleFor(profile).some((d) => d.type === "lift" || d.type === "both");

/** The plan's quiet days from `fromKey` to `toKey`, both included. */
export function quietDays(
  plan: StreakPlan,
  fromKey: string,
  toKey: string,
  todayKey: string
): { rest: Set<string>; held: Set<string> } {
  const out = { rest: new Set<string>(), held: new Set<string>() };
  if (
    !planHoldsSessions(plan) &&
    !plan.programState?.runsOff?.length &&
    !runsAreOff(plan.programState?.runPlan?.pause)
  )
    return out;
  for (
    let d = parseLocalDate(fromKey);
    localDateString(d) <= toKey;
    d = addLocalDays(d, 1)
  ) {
    const key = localDateString(d);
    const quiet = quietDay(key, plan, todayKey);
    if (quiet) out[quiet].add(key);
  }
  return out;
}

/** A long pause can push the last log beyond the diary window. Retain its
 *  certificate only if the plan still accounts for every intervening day
 *  as held. Never infer old rest days from today's schedule. */
export function heldBeforeWindow(
  plan: StreakPlan,
  lastLog: string,
  windowStart: string,
  todayKey: string
): string[] | null {
  if (
    !plan.startKey ||
    !lastLog ||
    lastLog < plan.startKey ||
    lastLog >= windowStart ||
    quietDay(windowStart, plan, todayKey) !== "held"
  )
    return null;
  const older: string[] = [];
  for (
    let d = addLocalDays(parseLocalDate(windowStart), -1);
    localDateString(d) > lastLog;
    d = addLocalDays(d, -1)
  ) {
    const key = localDateString(d);
    if (quietDay(key, plan, todayKey) !== "held") return null;
    older.push(key);
  }
  return older;
}

/** How far ahead held days are kept through: as far back as the streak reads.
 *  They end when the person says it is better, which nothing can forecast, and
 *  the evening nudge must not ask for a log meanwhile. */
const HELD_AHEAD_DAYS = 90;

/**
 * The last day a streak that ends on `endKey` is kept through without
 * another log: `endKey`, then each rest or held day straight after it. Days
 * ahead
 * of today are read from the plan as it stands, so this is a forecast,
 * kept for the readers that cannot read a plan: the server's evening
 * nudge, and other people reading a public profile, whose copy is worked
 * out without a pause (`computePublicStreak`).
 */
export function keptThroughAfter(
  endKey: string,
  plan: StreakPlan,
  todayKey: string
): string {
  let through = endKey;
  // A marathon can remove an entire week. Stop on the first actual
  // session rather than assuming every seven days will contain one.
  for (let i = 0; i < HELD_AHEAD_DAYS; i++) {
    const next = localDateString(addLocalDays(parseLocalDate(through), 1));
    const quiet = quietDay(next, plan, todayKey);
    if (!quiet) break;
    through = next;
  }
  return through;
}

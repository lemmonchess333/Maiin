/**
 * The week Progress draws before the first session (owner, 6 December
 * 2026, DESIGN_GUIDE §14w): the person's own, as Home lays it out
 * (`sessionWeek`), so the two cannot plan one week two ways.
 *
 * This week when it still holds a session. A plan made late in a week can
 * hold none (a lifter on Monday, Wednesday and Friday who signs up on a
 * Saturday), and seven bare days would say nothing was planned: then it is
 * next week, as Home will draw it on Monday. That week is the plan moved
 * on by the Monday rollover itself (`roll`, which the caller loads from
 * its own chunk), laid out as on its first day. With nothing in either,
 * a person who runs freely and does not lift, it is this week, bare.
 *
 * For an account with nothing saved, which is the only one this picture
 * is drawn for: no saved lift or run is read.
 */
import type { UserProfile } from "@/lib/auth";
import { addLocalDays, localWeekKey, parseLocalDate } from "@/lib/dateHelpers";
import type { LayoutSession } from "@/lib/layOutWeek";
import { sessionWeek, type SessionWeek } from "@/lib/sessionWeek";
import type { WeekStripDay } from "@/lib/weekStripDays";
import type { ProgramState } from "@/features/program/programTypes";

/** A session the picture draws: one still to do, under way or done. One
 *  skipped, missed, rested before a race or dated before the account
 *  began is no bar. */
const DRAWN = new Set<LayoutSession["state"]>([
  "planned",
  "today",
  "in-progress",
  "done",
]);

/** The sessions of a day that the picture draws, in Home's order. */
export function drawnSessions(day: WeekStripDay): LayoutSession[] {
  return day.day.sessions.filter((session) => DRAWN.has(session.state));
}

export function weekHoldsSession(week: SessionWeek): boolean {
  return week.days.some((day) => drawnSessions(day).length > 0);
}

export interface FirstWeek {
  week: SessionWeek;
  /** The week holding today, or the one after it. */
  which: "this" | "next";
}

/** The plan as the Monday rollover leaves it on `weekKey`'s first day. */
export type RollToWeek = (
  state: ProgramState,
  profile: UserProfile,
  weekKey: string
) => ProgramState;

export interface FirstWeekInput {
  /** The local day, "yyyy-MM-dd". */
  today: string;
  profile: UserProfile | null;
  programState: ProgramState | null;
}

/** This week, as Home draws it today. */
export function thisWeekOf({
  today,
  profile,
  programState,
}: FirstWeekInput): SessionWeek {
  return sessionWeek({
    weekKey: localWeekKey(parseLocalDate(today)),
    today,
    profile,
    programState,
    workouts: [],
    runs: [],
  });
}

/** Next week, as Home will draw it on its Monday with nothing done before
 *  then; null with no plan or no profile to roll it with. */
export function nextWeekOf(
  { today, profile, programState }: FirstWeekInput,
  roll: RollToWeek
): SessionWeek | null {
  if (!profile || !programState) return null;
  const monday = localWeekKey(
    addLocalDays(parseLocalDate(localWeekKey(parseLocalDate(today))), 7)
  );
  return sessionWeek({
    weekKey: monday,
    today: monday,
    profile,
    programState: roll(programState, profile, monday),
    workouts: [],
    runs: [],
  });
}

/** Which of the two the picture draws. */
export function pickFirstWeek(
  thisWeek: SessionWeek,
  nextWeek: SessionWeek | null
): FirstWeek {
  if (weekHoldsSession(thisWeek) || !nextWeek || !weekHoldsSession(nextWeek))
    return { week: thisWeek, which: "this" };
  return { week: nextWeek, which: "next" };
}

/**
 * The plan card that opens the trial offer (owner, 19 December 2026): the
 * week the person has just built, before a word about Pro, as Calm opens
 * its paywall on "Your plan is ready". The week is Home's own, as
 * Progress draws it before the first session (`firstWeekPicture`): this
 * week while it holds a session, else next week.
 *
 * Its words count what the week holds and name the first session to do,
 * as Home names the next one ("Full Body A on Monday"). With no session in
 * the week (a person who runs freely and does not lift), there is no card:
 * the offer keeps its plain "Your plan is ready".
 */
import type { UserProfile } from "@/lib/auth";
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";
import { drawnSessions } from "@/lib/firstWeekPicture";
import { plannedSessionName } from "@/lib/plannedSessionName";
import type { SessionWeek } from "@/lib/sessionWeek";
import type { ProgramState } from "@/features/program/programTypes";
import { formatWeekday } from "@/utils/formatters";

export interface TrialPlanCard {
  /** "3 lifts and 1 run this week", "2 runs next week". */
  title: string;
  /** "Full Body A first, on Monday", "Easy run first, today"; null when
   *  every session in the week is done. */
  first: string | null;
}

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** When a day is, from today: "today", "tomorrow", "on Monday". */
function whenOf(dayKey: string, today: string): string {
  if (dayKey === today) return "today";
  if (dayKey === localDateString(addLocalDays(parseLocalDate(today), 1)))
    return "tomorrow";
  return `on ${formatWeekday(parseLocalDate(dayKey))}`;
}

export function trialPlanCard({
  week,
  which,
  today,
  profile,
  programState,
}: {
  week: SessionWeek;
  which: "this" | "next";
  /** The local day, "yyyy-MM-dd". */
  today: string;
  profile: UserProfile | null;
  programState: ProgramState | null;
}): TrialPlanCard | null {
  const sessions = week.days.flatMap((day) =>
    drawnSessions(day).map((session) => ({ day: day.key, session }))
  );
  const lifts = sessions.filter((s) => s.session.sport === "lift").length;
  const runs = sessions.length - lifts;
  if (sessions.length === 0) return null;
  const parts = [
    ...(lifts > 0 ? [count(lifts, "lift")] : []),
    ...(runs > 0 ? [count(runs, "run")] : []),
  ].join(" and ");
  const next = sessions.find((s) => s.session.state !== "done") ?? null;
  return {
    title: `${parts} ${which === "next" ? "next week" : "this week"}`,
    first: next
      ? `${plannedSessionName(next.session, profile, programState)} first, ${whenOf(next.day, today)}`
      : null,
  };
}

/**
 * "Something comes up", asked of the app: a missed lift from the week's own
 * layout (`layOutWeek`), a short session (`buildExpressSession`) and a
 * lighter one (`buildEasierSession`).
 */
import type { WorkoutDay } from "@/features/program/programTypes";
import { buildExpressSession } from "@/features/program/expressSession";
import {
  buildEasierSession,
  EASIER_LOAD_SHARE,
} from "@/features/program/easierToday";
import { sessionDayContext } from "@/features/program/sessionDay";
import { layOutWeek } from "@/lib/layOutWeek";
import { liftWeekDayNames } from "@/lib/liftDayLabel";
import type { SiteChange, SiteMissed } from "@/website/data/types";
import { DAYS, DAY_NAMES, dayAfter, dayKeyOf } from "./dates";
import type { PrintedSeason } from "./season";

/** A lift of the season, by the day it is planned for. */
function liftOn(season: PrintedSeason, date: string) {
  const morning = season.mornings.get(date);
  const done = season.sessions.find((s) => s.date === date);
  if (!morning || !done) throw new Error(`no lift on ${date}`);
  const names = liftWeekDayNames(morning.state.workouts.map((d) => d.dayName));
  return {
    morning,
    day: morning.state.workouts[done.dayIndex],
    index: done.dayIndex,
    session: names[done.dayIndex] ?? done.dayName,
    minutes: done.minutes,
    // The rests the session's timer runs, so the minutes agree.
    rest: sessionDayContext(morning.state, morning.profile).rest,
  };
}

/** The lift of `date` not done, read the next morning. */
function missed(season: PrintedSeason, date: string): SiteMissed {
  const { morning, index, session } = liftOn(season, date);
  const monday = dayAfter(date, -DAYS.indexOf(dayKeyOf(date)));
  const layout = layOutWeek({
    weekKey: monday,
    today: dayAfter(date, 1),
    profile: morning.profile,
    programState: morning.state,
    workouts: morning.workouts,
    runs: morning.runs,
    claimMap: morning.claimMap,
  });
  const lift = layout.days
    .flatMap((d) => d.sessions)
    .find((s) => s.sport === "lift" && s.index === index);
  const to = lift?.sport === "lift" && lift.date ? lift.date : null;
  // With no lift day left the week holds it as still to do, and it is the
  // first lift of the next one.
  const nextLift = season.sessions.find((s) => s.date > dayAfter(monday, 6));
  const day = to ?? nextLift?.date;
  if (!day) throw new Error(`the lift of ${date} has nowhere to go`);
  return {
    session,
    from: dayKeyOf(date),
    to: to ? dayKeyOf(to) : null,
    toDay: DAY_NAMES[dayKeyOf(day)],
    nextWeek: to === null,
  };
}

function changed(
  session: string,
  minutesBefore: number,
  before: WorkoutDay,
  after: { exercises: WorkoutDay["exercises"]; estimatedMinutes: number }
): SiteChange {
  const kept = new Map(after.exercises.map((ex) => [ex.instanceId, ex]));
  return {
    session,
    minutesBefore,
    minutes: after.estimatedMinutes,
    exercises: before.exercises.flatMap((ex) => {
      const now = kept.get(ex.instanceId);
      return now
        ? [
            {
              id: ex.exerciseId,
              name: ex.name,
              reps: now.reps,
              sets: now.sets,
              setsBefore: ex.sets,
              kg: now.weight,
              kgBefore: ex.weight,
            },
          ]
        : [];
    }),
    dropped: before.exercises
      .filter((ex) => !kept.has(ex.instanceId))
      .map((ex) => ex.name),
  };
}

/** A cut worth telling: under this many minutes saved, the page has no
 *  short session to show. The app cuts by sets and prices by the clock
 *  (`buildExpressSession` says why), so a small session is hardly shorter
 *  for it, and no sentence may call it a half-hour one. */
const WORTH_MINUTES = 10;

export function changesOn(season: PrintedSeason, date: string) {
  const { day, session, minutes, rest } = liftOn(season, date);
  const short = changed(
    session,
    minutes,
    day,
    buildExpressSession(day, "express30", rest)
  );
  return {
    missed: missed(season, date),
    short: minutes - short.minutes >= WORTH_MINUTES ? short : null,
    easier: changed(session, minutes, day, buildEasierSession(day, rest)),
  };
}

/** 85, as in "about 85% of the weight". */
export const EASIER_PERCENT = Math.round(EASIER_LOAD_SHARE * 100);

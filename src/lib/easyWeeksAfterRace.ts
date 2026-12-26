/**
 * What the app says of the weeks a race plan keeps easy after a marathon or
 * longer, and of the ones that step back up after them (`recoveryRace.ts`):
 * Train's banner, the race editor's preview and the weeks ahead read one
 * rule, so none of them can promise a build the weeks don't hold.
 */
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
  wholeWeeksBetween,
} from "@/lib/dateHelpers";
import {
  easingBackFrom,
  EASY_WEEKS_AFTER,
  easyUntil,
  isEasingWeek,
  planCarriesOn,
  steppingUpFrom,
  type RaceBehind,
} from "@/features/program/recoveryRace";
import { runsAreOff, type RunPause } from "@/lib/runPause";
import { formatWeekdayDayMonth } from "@/utils/formatters";

type PlanRead = Parameters<typeof easingBackFrom>[0] & {
  /** The Monday of a week the plan holds no run in. */
  emptyRunWeekKey?: string;
  pause?: RunPause;
};

export const longRaceWord = (race: { distance: string }) =>
  race.distance === "marathon" ? "marathon" : "ultra";

const dayWords = (key: string) => formatWeekdayDayMonth(parseLocalDate(key));

/** What such a week is called, in place of the race plan's phase: it is a
 *  week of its build by the calendar only. Null for any other. */
export function easingWeekName(
  plan: Parameters<typeof easingBackFrom>[0],
  weekKey: string
): "Recovery" | "Building back" | null {
  if (easingBackFrom(plan, weekKey)) return "Recovery";
  return steppingUpFrom(plan, weekKey) ? "Building back" : null;
}

/** Where such a week stands, for the kicker beside Home's date: "Recovery
 *  week 1 of 2", "Recovery" in what is left of the race's own week. */
export function easingWeekPosition(
  plan: Parameters<typeof easingBackFrom>[0],
  todayKey: string
): string | null {
  const weekKey = localWeekKey(parseLocalDate(todayKey));
  const name = easingWeekName(plan, weekKey);
  const until = easyUntil(easingBackFrom(plan, weekKey));
  if (!until) return name;
  const left = wholeWeeksBetween(weekKey, until);
  return left > EASY_WEEKS_AFTER
    ? name
    : `Recovery week ${EASY_WEEKS_AFTER - left + 1} of ${EASY_WEEKS_AFTER}`;
}

/** A day with no run in the plan, in the weeks it keeps easy: what the rest
 *  is for. Null in any other. */
export function easyWeekRestLine(
  plan: Parameters<typeof easingBackFrom>[0],
  dateKey: string
): string | null {
  const race = easingBackFrom(plan, localWeekKey(parseLocalDate(dateKey)));
  return race && dateKey > race.targetDate
    ? `Your legs are recovering from the ${longRaceWord(race)}.`
    : null;
}

/** Train's banner in one of those weeks, or null in any other. With the runs
 *  off, or on the run and walk, the week holds none of the runs it names, and
 *  the pause says so itself. */
export function easyWeeksBanner(
  plan: PlanRead | null | undefined,
  todayKey: string
): { title: string; description: string } | null {
  if (runsAreOff(plan?.pause) || plan?.pause?.kind === "ladder") return null;
  const weekKey = localWeekKey(parseLocalDate(todayKey));
  const next = plan?.raceGoal;
  const steppingUp = steppingUpFrom(plan, weekKey);
  if (steppingUp) {
    return {
      title: `Building back from your ${longRaceWord(steppingUp)}`,
      description: `Easy runs only this week, longer than the recovery's. The plan for your next race carries on from ${dayWords(planCarriesOn(steppingUp, next)!.from)}.`,
    };
  }
  const race = easingBackFrom(plan, weekKey);
  const until = easyUntil(race);
  if (!race || !until) return null;
  const from = planCarriesOn(race, next)!.from;
  const raceInThem = !!next?.targetDate && next.targetDate < until;
  const title = `Recovering from your ${longRaceWord(race)}`;
  if (plan?.emptyRunWeekKey === weekKey) {
    const nextMonday = localDateString(
      addLocalDays(parseLocalDate(weekKey), 7)
    );
    return {
      title,
      description:
        raceInThem || nextMonday >= until
          ? "No runs this week, while your legs recover."
          : `No runs this week, while your legs recover. Easy runs start on ${dayWords(nextMonday)}, and the plan for your next race carries on from ${dayWords(from)}.`,
    };
  }
  return {
    title,
    description: raceInThem
      ? "Easy runs only up to your next race, while your legs recover."
      : `Easy runs only until ${dayWords(from)}, while your legs recover${from > until ? `, and longer ones from ${dayWords(until)}` : ""}. The plan for your next race carries on from there.`,
  };
}

/** The race editor's line on a plan that starts inside those weeks, and
 *  whether the race is too close to step back up in. */
export function easyWeeksPreviewLine(
  race: RaceBehind | null,
  next: { distance: string; targetDate: string },
  todayKey: string
): string | null {
  const until = easyUntil(race);
  const own = planCarriesOn(race, next);
  if (
    !race ||
    !until ||
    !own ||
    !isEasingWeek(race, next, localWeekKey(parseLocalDate(todayKey)))
  )
    return null;
  if (next.targetDate < until)
    return `Every run up to it is easy, while your legs recover from the ${longRaceWord(race)}.`;
  const easy = `Runs stay easy until ${dayWords(own.from)}, while your legs recover from the ${longRaceWord(race)}.`;
  if (own.stepUpsLost === 0) return easy;
  return own.from > until
    ? `${easy} The race is too close for more than one week of building back up.`
    : `${easy} The race is too close for the ${own.stepUpsLost > 1 ? "easy weeks that usually build" : "easy week that usually builds"} back up after that.`;
}

/** The race editor's line where a marathon or longer has just gone by and
 *  nothing says it was run. */
export function notLoggedLine(race: RaceBehind | null): string | null {
  return race
    ? `If you ran the ${longRaceWord(race)} on ${dayWords(race.targetDate)}, log it before you save this, so the first weeks stay easy.`
    : null;
}

/** What one of those weeks is, in the picture of the weeks ahead. `hasRun`
 *  is whether it holds one. */
export function easyWeekNote(
  plan: Parameters<typeof easingBackFrom>[0],
  weekKey: string,
  hasRun = true
): string | null {
  const steppingUp = steppingUpFrom(plan, weekKey);
  if (steppingUp && hasRun)
    return `Building back from the ${longRaceWord(steppingUp)}: easy runs only, longer than the recovery's.`;
  const race = easingBackFrom(plan, weekKey);
  if (!race) return null;
  return hasRun
    ? `Easy week: short runs only while your legs recover from the ${longRaceWord(race)}.`
    : `No runs this week, while your legs recover from the ${longRaceWord(race)}.`;
}

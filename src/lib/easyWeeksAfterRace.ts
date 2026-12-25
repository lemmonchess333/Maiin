/**
 * What the app says of the weeks a race plan keeps easy after a marathon or
 * longer (`recoveryRace.ts`): Train's banner, the race editor's preview and
 * the weeks ahead read one rule, so none of them can promise a build the
 * weeks don't hold.
 */
import { localWeekKey, parseLocalDate } from "@/lib/dateHelpers";
import {
  easingBackFrom,
  easyUntil,
  isEasyWeekAfter,
  type RaceBehind,
} from "@/features/program/recoveryRace";
import { formatWeekdayDayMonth } from "@/utils/formatters";

const raceWord = (race: RaceBehind) =>
  race.distance === "marathon" ? "marathon" : "ultra";

/** Train's banner in one of those weeks, or null in any other. */
export function easyWeeksBanner(
  plan: Parameters<typeof easingBackFrom>[0],
  todayKey: string
): { title: string; description: string } | null {
  const race = easingBackFrom(plan, localWeekKey(parseLocalDate(todayKey)));
  const until = easyUntil(race);
  if (!race || !until) return null;
  const next = plan?.raceGoal?.targetDate;
  return {
    title: `Recovering from your ${raceWord(race)}`,
    description:
      next && next < until
        ? "Easy runs only up to your next race, while your legs recover."
        : `Easy runs only until ${formatWeekdayDayMonth(parseLocalDate(until))}, while your legs recover. The plan for your next race carries on from there.`,
  };
}

/** The race editor's line on a plan that starts inside those weeks. */
export function easyWeeksPreviewLine(
  race: RaceBehind | null,
  targetDate: string,
  todayKey: string
): string | null {
  const until = easyUntil(race);
  if (
    !race ||
    !until ||
    !isEasyWeekAfter(race, localWeekKey(parseLocalDate(todayKey)))
  )
    return null;
  return targetDate < until
    ? `Every run up to it is easy, while your legs recover from the ${raceWord(race)}.`
    : `Runs stay easy until ${formatWeekdayDayMonth(parseLocalDate(until))}, while your legs recover from the ${raceWord(race)}.`;
}

/** What one of those weeks is, in the picture of the weeks ahead. */
export function easyWeekNote(
  plan: Parameters<typeof easingBackFrom>[0],
  weekKey: string
): string | null {
  const race = easingBackFrom(plan, weekKey);
  return race
    ? `Easy week: short runs only while your legs recover from the ${raceWord(race)}.`
    : null;
}

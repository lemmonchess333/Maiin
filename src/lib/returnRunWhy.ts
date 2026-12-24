/**
 * What a run in a return week says of itself, in place of its reason in the
 * plan (A1, A2): the plan changed because the person was away, and says so
 * once a week. Which week it is comes from `returnWeek.ts`; nothing here
 * decides a run.
 *
 * A long run by time (C1) says so here too: like a return, it is the week's
 * own reason and not the plan's phase.
 *
 * It names what the week holds, from the runs in it, and why it is shorter,
 * and nothing about the person: no days off, no runs missed, no word on
 * fitness lost.
 */
import type { ComingBack } from "@/features/program/layoffDetection";
import type { ScheduledRunDay } from "@/features/program/programTypes";
import { returnWeekOf, type ReturnWeek } from "@/features/program/returnWeek";
import type { DistanceUnit } from "@/lib/distanceUnits";
import { longRunDistanceLabel } from "@/lib/runLabels";
import { isRunWalkTemplateId, RUN_TEMPLATES } from "@/lib/workoutTemplates";

const templateOf = (run: ScheduledRunDay) =>
  RUN_TEMPLATES.find((t) => t.id === (run.userOverride ?? run.templateId));

/** C1: a long run by time, for a person whose pace isn't known yet. */
export const TIMED_LONG_RUN_WHY =
  "This long run is by time until a saved run gives us your pace.";

/** F3: said on the first hard session back (`firstHardBack`), wherever that
 *  day's session is shown. */
export const FIRST_HARD_BACK_WHY =
  "Your first harder run since your break. Go by feel, with no pace to hit.";

/** Whether a day holds that run by time, as the plan gave it. */
export const isTimedLongRun = (
  runDay: ScheduledRunDay | null | undefined
): boolean =>
  !!runDay && !runDay.userOverride && runDay.trainingBasis?.reason === "timed";

const isHardRun = (run: ScheduledRunDay) =>
  ["tempo", "intervals"].includes(templateOf(run)?.type ?? "");

/** How many hard sessions the week `weekKey` of `runDays` holds. */
export const hardRunsIn = (
  runDays: readonly ScheduledRunDay[] | null | undefined,
  weekKey: string
): number =>
  (runDays ?? []).filter((run) => run.weekKey === weekKey && isHardRun(run))
    .length;

/** From this many days off the first run back is welcomed by name: the
 *  three weeks Home's own "Welcome back" counts from. */
const WELCOMED_DAYS = 21;

/** "Second week back": which one it is, from 1. */
const WEEKS_BACK = [
  "First",
  "Second",
  "Third",
  "Fourth",
  "Fifth",
  "Sixth",
] as const;
const weekBack = (week: number) =>
  `${WEEKS_BACK[Math.min(week, WEEKS_BACK.length) - 1]} week back`;

const ONE_HARDER = "One harder session this week. The rest is easy.";

/** The line for `runDay`, one of `runDays`, or null for a run that keeps its
 *  own reason. */
export function returnRunWhy(
  runDay: ScheduledRunDay,
  runDays: readonly ScheduledRunDay[] | null | undefined,
  comingBack: ComingBack | null | undefined,
  unit: DistanceUnit,
  /** F3: the first hard session back (`firstHardBack`), run by feel. */
  firstHard = false
): string | null {
  if (isTimedLongRun(runDay)) return TIMED_LONG_RUN_WHY;
  if (firstHard) return FIRST_HARD_BACK_WHY;
  if (!comingBack || !runDay.weekKey || !runDay.date) return null;
  const at = returnWeekOf(comingBack, runDay.weekKey);
  if (!at || runDay.date < comingBack.back) return null;
  const week = (runDays ?? []).filter(
    (run) => run.weekKey === runDay.weekKey && !!run.date
  );
  // A race week keeps its own reasons: nothing in it was eased.
  if (week.some((run) => templateOf(run)?.type === "race")) return null;
  const hard = week.filter(isHardRun).length;
  const type = templateOf(runDay)?.type;
  if (isHardRun(runDay)) return hard === 1 ? ONE_HARDER : null;
  if (at.week > 1)
    return type === "long"
      ? at.share < 1
        ? `${weekBack(at.week)}. The long run is still a little shorter while you build back up.`
        : `${weekBack(at.week)}. The long run is easy, and the plan carries on from here.`
      : null;

  const sinceBack = week
    .filter((run) => run.date! >= comingBack.back)
    .sort((a, b) => a.date!.localeCompare(b.date!));
  const isFirst = sinceBack[0]?.date === runDay.date;
  const isShortBreak = isAboutFullLength(at);
  if (isFirst && type === "easy") {
    if (comingBack.daysOff >= WELCOMED_DAYS) {
      const long = sinceBack.find((run) => templateOf(run)?.type === "long");
      // A long run the person picked is theirs, not where the plan starts.
      const km = long?.userOverride
        ? undefined
        : long && templateOf(long)?.config.targetDistanceKm;
      return km === undefined
        ? "Welcome back. Your first week is easy."
        : `Welcome back. Your first week is easy, and your long run starts at ${longRunDistanceLabel(km, unit)}.`;
    }
    if (hard > 0)
      return "First week back. Start with an easy run: the harder session comes later in the week.";
    return isShortBreak || runWalks(sinceBack)
      ? "First week back. Every run this week is easy."
      : "First week back. Every run is easy, and the week is shorter while you build back up.";
  }
  if (runDay.date === sinceBack.find(hasStrides)?.date)
    return "First week back. This one is easy with a few quick strides.";
  if (type === "long")
    return isShortBreak
      ? "First week back. The long run is easy, and no longer than you’ve run lately."
      : "First week back. The long run is easy and shorter than usual, and the plan builds from here.";
  // Any other run, which the plan's phase would call the taper's.
  return type === "easy" && hard === 0
    ? "First week back. An easy run like the rest of this week."
    : null;
}

/** What a week of a return is, where the plan's own line for the week would
 *  be about load the person hasn't had: "Your plan", the taper's card. */
export function returnWeekNote(
  comingBack: ComingBack | null | undefined,
  weekKey: string,
  /** The week's runs, which the line is read from. */
  runDays: readonly ScheduledRunDay[]
): string | null {
  const at = returnWeekOf(comingBack, weekKey);
  if (!at || runDays.some((run) => templateOf(run)?.type === "race"))
    return null;
  const hard = runDays.filter(isHardRun).length;
  const back = weekBack(at.week);
  // A run-walk session is as long as the plan has it.
  if (isAboutFullLength(at) || runWalks(runDays))
    return hard === 1
      ? `${back}: one harder session, and the rest is easy.`
      : hard === 0
        ? `${back}: every run is easy.`
        : null;
  if (hard > 0)
    return hard === 1
      ? `${back}: still a little shorter, with one harder session.`
      : null;
  return at.week === 1
    ? `${back}: easy runs and a shorter week while you build back up.`
    : `${back}: still a little shorter, and every run is easy.`;
}

/** Whether a week back is about as long as the plan's own: after 7 to 9 days
 *  off, or easy running through whatever hurt (D2). */
const isAboutFullLength = (at: ReturnWeek) => at.of === 1 || at.share === 1;

const runWalks = (runs: readonly ScheduledRunDay[]) =>
  runs.some((run) => isRunWalkTemplateId(run.userOverride ?? run.templateId));
const hasStrides = (run: ScheduledRunDay) =>
  !!templateOf(run)?.id.endsWith("_strides");

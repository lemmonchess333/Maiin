/**
 * What a run in a return week says of itself, in place of its reason in the
 * plan (A1, A2): the plan changed because the person was away, and says so
 * once a week. Which week it is comes from `returnWeek.ts`; nothing here
 * decides a run.
 *
 * A long run by time (C1) says so here too: like a return, it is the week's
 * own reason and not the plan's phase.
 *
 * It names what the week holds and why it is shorter, and nothing about the
 * person: no days off, no runs missed, no word on fitness lost.
 */
import type { ComingBack } from "@/features/program/layoffDetection";
import type { ScheduledRunDay } from "@/features/program/programTypes";
import { returnShare, returnWeekKind } from "@/features/program/returnWeek";
import { localWeekKey, parseLocalDate } from "@/lib/dateHelpers";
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
  const kind = returnWeekKind(comingBack, runDay.weekKey);
  const week = (runDays ?? []).filter(
    (run) => run.weekKey === runDay.weekKey && !!run.date
  );
  // A race week keeps its own reasons: nothing in it was eased.
  if (week.some((run) => templateOf(run)?.type === "race")) return null;
  const sinceBack = week
    .filter((run) => run.date! >= comingBack.back)
    .sort((a, b) => a.date!.localeCompare(b.date!));
  const isFirst = sinceBack[0]?.date === runDay.date;
  const type = templateOf(runDay)?.type;
  switch (kind) {
    case "detrained": {
      if (!isFirst) return backAgain(type, runDay.date >= comingBack.back);
      const long = sinceBack.find((run) => templateOf(run)?.type === "long");
      // A long run the person picked is theirs, not where the plan starts.
      const km = long?.userOverride
        ? undefined
        : long && templateOf(long)?.config.targetDistanceKm;
      return km === undefined
        ? "Welcome back. Your first week is easy."
        : `Welcome back. Your first week is easy, and your long run starts at ${longRunDistanceLabel(km, unit)}.`;
    }
    case "eased":
      if (isFirst && type === "easy")
        return runWalks(sinceBack) ||
          returnShare(comingBack, runDay.weekKey) === null
          ? "First week back. Every run this week is easy."
          : "First week back. Every run is easy, and the week is shorter while you build back up.";
      if (runDay.date === sinceBack.find(hasStrides)?.date)
        return "First week back. This one is easy with a few quick strides.";
      return backAgain(type, runDay.date >= comingBack.back);
    case "one-hard":
      if (type === "tempo" || type === "intervals")
        return "One harder session this week. The rest is easy.";
      if (type !== "long") return null;
      return returnShare(comingBack, runDay.weekKey) === null
        ? "Second week back. The long run is easy, and the plan carries on from here."
        : "Second week back. The long run is still a little shorter while you build back up.";
    case "hold":
      return isFirst && runDay.weekKey === mondayOf(comingBack.back)
        ? "After a few days off, this week stays where you left it."
        : null;
    default:
      return null;
  }
}

/** Any other run of the first week back, which the plan's phase would call
 *  the taper's. */
const backAgain = (type: string | undefined, since: boolean) =>
  !since
    ? null
    : type === "easy"
      ? "First week back. An easy run like the rest of this week."
      : type === "long"
        ? "First week back. The long run is easy and shorter than usual, and the plan builds from here."
        : null;

/** What a week of a return is, where the plan's own line for the week would
 *  be about load the person hasn't had: "Your plan", the taper's card. */
export function returnWeekNote(
  comingBack: ComingBack | null | undefined,
  weekKey: string,
  /** The week's runs: run-walk sessions are as long as the plan has them. */
  runDays: readonly ScheduledRunDay[] = []
): string | null {
  switch (returnWeekKind(comingBack, weekKey)) {
    case "detrained":
    case "eased":
      return runWalks(runDays) || easyAtFullLength(comingBack, weekKey)
        ? "First week back: every run is easy."
        : "First week back: easy runs and a shorter week while you build back up.";
    case "one-hard":
      return returnShare(comingBack, weekKey) === null
        ? "Second week back: one harder session, and the rest is easy."
        : "Second week back: still a little shorter, with one harder session.";
    case "hold":
      return "After a few days off, this week stays where you left it.";
    default:
      return null;
  }
}

/** D2: back from a pause they ran through, the week is easy and no shorter. */
const easyAtFullLength = (
  comingBack: ComingBack | null | undefined,
  weekKey: string
) =>
  returnWeekKind(comingBack, weekKey) === "eased" &&
  returnShare(comingBack, weekKey) === null;

const runWalks = (runs: readonly ScheduledRunDay[]) =>
  runs.some((run) => isRunWalkTemplateId(run.userOverride ?? run.templateId));
const hasStrides = (run: ScheduledRunDay) =>
  !!templateOf(run)?.id.endsWith("_strides");
const mondayOf = (day: string) => localWeekKey(parseLocalDate(day));

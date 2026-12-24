/**
 * What a run in a return week says of itself, in place of its reason in the
 * plan (A1, A2): the plan changed because the person was away, and says so
 * once a week. Which week it is comes from `returnWeek.ts`; nothing here
 * decides a run.
 *
 * A first long run by time (C1) says so here too: like a return, it is the
 * week's own reason and not the plan's phase.
 *
 * It names what the week holds and nothing about the person: no days off,
 * no runs missed, no word on fitness lost.
 */
import type { ComingBack } from "@/features/program/layoffDetection";
import type { ScheduledRunDay } from "@/features/program/programTypes";
import { returnWeekKind } from "@/features/program/returnWeek";
import type { DistanceUnit } from "@/lib/distanceUnits";
import { longRunDistanceLabel } from "@/lib/runLabels";
import { RUN_TEMPLATES } from "@/lib/workoutTemplates";

const templateOf = (run: ScheduledRunDay) =>
  RUN_TEMPLATES.find((t) => t.id === (run.userOverride ?? run.templateId));

/** C1: the first long run of a person whose pace isn't known yet. */
export const TIMED_LONG_RUN_WHY =
  "Your first long run is by time. After it, we know your pace.";

/** Whether a day holds that run, as the plan gave it. */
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
  unit: DistanceUnit
): string | null {
  if (isTimedLongRun(runDay)) return TIMED_LONG_RUN_WHY;
  if (!comingBack || !runDay.weekKey || !runDay.date) return null;
  const kind = returnWeekKind(comingBack, runDay.weekKey);
  const week = (runDays ?? [])
    .filter((run) => run.weekKey === runDay.weekKey && !!run.date)
    .sort((a, b) => a.date!.localeCompare(b.date!));
  switch (kind) {
    case "detrained": {
      const first = week.find((run) => run.date! >= comingBack.back);
      if (first?.date !== runDay.date) return null;
      const km = week
        .filter((run) => run.date! >= comingBack.back)
        .map(templateOf)
        .find((template) => template?.type === "long")?.config.targetDistanceKm;
      return km === undefined
        ? "Welcome back. Your first week is easy."
        : `Welcome back. Your first week is easy, and your long run starts at ${longRunDistanceLabel(km, unit)}.`;
    }
    case "eased":
      return templateOf(runDay)?.id.endsWith("_strides")
        ? "First week back. This one is easy with a few quick strides."
        : null;
    case "one-hard": {
      const type = templateOf(runDay)?.type;
      return type === "tempo" || type === "intervals"
        ? "One harder session this week. The rest is easy."
        : null;
    }
    default:
      return null;
  }
}

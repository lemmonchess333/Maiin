import type { DistanceUnit } from "./distanceUnits";
import { plannedIntervalPaceSPerKm } from "./intervalRest";
import { distanceLabel } from "./runLabels";
import type { RunFitnessInput } from "./runPaces";
import {
  intervalMinutes,
  timeTrialMinutes,
  type DoseTemplate,
} from "./sessionMinutes";

export { plannedSessionMinutes } from "./sessionMinutes";

/** A planned run's minutes for what depends on how long it takes, such as
 *  its fuelling: a run with a distance at the pace its dose line times it
 *  at, else the template's own. */
export function plannedMinutesAt(
  template: DoseTemplate,
  easyPaceSPerKm: number | null | undefined
): number {
  const km = template.config.targetDistanceKm;
  return template.type === "long" && km && easyPaceSPerKm && easyPaceSPerKm > 0
    ? (km * easyPaceSPerKm) / 60
    : template.estimatedDuration;
}

/**
 * A planned run's minutes, as the app states them (Run21 (5)), or null when
 * it has none to state. A timed run states its time ("40 min"): that is the
 * prescription, not an estimate. A long run states the minutes it takes at
 * the runner's own easy pace when a confirmed benchmark gives one ("about
 * 100 min", rounded to 5). Without one it states none: the template's
 * minutes assume 5:20 to 5:50 /km, so a slower runner's 15 km read "about
 * 80 min" and took over an hour and a half. A race's time is the race's to
 * tell. An interval session is timed the same way: at the runner's own
 * interval pace, with the rest that pace gives (`intervalRestSeconds`), when
 * a confirmed benchmark gives one; the template's minutes assume repeats of
 * about 3:40 /km.
 *
 * `easyPaceSPerKm` and `intervalPaceSPerKm` are the confirmed paces the
 * plan itself uses (`planningEasyPaceSPerKm`, `plannedIntervalPaceSPerKm`,
 * RUN-EV-08's gate): null without one. C1: a long run's own is the pace the
 * plan sizes it at (`longRunPaceSPerKm`), which falls back to the recent
 * runs' and to the longest run the person gave, so "14 km · about 120 min"
 * is said wherever any pace of theirs is known.
 */
export function runMinutesLine(
  template: DoseTemplate,
  easyPaceSPerKm: number | null | undefined,
  intervalPaceSPerKm?: number | null
): string | null {
  const km = template.config.targetDistanceKm;
  const ownIntervals =
    intervalMinutes(template, intervalPaceSPerKm) ??
    timeTrialMinutes(template, intervalPaceSPerKm);
  if (ownIntervals !== null) return `about ${ownIntervals} min`;
  if (!km) return `${template.estimatedDuration} min`;
  if (template.type !== "long" || !easyPaceSPerKm || !(easyPaceSPerKm > 0))
    return null;
  return `about ${Math.round((km * easyPaceSPerKm) / 60 / 5) * 5} min`;
}

/**
 * A planned run's dose, as its cards state it (Run21 (5)): its distance, if
 * it has one, then its minutes, if it has any (`runMinutesLine`). "40 min",
 * "15 km", "15 km · about 100 min".
 */
export function runDoseLine(
  template: DoseTemplate,
  easyPaceSPerKm: number | null | undefined,
  intervalPaceSPerKm?: number | null,
  unit: DistanceUnit = "km"
): string {
  const km = template.config.targetDistanceKm;
  const minutes = runMinutesLine(template, easyPaceSPerKm, intervalPaceSPerKm);
  const distance = km
    ? unit === "km"
      ? `${km} km`
      : distanceLabel(km * 1000, unit)
    : null;
  return distance
    ? [distance, minutes].filter(Boolean).join(" · ")
    : (minutes ?? "");
}

/**
 * A planned run's dose in the reader's unit, from their own paces: its
 * distance in their unit and its minutes ("15 km · about 100 min"), or the
 * minutes of a run with no distance (`runDoseLine`). Train's week and the
 * weekly review's week ahead state a planned run this way. `longRunPace` is
 * the pace the plan sizes its long runs at (`longRunPaceSPerKm`).
 */
export function plannedRunDose(
  template: DoseTemplate,
  fitness: RunFitnessInput | null | undefined,
  unit: DistanceUnit,
  longRunPace: number | null
): string {
  const km = template.config.targetDistanceKm;
  if (km)
    return [
      distanceLabel(km * 1000, unit),
      runMinutesLine(template, longRunPace),
    ]
      .filter(Boolean)
      .join(" · ");
  return runDoseLine(template, longRunPace, plannedIntervalPaceSPerKm(fitness));
}

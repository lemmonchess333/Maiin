/**
 * The minutes a planned session takes for this runner, as its cards state
 * them (`runDose.ts`) and as a time limit weighs it (`runTimeLimits.ts`):
 * one module the plan's engine reads without the words around them.
 */
import { intervalRestSeconds, plannedRepeatPace } from "./intervalRest";
import { raceTimeAtVdot, vdotFromIntervalPace } from "./runPaces";
import type { RunTemplate } from "./workoutTemplates";

export type DoseTemplate = Pick<
  RunTemplate,
  "type" | "estimatedDuration" | "config"
>;

/**
 * The minutes a session with no distance takes, as its cards state them
 * (`runMinutesLine`): an interval session's at the runner's own interval
 * pace when a confirmed benchmark gives one, otherwise the template's.
 * What a hot day's swap offers as an easy run (heatAdjustment.ts), so the
 * easy run lasts as long as the session the card named.
 */
export function plannedSessionMinutes(
  template: DoseTemplate,
  intervalPaceSPerKm?: number | null
): number {
  return (
    intervalMinutes(template, intervalPaceSPerKm) ??
    timeTrialMinutes(template, intervalPaceSPerKm) ??
    template.estimatedDuration
  );
}

/** An interval session's minutes at the runner's interval pace, its
 *  repeats at their own pace (`plannedRepeatPace`, Run24 (5)), rounded to
 *  5; null without intervals or a pace, and for repeats run by feel, whose
 *  minutes are the template's. */
export function intervalMinutes(
  template: DoseTemplate,
  intervalPaceSPerKm: number | null | undefined
): number | null {
  const iv = template.config.intervals;
  const paceSPerKm = plannedRepeatPace(template, intervalPaceSPerKm);
  if (!iv || !paceSPerKm || !(paceSPerKm > 0)) return null;
  const rep =
    iv.workDuration ??
    (iv.workDistance ? (iv.workDistance / 1000) * paceSPerKm : null);
  if (!rep) return null;
  const seconds =
    (iv.warmupDuration ?? 0) +
    (iv.cooldownDuration ?? 0) +
    iv.reps * rep +
    Math.max(0, iv.reps - 1) *
      intervalRestSeconds(iv, paceSPerKm, template.config.repeatsAt);
  return Math.max(5, Math.round(seconds / 60 / 5) * 5);
}

/** A time trial's minutes at the runner's own race pace for its distance,
 *  at the VDOT their interval pace gives back, with its warm-up and
 *  cool-down, rounded to 5; null without a trial or a pace. The template's
 *  minutes assume a 5 km in about 20: a runner of 30 a 5 km read "45 min"
 *  and took 60 (engine audit, 30 November 2026, running 4). */
export function timeTrialMinutes(
  template: DoseTemplate,
  intervalPaceSPerKm: number | null | undefined
): number | null {
  const trial = template.config.timeTrial;
  if (!trial || !intervalPaceSPerKm || !(intervalPaceSPerKm > 0)) return null;
  const vdot = vdotFromIntervalPace(intervalPaceSPerKm);
  if (!(vdot > 0)) return null;
  const seconds =
    trial.warmupSec +
    trial.cooldownSec +
    raceTimeAtVdot(vdot, trial.distanceKm * 1000);
  return Math.max(5, Math.round(seconds / 60 / 5) * 5);
}

import {
  isRunWalkTemplateId,
  OFF_LADDER_RUN_TEMPLATE_IDS,
  RUN_TEMPLATES,
  sameTimeOnFeetFamily,
  type RunTemplate,
} from "@/lib/workoutTemplates";
import { shorteningRank } from "@/lib/planDeloadWeek";
import { plannedSessionMinutes } from "@/lib/sessionMinutes";
import { intervalPaceFromEasyPace } from "@/lib/runPaces";
import type { ScheduledRunDay } from "./programTypes";

/** Recurring availability, chosen by the runner. Null means no extra limit. */
export interface RunTimeLimits {
  sessionMinutes: number | null;
  longRunMinutes: number | null;
}

export function isRunTimeLimits(value: unknown): value is RunTimeLimits {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const limits = value as RunTimeLimits;
  return [limits.sessionMinutes, limits.longRunMinutes].every(
    (minutes) =>
      minutes === null ||
      (typeof minutes === "number" &&
        Number.isInteger(minutes) &&
        minutes >= 30 &&
        minutes <= 150)
  );
}

export function normalizeRunTimeLimits(value: unknown): RunTimeLimits {
  return isRunTimeLimits(value)
    ? {
        sessionMinutes: value.sessionMinutes,
        longRunMinutes: value.longRunMinutes,
      }
    : { sessionMinutes: null, longRunMinutes: null };
}

/** Long runs have a distance target; only confirmed pace personalises its
 * duration. Other templates already include their full timed session. */
export function plannedRunMinutes(
  template: RunTemplate,
  easyPaceSPerKm?: number | null
): number {
  const km = template.config?.targetDistanceKm;
  return template.type === "long" &&
    km &&
    easyPaceSPerKm &&
    Number.isFinite(easyPaceSPerKm) &&
    easyPaceSPerKm > 0
    ? (km * easyPaceSPerKm) / 60
    : template.estimatedDuration;
}

/**
 * The minutes a session takes for a time limit (Eng1 call 10): a long run
 * at the easy pace (`plannedRunMinutes`), an interval session or a time
 * trial at the interval pace that easy pace gives (`intervalPaceFromEasyPace`)
 * as its card states them (`plannedSessionMinutes`), and anything else at
 * its template's minutes. Without a pace, the template's (call 19). A limit
 * read only a long run at the runner's pace, so a runner of 26 with a
 * 45-minute limit kept a "5 x 1 km" whose own card said about 65 minutes
 * (engine audit, 30 November 2026, running 4).
 */
export function limitMinutes(
  template: RunTemplate,
  easyPaceSPerKm?: number | null
): number {
  if (template.type === "long")
    return plannedRunMinutes(template, easyPaceSPerKm);
  return plannedSessionMinutes(
    template,
    intervalPaceFromEasyPace(easyPaceSPerKm)
  );
}

/** Shape only newly generated prescriptions. Saved completions, moves and
 * explicit swaps are carried separately by the existing regeneration path. */
export function fitRunToTimeLimit(
  run: ScheduledRunDay,
  limits: RunTimeLimits | null | undefined,
  easyPaceSPerKm?: number | null
): ScheduledRunDay {
  if (
    !isRunTimeLimits(limits) ||
    run.type === "race" ||
    run.userOverride ||
    run.completed ||
    (run.status && run.status !== "planned")
  )
    return run;
  const original = RUN_TEMPLATES.find(
    (template) => template.id === run.templateId
  );
  if (!original || original.type === "race") return run;
  const limit =
    original.type === "long" ? limits.longRunMinutes : limits.sessionMinutes;
  if (limit === null || limitMinutes(original, easyPaceSPerKm) <= limit)
    return run;
  // A run-walk session is a new runner's (Run20 (5)), never a shorter run.
  // A tempo or interval session is cut to the same kind of work, its own
  // ladder's rungs first (Run24 (5), `shorteningRank`).
  const candidates = RUN_TEMPLATES.filter(
    (template) =>
      shorteningRank(original, template) !== null &&
      !isRunWalkTemplateId(template.id) &&
      !OFF_LADDER_RUN_TEMPLATE_IDS.has(template.id) &&
      // A time trial is fitted to a shorter trial, never to an interval
      // session, nor an interval session to a trial (Run24 (4)).
      Boolean(template.config.timeTrial) ===
        Boolean(original.config.timeTrial) &&
      // Run26 (2): time on feet stays time on feet, a back-to-back a
      // back-to-back, and no other run becomes either.
      sameTimeOnFeetFamily(original, template) &&
      Boolean(template.config?.strides) === Boolean(original.config?.strides) &&
      // Run24 (8): pick-ups stay pick-ups, as strides stay strides.
      Boolean(template.config?.pickUps) === Boolean(original.config?.pickUps) &&
      limitMinutes(template, easyPaceSPerKm) <= limit &&
      limitMinutes(template, easyPaceSPerKm) <
        limitMinutes(original, easyPaceSPerKm)
  ).sort(
    (a, b) =>
      shorteningRank(original, b)! - shorteningRank(original, a)! ||
      limitMinutes(b, easyPaceSPerKm) - limitMinutes(a, easyPaceSPerKm)
  );
  // The catalogue's shortest long tier can still exceed a slow runner's
  // availability. Keep the date and offer an easy timed session honestly.
  const replacement =
    candidates[0] ??
    RUN_TEMPLATES.find((template) => template.id === "easy_30")!;
  return {
    ...run,
    templateId: replacement.id,
    type: replacement.type,
    timeLimit: { minutes: limit, originalTemplateId: original.id },
  };
}

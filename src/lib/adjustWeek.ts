/**
 * Adjust-this-week — the "take it easier" planner (Run13 lock, RUN-02).
 *
 * Pure: computes the per-day template swaps the AdjustWeekSheet previews and
 * applies. Deliberately a THIN composition over the existing per-day override
 * writer — zero new scheduler math (the lock's core constraint):
 *
 *   - only THIS week's remaining days move (programState.runDays is the
 *     current week; past days keep their history)
 *   - only still-PLANNED days move (completed / skipped / missed / race
 *     outcomes are terminal facts, not adjustable prescriptions)
 *   - only QUALITY sessions ease (tempo / intervals → easy_30, the same
 *     template the recovery week emits); easy days are already easy and
 *     RACE DAY IS NEVER TOUCHED
 *   - Eng1 call 16 (owner, 28 November 2026): the long run is kept, as a
 *     step-back week keeps it: it drops to the rung under the highest long
 *     run the block has held (`easierLongRunId`), plain, and never above
 *     the one planned. It used to become an easy 30, so a 28 km long run
 *     became 30 minutes.
 *
 * The race date, plan weeks, and every other runDay field stay put — the
 * apply step routes each swap through overrideRunDay ("changes this day
 * only"), so next week regenerates from the plan as normal.
 *
 * "My week is crowded" (D1) is `crowdedWeek.ts`.
 */
import {
  OFF_LADDER_RUN_TEMPLATE_IDS,
  RUN_TEMPLATES,
  TIME_ON_FEET_LONG_MINUTES,
  timeOnFeetLongId,
  type RunTemplate,
} from "@/lib/workoutTemplates";
import {
  getScheduledRunStatus,
  isScheduledRunStartable,
} from "@/lib/scheduledRunStatus";
import type { ScheduledRunDay } from "@/features/program/programTypes";
import { newRunnerTemplate } from "@/features/program/newRunner";

/** The eased target — one convention, shared with the recovery week. */
export const EASY_TEMPLATE_ID = "easy_30";

export const QUALITY_TYPES = new Set<string>(["tempo", "intervals"]);

/**
 * The highest long run the block has held, as the plan keeps it
 * (`RunPlan.blockInputs`): km on the distance ladder, minutes on a plan in
 * time on feet. Absent: the week's own long run is the highest.
 */
export interface HeldLongRun {
  km?: number | null;
  minutes?: number | null;
}

/** Run24 (6): the distance ladder's rungs, every 2 km from 6 to 32 km, as
 *  the scheduler's `LONG_RUN_TIERS` has them: the plain long runs, less
 *  `long_15k` and `long_25k`, which stay in the registry for plans that
 *  hold them, off the ladder. */
const KM_RUNGS: readonly RunTemplate[] = RUN_TEMPLATES.filter(
  (t) =>
    t.type === "long" &&
    !t.config.timeOnFeet &&
    !t.config.racePaceBlocks &&
    !OFF_LADDER_RUN_TEMPLATE_IDS.has(t.id) &&
    typeof t.config.targetDistanceKm === "number"
).sort((a, b) => a.config.targetDistanceKm! - b.config.targetDistanceKm!);

/**
 * Eng1 call 16: an easier week's long run, as a step-back week's is
 * (Run24 (6), `rampLongTierId`): the rung under the highest long run the
 * block has held, on its own ladder (2 km rungs, or 15-minute rungs of
 * time on feet), never above the one planned and never under the ladder's
 * first rung. Race-pace blocks go: the easier week holds no quality. Null
 * when the long run stays as it is.
 */
export function easierLongRunId(
  templateId: string,
  held?: HeldLongRun | null
): string | null {
  const tpl = RUN_TEMPLATES.find((t) => t.id === templateId);
  if (!tpl || tpl.type !== "long") return null;
  let target: string | null;
  if (tpl.config.timeOnFeet) {
    const planned = tpl.config.targetDurationMinutes ?? 0;
    const highest = Math.max(planned, held?.minutes ?? 0);
    const under = TIME_ON_FEET_LONG_MINUTES.filter((m) => m < highest).at(-1);
    const minutes = Math.min(
      planned,
      under ?? TIME_ON_FEET_LONG_MINUTES[0] ?? planned
    );
    target = TIME_ON_FEET_LONG_MINUTES.includes(minutes)
      ? timeOnFeetLongId(minutes)
      : templateId;
  } else {
    const planned = tpl.config.targetDistanceKm ?? 0;
    const highest = Math.max(planned, held?.km ?? 0);
    const under = KM_RUNGS.filter(
      (t) => t.config.targetDistanceKm! < highest
    ).at(-1);
    const rung = under ?? KM_RUNGS[0];
    // Never above the planned run; a planned run already under the rung
    // keeps its distance, plain.
    target =
      rung && rung.config.targetDistanceKm! <= planned
        ? rung.id
        : (KM_RUNGS.find((t) => t.config.targetDistanceKm === planned)?.id ??
          (tpl.config.racePaceBlocks ? null : templateId));
  }
  return target && target !== templateId ? target : null;
}

/** A long run's size on its own ladder: its km, or its minutes for one
 *  planned in time on feet. */
export interface LongRunSize {
  km?: number;
  minutes?: number;
}

/**
 * D2: the most a long run may be while something hurts, two rungs under the
 * highest the block has held, and one under this week's own where that is
 * lower: in a lighter week two under the highest was no shorter at all. On
 * the long run's own ladder and never under its first rung. A Tropos
 * heuristic: a rung is what an easier week takes off (`easierLongRunId`),
 * and this is a second. Null for a run that is not a long one.
 */
export function longRunCeiling(
  templateId: string,
  held?: HeldLongRun | null
): LongRunSize | null {
  const tpl = RUN_TEMPLATES.find((t) => t.id === templateId);
  if (!tpl || tpl.type !== "long") return null;
  const most = (rungs: readonly number[], own: number, highest: number) => {
    const under = (size: number, by: number) =>
      rungs.filter((rung) => rung < size).at(-by) ?? rungs[0];
    return Math.min(under(Math.max(own, highest), 2), under(own, 1));
  };
  return tpl.config.timeOnFeet
    ? {
        minutes: most(
          TIME_ON_FEET_LONG_MINUTES,
          tpl.config.targetDurationMinutes ?? 0,
          held?.minutes ?? 0
        ),
      }
    : {
        km: most(
          KM_RUNGS.map((t) => t.config.targetDistanceKm!),
          tpl.config.targetDistanceKm ?? 0,
          held?.km ?? 0
        ),
      };
}

/** A long run held to `ceiling`: the highest rung of its own ladder no
 *  longer than it or than the run planned, and plain, with no race pace.
 *  A ceiling kept in the other ladder's size says nothing. */
export function longRunWithin(
  templateId: string,
  ceiling: LongRunSize
): string {
  const tpl = RUN_TEMPLATES.find((t) => t.id === templateId);
  if (!tpl || tpl.type !== "long") return templateId;
  if (tpl.config.timeOnFeet) {
    const most = Math.min(
      tpl.config.targetDurationMinutes ?? 0,
      ceiling.minutes ?? Infinity
    );
    const rung = TIME_ON_FEET_LONG_MINUTES.filter((m) => m <= most).at(-1);
    return rung ? timeOnFeetLongId(rung) : templateId;
  }
  const most = Math.min(
    tpl.config.targetDistanceKm ?? 0,
    ceiling.km ?? Infinity
  );
  return (
    KM_RUNGS.filter((t) => t.config.targetDistanceKm! <= most).at(-1)?.id ??
    templateId
  );
}

export interface EasySwap {
  /** overrideRunDay key — the stable runDay id when present, else dayIndex. */
  key: string | number;
  /** Local "YYYY-MM-DD" when the day carries one (drives the preview label). */
  date?: string;
  fromTemplateId: string;
  fromName: string;
  toTemplateId: string;
  toName: string;
}

export function planEasierWeek(
  runDays: ScheduledRunDay[],
  todayKey: string,
  /** Run20 (5): the day a new runner's first weeks end. Their runs ease to
   *  the week's run-walk, or to an easy run the build's minutes allow. */
  newRunnerUntil?: string | null,
  /** The highest long run the block has held (`RunPlan.blockInputs`), for
   *  the long run's rung (`easierLongRunId`). */
  heldLong?: HeldLongRun | null,
  /** A3: the day a new runner's build counts from
   *  (`planNewRunnerBuildFrom`). */
  newRunnerBuildFrom?: string | null
): EasySwap[] {
  const easyName =
    RUN_TEMPLATES.find((t) => t.id === EASY_TEMPLATE_ID)?.name ?? "Easy 30";
  const swaps: EasySwap[] = [];
  for (const rd of runDays) {
    // Terminal / completed / skipped days are facts, not prescriptions.
    if (!isScheduledRunStartable(getScheduledRunStatus(rd))) continue;
    // Past days keep their history (missed handling is the server's job).
    if (rd.date && rd.date < todayKey) continue;
    const resolvedId = rd.userOverride ?? rd.templateId;
    const tpl = RUN_TEMPLATES.find((t) => t.id === resolvedId);
    if (!tpl) continue;
    // Eng1 call 16: the long run is kept, a rung under the highest.
    if (tpl.type === "long") {
      const toId = easierLongRunId(tpl.id, heldLong);
      const to = toId ? RUN_TEMPLATES.find((t) => t.id === toId) : undefined;
      if (to)
        swaps.push({
          key: rd.id ?? rd.dayIndex,
          date: rd.date,
          fromTemplateId: tpl.id,
          fromName: tpl.name,
          toTemplateId: to.id,
          toName: to.name,
        });
      continue;
    }
    // Type-based gate (never id string matching — race ids are `5k_race` etc):
    // quality eases; easy stays; race day is NEVER swapped.
    if (!QUALITY_TYPES.has(tpl.type)) continue;
    const newRunners = newRunnerTemplate(
      EASY_TEMPLATE_ID,
      rd.weekKey ?? "",
      newRunnerUntil,
      null,
      newRunnerBuildFrom
    );
    swaps.push({
      key: rd.id ?? rd.dayIndex,
      date: rd.date,
      fromTemplateId: tpl.id,
      fromName: tpl.name,
      toTemplateId: newRunners?.id ?? EASY_TEMPLATE_ID,
      toName: newRunners?.name ?? easyName,
    });
  }
  return swaps;
}

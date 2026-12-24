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
 * "My week is crowded" (D1) is the other half, `planCrowdedWeek`: how many
 * runs fit, and which ones the week keeps. It takes runs out and changes
 * none, so next week follows the plan here too.
 */
import { differenceInCalendarDays } from "date-fns";
import {
  isLongRunTemplate,
  isScheduledRaceRunDay,
  RETIRED_RUN_TEMPLATE_IDS,
  RUN_TEMPLATES,
  TIME_ON_FEET_LONG_MINUTES,
  timeOnFeetLongId,
  type RunTemplate,
} from "@/lib/workoutTemplates";
import { parseLocalDate } from "@/lib/dateHelpers";
import { resolveRunMoveOptions, swapsPlannedRun } from "@/lib/runReschedule";
import { adjacentDemandingRuns } from "@/lib/runSpacing";
import {
  getScheduledRunStatus,
  isNotThisWeek,
  isScheduledRunStartable,
  plannedAgain,
} from "@/lib/scheduledRunStatus";
import type { ScheduledRunDay } from "@/features/program/programTypes";
import { newRunnerTemplate } from "@/features/program/newRunner";

/** The eased target — one convention, shared with the recovery week. */
export const EASY_TEMPLATE_ID = "easy_30";

const QUALITY_TYPES = new Set<string>(["tempo", "intervals"]);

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
    !RETIRED_RUN_TEMPLATE_IDS.has(t.id) &&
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
 * highest the block has held or plans this week, on the long run's own
 * ladder and never under its first rung. A Tropos heuristic: a rung is what
 * an easier week takes off (`easierLongRunId`), and this is a second. Null
 * for a run that is not a long one.
 */
export function longRunCeiling(
  templateId: string,
  held?: HeldLongRun | null
): LongRunSize | null {
  const tpl = RUN_TEMPLATES.find((t) => t.id === templateId);
  if (!tpl || tpl.type !== "long") return null;
  const twoUnder = (rungs: readonly number[], highest: number) =>
    rungs.filter((size) => size < highest).at(-2) ?? rungs[0];
  return tpl.config.timeOnFeet
    ? {
        minutes: twoUnder(
          TIME_ON_FEET_LONG_MINUTES,
          Math.max(tpl.config.targetDurationMinutes ?? 0, held?.minutes ?? 0)
        ),
      }
    : {
        km: twoUnder(
          KM_RUNGS.map((t) => t.config.targetDistanceKm!),
          Math.max(tpl.config.targetDistanceKm ?? 0, held?.km ?? 0)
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
  heldLong?: HeldLongRun | null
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
      newRunnerUntil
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

/* ─── D1: a crowded week ─────────────────────────────────────────── */

/** What a run is for, as the crowded week ranks it. */
type RunPart = "long" | "faster" | "easy";

/** A run of a week being cut, as the sheet names it. */
export interface CrowdedRun {
  id: string;
  /** Local "YYYY-MM-DD". */
  date: string;
  template: RunTemplate;
  part: RunPart;
}

/** What the week's cut is read with, besides its run days. */
export interface CrowdedWeekContext {
  /** Whether a run is done: a saved run or a mark covers it (the claim
   *  map's answer; the run day's own status does not say). */
  isDone: (runDayId: string) => boolean;
  /** The runner is in the weeks back from time off, or a long break is
   *  still on, and the plan has already cut the week. */
  returning: boolean;
}

export interface CrowdedWeek {
  /** The runs left this week that stay, by day. */
  kept: CrowdedRun[];
  /** The runs left this week that come out, by day. */
  out: CrowdedRun[];
  /** Runs planned earlier this week and not done. They come out too: the
   *  person has said what this week holds, and Monday's check must not
   *  count a run they missed before saying so. */
  missed: CrowdedRun[];
}

function crowdedRun(rd: ScheduledRunDay): CrowdedRun | null {
  if (!rd.id || !rd.date) return null;
  const templateId = rd.userOverride || rd.templateId;
  const template = RUN_TEMPLATES.find((t) => t.id === templateId);
  if (!template) return null;
  const part: RunPart = isLongRunTemplate(template)
    ? "long"
    : QUALITY_TYPES.has(template.type)
      ? "faster"
      : "easy";
  return { id: rd.id, date: rd.date, template, part };
}

/** The runs still to do from today, and the ones already missed, by day;
 *  null where the week isn't one to cut: race week and a week back from time
 *  off are already cut. */
function crowdedWeekRuns(
  runDays: readonly ScheduledRunDay[],
  todayKey: string,
  context: CrowdedWeekContext
): { left: CrowdedRun[]; missed: CrowdedRun[] } | null {
  if (context.returning || runDays.some(isScheduledRaceRunDay)) return null;
  const open = runDays
    // D4: Sunday's long run, put on tomorrow, is next week's: its week's
    // first day is the Monday it is on only once that week has begun.
    .filter((rd) => !rd.carried || rd.weekKey === rd.date)
    .filter((rd) => isScheduledRunStartable(getScheduledRunStatus(rd)))
    .flatMap((rd) => crowdedRun(rd) ?? [])
    .filter((run) => !context.isDone(run.id))
    .sort((a, b) => a.date.localeCompare(b.date));
  return {
    left: open.filter((run) => run.date >= todayKey),
    missed: open.filter((run) => run.date < todayKey),
  };
}

/** Days from a run to the nearest of the runs already kept. */
function daysClear(run: CrowdedRun, kept: readonly CrowdedRun[]): number {
  return Math.min(
    7,
    ...kept.map((k) =>
      Math.abs(
        differenceInCalendarDays(
          parseLocalDate(run.date),
          parseLocalDate(k.date)
        )
      )
    )
  );
}

/**
 * The runs left this week in the order a crowded week keeps them: the long
 * run, the faster session, then the longest easy run; after those a second
 * long run (an ultra's back-to-back), the other easy runs by length, and a
 * second faster session last. Where two would serve, the faster session is
 * the one with a day clear of the long run, and the easy run the one
 * further from what is kept; then the earlier.
 *
 * The long run and one faster session first because fitness holds for
 * weeks on two sessions a week when the hard running stays (Spiering 2021,
 * doi 10.1519/jsc.0000000000003964, abstract). The order under them is a
 * Tropos heuristic.
 */
function inOrderKept(left: readonly CrowdedRun[]): CrowdedRun[] {
  const order: CrowdedRun[] = [];
  const minutes = (run: CrowdedRun) => run.template.estimatedDuration;
  const scores: Record<RunPart, (run: CrowdedRun) => readonly number[]> = {
    long: (run) => [minutes(run)],
    // A day clear is what a hard run needs of another; further is no better.
    faster: (run) => [Math.min(2, daysClear(run, order))],
    easy: (run) => [minutes(run), daysClear(run, order)],
  };
  /** Keep the best run of this kind not kept yet; false with none left. */
  const take = (part: RunPart): boolean => {
    const score = scores[part];
    const best = left
      .filter((run) => run.part === part && !order.includes(run))
      .map((run) => ({ run, score: score(run) }))
      .sort((a, b) => {
        const at = a.score.findIndex((value, i) => value !== b.score[i]);
        return at === -1
          ? a.run.date.localeCompare(b.run.date)
          : b.score[at] - a.score[at];
      })[0]?.run;
    if (best) order.push(best);
    return !!best;
  };
  for (const part of ["long", "faster", "easy", "long"] as const) take(part);
  for (const part of ["easy", "long", "faster"] as const) while (take(part));
  return order;
}

/** How many runs a crowded week can be cut to: 1 up to one fewer than are
 *  left. Empty where the cut isn't offered. */
export function crowdedWeekChoices(
  runDays: readonly ScheduledRunDay[],
  todayKey: string,
  context: CrowdedWeekContext
): number[] {
  const left = crowdedWeekRuns(runDays, todayKey, context)?.left.length ?? 0;
  return Array.from({ length: Math.max(0, left - 1) }, (_, i) => i + 1);
}

/** The week cut to `keep` of the runs left, or null where that isn't
 *  offered (`crowdedWeekChoices`). */
export function planCrowdedWeek(
  runDays: readonly ScheduledRunDay[],
  todayKey: string,
  keep: number,
  context: CrowdedWeekContext
): CrowdedWeek | null {
  const week = crowdedWeekRuns(runDays, todayKey, context);
  if (!week || !Number.isInteger(keep) || keep < 1 || keep >= week.left.length)
    return null;
  const stays = new Set(
    inOrderKept(week.left)
      .slice(0, keep)
      .map((run) => run.id)
  );
  return {
    kept: week.left.filter((run) => stays.has(run.id)),
    out: week.left.filter((run) => !stays.has(run.id)),
    missed: week.missed,
  };
}

/** The run days with the named runs taken out of the week: the server's
 *  `applyCrowdedWeek`, for the screen while it is on its way. */
export function cutCrowdedRuns(
  runDays: readonly ScheduledRunDay[],
  ids: ReadonlySet<string>
): ScheduledRunDay[] {
  return runDays.map((rd) =>
    rd.id && ids.has(rd.id) && getScheduledRunStatus(rd) === "planned"
      ? { ...rd, status: "skipped", completed: false, skipReason: "crowded" }
      : rd
  );
}

/** The run days with every such run put back (`revertCrowdedWeek`). */
export function restoreCrowdedRuns(
  runDays: readonly ScheduledRunDay[]
): ScheduledRunDay[] {
  return runDays.map((rd) => (isNotThisWeek(rd) ? plannedAgain(rd) : rd));
}

/**
 * The faster session a cut week leaves on the day before or after its long
 * run, and a day this week it could go to that is clear of both; null when
 * the two are apart, or nothing better is free. The sheet says it, and the
 * move stays the person's.
 */
export function crowdedWeekMove(
  runDays: readonly ScheduledRunDay[],
  week: CrowdedWeek,
  weekSchedule: Parameters<typeof resolveRunMoveOptions>[0]["weekSchedule"],
  todayKey: string
): { run: CrowdedRun; beside: CrowdedRun; to: string } | null {
  const after = cutCrowdedRuns(
    runDays,
    new Set([...week.out, ...week.missed].map((run) => run.id))
  );
  for (const run of week.kept) {
    if (run.part !== "faster") continue;
    const source = after.find((rd) => rd.id === run.id);
    if (!source) continue;
    const besideIds = new Set(
      adjacentDemandingRuns(source, after).map((rd) => rd.id)
    );
    const beside = week.kept.find((k) => besideIds.has(k.id));
    if (!beside) continue;
    const free = resolveRunMoveOptions({
      source,
      runDays: after,
      weekSchedule,
      todayKey,
    })
      // A day whose run came out of the week is free; one still to do isn't.
      .filter(
        (option) =>
          option.available && !option.warning && !swapsPlannedRun(option)
      )
      .map((option) => option.date)
      .sort()[0];
    if (free) return { run, beside, to: free };
  }
  return null;
}

const COUNT_WORDS = ["No", "One", "Two", "Three", "Four", "Five", "Six"];

/** "Two runs", "One run": a count of runs at the start of a sentence. */
export function runsCounted(count: number): string {
  return `${COUNT_WORDS[count] ?? String(count)} ${count === 1 ? "run" : "runs"}`;
}

const PART_NAMES: Record<string, readonly [one: string, more: string]> = {
  long: ["long run", "long runs"],
  tempo: ["tempo", "tempos"],
  intervals: ["intervals", "interval sessions"],
  trial: ["time trial", "time trials"],
  easy: ["easy run", "easy runs"],
};

/** A planned run in a sentence: "long run", "tempo", "easy run". */
export function runCalled(rd: ScheduledRunDay): string {
  const template = RUN_TEMPLATES.find(
    (t) => t.id === (rd.userOverride || rd.templateId)
  );
  const name = template?.config.timeTrial
    ? "trial"
    : (template?.type ?? rd.type);
  return (PART_NAMES[name] ?? PART_NAMES.easy)[0];
}

function namedRuns(runs: readonly CrowdedRun[]): string {
  const counts = new Map<string, number>();
  const order: RunPart[] = ["long", "faster", "easy"];
  for (const run of [...runs].sort(
    (a, b) => order.indexOf(a.part) - order.indexOf(b.part)
  )) {
    const name =
      run.part !== "faster"
        ? run.part
        : run.template.config.timeTrial
          ? "trial"
          : run.template.type;
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return [...counts]
    .map(([name, n]) => {
      const [one, more] = PART_NAMES[name];
      return n === 1
        ? one
        : `${(COUNT_WORDS[n] ?? String(n)).toLowerCase()} ${more}`;
    })
    .join(", ");
}

/** "Kept: long run, tempo. Not this week: two easy runs." */
export function crowdedWeekLine(week: CrowdedWeek): string {
  return `Kept: ${namedRuns(week.kept)}. Not this week: ${namedRuns(week.out)}.`;
}

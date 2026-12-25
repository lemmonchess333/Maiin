/**
 * "My week is crowded" (D1), the other half of Train's Adjust this week
 * (`adjustWeek.ts` eases one): how many runs fit, and which ones the week
 * keeps. It takes runs out and changes none, so next week follows the plan.
 */
import { differenceInCalendarDays } from "date-fns";
import type { ScheduledRunDay } from "@/features/program/programTypes";
import { QUALITY_TYPES } from "@/lib/adjustWeek";
import { parseLocalDate } from "@/lib/dateHelpers";
import { resolveRunMoveOptions, swapsPlannedRun } from "@/lib/runReschedule";
import { adjacentDemandingRuns } from "@/lib/runSpacing";
import {
  getScheduledRunStatus,
  isNotThisWeek,
  isScheduledRunStartable,
  plannedAgain,
} from "@/lib/scheduledRunStatus";
import {
  isLongRunTemplate,
  isScheduledRaceRunDay,
  RUN_TEMPLATES,
  type RunTemplate,
} from "@/lib/workoutTemplates";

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
  /** The weeks before were crowded too: an easy run is kept before a faster
   *  one (`keepsEasyFirst`). */
  easyFirst?: boolean;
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
  /** An easy run stays in place of a faster one (`easyFirst`). */
  easyInPlace: boolean;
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
 * Tropos heuristic. `easyFirst` puts the easy run before the faster one.
 */
function inOrderKept(
  left: readonly CrowdedRun[],
  easyFirst = false
): CrowdedRun[] {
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
  const first = easyFirst
    ? (["long", "easy", "faster", "long"] as const)
    : (["long", "faster", "easy", "long"] as const);
  for (const part of first) take(part);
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
  const staying = (easyFirst?: boolean) =>
    inOrderKept(week.left, easyFirst).slice(0, keep);
  const kept = staying(context.easyFirst);
  const stays = new Set(kept.map((run) => run.id));
  const fasterIn = (runs: readonly CrowdedRun[]) =>
    runs.some((run) => run.part === "faster");
  return {
    kept: week.left.filter((run) => stays.has(run.id)),
    out: week.left.filter((run) => !stays.has(run.id)),
    missed: week.missed,
    easyInPlace: !fasterIn(kept) && fasterIn(staying()),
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

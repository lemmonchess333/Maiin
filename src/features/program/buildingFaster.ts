/**
 * B2: the faster run of someone who runs now and then.
 *
 * A week the climb holds keeps one faster session once they are ready
 * (`readyForOneFaster`), and it was the plan's own: an all-out 3 km or
 * 4 × 4 minutes as the first faster running of their life, in the week of
 * their longest run ever, and in a step-back week in place of its easy run.
 * Here it starts gently and stays a small part of the week:
 *
 *   - the first three are a fartlek, short hills and a short tempo, by feel;
 *   - so is the one in a week whose long run is their longest yet;
 *   - a step-back week holds none;
 *   - and none is more than a fifth of the week's minutes at the hard end,
 *     nor over the first size of its kind until they have run it.
 *
 * So an all-out trial comes only after those three, in a week the long run
 * stands still. Tropos heuristics, all of them.
 */
import { generateScheduledRunId } from "@/lib/dateHelpers";
import { plannedRepeatPace } from "@/lib/intervalRest";
import { DELOAD_LADDERS } from "@/lib/planDeloadWeek";
import {
  intervalPaceFromEasyPace,
  raceTimeAtVdot,
  vdotFromIntervalPace,
} from "@/lib/runPaces";
import {
  BASE_LIGHT_TEMPLATE_IDS,
  RUN_TEMPLATES,
  type RunTemplate,
} from "@/lib/workoutTemplates";
import { isVolumeEligible } from "@/lib/runStatsEligibility";
import type { DatedRun } from "./layoffDetection";
import type { ScheduledRunDay } from "./programTypes";
import {
  fitWeekToRunningBaseline,
  readyForOneFaster,
  runningClimb,
  type RunningBaseline,
} from "./runningBaseline";
import { weekMinutesOf } from "./sessionDose";

/** How many faster runs are gentle ones first. */
export const GENTLE_FIRST = 3;
/** The gentle ones, in turn. */
const GENTLE = [...BASE_LIGHT_TEMPLATE_IDS, "tempo_20"] as const;
/** The most of a week's minutes that are hard. */
const HARD_SHARE = 0.2;
/** The interval pace assumed where none is known, seconds a km. */
const NOMINAL_INTERVAL_PACE = 330;

const templateOf = (id: string) => RUN_TEMPLATES.find((t) => t.id === id);

/** The minutes of a session run hard, its warm-up, rests and cool-down left
 *  out. */
export function hardMinutesOf(
  template: Pick<RunTemplate, "config">,
  easyPaceSPerKm: number | null | undefined
): number {
  const { tempo, intervals, timeTrial } = template.config;
  const interval =
    intervalPaceFromEasyPace(easyPaceSPerKm) ?? NOMINAL_INTERVAL_PACE;
  if (tempo) return tempo.workSecs.reduce((sum, s) => sum + s, 0) / 60;
  if (timeTrial)
    return (
      raceTimeAtVdot(
        vdotFromIntervalPace(interval),
        timeTrial.distanceKm * 1000
      ) / 60
    );
  if (!intervals) return 0;
  const seconds = intervals.workDistance
    ? (intervals.workDistance / 1000) *
      (plannedRepeatPace(template as RunTemplate, interval) ?? interval)
    : (intervals.workDuration ?? 0);
  return (intervals.reps * seconds) / 60;
}

const isSession = (run: ScheduledRunDay) =>
  run.type === "tempo" || run.type === "intervals";

/** The saved runs before `weekKey` that were a tempo, repeats or a light
 *  session: the faster running someone has really done. */
function fasterRunsBefore(runs: readonly DatedRun[], weekKey: string): number {
  return runs.filter((run) => {
    if (!run.date || run.date >= weekKey || !isVolumeEligible(run))
      return false;
    const type = templateOf(run.templateId ?? "")?.type ?? run.activityType;
    return type === "tempo" || type === "intervals";
  }).length;
}

/** What a plan says of someone building a routine, week by week. */
export interface BuildingRunnerInput {
  baseline: RunningBaseline;
  easyPaceSPerKm: number | null | undefined;
  /** The plan's first week, and the one `week` counts on from. */
  firstWeek: number;
  weekKeyOf: (week: number) => string;
  stepsBack: (week: number) => boolean;
  /** The week's runs before its fits. */
  planned: (week: number) => readonly ScheduledRunDay[];
  /** The climb's options, by the calendar. */
  climb: Parameters<typeof runningClimb>[2];
  /** The week the saved runs reach, and the runs themselves; null where none
   *  were read or the person has none, and the plan is taken as followed. */
  now: number;
  runs: readonly DatedRun[] | null;
}

/**
 * The faster runs of someone building a routine: `week` gives a week's
 * sessions as they are given them, before its fits (`"planned"`: the gentle
 * ones, and none in a step-back week) and after (`"fitted"`: the share of
 * the week they may be as well).
 */
export function buildingRunner(input: BuildingRunnerInput) {
  const { baseline, easyPaceSPerKm, firstWeek, stepsBack } = input;
  const minutesOf = (run: ScheduledRunDay | undefined) => {
    const template = run && templateOf(run.templateId);
    return template && template.type !== "race"
      ? weekMinutesOf(template, easyPaceSPerKm)
      : 0;
  };
  const isLong = (run: ScheduledRunDay) => run.type === "long";
  /** The long run week `k` holds, by the calendar. */
  const longs = new Map<number, number>();
  const longMinutes = (k: number): number => {
    const known = longs.get(k);
    if (known !== undefined) return known;
    const row = input.planned(k).find(isLong);
    const minutes = row
      ? minutesOf(
          fitWeekToRunningBaseline(
            [row],
            baseline,
            {
              longestMinutes: runningClimb(
                baseline,
                input.weekKeyOf(k),
                input.climb
              ).longestMinutes,
              otherMinutes: Infinity,
            },
            easyPaceSPerKm ?? null
          )[0]
        )
      : 0;
    longs.set(k, minutes);
    return minutes;
  };
  /** The longest run behind them by week `k`. */
  const longestBefore = (k: number) => {
    let longest = baseline.longestRunMinutes;
    for (let j = firstWeek; j < k; j++)
      longest = Math.max(longest, longMinutes(j));
    return longest;
  };
  /** The faster runs behind them by week `k`: the saved ones, and the ones
   *  the plan gives from this week on. */
  const before = (k: number): number => {
    const saved =
      input.runs && k >= input.now
        ? fasterRunsBefore(input.runs, input.weekKeyOf(input.now))
        : null;
    let count = saved ?? 0;
    for (let j = saved === null ? firstWeek : input.now; j < k; j++)
      if (
        !stepsBack(j) &&
        readyForOneFaster(
          baseline,
          input.weekKeyOf(j),
          j - firstWeek,
          input.climb
        )
      )
        count += 1;
    return count;
  };

  const week = (
    runs: ScheduledRunDay[],
    k: number,
    stage: "planned" | "fitted"
  ): ScheduledRunDay[] => {
    if (!runs.some(isSession)) return runs;
    const done = before(k);
    const longestYet = longMinutes(k) > longestBefore(k) + 1;
    const total = runs.reduce((sum, run) => sum + minutesOf(run), 0);
    const fits = (id: string) => {
      const template = templateOf(id);
      return (
        stage === "planned" ||
        (!!template &&
          hardMinutesOf(template, easyPaceSPerKm) <= total * HARD_SHARE)
      );
    };
    const gentle = (): string => {
      const id = GENTLE[done % GENTLE.length];
      return fits(id) ? id : GENTLE[done % BASE_LIGHT_TEMPLATE_IDS.length];
    };
    const givenFor = (id: string): string => {
      if (stepsBack(k)) return "easy_30";
      if ((GENTLE as readonly string[]).includes(id) && fits(id)) return id;
      if (done < GENTLE_FIRST || longestYet) return gentle();
      // From the first size of its kind, a size a week, while it fits.
      const ladder = DELOAD_LADDERS.find((ids) => ids.includes(id)) ?? [id];
      return (
        [
          ...ladder.slice(
            0,
            Math.min(ladder.indexOf(id), done - GENTLE_FIRST) + 1
          ),
        ]
          .reverse()
          .find(fits) ?? gentle()
      );
    };
    return runs.map((run) => {
      if (!isSession(run) || run.userOverride || run.completed) return run;
      const templateId = givenFor(run.templateId);
      if (templateId === run.templateId) return run;
      const { trainingBasis: _held, ...rest } = run;
      return {
        ...rest,
        templateId,
        type: templateOf(templateId)!.type,
        ...(run.weekKey
          ? {
              id: generateScheduledRunId(
                { dayIndex: run.dayIndex, templateId },
                run.weekKey
              ),
            }
          : {}),
      };
    });
  };
  return { week };
}

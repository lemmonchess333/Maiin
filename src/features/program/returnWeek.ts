/**
 * What a runner's weeks back from a long break hold: the one place the
 * rules live, for a race plan, a plan with no race date, the rollover and
 * the rebuild, so each gives the same week for the same runs.
 *
 * `layoffDetection.ts` says when they came back (`returnWeekKey`,
 * `comingBackOn`). This says what that makes of a week, after 21 days or
 * more away (Run15, A1): the long run opens a rung under the plan's own
 * opening and climbs a rung a week, and the easy runs open at 20 minutes,
 * in every phase of the plan. The climb used to stop at the taper, which
 * gave someone six weeks away 16 km two weeks before a marathon.
 *
 * WHY. A single run longer than the longest of the 30 days before it went
 * with more injuries: rate ratio 1.64 for more than 10 to 30% longer, 2.28
 * for more than double (Frandsen 2025, doi 10.1136/bjsports-2024-109380,
 * 5,205 runners; observational, median 9.5 years of running). The opening
 * rung and the step a week are Tropos heuristics.
 *
 * Pure: nothing here reads the clock or the runs.
 */
import { generateScheduledRunId } from "@/lib/dateHelpers";
import { RUN_TEMPLATES } from "@/lib/workoutTemplates";
import type { ScheduledRunDay } from "./programTypes";

const templateOf = (id: string) => RUN_TEMPLATES.find((t) => t.id === id);

/** An easy run's minutes in the week back (Run15, deep dive D11): ten under
 *  the base 30, and ten more each week after. */
const RETURN_EASY_MINUTES = 20;
export const returnEasyMinutes = (weeksSinceReturn: number): number =>
  RETURN_EASY_MINUTES + 10 * weeksSinceReturn;

/** The long run's highest rung `weeksSinceReturn` weeks after coming back:
 *  the plan's opening rung less one in the week back, and one rung more each
 *  week after, whatever phase the plan has reached. */
export function returnLongRung(
  weeksSinceReturn: number,
  openingRung: number
): number {
  return Math.max(0, openingRung - 1 + weeksSinceReturn);
}

/**
 * The most a returning runner's long run may be, from the longest run of the
 * 30 days before it (`longestCompletedRunInWindow`): one rung over it, 2 km
 * on the distance ladder and 15 minutes on the time one, as the climb steps
 * anywhere else (Run24 (6)). Where those days hold only short runs that is
 * what binds, not the opening rung: 12 km after a month whose longest run
 * was 3 km is nearly four times it. With no run at all in them the opening
 * rung (`openingSize`, on the plan's ladder) stands, as there is nothing
 * else to go by.
 */
export function returnLongCap(
  done: { longestKm: number; longestMinutes: number } | null,
  openingSize: number
): { km: number; minutes: number } {
  return done
    ? { km: done.longestKm + 2, minutes: done.longestMinutes + 15 }
    : { km: openingSize, minutes: openingSize };
}

/** A long run's size: its km, or its minutes for one planned in time. */
function longSize(
  run: ScheduledRunDay
): { km?: number; minutes: number } | null {
  if (run.type !== "long") return null;
  const template = templateOf(run.userOverride ?? run.templateId);
  if (template?.type !== "long") return null;
  return {
    km: template.config.targetDistanceKm,
    minutes:
      template.config.targetDurationMinutes ?? template.estimatedDuration,
  };
}

/** The plain long run of a size: a returning runner's holds no race pace. */
const plainLongOf = (run: ScheduledRunDay): string => {
  const id = run.userOverride ?? run.templateId;
  const km = templateOf(id)?.config.racePaceBlocks
    ? templateOf(id)?.config.targetDistanceKm
    : undefined;
  if (km === undefined) return id;
  return (
    RUN_TEMPLATES.find(
      (t) =>
        t.type === "long" &&
        t.config.targetDistanceKm === km &&
        !t.config.racePaceBlocks
    )?.id ?? id
  );
};

/**
 * On the way back from a break, a rebuilt week's long run is never longer
 * than the one it replaces: "Rebuild my plan" gave 18 km in place of 16 to
 * a marathon runner six weeks away. `previous` is the days of the same week
 * the rebuild was given; the ones it kept are in `week` as they were.
 */
export function noLongerThanReplaced(
  week: ScheduledRunDay[],
  previous: readonly ScheduledRunDay[]
): ScheduledRunDay[] {
  const kept = new Set(previous);
  const rebuilt = week.find((run) => !kept.has(run) && longSize(run) !== null);
  if (!rebuilt) return week;
  const replaced = previous.find(
    (run) => run.weekKey === rebuilt.weekKey && longSize(run) !== null
  );
  const before = replaced && longSize(replaced);
  const now = longSize(rebuilt)!;
  if (!before || (now.km === undefined) !== (before.km === undefined))
    return week;
  const longer =
    now.km !== undefined ? now.km > before.km! : now.minutes > before.minutes;
  if (!longer) return week;
  const templateId = plainLongOf(replaced!);
  return week.map((run) =>
    run === rebuilt
      ? {
          ...run,
          templateId,
          id: generateScheduledRunId(
            { dayIndex: run.dayIndex, templateId },
            run.weekKey!
          ),
        }
      : run
  );
}

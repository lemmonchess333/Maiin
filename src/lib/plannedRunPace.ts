import type { DistanceUnit } from "./distanceUnits";
import { plannedIntervalPaceSPerKm, plannedRepeatPace } from "./intervalRest";
import type { RacePaceWork } from "./racePace";
import { paceLabel, sessionPaceDisplay } from "./runLabels";
import {
  prescriptivePaceTableFromFitness,
  raceDistanceKeyFromKm,
  resolveSessionPaces,
  type RunFitnessInput,
} from "./runPaces";
import {
  isRunWalkTemplateId,
  isTimeTrialTemplateId,
  type RunTemplate,
} from "./workoutTemplates";

/**
 * The pace a planned run's card gives it ("5:25–5:45 /km"), or null for a
 * run with none to give. One rule for Train's card, the day's sheet and the
 * run's own page, and the pace the run screen then plays:
 *
 * - a tempo at the goal pace gives that pace, benchmark or not (A2);
 * - repeats that are not at the interval band give their own (Run24 (5)):
 *   repetition pace or a race's, and none for hills and pick-ups by feel.
 *   Train and the sheet gave all of them the interval band, which the run
 *   itself never asked for;
 * - anything else gives its band, a range being the honest target, and a
 *   race its one pace (`sessionPaceDisplay`).
 *
 * None without a confirmed benchmark, for a run-walk (Run20 (5)), for a
 * time trial, whose run is how the pace is found (Run24 (4)), or for the
 * first hard run back from a break, which is run by feel (F3).
 */
export function plannedRunPace(
  template: RunTemplate | null | undefined,
  runner: {
    fitness: RunFitnessInput | null | undefined;
    racePace?: RacePaceWork | null;
    /** The first hard run back (`firstHardBack`). */
    byFeel?: boolean;
  },
  unit: DistanceUnit
): string | null {
  if (
    !template ||
    runner.byFeel ||
    isRunWalkTemplateId(template.id) ||
    isTimeTrialTemplateId(template.id)
  )
    return null;
  if (runner.racePace?.kind === "tempo")
    return sessionPaceDisplay(
      { targetPace: Math.round(runner.racePace.goalPaceS) },
      unit
    );
  const table = prescriptivePaceTableFromFitness(runner.fitness);
  if (!table) return null;
  if (template.config.repeatsAt) {
    const pace = plannedRepeatPace(
      template,
      plannedIntervalPaceSPerKm(runner.fitness)
    );
    return pace ? paceLabel(pace, unit) : null;
  }
  return sessionPaceDisplay(
    resolveSessionPaces(template.type, table, {
      raceDistanceKey: raceDistanceKeyFromKm(template.config.targetDistanceKm),
    }),
    unit
  );
}

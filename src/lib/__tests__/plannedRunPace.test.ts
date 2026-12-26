/**
 * The pace a planned run's card gives it: the one the run screen plays.
 */
import { describe, expect, it } from "vitest";
import { plannedRunPace } from "../plannedRunPace";
import { plannedSessionSegments } from "../runPlanMetadata";
import { paceLabel } from "../runLabels";
import { prescriptivePaceTableFromFitness } from "../runPaces";
import { isWorkSegment } from "../runSegments";
import { RUN_TEMPLATES } from "../workoutTemplates";

const FITNESS = {
  benchmark: { distanceM: 5000, timeS: 1500 },
  vdot: 38.3,
  pendingConfirmation: false,
};
const templateOf = (id: string) => RUN_TEMPLATES.find((t) => t.id === id)!;
const paceOf = (
  id: string,
  runner: Partial<Parameters<typeof plannedRunPace>[1]> = {}
) => plannedRunPace(templateOf(id), { fitness: FITNESS, ...runner }, "km");

describe("plannedRunPace", () => {
  it("gives a run its band, and a race its one pace", () => {
    for (const id of ["easy_40", "long_12k", "tempo_20", "6x1k"])
      expect(paceOf(id), id).toMatch(/^\d:\d\d–\d:\d\d \/km$/);
    expect(paceOf("5k_race")).toMatch(/^\d:\d\d \/km$/);
  });

  /* Train's card and the day's sheet gave every session of repeats the
     interval band: a hill session read "4:45–4:53 /km", and a 5K-pace one a
     pace quicker than the run then asked for. */
  it("gives repeats the pace the run plays, for every session of them", () => {
    const table = prescriptivePaceTableFromFitness(FITNESS);
    const repeats = RUN_TEMPLATES.filter((t) => t.config.repeatsAt);
    expect(repeats.length).toBeGreaterThan(10);
    for (const template of repeats) {
      const played = plannedSessionSegments(template, "km", table, null).find(
        isWorkSegment
      )!.paceTarget;
      expect(paceOf(template.id), template.id).toBe(
        played ? paceLabel(played, "km") : null
      );
    }
    expect(paceOf("hills_6x30s")).toBeNull();
    expect(paceOf("fartlek_30")).toBeNull();
    expect(paceOf("5k_pace_4x800")).not.toBeNull();
  });

  it("gives a tempo at the goal pace that pace, with or without a benchmark", () => {
    const racePace = { kind: "tempo", goalPaceS: 300.4 } as const;
    expect(paceOf("tempo_20", { racePace })).toBe("5:00 /km");
    expect(paceOf("tempo_20", { racePace, fitness: null })).toBe("5:00 /km");
  });

  it("gives none to a run by feel, a run-walk, a time trial, or with no confirmed benchmark", () => {
    expect(paceOf("6x1k", { byFeel: true })).toBeNull();
    expect(paceOf("run_walk_3")).toBeNull();
    expect(paceOf("time_trial_5k")).toBeNull();
    expect(paceOf("easy_40", { fitness: null })).toBeNull();
    expect(
      paceOf("easy_40", { fitness: { ...FITNESS, pendingConfirmation: true } })
    ).toBeNull();
  });
});

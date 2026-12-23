/**
 * Which shape on the man each judgement muscle lights (Hist7 call 1).
 *
 * The muscle maps light the fourteen muscles the volume model judges
 * (`volumeModel.ts`'s `JudgementMuscle`), the ones Sets per muscle counts,
 * not one coarse group per exercise. The figure (`anatomyPaths.ts`) has a
 * shape for each of them, on the front, the back or both, so no two share
 * one. What judges with no muscle (forearms, inner thighs, shins) has no
 * shape and keeps the body's own colour.
 */
import type { AnatomyMuscleState } from "@/components/workout/AnatomyFigure";
import type {
  JudgementMuscle,
  VolumeStatus,
} from "@/features/program/volumeModel";
import type { AnatomyTier } from "./anatomyPaths";
import type { MuscleWeekView } from "./muscleReadings";

export const JUDGEMENT_REGIONS: Record<JudgementMuscle, string> = {
  Chest: "chest",
  FrontDelts: "front-delts",
  SideDelts: "side-delts",
  RearDelts: "rear-delts",
  Triceps: "triceps",
  Lats: "lats",
  UpperBack: "upper-back",
  LowerBack: "lower-back",
  Biceps: "biceps",
  Quads: "quads",
  Hamstrings: "hamstrings",
  Glutes: "glutes",
  Calves: "calves",
  Abs: "abs",
};

/** The figure's lit shapes from each muscle's look. A muscle with no look
 *  is left out: it keeps the body's own colour. */
export function regionStates(
  looks: ReadonlyMap<JudgementMuscle, AnatomyMuscleState>
): Map<string, AnatomyMuscleState> {
  return new Map(
    [...looks].map(([muscle, look]) => [JUDGEMENT_REGIONS[muscle], look])
  );
}

/**
 * The workout card's looks (Hist7 call 2), as the exercise drawings colour
 * them: the dark purple for a muscle that did main work, the light one for
 * a muscle that only helped, the same way round in both themes.
 */
export function sessionLooks(
  rows: readonly { muscle: JudgementMuscle; main: number; helping: number }[]
): Map<JudgementMuscle, AnatomyMuscleState> {
  const looks = new Map<JudgementMuscle, AnatomyMuscleState>();
  for (const row of rows) {
    if (row.main > 0) looks.set(row.muscle, { tier: "mid" });
    else if (row.helping > 0) looks.set(row.muscle, { tier: "low" });
  }
  return looks;
}

/**
 * Progress's looks (Hist7 call 3): the more sets, the darker. Judged
 * weeks: light purple below the range, the main purple on target, the
 * deepest above it, and the body's own colour for a muscle with no sets.
 * Before there is a judgement (the first full week, or no full week yet), a
 * muscle with sets is simply trained.
 */
export function weekLooks(
  rows: readonly {
    muscle: JudgementMuscle;
    sets: number;
    status?: VolumeStatus;
  }[],
  { judged }: { judged: boolean }
): Map<JudgementMuscle, AnatomyMuscleState> {
  const looks = new Map<JudgementMuscle, AnatomyMuscleState>();
  for (const row of rows) {
    if (row.sets <= 0) continue;
    const tier: AnatomyTier =
      !judged || !row.status || row.status === "optimal"
        ? "mid"
        : row.status === "high"
          ? "high"
          : "low";
    looks.set(row.muscle, { tier });
  }
  return looks;
}

/** Progress's figures for a state of its card (`muscleWeekView`): judged
 *  weeks by status, the first week and the weeks before it as trained. */
export function muscleWeekRegions(
  view: MuscleWeekView
): Map<string, AnatomyMuscleState> {
  if (view.state === "soFar") {
    return regionStates(weekLooks(view.trained, { judged: false }));
  }
  if (view.state === "settling" || view.state === "judged") {
    return regionStates(
      weekLooks(
        view.rows.map((r) => ({
          muscle: r.muscle,
          sets: r.setsPerWeek,
          status: r.status,
        })),
        { judged: view.state === "judged" }
      )
    );
  }
  return new Map();
}

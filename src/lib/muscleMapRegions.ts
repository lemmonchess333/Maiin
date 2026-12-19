/**
 * Where each judgement muscle sits on the anatomy drawing (Hist7 call 1).
 *
 * The muscle maps light the fourteen muscles the volume model judges
 * (`volumeModel.ts`'s `JudgementMuscle`), the ones Sets per muscle counts,
 * not one coarse group per exercise. The drawing (`anatomyPaths.ts`) has
 * no lat or side-delt shapes of its own, so the lats share the upper back
 * and the side delts share the front and back delts; separate shapes would
 * be new art, which the lock left out. The forearm and adductor regions
 * judge with no muscle, so they stay the body's grey.
 *
 * When two muscles share a region, the region shows the stronger state,
 * by the rank the caller gives (main work over helping; above over on
 * target over below). The rows under each figure say every muscle exactly.
 */
import type { AnatomyMuscleState } from "@/components/workout/AnatomyFigure";
import {
  JUDGEMENT_MUSCLE_ORDER,
  type JudgementMuscle,
  type VolumeStatus,
} from "@/features/program/volumeModel";
import type { MuscleWeekView } from "./muscleReadings";

export const JUDGEMENT_REGIONS: Record<JudgementMuscle, readonly string[]> = {
  Chest: ["chest"],
  FrontDelts: ["front-deltoids"],
  SideDelts: ["front-deltoids", "back-deltoids"],
  RearDelts: ["back-deltoids"],
  Triceps: ["triceps"],
  Lats: ["upper-back"],
  UpperBack: ["upper-back", "trapezius"],
  LowerBack: ["lower-back"],
  Biceps: ["biceps"],
  Quads: ["quadriceps"],
  Hamstrings: ["hamstring"],
  Glutes: ["gluteal"],
  Calves: ["calves"],
  Abs: ["abs", "obliques"],
};

/** A muscle's look on the figure and how strongly it claims a shared
 *  region: the higher `rank` wins. */
export interface MuscleLook {
  state: AnatomyMuscleState;
  rank: number;
}

/**
 * The drawing's region states from each muscle's look. Muscles with no
 * look are not drawn (the body's grey); a region two muscles share takes
 * the higher-ranked look, and on a tie the muscle first in the judgement
 * order.
 */
export function regionStates(
  looks: ReadonlyMap<JudgementMuscle, MuscleLook>
): Map<string, AnatomyMuscleState> {
  const best = new Map<string, MuscleLook>();
  for (const muscle of JUDGEMENT_MUSCLE_ORDER) {
    const look = looks.get(muscle);
    if (!look) continue;
    for (const region of JUDGEMENT_REGIONS[muscle]) {
      const held = best.get(region);
      if (!held || look.rank > held.rank) best.set(region, look);
    }
  }
  return new Map([...best].map(([region, look]) => [region, look.state]));
}

/**
 * The workout card's looks (Hist7 call 2): a muscle that did main work in
 * the bright step, one that only helped in the darker step of the same
 * ramp. The tiers are the drawing's own, so "bright" holds in both themes:
 * the step that stands furthest from the body (lightest on dark's charcoal
 * figure, darkest on light's pale one).
 */
export function sessionLooks(
  rows: readonly { muscle: JudgementMuscle; main: number; helping: number }[]
): Map<JudgementMuscle, MuscleLook> {
  const looks = new Map<JudgementMuscle, MuscleLook>();
  for (const row of rows) {
    if (row.main > 0)
      looks.set(row.muscle, { state: { tier: "high" }, rank: 2 });
    else if (row.helping > 0)
      looks.set(row.muscle, { state: { tier: "low" }, rank: 1 });
  }
  return looks;
}

/**
 * Progress's looks (Hist7 call 3). Judged weeks: on target in the lifting
 * purple, above in the step furthest from the body, below the same purple
 * drawn faint, and a muscle with no sets the body's grey. Before there is
 * a judgement (the first full week, or no full week yet), a muscle with
 * sets is simply trained.
 */
export function weekLooks(
  rows: readonly {
    muscle: JudgementMuscle;
    sets: number;
    status?: VolumeStatus;
  }[],
  { judged }: { judged: boolean }
): Map<JudgementMuscle, MuscleLook> {
  const looks = new Map<JudgementMuscle, MuscleLook>();
  for (const row of rows) {
    if (row.sets <= 0) continue;
    if (!judged || !row.status) {
      looks.set(row.muscle, { state: { tier: "mid" }, rank: 1 });
    } else if (row.status === "high") {
      looks.set(row.muscle, { state: { tier: "high" }, rank: 3 });
    } else if (row.status === "optimal") {
      looks.set(row.muscle, { state: { tier: "mid" }, rank: 2 });
    } else {
      looks.set(row.muscle, {
        state: { tier: "mid", faint: true },
        rank: 1,
      });
    }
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

import {
  CATEGORY_DISPLAY,
  MUSCLE_MAP,
} from "@/components/analytics/muscleGroupTaxonomy";
import { getShareTier, type ShareTier } from "@/components/analytics/muscleShare";
import {
  inferMovementCategory,
  movementCategoryLabel,
  type MovementCategory,
} from "@/lib/exerciseMovementCategory";

export interface SessionMuscleSetInput {
  reps: number;
  weightKg: number;
  type?: string;
}

export interface SessionMuscleExerciseInput {
  name: string;
  exerciseId?: string;
  movementCategory?: MovementCategory | string;
  repUnit?: "reps" | "seconds";
  sets: readonly SessionMuscleSetInput[];
  hasBest?: boolean;
}

export interface SessionMuscleTopSet {
  weightKg: number;
  reps: number;
  timed: boolean;
  exerciseId?: string;
}

export interface SessionMuscleGroupSummary {
  group: string;
  sets: number;
  sharePct: number;
  tier: ShareTier;
  volumeKg: number;
  topSet: SessionMuscleTopSet | null;
  hasBest: boolean;
  muscles: readonly string[];
  exerciseIndices: readonly number[];
}

export interface SessionMuscleMapModel {
  totalSets: number;
  totalVolumeKg: number;
  groups: readonly SessionMuscleGroupSummary[];
  /** Muscle polygon id -> primary display group name for that muscle. */
  muscleToGroup: ReadonlyMap<string, string>;
  /** Exercise index -> display group name. */
  exerciseGroupByIndex: readonly string[];
}

/**
 * Resolve an exercise's friendly muscle-group label using the same movement
 * taxonomy as `MuscleHeatMap` and `SessionCompleteScreen`.
 */
export function resolveSessionMuscleGroup(
  exercise: Pick<
    SessionMuscleExerciseInput,
    "name" | "exerciseId" | "movementCategory"
  >
): string {
  const cat =
    exercise.movementCategory &&
    (CATEGORY_DISPLAY[exercise.movementCategory] ||
      MUSCLE_MAP[exercise.movementCategory])
      ? exercise.movementCategory
      : inferMovementCategory(exercise.name, exercise.exerciseId);
  return CATEGORY_DISPLAY[cat] ?? movementCategoryLabel(cat as MovementCategory);
}

/**
 * Muscle polygon ids (matching `ANTERIOR`/`POSTERIOR` in `bodyModelData.ts`)
 * for a resolved display group name.
 */
export function musclesForSessionGroup(group: string): readonly string[] {
  return MUSCLE_MAP[group] ?? [];
}

function setScore(set: SessionMuscleSetInput, timed: boolean): number {
  const reps = Math.max(0, set.reps || 0);
  if (timed) return reps;
  const weight = Math.max(0, set.weightKg || 0);
  return weight > 0 ? weight * reps : reps;
}

/**
 * Aggregate a lift session's working sets (excluding warm-ups) by muscle group,
 * producing relative 3-tier intensity shares, per-group tonnage, top set, and
 * bidirectional exercise <-> muscle lookup maps.
 */
export function buildSessionMuscleMap(
  exercises: readonly SessionMuscleExerciseInput[]
): SessionMuscleMapModel {
  interface Bucket {
    sets: number;
    volumeKg: number;
    topSet: SessionMuscleTopSet | null;
    topScore: number;
    hasBest: boolean;
    exerciseIndices: number[];
  }

  const buckets = new Map<string, Bucket>();
  const exerciseGroupByIndex: string[] = [];
  let totalSets = 0;
  let totalVolumeKg = 0;

  exercises.forEach((exercise, exIdx) => {
    const group = resolveSessionMuscleGroup(exercise);
    exerciseGroupByIndex.push(group);

    const working = exercise.sets.filter((s) => s.type !== "warmup");
    if (working.length === 0) return;

    const timed = exercise.repUnit === "seconds";
    const bucket = buckets.get(group) ?? {
      sets: 0,
      volumeKg: 0,
      topSet: null,
      topScore: -1,
      hasBest: false,
      exerciseIndices: [],
    };
    bucket.exerciseIndices.push(exIdx);
    if (exercise.hasBest) bucket.hasBest = true;

    for (const set of working) {
      const reps = Math.max(0, set.reps || 0);
      const weightKg = Math.max(0, set.weightKg || 0);
      bucket.sets += 1;
      totalSets += 1;
      if (!timed && weightKg > 0 && reps > 0) {
        const vol = weightKg * reps;
        bucket.volumeKg += vol;
        totalVolumeKg += vol;
      }
      const score = setScore(set, timed);
      if (score > bucket.topScore) {
        bucket.topScore = score;
        bucket.topSet = {
          weightKg,
          reps,
          timed,
          exerciseId: exercise.exerciseId,
        };
      }
    }

    buckets.set(group, bucket);
  });

  const sorted = [...buckets.entries()]
    .filter(([group]) => musclesForSessionGroup(group).length > 0)
    .sort((a, b) => b[1].sets - a[1].sets || b[1].volumeKg - a[1].volumeKg);

  const groups: SessionMuscleGroupSummary[] = sorted.map(([group, b]) => ({
    group,
    sets: b.sets,
    sharePct: totalSets > 0 ? Math.round((b.sets / totalSets) * 100) : 0,
    tier: getShareTier(b.sets, totalSets),
    volumeKg: b.volumeKg,
    topSet: b.topSet,
    hasBest: b.hasBest,
    muscles: musclesForSessionGroup(group),
    exerciseIndices: b.exerciseIndices,
  }));

  // Map each polygon muscle id to the highest-set-count group that trains it,
  // so tapping a shared muscle (e.g. gluteal or upper-back) isolates the
  // session's dominant group cleanly.
  const muscleToGroup = new Map<string, string>();
  for (const summary of groups) {
    for (const m of summary.muscles) {
      if (!muscleToGroup.has(m)) {
        muscleToGroup.set(m, summary.group);
      }
    }
  }

  return {
    totalSets,
    totalVolumeKg,
    groups,
    muscleToGroup,
    exerciseGroupByIndex,
  };
}

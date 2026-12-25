import { getExerciseById, isBodyweightExerciseId } from "@/lib/exercises";
import { exerciseRole, type ExerciseRole } from "./exerciseRole";
import { toExperience, type Experience } from "./experienceModel";
import type { PrimaryGoal } from "./programTypes";

/**
 * The sets and reps a plan gives each lift, by its role, the goal and the
 * level (Lift4 (5)). A range is climbed a rep at a time to its top before the
 * weight steps; a target with no top is fixed and steps whenever every set
 * reaches it.
 *
 *                     main lifts        other compounds   isolations
 *   Build muscle      6–10 (beg. 8)     8–12              10–15, or 12–20
 *                                                         for calves, side
 *                                                         delts and abs
 *   Get stronger      5                 6–10              8–12
 *   General fitness   8–12 (beg. 8)     8–12              10–15
 *   Support running   5                 6–10              8–12
 *
 * Three sets by default; a beginner's main lifts three and everything else
 * two; four on a strength main lift from intermediate up. "Lose fat" builds
 * as Build muscle, with the cut in the nutrition targets. Timed holds keep
 * their seconds and are not read here.
 *
 * A deadlift from the floor is its own row (Lift21): the main lift's in any
 * slot, and past beginner three sets at most, 5–8 wherever the goal gives a
 * range. Sets of 8 to 12 on it end on a tired back.
 *
 * An easy bodyweight lift with no load added starts at 8 reps, its range
 * moved up whole (`MIN_BODYWEIGHT_REPS`, Lift4 (11)).
 */
export interface RoleReps {
  sets: number;
  bottom: number;
  /** The top of the range; absent for a fixed target. */
  top?: number;
}

type TableGoal = "hypertrophy" | "strength" | "general" | "running";

const ROLE_TABLE: Record<
  TableGoal,
  Record<ExerciseRole, { bottom: number; top?: number }>
> = {
  hypertrophy: {
    main: { bottom: 6, top: 10 },
    compound: { bottom: 8, top: 12 },
    isolation: { bottom: 10, top: 15 },
  },
  strength: {
    main: { bottom: 5 },
    compound: { bottom: 6, top: 10 },
    isolation: { bottom: 8, top: 12 },
  },
  general: {
    main: { bottom: 8, top: 12 },
    compound: { bottom: 8, top: 12 },
    isolation: { bottom: 10, top: 15 },
  },
  running: {
    main: { bottom: 5 },
    compound: { bottom: 6, top: 10 },
    isolation: { bottom: 8, top: 12 },
  },
};

/** Build muscle's isolations that take 12–20: calves, side delts and abs. */
const HIGH_REP_MUSCLE_GROUPS: ReadonlySet<string> = new Set([
  "Calves",
  "Side Delts",
  "Abs",
  "Lower Abs",
  "Obliques",
  "Core",
]);

function tableGoal(goal: PrimaryGoal | undefined): TableGoal {
  if (goal === "fat_loss") return "hypertrophy";
  return goal === "hypertrophy" || goal === "strength" || goal === "running"
    ? goal
    : "general";
}

/** The table's row for one role. Pure, so the server's copy can match it. */
export function roleReps(
  goal: PrimaryGoal | undefined,
  role: ExerciseRole,
  experience: Experience | undefined,
  highRepIsolation: boolean
): RoleReps {
  const g = tableGoal(goal);
  const beginner = toExperience(experience) === "beginner";
  let reps = ROLE_TABLE[g][role];
  if (role === "main" && beginner && reps.top !== undefined) {
    reps = { bottom: 8 };
  }
  if (g === "hypertrophy" && role === "isolation" && highRepIsolation) {
    reps = { bottom: 12, top: 20 };
  }
  const sets =
    role === "main"
      ? g === "strength" && !beginner
        ? 4
        : 3
      : beginner
        ? 2
        : 3;
  return { sets, ...reps };
}

/** Whether an isolation trains a muscle that takes 12–20 in Build muscle. */
export function isHighRepIsolation(exerciseId: string): boolean {
  const muscle = getExerciseById(exerciseId)?.muscleGroup;
  return muscle !== undefined && HIGH_REP_MUSCLE_GROUPS.has(muscle);
}

/**
 * The lifts never prescribed under six reps (training deep dive, D5): a
 * dumbbell or kettlebell lift, whose weight comes in steps too big for a
 * heavy few reps and a load the hands give out on first, and a lift done a
 * leg at a time, which balance limits before the legs do. A strength plan's
 * main lift is a fixed five; swapped to dumbbells or a split squat for kit or
 * an injury, it was "Bulgarian Split Squat 3 × 5" and "Dumbbell RDL 3 × 5"
 * in a third of home plans. The server keeps the same list
 * (`functions/lib/roleTable.js`).
 */
export const SIX_REP_FLOOR = 6;

const ONE_LEG_IDS: readonly string[] = [
  "barbell-step-ups",
  "bulgarian-split",
  "lunges",
  "walking-dumbbell-lunges",
];

/** Whether a lift takes the six-rep floor: dumbbells, a kettlebell, or one
 *  leg at a time. */
export function hasSixRepFloor(exerciseId: string): boolean {
  const equipment = getExerciseById(exerciseId)?.equipment;
  return (
    equipment === "Dumbbells" ||
    equipment === "Kettlebell" ||
    ONE_LEG_IDS.includes(exerciseId)
  );
}

/** A row with its bottom raised to `floor`, its range kept as wide. */
function atLeast(row: RoleReps, floor: number): RoleReps {
  if (row.bottom >= floor) return row;
  return row.top === undefined
    ? { ...row, bottom: floor }
    : { ...row, bottom: floor, top: Math.max(row.top, floor + 2) };
}

/**
 * The fewest reps an easy bodyweight lift with no load added is set,
 * whatever the goal or the day (Lift4 (11), the owner's call: "low reps
 * only make sense with load"). A heavier day can't be heavier without load,
 * so a 5-rep set of push-ups or squats is only an easier one. With load
 * added (Pgm8 L6) the lift takes the table's numbers as any loaded lift
 * does, and a hard one keeps them always (`HARD_BODYWEIGHT_EXERCISE_IDS`).
 */
export const MIN_BODYWEIGHT_REPS = 8;

/**
 * The bodyweight lifts that are easy against the body's weight: most
 * people can do 8 or more, so the 8-rep floor is theirs. Push-ups and
 * their variations, squats, lunges, glute bridges, calf raises, the trunk's
 * floor work, and the holds (whose seconds the floor never reads).
 * `bodyweightReps.test.ts` holds every bodyweight exercise in the catalogue
 * to this list or the hard one; the server's copy is in
 * `functions/lib/roleTable.js`.
 */
export const EASY_BODYWEIGHT_EXERCISE_IDS: ReadonlySet<string> = new Set([
  "wall-push-up",
  "incline-push-up",
  "knee-push-up",
  "push-ups",
  "pike-push-up",
  "diamond-push-ups",
  "weighted-push-ups",
  "bodyweight-squat",
  "bodyweight-lunge",
  "single-leg-calf-raise",
  "glute-bridge",
  "crunches",
  "bicycle-crunch",
  "decline-sit-up",
  "russian-twist",
  "toe-touches",
  "mountain-climbers",
  "dead-bug",
  "burpees",
  "plank",
  "side-plank",
  "superman-hold",
]);

/**
 * The bodyweight lifts most people can't do 8 of: the hanging and dipping
 * ones, the single-leg and lever ones, the row from a bar. Low reps are
 * right for them, so they keep the table's numbers, as before the floor.
 */
export const HARD_BODYWEIGHT_EXERCISE_IDS: ReadonlySet<string> = new Set([
  "band-assisted-pull-up",
  "pull-up-negative",
  "pull-ups",
  "chin-ups",
  "muscle-ups",
  "leg-raise",
  "inverted-row",
  "dips",
  "tricep-dips",
  "bench-dips",
  "weighted-chest-dip",
  "pistol-squat",
  "sissy-squat",
  "nordic-hamstring-curl",
  "handstand-push-ups",
  "l-sit",
  "dragon-flag",
  "weighted-plank",
]);

/** A bodyweight lift done with nothing added, counted in reps. */
export function isUnloadedBodyweight(exercise: {
  exerciseId: string;
  weight?: number;
  repUnit?: string;
}): boolean {
  return (
    isBodyweightExerciseId(exercise.exerciseId) &&
    !((exercise.weight ?? 0) > 0) &&
    exercise.repUnit !== "seconds"
  );
}

/** An easy bodyweight lift done with nothing added, counted in reps: the
 *  one the 8-rep floor is for. */
export function takesBodyweightFloor(exercise: {
  exerciseId: string;
  weight?: number;
  repUnit?: string;
}): boolean {
  return (
    EASY_BODYWEIGHT_EXERCISE_IDS.has(exercise.exerciseId) &&
    isUnloadedBodyweight(exercise)
  );
}

/** A row moved up to start at `MIN_BODYWEIGHT_REPS`, its width kept: a
 *  strength main's fixed 5 becomes 8, a 6–10 range 8–12. */
function fromBodyweightFloor(row: RoleReps): RoleReps {
  if (row.bottom >= MIN_BODYWEIGHT_REPS) return row;
  const up = MIN_BODYWEIGHT_REPS - row.bottom;
  return {
    ...row,
    bottom: MIN_BODYWEIGHT_REPS,
    ...(row.top !== undefined ? { top: row.top + up } : {}),
  };
}

/** The deadlifts pulled from the floor, which take a row of their own. The
 *  server keeps the same list (`functions/lib/roleTable.js`). */
export const FLOOR_DEADLIFT_IDS: readonly string[] = [
  "deadlift",
  "sumo-deadlift",
  "trap-bar-deadlift",
];

/** Whether a lift is a deadlift pulled from the floor. */
export function isFloorDeadlift(exerciseId: string): boolean {
  return FLOOR_DEADLIFT_IDS.includes(exerciseId);
}

/** Whether a lift is a floor deadlift held as a main lift. */
export function isMainFloorDeadlift(exercise: {
  exerciseId: string;
  isAccessory?: boolean;
}): boolean {
  return exercise.isAccessory !== true && isFloorDeadlift(exercise.exerciseId);
}

/**
 * The table's row for one exercise. A floor deadlift takes the main-lift
 * row in any slot, and past beginner 3 sets of 5 to 8 at most (Lift21): it
 * is never a supporting lift's 8 to 12, and a fourth set of it costs more
 * than it gives. An easy bodyweight lift with no load added starts at 8
 * (`MIN_BODYWEIGHT_REPS`).
 */
export function roleRepsFor(
  goal: PrimaryGoal | undefined,
  exercise: {
    exerciseId: string;
    isAccessory?: boolean;
    weight?: number;
    repUnit?: string;
  },
  experience: Experience | undefined
): RoleReps {
  const floor = isFloorDeadlift(exercise.exerciseId);
  const row = roleReps(
    goal,
    floor ? "main" : exerciseRole(exercise),
    experience,
    isHighRepIsolation(exercise.exerciseId)
  );
  if (exercise.exerciseId === LOWERING_ONLY_ID)
    return { sets: Math.min(row.sets, 3), ...LOWERING_ONLY_REPS };
  const sixRep = hasSixRepFloor(exercise.exerciseId)
    ? atLeast(row, SIX_REP_FLOOR)
    : row;
  const floored = takesBodyweightFloor(exercise)
    ? fromBodyweightFloor(sixRep)
    : sixRep;
  if (!floor || toExperience(experience) === "beginner") return floored;
  return floored.top === undefined
    ? { ...floored, sets: Math.min(floored.sets, 3) }
    : { sets: Math.min(floored.sets, 3), bottom: 5, top: 8 };
}

/** The lift that is only the way down of a pull-up. */
export const LOWERING_ONLY_ID = "pull-up-negative";

/** The lifts that take three sets at most wherever sets are given out: a
 *  deadlift from the floor and the lowering-only pull-up, the two that
 *  leave a person sorest for their sets. */
export function stopsAtThreeSets(exerciseId: string): boolean {
  return isFloorDeadlift(exerciseId) || exerciseId === LOWERING_ONLY_ID;
}

/**
 * The lowering-only pull-up's reps, whatever the goal: each one lasts three
 * to five seconds, so four to eight fill a set, and a table's 8 to 12 would
 * be a minute of hanging. A Tropos heuristic. The server keeps the same
 * numbers (`functions/lib/roleTable.js`).
 */
export const LOWERING_ONLY_REPS = { bottom: 4, top: 8 } as const;

/**
 * The reps for a lift held in its place for an injury, for the first plan it
 * has (training deep dive, D2): 8 to 12 where the slot asks fewer, at a
 * lighter first weight (`INJURY_SWAP_LOAD_SHARE`); a slot that asks 8 or
 * more keeps its row. A trap bar deadlift for a sore back took the
 * deadlift's strength reps; a sore knee's split squat, a fixed five. A
 * training block's start or end gives it the slot's numbers again
 * (`represcribeWorkouts`), as it does every lift. A floor deadlift and the
 * lowering-only pull-up keep their own rows, which never go past eight
 * (Lift21, H5).
 */
export const INJURY_SWAP_REPS = { bottom: 8, top: 12 } as const;

export function injurySwapReps(
  goal: PrimaryGoal | undefined,
  exercise: {
    exerciseId: string;
    isAccessory?: boolean;
    weight?: number;
    repUnit?: string;
  },
  experience: Experience | undefined
): RoleReps {
  const row = roleRepsFor(goal, exercise, experience);
  if (stopsAtThreeSets(exercise.exerciseId)) return row;
  if (row.bottom >= INJURY_SWAP_REPS.bottom) return row;
  return { sets: row.sets, ...INJURY_SWAP_REPS };
}

/** The reps a whole plan's starting loads are estimated for: its main
 *  lifts' bottom (`seedStartingLoads`). */
export function mainRepAnchor(
  goal: PrimaryGoal | undefined,
  experience: Experience | undefined
): number {
  return roleReps(goal, "main", experience, false).bottom;
}

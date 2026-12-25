"use strict";

/**
 * Server mirror of the role table (Lift4 (5)): the sets and reps a plan gives
 * each lift by its role (main lift, other compound, isolation), the goal and
 * the level. The client's copy is `src/features/program/roleTable.ts`, which
 * carries the table and its reasons.
 *
 * A training block re-prescribes a week for a new focus on the server
 * (`represcribe.js`), so the server has to know each lift's role. The role
 * comes from the catalogue's `mechanic` and the slot's `isAccessory`
 * (`exerciseRole.ts`), and the Build muscle 12–20 isolations from the
 * catalogue's muscle group. The catalogue can't be required from CommonJS,
 * so this keeps the two id lists those reads produce.
 *
 * TESTED-COPY RULE: pinned by
 * `src/features/program/__tests__/roleTable.cross.test.ts`, which derives
 * both lists from EXERCISES and compares every row of the table. Add an
 * isolation, or a calf, side-delt or ab exercise, to the catalogue and these
 * lists change in the same commit.
 */

const { isBodyweightExerciseId } = require("./bodyweightExerciseIds");

/** The catalogue's `mechanic: "isolation"` rows. */
const ISOLATION_EXERCISE_IDS = Object.freeze([
  "ab-wheel",
  "barbell-curl",
  "barbell-shrug",
  "bayesian-cable-curl",
  "bicycle-crunch",
  "cable-crossover",
  "cable-crunch",
  "cable-curl",
  "cable-fly",
  "cable-glute-kickback",
  "cable-lateral-raise",
  "cable-woodchopper",
  "calf-raise",
  "concentration-curl",
  "cross-body-hammer-curl",
  "crunches",
  "cuban-press",
  "db-curl",
  "db-flyes",
  "dead-bug",
  "decline-sit-up",
  "donkey-calf-raise",
  "dragon-flag",
  "ez-bar-curl",
  "face-pulls",
  "front-raise",
  "glute-ham-raise",
  "hammer-curl",
  "hip-abduction-machine",
  "hip-adduction-machine",
  "incline-db-curl",
  "l-sit",
  "lateral-raise",
  "leg-extension",
  "leg-raise",
  "lu-raise",
  "machine-chest-fly",
  "mountain-climbers",
  "nordic-hamstring-curl",
  "overhead-cable-tricep-extension",
  "overhead-extension",
  "pallof-press",
  "pec-deck",
  "plank",
  "preacher-curl",
  "rear-delt-machine-fly",
  "reverse-barbell-curl",
  "reverse-flyes",
  "reverse-grip-cable-pushdown",
  "reverse-pec-deck",
  "rope-tricep-pushdown",
  "russian-twist",
  "seated-calf-raise",
  "seated-leg-curl",
  "shrugs",
  "side-plank",
  "single-arm-cable-pushdown",
  "single-leg-calf-raise",
  "sissy-squat",
  "skull-crushers",
  "spider-db-curl",
  "standing-calf-raise",
  "straight-arm-pulldown",
  "superman-hold",
  "toe-touches",
  "tricep-kickback",
  "weighted-plank",
  "zottman-curl",
]);

/** The catalogue's calf, side-delt and ab rows: Build muscle gives them
 *  12–20. */
const HIGH_REP_EXERCISE_IDS = Object.freeze([
  "ab-wheel",
  "bicycle-crunch",
  "cable-crunch",
  "cable-lateral-raise",
  "cable-woodchopper",
  "calf-raise",
  "crunches",
  "dead-bug",
  "decline-sit-up",
  "donkey-calf-raise",
  "dragon-flag",
  "l-sit",
  "lateral-raise",
  "leg-raise",
  "mountain-climbers",
  "pallof-press",
  "plank",
  "russian-twist",
  "seated-calf-raise",
  "side-plank",
  "single-leg-calf-raise",
  "standing-calf-raise",
  "toe-touches",
  "weighted-plank",
]);

/**
 * Mirror of roleTable.ts hasSixRepFloor: the dumbbell and kettlebell lifts
 * and the one-leg lifts, never prescribed under six reps (training deep
 * dive, D5). Derived from the catalogue on the client; the cross test pins
 * this list to it.
 */
const SIX_REP_FLOOR_IDS = Object.freeze([
  "arnold-press",
  "barbell-step-ups",
  "bulgarian-split",
  "chest-supported-db-row",
  "concentration-curl",
  "cross-body-hammer-curl",
  "cuban-press",
  "db-bench",
  "db-curl",
  "db-flyes",
  "db-rdl",
  "db-row",
  "db-shoulder-press",
  "decline-db-press",
  "farmers-carry",
  "front-raise",
  "goblet-box-squat",
  "goblet-squat",
  "hammer-curl",
  "incline-db-curl",
  "incline-db-press",
  "kettlebell-swing",
  "lateral-raise",
  "lu-raise",
  "lunges",
  "man-maker",
  "overhead-extension",
  "reverse-flyes",
  "shrugs",
  "spider-db-curl",
  "tricep-kickback",
  "turkish-get-up",
  "walking-dumbbell-lunges",
  "zottman-curl",
]);

/** Mirror of roleTable.ts SIX_REP_FLOOR. */
const SIX_REP_FLOOR = 6;

const ISOLATION_SET = new Set(ISOLATION_EXERCISE_IDS);
const HIGH_REP_SET = new Set(HIGH_REP_EXERCISE_IDS);
const SIX_REP_FLOOR_SET = new Set(SIX_REP_FLOOR_IDS);

/** Mirror of roleTable.ts hasSixRepFloor. */
function hasSixRepFloor(exerciseId) {
  return SIX_REP_FLOOR_SET.has(exerciseId);
}

/** Mirror of roleTable.ts atLeast. */
function atLeast(row, floor) {
  if (row.bottom >= floor) return row;
  return row.top === undefined
    ? { ...row, bottom: floor }
    : { ...row, bottom: floor, top: Math.max(row.top, floor + 2) };
}

/** Mirror of roleTable.ts ROLE_TABLE. */
const ROLE_TABLE = Object.freeze({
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
});

/** Mirror of experienceModel.ts toExperience: an unknown level is a
 *  beginner's (Lift4 (5)). */
function toExperience(value) {
  return value === "beginner" ||
    value === "advanced" ||
    value === "intermediate"
    ? value
    : "beginner";
}

/** Mirror of exerciseRole.ts exerciseRole. */
function exerciseRole(exercise) {
  if (exercise && ISOLATION_SET.has(exercise.exerciseId)) return "isolation";
  return exercise && exercise.isAccessory ? "compound" : "main";
}

/** Mirror of roleTable.ts tableGoal. */
function tableGoal(goal) {
  if (goal === "fat_loss") return "hypertrophy";
  return goal === "hypertrophy" || goal === "strength" || goal === "running"
    ? goal
    : "general";
}

/** Mirror of roleTable.ts roleReps. */
function roleReps(goal, role, experience, highRepIsolation) {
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

/** Mirror of roleTable.ts FLOOR_DEADLIFT_IDS. */
const FLOOR_DEADLIFT_IDS = ["deadlift", "sumo-deadlift", "trap-bar-deadlift"];

/** Mirror of roleTable.ts isFloorDeadlift. */
function isFloorDeadlift(exerciseId) {
  return FLOOR_DEADLIFT_IDS.includes(exerciseId);
}

/** Mirror of roleTable.ts MIN_BODYWEIGHT_REPS: the fewest reps a
 *  bodyweight lift with no load added is set. */
const MIN_BODYWEIGHT_REPS = 8;

/** Mirror of roleTable.ts EASY_BODYWEIGHT_EXERCISE_IDS: the bodyweight
 *  lifts most people can do 8 of, which the 8-rep floor is for. */
const EASY_BODYWEIGHT_EXERCISE_IDS = Object.freeze([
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
const EASY_BODYWEIGHT_SET = new Set(EASY_BODYWEIGHT_EXERCISE_IDS);

/** Mirror of roleTable.ts isUnloadedBodyweight. */
function isUnloadedBodyweight(exercise) {
  return (
    !!exercise &&
    isBodyweightExerciseId(exercise.exerciseId) &&
    !(typeof exercise.weight === "number" && exercise.weight > 0) &&
    exercise.repUnit !== "seconds"
  );
}

/** Mirror of roleTable.ts takesBodyweightFloor: an easy bodyweight lift
 *  with no load added. */
function takesBodyweightFloor(exercise) {
  return (
    !!exercise &&
    EASY_BODYWEIGHT_SET.has(exercise.exerciseId) &&
    isUnloadedBodyweight(exercise)
  );
}

/** Mirror of roleTable.ts fromBodyweightFloor. */
function fromBodyweightFloor(row) {
  if (row.bottom >= MIN_BODYWEIGHT_REPS) return row;
  const up = MIN_BODYWEIGHT_REPS - row.bottom;
  return {
    ...row,
    bottom: MIN_BODYWEIGHT_REPS,
    ...(row.top !== undefined ? { top: row.top + up } : {}),
  };
}

/** Mirror of roleTable.ts LOWERING_ONLY_ID and LOWERING_ONLY_REPS. */
const LOWERING_ONLY_ID = "pull-up-negative";
const LOWERING_ONLY_REPS = Object.freeze({ bottom: 4, top: 8 });

/** Mirror of roleTable.ts stopsAtThreeSets: the lifts that take three sets
 *  at most. */
function stopsAtThreeSets(exerciseId) {
  return isFloorDeadlift(exerciseId) || exerciseId === LOWERING_ONLY_ID;
}

/** Mirror of roleTable.ts roleRepsFor. */
function roleRepsFor(goal, exercise, experience) {
  const floor = isFloorDeadlift(exercise && exercise.exerciseId);
  const row = roleReps(
    goal,
    floor ? "main" : exerciseRole(exercise),
    experience,
    HIGH_REP_SET.has(exercise && exercise.exerciseId)
  );
  if (exercise && exercise.exerciseId === LOWERING_ONLY_ID)
    return { sets: Math.min(row.sets, 3), ...LOWERING_ONLY_REPS };
  const sixRep = hasSixRepFloor(exercise && exercise.exerciseId)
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

module.exports = {
  FLOOR_DEADLIFT_IDS,
  HIGH_REP_EXERCISE_IDS,
  ISOLATION_EXERCISE_IDS,
  EASY_BODYWEIGHT_EXERCISE_IDS,
  LOWERING_ONLY_ID,
  LOWERING_ONLY_REPS,
  MIN_BODYWEIGHT_REPS,
  SIX_REP_FLOOR,
  SIX_REP_FLOOR_IDS,
  exerciseRole,
  hasSixRepFloor,
  isFloorDeadlift,
  isUnloadedBodyweight,
  takesBodyweightFloor,
  roleReps,
  roleRepsFor,
  stopsAtThreeSets,
  toExperience,
};

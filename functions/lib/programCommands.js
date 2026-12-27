"use strict";

/**
 * Programme command boundary — validation core (packet 18, PR1).
 *
 * BACKGROUND — the defect this closes.
 * `users/{uid}/programState/current` is today a last-write-wins document.
 * `src/features/program/useProgram.ts` loads it with getDoc/getDocFromCache,
 * holds the snapshot in a React closure, and every writer rebuilds a whole new
 * ProgramState from that potentially-stale copy and `setDocGuarded`s it back.
 * Two devices / two tabs / a server reconciliation sweep therefore clobber one
 * another: completing a lift on one device can overwrite a scheduled recovery
 * reconciliation's runDays on another. The fix is to make one server
 * transaction the sole authority: the client sends a small, validated *intent*
 * (a command), never a whole document or a generic patch.
 *
 * THIS MODULE is the security-critical foundation of that boundary: a closed,
 * dependency-free validator for the client-facing command union. It is
 * deliberately INERT in this PR — nothing calls it yet. The reducer
 * (`applyProgramCommand`), the private server transition
 * (`assertServerProgramTransition` for configurePlan), the callable, the
 * client subscriber/outbox, and the Firestore-rules lock land in subsequent
 * PRs, in the release order fixed by the packet. Shipping the validator first,
 * inert, lets it be reviewed and unit-tested in isolation without touching any
 * live write path.
 *
 * WHY A CLOSED VALIDATOR. Once the callable exists it runs under the Admin SDK
 * and bypasses Firestore rules. If it accepted an arbitrary object it would
 * simply move the stale-overwrite (or worse, an injected-field) attack behind
 * elevated privilege. So this validator:
 *   - accepts ONLY the known discriminated command kinds (unknown kind →
 *     reject; `replaceProgramme` is a PRIVATE server transition and is
 *     rejected here by construction);
 *   - rejects extra/unknown keys at every object level (no arbitrary patch,
 *     no client-supplied ProgramState, no client-supplied exercise object);
 *   - bounds every primitive (id format, string length, numeric range, array
 *     length) so a valid command can't bloat or poison downstream state.
 *
 * Pure CommonJS, no firebase-functions / firebase-admin imports — unit-testable
 * exactly like validatePlanPayload.js / programStateSanitizer.js. The callable
 * wrapper maps a thrown `ProgramCommandError` to
 * `HttpsError("invalid-argument", …)` / `"failed-precondition"`.
 */

// Catalog name mirror + ProgramExercise builder (both pinned by cross-tests).
// Used by the addExercises / replaceExercise reducers to derive exercise fields
// server-side rather than trust a client-supplied exercise object.
const {
  getExerciseName,
  isCatalogExerciseId,
} = require("./exerciseCatalog");
const { buildProgramExercise } = require("./programExerciseBuilder");
// Calorie-engine mirror (pinned by a parity cross-test). Used by the
// completeWorkoutDay effect to compute the saved workout's totalCalories.
const { estimateLiftBurn } = require("./workoutBurn");
// Per-set record projection mirror (pinned by a parity cross-test). Used by
// the completeWorkoutDay effect to build the saved workout's sets.
const { projectWorkoutSets } = require("./workoutSetRecord");
// Race-template ids (pinned set-equal to the race-TYPE RUN_TEMPLATES entries by
// raceTemplateIds.cross.test.ts). Used by RUN-RACE-GUARD-01 below.
const {
  isRaceTemplateId,
  isSwappableRunTemplateId,
} = require("./raceTemplateIds");
// Recovery-exit resolution (Run9 3b) — already the single source of the
// "who does exiting recovery return to?" rule on this side, and already
// pinned to the client copy by a cross-test.
const { resolveRecoveryExit } = require("./runModeResolution");
const { offRecorded, todayFor } = require("./runsOff");
// One-off run move (RUN-RESCHEDULE-01), pinned by a parity cross-test.
const {
  computeRunMove,
  dateForDay,
  runDaysAfterMove,
  runMoveSourceSignature,
} = require("./runReschedule");
// Sunday's long run on the Monday after (D4), pinned by a cross-test.
const { carriedToMonday, carryUndone } = require("./carriedRun");
// Goal-prescription engine (pinned by a parity cross-test). The transform a
// training block applies at start and un-applies at release.
const {
  makeBlockId,
  represcribeWorkouts,
  toExperience,
  withRoleNumbers,
} = require("./represcribe");
// The role an exercise takes in the plan (pinned to the client's by
// roleTable.cross.test.ts): Lift5's Replace keeps the slot's numbers within
// a role and takes the role table's across one.
const {
  MIN_BODYWEIGHT_REPS,
  exerciseRole,
  LOWERING_ONLY_ID,
  LOWERING_ONLY_REPS,
  stopsAtThreeSets,
  takesBodyweightFloor,
} = require("./roleTable");
// The lifter's kit (pinned by loadKit.cross.test.ts): small plates put away
// move the plan's weights onto the plates left (setProgramSettings).
const { loweredTo, smallPlatesPutAway } = require("./loadKit");
// Deload-transform mirror (pinned by a parity cross-test). Used by the
// applyDeloadWeek reducer (PROGRAM-DELOAD-01).
const {
  applyDeloadToWorkouts,
} = require("./deloadEngine");
// The calendar week an easier or lighter week's snapshot belongs to
// (pinned to the client's by programCommands.cross.test.ts).
const {
  deloadIsThisWeeks,
  deloadWeekKey,
  easeIsThisWeeks,
  easeWeekKey,
  snapshotWeek,
} = require("./reductionWeek");

/* Extracted to lib/timedExerciseIds.js. It was a private four-id set here
   while the client's list had grown to six (l-sit, farmers-carry), and
   nothing could see the disagreement because no test could import it. */
const { repUnitForExerciseId } = require("./timedExerciseIds");

// 31-day receipt retention. Command receipts live at
// users/{uid}/programState/current/commandReceipts/{commandId} and make a
// retried offline / timed-out command idempotent. A bounded scheduled cleanup
// (later PR) deletes receipts past cleanupAfter; we do NOT rely on Firestore
// TTL unless an operator explicitly configures one for that collection.
const PROGRAM_COMMAND_RECEIPT_RETENTION_MS = 31 * 24 * 60 * 60 * 1000;

// Public client command kinds. `replaceProgramme` is intentionally ABSENT: it
// has no validated public payload and is a private server transition applied
// only by configurePlan after its own plan validation.
const CLIENT_COMMAND_KINDS = Object.freeze([
  "completeWorkoutDay",
  "skipWorkoutDay",
  "setNextWorkout",
  "removeExercise",
  "addExercises",
  "replaceExercise",
  "updateExercise",
  "reorderExercises",
  "setProgramSettings",
  "setProgramGoalMirror",
  "setManualRunCompletion",
  "transitionRunDay",
  "overrideRunDay",
  "applyDeloadWeek",
  "revertDeloadWeek",
  "applyEaseWeek",
  "revertEaseWeek",
  "applyCrowdedWeek",
  "revertCrowdedWeek",
  "restoreExercise",
  "clearNextWorkout",
  "restoreWorkoutDay",
  "dismissFellBehindPrompt",
  "endTrainingBlockKeepingFocus",
  "skipRecoveryEarly",
  "moveRunDay",
  "carryRunToMonday",
  "undoCarriedRun",
  "startTrainingBlock",
  "releaseTrainingBlock",
]);
const CLIENT_COMMAND_KIND_SET = new Set(CLIENT_COMMAND_KINDS);

// Kinds that must NEVER arrive over the client callable — they are server-only
// transitions. Listed explicitly so a probe gets a precise error rather than
// the generic "unsupported kind".
const PRIVATE_SERVER_KINDS = new Set(["replaceProgramme"]);

const PROGRAM_GOALS = new Set(["cut", "lean bulk", "recomp"]);
// Blk2. `PRIMARY_GOALS` is the represcribe mirror's own list, which the
// cross-test pins set-equal to the client union — so a new goal cannot be
// accepted here without the prescription table gaining a row for it.
const PRIMARY_GOAL_SET = new Set(require("./represcribe").PRIMARY_GOALS);
// The answers to "Did you run all of it?" (`RanAll`, src/types/run.ts),
// pinned to the client's by programCommands.cross.test.ts.
const RAN_ALL_ANSWERS = new Set(["all", "some", "short"]);
const BLOCK_PACES = new Set(["full", "lighter", "easing"]);
const BLOCK_DURATION_WEEKS = new Set([4, 8, 12]);
const MAX_ANCHOR_EXERCISE_IDS = 3;
const MAX_BLOCK_WHY_LEN = 500;
const SESSION_VARIANTS = new Set(["express45", "express30", "time_budget"]);

// Bounds. Generous but finite — a legitimate command is comfortably inside
// these; the point is to deny unbounded/poisonous payloads, not to police
// business rules (the reducer does that against real state).
const MAX_ID_LEN = 256; // exercise/instance/run-day/template identifiers
// A deload — or an easier week — can only touch this week's scheduled runs.
// Seven is already every day of the week; the cap is a payload bound, not a
// training rule.
const MAX_DELOAD_RUN_SWAPS = 7;
const MAX_COMPLETION_ID_LEN = 128;
const MIN_COMPLETION_ID_LEN = 8;
const MAX_SIGNATURE_LEN = 4000;
const MAX_DAY_INDEX = 30;
const MAX_WEEK_NUMBER = 1040; // ~20 years of weeks
const MAX_DURATION_MINUTES = 1440;
const MAX_SET_LOG_EXERCISES = 60;
const MAX_SETS_PER_EXERCISE = 60;
const MAX_WEIGHT = 100000;
const MAX_REPS = 10000;
const MAX_SETS_FIELD = 100;
const MAX_ADD_EXERCISES = 50;
const MAX_INSERT_AT = 500;
const MAX_ORDERED_IDS = 200;

const COMMAND_ID_RE = /^[A-Za-z0-9_-]{16,128}$/;
// Completion id doubles as a Firestore doc-id segment (programme-<id>). Packet
// 15's fallback id uses this bounded safe alphabet; allow a shorter floor than
// the opaque command id since it is generated once per session.
const SAFE_ID_RE = /^[A-Za-z0-9_-]+$/;

class ProgramCommandError extends Error {
  /**
   * @param {string} code - short machine code (also the message).
   * @param {"invalid-argument"|"failed-precondition"} [kind]
   *   maps to the HttpsError code the callable should surface.
   */
  constructor(code, kind) {
    super(code);
    this.name = "ProgramCommandError";
    this.code = code;
    this.httpsCode = kind === "failed-precondition"
      ? "failed-precondition"
      : "invalid-argument";
  }
}

function isProgramCommandError(error) {
  return error instanceof ProgramCommandError;
}

function invalidCommand(message) {
  throw new ProgramCommandError(message, "invalid-argument");
}

// ---------------------------------------------------------------------------
// Primitive validators
// ---------------------------------------------------------------------------

/** The weeks of a return after a break (client `EASING_BACK_WEEKS`). */
const EASING_BACK_WEEKS = 2;

/** The plan's kit (Lift18): "lbs" when its plates and rack are in lb, else
 *  kg. Mirror of src/features/program/programTypes.ts settings.loadUnit. */
function loadUnitOf(state) {
  return state && isPlainObject(state.settings) && state.settings.loadUnit === "lbs"
    ? "lbs"
    : "kg";
}

/** The plan's small plates (`settings.smallPlates`, Lift4 (6)). */
function smallPlatesOf(state) {
  return !!(
    state &&
    isPlainObject(state.settings) &&
    state.settings.smallPlates === true
  );
}

const LOAD_UNITS = new Set(["kg", "lbs"]);

function isPlainObject(value) {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    // reject boxed types / class instances that could smuggle behaviour
    (Object.getPrototypeOf(value) === Object.prototype ||
      Object.getPrototypeOf(value) === null)
  );
}

/**
 * Enforce that `obj` has EXACTLY the allowed keys: every required key present,
 * and no key outside required∪optional. Rejecting extras is the core anti-
 * injection guarantee — a client cannot smuggle an unmodelled field.
 */
function assertKeys(obj, label, requiredKeys, optionalKeys) {
  if (!isPlainObject(obj)) {
    invalidCommand(`${label} must be an object.`);
  }
  const allowed = new Set([...requiredKeys, ...(optionalKeys || [])]);
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) {
      invalidCommand(`${label} has an unexpected field "${key}".`);
    }
  }
  for (const key of requiredKeys) {
    if (!(key in obj)) {
      invalidCommand(`${label} is missing required field "${key}".`);
    }
  }
}

function assertString(value, label, maxLen, minLen) {
  if (typeof value !== "string") {
    invalidCommand(`${label} must be a string.`);
  }
  const floor = typeof minLen === "number" ? minLen : 1;
  if (value.length < floor || value.length > maxLen) {
    invalidCommand(`${label} has an invalid length.`);
  }
  return value;
}

function assertSafeId(value, label, maxLen, minLen) {
  assertString(value, label, maxLen, minLen);
  if (!SAFE_ID_RE.test(value)) {
    invalidCommand(`${label} contains unsupported characters.`);
  }
  return value;
}

function assertBoolean(value, label) {
  if (typeof value !== "boolean") {
    invalidCommand(`${label} must be a boolean.`);
  }
  return value;
}

function assertFiniteNumber(value, label, min, max) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    invalidCommand(`${label} must be a finite number.`);
  }
  if (value < min || value > max) {
    invalidCommand(`${label} is out of range.`);
  }
  return value;
}

function assertBoundedInt(value, label, min, max) {
  assertFiniteNumber(value, label, min, max);
  if (!Number.isInteger(value)) {
    invalidCommand(`${label} must be an integer.`);
  }
  return value;
}

// A plain YYYY-MM-DD calendar day. Deliberately NOT a timestamp: the only
// thing a client sends this for is "which local day is it for me", and a
// bounded date string can't carry a timezone the server would then have to
// reason about. Range-checked so a typo'd year can't put a training block
// thousands of weeks out.
const LOCAL_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
function assertLocalDate(value, label) {
  if (typeof value !== "string" || !LOCAL_DATE_RE.test(value)) {
    invalidCommand(`${label} must be a YYYY-MM-DD date.`);
  }
  const [y, m, d] = value.split("-").map(Number);
  if (y < 2000 || y > 2200 || m < 1 || m > 12 || d < 1 || d > 31) {
    invalidCommand(`${label} is not a valid date.`);
  }
  return value;
}

function assertEnum(value, label, allowedSet) {
  if (typeof value !== "string" || !allowedSet.has(value)) {
    invalidCommand(`${label} is not a permitted value.`);
  }
  return value;
}

/**
 * Opaque command id. A stable gesture id (or packet-15 completion command id)
 * that must survive offline replay / timeout retry unchanged; it is the
 * idempotency key. Exported so the packet's later dispatcher/tests share one
 * definition.
 */
function assertCommandId(value) {
  if (typeof value !== "string" || !COMMAND_ID_RE.test(value)) {
    invalidCommand("Invalid command id.");
  }
  return value;
}

// ---------------------------------------------------------------------------
// Composite validators
// ---------------------------------------------------------------------------

// WorkoutDayPrecondition — dayIndex + expected week + server-recomputed day
// signature. A day index alone is unsafe after an offline delay: a rollover
// can shift which day an index points at. The reducer (later PR) recomputes
// the signature from current state and rejects failed-precondition on
// mismatch; here we only validate SHAPE + bounds.
function validatePrecondition(command, out) {
  out.dayIndex = assertBoundedInt(command.dayIndex, "dayIndex", 0, MAX_DAY_INDEX);
  out.expectedWeekNumber = assertBoundedInt(
    command.expectedWeekNumber,
    "expectedWeekNumber",
    1,
    MAX_WEEK_NUMBER
  );
  out.expectedDaySignature = assertString(
    command.expectedDaySignature,
    "expectedDaySignature",
    MAX_SIGNATURE_LEN
  );
}

const PRECONDITION_KEYS = ["dayIndex", "expectedWeekNumber", "expectedDaySignature"];

// The week-level commands' calendar cursor: the first day of the week the
// client planned the change against (`reductionWeek.js`). A command queued
// offline and replayed after a rollover that held the week number (a week
// with no lift trained) is refused rather than landing on the next calendar
// week. Required since Compat1 (19 December 2026): only a client from before
// it sent the week number alone.
function validateExpectedWeekKey(command, out) {
  out.expectedWeekKey = assertLocalDate(
    command.expectedWeekKey,
    "expectedWeekKey"
  );
}

// D2: how a set was performed, and how hard it felt. Both are OPTIONAL so a
// pre-D2 client keeps validating, and both are bounded like every other
// primitive here — this validator runs under the Admin SDK and bypasses
// Firestore rules, so an unbounded field would be a hole rather than a
// convenience.
const SET_LOG_TYPES = new Set(["working", "warmup", "dropset", "failure"]);
const MAX_RPE = 10;

function validateSetLog(entry, label) {
  assertKeys(entry, label, ["weight", "reps", "completed"], ["type", "rpe"]);
  const out = {
    weight: assertFiniteNumber(entry.weight, `${label}.weight`, 0, MAX_WEIGHT),
    reps: assertBoundedInt(entry.reps, `${label}.reps`, 0, MAX_REPS),
    completed: assertBoolean(entry.completed, `${label}.completed`),
  };
  if ("type" in entry && entry.type !== undefined) {
    if (typeof entry.type !== "string" || !SET_LOG_TYPES.has(entry.type)) {
      invalidCommand(`${label}.type must be a known set type.`);
    }
    out.type = entry.type;
  }
  if ("rpe" in entry && entry.rpe !== undefined) {
    out.rpe = assertFiniteNumber(entry.rpe, `${label}.rpe`, 0, MAX_RPE);
  }
  return out;
}

function validateSetLogs(value) {
  if (!Array.isArray(value)) {
    invalidCommand("completion.setLogs must be an array.");
  }
  if (value.length > MAX_SET_LOG_EXERCISES) {
    invalidCommand("completion.setLogs has too many exercises.");
  }
  return value.map((exerciseSets, i) => {
    if (!Array.isArray(exerciseSets)) {
      invalidCommand(`completion.setLogs[${i}] must be an array.`);
    }
    if (exerciseSets.length > MAX_SETS_PER_EXERCISE) {
      invalidCommand(`completion.setLogs[${i}] has too many sets.`);
    }
    return exerciseSets.map((set, j) =>
      validateSetLog(set, `completion.setLogs[${i}][${j}]`)
    );
  });
}

function validateCompletion(value) {
  assertKeys(
    value,
    "completion",
    ["completionId", "durationMinutes", "setLogs"],
    ["sessionVariant"]
  );
  const out = {
    completionId: assertSafeId(
      value.completionId,
      "completion.completionId",
      MAX_COMPLETION_ID_LEN,
      MIN_COMPLETION_ID_LEN
    ),
    durationMinutes: assertFiniteNumber(
      value.durationMinutes,
      "completion.durationMinutes",
      0,
      MAX_DURATION_MINUTES
    ),
    setLogs: validateSetLogs(value.setLogs),
  };
  if ("sessionVariant" in value) {
    out.sessionVariant = assertEnum(
      value.sessionVariant,
      "completion.sessionVariant",
      SESSION_VARIANTS
    );
  }
  return out;
}

function validateExerciseInput(value, label) {
  assertKeys(value, label, ["exerciseId"], ["sets", "reps", "weight"]);
  const out = {
    exerciseId: assertString(value.exerciseId, `${label}.exerciseId`, MAX_ID_LEN),
  };
  if ("sets" in value) {
    out.sets = assertBoundedInt(value.sets, `${label}.sets`, 1, MAX_SETS_FIELD);
  }
  if ("reps" in value) {
    out.reps = assertBoundedInt(value.reps, `${label}.reps`, 0, MAX_REPS);
  }
  if ("weight" in value) {
    out.weight = assertFiniteNumber(value.weight, `${label}.weight`, 0, MAX_WEIGHT);
  }
  return out;
}

function validateExercisePatch(value) {
  assertKeys(value, "patch", [], ["sets", "reps", "weight"]);
  const out = {};
  if ("sets" in value) {
    out.sets = assertBoundedInt(value.sets, "patch.sets", 1, MAX_SETS_FIELD);
  }
  if ("reps" in value) {
    out.reps = assertBoundedInt(value.reps, "patch.reps", 0, MAX_REPS);
  }
  if ("weight" in value) {
    out.weight = assertFiniteNumber(value.weight, "patch.weight", 0, MAX_WEIGHT);
  }
  if (Object.keys(out).length === 0) {
    invalidCommand("patch must set at least one of sets/reps/weight.");
  }
  return out;
}

// ---------------------------------------------------------------------------
// Per-kind command validators — each returns a fresh, minimal command object
// containing ONLY the modelled fields (kind + commandId already set by caller).
// ---------------------------------------------------------------------------

const KIND_VALIDATORS = {
  completeWorkoutDay(command, out) {
    assertKeys(
      command,
      "completeWorkoutDay",
      ["kind", "commandId", "completion", ...PRECONDITION_KEYS],
      []
    );
    validatePrecondition(command, out);
    out.completion = validateCompletion(command.completion);
  },

  skipWorkoutDay(command, out) {
    assertKeys(command, "skipWorkoutDay", ["kind", "commandId", ...PRECONDITION_KEYS], []);
    validatePrecondition(command, out);
  },

  setNextWorkout(command, out) {
    assertKeys(command, "setNextWorkout", ["kind", "commandId", ...PRECONDITION_KEYS], []);
    validatePrecondition(command, out);
  },

  removeExercise(command, out) {
    assertKeys(
      command,
      "removeExercise",
      ["kind", "commandId", "exerciseInstanceId", ...PRECONDITION_KEYS],
      []
    );
    validatePrecondition(command, out);
    out.exerciseInstanceId = assertString(
      command.exerciseInstanceId,
      "exerciseInstanceId",
      MAX_ID_LEN
    );
  },

  addExercises(command, out) {
    assertKeys(
      command,
      "addExercises",
      ["kind", "commandId", "exercises", ...PRECONDITION_KEYS],
      ["insertAt"]
    );
    validatePrecondition(command, out);
    if (!Array.isArray(command.exercises) || command.exercises.length === 0) {
      invalidCommand("addExercises.exercises must be a non-empty array.");
    }
    if (command.exercises.length > MAX_ADD_EXERCISES) {
      invalidCommand("addExercises.exercises has too many entries.");
    }
    out.exercises = command.exercises.map((exercise, i) =>
      validateExerciseInput(exercise, `exercises[${i}]`)
    );
    if ("insertAt" in command) {
      out.insertAt = assertBoundedInt(command.insertAt, "insertAt", 0, MAX_INSERT_AT);
    }
  },

  replaceExercise(command, out) {
    assertKeys(
      command,
      "replaceExercise",
      ["kind", "commandId", "oldInstanceId", "replacementExerciseId", ...PRECONDITION_KEYS],
      ["replacementWeight", "replacementPlanWeight"]
    );
    validatePrecondition(command, out);
    out.oldInstanceId = assertString(command.oldInstanceId, "oldInstanceId", MAX_ID_LEN);
    out.replacementExerciseId = assertString(
      command.replacementExerciseId,
      "replacementExerciseId",
      MAX_ID_LEN
    );
    // Cold-start load for the replacement, calibrated CLIENT-side. See the
    // note on the reducer for why this one value is accepted from the client
    // when an exercise object never is.
    if ("replacementWeight" in command) {
      out.replacementWeight = assertFiniteNumber(
        command.replacementWeight,
        "replacementWeight",
        0,
        MAX_WEIGHT
      );
    }
    // The plan's own weight for it, where the slot is lighter this week or
    // climbing back after a race or a break (`standInLoads.ts`).
    if ("replacementPlanWeight" in command) {
      out.replacementPlanWeight = assertFiniteNumber(
        command.replacementPlanWeight,
        "replacementPlanWeight",
        0,
        MAX_WEIGHT
      );
    }
  },

  /**
   * One-tap undo of the last removal (P6).
   *
   * Carries no payload beyond the precondition: WHAT to restore is server
   * state (`lastRemovedExercise`), not a client claim. That is the whole point
   * — the client cannot reconstruct the removed exercise's history and load, so
   * letting it try would be both a fidelity bug and a hole.
   */
  restoreExercise(command, out) {
    assertKeys(command, "restoreExercise", ["kind", "commandId", ...PRECONDITION_KEYS], []);
    validatePrecondition(command, out);
  },

  updateExercise(command, out) {
    assertKeys(
      command,
      "updateExercise",
      ["kind", "commandId", "exerciseInstanceId", "patch", ...PRECONDITION_KEYS],
      []
    );
    validatePrecondition(command, out);
    out.exerciseInstanceId = assertString(
      command.exerciseInstanceId,
      "exerciseInstanceId",
      MAX_ID_LEN
    );
    out.patch = validateExercisePatch(command.patch);
  },

  reorderExercises(command, out) {
    assertKeys(
      command,
      "reorderExercises",
      ["kind", "commandId", "orderedInstanceIds", ...PRECONDITION_KEYS],
      []
    );
    validatePrecondition(command, out);
    const ids = command.orderedInstanceIds;
    if (!Array.isArray(ids) || ids.length === 0) {
      invalidCommand("orderedInstanceIds must be a non-empty array.");
    }
    if (ids.length > MAX_ORDERED_IDS) {
      invalidCommand("orderedInstanceIds has too many entries.");
    }
    const seen = new Set();
    out.orderedInstanceIds = ids.map((id, i) => {
      const value = assertString(id, `orderedInstanceIds[${i}]`, MAX_ID_LEN);
      if (seen.has(value)) {
        invalidCommand("orderedInstanceIds contains a duplicate id.");
      }
      seen.add(value);
      return value;
    });
  },

  /**
   * Drop the next-workout override (P6).
   *
   * A separate kind rather than a nullable `dayIndex` on `setNextWorkout`,
   * because `dayIndex` is part of the day PRECONDITION there — it identifies
   * the day whose signature is being checked. A clear is not scoped to a day
   * at all, so it takes no precondition, exactly like `setProgramSettings`.
   *
   * It exists so `setNextWorkout` can migrate WHOLE. Leaving the clear as a
   * direct write would put set and reset of one field on two different write
   * paths, which is the mixed-mode hazard the boundary exists to remove.
   */
  clearNextWorkout(command, out) {
    assertKeys(command, "clearNextWorkout", ["kind", "commandId"], []);
    void out;
  },

  // SESSION-RESTORE-01 (lift half). Carries the day precondition and nothing
  // else — WHAT to restore is "this day's skip", which the reducer reads from
  // its own state. Paired deliberately with skipWorkoutDay: leaving the set on
  // the boundary and the reset on a document write is the mixed-mode hazard
  // the boundary exists to remove, and it is the same argument that brought
  // clearNextWorkout in.
  restoreWorkoutDay(command, out) {
    assertKeys(
      command,
      "restoreWorkoutDay",
      ["kind", "commandId", ...PRECONDITION_KEYS],
      []
    );
    validatePrecondition(command, out);
  },

  // Run9 Slice DE. A state-level flag, so no day precondition — same shape as
  // clearNextWorkout.
  dismissFellBehindPrompt(command, out) {
    assertKeys(command, "dismissFellBehindPrompt", ["kind", "commandId"], []);
    void out;
  },

  // Blk: the review's "keep this focus, no block" outcome — end the block and
  // leave the prescription exactly as the block left it.
  //
  // This is the ONLY one of the three block writers that can cross the
  // boundary today. `startTrainingBlock` and `releaseTrainingBlock` both run
  // `represcribeWorkouts`, which needs the goal-prescription engine
  // (goalProfileFor's profile table, assignDayRoles, repDeltaForRole,
  // repFloorFor, repRangeMaxFor, prescribedRepCeiling, usesUndulation,
  // scaleLoadForReps) mirrored server-side — none of which exists here. That
  // is its own arc, and it cannot be dodged by sending the represcribed
  // workouts: a client-supplied workouts array is exactly the whole-document
  // write the boundary exists to refuse.
  // Run9 PR-C. Carries NO payload: who the user returns to is decided by
  // `resolveRecoveryExit` over server-read profile + programState, never by
  // anything the client asserts. That is the whole point of moving it here —
  // see the reducer.
  skipRecoveryEarly(command, out) {
    assertKeys(command, "skipRecoveryEarly", ["kind", "commandId"], []);
    void out;
  },

  // Blk2 — start a training block. The block's DERIVED fields (id,
  // goalBefore, weeklyLiftTarget, createdAt) are all computed by the
  // reducer; only the user's actual choices cross the wire.
  startTrainingBlock(command, out) {
    assertKeys(
      command,
      "startTrainingBlock",
      ["kind", "commandId", "focus", "pace", "durationWeeks", "startDate"],
      ["anchorExerciseIds", "why"]
    );
    out.focus = assertEnum(command.focus, "focus", PRIMARY_GOAL_SET);
    out.pace = assertEnum(command.pace, "pace", BLOCK_PACES);
    // NOT assertEnum: that requires a string, and BlockDurationWeeks is a
    // NUMERIC union (4 | 8 | 12). Passing a number through assertEnum
    // rejects every valid command with invalid-argument — which is exactly
    // what happened on the first run here.
    if (!BLOCK_DURATION_WEEKS.has(command.durationWeeks)) {
      invalidCommand("durationWeeks must be 4, 8 or 12.");
    }
    out.durationWeeks = command.durationWeeks;
    out.startDate = assertLocalDate(command.startDate, "startDate");
    if ("anchorExerciseIds" in command) {
      const ids = command.anchorExerciseIds;
      if (!Array.isArray(ids)) {
        invalidCommand("anchorExerciseIds must be an array.");
      }
      if (ids.length > MAX_ANCHOR_EXERCISE_IDS) {
        invalidCommand("anchorExerciseIds has too many entries.");
      }
      out.anchorExerciseIds = ids.map((id, i) =>
        assertString(id, `anchorExerciseIds[${i}]`, MAX_ID_LEN)
      );
    }
    if ("why" in command) {
      // minLen 0: an empty `why` is legitimate (the field is optional in the
      // UI and the reducer defaults it to ""). assertString's 4th parameter
      // is a LENGTH, not a boolean — passing `true` would silently take the
      // default floor of 1 and reject it.
      out.why = assertString(command.why, "why", MAX_BLOCK_WHY_LEN, 0);
    }
  },

  // Blk2 — end the block and hand the prescription back to the standing
  // focus. No payload: WHICH block and WHAT to restore are both read from
  // state (`trainingBlock.goalBefore`), which is the entire inverse.
  releaseTrainingBlock(command, out) {
    assertKeys(command, "releaseTrainingBlock", ["kind", "commandId"], []);
    void out;
  },

  endTrainingBlockKeepingFocus(command, out) {
    assertKeys(
      command,
      "endTrainingBlockKeepingFocus",
      ["kind", "commandId"],
      []
    );
    void out;
  },

  setProgramSettings(command, out) {
    assertKeys(command, "setProgramSettings", ["kind", "commandId", "settings"], []);
    // The plan's whole settings, as the app merges them. Every one is
    // required since Compat1 (19 December 2026): only an app from before
    // Lift18 sent no unit, and only one from before Lift4 (6) sent the
    // retired `microloading`, which is now refused as an unknown field.
    assertKeys(
      command.settings,
      "settings",
      ["autoProgression", "smallPlates", "loadUnit"],
      []
    );
    out.settings = {
      autoProgression: assertBoolean(
        command.settings.autoProgression,
        "settings.autoProgression"
      ),
      smallPlates: assertBoolean(
        command.settings.smallPlates,
        "settings.smallPlates"
      ),
      // Lift18: the kit the plan's loads round to, the engine's copy of
      // the profile's liftingWeightUnit.
      loadUnit: assertEnum(
        command.settings.loadUnit,
        "settings.loadUnit",
        LOAD_UNITS
      ),
    };
  },

  setProgramGoalMirror(command, out) {
    assertKeys(command, "setProgramGoalMirror", ["kind", "commandId", "goal"], []);
    out.goal = assertEnum(command.goal, "goal", PROGRAM_GOALS);
  },

  setManualRunCompletion(command, out) {
    assertKeys(
      command,
      "setManualRunCompletion",
      ["kind", "commandId", "runDayId", "completed"],
      ["savedRunId", "ranAll"]
    );
    out.runDayId = assertString(command.runDayId, "runDayId", MAX_ID_LEN);
    out.completed = assertBoolean(command.completed, "completed");
    // Eng2 call 2: the saved run the person counted for this planned run
    // ("Count Monday's run for this"). Only with a mark.
    if (command.savedRunId !== undefined) {
      out.savedRunId = assertString(command.savedRunId, "savedRunId", MAX_ID_LEN);
      if (!out.completed) invalidCommand("savedRunId comes only with a mark.");
    }
    // "Did you run all of it?", asked as a run-walk session is marked done.
    // A mark that counts a saved run has none: that run has its own answer.
    if (command.ranAll !== undefined) {
      out.ranAll = assertEnum(command.ranAll, "ranAll", RAN_ALL_ANSWERS);
      if (!out.completed || out.savedRunId)
        invalidCommand("ranAll comes only with a mark of its own.");
    }
  },

  transitionRunDay(command, out) {
    assertKeys(command, "transitionRunDay", ["kind", "commandId", "runDayId", "to"], []);
    out.runDayId = assertString(command.runDayId, "runDayId", MAX_ID_LEN);
    // The two USER-initiated run-day transitions: skip a planned run, and
    // restore a skipped / race_no_show one (SESSION-RESTORE-01 — a skip is a
    // reversible decision). Every other transition is engine- or
    // server-driven and stays out of the client's reach; which of these two
    // is legal from the CURRENT status is still the transition table's call,
    // not this enum's.
    out.to = assertEnum(command.to, "to", new Set(["skipped", "planned"]));
  },

  // RUN-RESCHEDULE-01. Only "which run" and "which day" cross the wire — the
  // date, the move markers and the clash flag are all DERIVED server-side, so
  // a client cannot place a run outside its own week, which is the one thing
  // the feature is defined not to do.
  moveRunDay(command, out) {
    assertKeys(
      command,
      "moveRunDay",
      ["kind", "commandId", "runDayId", "targetDayIndex"],
      ["expected", "timeZone", "swapWithId"]
    );
    out.runDayId = assertString(command.runDayId, "runDayId", MAX_ID_LEN);
    out.targetDayIndex = assertBoundedInt(
      command.targetDayIndex,
      "targetDayIndex",
      0,
      6
    );
    // D4: the run on that day, which the person agreed to swap with. Named
    // rather than inferred: a run that has since moved there is not theirs
    // to have agreed to.
    if (command.swapWithId !== undefined) {
      out.swapWithId = assertString(
        command.swapWithId,
        "swapWithId",
        MAX_ID_LEN
      );
    }
    validateTimeZone(command, out);
    if (command.expected !== undefined) {
      assertKeys(command.expected, "expected", ["sourceSignature", "todayKey", "completionEvidence"], []);
      const todayKey = assertString(command.expected.todayKey, "expected.todayKey", 10, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(todayKey) || !Number.isFinite(Date.parse(todayKey)) || new Date(todayKey).toISOString().slice(0, 10) !== todayKey) {
        invalidCommand("expected.todayKey must be a calendar date.");
      }
      out.expected = {
        sourceSignature: assertString(command.expected.sourceSignature, "expected.sourceSignature", MAX_SIGNATURE_LEN),
        todayKey,
        completionEvidence: assertString(command.expected.completionEvidence, "expected.completionEvidence", 64000),
      };
    }
  },

  // D4 — Sunday's long run on the Monday after, and back. The two days are
  // the server's to work out, so only the run's id crosses, with what the
  // week gives up for it (`runSwaps`, as an easier week's).
  carryRunToMonday(command, out) {
    assertKeys(
      command,
      "carryRunToMonday",
      ["kind", "commandId", "runDayId"],
      ["timeZone", "runSwaps", "movesLifts"]
    );
    out.runDayId = assertString(command.runDayId, "runDayId", MAX_ID_LEN);
    validateMovesLifts(command, out);
    if (command.runSwaps !== undefined)
      out.runSwaps = assertRunSwaps(command.runSwaps, "carryRunToMonday");
    validateTimeZone(command, out);
  },

  undoCarriedRun(command, out) {
    assertKeys(
      command,
      "undoCarriedRun",
      ["kind", "commandId", "runDayId"],
      ["timeZone", "movesLifts"]
    );
    out.runDayId = assertString(command.runDayId, "runDayId", MAX_ID_LEN);
    validateMovesLifts(command, out);
    validateTimeZone(command, out);
  },

  overrideRunDay(command, out) {
    assertKeys(
      command,
      "overrideRunDay",
      ["kind", "commandId", "runDayId", "templateId"],
      []
    );
    out.runDayId = assertString(command.runDayId, "runDayId", MAX_ID_LEN);
    out.templateId = assertString(command.templateId, "templateId", MAX_ID_LEN);
  },

  // PROGRAM-DELOAD-01 — week-level commands. No day signature: the deload
  // applies to (or reverts across) the WHOLE active week, so the only
  // precondition is the week cursor itself. The reducer enforces the
  // semantic guards (not-already-deloaded / snapshot-present).
  applyDeloadWeek(command, out) {
    assertKeys(
      command,
      "applyDeloadWeek",
      ["kind", "commandId", "expectedWeekNumber", "expectedWeekKey"],
      ["runSwaps"]
    );
    out.expectedWeekNumber = assertBoundedInt(
      command.expectedWeekNumber,
      "expectedWeekNumber",
      1,
      MAX_WEEK_NUMBER
    );
    validateExpectedWeekKey(command, out);
    // The run half of the deload, computed client-side.
    //
    // OPTIONAL on purpose: a lift-only user has no runs to send.
    //
    // The client computes it because the ladders live in RUN_TEMPLATES,
    // which this side CANNOT import — `raceTemplateIds.js` says so in as
    // many words, and mirroring a 28-entry template catalogue here to
    // avoid one payload field would be the drift this repo punishes most.
    // The same division already governs `overrideRunDay`, which likewise
    // takes a client-supplied templateId this side cannot check against a
    // catalogue. What the server DOES enforce is everything that matters
    // for integrity: the day exists, it is editable, and it is not a race.
    if ("runSwaps" in command) {
      out.runSwaps = assertRunSwaps(command.runSwaps, "applyDeloadWeek");
    }
  },

  revertDeloadWeek(command, out) {
    assertKeys(
      command,
      "revertDeloadWeek",
      ["kind", "commandId", "expectedWeekNumber", "expectedWeekKey"],
      []
    );
    out.expectedWeekNumber = assertBoundedInt(
      command.expectedWeekNumber,
      "expectedWeekNumber",
      1,
      MAX_WEEK_NUMBER
    );
    validateExpectedWeekKey(command, out);
  },

  // RUN-EASE-01 — the easier week, as ONE command.
  //
  // It was N sequential `overrideRunDay` calls, which had no atomicity (a
  // half-eased week was a reachable state) and, worse, no route back: that
  // reducer overwrites `templateId` as well as `userOverride`, so once the
  // swaps landed nothing on the day remembered what it had been. The only
  // record lived in a React array, and died with the 8-second toast holding
  // it.
  //
  // `runSwaps` is REQUIRED here, unlike on applyDeloadWeek where a lift-only
  // plan legitimately sends none. An easier week with no swaps is not a
  // weaker version of the command, it is a no-op that would still write a
  // snapshot and light up an Undo affordance for a week nothing happened
  // to — so the reducer refuses an empty array outright.
  applyEaseWeek(command, out) {
    assertKeys(
      command,
      "applyEaseWeek",
      [
        "kind",
        "commandId",
        "expectedWeekNumber",
        "expectedWeekKey",
        "runSwaps",
      ],
      []
    );
    out.expectedWeekNumber = assertBoundedInt(
      command.expectedWeekNumber,
      "expectedWeekNumber",
      1,
      MAX_WEEK_NUMBER
    );
    validateExpectedWeekKey(command, out);
    out.runSwaps = assertRunSwaps(command.runSwaps, "applyEaseWeek");
    if (out.runSwaps.length === 0) {
      invalidCommand("applyEaseWeek.runSwaps must not be empty.");
    }
  },

  revertEaseWeek(command, out) {
    assertKeys(
      command,
      "revertEaseWeek",
      ["kind", "commandId", "expectedWeekNumber", "expectedWeekKey"],
      []
    );
    out.expectedWeekNumber = assertBoundedInt(
      command.expectedWeekNumber,
      "expectedWeekNumber",
      1,
      MAX_WEEK_NUMBER
    );
    validateExpectedWeekKey(command, out);
  },

  // D1: "My week is crowded". The client works out which runs the week
  // keeps (the templates it ranks them by live in RUN_TEMPLATES, which this
  // side cannot read) and names the ones that come out. One command for the
  // week, as the easier week's is, so a half-cut week can't be reached.
  applyCrowdedWeek(command, out) {
    assertKeys(
      command,
      "applyCrowdedWeek",
      [
        "kind",
        "commandId",
        "expectedWeekNumber",
        "expectedWeekKey",
        "runDayIds",
      ],
      []
    );
    out.expectedWeekNumber = assertBoundedInt(
      command.expectedWeekNumber,
      "expectedWeekNumber",
      1,
      MAX_WEEK_NUMBER
    );
    validateExpectedWeekKey(command, out);
    if (
      !Array.isArray(command.runDayIds) ||
      command.runDayIds.length === 0 ||
      command.runDayIds.length > MAX_DELOAD_RUN_SWAPS
    ) {
      invalidCommand("runDayIds must name the runs that come out.");
    }
    out.runDayIds = command.runDayIds.map((id, i) =>
      assertString(id, `runDayIds[${i}]`, MAX_ID_LEN)
    );
  },

  revertCrowdedWeek(command, out) {
    assertKeys(
      command,
      "revertCrowdedWeek",
      ["kind", "commandId", "expectedWeekNumber", "expectedWeekKey"],
      []
    );
    out.expectedWeekNumber = assertBoundedInt(
      command.expectedWeekNumber,
      "expectedWeekNumber",
      1,
      MAX_WEEK_NUMBER
    );
    validateExpectedWeekKey(command, out);
  },
};

/** Whether the lifts may move with a carried run, there or back: only the
 *  phone knows of a session open on it. Which move is the server's
 *  (`carriedRun.js`). */
function validateMovesLifts(command, out) {
  if (command.movesLifts === undefined) return;
  if (typeof command.movesLifts !== "boolean")
    invalidCommand(`${command.kind}.movesLifts must be a boolean.`);
  out.movesLifts = command.movesLifts;
}

/** The device's IANA zone when a move was asked for. The profile's is saved
 *  once a session, so it is stale for anyone who has travelled. */
function validateTimeZone(command, out) {
  if (command.timeZone === undefined) return;
  out.timeZone = assertString(command.timeZone, "timeZone", 64);
  if (!isTimeZone(out.timeZone)) {
    invalidCommand("timeZone must be an IANA time zone.");
  }
}

/**
 * Shape-check a client-computed run-swap list.
 *
 * Shared by the deload and easier-week commands because the payload is the
 * same question in both: which scheduled day becomes which template. The
 * client computes it in both cases for the same reason — the ladders and
 * the template catalogue live in `RUN_TEMPLATES`, which this side CANNOT
 * import (`raceTemplateIds.js` says so in as many words), and mirroring a
 * 28-entry catalogue here to avoid one payload field would be exactly the
 * drift this repo punishes most. The same division already governs
 * `overrideRunDay`.
 *
 * So this validates SHAPE only. Everything that matters for integrity — the
 * day exists, it is editable, it is not a race — is enforced by
 * `applyDeloadRunSwaps` against real state.
 */
function assertRunSwaps(value, kind) {
  if (!Array.isArray(value)) {
    invalidCommand(`${kind}.runSwaps must be an array.`);
  }
  if (value.length > MAX_DELOAD_RUN_SWAPS) {
    invalidCommand(`${kind}.runSwaps has too many entries.`);
  }
  return value.map((swap, i) => {
    const label = `runSwaps[${i}]`;
    if (!isPlainObject(swap)) invalidCommand(`${label} must be an object.`);
    assertKeys(swap, label, ["runDayId", "templateId"], []);
    return {
      runDayId: assertString(swap.runDayId, `${label}.runDayId`, MAX_ID_LEN),
      templateId: assertString(
        swap.templateId,
        `${label}.templateId`,
        MAX_ID_LEN
      ),
    };
  });
}

/**
 * Validate a client-supplied programme command. Returns a fresh, minimal
 * command object containing only modelled fields — never the caller's object.
 * Throws ProgramCommandError on any deviation.
 *
 * @param {unknown} command
 * @returns {object} validated command
 */
function assertClientProgramCommand(command) {
  if (!isPlainObject(command)) {
    invalidCommand("A programme command object is required.");
  }
  if (typeof command.kind !== "string") {
    invalidCommand("Command kind is required.");
  }
  if (PRIVATE_SERVER_KINDS.has(command.kind)) {
    invalidCommand(`"${command.kind}" is not a client command.`);
  }
  if (!CLIENT_COMMAND_KIND_SET.has(command.kind)) {
    invalidCommand(`Unsupported programme command "${command.kind}".`);
  }

  const commandId = assertCommandId(command.commandId);
  const out = { kind: command.kind, commandId };
  KIND_VALIDATORS[command.kind](command, out);
  return out;
}

/**
 * Build the durable idempotency receipt written alongside state in the same
 * transaction. Holds only kind + timestamps — never the command payload.
 *
 * @param {{ command: { kind: string }, now: number }} args
 */
function makeCommandReceipt({ command, now }) {
  if (!command || typeof command.kind !== "string") {
    invalidCommand("A receipt requires a command with a kind.");
  }
  if (typeof now !== "number" || !Number.isFinite(now)) {
    invalidCommand("A receipt requires a finite timestamp.");
  }
  return {
    kind: command.kind,
    appliedAt: now,
    cleanupAfter: now + PROGRAM_COMMAND_RECEIPT_RETENTION_MS,
  };
}

// ===========================================================================
// Reducer (packet 18, PR2)
// ===========================================================================
//
// The pure, deterministic core the (future) applyProgramCommand callable runs
// inside its Firestore transaction: `applyProgramCommand({ state, profile,
// command, now }) -> { state, effects }`. It reads transaction-current state,
// applies exactly one validated command, and returns the next state — so two
// concurrent commands, each retried against the LATEST committed state, both
// survive instead of the last client snapshot winning.
//
// DETERMINISM. `normalizeForReducer` applies only value defaults + a deep-safe
// per-slice immutable update — it NEVER invents `instanceId`s. Per the packet,
// `ensureProgramState` persists exercise identities before any identity command
// runs, so the reducer resolves commands against EXISTING ids and rejects
// `failed-precondition` when a targeted id is absent. Regenerating ids here
// would make the same command produce a different document on each retry.
//
// MIRRORS. The run-day transition table + status helpers below mirror the
// client (`programTypes.ts` LEGAL_TRANSITIONS / `scheduledRunStatus.ts`). They
// are pinned in lockstep by a parity test
// (src/features/program/__tests__/programCommands.cross.test.ts) that imports
// both copies and asserts they agree — the sanctioned mitigation for the
// tested-copy-vs-running-copy rule.

// Mirror of programTypes.ts LEGAL_TRANSITIONS (run-day status machine).
const LEGAL_RUN_TRANSITIONS = Object.freeze({
  planned: ["skipped", "race_no_show"],
  race_no_show: ["planned"],
  skipped: ["planned"],
  completed_exact: [],
  completed_modified: [],
  completed_late: [],
});

function transitionStatus(from, to) {
  const allowed = LEGAL_RUN_TRANSITIONS[from];
  return Array.isArray(allowed) && allowed.includes(to);
}

// Mirror of scheduledRunStatus.ts getScheduledRunStatus (legacy-completed-aware).
function getScheduledRunStatus(rd) {
  if (rd && rd.status) return rd.status;
  return rd && rd.completed ? "completed_exact" : "planned";
}

// Mirror of scheduledRunStatus.ts isNotThisWeek (D1): a run the person took
// out of a crowded week, which is not one they missed or skipped on the day.
function isNotThisWeek(rd) {
  return (
    getScheduledRunStatus(rd) === "skipped" && rd.skipReason === "crowded"
  );
}

/** A run day back on the plan, without the reason it was skipped for:
 *  deleted, never `undefined`, which the Admin SDK refuses to write. */
function plannedAgain(rd) {
  const { skipReason: _reason, ...rest } = rd;
  return { ...rest, status: "planned", completed: false };
}

// Mirror of scheduledRunStatus.ts isScheduledRunEditable — only planned edits.
function isScheduledRunEditable(status) {
  return status === "planned";
}

/**
 * RUN-RACE-GUARD-01 — mirror of `isScheduledRaceRunDay` (workoutTemplates.ts).
 *
 * This arrived WITH the run-day migration, not before it: both client writers
 * being migrated here (`markManualComplete`, `overrideRunDay`) carried this
 * guard and the reducers did not, so the boundary would have been strictly
 * weaker than the writer it replaced. The whole point of the boundary is that
 * the server is the authority, and an authority missing a rule its callers
 * enforce is the tested-copy-vs-running-copy defect in its purest form.
 *
 * What it protects: a race's identity is immutable. Swapping a race's template
 * to an easy run, or manually ticking it complete, ERASES the race — the slot
 * stops being a race and the recovery/no-show machinery downstream never sees
 * one. A race completes exactly one way: a logged run reconciled by
 * `raceDayCompletion`.
 *
 * `type === "race"` is the load-bearing half; the template-id check is the
 * back-stop for legacy slots written before `type` existed. Deliberately NOT
 * `templateId === "race"` — that literal is the bug PR #1775 fixed, and
 * `raceTemplateIds.js` exists so no server module has to re-learn it.
 */
function isRaceRunDay(rd) {
  if (!rd || typeof rd !== "object") return false;
  return rd.type === "race" || isRaceTemplateId(rd.templateId);
}

function failedPrecondition(message) {
  throw new ProgramCommandError(message, "failed-precondition");
}

/**
 * The instanceId a pre-packet-18 row (stored without one) is given, from its
 * position. MIRRORED by the client (`legacyInstanceId` in programTypes.ts,
 * pinned by programCommands.cross.test.ts).
 *
 * Why deterministic, and why both sides: the client used to synthesise a
 * RANDOM UUID for a missing id on every load, while this reducer signed the
 * stored row as `undefined`. Until the client's write-back persisted that
 * UUID (and on every cache-first paint and refetch before it did), the two
 * signatures could never match and EVERY command on that day failed its
 * precondition with "This workout changed since you started" — the owner's
 * "some things don't work" (2026-09-02). Same formula on both sides ⇒ a
 * legacy day signs identically everywhere; whichever side writes first
 * persists the id and it is stable from then on. Deterministic ⇒ a retried
 * command re-derives the same id, so the per-slice update stays pure.
 */
function legacyInstanceId(dayIndex, exerciseIndex, exerciseId) {
  return `legacy-d${dayIndex}-${exerciseIndex}-${exerciseId || "unknown"}`;
}

// Deterministic normalize: default settings/weekHistory + skipped flag, and
// the positional legacy instanceId for rows stored without one. Mirrors the
// NON-identity parts of client normalizeProgramState; deliberately does NOT
// run normalizeExercise (no movementCategory synthesis, no field rebuild).
function normalizeForReducer(state) {
  if (!isPlainObject(state)) {
    failedPrecondition("Your programme is not ready. Refresh and try again.");
  }
  const workouts = Array.isArray(state.workouts) ? state.workouts : [];
  return {
    ...state,
    settings: isPlainObject(state.settings)
      ? state.settings
      : { autoProgression: true, smallPlates: false },
    weekHistory: Array.isArray(state.weekHistory) ? state.weekHistory : [],
    workouts: workouts.map((day, d) => ({
      ...day,
      skipped: day.skipped ?? false,
      ...(Array.isArray(day.exercises)
        ? {
            exercises: day.exercises.map((ex, i) =>
              isPlainObject(ex) && ex.instanceId == null
                ? { ...ex, instanceId: legacyInstanceId(d, i, ex.exerciseId) }
                : ex
            ),
          }
        : {}),
    })),
  };
}

// Signature contract shared with the client precondition: dayName joined with
// each exercise instanceId by "|". A rollover that shifts which day an index
// points at changes the signature, so a stale offline command is rejected.
function workoutDaySignature(day) {
  const exercises = day && Array.isArray(day.exercises) ? day.exercises : [];
  return [day && day.dayName, ...exercises.map((ex) => ex && ex.instanceId)].join(
    "|"
  );
}

// Enforce the WorkoutDayPrecondition against transaction-current state BEFORE
// any mutation. Current week + server-recomputed day signature must match.
function requireWorkoutDay(state, command) {
  if (state.weekNumber !== command.expectedWeekNumber) {
    failedPrecondition(
      "Your training week changed since you started. Refresh and try again."
    );
  }
  const day = state.workouts[command.dayIndex];
  if (!day) {
    failedPrecondition("That workout day is no longer available.");
  }
  if (workoutDaySignature(day) !== command.expectedDaySignature) {
    failedPrecondition(
      "This workout changed since you started. Refresh and try again."
    );
  }
  return day;
}

function mapWorkoutDay(state, dayIndex, updater) {
  return {
    ...state,
    workouts: state.workouts.map((day, i) =>
      i === dayIndex ? updater(day) : day
    ),
  };
}

function findRunDayIndex(state, runDayId) {
  const runDays = Array.isArray(state.runDays) ? state.runDays : [];
  return runDays.findIndex((rd) => rd && rd.id === runDayId);
}

function mapRunDay(state, index, updater) {
  return {
    ...state,
    runDays: state.runDays.map((rd, i) => (i === index ? updater(rd) : rd)),
  };
}

// --- individual command transforms -----------------------------------------

function skipWorkoutDay(state, command) {
  requireWorkoutDay(state, command);
  return mapWorkoutDay(state, command.dayIndex, (day) => ({
    ...day,
    skipped: true,
  }));
}

function restoreWorkoutDay(state, command) {
  const day = requireWorkoutDay(state, command);
  // Never reopen a finished session. This is a real guard, not an
  // idempotency case: the client refuses it too, and a completed day that
  // came back as plannable would double-count on every downstream consumer
  // that reads `completed`.
  if (day.completed) {
    failedPrecondition("A completed session can't be restored.");
  }
  // Not skipped: nothing to reverse. Idempotent no-op rather than a
  // rejection, so a replayed or duplicated restore is harmless — the same
  // call setManualRunCompletion makes for an absent map key.
  if (!day.skipped) return state;
  return mapWorkoutDay(state, command.dayIndex, (d) => ({
    ...d,
    skipped: false,
  }));
}

/**
 * Exit the post-race recovery window early (Run9 PR-C).
 *
 * ── Why this one was worth migrating ─────────────────────────────────────
 *
 * The client did `Promise.all([updateProfile(exit), saveProgram(next)])` —
 * two INDEPENDENT writes to two documents. Either can land without the other,
 * and when that happens `profile.runMode` disagrees with
 * `programState.runPlan.phase`: a user stuck showing the recovery hero with a
 * freeform plan underneath, or the reverse. The client comment right above it
 * says the patch "always co-writes the materialized runMode so the invariant
 * can't be violated here" — true of the VALUE it computed, and not true of
 * the two writes it then issued separately.
 *
 * Inside the transaction both halves commit together or neither does. This is
 * the "persist every mirrored and derived field in the same write" rule, and
 * the migration fixes a live instance of it rather than relocating one.
 *
 * The exit decision is server-derived end to end: `resolveRecoveryExit` reads
 * the transaction-current profile and runPlan, so a client that believes it
 * still has a race cannot talk the server into preserving one.
 */
function skipRecoveryEarly(state, profile, now) {
  const runPlan = isPlainObject(state.runPlan) ? state.runPlan : null;
  if (!runPlan || runPlan.phase !== "recovery") {
    failedPrecondition("You are not in a recovery window.");
  }
  const currentRaceGoal = (profile && profile.raceGoal) || null;
  const completedRaceGoal = runPlan.raceGoal || currentRaceGoal || null;
  const exit = resolveRecoveryExit({ currentRaceGoal, completedRaceGoal });

  // Eng3 call 3 (L1): a goal with no race date chosen during the recovery
  // waits on it, and keeps its plan when it ends early. Only the recovery's
  // window goes; the goal starts at its opening the Monday after
  // (`recoveryRace` marks it not begun, `rollingAfterRecovery.ts`).
  if (runPlan.mode === "rolling") {
    const {
      phase: _waitedPhase,
      recoveryEndDate: _waitedEnd,
      ...waitingPlan
    } = runPlan;
    return { state: { ...state, runPlan: waitingPlan }, profile: exit };
  }

  if (exit.runMode === "freeform") {
    // The race is done and no successor exists. Drop the plan wholesale —
    // `runPlan` is DELETED rather than set undefined (Firestore rejects
    // undefined), matching every other clear in this reducer.
    // A pause said of it goes too, and leaves the days it held (D2).
    const { runPlan: _dropped, ...withoutPlan } = state;
    const runsOff = offRecorded(state, todayFor(profile, now));
    return {
      state: { ...withoutPlan, runDays: [], ...(runsOff ? { runsOff } : {}) },
      profile: exit,
    };
  }

  // Back-to-back: a newer future race was set during the window, so stay in
  // race_prep and clear only the recovery markers. The race-plan path
  // rebuilds runDays for the new race; nothing is regenerated here.
  const {
    phase: _phase,
    recoveryEndDate: _recoveryEndDate,
    ...nextRunPlan
  } = runPlan;
  return { state: { ...state, runPlan: nextRunPlan }, profile: exit };
}

function setNextWorkout(state, command) {
  requireWorkoutDay(state, command);
  return { ...state, nextWorkoutOverride: command.dayIndex };
}

const holdsCalfRaise = (state) =>
  (state.workouts || []).some((day) =>
    (day.exercises || []).some(
      (ex) => ex && String(ex.exerciseId).endsWith("calf-raise")
    )
  );

/**
 * A change the person made to the plan's lifts, with what it says about its
 * calf raise written on it: the last one removed or swapped out for good is
 * remembered, so days built again leave it out, and one put back clears that.
 * MIRROR of `withCalfRaiseChoice` in src/features/program/calfRaise.ts,
 * pinned by programCommands.cross.test.
 */
function withCalfRaiseChoice(before, after) {
  if (holdsCalfRaise(after)) {
    const { calfRaiseOut: _back, ...rest } = after;
    return rest;
  }
  return holdsCalfRaise(before) ? { ...after, calfRaiseOut: true } : after;
}

function removeExercise(state, command, now) {
  const day = requireWorkoutDay(state, command);
  const idx = day.exercises.findIndex(
    (ex) => ex && ex.instanceId === command.exerciseInstanceId
  );
  if (idx === -1) {
    failedPrecondition("That exercise is no longer in this workout.");
  }
  const next = mapWorkoutDay(state, command.dayIndex, (d) => ({
    ...d,
    exercises: d.exercises.filter((_, i) => i !== idx),
  }));
  // SOFT delete (P6). The exercise is stashed verbatim — history, load,
  // prescription — so `restoreExercise` can put back exactly what was there.
  //
  // This is what unblocked migrating the remove that offers an undo. The
  // client's undo re-inserted the whole object; the boundary's `addExercises`
  // rebuilds from the catalog and can restore neither the logged history nor
  // the calibrated load, so a hard delete would have made undo lossy. And
  // migrating the remove while leaving its undo a direct write would have kept
  // exactly the mixed-mode clobbering the boundary exists to remove.
  //
  // ONE slot, overwritten by the next removal — the shape the v8 evaluation
  // argues for over an immutable version store: "a single-slot lastEngineChange
  // + one-tap undo". A history of removals is a different feature and nobody
  // asked for it.
  return {
    ...next,
    lastRemovedExercise: {
      dayIndex: command.dayIndex,
      index: idx,
      exercise: day.exercises[idx],
      removedAt: now,
    },
  };
}

/**
 * How long an undo stays offerable. The affordance is a transient toast, so
 * seconds is the real window; a day is generous headroom for a command that
 * was queued offline and replayed later. Past it, restoring an exercise the
 * user has long forgotten removing would be a surprise rather than an undo.
 */
const RESTORE_WINDOW_MS = 24 * 60 * 60 * 1000;

function restoreExercise(state, command, now) {
  const slot = state.lastRemovedExercise;
  if (!slot || !slot.exercise) {
    failedPrecondition("There is nothing to restore.");
  }
  if (typeof slot.removedAt !== "number" || now - slot.removedAt > RESTORE_WINDOW_MS) {
    failedPrecondition("That removal is too old to undo.");
  }
  if (slot.dayIndex !== command.dayIndex) {
    failedPrecondition("That removal was from a different workout.");
  }
  const day = requireWorkoutDay(state, command);
  // Already back — a replayed restore whose receipt was lost, or a manual
  // re-add. Idempotent rather than a duplicate row.
  if (day.exercises.some((ex) => ex && ex.instanceId === slot.exercise.instanceId)) {
    const { lastRemovedExercise: _drop, ...rest } = state;
    return rest;
  }
  const next = mapWorkoutDay(state, command.dayIndex, (d) => {
    const exercises = d.exercises.slice();
    // Clamp: the day may have shrunk since. Same rule the client's undo used.
    exercises.splice(Math.min(slot.index, exercises.length), 0, slot.exercise);
    return { ...d, exercises };
  });
  const { lastRemovedExercise: _used, ...rest } = next;
  return rest;
}

function updateExercise(state, command) {
  const day = requireWorkoutDay(state, command);
  const idx = day.exercises.findIndex(
    (ex) => ex && ex.instanceId === command.exerciseInstanceId
  );
  if (idx === -1) {
    failedPrecondition("That exercise is no longer in this workout.");
  }
  // patch is already bounded to { sets?, reps?, weight? } by the validator.
  // A weight the person sets is the lift's own: the one it would have gone
  // back to after a lighter week, or climbed back to after a race or a break,
  // goes, or the next week put it over theirs.
  const own = (ex) => {
    if (command.patch.weight === undefined) return ex;
    const { preDeloadWeight: _stash, lowered: _climb, ...rest } = ex;
    return rest;
  };
  return mapWorkoutDay(state, command.dayIndex, (d) => ({
    ...d,
    exercises: d.exercises.map((ex, i) =>
      i === idx ? { ...own(ex), ...command.patch } : ex
    ),
  }));
}

function reorderExercises(state, command) {
  const day = requireWorkoutDay(state, command);
  const current = day.exercises;
  const target = command.orderedInstanceIds; // already unique (validator)
  const byId = new Map(
    current.map((ex) => [ex && ex.instanceId, ex]).filter(([id]) => id != null)
  );
  if (target.length !== current.length || byId.size !== current.length) {
    // length mismatch, or a duplicate/absent instanceId in current state
    failedPrecondition(
      "This workout changed since you started. Refresh and try again."
    );
  }
  for (const id of target) {
    if (!byId.has(id)) {
      failedPrecondition(
        "This workout changed since you started. Refresh and try again."
      );
    }
  }
  const reordered = target.map((id) => byId.get(id));
  return mapWorkoutDay(state, command.dayIndex, (d) => ({
    ...d,
    exercises: reordered,
  }));
}

function setManualRunCompletion(state, command, now) {
  const idx = findRunDayIndex(state, command.runDayId);
  if (idx === -1) {
    failedPrecondition("That scheduled run is no longer available.");
  }
  const map = isPlainObject(state.manualCompletions)
    ? state.manualCompletions
    : {};

  if (command.completed) {
    // RUN-RACE-GUARD-01. Only on the mark path: UNMARKING a race is the
    // repair for a slot that was ticked before this guard existed, so
    // refusing that too would strand exactly the documents the guard is
    // meant to protect.
    if (isRaceRunDay(state.runDays[idx])) {
      failedPrecondition(
        "A race completes by logging the run, not by marking it done."
      );
    }
    let next = state;
    // Two-step reversal: a skipped slot returns to planned first (Q2 P20),
    // gated by the same legal-transition table.
    if (getScheduledRunStatus(state.runDays[idx]) === "skipped") {
      if (!transitionStatus("skipped", "planned")) {
        failedPrecondition("That run can't be marked complete.");
      }
      next = mapRunDay(state, idx, plannedAgain);
    }
    return {
      ...next,
      manualCompletions: {
        ...map,
        [command.runDayId]: {
          completedAt: now,
          ...(command.savedRunId ? { savedRunId: command.savedRunId } : {}),
          ...(command.ranAll ? { ranAll: command.ranAll } : {}),
        },
      },
    };
  }

  // Unmark: drop the map key if present; an absent key is an idempotent no-op.
  if (!(command.runDayId in map)) {
    return state;
  }
  const nextMap = { ...map };
  delete nextMap[command.runDayId];
  return { ...state, manualCompletions: nextMap };
}

function transitionRunDay(state, command) {
  const idx = findRunDayIndex(state, command.runDayId);
  if (idx === -1) {
    failedPrecondition("That scheduled run is no longer available.");
  }
  const from = getScheduledRunStatus(state.runDays[idx]);
  if (!transitionStatus(from, command.to)) {
    failedPrecondition(
      command.to === "planned"
        ? "That run can't be restored from its current state."
        : "That run can't be skipped from its current state."
    );
  }
  // `completed` is a legacy mirror of `status`, and the migration's rule is
  // "status wins — after this step the two can't disagree". Both transitions
  // this command permits land on a non-completed status, so writing the
  // mirror keeps the invariant enforced AT THE WRITE rather than relying on
  // read-time repair. For `skipped` it is a no-op (the only legal `from` is
  // `planned`); for `planned` it is the restore path's explicit reset, and
  // matches what `setManualRunCompletion` already does on its own
  // skipped → planned step. Restoring takes the reason a crowded week gave
  // the run with it (D1).
  return mapRunDay(state, idx, (rd) =>
    command.to === "planned"
      ? plannedAgain(rd)
      : { ...rd, status: command.to, completed: false }
  );
}

/**
 * Blk2 — start a training block (the transform lives in represcribe.js).
 *
 * The block's DERIVED state is computed here, not accepted: its id,
 * `goalBefore`, `weeklyLiftTarget` and `createdAt` all come from
 * server-read state plus the transaction's `now`, so a client cannot claim
 * a `goalBefore` that was never its focus.
 */
function startTrainingBlock(state, profile, command, now) {
  if (isPlainObject(state.trainingBlock)) {
    failedPrecondition("You already have an active training block.");
  }
  const workouts = Array.isArray(state.workouts) ? state.workouts : [];
  // A run-only athlete has no prescription for a block to own.
  if (workouts.length === 0) {
    failedPrecondition("There is no lift week for a block to own.");
  }
  const goalBefore =
    (profile && profile.primaryGoal) || state.primaryGoal || "general";

  const block = {
    id: makeBlockId(command.startDate, now),
    owned: true,
    focus: command.focus,
    pace: command.pace,
    durationWeeks: command.durationWeeks,
    startDate: command.startDate,
    goalBefore,
    weeklyLiftTarget: workouts.length,
    anchorExerciseIds: (command.anchorExerciseIds || []).slice(0, 3),
    why: command.why || "",
    createdAt: now,
    schemaVersion: 1,
  };

  return {
    ...state,
    primaryGoal: command.focus,
    // A block with the focus the week is already prescribed for changes
    // nothing (Lift4), as its consequence line says. Re-deriving would put
    // every climbing rep target back to its base and clear the miss counts
    // for no change of focus. The focus read here is the one Train passes
    // the block card as `currentFocus`, so the line and the week agree.
    workouts:
      command.focus === (state.primaryGoal || "general")
        ? workouts
        : represcribeWorkouts(
            workouts,
            command.focus,
            toExperience(profile && profile.experience),
            loadUnitOf(state),
            smallPlatesOf(state)
          ),
    trainingBlock: block,
  };
}

/**
 * Blk2 — end the block and hand the prescription back to the standing focus.
 *
 * Applying the SAME transform with `goalBefore` IS the inverse, which is why
 * there is no per-slot snapshot: a slot added, removed or swapped mid-block
 * needs no special case. Loads are deliberately NOT rewound — by release the
 * progression engine has been climbing from the stepped-down weight for
 * weeks, so the current load is the truth, and `scaleLoadForReps` re-applies
 * only if the restored target is HIGHER.
 */
function releaseTrainingBlock(state, profile, command) {
  void command;
  const block = state.trainingBlock;
  if (!isPlainObject(block)) {
    failedPrecondition("There is no active training block.");
  }
  const workouts = Array.isArray(state.workouts) ? state.workouts : [];
  const { trainingBlock: _released, ...withoutBlock } = state;
  return {
    ...withoutBlock,
    primaryGoal: block.goalBefore,
    // A legacy block adopted at deploy never represcribed anything, so
    // releasing it must not retroactively rewrite a prescription it never
    // owned. Nor does a block whose focus was the one it hands back to: as
    // at the start, the same focus changes nothing.
    workouts:
      block.owned && block.goalBefore !== (state.primaryGoal || block.focus)
        ? represcribeWorkouts(
            workouts,
            block.goalBefore,
            toExperience(profile && profile.experience),
            loadUnitOf(state),
            smallPlatesOf(state)
          )
        : workouts,
  };
}

function moveRunDay(state, profile, command, now) {
  const idx = findRunDayIndex(state, command.runDayId);
  if (idx === -1) {
    failedPrecondition("That scheduled run is no longer available.");
  }
  const target = state.runDays[idx];

  // Guards mirror overrideRunDay's, and for the same reason: a race's date IS
  // the event (RUN-RACE-GUARD-01), and only a planned slot moves.
  if (isRaceRunDay(target)) {
    failedPrecondition("A race can't be moved. Its date is the event.");
  }
  if (!isScheduledRunEditable(getScheduledRunStatus(target)) || target.completed === true || state.manualCompletions?.[command.runDayId]) {
    failedPrecondition("That run can no longer be moved.");
  }
  if (command.expected && command.expected.sourceSignature !== runMoveSourceSignature(target)) {
    failedPrecondition("Your plan changed. Review the latest week.");
  }
  // Sunday's long run on Monday stays there or goes back (D4).
  if (target.carried) {
    failedPrecondition("Sunday's long run can only be done on Monday.");
  }
  const today = runMoveToday(command, profile, now);
  if (target.dayIndex === command.targetDayIndex) {
    return state; // no-op: already there
  }
  const patch = computeRunMove(
    target,
    command.targetDayIndex,
    (profile && profile.weekSchedule) || []
  );
  if (!patch) {
    failedPrecondition("That day isn't part of this run's week.");
  }
  if (patch.date < today) {
    failedPrecondition("That date has passed. Review the latest week.");
  }
  const weekDates = new Set(Array.from({ length: 7 }, (_, day) => dateForDay(target.weekKey, day)));
  const raceDate = state.runDays.filter(rd => rd && isRaceRunDay(rd) && weekDates.has(rd.date))
    .map(rd => rd.date).sort()[0];
  if (raceDate && patch.date > raceDate) {
    failedPrecondition("A run can't be moved after this week's race.");
  }
  // Occupancy is a date claim. Carried rows from another week can share a
  // weekday without occupying the requested destination.
  const other = state.runDays.find((rd, i) => i !== idx && rd && (
    rd.date ? rd.date === patch.date :
      (!rd.weekKey || rd.weekKey === target.weekKey) && rd.dayIndex === command.targetDayIndex
  ));
  if (other ? !command.swapWithId || other.id !== command.swapWithId : !!command.swapWithId) {
    failedPrecondition(
      other
        ? "There is already a run on that day."
        : "Your plan changed. Review the latest week."
    );
  }
  // D4: the two change places. One still to do has to land on a day that
  // hasn't passed; one off the week only has to leave this one.
  if (other) {
    const status = getScheduledRunStatus(other);
    if (
      isRaceRunDay(other) ||
      other.carried ||
      (status !== "planned" && status !== "skipped") ||
      state.manualCompletions?.[other.id] ||
      (status === "planned" && !(target.date >= today))
    ) {
      failedPrecondition("Those two runs can't be swapped.");
    }
  }

  const runDays = runDaysAfterMove(
    state.runDays,
    target,
    command.targetDayIndex,
    (profile && profile.weekSchedule) || [],
    other
  );
  if (!runDays) {
    failedPrecondition("That day isn't part of this run's week.");
  }
  return { ...state, runDays };
}

/** D4 — Sunday's long run on the Monday after, or back on its Sunday. */
function changeCarriedRun(state, profile, command, now) {
  const today = runMoveToday(command, profile, now);
  const weekSchedule = (profile && profile.weekSchedule) || [];
  const next =
    command.kind === "carryRunToMonday"
      ? carriedToMonday(
          state,
          command.runDayId,
          today,
          weekSchedule,
          command.runSwaps,
          command.movesLifts
        )
      : carryUndone(
          state,
          command.runDayId,
          today,
          weekSchedule,
          command.movesLifts
        );
  if (!next) {
    failedPrecondition("Your plan changed. Review the latest week.");
  }
  return next;
}

function overrideRunDay(state, command) {
  const idx = findRunDayIndex(state, command.runDayId);
  if (idx === -1) {
    failedPrecondition("That scheduled run is no longer available.");
  }
  // RUN-RACE-GUARD-01: an override is precisely the erasure this guards —
  // swap the race for an easy run, complete it as an ordinary run, and the
  // race is gone. Checked BEFORE the editability gate so a planned race
  // reports the real reason rather than passing the weaker test.
  if (isRaceRunDay(state.runDays[idx])) {
    failedPrecondition("A race can't be swapped for another session.");
  }
  if (isRaceTemplateId(command.templateId)) {
    failedPrecondition("A run can't be changed to a race template.");
  }
  if (!isSwappableRunTemplateId(command.templateId)) {
    invalidCommand(`Unknown run template "${command.templateId}".`);
  }
  if (!isScheduledRunEditable(getScheduledRunStatus(state.runDays[idx]))) {
    failedPrecondition("That run can no longer be changed.");
  }
  return mapRunDay(state, idx, (rd) => ({
    ...rd,
    templateId: command.templateId,
    userOverride: command.templateId,
  }));
}

// ---------------------------------------------------------------------------
// PROGRAM-DELOAD-01 — user-invoked deload week (apply / revert).
//
// applyDeloadWeek eases the WHOLE active week via the mirrored transform
// (`deloadEngine.js`: half the working sets, rounded up, at the same
// weights and reps), sets currentPhase "deload" and clears acute fatigue —
// exactly what the automatic lighter week (client advanceWeek) does.
// Semantic idempotency: a week already in "deload" phase rejects, so a
// second Apply (new commandId) can never halve the sets twice. The
// pre-deload state is stashed in `deloadSnapshot` for the undo path.
//
// revertDeloadWeek restores the stash — valid only while the snapshot is
// this week's: taken in the lift week the plan is in (`reductionWeek.js`),
// so a stale snapshot from a previous week is inert, and the client's
// rollover drops it. The snapshot restore rewinds the in-programState
// workouts wholesale; saved workout RECORDS (users/{uid}/workouts) are
// never touched.
// ---------------------------------------------------------------------------

/**
 * The week cursor: the week number the client planned against, and the
 * calendar week (`weekKeyOf`: the lift week for a lighter week, the run week
 * for an easier one). The number alone let a lighter week queued offline
 * land on the next calendar week after a week with no lift trained, which
 * holds the number (M31c). A plan stored with no week key to compare is held
 * to the number, as before.
 */
function requireWeekCursor(state, command, weekKeyOf) {
  const key = weekKeyOf(state);
  if (
    state.weekNumber !== command.expectedWeekNumber ||
    (typeof key === "string" && key !== command.expectedWeekKey)
  ) {
    failedPrecondition(
      "Your training week changed since you started. Refresh and try again."
    );
  }
}

/**
 * Apply the run half: each swap steps one scheduled run down a rung.
 *
 * Writes `templateId` AND `userOverride` together, matching what
 * `overrideRunDay` already does — the pair is how a swapped day reads as
 * swapped everywhere downstream, and splitting them here would make a
 * deloaded day render differently from a hand-swapped one.
 *
 * Because that overwrites `templateId`, the ORIGINAL is not recoverable
 * from the day itself. The runDays snapshot taken by the caller is the
 * only route back, which is why it is unconditional there.
 *
 * Refusals are silent-by-skip rather than throwing: a deload is a
 * week-level action and one stale day should not cost the user the whole
 * thing. The two guards mirror `overrideRunDay`'s exactly — a race can
 * never be swapped, and a day that is no longer editable is a fact
 * rather than a prescription.
 */
function applyDeloadRunSwaps(state, runSwaps) {
  if (!Array.isArray(runSwaps) || runSwaps.length === 0) return state.runDays;
  if (!Array.isArray(state.runDays)) return state.runDays;
  const byId = new Map(runSwaps.map((s) => [s.runDayId, s.templateId]));
  return state.runDays.map((rd) => {
    if (!isPlainObject(rd)) return rd;
    const key = rd.id != null ? String(rd.id) : String(rd.dayIndex);
    const templateId = byId.get(key);
    if (templateId === undefined) return rd;
    if (isRaceRunDay(rd)) return rd;
    if (!isSwappableRunTemplateId(templateId)) return rd;
    if (!isScheduledRunEditable(getScheduledRunStatus(rd))) return rd;
    return { ...rd, templateId, userOverride: templateId };
  });
}

function applyDeloadWeekCommand(state, profile, command, now) {
  requireWeekCursor(state, command, deloadWeekKey);
  if (state.currentPhase === "deload") {
    failedPrecondition("This week is already a deload week.");
  }
  // Never two in a row (Lift4 (9)): the week last trained, as the client's
  // rollover archived it, says whether it was a lighter one (client
  // `lighterWeekAllowed`).
  const history = Array.isArray(state.weekHistory) ? state.weekHistory : [];
  const last = history[history.length - 1];
  if (isPlainObject(last) && last.lighter === true) {
    failedPrecondition("The last week you trained was a lighter week.");
  }
  // One at a time (Lift4 (11)): the first week back after a break has its
  // own set fewer, so it can't be a lighter week too. The client's
  // `firstWeekBack` reads the same two weeks.
  if (
    isPlainObject(state.easingBack) &&
    typeof state.easingBack.weeksLeft === "number" &&
    state.easingBack.weeksLeft >= EASING_BACK_WEEKS
  ) {
    failedPrecondition("This is your first week back.");
  }
  // Ill, the lifts wait and the runs are off (client `liftsWait`).
  const { pause } = isPlainObject(state.runPlan) ? state.runPlan : {};
  if (isPlainObject(pause) && pause.kind === "ill") {
    failedPrecondition("Your training is waiting until you're better.");
  }
  const hasRunDays = Array.isArray(state.runDays);
  return {
    ...state,
    deloadSnapshot: {
      // The week it was taken in, which its Undo is held to
      // (`reductionWeek.js`).
      ...snapshotWeek(deloadWeekKey(state), state.weekNumber),
      workouts: state.workouts,
      // The run half's only route back. `applyDeloadRunSwaps` overwrites
      // `templateId` as well as `userOverride`, so nothing on the day
      // remembers what it was — including a swap the ATHLETE made before
      // the deload, which undo must restore rather than clear.
      //
      // Stored unconditionally, even for a lift-only user: a snapshot
      // that exists only sometimes is a second shape for revert to
      // branch on, and `runDays` is ~1 KB beside the workouts array this
      // object already carries (ceiling is 900 KB). A plan stored with no
      // `runDays` at all snapshots [] rather than undefined, which the Admin
      // SDK refuses to write (the whole deload failed for such a plan).
      runDays: hasRunDays ? state.runDays : [],
      currentPhase: state.currentPhase,
      // No `fatigueScore` (App1 Q24): nothing reads it. A stored plan's own
      // copy rides along in `...state` and the sanitiser deletes it before
      // the write; nothing here may hold `undefined`, which the Admin SDK
      // refuses.
      appliedAt: now,
    },
    // Written only for a plan that has runs: `applyDeloadRunSwaps` passes a
    // missing array through as undefined.
    ...(hasRunDays
      ? { runDays: applyDeloadRunSwaps(state, command.runSwaps) }
      : {}),
    // One recipe for everyone (Lift4 (9)), from the plan's own sets, so
    // the next week's reset restores it whatever the snapshot's state.
    workouts: applyDeloadToWorkouts(state.workouts),
    currentPhase: "deload",
  };
}

/**
 * Are the two reductions stacked with `kind` on the OUTSIDE?
 *
 * A deload and an easier week each snapshot `runDays` as it stood when
 * they were applied, so the pair only unwinds correctly in reverse order
 * of application. Undo the inner one first and the outer snapshot is left
 * pointing at a week that no longer exists — reverting it afterwards
 * silently re-applies the reduction the athlete just removed.
 *
 * That is not hypothetical. The first version of this guard hard-coded
 * "the deload is always outer" (`currentPhase === "deload"`), which is
 * true only when the deload came first. Applied in the other order —
 * deload, then still-not-right, then ease — it REFUSED the correct LIFO
 * undo and forced the athlete down the broken path: undoing the deload
 * restored the original runs, and undoing the ease then put the deloaded
 * ones back. Both reductions removed, still deloaded.
 *
 * `appliedAt` is on both snapshots already, so the real ordering is
 * available and neither has to be assumed outer. Equal timestamps (same
 * millisecond) fall through as "not blocked": indistinguishable, and
 * refusing both undos would be worse than allowing either.
 *
 * Both are scoped to THIS week, each by its own week (`reductionWeek.js`)
 * — a snapshot stranded by a rollover is inert and must not gate anything.
 */
function mostRecentReductionIs(state, kind) {
  const ease = state.easeSnapshot;
  const deload = state.deloadSnapshot;
  if (!isPlainObject(ease) || !isPlainObject(deload)) return false;
  if (!easeIsThisWeeks(state) || !deloadIsThisWeeks(state)) {
    return false;
  }
  if (typeof ease.appliedAt !== "number" || typeof deload.appliedAt !== "number") {
    return false;
  }
  return kind === "deload"
    ? deload.appliedAt > ease.appliedAt
    : ease.appliedAt > deload.appliedAt;
}

function revertDeloadWeekCommand(state, command) {
  requireWeekCursor(state, command, deloadWeekKey);
  const snap = state.deloadSnapshot;
  if (!deloadIsThisWeeks(state) || !Array.isArray(snap.workouts)) {
    failedPrecondition("There is no deload to undo for this week.");
  }
  // The other half of the ordering rule. This side had NO guard at all,
  // which is why the broken sequence was reachable: with the ease applied
  // more recently, reverting the deload here was allowed and destroyed the
  // week the ease snapshot described.
  if (mostRecentReductionIs(state, "ease")) {
    failedPrecondition("Undo the easier week first, then the deload week.");
  }
  // tx.set replaces the whole doc, so omitting the key deletes it.
  // A snapshot from before App1 Q24 also holds `fatigueScore`; it is not
  // read, and goes with the snapshot below. Reading it would write
  // `undefined` for a snapshot that has none, which the Admin SDK refuses.
  const next = {
    ...state,
    workouts: snap.workouts,
    currentPhase: snap.currentPhase,
  };
  // Undo means undo. Restoring sets while leaving the runs stepped down
  // would tell the user they were back to normal while a third of their
  // week stayed reduced — worse than offering no undo, because they stop
  // looking. Guarded on presence so a snapshot written before the run
  // half shipped still reverts its lift side cleanly instead of wiping
  // runDays to undefined.
  // A plan that had no runDays when it was deloaded snapshots [], and gets
  // none back: undo leaves the document's shape as it found it.
  if (
    Array.isArray(snap.runDays) &&
    (Array.isArray(state.runDays) || snap.runDays.length > 0)
  ) {
    next.runDays = restoreRunDays(state.runDays, snap.runDays);
  }
  delete next.deloadSnapshot;
  return next;
}

// ---------------------------------------------------------------------------
// RUN-EASE-01 — the easier week (apply / revert).
//
// Same swap mechanism as the deload's run half, deliberately: both answer
// "step these scheduled days down to these templates", and `applyDeloadRunSwaps`
// is the one place that knows how (skip races, skip days that are no longer
// editable, write templateId and userOverride together).
//
// What differs is the snapshot's LIFETIME, and it is the whole reason this
// pair exists. `runDays` are regenerated wholesale at every week rollover
// (useProgram's auto-rollover: `advanced.runDays = r.runDays`), so an easier
// week is already self-limiting — next Monday the plan returns at full
// prescription whatever the athlete does. A snapshot scoped to the run
// week it was taken in (`reductionWeek.js`) therefore expires at exactly
// the moment the thing it could restore stops existing. There is no
// per-day `preEase…` stash and there should not be one: that is the shape
// `preDeloadWeight` needs because lift weights DO carry forward and a cut
// must be explicitly given back.
// ---------------------------------------------------------------------------

/**
 * Put the week back WITHOUT overwriting days the athlete has since acted on.
 *
 * `applyDeloadRunSwaps` already refuses to touch a day that is no longer
 * editable — a completed run, a skipped one, a race no-show. The restore
 * did not, and rewrote `runDays` wholesale from the snapshot, so the two
 * halves of the same feature used opposite rules:
 *
 *   apply on a skipped day  ->  left alone            (correct)
 *   undo after a skip       ->  skipped becomes planned   (the skip erased)
 *
 * That matters more since the ease undo became durable: it is available
 * all week, so there is real time in which the athlete skips or runs one
 * of the eased sessions before changing their mind about the rest. The
 * evidence handoff puts "completion truth" among the things that stay the
 * default through a change, and a skip is a decision of the same kind.
 *
 * Editability is the only signal used, deliberately. A day the athlete
 * hand-swapped while it was still planned is NOT distinguishable from one
 * the reduction swapped — both carry `userOverride` — so that case keeps
 * the existing behaviour (the undo wins) rather than being guessed at.
 *
 * A run taken out of a crowded week (D1) gets its own session back and
 * stays out of the week: "Put them back" returns the run, and it has to be
 * the plan's. And the undo gives back sessions, never a status: a run that
 * was out of the week when it was eased, and is on it again now, stays on.
 */
function restoreRunDays(current, snapshot) {
  if (!Array.isArray(current)) return snapshot;
  const key = (rd) => (rd.id != null ? String(rd.id) : String(rd.dayIndex));
  const was = new Map(
    snapshot.filter(isPlainObject).map((rd) => [key(rd), rd])
  );
  return current.map((rd) => {
    if (!isPlainObject(rd)) return rd;
    const before = was.get(key(rd));
    if (before === undefined) return rd;
    if (isNotThisWeek(rd)) {
      return {
        ...before,
        status: "skipped",
        completed: false,
        skipReason: "crowded",
      };
    }
    // The athlete has moved this day on since. Their decision outranks the
    // undo, exactly as it outranks the apply.
    if (!isScheduledRunEditable(getScheduledRunStatus(rd))) return rd;
    return isNotThisWeek(before) ? plannedAgain(before) : before;
  });
}

function applyEaseWeekCommand(state, command, now) {
  requireWeekCursor(state, command, easeWeekKey);
  // Semantic idempotency, mirroring applyDeloadWeek's already-deloaded
  // guard. Without it a second Apply (new commandId, so the receipt dedupe
  // does not catch it) would step the same runs down a SECOND rung and
  // overwrite the snapshot with the once-eased state — leaving the athlete
  // two rungs down and able to undo only one of them.
  //
  // Scoped to THIS run week, not to mere presence: a snapshot left behind
  // by a previous week is inert (revert's own guard refuses it), and
  // treating it as "already eased" would lock the athlete out of easing the
  // week they are actually in. It is overwritten below. By the run week,
  // not the lift week's number: a week with no lift held the number, so
  // after a quiet week this still refused, and a run-only plan, whose
  // number never moves, could never ease again.
  if (easeIsThisWeeks(state)) {
    failedPrecondition("You've already made this week easier.");
  }
  // A user with no run plan at all (lift-only, or freeform — where runDays
  // is []) has nothing to ease. Checked before the swap so the crash path
  // is a refusal: applyDeloadRunSwaps passes a non-array straight through,
  // and the identity scan below would throw on it.
  if (!Array.isArray(state.runDays) || state.runDays.length === 0) {
    failedPrecondition("There are no scheduled runs this week.");
  }
  const runDays = applyDeloadRunSwaps(state, command.runSwaps);
  // Did anything actually change? Not a reference check on the array —
  // `applyDeloadRunSwaps` maps, so it returns a fresh array even when it
  // refused every swap. It returns the ORIGINAL element object for a day it
  // left alone and a fresh one for a day it rewrote, so per-element identity
  // is the precise signal.
  //
  // The case is reachable: a client planning against a cached week can send
  // swaps for days that have since been completed, skipped or turned into a
  // race. Writing a snapshot then would light up an Undo for a week nothing
  // happened to.
  if (!runDays.some((rd, i) => rd !== state.runDays[i])) {
    failedPrecondition("None of those runs can be changed now.");
  }
  return {
    ...state,
    runDays,
    easeSnapshot: {
      // The run week it was taken in, which its Undo and the refusal above
      // are held to.
      ...snapshotWeek(easeWeekKey(state), state.weekNumber),
      // The only route back — see applyDeloadRunSwaps' note. Includes any
      // swap the ATHLETE made before easing, which undo must restore rather
      // than clear.
      runDays: state.runDays,
      appliedAt: now,
    },
  };
}

function revertEaseWeekCommand(state, command) {
  requireWeekCursor(state, command, easeWeekKey);
  const snap = state.easeSnapshot;
  if (!easeIsThisWeeks(state) || !Array.isArray(snap.runDays)) {
    failedPrecondition("There is no easier week to undo.");
  }
  if (mostRecentReductionIs(state, "deload")) {
    failedPrecondition("Undo the deload week first, then the easier week.");
  }
  const next = { ...state, runDays: restoreRunDays(state.runDays, snap.runDays) };
  // tx.set replaces the whole doc, so omitting the key deletes it.
  delete next.easeSnapshot;
  return next;
}

// ---------------------------------------------------------------------------
// D1 — a crowded week (apply / revert).
//
// The runs that don't fit are skipped with `skipReason: "crowded"`, and the
// weekly check leaves them out of what the week planned (`fellBehindWeek.js`).
// No snapshot, unlike the easier week: a skip changes the run's status and
// nothing else, so its day, a move and a swap are still on it, and Undo is
// the status back. The run rollover replaces the run days, so the cut ends
// with its week.
// ---------------------------------------------------------------------------

function applyCrowdedWeekCommand(state, command) {
  requireWeekCursor(state, command, easeWeekKey);
  if (!Array.isArray(state.runDays) || state.runDays.length === 0) {
    failedPrecondition("There are no scheduled runs this week.");
  }
  // Race week is already cut, and its runs are there for the race.
  if (state.runDays.some(isRaceRunDay)) {
    failedPrecondition("Race week stays as it is planned.");
  }
  const out = new Set(command.runDayIds);
  // A run done by hand, or skipped since the phone last read the plan, is a
  // fact: it is left alone and the rest of the cut stands.
  const done = isPlainObject(state.manualCompletions)
    ? state.manualCompletions
    : {};
  const runDays = state.runDays.map((rd) =>
    isPlainObject(rd) &&
    out.has(rd.id) &&
    !(rd.id in done) &&
    transitionStatus(getScheduledRunStatus(rd), "skipped")
      ? { ...rd, status: "skipped", completed: false, skipReason: "crowded" }
      : rd
  );
  if (!runDays.some((rd, i) => rd !== state.runDays[i])) {
    failedPrecondition("None of those runs can be changed now.");
  }
  return { ...state, runDays };
}

function revertCrowdedWeekCommand(state, command) {
  requireWeekCursor(state, command, easeWeekKey);
  const runDays = Array.isArray(state.runDays) ? state.runDays : [];
  if (!runDays.some((rd) => isPlainObject(rd) && isNotThisWeek(rd))) {
    failedPrecondition("There are no runs to put back this week.");
  }
  return {
    ...state,
    runDays: runDays.map((rd) =>
      isPlainObject(rd) && isNotThisWeek(rd) ? plannedAgain(rd) : rd
    ),
  };
}

// Build the exercise catalog lookup + validation for add/replace. Rejects an
// unknown id as invalid-argument (the id comes from the catalog picker; an
// unknown one is a malformed/forged command, not stale state).
function resolveCatalogExercise(exerciseId, label) {
  if (!isCatalogExerciseId(exerciseId)) {
    invalidCommand(`Unknown ${label} exercise "${exerciseId}".`);
  }
  return getExerciseName(exerciseId);
}

function addExercises(state, command, profile) {
  const day = requireWorkoutDay(state, command);
  // Deterministic instance ids derived from the commandId — a retry with the
  // same commandId produces the same ids (and is short-circuited by the receipt
  // anyway), so the reducer stays pure.
  const built = command.exercises.map((input, i) => {
    const repUnit = repUnitForExerciseId(input.exerciseId);
    return buildProgramExercise({
      name: resolveCatalogExercise(input.exerciseId, "added"),
      exerciseId: input.exerciseId,
      instanceId: `cmd-${command.commandId}-${i}`,
      // Match the client add default (3×10×0) when a field is omitted.
      sets: input.sets ?? 3,
      reps: input.reps ?? (repUnit === "seconds" ? 30 : 10),
      weight: input.weight ?? 0,
      ...(repUnit !== undefined ? { repUnit } : {}),
    });
  });

  const exercises = day.exercises.slice();
  const at =
    command.insertAt == null
      ? exercises.length
      : Math.min(command.insertAt, exercises.length);
  exercises.splice(at, 0, ...built);

  // Lift5: an added lift takes its role's numbers, unless the command
  // brought its own.
  const added = mapWorkoutDay(state, command.dayIndex, (d) => ({
    ...d,
    exercises,
  }));
  return {
    ...added,
    workouts: command.exercises.reduce(
      (workouts, input, i) =>
        input.sets === undefined && input.reps === undefined
          ? withRoleNumbers(
              workouts,
              command.dayIndex,
              built[i].instanceId,
              planGoal(state),
              toExperience(profile && profile.experience),
              undefined,
              loadUnitOf(state),
              smallPlatesOf(state)
            )
          : workouts,
      added.workouts
    ),
  };
}

/** The focus the plan's lifts are set for (a block's while one runs). */
function planGoal(state) {
  return state.primaryGoal || "general";
}

/** The plan's own weight behind a replacement's lighter one, as the slot held
 *  it: climbed back to after a race or a break, or stashed for the week a
 *  lighter one ends in. Mirrors standInLoads.ts, which works the two out. */
function planWeightBehind(old, command, reps) {
  const plan = command.replacementPlanWeight;
  if (plan === undefined || !(plan > (command.replacementWeight ?? 0))) {
    return {};
  }
  const lowering = old.lowered;
  const resting =
    isPlainObject(lowering) &&
    lowering.exerciseId === old.exerciseId &&
    lowering.unit === "kg" &&
    lowering.rested;
  return resting
    ? {
        lowered: {
          ...loweredTo(lowering, plan),
          exerciseId: command.replacementExerciseId,
          target: reps,
        },
      }
    : { preDeloadWeight: plan };
}

function replaceExercise(state, command, profile) {
  const day = requireWorkoutDay(state, command);
  const idx = day.exercises.findIndex(
    (ex) => ex && ex.instanceId === command.oldInstanceId
  );
  if (idx === -1) {
    failedPrecondition("That exercise is no longer in this workout.");
  }
  const name = resolveCatalogExercise(
    command.replacementExerciseId,
    "replacement"
  );
  const old = day.exercises[idx];
  const replacementRepUnit = repUnitForExerciseId(
    command.replacementExerciseId
  );
  const unitChanged =
    (old.repUnit === "seconds") !== (replacementRepUnit === "seconds");
  const replacementReps = unitChanged
    ? replacementRepUnit === "seconds"
      ? 30
      : 10
    : old.reps;
  /* Mirror the client replaceExercise's identity/unit boundary: carry the
     role-level prescription, re-infer the category, mint a new instance, and
     reset a reps↔seconds transition.

     ── Why the LOAD arrives from the client ─────────────────────────────
     This reducer used to hard-code `weight: 0`, because it has no profile
     calibration context. That was safe and it was also a regression waiting
     to happen: the client seeds the replacement from
     `weightAfterExerciseSwap(old, newId, loadContextFrom(profile))`, so
     routing the swap through this boundary would have silently downgraded
     every replacement to uncalibrated — undoing load-seeding work done
     elsewhere in this arc.

     Two ways to fix it. Mirror `startingLoads.ts` here (it would be the 15th
     TS↔JS mirror, and it carries the variation bank's loadFactor table plus
     the per-category seed table — data actively edited twice in this arc
     alone, so a high-drift mirror by construction). Or accept the calibrated
     number as a bounded scalar. This takes the second.

     That is consistent with the boundary's stance rather than an exception to
     it. What the validator refuses is a client-supplied EXERCISE OBJECT — the
     name, the category, the identity — because those must be derived from the
     catalog server-side, and they still are. A bounded non-negative number is
     the same shape as the weight already accepted on
     `updateExercise.patch`. The failure mode if a client sends a silly value
     is a bad starting weight in that user's own programme, which the
     progression engine corrects within a session or two — the module that
     computes it says exactly that about erring light.

     `?? 0` keeps the old behaviour for a caller that omits it, so nothing
     that does not opt in changes. */
  const replacement = buildProgramExercise({
    name,
    exerciseId: command.replacementExerciseId,
    instanceId: `cmd-${command.commandId}`,
    sets: old.sets,
    reps: replacementReps,
    // NOT the old exercise's load — carrying kilograms across an arbitrary
    // catalog replacement is unsafe (bench → front squat, deadlift → glute
    // bridge). This is the calibrated seed for the TARGET movement, or 0 when
    // the caller did not supply one.
    weight: command.replacementWeight ?? 0,
    ...planWeightBehind(old, command, replacementReps),
    baseReps: unitChanged ? replacementReps : old.baseReps,
    progressionType: old.progressionType,
    ...(!unitChanged && old.repRangeMax !== undefined
      ? { repRangeMax: old.repRangeMax }
      : {}),
    ...(replacementRepUnit !== undefined
      ? { repUnit: replacementRepUnit }
      : {}),
    ...(old.baseSets !== undefined ? { baseSets: old.baseSets } : {}),
    ...(old.restSeconds !== undefined ? { restSeconds: old.restSeconds } : {}),
    ...(old.isAccessory !== undefined ? { isAccessory: old.isAccessory } : {}),
  });

  const replaced = mapWorkoutDay(state, command.dayIndex, (d) => ({
    ...d,
    exercises: d.exercises.map((ex, i) => (i === idx ? replacement : ex)),
  }));
  // Lift5: within a role the slot's numbers stay, the person's own among
  // them (still enforcing the 3-set cap, easy-bodyweight 8-rep floor and the
  // lowering-only pull-up's own reps); across one the replacement takes its role's, no more sets
  // than the slot had.
  if (exerciseRole(old) === exerciseRole(replacement)) {
    const three = stopsAtThreeSets(replacement.exerciseId);
    const sets = three
      ? Math.min(replacement.sets, 3)
      : replacement.sets;
    const baseSets =
      replacement.baseSets !== undefined && three
        ? Math.min(replacement.baseSets, 3)
        : replacement.baseSets;
    if (replacement.exerciseId === LOWERING_ONLY_ID) {
      // Its own few reps, whatever the slot asked.
      const lowering = {
        ...replacement,
        sets,
        reps: LOWERING_ONLY_REPS.bottom,
        baseReps: LOWERING_ONLY_REPS.bottom,
        repRangeMax: LOWERING_ONLY_REPS.top,
        progressionType: "double",
        ...(baseSets !== undefined ? { baseSets } : {}),
      };
      return mapWorkoutDay(replaced, command.dayIndex, (d) => ({
        ...d,
        exercises: d.exercises.map((ex, i) => (i === idx ? lowering : ex)),
      }));
    }
    const liftToFloor =
      takesBodyweightFloor(replacement) &&
      replacement.reps < MIN_BODYWEIGHT_REPS;
    const repShift = liftToFloor ? MIN_BODYWEIGHT_REPS - replacement.reps : 0;
    const reps = liftToFloor ? MIN_BODYWEIGHT_REPS : replacement.reps;
    const baseReps = liftToFloor
      ? Math.max(
          replacement.baseReps !== undefined ? replacement.baseReps : reps,
          MIN_BODYWEIGHT_REPS
        )
      : replacement.baseReps;
    const repRangeMax =
      liftToFloor && replacement.repRangeMax !== undefined
        ? replacement.repRangeMax + repShift
        : replacement.repRangeMax;
    if (
      sets === replacement.sets &&
      baseSets === replacement.baseSets &&
      !liftToFloor
    ) {
      return replaced;
    }
    const floored = {
      ...replacement,
      sets,
      reps,
      ...(baseReps !== undefined ? { baseReps } : {}),
      ...(repRangeMax !== undefined ? { repRangeMax } : {}),
      ...(baseSets !== undefined ? { baseSets } : {}),
    };
    return mapWorkoutDay(replaced, command.dayIndex, (d) => ({
      ...d,
      exercises: d.exercises.map((ex, i) => (i === idx ? floored : ex)),
    }));
  }
  return {
    ...replaced,
    workouts: withRoleNumbers(
      replaced.workouts,
      command.dayIndex,
      replacement.instanceId,
      planGoal(state),
      toExperience(profile && profile.experience),
      old.sets,
      loadUnitOf(state),
      smallPlatesOf(state)
    ),
  };
}

function isTimeZone(value) {
  try {
    new Intl.DateTimeFormat("en-CA", { timeZone: value });
    return true;
  } catch (_e) {
    return false;
  }
}

/**
 * The day a run move is judged against: the person's today.
 *
 * Read in the zone the command carries, which is the device's. A command
 * from an older app carries none: a review it sent may be a day either side
 * of the saved zone's date, since that zone is saved once a session; and a
 * plain move is judged in the saved zone, or, with none saved, against the
 * earliest date anywhere, so a move onto the person's today is never
 * refused for a zone this server lacks.
 */
function runMoveToday(command, profile, now) {
  const savedZone =
    profile && isTimeZone(profile.timezone) && profile.timezone
      ? profile.timezone
      : null;
  if (command.expected) {
    const reference = localDateInZone(now, command.timeZone || savedZone || "UTC");
    const drift = Math.abs(
      Date.parse(command.expected.todayKey) - Date.parse(reference)
    ) / 86_400_000;
    if (command.timeZone ? drift !== 0 : drift > 1) {
      failedPrecondition("The day changed while this was open. Review the latest week.");
    }
    return command.expected.todayKey;
  }
  const zone = command.timeZone || savedZone;
  return zone ? localDateInZone(now, zone) : localDateInZone(now, "Etc/GMT+12");
}

// Local calendar date for the saved workout, in the user's timezone. The
// client uses localDateString() (device-local); the server has no device tz, so
// it formats `now` in profile.timezone (IANA), falling back to UTC when the
// timezone is absent/invalid. Deterministic given (now, timezone).
function localDateInZone(now, timezone) {
  const tz = typeof timezone === "string" && timezone ? timezone : "UTC";
  const opts = {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  };
  try {
    // en-CA renders as YYYY-MM-DD.
    return new Intl.DateTimeFormat("en-CA", { timeZone: tz, ...opts }).format(
      new Date(now)
    );
  } catch (_e) {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "UTC",
      ...opts,
    }).format(new Date(now));
  }
}

// completeWorkoutDay: marks the day complete + produces a server-derived
// workout record (effects.workout) reproducing packet 15's shape. Mirrors
// useProgram.completeWorkoutDay. The effect intentionally OMITS `createdAt` —
// the callable injects `admin.firestore.Timestamp.now()` at write time (the
// reducer stays pure). The callable writes it to
// users/{uid}/workouts/programme-<completionId> in the same transaction.
function completeWorkoutDayWithEffect(state, profile, command, now) {
  const day = requireWorkoutDay(state, command);

  // State: mark ONLY this day complete (force skipped:false); clear a matching
  // nextWorkoutOverride. Other days untouched.
  let nextState = mapWorkoutDay(state, command.dayIndex, (d) => ({
    ...d,
    completed: true,
    skipped: false,
    completedWorkoutId: `programme-${command.completion.completionId}`,
  }));
  if (nextState.nextWorkoutOverride === command.dayIndex) {
    nextState = { ...nextState };
    delete nextState.nextWorkoutOverride;
  }

  // Workout record — built from validated setLogs, falling back to planned
  // data per exercise (mirror of the client builder).
  const setLogs = command.completion.setLogs;
  const exercises = day.exercises.map((ex, exIndex) => {
    const logs = setLogs ? setLogs[exIndex] : undefined;
    const plannedWeight = ex.lastAttemptedWeight || ex.weight;
    const plannedReps =
      ex.lastPerformance && ex.lastPerformance.reps != null
        ? ex.lastPerformance.reps
        : ex.reps;
    // D2: shared projection, mirroring the client's. Was a third independent
    // copy of the same filter-then-renumber logic.
    const sets = logs
      ? projectWorkoutSets(logs, {
          sets: ex.sets,
          reps: ex.reps,
          weightKg: ex.weight,
        })
      : projectWorkoutSets(undefined, {
          sets: ex.sets,
          reps: plannedReps,
          weightKg: plannedWeight,
        });
    return {
      exerciseId: ex.exerciseId,
      exerciseName: ex.name,
      category: ex.movementCategory,
      ...(ex.repUnit !== undefined ? { repUnit: ex.repUnit } : {}),
      sets,
      caloriesBurned: 0,
    };
  });

  const tonnage = exercises.reduce(
    (t, ex) =>
      t +
      (ex.repUnit === "seconds"
        ? 0
        : ex.sets.reduce((s, set) => s + set.weightKg * set.reps, 0)),
    0
  );
  const completedSetCount = exercises.reduce((c, ex) => c + ex.sets.length, 0);
  const bodyweightKg = (profile && profile.weightKg) || 0;
  const durationMinutes =
    command.completion.durationMinutes && command.completion.durationMinutes > 0
      ? command.completion.durationMinutes
      : 0;
  const effectiveDurationMin =
    durationMinutes > 0 ? durationMinutes : completedSetCount * 3;
  const totalCalories = estimateLiftBurn({
    durationMinutes,
    tonnageKg: tonnage,
    bodyweightKg,
    completedSetCount,
  });

  const workout = {
    date: localDateInZone(now, profile && profile.timezone),
    exercises,
    totalCalories,
    /* The same field the client writer was missing until #2041 — every
       server consumer of a workout doc reads it (challenge total_volume,
       the hybrid score's kg term, lifetime lift volume). `tonnage` was
       already computed here, and spent only on the calorie estimate. This
       path is not yet reachable from any client, which is precisely why
       it needed fixing now: a mirror that silently disagrees with the
       live copy reintroduces the original bug the moment the boundary
       moves, and the failure would again be invisible. */
    totalVolume: tonnage,
    durationMinutes: effectiveDurationMin,
    notes: `${day.dayName} — Programme Week ${state.weekNumber}`,
    source: "programme",
    completionId: command.completion.completionId,
    ...(command.completion.sessionVariant !== undefined
      ? { sessionVariant: command.completion.sessionVariant }
      : {}),
  };

  return { state: nextState, effects: { workout } };
}

/**
 * Apply exactly one validated command to programme state. Pure + deterministic:
 * same (state, command, now) always yields the same result.
 *
 * @param {{ state: object, profile?: object, command: unknown, now: number }} args
 * @returns {{ state: object, effects: object }}
 */
function applyProgramCommand({ state, profile, command, now }) {
  if (typeof now !== "number" || !Number.isFinite(now)) {
    invalidCommand("A finite timestamp is required.");
  }
  const validated = assertClientProgramCommand(command);
  const current = normalizeForReducer(state);

  // completeWorkoutDay is the only command that produces an effect (the saved
  // workout record); handle it separately so the rest stay effect-free.
  if (validated.kind === "completeWorkoutDay") {
    const result = completeWorkoutDayWithEffect(
      current,
      profile || {},
      validated,
      now
    );
    return {
      state: { ...result.state, updatedAt: now },
      effects: result.effects,
    };
  }

  // skipRecoveryEarly is the second command with an effect (a profile patch),
  // and the only one that writes outside programState's own document. Handled
  // here for the same reason completeWorkoutDay is: the plain switch below
  // returns state alone.
  if (validated.kind === "skipRecoveryEarly") {
    const result = skipRecoveryEarly(current, profile || {}, now);
    return {
      state: { ...result.state, updatedAt: now },
      effects: { profile: result.profile },
    };
  }

  // endTrainingBlockKeepingFocus is the third (H22): keeping the focus IS
  // the outcome, so the block's focus becomes the person's own focus, on
  // the profile as well as the plan. A Lift plan save builds from the
  // profile's (`savedLiftPlan`), and with the old one left there the next
  // save, even a kit-only one, wrote the focus from before the block back.
  if (validated.kind === "endTrainingBlockKeepingFocus") {
    if (!isPlainObject(current.trainingBlock)) {
      failedPrecondition("There is no active training block.");
    }
    // Delete rather than set undefined, as with every other clear here.
    const { trainingBlock: block, ...withoutBlock } = current;
    // The block is stored state: only a focus the plan knows is copied.
    const focus = PRIMARY_GOAL_SET.has(block.focus) ? block.focus : null;
    return {
      state: {
        ...withoutBlock,
        ...(focus ? { primaryGoal: focus } : {}),
        updatedAt: now,
      },
      effects: focus ? { profile: { primaryGoal: focus } } : {},
    };
  }

  let next;
  switch (validated.kind) {
    case "skipWorkoutDay":
      next = skipWorkoutDay(current, validated);
      break;
    case "setNextWorkout":
      next = setNextWorkout(current, validated);
      break;
    case "removeExercise":
      next = withCalfRaiseChoice(
        current,
        removeExercise(current, validated, now)
      );
      break;
    case "restoreExercise":
      next = withCalfRaiseChoice(
        current,
        restoreExercise(current, validated, now)
      );
      break;
    case "updateExercise":
      next = updateExercise(current, validated);
      break;
    case "reorderExercises":
      next = reorderExercises(current, validated);
      break;
    case "addExercises":
      next = withCalfRaiseChoice(
        current,
        addExercises(current, validated, profile)
      );
      break;
    case "replaceExercise":
      next = withCalfRaiseChoice(
        current,
        replaceExercise(current, validated, profile)
      );
      break;
    case "restoreWorkoutDay":
      next = restoreWorkoutDay(current, validated);
      break;
    case "dismissFellBehindPrompt": {
      // Delete, never set undefined — Firestore rejects undefined, and every
      // reader treats an absent field as "no prompt". Absent already: no-op.
      const { pendingFellBehindPrompt: _dismissed, ...withoutPrompt } = current;
      next = withoutPrompt;
      break;
    }
    case "clearNextWorkout": {
      // Delete rather than set undefined: Firestore rejects undefined, and the
      // readers all treat an absent field as "follow programme order".
      const { nextWorkoutOverride: _cleared, ...withoutOverride } = current;
      next = withoutOverride;
      break;
    }
    case "setProgramSettings": {
      const settings = validated.settings;
      // Small plates put away take their step with them: the plan's
      // weights come down onto the plates left (engine audit, S13; the
      // app's copy is programSettings.ts withProgramSettings).
      const putAway =
        current.settings.smallPlates === true && !settings.smallPlates;
      next = {
        ...current,
        settings,
        ...(putAway
          ? {
              workouts: smallPlatesPutAway(current.workouts, settings.loadUnit),
            }
          : {}),
      };
      break;
    }
    case "setProgramGoalMirror":
      next = { ...current, goal: validated.goal };
      break;
    case "setManualRunCompletion":
      next = setManualRunCompletion(current, validated, now);
      break;
    case "transitionRunDay":
      next = transitionRunDay(current, validated);
      break;
    case "overrideRunDay":
      next = overrideRunDay(current, validated);
      break;
    case "moveRunDay":
      next = moveRunDay(current, profile || {}, validated, now);
      break;
    case "carryRunToMonday":
    case "undoCarriedRun":
      next = changeCarriedRun(current, profile || {}, validated, now);
      break;
    case "startTrainingBlock":
      next = startTrainingBlock(current, profile || {}, validated, now);
      break;
    case "releaseTrainingBlock":
      next = releaseTrainingBlock(current, profile || {}, validated);
      break;
    case "applyDeloadWeek":
      next = applyDeloadWeekCommand(current, profile || {}, validated, now);
      break;
    case "revertDeloadWeek":
      next = revertDeloadWeekCommand(current, validated);
      break;
    case "applyEaseWeek":
      next = applyEaseWeekCommand(current, validated, now);
      break;
    case "revertEaseWeek":
      next = revertEaseWeekCommand(current, validated);
      break;
    case "applyCrowdedWeek":
      next = applyCrowdedWeekCommand(current, validated);
      break;
    case "revertCrowdedWeek":
      next = revertCrowdedWeekCommand(current, validated);
      break;
    default:
      invalidCommand(`Unsupported programme command "${validated.kind}".`);
  }

  return { state: { ...next, updatedAt: now }, effects: {} };
}

/**
 * The profile fields a command may write beside the plan, in the same
 * transaction (`programCommandTransaction.js`). It lives here, in the pure
 * module, so the client's cross tests can read it without the Functions SDK.
 */
const PROFILE_EFFECT_KEYS = ["runMode", "raceGoal", "primaryGoal"];

module.exports = {
  PROFILE_EFFECT_KEYS,
  legacyInstanceId,
  normalizeForReducer,
  RESTORE_WINDOW_MS,
  assertClientProgramCommand,
  assertCommandId,
  applyProgramCommand,
  makeCommandReceipt,
  workoutDaySignature,
  transitionStatus,
  getScheduledRunStatus,
  isScheduledRunEditable,
  localDateInZone,
  isProgramCommandError,
  ProgramCommandError,
  PROGRAM_COMMAND_RECEIPT_RETENTION_MS,
  CLIENT_COMMAND_KINDS,
};

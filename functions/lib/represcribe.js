"use strict";

/**
 * Server mirror of the goal-prescription engine.
 *
 * ── What this is for ─────────────────────────────────────────────────────
 *
 * A training block re-derives a whole week's rep targets for a new focus.
 * `startTrainingBlock` applies that transform; `releaseTrainingBlock` applies
 * the SAME transform with `goalBefore`, which is why there is no per-slot
 * snapshot to restore. Both were the last writers holding a document write
 * for a reason the boundary could not dodge: the output is the entire
 * `workouts` array, and a client-supplied workouts array is exactly the
 * whole-document write the boundary exists to refuse (`replaceProgramme` is a
 * private server transition by construction). So the rule has to live here.
 *
 * ── What is mirrored, and from where ─────────────────────────────────────
 *
 *   GOAL_PROFILES, goalProfileFor, prescribedRepCeiling, assignDayRoles,
 *   dayRoleOf,
 *   repDeltaForRole, repFloorFor, repRangeMaxFor, rangedReps → programEngine.ts
 *   usesUndulation                                → experienceModel.ts
 *   scaleLoadForReps, represcribeWorkouts         → represcribe.ts
 *   withRoleNumbers                               → represcribe.ts
 *   makeBlockId                                   → trainingBlock.ts
 *
 * The reps themselves come from the role table (Lift4 (5)), whose server
 * copy is `roleTable.js` with its own cross-test; `toExperience` lives there
 * and is re-exported here for the command reducer. `GOAL_PROFILES` stays
 * for its goal list (`PRIMARY_GOALS`).
 *
 * `isBodyweightExerciseId` is NOT re-mirrored — it already exists here and is
 * already pinned by its own cross-test.
 *
 * `MAX_PRESCRIBED_REPS` is derived from `MAX_BODYWEIGHT_REPS` rather than
 * written as 20, exactly as the client derives it, and the cross-test holds
 * the ceiling it sets to the client's (`prescribedRepCeiling`). The client's comment is
 * the reason: "20 is not a new number — MAX_BODYWEIGHT_REPS is already the
 * point where the progression engine stops adding reps and tells the user to
 * add load." Two literals would let those drift apart silently.
 *
 * ── The one deliberate DIVERGENCE ────────────────────────────────────────
 *
 * `goalProfileFor` on the client is `GOAL_PROFILES[goal ?? "general"]`, which
 * returns `undefined` for a goal outside the union and then throws on the
 * first property read. That is fine there: `PrimaryGoal` is a compile-time
 * union and the value comes from typed state. It is NOT fine here. This
 * reducer reads `block.goalBefore` out of a stored document, which is
 * untrusted and may predate any given union member — and a throw inside the
 * transaction fails the whole command rather than degrading. So an unknown
 * goal falls back to `general`.
 *
 * The cross-test therefore pins equality across the real union and documents
 * this case rather than asserting it, which is the honest shape: a mirror
 * that silently hardened would be a mirror nobody could trust to be equal.
 *
 * TESTED-COPY RULE: pinned by
 * `src/features/program/__tests__/represcribe.cross.test.ts`.
 */

const { lighterOnTheKit, loweredTo } = require("./loadKit");
const { isBodyweightExerciseId } = require("./bodyweightExerciseIds");
const {
  LOWERING_ONLY_ID,
  LOWERING_ONLY_REPS,
  MIN_BODYWEIGHT_REPS,
  SIX_REP_FLOOR,
  hasSixRepFloor,
  takesBodyweightFloor,
  roleRepsFor,
  toExperience,
} = require("./roleTable");

/** Mirror of programEngine.ts MAX_BODYWEIGHT_REPS: where a bodyweight lift's
 *  climb stops and the plan asks for load. */
const MAX_BODYWEIGHT_REPS = 20;

/** Mirror of programEngine.ts GOAL_PROFILES. */
const GOAL_PROFILES = Object.freeze({
  strength: {
    mainReps: 5,
    mainRepsMax: 7,
    accessoryReps: 8,
    accessoryRepsMax: 12,
    volumeMultiplier: 0.9,
    mainProgression: "linear",
  },
  hypertrophy: {
    mainReps: 8,
    mainRepsMax: 12,
    accessoryReps: 12,
    accessoryRepsMax: 15,
    volumeMultiplier: 1.0,
    mainProgression: "double",
  },
  // Same mains as `general`. A deficit is a phase to preserve strength
  // through, not a reason to train light — Fleck & Kraemer p.179 ("intensity
  // maintained, volume and frequency reduced"), and strength is load-specific
  // (Schoenfeld 2017). See the client row for the full reasoning, including
  // what the evidence does NOT say. Must move with the client: this is the
  // copy that writes a training block's prescription.
  fat_loss: {
    mainReps: 8,
    mainRepsMax: 12,
    accessoryReps: 12,
    accessoryRepsMax: 15,
    volumeMultiplier: 1.0,
    mainProgression: "linear",
  },
  general: {
    mainReps: 8,
    mainRepsMax: 12,
    accessoryReps: 12,
    accessoryRepsMax: 15,
    volumeMultiplier: 1.0,
    mainProgression: "double",
  },
  // Heavy + brief. See the client row's comment for the evidence
  // (Llanos-Lagos et al. 2024: submaximal load, 40-79% 1RM, did not improve
  // running economy; >=80% did). This is the copy that actually WRITES a
  // training block's prescription — startTrainingBlock / releaseTrainingBlock
  // both go through it — so it must move in the same commit as the client or
  // a runner is shown one target and written another.
  running: {
    mainReps: 4,
    mainRepsMax: 6,
    accessoryReps: 10,
    accessoryRepsMax: 12,
    volumeMultiplier: 0.85,
    mainProgression: "linear",
  },
});

const PRIMARY_GOALS = Object.freeze(Object.keys(GOAL_PROFILES));

/** Mirror of programEngine.ts goalProfileFor. See the divergence note above. */
function goalProfileFor(primaryGoal) {
  return GOAL_PROFILES[primaryGoal] || GOAL_PROFILES.general;
}

// Mirror of programEngine.ts. Derived, not a second literal — see the header.
const MAX_PRESCRIBED_REPS = MAX_BODYWEIGHT_REPS;
const MAX_PRESCRIBED_BODYWEIGHT_REPS = 15;

/** Mirror of programEngine.ts prescribedRepCeiling. */
function prescribedRepCeiling(ex) {
  // Timed holds count seconds, not reps — a 30-45s plank is not a 30-rep set.
  if (ex && ex.repUnit === "seconds") return Number.POSITIVE_INFINITY;
  return isBodyweightExerciseId(ex && ex.exerciseId)
    ? MAX_PRESCRIBED_BODYWEIGHT_REPS
    : MAX_PRESCRIBED_REPS;
}

/** Mirror of programEngine.ts assignDayRoles. */
function assignDayRoles(count) {
  if (count <= 1) return count === 1 ? ["moderate"] : [];
  return Array.from({ length: count }, (_, i) => {
    if (i < Math.floor(count / 2)) return "heavy";
    if (i >= Math.ceil(count / 2)) return "pump";
    return "moderate";
  });
}

const DAY_ROLES = new Set(["heavy", "moderate", "pump"]);

/** Mirror of programEngine.ts dayRoleOf: the session's kept role, or on an
 *  older plan that keeps none, its position's. */
function dayRoleOf(day, byPosition) {
  return day && typeof day.dayRole === "string" && DAY_ROLES.has(day.dayRole)
    ? day.dayRole
    : byPosition;
}

/** Mirror of programEngine.ts repDeltaForRole. */
function repDeltaForRole(role) {
  return role === "heavy" ? -2 : role === "pump" ? 2 : 0;
}

/**
 * Mirror of programEngine.ts undulationDeltaFor: the pump day's +2 does not
 * apply to a hip-dominant MAIN — a high-rep heavy hinge as a session
 * baseline is the movement class the corpus warns against. Heavy −2 still
 * applies; hinge accessories still undulate.
 */
function undulationDeltaFor(ex, role) {
  if (ex && ex.exerciseId === LOWERING_ONLY_ID) return 0;
  const delta = repDeltaForRole(role);
  if (
    delta > 0 &&
    ex &&
    ex.movementCategory === "hip_dominant" &&
    ex.isAccessory !== true
  ) {
    return 0;
  }
  return delta;
}

/** Mirror of programEngine.ts repFloorFor: 8 for an easy bodyweight lift
 *  with no load added (roleTable's MIN_BODYWEIGHT_REPS), 6 for a lift on
 *  the six-rep floor. */
function repFloorFor(ex) {
  if (ex && ex.exerciseId === LOWERING_ONLY_ID)
    return LOWERING_ONLY_REPS.bottom;
  if (takesBodyweightFloor(ex)) return MIN_BODYWEIGHT_REPS;
  if (ex && ex.exerciseId !== undefined && hasSixRepFloor(ex.exerciseId))
    return SIX_REP_FLOOR;
  return ex && ex.isAccessory === true ? 6 : 3;
}

/** Mirror of programEngine.ts repRangeMaxFor. */
function repRangeMaxFor(ex, reps, span) {
  const ceiling = Math.min(reps + span, prescribedRepCeiling(ex));
  return span > 0 && ceiling > reps ? ceiling : undefined;
}

/** Mirror of programEngine.ts rangedReps: where the ceiling leaves less than
 *  two reps of room, the range starts lower and keeps its width. */
function rangedReps(ex, reps, span) {
  const ceiling = prescribedRepCeiling(ex);
  const start =
    span >= 2 && ceiling - reps < 2
      ? Math.max(repFloorFor(ex), ceiling - span)
      : reps;
  return { reps: start, rangeMax: repRangeMaxFor(ex, start, span) };
}

/** Mirror of experienceModel.ts usesUndulation. */
function usesUndulation(experience) {
  return toExperience(experience) !== "beginner";
}

/** Mirror of src/lib/weightUnits.ts LB_PER_KG. */
const LB_PER_KG = 2.20462;

/** Mirror of represcribe.ts scaleLoadForReps (Epley-shaped load rescale):
 *  onto the lift's own kit when `kit` names it (`loadKit.js`
 *  `lighterOnTheKit`), else 2.5 kg steps, or 5 lb for a plan whose kit is
 *  lb (Lift18). */
function scaleLoadForReps(weight, fromReps, toReps, unit = "kg", kit) {
  if (!Number.isFinite(weight) || weight <= 0) return 0;
  if (!Number.isFinite(fromReps) || !Number.isFinite(toReps)) return weight;
  if (toReps <= fromReps) return weight;
  const ratio = (1 + fromReps / 30) / (1 + toReps / 30);
  if (kit)
    return lighterOnTheKit(
      kit.exerciseId,
      weight,
      weight * ratio,
      unit,
      kit.smallPlates === true
    );
  if (unit === "lbs")
    return (Math.round((weight * ratio * LB_PER_KG) / 5 + 1e-9) * 5) / LB_PER_KG;
  return Math.round((weight * ratio) / 2.5) * 2.5;
}

/** Mirror of represcribe.ts weightsAtReps: every weight a lift holds, moved
 *  to `reps`. A lift the plan lowered for misses loses its way back; one down
 *  for a race or a break (`rested`) keeps it. */
function weightsAtReps(ex, reps, unit, smallPlates) {
  const at = (weight) =>
    scaleLoadForReps(weight, ex.baseReps ?? ex.reps, reps, unit, {
      exerciseId: ex.exerciseId,
      smallPlates,
    });
  const lowering = ex.lowered;
  const resting =
    lowering &&
    lowering.exerciseId === ex.exerciseId &&
    lowering.unit === "kg" &&
    lowering.rested;
  return {
    weight: at(ex.weight),
    ...(ex.preDeloadWeight !== undefined
      ? { preDeloadWeight: at(ex.preDeloadWeight) }
      : {}),
    ...(resting
      ? { lowered: { ...loweredTo(lowering, at(lowering.from)), target: reps } }
      : {}),
  };
}

/** Mirror of trainingBlock.ts makeBlockId. */
function makeBlockId(startDate, createdAt) {
  return `${startDate}-${createdAt}`;
}

/**
 * Mirror of represcribe.ts represcribeWorkouts — re-derive a week's
 * prescription for `goal`, preserving everything else.
 */
function represcribeWorkouts(
  workouts,
  goal,
  experience,
  unit = "kg",
  smallPlates = false
) {
  const list = Array.isArray(workouts) ? workouts : [];
  // Undulation follows each session's own role, kept with it as the week's
  // order carries over; an older plan's come from the days' positions and
  // are kept from here (the client copy says why).
  const byPosition = assignDayRoles(list.length);
  const roles = list.map((day, i) => dayRoleOf(day, byPosition[i]));
  const undulates = usesUndulation(experience);

  return list.map((day, dayIndex) => ({
    ...day,
    dayRole: roles[dayIndex],
    exercises: (Array.isArray(day.exercises) ? day.exercises : []).map((ex) => {
      // A 30-45s plank is not a 12-rep set, and the table authors no
      // seconds target. The honest handling is to leave them entirely alone.
      if (ex.repUnit === "seconds") return { ...ex };

      // An unflagged slot's compound counts as a MAIN, matching
      // generateProgram's own convention for legacy slots.
      const row = roleRepsFor(goal, ex, experience);
      const span = row.top === undefined ? 0 : row.top - row.bottom;
      // Per-exercise, not per-day: the pump +2 exempts hip-dominant mains
      // (high-rep heavy hinge — see undulationDeltaFor).
      const delta = undulates ? undulationDeltaFor(ex, roles[dayIndex]) : 0;

      const { reps, rangeMax } = rangedReps(
        ex,
        Math.min(
          prescribedRepCeiling(ex),
          Math.max(repFloorFor(ex), row.bottom + delta)
        ),
        span
      );

      const { lowered: _climb, ...kept } = ex;
      const out = {
        ...kept,
        reps,
        // applyProgression resets the climbing target back to `baseReps`
        // after a load step, so leaving it on the old focus's number would
        // walk the user back to the retired prescription one step later.
        baseReps: reps,
        // A range climbs; a fixed target steps whenever every set reaches it.
        progressionType: row.top === undefined ? "linear" : "double",
        ...weightsAtReps(ex, reps, unit, smallPlates),
        // Failure counters accumulated against a rep target that no longer
        // exists are not evidence of anything.
        consecutiveFailures: 0,
        plateauCount: 0,
      };
      // Omitted rather than zeroed when the table authors no span — a
      // `repRangeMax` of 0 would read as a ceiling below the target.
      if (rangeMax !== undefined) out.repRangeMax = rangeMax;
      else delete out.repRangeMax;
      // A stretched target's line names the old range's ceiling (Pgm7 A3),
      // and the new target starts inside the new range, whose top no session
      // has reached yet (H5's offer of a step).
      delete out.stretched;
      delete out.stepOffer;
      return out;
    }),
  }));
}

/**
 * Mirror of represcribe.ts withRoleNumbers: a lift a person puts into a
 * plan takes its role's numbers (Lift5), with its session's shift and its
 * role's sets, no more than `maxSets` when it replaces a slot.
 */
function withRoleNumbers(
  workouts,
  dayIndex,
  instanceId,
  goal,
  experience,
  maxSets,
  unit = "kg",
  smallPlates = false
) {
  const list = Array.isArray(workouts) ? workouts : [];
  const freshDay = represcribeWorkouts(
    list,
    goal,
    experience,
    unit,
    smallPlates
  )[dayIndex];
  const fresh =
    freshDay && freshDay.exercises.find((ex) => ex && ex.instanceId === instanceId);
  if (!fresh) return list.slice();
  return list.map((day, d) =>
    d !== dayIndex
      ? day
      : {
          ...day,
          exercises: day.exercises.map((ex) => {
            if (!ex || ex.instanceId !== instanceId || ex.repUnit === "seconds") {
              return ex;
            }
            const roleSets = roleRepsFor(goal, ex, experience).sets;
            const sets =
              maxSets === undefined ? roleSets : Math.min(maxSets, roleSets);
            return {
              ...fresh,
              sets,
              ...(ex.baseSets !== undefined ? { baseSets: sets } : {}),
            };
          }),
        }
  );
}

module.exports = {
  GOAL_PROFILES,
  MAX_PRESCRIBED_BODYWEIGHT_REPS,
  MAX_PRESCRIBED_REPS,
  PRIMARY_GOALS,
  assignDayRoles,
  dayRoleOf,
  goalProfileFor,
  makeBlockId,
  prescribedRepCeiling,
  rangedReps,
  repDeltaForRole,
  repFloorFor,
  repRangeMaxFor,
  represcribeWorkouts,
  scaleLoadForReps,
  toExperience,
  undulationDeltaFor,
  usesUndulation,
  withRoleNumbers,
};

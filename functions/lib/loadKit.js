"use strict";

/**
 * The lifter's kit, server copy (Lift4 (6), Lift18, Pgm8 L15): the weights
 * each lift can be loaded at, from the plates, the dumbbell rack, the
 * kettlebell sizes or the stack, in kg or lb, and the empty bar.
 *
 * A mirror of src/features/program/loadSteps.ts (`loadGridFor`,
 * `barWeight`, `lighterOnTheKit`, `onTheKitOrLighter`, `loadsOnPlates`), for
 * the commands that move a load to new reps on the server (`represcribe.js`:
 * a training block's focus, and a lift added or replaced on Train, which
 * take their role's numbers there). Those rounded to a single 2.5 kg or
 * 5 lb step, so a lateral raise came back at 7.5 kg where the rack has 7 and
 * 8, an lb lifter's cable row at 2.5 kg steps, and a barbell under the bar
 * (engine audit, 30 November 2026, S6 to S8). And of programSettings.ts
 * `smallPlatesPutAway`, for `setProgramSettings`: small plates put away
 * bring the plan's barbell and belt weights onto the plates left (S13).
 *
 * The exercise catalogue can't be required from CommonJS Cloud Functions,
 * so the equipment of each loaded lift is a data mirror too, of the
 * catalogue's Barbell, Dumbbells, Kettlebell, Machine and Cable Machine
 * rows; any other lift is loaded on a belt when it is a bodyweight one and
 * on the stack otherwise, as the client reads it.
 *
 * TESTED-COPY RULE: pinned by
 * `src/features/program/__tests__/loadKit.cross.test.ts`, which holds the
 * equipment map to the catalogue and every grid, the bar, the lighter
 * weight and the plan with small plates put away to the client's.
 */

const { isBodyweightExerciseId } = require("./bodyweightExerciseIds");

/** Mirror of src/lib/weightUnits.ts LB_PER_KG. */
const LB_PER_KG = 2.20462;
const kgToLb = (kg) => kg * LB_PER_KG;
const lbToKg = (lb) => lb / LB_PER_KG;

/** The catalogue's loaded lifts and their equipment. */
const LOADED_EQUIPMENT_BY_ID = Object.freeze({
  "arnold-press": "Dumbbells",
  "assault-bike": "Machine",
  "barbell-curl": "Barbell",
  "barbell-floor-press": "Barbell",
  "barbell-row": "Barbell",
  "barbell-shrug": "Barbell",
  "barbell-step-ups": "Barbell",
  "barbell-upright-row": "Barbell",
  "bayesian-cable-curl": "Cable Machine",
  "bench-press": "Barbell",
  "bike": "Machine",
  "bulgarian-split": "Dumbbells",
  "cable-crossover": "Cable Machine",
  "cable-crunch": "Cable Machine",
  "cable-curl": "Cable Machine",
  "cable-fly": "Cable Machine",
  "cable-glute-kickback": "Cable Machine",
  "cable-lateral-raise": "Cable Machine",
  "cable-woodchopper": "Cable Machine",
  "calf-raise": "Machine",
  "chest-press-machine": "Machine",
  "chest-supported-db-row": "Dumbbells",
  "clean-and-press": "Barbell",
  "close-grip-bench": "Barbell",
  "concentration-curl": "Dumbbells",
  "cross-body-hammer-curl": "Dumbbells",
  "cuban-press": "Dumbbells",
  "db-bench": "Dumbbells",
  "db-curl": "Dumbbells",
  "db-flyes": "Dumbbells",
  "db-rdl": "Dumbbells",
  "db-row": "Dumbbells",
  "db-shoulder-press": "Dumbbells",
  "deadlift": "Barbell",
  "decline-bench": "Barbell",
  "decline-db-press": "Dumbbells",
  "donkey-calf-raise": "Machine",
  "elliptical": "Machine",
  "ez-bar-curl": "Barbell",
  "face-pulls": "Cable Machine",
  "farmers-carry": "Dumbbells",
  "front-raise": "Dumbbells",
  "front-squat": "Barbell",
  "glute-ham-raise": "Machine",
  "goblet-box-squat": "Dumbbells",
  "goblet-squat": "Dumbbells",
  "hack-squat": "Machine",
  "hammer-curl": "Dumbbells",
  "hip-abduction-machine": "Machine",
  "hip-adduction-machine": "Machine",
  "hip-thrust": "Barbell",
  "incline-bench": "Barbell",
  "incline-db-curl": "Dumbbells",
  "incline-db-press": "Dumbbells",
  "incline-treadmill-walk": "Machine",
  "jm-press": "Barbell",
  "kettlebell-swing": "Kettlebell",
  "landmine-press": "Barbell",
  "landmine-squat": "Barbell",
  "lat-pulldown": "Cable Machine",
  "lateral-raise": "Dumbbells",
  "leg-extension": "Machine",
  "leg-press": "Machine",
  "lu-raise": "Dumbbells",
  "lunges": "Dumbbells",
  "machine-chest-fly": "Machine",
  "man-maker": "Dumbbells",
  "meadows-row": "Barbell",
  "overhead-cable-tricep-extension": "Cable Machine",
  "overhead-extension": "Dumbbells",
  "overhead-press": "Barbell",
  "pallof-press": "Cable Machine",
  "pec-deck": "Machine",
  "pendlay-row": "Barbell",
  "preacher-curl": "Barbell",
  "rack-pull": "Barbell",
  "rear-delt-machine-fly": "Machine",
  "reverse-barbell-curl": "Barbell",
  "reverse-flyes": "Dumbbells",
  "reverse-grip-cable-pushdown": "Cable Machine",
  "reverse-pec-deck": "Machine",
  "romanian-deadlift": "Barbell",
  "rope-tricep-pushdown": "Cable Machine",
  "rowing-machine": "Machine",
  "seated-calf-raise": "Machine",
  "seated-leg-curl": "Machine",
  "seated-row": "Cable Machine",
  "shoulder-press-machine": "Machine",
  "shrugs": "Dumbbells",
  "single-arm-cable-pushdown": "Cable Machine",
  "single-arm-lat-pulldown": "Cable Machine",
  "ski-erg": "Machine",
  "skull-crushers": "Barbell",
  "sled-push-pull": "Machine",
  "smith-bench-press": "Machine",
  "smith-machine-squat": "Machine",
  "smith-shoulder-press": "Machine",
  "spider-db-curl": "Dumbbells",
  "spin-bike": "Machine",
  "squat": "Barbell",
  "stairmaster": "Machine",
  "standing-calf-raise": "Machine",
  "straight-arm-pulldown": "Cable Machine",
  "sumo-deadlift": "Barbell",
  "t-bar-row": "Barbell",
  "thrusters": "Barbell",
  "trap-bar-deadlift": "Barbell",
  "treadmill": "Machine",
  "tricep-kickback": "Dumbbells",
  "turkish-get-up": "Kettlebell",
  "walking-dumbbell-lunges": "Dumbbells",
  "zercher-squat": "Barbell",
  "zottman-curl": "Dumbbells",
});

const BAR_KG = 20;
const BAR_LB = 45;
const EPSILON = 1e-6;
const round = (value) => Math.round(value * 1000) / 1000;

function barWeight(unit) {
  return unit === "lbs" ? lbToKg(BAR_LB) : BAR_KG;
}

function uniform(step) {
  return {
    above: (weight) => round((Math.floor(weight / step + EPSILON) + 1) * step),
    below: (weight) =>
      Math.max(0, round((Math.ceil(weight / step - EPSILON) - 1) * step)),
    nearest: (weight) => round(Math.ceil(weight / step - 0.5 - EPSILON) * step),
  };
}

/** A rack of set weights, extended past its heaviest by its last gap. */
function ladder(rungs) {
  const last = rungs[rungs.length - 1];
  const gap = last - rungs[rungs.length - 2];
  const at = (i) =>
    i < rungs.length
      ? rungs[Math.max(0, i)]
      : round(last + (i - rungs.length + 1) * gap);
  const firstAbove = (weight) =>
    weight >= last - EPSILON
      ? rungs.length + Math.floor((weight - last) / gap + EPSILON)
      : rungs.findIndex((rung) => rung > weight + EPSILON);
  const firstFrom = (weight) =>
    weight > last + EPSILON
      ? rungs.length - 1 + Math.ceil((weight - last) / gap - EPSILON)
      : rungs.findIndex((rung) => rung >= weight - EPSILON);
  return {
    above: (weight) => at(firstAbove(weight)),
    below: (weight) => {
      const i = firstFrom(weight) - 1;
      return i < 0 ? 0 : at(i);
    },
    nearest: (weight) => {
      const i = firstAbove(weight);
      const upper = at(i);
      const lower = i === 0 ? upper : at(i - 1);
      return weight - lower <= upper - weight + EPSILON ? lower : upper;
    },
  };
}

const range = (from, to, step) =>
  Array.from(
    { length: Math.round((to - from) / step) + 1 },
    (_, i) => from + i * step
  );

/** A grid of lb weights, taking and giving kg. */
function inLb(grid) {
  return {
    above: (kg) => lbToKg(grid.above(kgToLb(kg))),
    below: (kg) => lbToKg(grid.below(kgToLb(kg))),
    nearest: (kg) => lbToKg(grid.nearest(kgToLb(kg))),
  };
}

const KETTLEBELLS = ladder([...range(4, 32, 2), ...range(36, 48, 4)]);

const KIT = {
  kg: {
    plates: uniform(2.5),
    smallPlates: uniform(1.25),
    dumbbells: ladder([...range(1, 10, 1), ...range(12.5, 50, 2.5)]),
    kettlebells: KETTLEBELLS,
    stack: uniform(2.5),
  },
  lbs: {
    plates: inLb(uniform(5)),
    smallPlates: inLb(uniform(2.5)),
    dumbbells: inLb(ladder([3, 5, 8, 10, 12, 15, ...range(20, 120, 5)])),
    kettlebells: KETTLEBELLS,
    stack: inLb(uniform(5)),
  },
};

/** Mirror of loadSteps.ts loadGridFor: the grid a lift's weight moves on. */
function loadGridFor(exerciseId, smallPlates, unit = "kg") {
  const kit = KIT[unit === "lbs" ? "lbs" : "kg"];
  switch (exerciseId ? LOADED_EQUIPMENT_BY_ID[exerciseId] : undefined) {
    case "Barbell":
      return smallPlates ? kit.smallPlates : kit.plates;
    case "Dumbbells":
      return kit.dumbbells;
    case "Kettlebell":
      return kit.kettlebells;
    case "Machine":
    case "Cable Machine":
      return kit.stack;
    default:
      if (isBodyweightExerciseId(exerciseId))
        return smallPlates ? kit.smallPlates : kit.plates;
      return kit.stack;
  }
}

/** Mirror of loadSteps.ts lighterOnTheKit. */
function lighterOnTheKit(exerciseId, from, to, unit = "kg", smallPlates = false) {
  const grid = loadGridFor(exerciseId, smallPlates, unit);
  let weight = grid.nearest(to);
  if (weight <= EPSILON && !isBodyweightExerciseId(exerciseId))
    weight = grid.above(0);
  if (weight > from + EPSILON) weight = from;
  const isBarbell =
    !!exerciseId && LOADED_EQUIPMENT_BY_ID[exerciseId] === "Barbell";
  return isBarbell ? Math.max(weight, Math.min(from, barWeight(unit))) : weight;
}

const isBarbellId = (exerciseId) =>
  !!exerciseId && LOADED_EQUIPMENT_BY_ID[exerciseId] === "Barbell";

/** Mirror of loadSteps.ts onTheKitOrLighter. */
function onTheKitOrLighter(exerciseId, weight, unit = "kg", smallPlates = false) {
  const grid = loadGridFor(exerciseId, smallPlates, unit);
  const nearest = grid.nearest(weight);
  // Math.max(0, …) also turns a grid's -0 into 0.
  const onKit = Math.max(
    0,
    nearest <= weight + EPSILON ? nearest : grid.below(weight)
  );
  return isBarbellId(exerciseId)
    ? Math.max(onKit, Math.min(weight, barWeight(unit)))
    : onKit;
}

/** Mirror of loadSteps.ts loadsOnPlates. */
function loadsOnPlates(exerciseId) {
  return (
    isBarbellId(exerciseId) ||
    (!(exerciseId && LOADED_EQUIPMENT_BY_ID[exerciseId]) &&
      isBodyweightExerciseId(exerciseId))
  );
}

const isPlainObject = (value) =>
  !!value && typeof value === "object" && !Array.isArray(value);
const isWeight = (value) => typeof value === "number" && Number.isFinite(value);

/** Mirror of programTypes.ts loweredTo: a way back moved to another weight at
 *  its top, with the race's own part of it (`atRace`) moved as far. */
function loweredTo(lowering, from) {
  const { atRace, ...rest } = lowering;
  return !isWeight(atRace) || !(lowering.from > 0)
    ? { ...rest, from }
    : {
        ...rest,
        from,
        atRace:
          from === lowering.from ? atRace : (atRace * from) / lowering.from,
      };
}

/**
 * Mirror of programSettings.ts smallPlatesPutAway (engine audit, 30
 * November 2026, S13): small plates put away mid-plan, every weight a
 * barbell or a belt is to lift moved onto the plates left, never heavier,
 * by `setProgramSettings`. A document's odd shapes pass through as they are.
 */
function smallPlatesPutAway(workouts, unit = "kg") {
  const onPlates = (exerciseId, weight) =>
    onTheKitOrLighter(exerciseId, weight, unit, false);
  function exerciseOnPlates(ex) {
    if (!isPlainObject(ex) || !loadsOnPlates(ex.exerciseId)) return ex;
    const { stretched: _line, ...rest } = ex;
    return {
      ...rest,
      ...(isWeight(ex.weight)
        ? { weight: onPlates(ex.exerciseId, ex.weight) }
        : {}),
      ...(isWeight(ex.preDeloadWeight)
        ? { preDeloadWeight: onPlates(ex.exerciseId, ex.preDeloadWeight) }
        : {}),
      ...(isPlainObject(ex.lowered) &&
      ex.lowered.unit === "kg" &&
      isWeight(ex.lowered.from)
        ? {
            lowered: loweredTo(
              ex.lowered,
              onPlates(ex.exerciseId, ex.lowered.from)
            ),
          }
        : {}),
    };
  }
  return workouts.map((day) =>
    isPlainObject(day) && Array.isArray(day.exercises)
      ? {
          ...day,
          exercises: day.exercises.map((ex) => {
            const moved = exerciseOnPlates(ex);
            return isPlainObject(ex) &&
              isPlainObject(ex.sessionProgression) &&
              isPlainObject(ex.sessionProgression.baseline)
              ? {
                  ...moved,
                  sessionProgression: {
                    ...ex.sessionProgression,
                    baseline: exerciseOnPlates(ex.sessionProgression.baseline),
                  },
                }
              : moved;
          }),
        }
      : day
  );
}

module.exports = {
  LOADED_EQUIPMENT_BY_ID,
  barWeight,
  lighterOnTheKit,
  loadGridFor,
  loadsOnPlates,
  loweredTo,
  onTheKitOrLighter,
  smallPlatesPutAway,
};

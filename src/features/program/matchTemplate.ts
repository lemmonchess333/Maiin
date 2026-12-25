import {
  loweringOf,
  weightAtRace,
  type MovementCategory,
  type ProgramExercise,
  type WorkoutDay,
} from "./programTypes";
import { getExerciseById } from "@/lib/exercises";
import { inferMovementCategory } from "@/lib/exerciseMovementCategory";
import {
  areaList,
  CONTRAINDICATED,
  contraindicatedFor,
  findSafeSubstitute,
  INJURY_SWAP_LOAD_SHARE,
  injurySwapNote,
  isInjurySwapNote,
  LEVEL_SQUATS,
  suitsLevel,
} from "./injurySubstitutions";
import { repUnitForExerciseId } from "./repUnits";
import { loadGridFor, noLighterThanTheBar } from "./loadSteps";
import { offerableTo, toExperience, type Experience } from "./experienceModel";
import {
  exerciseBank,
  exerciseDisplayName,
  CATALOGUE_PINNED_ACCESSORY_IDS,
  PINNED_EQUIPMENT_FALLBACK,
} from "./variationBank";
import {
  weightAfterExerciseSwap,
  type StartingLoadContext,
} from "./startingLoads";
import { MAX_WEEKLY_LIFT_EXPOSURES } from "./overlapModel";
import {
  NO_EQUIPMENT_EXERCISE_IDS,
  NO_EQUIPMENT_KEPT_IDS,
  NO_EQUIPMENT_LAST_RESORT,
  NO_EQUIPMENT_STAND_INS,
} from "./noEquipment";
import {
  hasPullUpBar,
  takesPullUpBar,
  underFivePullUps,
  type PullUps,
} from "./programLabels";
import {
  isPushUpStep,
  pullStepFor,
  stepsFrom,
  UNASSISTED_PULL_IDS,
} from "./bodyweightSteps";

/**
 * How many times the week has each lift, kept as a filter swaps them, so a
 * swap doesn't give a lift a third day (`MAX_WEEKLY_LIFT_EXPOSURES`) and two
 * swaps in one pass can't both land on the same lift.
 *
 * The filters run after `capRepeatedLifts`, and its picker knows nothing of
 * the person's kit or injuries, so running it again would hand back lifts
 * they can't do. The filters' pickers keep the cap themselves instead: of
 * the lifts they would choose from, they take the first the week has fewer
 * than twice. What they choose from doesn't change: the person's kit, their
 * injuries and, for the equipment picker, their level all rank above the
 * cap.
 *
 * When every lift a slot may take is in the week twice already, it takes
 * the one it took before, and the week has that lift three times. Measured
 * over 14,400 plans (five focuses, 1–6 days, five kits, four session
 * lengths, three levels, with no injury and with seven sets of them), that
 * happens only with an injury, in three-day plans at home or with minimal
 * kit and no barbell, where the bank has too few lifts that are safe and in
 * the kit: a sore shoulder's incline dumbbell press, a sore back's Bulgarian
 * split squat and, for a beginner, its glute bridge (the Nordic curl is
 * above their level). For a sore shoulder alone it is a greedy choice: the
 * overhead press takes the incline press while the week has room, though
 * push-ups were on its list, and the bench press that comes after has
 * nothing else. With a sore wrist as well, push-ups are out too.
 */
function weekLifts(workouts: readonly WorkoutDay[]) {
  const times = new Map<string, number>();
  for (const ex of workouts.flatMap((d) => d.exercises)) {
    times.set(ex.exerciseId, (times.get(ex.exerciseId) ?? 0) + 1);
  }
  return {
    underCap: (id: string): boolean =>
      (times.get(id) ?? 0) < MAX_WEEKLY_LIFT_EXPOSURES,
    swapped(from: string, to: string): void {
      times.set(from, (times.get(from) ?? 1) - 1);
      times.set(to, (times.get(to) ?? 0) + 1);
    },
  };
}

/**
 * The order a filter swaps a week's slots in, as `[day, slot]`: main lifts
 * first, then the earlier day, then the earlier slot, which is the order
 * `capRepeatedLifts` keeps a lift in. When the week can take a lift only
 * once more, a main lift gets it and a supporting slot takes the next one.
 * In a beginner's three days at home, both deadlift days keep the dumbbell
 * RDL as their main, and the squat day's supporting hinge becomes a glute
 * bridge.
 */
function swapOrder(workouts: readonly WorkoutDay[]): Array<[number, number]> {
  return workouts
    .flatMap((day, d) =>
      day.exercises.map((ex, e) => ({ d, e, main: ex.isAccessory !== true }))
    )
    .sort((a, b) =>
      a.main !== b.main ? (a.main ? -1 : 1) : a.d - b.d || a.e - b.e
    )
    .map(({ d, e }) => [d, e]);
}

function replaceExercise(
  ex: ProgramExercise,
  exerciseId: string,
  loadCtx: StartingLoadContext | undefined,
  notes: string,
  /** Of the mapped load, the share the new lift starts at: less than all of
   *  it for a lift chosen to spare an injury (`INJURY_SWAP_LOAD_SHARE`). */
  loadShare = 1
): ProgramExercise {
  if (exerciseId === ex.exerciseId) return { ...ex, notes };
  // From the plan's own weight, not a lighter week's, and with neither of the
  // old lift's others: a split squat put in for a sore knee was asked for the
  // squat's 92.5 kg the week after a marathon. A race's weeks make the new
  // lift lighter themselves (`withSwapsLighter` in `planBuilder.ts`), and one
  // for a lift still on its way back after them is as light (`swapsAsFarBack`).
  const lowering = loweringOf(ex);
  const calibrated = weightAfterExerciseSwap(
    {
      ...ex,
      weight: Math.max(
        ex.weight,
        ex.preDeloadWeight ?? 0,
        lowering?.unit === "kg" && lowering.rested === "race"
          ? weightAtRace(lowering)
          : 0
      ),
    },
    exerciseId,
    loadCtx
  );
  const unit = loadCtx?.unit ?? "kg";
  const weight =
    loadShare < 1 && calibrated.weight > 0
      ? noLighterThanTheBar(
          exerciseId,
          loadGridFor(exerciseId, false, unit).nearest(
            calibrated.weight * loadShare
          ),
          unit
        )
      : calibrated.weight;
  // A hold and a lift counted in reps don't share numbers: a crunch's 12
  // reps would be a 12-second plank, and a superman hold's 30 seconds 30
  // reps of a dead bug. The new unit starts at Train's Replace's numbers.
  const repUnit = repUnitForExerciseId(exerciseId);
  const unitChanged = (ex.repUnit === "seconds") !== (repUnit === "seconds");
  const {
    repUnit: _oldUnit,
    repRangeMax: _oldMax,
    preDeloadWeight: _oldStash,
    lowered: _oldLowering,
    ...rest
  } = ex;
  const counted = unitChanged
    ? { reps: repUnit === "seconds" ? 30 : 10 }
    : {
        reps: ex.reps,
        ...(ex.repRangeMax !== undefined
          ? { repRangeMax: ex.repRangeMax }
          : {}),
      };
  return {
    ...rest,
    ...counted,
    ...(unitChanged ? { baseReps: counted.reps } : {}),
    ...(repUnit !== undefined ? { repUnit } : {}),
    exerciseId,
    // The catalogue's name, never a caller's copy (11b, S5).
    name: exerciseDisplayName(exerciseId),
    movementCategory: calibrated.movementCategory,
    weight,
    lastSuccessfulWeight: weight,
    lastAttemptedWeight: weight,
    consecutiveFailures: 0,
    plateauCount: 0,
    performanceHistory: [],
    lastPerformance: null,
    notes,
    // The way back (Lift4 (11)): the lift the plan had before any swap,
    // kept through a second one.
    swappedFrom: ex.swappedFrom ?? { exerciseId: ex.exerciseId },
  };
}

/**
 * Removing a limitation brings the original lifts back as part of saving
 * (Lift4 (11)). A lift a swap put in place of another (`swappedFrom`) goes
 * back to it once the person's injuries no longer name the original and
 * their equipment has it, unless the day holds it already. Its load is
 * recalibrated and its history starts again, as any swap's; the builder then
 * gives it its role's numbers. Runs before the filters, which swap anything
 * still ruled out.
 *
 * An original the kit doesn't have can't come back, so where this save lifts
 * the limit that moved it, or changes the kit (`previous`), its slot is
 * picked again from the original: the squat a home plan had for a barbell
 * squat, once the knee is fine, and home's dumbbell bench press after a
 * week of push-ups away. The filters choose, and `keepSameLifts` gives a
 * lift they chose again its weight and history.
 */
export function restoreSwappedLifts(
  workouts: readonly WorkoutDay[],
  injuries: readonly string[],
  equipment: string,
  loadCtx?: StartingLoadContext,
  barbellAtHome?: boolean,
  /** A pull-up bar at home (`hasPullUpBar`). */
  pullUpBar?: boolean,
  /** The limits the plan was last saved with; absent in a plan being built. */
  previous?: LiftLimits,
  /** How many pull-ups they can do (H5): under five, one a swap took out
   *  stays out until they say more. */
  pullUps?: PullUps
): WorkoutDay[] {
  const owned = ownedKit(equipment, barbellAtHome, pullUpBar, pullUps);
  const usable = (id: string) => !owned || owned(id);
  const kitChanged =
    previous !== undefined &&
    (previous.equipment !== equipment ||
      !!previous.barbellAtHome !== !!barbellAtHome ||
      hasPullUpBar(previous.equipment, previous.pullUpBar) !==
        hasPullUpBar(equipment, pullUpBar));
  const limitLifted = (previous?.injuries ?? []).some(
    (area) => area !== "none" && !injuries.includes(area)
  );
  /** Whether a slot whose original the kit lacks is picked again: the sore
   *  area moved the original, or the kit's own stand-in for it. */
  const pickedAgain = (ex: ProgramExercise, original: string) =>
    kitChanged ||
    (limitLifted &&
      (isInjurySwapNote(ex.notes) ||
        contraindicatedFor(original, previous?.injuries ?? []).length > 0));
  return workouts.map((day) => {
    const ids = new Set(day.exercises.map((e) => e.exerciseId));
    return {
      ...day,
      exercises: day.exercises.map((ex) => {
        const back = ex.swappedFrom?.exerciseId;
        if (
          !back ||
          ids.has(back) ||
          (contraindicatedFor(back, injuries).length > 0
            ? !kitChanged
            : !usable(back) && !pickedAgain(ex, back))
        ) {
          return ex;
        }
        ids.delete(ex.exerciseId);
        ids.add(back);
        const restored = replaceExercise(ex, back, loadCtx, "");
        delete restored.swappedFrom;
        delete restored.notes;
        return restored;
      }),
    };
  });
}

/** The limits a lift plan is fitted to. */
export interface LiftLimits {
  injuries: readonly string[];
  equipment: string;
  barbellAtHome?: boolean;
  pullUpBar?: boolean;
  /** How many pull-ups they could do (H5). */
  pullUps?: PullUps;
}

/**
 * After the filters, for a plan the person has: a slot picked again
 * (`restoreSwappedLifts`) that ended on the lift it had keeps that lift, its
 * weight and its history. Its note follows the new limits, so a lift no
 * longer says it is for a knee that is fine. One that ended on another lift
 * carries no kit note where the kit already lacked the original: a home plan
 * never gave them the barbell squat it would name.
 */
export function keepSameLifts(
  before: readonly WorkoutDay[],
  after: readonly WorkoutDay[],
  previous: LiftLimits,
  /** How many pull-ups they can do now: a new answer picks its own step. */
  pullUps?: PullUps
): WorkoutDay[] {
  const hadKitFor = ownedKit(
    previous.equipment,
    previous.barbellAtHome,
    previous.pullUpBar,
    previous.pullUps
  );
  return after.map((day, d) => ({
    ...day,
    exercises: day.exercises.map((ex, e) => {
      const was = before[d]?.exercises[e];
      if (!was?.swappedFrom || !ex.swappedFrom) return ex;
      // Or on the step above the push-up or pull-up they had come down to
      // (H5). One a sore area put there isn't their step: the pike push-up
      // comes back once the shoulder is fine.
      const same =
        was.exerciseId === ex.exerciseId ||
        (!isInjurySwapNote(was.notes) &&
          (isPushUpStep(was.exerciseId) || previous.pullUps === pullUps) &&
          stepsFrom(ex.exerciseId, "easier").includes(was.exerciseId));
      const { notes, ...rest } = same ? { ...was, notes: ex.notes } : ex;
      const said =
        same && isKitSwapNote(was.notes)
          ? was.notes
          : isKitSwapNote(notes) &&
              hadKitFor?.(ex.swappedFrom.exerciseId) === false
            ? undefined
            : notes;
      return said ? { ...rest, notes: said } : rest;
    }),
  }));
}

/**
 * Pgm5 follow-up — injury-aware in-place re-swap for an EXISTING programme.
 *
 * `buildPlan` runs this on every plan it builds, onboarding's included.
 * Structure-preserving regeneration calls it so that when a user changes their
 * injuries in Programme Settings, ONLY the now-contraindicated exercises in
 * their current workouts are swapped. The slot keeps its place, and
 * movement-specific load and performance history are recalibrated/reset so a
 * deadlift record can never be relabelled as its substitute; the builder
 * then gives the new lift its role's numbers (`represcribeSwapped`).
 *
 * Over-swap guard: an exercise is swapped only when `CONTRAINDICATED` (the
 * lifts each injury's promise names) flags it for one of the user's CURRENT
 * injuries. A safe exercise that merely *has* a substitution entry (e.g. a
 * squat for a shoulder-only user) is left untouched. No safe substitute →
 * keep the exercise with a warning note.
 *
 * Idempotent (re-running with the same injuries is a no-op); healthy users /
 * "none" → unchanged clone. Removing an injury brings the swapped lift back
 * on the next save (`restoreSwappedLifts`, which reads the `swappedFrom`
 * each swap records).
 */
/**
 * NOT gated by level, deliberately (2026-07-28), unlike its sibling
 * `applyEquipmentFilterToWorkouts`: the substitute comes from a curated
 * safety map, and if the only movement that spares an injured knee is a
 * technical one, an injured novice still needs it. Safety outranks
 * simplicity, the one documented exception to the complexity gate. The level
 * only decides which of two squats a slot may take (`suitsLevel`, H1).
 */
export function applyInjuryFiltersToWorkouts(
  workouts: readonly WorkoutDay[],
  injuries: readonly string[],
  /** Equipment tier — a PREFERENCE for the substitute, never a hard filter. */
  equipment?: string,
  loadCtx?: StartingLoadContext,
  /** A barbell and a rack at home, beside the tier's kit. */
  barbellAtHome?: boolean,
  /** A pull-up bar at home (`hasPullUpBar`). */
  pullUpBar?: boolean,
  /** Which squat a slot may take (`suitsLevel`); absent, either. */
  experience?: Experience,
  /** How many pull-ups they can do (H5). */
  pullUps?: PullUps
): WorkoutDay[] {
  const cloneDay = (d: WorkoutDay): WorkoutDay => ({
    ...d,
    exercises: d.exercises.map((e) => ({ ...e })),
  });
  if (!injuries.length || injuries.includes("none")) {
    return workouts.map(cloneDay);
  }

  // A substitute must be safe for every injury the person has, not only the
  // ones its original is named for, or the next save swaps it again.
  const unsafe = Object.keys(CONTRAINDICATED).filter(
    (id) => contraindicatedFor(id, injuries).length > 0
  );
  const offLevel =
    experience === undefined
      ? []
      : LEVEL_SQUATS.filter((id) => !suitsLevel(id, experience));
  const isAvailable = ownedKit(equipment, barbellAtHome, pullUpBar, pullUps);

  const out = workouts.map(cloneDay);
  const week = weekLifts(out);
  // Seed each day's used-ids with every exercise that is NOT being swapped,
  // so a swap can't land on one already present on the day.
  const usedByDay = out.map(
    (day) =>
      new Set(
        day.exercises
          .filter(
            (ex) => contraindicatedFor(ex.exerciseId, injuries).length === 0
          )
          .map((ex) => ex.exerciseId)
      )
  );

  for (const [d, e] of swapOrder(out)) {
    const ex = out[d].exercises[e];
    const relevant = contraindicatedFor(ex.exerciseId, injuries);
    if (relevant.length === 0) continue;

    const usedIds = usedByDay[d];
    const safe = findSafeSubstitute(
      ex.exerciseId,
      relevant,
      new Set([
        ...usedIds,
        ...unsafe,
        ...offLevel,
        // A supporting lift's slot doesn't squat a sore knee a third day.
        ...(ex.isAccessory
          ? LEVEL_SQUATS.filter((id) => !week.underCap(id))
          : []),
      ]),
      isAvailable,
      week.underCap
    );
    if (safe) {
      usedIds.add(safe.id);
      week.swapped(ex.exerciseId, safe.id);
      out[d].exercises[e] = replaceExercise(
        ex,
        safe.id,
        loadCtx,
        injurySwapNote(ex.name, relevant),
        INJURY_SWAP_LOAD_SHARE
      );
      continue;
    }
    // No safe substitute — keep the exercise but flag it (tier 4).
    out[d].exercises[e] = {
      ...ex,
      notes:
        `Nothing here stands in for ${ex.name} with your ` +
        `${areaList(relevant)}. Replace it yourself or lower the weight.`,
    };
  }
  return out;
}

/**
 * Which `Exercise.equipment` values each equipment tier can train with.
 * Derived from the EQUIPMENT_OPTIONS copy in ProgrammeSettings:
 *   full_gym  "Barbells, dumbbells, cables, machines"  → everything (no filter)
 *   home_gym  "Dumbbells, bench"                       → DB + bodyweight (+ KB)
 *   minimal   "Bands, bodyweight, maybe dumbbells"     → DB + bodyweight
 * home/minimal both EXCLUDE Barbell / Machine / Cable — the meaningful "no
 * barbell or machines" distinction the coarse equipment vocab supports. Bands
 * have no DB-vocab equivalent and are treated as bodyweight-adjacent.
 * REVERSIBLE product-data decision — adjust these sets if the tiers change.
 *
 * `no_equipment` is not a set of these values: "Bodyweight" takes in the
 * pull-up bar, the dip bars and the bench, so that setup names its
 * exercises instead (`noEquipment.ts`).
 */
const EQUIPMENT_AVAILABILITY: Record<string, ReadonlySet<string>> = {
  home_gym: new Set(["Dumbbells", "Bodyweight", "Kettlebell"]),
  minimal: new Set(["Dumbbells", "Bodyweight"]),
};

const HANGING_LEG_RAISE_ID = "leg-raise";

/** Whether a person can do an exercise with the kit they have. */
type KitCheck = (exerciseId: string) => boolean;

/** The bodyweight lifts that hang from a pull-up bar: what "A pull-up bar"
 *  allows at home (Lift4 (11)). */
export const PULL_UP_BAR_EXERCISE_IDS: ReadonlySet<string> = new Set([
  "band-assisted-pull-up",
  "pull-up-negative",
  "pull-ups",
  "chin-ups",
  "leg-raise",
]);

/**
 * The bodyweight lifts that need a bar at waist height: a barbell in a
 * rack, at home. The inverted row is under one, or under a table, which no
 * plan counts on (Lift4 (11), the owner's answer to its print: "who's going
 * to pull the table?"). So a home gym or a Minimal plan has it only with
 * "A barbell and a rack", and without one the slot takes a dumbbell row.
 */
export const RACK_EXERCISE_IDS: ReadonlySet<string> = new Set(["inverted-row"]);

/** The end of the note a lift swapped for the kit carries in a plan the
 *  person has: "Swapped from Barbell Row, not available with your
 *  equipment." A plan saved before carries the dashed tail, which is read
 *  the same way. */
const KIT_SWAP_NOTE_TAIL = ", not available with your equipment.";
const LEGACY_KIT_SWAP_NOTE_TAIL = " \u2014 not available with your equipment.";
/** And of the note an easier pull carries in one (H5): "In place of
 *  Pull-Ups, until you can do 5." */
const EASIER_PULL_NOTE_TAIL = ", until you can do 5.";
const isKitSwapNote = (notes: string | undefined): boolean =>
  !!notes &&
  (notes.endsWith(KIT_SWAP_NOTE_TAIL) ||
    notes.endsWith(EASIER_PULL_NOTE_TAIL) ||
    notes.endsWith(LEGACY_KIT_SWAP_NOTE_TAIL));

/**
 * A new plan without the kit swaps' notes. Its lifts were chosen for the
 * person's kit: "Swapped from Bench Press" names a lift they were never
 * given. The swap itself is kept (`swappedFrom`), so a save with more kit
 * still brings the original back. In a plan the person has, a swap moves a
 * lift they had, and its note stays.
 */
export function withoutKitSwapNotes(
  workouts: readonly WorkoutDay[]
): WorkoutDay[] {
  return workouts.map((day) =>
    day.exercises.some((ex) => isKitSwapNote(ex.notes))
      ? {
          ...day,
          exercises: day.exercises.map((ex) => {
            if (!isKitSwapNote(ex.notes)) return ex;
            const { notes: _swap, ...rest } = ex;
            return rest;
          }),
        }
      : day
  );
}

/**
 * What a person can do with their kit: their equipment tier's, a barbell
 * with a rack when they said they have one at home (and with it the
 * inverted row, `RACK_EXERCISE_IDS`), and the pull-ups, chin-ups and
 * hanging leg raise only with a pull-up bar (Lift4 (11): "what do you
 * have?"); or, with no equipment, the floor moves that setup names, and the
 * bar's three when they said they have a doorway bar. Someone who can do
 * under five pull-ups isn't given one in any of them, and one who can do
 * none at home isn't given the hanging leg raise (H5).
 * Undefined means everything (a full gym, or an unknown tier). An exercise
 * the catalogue doesn't know (a custom one) can't be judged, so it passes.
 */
function ownedKit(
  equipment: string | undefined,
  barbellAtHome?: boolean,
  pullUpBar?: boolean,
  pullUps?: PullUps
): KitCheck | undefined {
  if (underFivePullUps(pullUps)) {
    const kit = ownedKit(equipment, barbellAtHome, pullUpBar);
    // Someone who can do none isn't given their legs to raise from the bar
    // they have at home either. A gym has a captain's chair to do it in.
    const hangs = pullUps === 0 && takesPullUpBar(equipment);
    return (id) =>
      !UNASSISTED_PULL_IDS.has(id) &&
      !(hangs && id === HANGING_LEG_RAISE_ID) &&
      (!kit || kit(id));
  }
  const bar = hasPullUpBar(equipment, pullUpBar);
  if (equipment === "no_equipment") {
    return (id) =>
      getExerciseById(id) === undefined ||
      NO_EQUIPMENT_EXERCISE_IDS.has(id) ||
      (bar && PULL_UP_BAR_EXERCISE_IDS.has(id));
  }
  const tier = equipment ? EQUIPMENT_AVAILABILITY[equipment] : undefined;
  if (!tier) return undefined;
  const kit = barbellAtHome ? new Set([...tier, "Barbell"]) : tier;
  return (id) => {
    if (!bar && PULL_UP_BAR_EXERCISE_IDS.has(id)) return false;
    if (!barbellAtHome && RACK_EXERCISE_IDS.has(id)) return false;
    const eq = getExerciseById(id)?.equipment;
    return eq === undefined || kit.has(eq);
  };
}

/**
 * Pgm5 follow-up — equipment-aware in-place re-pick for an existing programme.
 *
 * When a user changes their equipment (e.g. full_gym → minimal while
 * travelling), structure-preserving regeneration calls this to swap any
 * exercise whose equipment the user no longer has for a same-movement-category
 * alternative that fits. The slot keeps its place; the target load is
 * recalibrated, movement-specific history is reset, and the builder gives the
 * new lift its role's numbers (`represcribeSwapped`). full_gym (or any
 * unrecognised tier) is a no-op (everything available). An exercise whose id
 * we can't resolve in EXERCISES is left untouched. No fitting alternative is
 * kept with a warning note.
 *
 * Composes after `applyInjuryFiltersToWorkouts`: the candidate picker also
 * excludes injury-contraindicated ids, so an equipment swap never reintroduces
 * an injury risk. Idempotent (already-available exercises don't match).
 *
 * Someone who can do under five pull-ups gets the lat pulldown where their
 * kit has it, or the lowering-only pull-up on their bar (H5, `pull`). A
 * pull-up in a plan they have stays until the answer changes: they may have
 * worked up to it.
 */
export function applyEquipmentFilterToWorkouts(
  workouts: readonly WorkoutDay[],
  equipment: string,
  injuries: readonly string[] = [],
  experience?: Experience,
  loadCtx?: StartingLoadContext,
  /** A barbell and a rack at home, beside the tier's kit. */
  barbellAtHome?: boolean,
  /** A pull-up bar at home (`hasPullUpBar`). */
  pullUpBar?: boolean,
  pull: PullAnswer = {}
): WorkoutDay[] {
  const cloneDay = (d: WorkoutDay): WorkoutDay => ({
    ...d,
    exercises: d.exercises.map((e) => ({ ...e })),
  });

  // Unknown id (custom exercise) → can't assess equipment, leave it be.
  const isAvailable = ownedKit(
    equipment,
    barbellAtHome,
    pullUpBar,
    pull.pullUps
  );
  const stays = staysAsIs(
    isAvailable,
    equipment,
    barbellAtHome,
    pullUpBar,
    pull
  );
  if (!isAvailable) return workouts.map(cloneDay); // full_gym / unknown → no filter

  const isInjuryContra = (id: string): boolean =>
    contraindicatedFor(id, injuries).length > 0;
  // With no equipment the bank's pools run short (a pull has one lift), so
  // the setup's own stand-ins come next (`noEquipment.ts`).
  const standIns =
    equipment === "no_equipment" ? NO_EQUIPMENT_STAND_INS : undefined;

  const out = workouts.map(cloneDay);
  const week = weekLifts(out);
  const usedByDay = out.map(
    (day) => new Set(day.exercises.map((e) => e.exerciseId))
  );

  /** A stand-in kept for beginners (`NoEquipmentOption.beginnerOnly`). */
  const forLevel = (o: { id: string; beginnerOnly?: boolean }): boolean =>
    o.beginnerOnly !== true || toExperience(experience) === "beginner";
  /** The kit's first lift for a movement, for someone with nothing sore. */
  const kitsOwn = (original: string): string | undefined => {
    const category = inferMovementCategory(
      exerciseDisplayName(original),
      original
    );
    return [
      ...(exerciseBank[category] ?? []),
      ...(standIns?.[category] ?? []),
    ].find(
      (o) => isAvailable(o.id) && offerableTo(experience, o) && forLevel(o)
    )?.id;
  };
  /** A lift that is here for a sore area says so, whichever filter chose it:
   *  with no equipment a shoulder's plank read as the kit's, or said
   *  nothing. Not where the kit alone would have given it. */
  const kitSwapNote = (ex: ProgramExercise, id: string): string => {
    const original = ex.swappedFrom?.exerciseId;
    return ex.notes &&
      isInjurySwapNote(ex.notes) &&
      original &&
      kitsOwn(original) !== id
      ? ex.notes
      : swapNote(ex, ownedKit(equipment, barbellAtHome, pullUpBar));
  };

  const swapFor = (
    ex: ProgramExercise,
    usedIds: Set<string>
  ): ProgramExercise => {
    const swapTo = (id: string): ProgramExercise => {
      usedIds.delete(ex.exerciseId);
      usedIds.add(id);
      week.swapped(ex.exerciseId, id);
      return replaceExercise(ex, id, loadCtx, kitSwapNote(ex, id));
    };
    // Catalogue-pinned slots (direct calf work): their bank category pool
    // is squat-pattern lifts, so the generic swap below would replace the
    // programme's only calf coverage with a fourth quad slot — and, by
    // draining the pool, push LATER slots onto technical variations a
    // beginner shouldn't get (measured: home_gym/2d handed a beginner a
    // Bulgarian split squat). These re-point to their own bodyweight
    // fallback instead, so a calf raise stays a calf raise at every
    // equipment tier. Falls through to the generic swap only if the
    // fallback is itself unusable, keeping the equipment promise absolute.
    // The week's cap doesn't move it either: the only other choice is a
    // squat in the calf raise's place.
    const pinnedFallback = PINNED_EQUIPMENT_FALLBACK[ex.exerciseId];
    if (
      CATALOGUE_PINNED_ACCESSORY_IDS.has(ex.exerciseId) &&
      pinnedFallback &&
      isAvailable(pinnedFallback) &&
      !usedIds.has(pinnedFallback) &&
      !isInjuryContra(pinnedFallback)
    ) {
      return swapTo(pinnedFallback);
    }

    // The step of a pull-up they can do, where their kit has no pulldown and
    // before a row takes a vertical pull's place (H5).
    const step = pullStepFor({
      equipment,
      pullUpBar,
      experience,
      pullUps: pull.pullUps,
      category: ex.movementCategory,
    });
    if (
      step &&
      isAvailable(step) &&
      !usedIds.has(step) &&
      !isInjuryContra(step) &&
      week.underCap(step)
    ) {
      return swapTo(step);
    }

    const options = exerciseBank[ex.movementCategory] ?? [];
    // NOT complexity-gated, and that is a measured decision rather than an
    // oversight (2026-07-28). Adding `allowsComplexity` to this predicate
    // was tried twice and neither form helps:
    //
    //   AND-ed into the find  → complexity violations 603 → 315, but
    //                           equipment violations 462 → 798. It does not
    //                           find simpler movements; it finds NOTHING and
    //                           leaves the slot holding a barbell the user
    //                           does not own. Strictly worse.
    //   preferred, then fall  → identical to no gate at all on both counts
    //   back to any available   (603 / 462), because in every failing case
    //                           there IS no simple, equipment-available
    //                           option in that category.
    //
    // The residue is exercise-BANK COVERAGE, not filter logic: on
    // `home_gym`/`minimal`, `knee_dominant` has exactly one non-primary the
    // user owns and it is `bulgarian-split` (technical) — front squat is a
    // barbell, leg press and hack squat are machines. No predicate can
    // conjure an option that is not in the bank. See the backlog entry.
    const eligible = (o: { id: string }) =>
      o.id !== ex.exerciseId &&
      !usedIds.has(o.id) &&
      isAvailable(o.id) &&
      !isInjuryContra(o.id) &&
      // A squat chosen for a sore knee is the one that suits the level.
      (!injuries.includes("knee") ||
        suitsLevel(o.id, toExperience(experience)));
    // No lift more than twice a week (`weekLifts`): of the options a pick
    // chooses from, the first the week has fewer than twice, and the first
    // only when the week has every one of them twice. The level gate ranks
    // above the cap: a beginner isn't given a technical lift to keep it.
    const firstUnderCap = (
      pool: typeof options
    ): (typeof options)[number] | undefined =>
      pool.find((o) => week.underCap(o.id)) ?? pool[0];
    // Preferred pick honours `offerableTo` (complexity + the beginner
    // bodyweight-floor rule): without the floor half, a beginner at
    // home/minimal whose gated lat pulldown lost its cable would be handed
    // straight back the pull-up the gate just removed.
    let pick: { id: string } | undefined = firstUnderCap(
      options.filter((o) => eligible(o) && offerableTo(experience, o))
    );
    // At home a beginner's scalable vertical pulls need a cable. Prefer
    // the inverted row where a rack is there to row under
    // (`RACK_EXERCISE_IDS`), then another available row: a dumbbell row
    // without one, or if the inverted row already occupies this day. With only the inverted-row fallback, a five/six-day plan
    // whose pull day already held it restored unassisted pull-ups through
    // the ungated fallback below. A row's load/angle can be reduced; a
    // pull-up's whole-body minimum cannot. Injury and equipment checks
    // still apply, and the replacement's category and load follow its ID.
    const beginner = toExperience(experience) === "beginner";
    if (
      ex.movementCategory === "vertical_pull" &&
      !pick &&
      (beginner || !options.some(eligible))
    ) {
      const rows = [
        ...exerciseBank.horizontal_pull.filter((o) => o.id === "inverted-row"),
        ...exerciseBank.horizontal_pull.filter((o) => o.id !== "inverted-row"),
      ].filter(eligible);
      // No row more than twice a week (`weekLifts`) where the level
      // allows another, as every other pick; the level gate ranks above
      // the cap. Complexity gives way only where the kit has no simpler
      // row left for the day.
      const atLevel = rows.filter((o) => offerableTo(experience, o));
      const row =
        atLevel.find((o) => week.underCap(o.id)) ??
        atLevel[0] ??
        rows.find((o) => !o.bodyweightFloor);
      if (row) return swapTo(row.id);
    }
    // With no equipment, the setup's stand-ins for the movement, at the
    // person's level (`noEquipment.ts`): a plank for a cable crunch, a pike
    // push-up for a lateral raise, a superman for a second hinge.
    const fits = (standIns?.[ex.movementCategory] ?? []).filter(
      (o) => eligible(o) && forLevel(o)
    );
    const atLevel = fits.filter((o) => offerableTo(experience, o));
    pick = pick ?? atLevel.find((o) => week.underCap(o.id)) ?? atLevel[0];
    // Complexity can give way when kit has no simpler choice, but never
    // reintroduce the bodyweight floor a beginner's level gate removed.
    pick =
      pick ??
      firstUnderCap(
        options.filter((o) => eligible(o) && !(beginner && o.bodyweightFloor))
      );
    // A main lift takes a stand-in above the person's level rather than
    // none: the day is built around it. A supporting lift with none at
    // their level goes instead (`dropUnavailableAccessories`).
    if (!pick && ex.isAccessory !== true) {
      pick = fits.find((o) => week.underCap(o.id)) ?? fits[0];
    }
    if (pick) return swapTo(pick.id);
    // No fitting alternative — keep but flag.
    return {
      ...ex,
      // One here for a sore area keeps saying so to `standInForMissingKit`.
      notes: isInjurySwapNote(ex.notes)
        ? ex.notes
        : `${ex.name} needs equipment you don’t have. Replace it yourself ` +
          `or use a bodyweight variation.`,
    };
  };

  for (const [d, e] of swapOrder(out)) {
    const ex = out[d].exercises[e];
    if (stays(ex.exerciseId)) continue;
    out[d].exercises[e] = swapFor(ex, usedByDay[d]);
  }
  return out;
}

/** How many pull-ups a person can do, as the kit filters take it (H5). */
export interface PullAnswer {
  pullUps?: PullUps;
  /** In a plan the person has, whose answer hasn't changed: the pull-ups it
   *  holds, which stay (`pullsIn`). One a save picks again from the lift
   *  first in its slot (`restoreSwappedLifts`) is not theirs. */
  theirs?: ReadonlySet<string>;
}

/** The lifts a plan holds that their answer alone would take out: the full
 *  pull-ups, and the hanging leg raise. */
export function pullsIn(workouts: readonly WorkoutDay[]): ReadonlySet<string> {
  return new Set(
    workouts
      .flatMap((day) => day.exercises.map((ex) => ex.exerciseId))
      .filter(
        (id) => UNASSISTED_PULL_IDS.has(id) || id === HANGING_LEG_RAISE_ID
      )
  );
}

/** Whether a lift already in the plan stays: one the person can do, one no
 *  plan hands out and anyone may keep (`NO_EQUIPMENT_KEPT_IDS`), or, in a
 *  plan they have, a pull-up their answer alone would take out. */
function staysAsIs(
  owned: KitCheck | undefined,
  equipment: string | undefined,
  barbellAtHome: boolean | undefined,
  pullUpBar: boolean | undefined,
  pull: PullAnswer
): KitCheck {
  const kit = ownedKit(equipment, barbellAtHome, pullUpBar);
  return (id) =>
    !owned ||
    owned(id) ||
    NO_EQUIPMENT_KEPT_IDS.has(id) ||
    (!!pull.theirs?.has(id) && (!kit || kit(id)));
}

/** The note a swapped lift carries, and why it was swapped: the kit, or a
 *  pull-up the kit has and the person can't do yet. */
function swapNote(ex: ProgramExercise, kit: KitCheck | undefined): string {
  return UNASSISTED_PULL_IDS.has(ex.exerciseId) && (!kit || kit(ex.exerciseId))
    ? `In place of ${ex.name}${EASIER_PULL_NOTE_TAIL}`
    : `Swapped from ${ex.name}${KIT_SWAP_NOTE_TAIL}`;
}

/**
 * A new plan drops a supporting lift the person's kit can't do (Lift14,
 * widened by H1 in December 2026).
 *
 * The equipment filter has already looked for a lift that fits the kit and
 * every sore area, and flags the slot when there is none. Lift14 dropped it
 * only when another lift on the day trained the same muscle. That left a
 * landmine press or a shoulder press machine, "needs equipment you don't
 * have", in every home plan of four days at 45 minutes or more, and every
 * five-day one, for a sore shoulder with a sore back or wrist. A lift the
 * person can't do trains nothing, so it goes whatever the day holds, and the
 * time fit gives its minutes to the lifts that stay. The same for one a sore
 * area rules out with nothing safe left to stand in: a second squat for a
 * sore knee and back.
 *
 * A main lift stays for `standInForMissingKit`, and so does the last lift of
 * a day that would be left empty.
 *
 * New plans only (`generateProgram`): a plan the person has is matched to
 * its saved state slot by slot, so there the slot takes a stand-in rather
 * than move every later lift's history up a place.
 */
export function dropUnavailableAccessories(
  workouts: readonly WorkoutDay[],
  equipment: string | undefined,
  barbellAtHome?: boolean,
  /** A pull-up bar at home (`hasPullUpBar`). */
  pullUpBar?: boolean,
  injuries: readonly string[] = [],
  /** How many pull-ups they can do (H5). */
  pullUps?: PullUps
): WorkoutDay[] {
  const owned = ownedKit(equipment, barbellAtHome, pullUpBar, pullUps);
  return workouts.map((day) => {
    const kept = day.exercises.filter(
      (ex) =>
        !ex.isAccessory ||
        ((!owned || owned(ex.exerciseId)) &&
          contraindicatedFor(ex.exerciseId, injuries).length === 0)
    );
    return kept.length === day.exercises.length || kept.length === 0
      ? day
      : { ...day, exercises: kept };
  });
}

/**
 * The movements nearest to each, in order: where a slot looks when the kit
 * and the sore areas leave nothing in its own. An overhead press the
 * shoulder and the kit rule out becomes a dumbbell bench press. A Tropos
 * heuristic: the same half of the body, the shared muscles first.
 */
const NEAREST_MOVEMENTS: Readonly<
  Record<MovementCategory, readonly MovementCategory[]>
> = {
  horizontal_push: ["vertical_push", "arms_triceps"],
  vertical_push: ["horizontal_push", "arms_triceps"],
  horizontal_pull: ["vertical_pull", "arms_biceps"],
  vertical_pull: ["horizontal_pull", "arms_biceps"],
  knee_dominant: ["hip_dominant"],
  hip_dominant: ["knee_dominant"],
  arms_biceps: ["arms_triceps"],
  arms_triceps: ["arms_biceps"],
  core: [],
};

/**
 * A lift still left needing kit after the swaps takes the nearest one that
 * fits: the person's kit, every sore area and their level, and not on its
 * day already. At home that is a lift from the movements nearest to its own
 * (`NEAREST_MOVEMENTS`), then a hold or floor lift; with no equipment, the
 * setup's holds and floor lifts (`NO_EQUIPMENT_LAST_RESORT`). So no plan
 * holds a lift marked as needing kit the person doesn't have (H1).
 *
 * It meets a main lift whose whole movement the injuries rule out (a sore
 * shoulder, elbow and wrist leave a floor push day no push), or, in a plan
 * the person has, any lift with nothing in its movement to stand in for it.
 * A lift a sore area rules out, with no safe substitute left on its day, is
 * met the same way at any kit.
 *
 * In a plan the person has, this stands where Lift14's drop does in a new
 * one: the slot keeps its place, the lift its swap came from is recorded
 * (`swappedFrom`), and a save with the kit back brings it back
 * (`restoreSwappedLifts`), or its slot is picked again from it where the kit
 * never had it, so a week away costs no lifts at a gym or at home.
 * A lift with nothing left keeps the equipment filter's flag.
 */
export function standInForMissingKit(
  workouts: readonly WorkoutDay[],
  equipment: string | undefined,
  injuries: readonly string[] = [],
  loadCtx?: StartingLoadContext,
  /** A pull-up bar (`hasPullUpBar`): its lifts aren't missing. */
  pullUpBar?: boolean,
  experience?: Experience,
  /** A barbell and a rack at home, beside the tier's kit. */
  barbellAtHome?: boolean,
  /** The plan is being built, so a slot can go: a main lift may take the
   *  place of the same lift further down its day, rather than a hold. */
  building = false,
  pull: PullAnswer = {}
): WorkoutDay[] {
  const owned: KitCheck =
    ownedKit(equipment, barbellAtHome, pullUpBar, pull.pullUps) ?? (() => true);
  const stays = staysAsIs(owned, equipment, barbellAtHome, pullUpBar, pull);
  const safe = (id: string) => contraindicatedFor(id, injuries).length === 0;
  const allowed = (id: string) => owned(id) && safe(id);
  const nearest = (category: MovementCategory): readonly string[] =>
    equipment === "no_equipment"
      ? []
      : NEAREST_MOVEMENTS[category].flatMap((near) =>
          exerciseBank[near]
            .filter((option) => offerableTo(experience, option))
            .map((option) => option.id)
        );
  const out = workouts.map((day) => ({
    ...day,
    exercises: day.exercises.map((e) => ({ ...e })),
  }));
  const week = weekLifts(out);
  const emptied = new Set<ProgramExercise>();
  for (const [d, e] of swapOrder(out)) {
    const ex = out[d].exercises[e];
    if (stays(ex.exerciseId) && safe(ex.exerciseId)) continue;
    const day = out[d].exercises;
    const holds = (id: string) => day.some((x) => x.exerciseId === id);
    const near = nearest(ex.movementCategory).filter(allowed);
    // In a plan being built, a supporting lift further down the day moves
    // up into the main slot: a push day whose third lift is the dumbbell
    // bench press presses that second, and holds it once.
    const lower = (id: string) =>
      day.findIndex((x) => x.exerciseId === id && x.isAccessory === true);
    const moves = (id: string) =>
      building && ex.isAccessory !== true && lower(id) >= 0;
    const free = [...near, ...NO_EQUIPMENT_LAST_RESORT.filter(allowed)].filter(
      (id) => !holds(id)
    );
    const id =
      near.find((n) => moves(n) || (!holds(n) && week.underCap(n))) ??
      free.find((f) => week.underCap(f)) ??
      free[0];
    if (!id) continue;
    // A moved lift is on as many days as before.
    if (moves(id)) emptied.add(day[lower(id)]);
    else week.swapped(ex.exerciseId, id);
    // Named for the lift a sore area rules out: the one the plan had, or
    // the kit's own stand-in for it.
    const from = ex.swappedFrom?.exerciseId ?? ex.exerciseId;
    const original =
      contraindicatedFor(from, injuries).length > 0 ? from : ex.exerciseId;
    const sore = contraindicatedFor(original, injuries);
    out[d].exercises[e] = replaceExercise(
      ex,
      id,
      loadCtx,
      sore.length > 0
        ? injurySwapNote(exerciseDisplayName(original), sore)
        : ex.notes && isInjurySwapNote(ex.notes)
          ? ex.notes
          : swapNote(ex, ownedKit(equipment, barbellAtHome, pullUpBar))
    );
  }
  if (emptied.size === 0) return out;
  return out.map((day) => ({
    ...day,
    exercises: day.exercises.filter((ex) => !emptied.has(ex)),
  }));
}

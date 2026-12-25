/**
 * Cold-start starting loads (D-LIFT-5).
 *
 * The procedural builders hardcode absolute starting weights (bench 60kg, squat
 * 80kg, …) for EVERY user, so a 55kg beginner and a 95kg advanced lifter both
 * start identically — unrealistic for the most-seen state (every new user).
 * This derives a bodyweight-relative starting WORKING weight per movement
 * pattern from data onboarding already captures: bodyweight, experience, sex.
 * Age counts too, from the year of birth (`ageFactor`, H2). No new persisted
 * field: the bodyweight-relative option from the audit.
 *
 * The multiples are deliberately CONSERVATIVE working weights for the goal rep
 * range (~8 reps), not 1RMs — a slightly-light start is self-correcting (the
 * progression engine ramps load fast), whereas too-heavy risks failed first
 * sessions. Pure + mirror-ready.
 */
import { EXERCISES, getExerciseById } from "@/lib/exercises";
import { catalogueLoadFor } from "./catalogueLoads";
import { inferMovementCategory } from "@/lib/exerciseMovementCategory";
import { BAR_KG, barWeight } from "./warmupRamp";
import type { LiftUnit } from "@/lib/liftLoad";
import {
  automaticStepUp,
  equipmentGridFor,
  loadGridFor,
  noLighterThanTheBar,
} from "./loadSteps";
import {
  contraindicatedFor,
  heldForInjury,
  INJURY_SWAP_LOAD_SHARE,
} from "./injurySubstitutions";
import { MAX_WEEKLY_LIFT_EXPOSURES } from "./overlapModel";
import { figureForSex, type Sex } from "@/lib/sex";
import { profileAge } from "@/lib/age";

import {
  loweringOf,
  type Experience,
  type MovementCategory,
  type ProgramExercise,
  type WorkoutDay,
} from "./programTypes";
import {
  dumbbellVersion,
  exerciseDisplayName,
  loadFactorFor,
  movementCategoryForExerciseId,
  rescaleForSwap,
} from "./variationBank";

// Re-exported, not redeclared. This was a hand-written duplicate of the union
// `programTypes.VALID_EXPERIENCE` already derives — a second copy of one
// vocabulary, which is the drift hazard the repo's own rules call out, and it
// is what made the import cycle look reasonable in the first place.
export type { Experience };

export interface StartingLoadContext {
  bodyweightKg: number;
  experience: Experience;
  /** Scales the estimate by the movement's factor (`sexFactor`). None
   *  stored, or any other value, takes the midpoint of the male and female
   *  figures (`figureForSex`), never male. */
  sex?: string;
  /** In years. Lightens a first weight from 40 up (`ageFactor`); absent,
   *  nothing is taken off. */
  age?: number;
  /** The lifter's unit (Lift18): an lb lifter's starts are weights their lb
   *  kit makes. Kg when absent. */
  unit?: LiftUnit;
}

// Working-weight as a fraction of bodyweight, by movement pattern × experience.
// Every pattern seeds a LOADED figure; whether a given lift is bodyweight is
// decided per exercise in `startingWeightForExercise`, never per category.
const BW_MULTIPLE: Record<MovementCategory, Record<Experience, number>> = {
  horizontal_push: { beginner: 0.45, intermediate: 0.7, advanced: 0.95 },
  vertical_push: { beginner: 0.3, intermediate: 0.45, advanced: 0.6 },
  horizontal_pull: { beginner: 0.45, intermediate: 0.65, advanced: 0.85 },
  // Both of these read 0 until 2026-08-01, on the reasoning that the category
  // PRIMARY is bodyweight (pull-ups) or near enough (core). That confused the
  // primary with the category: `startingWeightForExercise` short-circuits on
  // `base <= 0`, so a zero here made EVERY member unseedable — including the
  // loaded ones, whose `loadFactor` in the bank (lat-pulldown 0.6,
  // single-arm 0.25, pallof-press 0.5) was dead code it could never reach.
  // A beginner with a shoulder injury was substituted off pull-ups onto
  // "Lat Pulldown 4×8 @ 0 kg" in 12 of the 216 audited configs.
  // The per-EXERCISE guards already zero what should be zero — `BODYWEIGHT_IDS`
  // catches pull-ups / chin-ups / leg-raise / russian-twist by catalog
  // equipment, and `loadFactor: 0` catches ab-wheel — so the category seed is
  // free to describe the loaded members. It is the notional full-range pull
  // (lat-pulldown lands at 0.6× of it), not a pull-up's load.
  vertical_pull: { beginner: 0.75, intermediate: 0.95, advanced: 1.15 },
  knee_dominant: { beginner: 0.7, intermediate: 1.05, advanced: 1.4 },
  hip_dominant: { beginner: 0.85, intermediate: 1.25, advanced: 1.65 },
  arms_biceps: { beginner: 0.12, intermediate: 0.18, advanced: 0.24 },
  arms_triceps: { beginner: 0.12, intermediate: 0.18, advanced: 0.24 },
  // Anchored on the category primary, cable crunch, which IS loaded.
  core: { beginner: 0.35, intermediate: 0.45, advanced: 0.55 },
};

/** The share of a man's first weight each sex starts on. Someone who did
 *  not say starts on the mean (owner, 22 November 2026): 0.875, or 0.8 for
 *  a press past the beginner's level. */
export const SEX_FACTOR: Readonly<Record<Sex, number>> = {
  male: 1,
  female: 0.75,
};

/**
 * The same share for a press, bench or overhead, once past a beginner's
 * level (H2, December 2026). At their first meets, women of 18 to 39 lift
 * 0.59 to 0.60 of what men do per kg of bodyweight on the bench, 0.73 on
 * the squat and 0.76 on the deadlift (OpenPowerlifting's public file of 19
 * December 2026), so one factor opened a woman's presses too heavy. Those
 * are competitors, and the bench is the only press there, so the size is a
 * Tropos heuristic. Beginners keep 0.75: under it most women's first bench
 * press would be lighter than the empty 20 kg bar. And it never costs anyone
 * a barbell press (`eased`): one the 0.75 kept on the bar starts there.
 */
export const PRESS_SEX_FACTOR: Readonly<Record<Sex, number>> = {
  male: 1,
  female: 0.6,
};

function sexFactor(
  category: MovementCategory,
  { sex, experience }: StartingLoadContext
): number {
  const press = category === "horizontal_push" || category === "vertical_push";
  return figureForSex(
    press && experience !== "beginner" ? PRESS_SEX_FACTOR : SEX_FACTOR,
    sex
  );
}

/**
 * The share of a younger lifter's first weight each age starts on, by the
 * age it begins at (H2, December 2026). In a simulated first week at the
 * full weight, a man of 62 failed 45 of 70 first sets and a woman of 62
 * failed 35 of 94. Strength falls with age; how much to take off a first
 * weight is a Tropos heuristic, light on purpose, as a light start climbs
 * from the first session and a heavy one starts with a failed set. It sets
 * a first weight only, and stops where a lighter one would slow the climb
 * (`eased`), and no screen shows it.
 */
const AGE_FACTORS: readonly (readonly [from: number, factor: number])[] = [
  [70, 0.65],
  [60, 0.75],
  [50, 0.85],
  [40, 0.95],
];

export function ageFactor(age: number | undefined): number {
  if (age === undefined) return 1;
  return AGE_FACTORS.find(([from]) => age >= from)?.[1] ?? 1;
}

/**
 * The most bodyweight a first weight is scaled from (training deep dive,
 * D8). The multiples above are a lean lifter's; past these, more bodyweight
 * says less about strength, and a 150 kg man who called himself a beginner
 * was given a 105 kg squat and a 127.5 kg deadlift for his first session. A
 * heavier lifter who is stronger than this lifts more, and the plan follows
 * the weight lifted from the first session.
 */
export const SEED_BODYWEIGHT_CAP_KG: Readonly<Record<Sex, number>> = {
  female: 70,
  male: 90,
};

/** With no sex stored the cap is the mean of the two, 80 kg. */
function seedBodyweight(bodyweightKg: number, sex: string | undefined) {
  return Math.min(bodyweightKg, figureForSex(SEED_BODYWEIGHT_CAP_KG, sex));
}

/**
 * Build a StartingLoadContext from a profile-like object, or `undefined` when
 * there's no usable bodyweight (→ generateProgram skips seeding and keeps the
 * hardcoded fallbacks). Centralises the experience coercion + the bodyweight
 * guard for every call site.
 */
export function loadContextFrom(
  p:
    | {
        weightKg?: number;
        experience?: string;
        sex?: string;
        birthYear?: number | null;
        age?: number | null;
        liftingWeightUnit?: string;
      }
    | null
    | undefined
): StartingLoadContext | undefined {
  if (!p || !p.weightKg || p.weightKg <= 0) return undefined;
  const experience: Experience =
    p.experience === "intermediate" || p.experience === "advanced"
      ? p.experience
      : "beginner";
  const age = profileAge(p);
  return {
    bodyweightKg: p.weightKg,
    experience,
    sex: p.sex,
    ...(age !== undefined ? { age } : {}),
    ...(p.liftingWeightUnit === "lbs" ? { unit: "lbs" as const } : {}),
  };
}

/**
 * Conservative starting WORKING weight (kg, rounded to 2.5) for a movement
 * pattern given the user's bodyweight / experience / sex / age. This is the
 * category's notional LOADED figure — bodyweight lifts are excluded by
 * identity in `startingWeightForExercise`, not by zeroing a whole pattern.
 */
export function startingWeightForCategory(
  category: MovementCategory,
  ctx: StartingLoadContext
): number {
  return categorySeed(
    category,
    ctx,
    sexFactor(category, ctx) * ageFactor(ctx.age)
  );
}

function categorySeed(
  category: MovementCategory,
  ctx: StartingLoadContext,
  share: number
): number {
  if (!Number.isFinite(ctx.bodyweightKg) || ctx.bodyweightKg <= 0) return 0;
  const bw = seedBodyweight(ctx.bodyweightKg, ctx.sex);
  const mult = BW_MULTIPLE[category]?.[ctx.experience] ?? 0;
  if (mult <= 0) return 0;
  return Math.max(0, Math.round((bw * mult * share) / 2.5) * 2.5);
}

/** The lightest weight a lift's kit steps up from on its own
 *  (`automaticStepUp`): a 7 kg dumbbell, 17.5 kg on a stack. Read on the kg
 *  kit for everyone; the start then goes to the lifter's own. */
function lightestThatClimbs(exerciseId: string): number {
  const grid = loadGridFor(exerciseId, false);
  let weight = grid.above(0);
  while (automaticStepUp(grid, weight) === null) weight = grid.above(weight);
  return weight;
}

/**
 * How light age and the press factor take a first weight (H2). `plain` is
 * the weight without them, `light` with them.
 *
 * A dumbbell, a bell or a stack stops at the lightest weight the plan steps
 * up from on its own, and one already under that stays as it was: in the
 * simulator a woman of 62 with a sore wrist sent to 3 kg dumbbells was
 * still on them 26 weeks later. A barbell press the press factor alone puts
 * under the bar starts at the bar, so no woman loses a barbell press to it;
 * one that age puts there takes the dumbbell version (`noneUnderTheBar`).
 */
function eased(
  exerciseId: string | undefined,
  plain: number,
  light: number,
  ctx: StartingLoadContext
): number {
  if (light >= plain || !exerciseId) return light;
  if (getExerciseById(exerciseId)?.equipment === "Barbell") {
    const unit = ctx.unit ?? "kg";
    const bar = barWeight(unit);
    const byAge = plain * ageFactor(ctx.age);
    return loadGridFor(exerciseId, false, unit).nearest(byAge) >= bar
      ? Math.max(light, bar)
      : light;
  }
  return Math.max(light, Math.min(plain, lightestThatClimbs(exerciseId)));
}

const BODYWEIGHT_IDS: ReadonlySet<string> = new Set(
  EXERCISES.filter((e) => e.equipment === "Bodyweight").map((e) => e.id)
);

/**
 * Starting working weight for a SPECIFIC lift — the category seed scaled by
 * the variation's `loadFactor`, and 0 for anything the catalog calls
 * bodyweight.
 *
 * The category seed alone was only ever right for the category's primary
 * compound. Everything else in the bank inherited it: a beginner's Romanian
 * deadlift, hip thrust and leg curl were all handed the deadlift's 68 kg.
 */
/**
 * Fallback scale for an ACCESSORY the variation bank has never heard of.
 *
 * `BW_MULTIPLE` is calibrated on the category's compound — a squat, a bench, a
 * row — and `loadFactorFor` is what scales an isolation down from it. An
 * exercise absent from the bank has no factor, so it used to take the
 * compound's multiple at full strength. That is where the template path's
 * infamous seeds came from: an 80 kg intermediate was handed a **35 kg
 * dumbbell lateral raise**, a **52.5 kg face pull**, and an **85 kg leg
 * extension** and **85 kg seated calf raise** (the knee-dominant compound's
 * own seed, unscaled).
 *
 * 0.3 sits at the conservative end of the real factors in the bank (which run
 * 0.25–1.6) and matches this module's stated principle: a light start
 * self-corrects on the first session, a heavy one costs a failed one.
 *
 * The gate is **absence from the bank**, not the `isAccessory` flag alone.
 * That flag is a VOLUME role, not a load claim — `buildFullBody` legitimately
 * uses the deadlift in an accessory slot, and a deadlift is a deadlift
 * whatever role it plays that day. Keying on the flag alone dropped it from
 * 100 kg to 30 kg, which the existing "the flag is a volume role, not a load
 * claim" test caught. So both conditions must hold: the slot is assistance
 * work AND the bank has no load metadata for it at all.
 */
const UNKNOWN_ACCESSORY_FACTOR = 0.3;

/**
 * The rep target `BW_MULTIPLE` is calibrated against — see the module header,
 * "conservative working weights for the goal rep range (~8 reps)".
 */
const SEED_REP_ANCHOR = 8;

/**
 * How far the rep-aware seed is allowed to move the table's figure.
 *
 * The anchor assumption is approximate, so compounding it with an unbounded
 * Epley term would let an odd rep value produce a seed the table never
 * intended. ±25% covers the whole prescribed range in practice (4 reps is
 * +11.8%, 15 reps is −15.6%) and makes a garbage input harmless.
 */
const SEED_REP_SCALE_MIN = 0.75;
const SEED_REP_SCALE_MAX = 1.25;

/**
 * Scale a seeded working weight from the ~8-rep anchor to the rep target the
 * slot is actually prescribed at.
 *
 * ── Why this exists ──────────────────────────────────────────────────────
 *
 * The seed was entirely rep-blind: `startingWeightForExercise` took no rep
 * argument, so a 5-rep `strength` main, an 8-rep `hypertrophy` main and a
 * 12-rep `fat_loss` main were all seeded at the same weight. The rep number
 * was a label with no effect on the load, which meant a goal's prescribed
 * INTENSITY was not delivered by anything.
 *
 * That is not a cosmetic gap. It is the reason a rep-range change cannot, on
 * its own, make training heavier: `represcribe.scaleLoadForReps` deliberately
 * refuses to raise load when reps fall (`toReps <= fromReps` returns the
 * weight unchanged — the right call there, because silently adding weight to
 * an existing prescription is unsafe), and the generator carries an existing
 * weight verbatim on regenerate. So without this, prescribing fewer reps
 * hands the user a strictly EASIER session.
 *
 * Uses the same Epley form as `scaleLoadForReps`, so the two agree about what
 * a rep change is worth. This is a COLD-START seed, not a rescale of earned
 * load, which is why raising is legitimate here and not there: there is no
 * prior performance to preserve, and the table is explicitly conservative.
 *
 * Timed work is excluded outright — a 45-second plank is not 45 reps, and
 * running the ratio on it would read as a 5.6x rep target.
 */
export function repScaledSeed(
  weight: number,
  targetReps: number | undefined,
  repUnit?: string
): number {
  if (repUnit === "seconds") return weight;
  if (!Number.isFinite(targetReps) || (targetReps ?? 0) <= 0) return weight;
  const ratio = (1 + SEED_REP_ANCHOR / 30) / (1 + (targetReps as number) / 30);
  const clamped = Math.min(
    SEED_REP_SCALE_MAX,
    Math.max(SEED_REP_SCALE_MIN, ratio)
  );
  return weight * clamped;
}

export function startingWeightForExercise(
  exerciseId: string | undefined,
  category: MovementCategory,
  ctx: StartingLoadContext,
  /** Whether this slot is assistance work. Templates author it directly; the
   *  generator sets it from the builders. Absent = treat as a main. */
  isAccessory?: boolean,
  /** The rep target this slot is prescribed at. Omitted → the ~8-rep anchor,
   *  i.e. the historical rep-blind behaviour, so existing callers are
   *  byte-identical. */
  targetReps?: number,
  /** `"seconds"` for timed holds, which are excluded from rep scaling. */
  repUnit?: string
): number {
  if (exerciseId && BODYWEIGHT_IDS.has(exerciseId)) return 0;

  // Prefer the bank's own category over the caller's. The two disagree
  // whenever the caller's came from name inference — `Leg Curl` infers
  // `knee_dominant` while the bank files `seated-leg-curl` under
  // `hip_dominant` with `loadFactor: 0.25`. Looking up the factor under the
  // inferred category found nothing, returned the default 1, and seeded the
  // curl at the SQUAT's 85 kg instead of 25 kg. The bank is where the load
  // metadata lives, so it is the authority on which category to scale from.
  const bankCategory = movementCategoryForExerciseId(exerciseId);
  // A catalogue lift the bank does not list has its own row (training deep
  // dive, D1): without it, an added lateral raise took the overhead press's
  // whole seed.
  const listed =
    bankCategory === undefined ? catalogueLoadFor(exerciseId) : undefined;
  if (listed?.factor === 0) return 0;
  const seedCategory = bankCategory ?? listed?.category ?? category;
  const base = startingWeightForCategory(seedCategory, ctx);
  if (base <= 0) return 0;

  // Unknown to the bank and the catalogue AND flagged as assistance → no
  // load metadata exists, so scale down rather than hand it the compound's
  // multiple.
  const factor = listed
    ? listed.factor
    : bankCategory === undefined && isAccessory === true
      ? UNKNOWN_ACCESSORY_FACTOR
      : loadFactorFor(exerciseId, seedCategory);

  const plain = categorySeed(
    seedCategory,
    ctx,
    figureForSex(SEX_FACTOR, ctx.sex)
  );
  const raw = eased(
    exerciseId,
    repScaledSeed(plain * factor, targetReps, repUnit),
    repScaledSeed(base * factor, targetReps, repUnit),
    ctx
  );
  if (raw <= 0) return 0;
  if (ctx.unit === "lbs") {
    // A start an lb lifter's kit makes (Lift18): the lift's own lb grid,
    // the plates, the rack or the stack, never under its first step.
    const grid = loadGridFor(exerciseId, false, "lbs");
    return Math.max(grid.above(0), grid.nearest(raw));
  }
  const rounded = Math.max(2.5, Math.round(raw / 2.5) * 2.5);
  // Dumbbells and kettlebells come in their own weights (`loadSteps.ts`): a
  // rack of dumbbells goes 7, 8 kg, so a 7.5 kg start is one nobody can pick
  // up. A start the 2.5 kg step puts off the rack takes the rack's nearest
  // weight instead; every other start is unchanged.
  const equipment = exerciseId
    ? getExerciseById(exerciseId)?.equipment
    : undefined;
  const rack =
    equipment && RACKED.has(equipment)
      ? equipmentGridFor(exerciseId, false)
      : null;
  if (rack && Math.abs(rack.nearest(rounded) - rounded) > 1e-9)
    return rack.nearest(raw);
  return rounded;
}

/** Equipment that comes in set weights rather than plates. */
const RACKED: ReadonlySet<string> = new Set(["Dumbbells", "Kettlebell"]);

/**
 * The first weight for a lift added to a day by hand (Train's Add
 * exercise), by the rule a built plan's lifts start from
 * (`seedStartingLoads`): scaled to the person when there is a bodyweight,
 * and otherwise the estimate for a 60 kg beginner. A barbell lift never
 * starts under the empty bar, and a bodyweight lift starts at 0. The server
 * takes the weight as sent and defaults to 0 only when none is.
 */
export function addedExerciseWeight(
  exerciseId: string,
  ctx: StartingLoadContext | undefined,
  repUnit?: string
): number {
  const exercise = getExerciseById(exerciseId);
  if (!exercise || BODYWEIGHT_IDS.has(exerciseId)) return 0;
  const seed = startingWeightForExercise(
    exerciseId,
    movementCategoryForExerciseId(exerciseId) ??
      inferMovementCategory(exercise.name, exercise.id),
    ctx ?? FIRST_GUESS,
    undefined,
    undefined,
    repUnit
  );
  if (seed <= 0) return 0;
  // The bar of the lifter's kit: an lb lifter's barbell lift started at
  // 20 kg, 44.09 lb, under their 45 lb bar (engine audit S6).
  return exercise.equipment === "Barbell"
    ? Math.max(seed, barWeight(ctx?.unit ?? "kg"))
    : seed;
}

/**
 * Safe working load when an exercise identity changes.
 *
 * Same-category loaded swaps preserve earned strength through the variation
 * ratio. Bodyweight boundaries and cross-category substitutions have no valid
 * ratio, so they are freshly seeded when profile context exists and otherwise
 * remain explicitly uncalibrated at 0 kg.
 */
export function weightAfterExerciseSwap(
  ex: Pick<
    ProgramExercise,
    "weight" | "exerciseId" | "movementCategory" | "reps" | "repUnit"
  >,
  toExerciseId: string,
  ctx?: StartingLoadContext,
  /** The lifter's kit, where a caller knows it without a body weight
   *  (Swap for today, audit H18). The context's, else kg. */
  unit: LiftUnit = ctx?.unit ?? "kg"
): { weight: number; movementCategory: MovementCategory } {
  const catalogTarget = getExerciseById(toExerciseId);
  const targetCategory =
    movementCategoryForExerciseId(toExerciseId) ??
    (catalogTarget
      ? inferMovementCategory(catalogTarget.name, catalogTarget.id)
      : ex.movementCategory);
  const sameCategory = targetCategory === ex.movementCategory;
  const scaled = sameCategory
    ? rescaleForSwap(
        ex.weight ?? 0,
        ex.exerciseId,
        toExerciseId,
        ex.movementCategory
      )
    : 0;
  const weight =
    scaled > 0 || !ctx
      ? scaled
      : startingWeightForExercise(
          toExerciseId,
          targetCategory,
          ctx,
          undefined,
          // A cross-category swap re-seeds from scratch, and the slot keeps
          // its rep target — so the fresh seed has to answer to it too.
          // Leaving this path rep-blind would put the same number on two
          // paths with different meanings, which is how they drift.
          ex.reps,
          ex.repUnit
        );
  // A ratio-scaled weight goes to the new lift's own kit, the dumbbell rack
  // or the bells in kg as in lb (Lift4 (6), Lift18): a 22.5 kg bench became
  // dumbbells of 7.5 kg, which no rack has (engine audit S7). A fresh seed
  // already does.
  const onKit =
    scaled > 0
      ? loadGridFor(toExerciseId, false, unit).nearest(scaled)
      : weight;
  return {
    weight: noLighterThanTheBar(toExerciseId, onKit, unit),
    movementCategory: targetCategory,
  };
}

/** Who a plan with no bodyweight is estimated for: the light end of adults,
 *  at the beginner's multiples, so the first guess errs light. It is a
 *  fixed guess, not the person, so it names the factor it was set at. */
const FIRST_GUESS: StartingLoadContext = {
  bodyweightKg: 60,
  experience: "beginner",
  sex: "male",
};

/**
 * Seed cold-start starting weights on a generated week. Reweights every lift
 * that has NEVER been trained (`performanceHistory` empty) and resolves to a
 * loaded exercise — including template rows that arrive uncalibrated at 0 kg
 * — so a fresh program reflects the user's size/level,
 * while any lift with logged history keeps its progressed weight. Pure;
 * returns a new workouts array.
 *
 * CORRECTED 2026-07-28 — this used to skip `isAccessory` slots, which sounded
 * conservative and was not. The flag says what ROLE a slot plays in the
 * session, not whether its hardcoded weight is right for this user, and an
 * audit measured what that conflation cost:
 *
 *   - backlog #15 marked the full-body builder's slots 2-4 as accessories
 *     (correct metadata), and silently switched cold-start seeding OFF for
 *     the entire full-body segment as a side effect. A 80 kg beginner was
 *     then prescribed `Bench Press 35 kg` as the day-0 main and
 *     `Bench Press 60 kg` as a day-2 accessory — the same lift, twice, with
 *     the accessory copy heavier;
 *   - `Barbell Row` sat at its hardcoded 50 kg where the bodyweight-relative
 *     seed is 36 kg.
 *
 * Seeding accessories is only safe now that the weight is derived per
 * EXERCISE (`startingWeightForExercise`) rather than per category — that is
 * what stops a leg curl being seeded like a deadlift.
 *
 * Without a context (no bodyweight) the plan starts from the bar, and the
 * builders' hardcoded weights never reach anyone (Lift4 (5)). With one, a
 * lift the generator is building never starts under the bar either
 * (`building`, Pgm8 L15).
 */
export function seedStartingLoads(
  workouts: WorkoutDay[],
  /** The person's size and level. Without a bodyweight there is nothing to
   *  scale from, so the plan starts from the bar (Lift4 (5)): a barbell lift
   *  at the empty bar, and anything else at a light first guess, the
   *  estimate for a 60 kg beginner, rather than the builders' fixed loads.
   *  The first-set hint says the weights are a first guess either way. */
  ctx: StartingLoadContext | undefined,
  /** The goal profile's MAIN rep target, so the seed reflects the intensity
   *  the programme prescribes. Omitted → the historical ~8-rep anchor, i.e.
   *  byte-identical to the rep-blind behaviour. */
  repAnchor?: number,
  {
    unloadedOnly = false,
    building,
    injuries = [],
    fromSets,
  }: {
    /** Seed only lifts at 0 kg: a plan the person already has keeps the
     *  loads it shows, and only a lift with none gets a first guess. */
    unloadedOnly?: boolean;
    /** The person's injuries: a lift swapped in for one of them starts at
     *  `INJURY_SWAP_LOAD_SHARE` of its seed (training deep dive, D2). */
    injuries?: readonly string[];
    /** Set when the generator builds the week, from nothing or for new
     *  lift days: the lifts it builds start at the bar or over it
     *  (`noneUnderTheBar`). Unset, as for a settings save that keeps the
     *  week, every lift is the person's own. */
    building?: Building;
    /** A lift's first weight from the person's own saved sets, at the
     *  reps given (`lastLoadFor` over `lastSetsByExercise`), or null for a
     *  lift they have not done. Tried before the profile's guess (owner,
     *  29 November 2026). Passed in, since the rule reads the role table
     *  this module sits under. */
    fromSets?: (exercise: ProgramExercise, reps: number) => number | null;
  } = {}
): WorkoutDay[] {
  // The highest rep target each lift is prescribed at anywhere in the
  // week (a slot's `baseReps`, else its `reps`), for `fromSets`: a lift
  // held on two days keeps one load, read at its lightest day's reps, so
  // no slot starts above what the person's own sets support. The heavier
  // day starts a little light and progresses (owner review, 29 Nov 2026).
  const topReps = new Map<string, number>();
  if (fromSets)
    for (const day of workouts)
      for (const ex of day.exercises) {
        if (ex.repUnit === "seconds") continue;
        const reps = ex.baseReps ?? ex.reps;
        if (Number.isFinite(reps) && reps > (topReps.get(ex.exerciseId) ?? 0))
          topReps.set(ex.exerciseId, reps);
      }
  // A lift chosen for a sore area on one day starts as light on its others:
  // a sore shoulder's dumbbell bench press opened at 9 kg on Monday and
  // 12.5 kg on Wednesday (H1).
  const held = new Set(
    workouts.flatMap((day) =>
      day.exercises
        .filter((ex) => heldForInjury(ex, injuries))
        .map((ex) => ex.exerciseId)
    )
  );
  const seeded = workouts.map((day) => ({
    ...day,
    exercises: day.exercises.map((ex: ProgramExercise) => {
      // "Has history" was the whole calibration test, and it let an
      // UNCALIBRATED lift become permanently uncalibrated: a slot that
      // reaches the user at 0 kg gets logged at 0 kg, history is now
      // non-empty, and this pass refuses to touch it ever again. The
      // operator's own plan showed the endgame — a Barbell Curl and an
      // Overhead Press prescribed at 0 kg, a session totalling "0kg VOLUME",
      // and a plateau modal reporting "you've been at 0kg for 3 sessions".
      //
      // History only proves calibration if some of it carried LOAD. Zeroes
      // are the sentinel repeated back, not evidence. Bodyweight movements
      // need no exception here: `startingWeightForExercise` returns 0 for
      // them and the `seed <= 0` guard below already leaves them alone.
      if ((ex.performanceHistory?.length ?? 0) > 0) {
        const carriedLoad =
          (ex.weight ?? 0) > 0 ||
          (ex.performanceHistory ?? []).some((r) => (r.weight ?? 0) > 0);
        if (carriedLoad) return ex; // genuinely calibrated — never touch it
      }
      // The plan made this lift lighter for a while, after a race or a break:
      // its weight is the plan's own, not a guess to make again. Seeding it
      // gave a marathon runner's Monday its full squat back on any save.
      if (ex.preDeloadWeight !== undefined || loweringOf(ex)) return ex;
      if (unloadedOnly && (ex.weight ?? 0) > 0) return ex;
      // The person's own last session of the lift first, at the highest
      // reps the week asks of it (`topReps`), not the programme's one
      // anchor: the anchor's guess leans on the table's conservatism (the
      // note below), and real sets have none to lean on. One load across
      // the lift's days still, and the scaling never adds load.
      const own =
        fromSets?.(
          ex,
          topReps.get(ex.exerciseId) ?? repAnchor ?? SEED_REP_ANCHOR
        ) ?? null;
      if (own !== null && own > 0)
        return {
          ...ex,
          weight: own,
          lastSuccessfulWeight: own,
          lastAttemptedWeight: own,
        };
      const fromTheBar =
        !ctx &&
        !BODYWEIGHT_IDS.has(ex.exerciseId) &&
        getExerciseById(ex.exerciseId)?.equipment === "Barbell";
      const seed = fromTheBar
        ? BAR_KG
        : startingWeightForExercise(
            ex.exerciseId,
            ex.movementCategory,
            ctx ?? FIRST_GUESS,
            ex.isAccessory === true,
            // One anchor for the whole PROGRAMME — not `ex.reps`, and not a
            // per-slot main/accessory split.
            //
            // Two things force this. A plan that keeps day roles holds
            // `ex.reps` as a per-DAY target (heavy -2, pump +2) with `baseReps`
            // to match; and one lift can be the main lift on one day and a
            // supporting one on another, in different rep bands. Either input
            // gives the same lift two different loads in one week, which
            // `generatorAudit`'s "prescribes ONE load per lift across the week"
            // catches — rightly, since a lifter has one working weight per lift
            // and the rep target is what makes a day hard or easy.
            //
            // The mains carry the goal's intensity claim (and are what the
            // running-economy evidence is about), so they set the anchor and
            // accessories inherit it. That over-loads a high-rep accessory
            // slightly on a low-rep goal — ~12% at a 4-rep anchor — which the
            // table's deliberate conservatism absorbs, and which the progression
            // engine corrects within a session or two either way.
            repAnchor,
            ex.repUnit
          );
      if (seed <= 0) return ex; // bodyweight pattern — leave as-is
      const first =
        !fromTheBar && held.has(ex.exerciseId)
          ? loadGridFor(ex.exerciseId, false, ctx?.unit ?? "kg").nearest(
              seed * INJURY_SWAP_LOAD_SHARE
            )
          : seed;
      return {
        ...ex,
        weight: first,
        lastSuccessfulWeight: first,
        lastAttemptedWeight: first,
      };
    }),
  }));
  return building && ctx
    ? noneUnderTheBar(seeded, ctx, repAnchor, building)
    : seeded;
}

/** What the generator is building on: the plan the person has, if any, and
 *  the injuries a lift it builds must be safe for. */
interface Building {
  /** The plan being rebuilt, whose lifts (by `instanceId`) are the
   *  person's own. Absent for a plan built from nothing. */
  kept?: readonly WorkoutDay[];
  injuries?: readonly string[];
  /** The week is fitted to its time already (`buildPlan` seeds it again):
   *  a lift still under the bar is one the generator started at the bar,
   *  and a dumbbell version now would be a lift the fit never priced. */
  fitted?: boolean;
}

/**
 * Pgm8 L15: a new plan's barbell lift whose first weight would be under the
 * empty bar is built as its dumbbell version where the bank has one
 * (`dumbbellVersion`), and one with none starts at the bar. Found by the
 * simulator (F10): new plans started curls at 5–17.5 kg, skull crushers at
 * 15–17.5 kg and a weak lifter's press at 12.5–15 kg, under the 20 kg bar,
 * and a press that light then waited at a stretched rep target (F2).
 *
 * Only for a lift the generator is building. One `kept` holds is the
 * person's own and stays as it is, under the bar or not: existing plans keep
 * their lifts (Lift4 (2), Pgm5). A rebuild for new lift days keeps the
 * plan's lifts and builds only the ones it adds this way.
 *
 * The dumbbell version takes the slot as it is, its numbers and role
 * included (it is the same movement with the same mechanic), with its own
 * first weight on the rack. It must be one the day doesn't hold, the week
 * holds under twice (`capRepeatedLifts`) and the person's injuries allow;
 * with none left, the lift starts at the bar. It is chosen before the time
 * fit, which prices its warm-ups; seeding the fitted week again changes
 * nothing.
 */
function noneUnderTheBar(
  workouts: WorkoutDay[],
  ctx: StartingLoadContext,
  repAnchor: number | undefined,
  { kept, injuries = [], fitted = false }: Building
): WorkoutDay[] {
  const own = new Set(
    (kept ?? []).flatMap((d) =>
      d.exercises.flatMap((e) => (e.instanceId ? [e.instanceId] : []))
    )
  );
  const weekly = new Map<string, number>();
  for (const d of workouts)
    for (const e of d.exercises)
      weekly.set(e.exerciseId, (weekly.get(e.exerciseId) ?? 0) + 1);
  return workouts.map((day) => {
    const inDay = new Set(day.exercises.map((e) => e.exerciseId));
    return {
      ...day,
      exercises: day.exercises.map((ex) => {
        if (
          ex.weight <= 0 ||
          ex.weight >= barWeight(ctx.unit ?? "kg") - 1e-9 ||
          getExerciseById(ex.exerciseId)?.equipment !== "Barbell" ||
          (ex.instanceId !== undefined && own.has(ex.instanceId)) ||
          (ex.performanceHistory ?? []).some((r) => (r.weight ?? 0) > 0)
        )
          return ex;
        const version = fitted
          ? undefined
          : dumbbellVersion(
              ex.exerciseId,
              ctx.experience,
              (id) =>
                !inDay.has(id) &&
                (weekly.get(id) ?? 0) < MAX_WEEKLY_LIFT_EXPOSURES &&
                contraindicatedFor(id, injuries).length === 0
            );
        const weight = version
          ? startingWeightForExercise(
              version,
              ex.movementCategory,
              ctx,
              ex.isAccessory === true,
              repAnchor,
              ex.repUnit
            )
          : 0;
        if (!version || weight <= 0)
          return {
            ...ex,
            weight: barWeight(ctx.unit ?? "kg"),
            lastSuccessfulWeight: barWeight(ctx.unit ?? "kg"),
            lastAttemptedWeight: barWeight(ctx.unit ?? "kg"),
          };
        inDay.add(version);
        weekly.set(ex.exerciseId, (weekly.get(ex.exerciseId) ?? 1) - 1);
        weekly.set(version, (weekly.get(version) ?? 0) + 1);
        // Not an equipment or injury swap, so no way back to the barbell
        // (`swappedFrom`); its history, if any, was the barbell's.
        return {
          ...ex,
          exerciseId: version,
          name: exerciseDisplayName(version),
          movementCategory:
            movementCategoryForExerciseId(version) ?? ex.movementCategory,
          weight,
          lastSuccessfulWeight: weight,
          lastAttemptedWeight: weight,
          consecutiveFailures: 0,
          plateauCount: 0,
          performanceHistory: [],
          lastPerformance: null,
        };
      }),
    };
  });
}

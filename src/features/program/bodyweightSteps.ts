/**
 * The easier and harder steps of a push-up and a pull-up (H5, December
 * 2026), easiest first. A push-up's share of the body's weight falls with
 * the hands raised or the knees down: about 64% for a full one, 55% with
 * the hands 30 cm up, 49% on the knees and 41% with the hands 61 cm up
 * (Ebben and others 2011, doi 10.1519/JSC.0b013e31820c8587). The wall is
 * higher still. The pull-up's order is a Tropos heuristic: a band takes some
 * of the weight, and lowering is all of it on the way down only.
 *
 * The plan offers a step and the person takes it: the engine never swaps a
 * lift on its own (Lift4 (2)). `applySessionSets` leaves the offer on the
 * lift, the next session and Train show it (`offeredStep` finds the step
 * this person can do), and that session's finish drops it.
 */
import { getExerciseById } from "@/lib/exercises";
import { toExperience } from "./experienceModel";
import { contraindicatedFor } from "./injurySubstitutions";
import { hasPullUpBar, underFivePullUps, type PullUps } from "./programLabels";
import type {
  MovementCategory,
  ProgramExercise,
  StepOffer,
} from "./programTypes";
import { LOWERING_ONLY_ID, LOWERING_ONLY_REPS } from "./roleTable";

export const PUSH_UP_STEPS = [
  "wall-push-up",
  "incline-push-up",
  "knee-push-up",
  "push-ups",
  "diamond-push-ups",
] as const;

export const PULL_UP_STEPS = [
  "band-assisted-pull-up",
  LOWERING_ONLY_ID,
  "pull-ups",
] as const;

/** The lifts that are a step on the way to a full push-up or pull-up. */
const EASIER_STEP_IDS: ReadonlySet<string> = new Set([
  "wall-push-up",
  "incline-push-up",
  "knee-push-up",
  "band-assisted-pull-up",
  LOWERING_ONLY_ID,
]);

/** Whether a lift is a step below the full push-up or pull-up: at the top of
 *  its range the next thing is the step above, not more reps or a plate. */
export function isEasierStep(exerciseId: string): boolean {
  return EASIER_STEP_IDS.has(exerciseId);
}

/** At this many reps a set or fewer, a missed bodyweight lift is too hard
 *  to build on, and the step below is offered. A Tropos heuristic. */
export const TOO_HARD_REPS = 3;

/** The steps from a lift, nearest first, each way. */
export function stepsFrom(
  exerciseId: string,
  way: StepOffer["way"]
): readonly string[] {
  // A chin-up is a pull-up with the hands turned: the same steps below it,
  // and none above.
  if (exerciseId === "chin-ups")
    return way === "easier" ? stepsFrom("pull-ups", "easier") : [];
  for (const ladder of [
    PUSH_UP_STEPS,
    PULL_UP_STEPS,
  ] as readonly (readonly string[])[]) {
    const at = ladder.indexOf(exerciseId);
    if (at < 0) continue;
    return way === "easier"
      ? ladder.slice(0, at).reverse()
      : ladder.slice(at + 1);
  }
  return [];
}

/** Whether one lift is a step from the other, up or down. */
export function isStepOf(fromId: string, toId: string): boolean {
  return (
    stepsFrom(fromId, "easier").includes(toId) ||
    stepsFrom(fromId, "harder").includes(toId)
  );
}

/** The lifts that pull the whole body up: what someone who can do under
 *  five pull-ups isn't given (H5). */
export const UNASSISTED_PULL_IDS: ReadonlySet<string> = new Set([
  "pull-ups",
  "chin-ups",
  "muscle-ups",
]);

/**
 * The step of a pull-up a pull slot takes from the answer to "How many
 * pull-ups can you do?" (H5), or none, where the kit's own lifts decide.
 *
 * A full gym's pull is the lat pulldown, which the kit filter finds. At home
 * under five pull-ups is the lowering-only pull-up on the bar: it needs
 * nothing more, where a band is one more thing to own, so the band is only
 * offered (`offeredStep`). On the floor the bar is the one thing to pull on,
 * so a beginner who has answered gets a pull too, the full one from five.
 */
export function pullStepFor(input: {
  equipment?: string;
  pullUpBar?: boolean;
  experience?: string;
  pullUps?: PullUps;
  category: MovementCategory;
}): string | null {
  const { equipment, pullUps } = input;
  const floor = equipment === "no_equipment";
  if (
    pullUps === undefined ||
    !equipment ||
    equipment === "full_gym" ||
    !hasPullUpBar(equipment, input.pullUpBar)
  )
    return null;
  const beginner = toExperience(input.experience) === "beginner";
  // At home a beginner has a row at any answer.
  if (beginner && !floor) return null;
  const vertical = input.category === "vertical_pull";
  const pull = vertical || input.category === "horizontal_pull";
  if (!(beginner ? pull : vertical)) return null;
  if (underFivePullUps(pullUps)) return LOWERING_ONLY_ID;
  return beginner ? "pull-ups" : null;
}

/** What decides which steps a person can do. */
export interface StepLimits {
  equipment?: string;
  pullUpBar?: boolean;
  injuries?: readonly string[];
  experience?: string;
}

function canDo(exerciseId: string, limits: StepLimits): boolean {
  if (contraindicatedFor(exerciseId, limits.injuries ?? []).length > 0)
    return false;
  switch (exerciseId) {
    // Something to put the hands on: a bench, which a full gym and a home
    // gym have.
    case "incline-push-up":
      return (
        limits.equipment === undefined ||
        limits.equipment === "full_gym" ||
        limits.equipment === "home_gym"
      );
    // Its complexity in the bank: not a beginner's.
    case "diamond-push-ups":
      return toExperience(limits.experience) !== "beginner";
    case "band-assisted-pull-up":
    case LOWERING_ONLY_ID:
    case "pull-ups":
      return hasPullUpBar(limits.equipment, limits.pullUpBar);
    default:
      return true;
  }
}

/** The nearest step a person can do from a lift, or none. */
export function stepFor(
  exerciseId: string,
  way: StepOffer["way"],
  limits: StepLimits
): string | null {
  return stepsFrom(exerciseId, way).find((id) => canDo(id, limits)) ?? null;
}

/** The plan's own offer for this lift, if it was this lift's. */
export function stepOfferOf(
  exercise: Pick<ProgramExercise, "exerciseId" | "stepOffer">
): StepOffer | undefined {
  return exercise.stepOffer?.exerciseId === exercise.exerciseId
    ? exercise.stepOffer
    : undefined;
}

const EASIER_LINES: Readonly<Record<string, string>> = {
  "wall-push-up":
    "Try these standing, with your hands on a wall. Same push, less weight.",
  "incline-push-up":
    "Try these with your hands on a bench. Same push, less weight.",
  "knee-push-up": "Try these with your knees down. Same push, less weight.",
  "band-assisted-pull-up":
    "Try these with a long band under your foot. Same pull, less weight.",
  [LOWERING_ONLY_ID]:
    "Try only the way down. Step up to the top, then lower slowly.",
};

/** The offers a plan's lifts hold this week. A lift's offer is kept on the
 *  day that earned it, and a plan has push-ups on two: the other day shows
 *  it too, so one that can't be done on Monday isn't asked for again on
 *  Friday without a word. */
export function weekStepOffers(
  workouts: readonly { exercises: readonly ProgramExercise[] }[]
): StepOffer[] {
  return workouts.flatMap((day) =>
    day.exercises.flatMap((ex) => stepOfferOf(ex) ?? [])
  );
}

/** The step a lift's offer comes to for this person, and its one line. */
export function offeredStep(
  exercise: Pick<ProgramExercise, "exerciseId" | "stepOffer">,
  limits: StepLimits,
  /** The week's other offers (`weekStepOffers`). */
  week: readonly StepOffer[] = []
): { exerciseId: string; name: string; line: string } | null {
  const offer =
    stepOfferOf(exercise) ??
    week.find((made) => made.exerciseId === exercise.exerciseId);
  if (!offer) return null;
  const exerciseId = stepFor(exercise.exerciseId, offer.way, limits);
  const name = exerciseId && getExerciseById(exerciseId)?.name;
  if (!exerciseId || !name) return null;
  return {
    exerciseId,
    name,
    line:
      (offer.way === "easier" ? EASIER_LINES[exerciseId] : undefined) ??
      `You reached the top of the range. The next step up is ${name}.`,
  };
}

/**
 * The reps a slot starts a step at: the bottom of the slot's own range, not
 * where the last step had climbed to or fallen from, and the lowering-only
 * pull-up's own. From the lowering-only pull-up a full one keeps its low
 * reps, which is where a first pull-up belongs.
 */
export function steppedReps(
  planned: Pick<ProgramExercise, "reps" | "baseReps" | "repRangeMax">,
  toId: string
): { reps: number; repRangeMax?: number } {
  if (toId === LOWERING_ONLY_ID)
    return {
      reps: LOWERING_ONLY_REPS.bottom,
      repRangeMax: LOWERING_ONLY_REPS.top,
    };
  const reps = planned.baseReps ?? planned.reps;
  return {
    reps,
    ...(planned.repRangeMax !== undefined
      ? { repRangeMax: planned.repRangeMax }
      : {}),
  };
}

/** A lift once a session has shown its offer (H5): shown, and gone. */
export function afterStepOffer(exercise: ProgramExercise): ProgramExercise {
  if (!exercise.stepOffer) return exercise;
  const { stepOffer: _offer, ...rest } = exercise;
  return rest;
}

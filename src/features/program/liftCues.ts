/**
 * What the coach says during a workout. A lifter puts the phone down
 * between sets, so a line says only what they cannot know without picking
 * it up:
 *
 * - as a rest begins, what to set up for the next set, and only when it
 *   changes: "Next, Bench Press. 80 kilos, 8 reps." for a new exercise,
 *   "Next set. 82.5 kilos, 8 reps." for a new weight, nothing for the same
 *   again;
 * - as it ends, the set to do: "Set 2. 8 reps.", "Last set. 8 reps.";
 * - a new best, a hold's halfway and last five seconds, and the finish.
 *
 * A sentence here is a clip in the coaches' recordings: change a word and
 * `scripts/voice/coachScript.test.ts` fails until it is recorded again. The
 * names and the weights cannot all be recorded (an exercise the lifter made,
 * a machine marked 61.3 kg), so `setUpCue` asks what can be said and has a
 * plainer sentence for the rest. The screen has the detail.
 */
import type { LiftUnit } from "@/lib/liftLoad";
import type { ProgramExercise } from "./programTypes";
import { kitLoadIn } from "./loadSteps";
import { isSetOutstanding } from "./sessionCursor";
import { asSetType, setOrdinal, type SetType } from "./setLabels";

/** A set as the coach needs to know it. */
export interface CuedSet {
  exerciseId: string;
  name: string;
  /** The weight as the screen shows it, in `unit`; 0 for none. */
  load: number;
  unit: LiftUnit;
  /** Reps, or seconds when `timed`. */
  count: number;
  timed: boolean;
  type: SetType;
  /** Its number among the sets of its kind. */
  ordinal: number;
  /** The last one left of its exercise, or of the whole workout. */
  last: "exercise" | "workout" | null;
}

type LoggedSet = {
  type: string;
  weight: number;
  reps: number;
  completed: boolean;
};

/** The set at a place in the session, or null when there is none. */
export function cuedSetAt(
  exercises: readonly Pick<
    ProgramExercise,
    "exerciseId" | "name" | "repUnit"
  >[],
  logs: readonly (readonly LoggedSet[])[],
  at: { exerciseIndex: number; setIndex: number } | null | undefined,
  unit: LiftUnit
): CuedSet | null {
  if (!at) return null;
  const exercise = exercises[at.exerciseIndex];
  const sets = logs[at.exerciseIndex];
  const set = sets?.[at.setIndex];
  if (!exercise || !sets || !set) return null;
  const left = (of: readonly LoggedSet[]) =>
    of.filter((_, i) => isSetOutstanding(of, i)).length;
  const here = left(sets);
  const elsewhere = logs.reduce(
    (sum, of, i) => (i === at.exerciseIndex ? sum : sum + left(of)),
    0
  );
  return {
    exerciseId: exercise.exerciseId,
    name: exercise.name,
    load: set.weight > 0 ? kitLoadIn(set.weight, unit, exercise.exerciseId) : 0,
    unit,
    count: set.reps,
    timed: exercise.repUnit === "seconds",
    type: asSetType(set.type),
    ordinal: setOrdinal(sets, at.setIndex),
    last: here > 1 ? null : elsewhere > 0 ? "exercise" : "workout",
  };
}

/** Whether a sentence can be said whole in the voice in use. */
export type CanSay = (sentence: string) => boolean;

/** "80 kilos", "1 kilo", "135 pounds". */
export function spokenLoad(load: number, unit: LiftUnit): string {
  const name = unit === "lbs" ? "pound" : "kilo";
  return `${load} ${name}${load === 1 ? "" : "s"}`;
}

/** What to do in the set: "8 reps", "30 seconds", "to failure". Null for a
 *  set with no number in it yet. */
export function spokenCount(
  set: Pick<CuedSet, "count" | "timed" | "type">
): string | null {
  if (set.type === "failure" && !set.timed) return "to failure";
  if (!(set.count > 0)) return null;
  const name = set.timed ? "second" : "rep";
  return `${set.count} ${name}${set.count === 1 ? "" : "s"}`;
}

const sentence = (words: string) =>
  `${words.charAt(0).toUpperCase()}${words.slice(1)}.`;

export const NEXT_EXERCISE_CUE = "Next exercise.";
export const NEXT_SET_CUE = "Next set.";
export const NEW_WEIGHT_CUE = "New weight.";

/**
 * As a set is logged: what to set up while resting. Null when the next set
 * is the same exercise at the same weight, which is most of them.
 */
export function setUpCue(
  done: Pick<CuedSet, "exerciseId" | "load"> | null,
  next: CuedSet,
  canSay: CanSay
): string | null {
  const newExercise = done?.exerciseId !== next.exerciseId;
  if (!newExercise && done?.load === next.load) return null;
  const named = `Next, ${next.name}.`;
  const lead = !newExercise
    ? NEXT_SET_CUE
    : canSay(named)
      ? named
      : NEXT_EXERCISE_CUE;
  const count = spokenCount(next);
  const said = [lead];
  if (count && next.load > 0) {
    const whole = `${spokenLoad(next.load, next.unit)}, ${count}.`;
    if (canSay(whole)) return `${lead} ${whole}`;
  }
  if (next.load > 0) said.push(NEW_WEIGHT_CUE);
  if (count && canSay(sentence(count))) said.push(sentence(count));
  return said.join(" ");
}

/** As a rest ends: which set this is, and what to do in it. */
export function setCue(next: CuedSet, canSay: CanSay): string {
  const which =
    next.type === "warmup"
      ? "Warm-up."
      : next.last === "workout"
        ? "Last set of the day."
        : next.last === "exercise"
          ? "Last set."
          : `Set ${next.ordinal}.`;
  const count = spokenCount(next);
  return [
    canSay(which) ? which : NEXT_SET_CUE,
    ...(count && canSay(sentence(count)) ? [sentence(count)] : []),
  ].join(" ");
}

export const NEW_BEST_CUE = "New best!";

const WORKOUT_DONE = ["Workout done. Strong work.", "All done. Nicely lifted."];

/** The finish: two lines, taken in turn by workout. */
export function workoutDoneCue(turn: number): string {
  return WORKOUT_DONE[Math.abs(Math.trunc(turn)) % WORKOUT_DONE.length];
}

/** What a voice says when its play button is tapped and the next session is
 *  a lift. */
export function liftSampleCue(unit: LiftUnit): string {
  return `Next, Bench Press. ${unit === "lbs" ? "175 pounds" : "80 kilos"}, 8 reps. ${NEW_BEST_CUE}`;
}

/** A hold shorter than this has no halfway: it and the last five seconds'
 *  count would come too close together. */
const HALFWAY_FROM_SECONDS = 20;
const COUNT_FROM = 5;
export const HOLD_DONE_CUE = "Done.";

/** What is said when a hold has this many whole seconds left. */
export function holdCue(left: number, target: number): string | null {
  if (left <= 0) return HOLD_DONE_CUE;
  if (left <= COUNT_FROM && left < target) return `${left}.`;
  if (target >= HALFWAY_FROM_SECONDS && left === Math.floor(target / 2))
    return "Halfway.";
  return null;
}

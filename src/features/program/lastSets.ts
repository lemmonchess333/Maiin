import type { Workout, WorkoutExercise } from "@/lib/savedWorkouts";
import { isBodyweightExerciseId } from "@/lib/exercises";
import type { ProgramExercise } from "./programTypes";
import { followedWeight, sameWeight } from "./sessionSets";
import { lighterThan, type LighterThan } from "./standInLoads";

/** One set as Train's "Last:" line shows it. */
export interface LastSet {
  weightKg: number;
  reps: number;
  /** The set came up short: at the weight its session asked for, or a
   *  lighter one, with fewer reps than the lift's range starts at, the bar
   *  a miss is read against (`sessionOutcome`). A set heavier than its
   *  session asked for is one the person chose, however few its reps, and
   *  a session that kept no prescription says nothing either way. */
  short?: true;
  /** The lift's own weight, where the plan had it lighter that session:
   *  the same on every set of it (`WorkoutExercise.lighterThan`). */
  lighterThan?: LighterThan;
}

/** What a last session says a person lifts at the plan's own weight. */
export interface FullLoad {
  weight: number;
  reps: number;
  /** The session was on the way back to it, and what was lifted then. */
  climbing?: { weight: number; reps: number; missed: boolean };
}

/**
 * The weight a last session stands for, and the reps it is for: the weight
 * most of its sets were lifted at with the fewest reps done at it, or the
 * lift's own behind it where the plan had it lighter that day (a lighter
 * week, a race's weeks, an easier session). What was lifted then can only
 * say more: a lighter session can move a weight up, never down
 * (`applySessionProgression`). Null with no sets.
 */
export function fullLoadOf(
  sets: readonly ({ weight: number; reps: number } & Pick<
    LastSet,
    "lighterThan"
  >)[]
): FullLoad | null {
  const weight = followedWeight(sets);
  if (weight === null) return null;
  const reps = Math.min(
    ...sets.filter((set) => sameWeight(set.weight, weight)).map((s) => s.reps)
  );
  const own = sets[0]?.lighterThan;
  if (!own || weight >= own.weightKg) return { weight, reps };
  return {
    weight: own.weightKg,
    reps: own.reps,
    ...(own.climbing
      ? { climbing: { weight, reps, missed: reps < own.reps } }
      : {}),
  };
}

/** A run of consecutive sets at one weight: "90 kg × 5, 5". */
export interface LastSetGroup {
  weightKg: number;
  reps: number[];
}

/**
 * The sets each exercise was last done with, for Train's "Last:" line:
 * every set the plan reads, in the order they were done.
 *
 * Not the best set alone: under Lift4 the plan says nothing when last
 * time's sets explain the new number, and one set can't. A weight held
 * after 12, 12, 10 would read "Last: 60 kg × 12" beside an unchanged
 * prescription, which looks like a bug.
 *
 * Drop sets are left out, as progression leaves them out. Warm-ups are not
 * saved, but a document from before sets had types (D2) can hold a light
 * set typed in by hand, so an untyped set under half the heaviest is still
 * read as a warm-up, as the best-set line did.
 *
 * A set with no reps, and a loaded lift's set at 0 kg, are left out, as
 * Bests leave them out (`bestSetPerExercise`): a set saved with no weight
 * typed is not what the lift was done with, and it read "Last: 10, 10
 * reps" under an overhead press (owner, 29 November 2026). A bodyweight
 * lift's sets at no weight are its sets, and read "BW". A session with
 * none left reads the one before it.
 */
export function lastSetsByExercise(
  workouts: readonly (Pick<Workout, "exercises"> &
    Partial<Pick<Workout, "programmeCompletion">>)[]
): Map<string, LastSet[]> {
  const map = new Map<string, LastSet[]>();
  // Newest first, so the first session found for an exercise is its last.
  for (const workout of workouts) {
    const asked = prescribedOf(workout);
    workout.exercises.forEach((exercise, index) => {
      if (map.has(exercise.exerciseId)) return;
      const sets = countedSets(exercise, asked?.[index]);
      if (sets.length) map.set(exercise.exerciseId, sets);
    });
  }
  return map;
}

/** A lift of a plan in its slot: `instanceId` is the slot. */
interface Lift {
  exerciseId: string;
  instanceId?: string;
}

/**
 * The sets each lift of a plan was last done with in its own slot (F11), for
 * Train's "Last:" line and where a session's rows start.
 *
 * One exercise can fill two slots, a heavy squat at 5 reps and a light one
 * at 9, and each slot's weight and reps follow its own sets. Read by the
 * exercise alone, the heavy squat opened with the light day's sets: a set
 * the person had taken weight off came back at 9 reps. A programme session
 * saved with its completion records the slot each exercise filled
 * (`programmeCompletion`), so a slot reads the last session that ran it with
 * that exercise.
 *
 * A slot no saved session records reads the exercise's last session, as
 * `lastSetsByExercise` does, leaving out any that ran it in another slot the
 * plan still runs it in: those sets follow another prescription. So a plan
 * rebuilt with new slots still reads the old plan's sessions, and a session
 * that records no slot (a routine, or a save from before completions were
 * kept) is read as before. A session waiting to sync records its slot when
 * it syncs; until then its slot reads the session before it.
 *
 * The newest session wins (owner, 29 November 2026). A session that ran the
 * lift but records no slot (its saved exercises and its prescription
 * disagree, say) is newer than the slot's own last session more often than
 * not, and reading the slot first showed "Last: 60 kg × 10, 10" from five
 * weeks before over the 52.5 kg the person lifted that week, and the hero
 * said "25 kg less than last time" against it. So a slot reads its own last
 * session only when no newer session of the lift is read by the exercise.
 */
export function lastSetsBySlot(
  workouts: readonly Pick<Workout, "exercises" | "programmeCompletion">[],
  plan: readonly Lift[]
): (lift: Lift) => LastSet[] | undefined {
  const planSlots = new Set(
    plan.flatMap((lift) =>
      lift.instanceId ? [slotKey(lift.instanceId, lift.exerciseId)] : []
    )
  );
  /** Each read with the place of its session in the newest-first list, so
   *  a slot's and the exercise's can be told apart by age. */
  type Read = { sets: LastSet[]; at: number };
  const bySlot = new Map<string, Read>();
  const byExercise = new Map<string, Read>();
  // Newest first, so the first session found for a slot is its last.
  workouts.forEach((workout, at) => {
    const ran = prescribedOf(workout);
    workout.exercises.forEach((exercise, index) => {
      const asked = ran?.[index];
      const slot = asked?.instanceId;
      const key = slot ? slotKey(slot, exercise.exerciseId) : null;
      if (key && !bySlot.has(key)) {
        const sets = countedSets(exercise, asked);
        if (sets.length) bySlot.set(key, { sets, at });
      }
      if (
        (!key || !planSlots.has(key)) &&
        !byExercise.has(exercise.exerciseId)
      ) {
        const sets = countedSets(exercise, asked);
        if (sets.length) byExercise.set(exercise.exerciseId, { sets, at });
      }
    });
  });
  return ({ exerciseId, instanceId }) => {
    const own = instanceId
      ? bySlot.get(slotKey(instanceId, exerciseId))
      : undefined;
    const any = byExercise.get(exerciseId);
    // The newer of the two; the slot's own on the same session.
    if (own && (!any || own.at <= any.at)) return own.sets;
    return any?.sets;
  };
}

function slotKey(instanceId: string, exerciseId: string): string {
  return JSON.stringify([instanceId, exerciseId]);
}

/** What a saved session asked of one exercise. */
type Prescribed = Pick<
  ProgramExercise,
  | "exerciseId"
  | "instanceId"
  | "weight"
  | "reps"
  | "baseReps"
  | "preDeloadWeight"
  | "lowered"
>;

/**
 * What a saved session asked of each exercise, slot included, from the
 * prescription its completion kept, which the saved exercises follow one
 * for one. Null when the session records none, or the two lists disagree.
 */
function prescribedOf(
  workout: Pick<Workout, "exercises"> &
    Partial<Pick<Workout, "programmeCompletion">>
): readonly Prescribed[] | null {
  const ran: readonly Prescribed[] | undefined =
    workout.programmeCompletion?.context?.progression?.prescription?.exercises;
  if (
    !Array.isArray(ran) ||
    ran.length !== workout.exercises.length ||
    ran.some(
      (ex, index) => ex?.exerciseId !== workout.exercises[index].exerciseId
    )
  )
    return null;
  return ran;
}

function cameUpShort(
  set: { weightKg: number; reps: number },
  asked: Prescribed | undefined
): boolean {
  if (!asked || !(asked.weight >= 0) || !(asked.reps > 0)) return false;
  if (set.weightKg > asked.weight && !sameWeight(set.weightKg, asked.weight))
    return false;
  return set.reps < Math.min(asked.reps, asked.baseReps ?? asked.reps);
}

function countedSets(
  {
    exerciseId,
    sets,
    lighterThan: saved,
  }: Pick<WorkoutExercise, "exerciseId" | "sets" | "lighterThan">,
  asked?: Prescribed
): LastSet[] {
  // A session saved before the record was kept still says what it asked for.
  const full = saved ?? (asked && lighterThan(asked));
  const own = full && full.weightKg > 0 ? { lighterThan: full } : {};
  const loaded = !isBodyweightExerciseId(exerciseId);
  const heaviest = Math.max(0, ...sets.map((set) => set.weightKg));
  return sets
    .filter((set) =>
      set.type === undefined
        ? set.weightKg >= heaviest * 0.5
        : set.type === "working" || set.type === "failure"
    )
    .filter((set) => set.reps > 0 && (!loaded || set.weightKg > 0))
    .map(({ weightKg, reps }) =>
      cameUpShort({ weightKg, reps }, asked)
        ? { weightKg, reps, short: true, ...own }
        : { weightKg, reps, ...own }
    );
}

/**
 * Last time in one figure, where a line sets today's prescription against
 * it ("7.5 kg less than last time"): the weight most of last time's sets
 * were lifted at, the heavier on a tie (`followedWeight`, the weight the
 * plan follows), and the reps those sets averaged, rounded down, as the
 * plan records a session (`recordedReps`). Null with no sets.
 *
 * Read from the sets Train's "Last:" line lists (`lastSetsBySlot`), so
 * the hero on Home and Train and the rows under it name one last time.
 * Not the plan's own record of the slot (`lastPerformance`), which a
 * session the plan never read leaves where it was: Pull A said "7.5 kg less than last time" against 42.5 kg above
 * a row reading "Last: 60 kg × 10, 10" (owner, 23 Nov 2026).
 */
export function lastTimeOf(
  sets: readonly LastSet[] | undefined
): LastSet | null {
  if (!sets?.length) return null;
  const weightKg = followedWeight(
    sets.map((set) => ({ weight: set.weightKg }))
  );
  if (weightKg === null) return null;
  const at = sets.filter((set) => sameWeight(set.weightKg, weightKg));
  const total = at.reduce((sum, set) => sum + set.reps, 0);
  return { weightKg, reps: Math.floor(total / at.length) };
}

/** Consecutive sets at one weight, grouped, so a top set and its back-offs
 *  read "100 kg × 5 · 90 kg × 5, 5". */
export function groupLastSets(sets: readonly LastSet[]): LastSetGroup[] {
  const groups: LastSetGroup[] = [];
  for (const set of sets) {
    const last = groups[groups.length - 1];
    if (last && last.weightKg === set.weightKg) last.reps.push(set.reps);
    else groups.push({ weightKg: set.weightKg, reps: [set.reps] });
  }
  return groups;
}

import { readString, remove, scopedKey, writeJson } from "@/lib/localStore";
import type { FinishSport } from "@/lib/finishMoment";
import { isPostMoment, pickMoments, type PostMoment } from "@/lib/postMoments";
import { workoutTonnageKg, type Workout } from "@/lib/savedWorkouts";

/**
 * The last first or best a finish screen celebrated, kept on this phone so
 * Home can say it once more the next day.
 *
 * It is a note, not a second judgement. The finish screen decides what was a
 * first or a best against the whole history it reads; Home reads fifty
 * workouts and this week's runs, and would call things bests that were not.
 * On the phone alone, like the finish screen itself: a line for one day is
 * not worth a write to the account.
 */
export type RewardBest = Extract<
  PostMoment,
  { kind: "pr" | "fastestEffort" | "firstDistance" | "longestRun" }
>;

export interface LastReward {
  sport: FinishSport;
  /** The saved workout or run. */
  id: string;
  /** Its local day. */
  day: string;
  /** The first session of its sport. A first is said over any best in it. */
  first: boolean;
  best: RewardBest | null;
  /** The exercise's id in the library, for its drawing. */
  exerciseId?: string;
  /** The set a lift's best beat. */
  setBefore?: { weightKg: number; reps: number } | null;
  /** The time a fastest effort beat, in seconds. */
  secondsBefore?: number | null;
  /** What a first came to. */
  kg?: number;
  sets?: number;
  meters?: number;
  seconds?: number;
}

const BEST_KINDS = new Set<PostMoment["kind"]>([
  "pr",
  "fastestEffort",
  "firstDistance",
  "longestRun",
]);

const isBest = (moment: PostMoment): moment is RewardBest =>
  BEST_KINDS.has(moment.kind);

/** The first or the best a session's moments hold, or null for neither. A
 *  streak and a finished plan are said elsewhere on Home. */
export function rewardIn(
  moments: readonly PostMoment[] | null | undefined,
  firstOfSport: boolean
): Pick<LastReward, "first" | "best"> | null {
  const all = moments ?? [];
  const first = firstOfSport || all.some((m) => m.kind === "firstSession");
  const best = pickMoments(all.filter(isBest)).find(isBest) ?? null;
  return first || best ? { first, best } : null;
}

export const lastRewardKey = (uid: string) =>
  scopedKey("tropos.last-reward", uid);

const isText = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0;

/** The note as this phone holds it (`readString(lastRewardKey(uid))`). */
export function parseReward(stored: string | null): LastReward | null {
  let raw: Partial<LastReward> | null;
  try {
    raw = stored ? (JSON.parse(stored) as Partial<LastReward> | null) : null;
  } catch {
    return null;
  }
  if (!raw || typeof raw !== "object") return null;
  if (raw.sport !== "lift" && raw.sport !== "run") return null;
  if (!isText(raw.id) || !isText(raw.day)) return null;
  const best =
    raw.best &&
    isPostMoment(raw.best) &&
    isBest(raw.best) &&
    (raw.sport === "lift") === (raw.best.kind === "pr")
      ? raw.best
      : null;
  // A damaged or out-of-date best must never become a first on Home.
  if (raw.first !== true && !best) return null;
  return {
    ...raw,
    sport: raw.sport,
    id: raw.id,
    day: raw.day,
    first: raw.first === true,
    best,
  };
}

export function readReward(uid: string): LastReward | null {
  return parseReward(readString(lastRewardKey(uid)));
}

/**
 * Keeps what the session just saved came to, `null` for a routine one.
 *
 * A day often has two sessions, and its easy run says nothing about the
 * morning's best: a routine session takes back only its own note, from an
 * earlier save. Of two worth a word on one day the later is kept, except
 * that a first stays over a best.
 */
export function keepReward(
  uid: string,
  sessionId: string,
  reward: Omit<LastReward, "id"> | null
): void {
  const held = readReward(uid);
  if (!reward) {
    if (held?.id === sessionId) remove(lastRewardKey(uid));
    return;
  }
  if (
    held &&
    held.id !== sessionId &&
    held.day === reward.day &&
    held.first &&
    !reward.first
  )
    return;
  writeJson(lastRewardKey(uid), { ...reward, id: sessionId });
}

/**
 * A fast Save can beat both history reads. Use the same whole-history
 * answer the finish already requested, even if Done closed it. Never
 * delay the receipt or change a post after the person has shared it.
 * Answers whether it was the first, for a finish still on the screen.
 */
export async function keepFirstRunWhenKnown(
  uid: string,
  id: string,
  facts: { day: string; meters: number; seconds: number },
  history: Promise<{ known: boolean; runs: readonly { id: string }[] }>,
  stillSignedIn: () => boolean
): Promise<boolean> {
  const key = lastRewardKey(uid);
  const before = readString(key);
  const { known, runs } = await history;
  if (!known || runs.some((run) => run.id !== id) || !stillSignedIn())
    return false;
  if (readString(key) === before)
    keepReward(uid, id, { sport: "run", first: true, best: null, ...facts });
  return true;
}

/** Whether a workout still holds what the note says: it is there, and a
 *  best's set has not been edited away. */
export function stillHeld(
  reward: LastReward,
  workout: Pick<Workout, "exercises"> | undefined
): boolean {
  if (!workout) return false;
  const { best } = reward;
  if (reward.first || best?.kind !== "pr") return true;
  return workout.exercises.some(
    (ex) =>
      ex.exerciseName === best.exercise &&
      ex.sets.some(
        (set) => set.weightKg === best.weightKg && set.reps === best.reps
      )
  );
}

/** What a saved workout comes to, for the line under "Your first lift". */
export function savedLiftFigures(
  workout: Pick<Workout, "exercises">
): Pick<LastReward, "kg" | "sets"> {
  return {
    kg: workoutTonnageKg(workout),
    sets: workout.exercises.reduce((n, ex) => n + (ex.sets?.length ?? 0), 0),
  };
}

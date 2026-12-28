/**
 * A lift's feed post: what it says, and how the feed card reads it back.
 *
 * Every lift post is built here, from the saved workout's exercises, so a
 * post says what was done: the programme's finish, a saved routine's
 * finish (`liftCompletion`), and a saved workout posted later from
 * `/workout/:id` (`WorkoutFeedShareSheet`). Those three built it by hand
 * before, in three shapes, and the third left out the summary the feed
 * card drew, which broke the card.
 *
 * The feed holds posts of every shape ever written, so the reader
 * (`liftPostRows`) takes all of them.
 *
 * No Firestore here: the feed card reads posts through this module, and
 * the save code stays out of the Social screen.
 */
import { EXERCISES } from "@/lib/exercises";
import { shareCardLifts, type ShareCardLift } from "@/lib/shareCard/liftRows";
import { getFormArtCutout, type FormArtCutout } from "@/lib/formArtCutouts";
import { formatExerciseSummary, NO_SETS_SUMMARY } from "@/lib/exerciseSummary";
import { generatedDayType } from "@/lib/liftDayLabel";
import { workoutTonnageKg, type WorkoutExercise } from "@/lib/savedWorkouts";
import type { ActivityPreview, ShareDecision } from "@/lib/shareComposer";
import type { ActivityPost, PostedExercise } from "@/lib/activityPost";
import {
  liftPostMoments,
  type LiftMomentFacts,
  type PostMoment,
} from "@/lib/postMoments";
import { epley1RMExact } from "@/lib/analytics";
import { isTimedExerciseId } from "@/features/program/repUnits";
import { liftUnitLabel, liftVolumeIn, type LiftUnit } from "@/lib/liftLoad";
import { formatDuration } from "@/utils/formatters";

/** A saved lift, as its post describes it. */
export interface LiftForPost {
  /** The session's name: the post's title. */
  title: string;
  exercises: WorkoutExercise[];
  /** Minutes as saved. */
  durationMinutes: number;
  /** What the finish screen knew about the session beyond its sets: its
   *  new bests, the streak, the plan's week (Soc15). Absent for a workout
   *  posted later from its own page, which has none to tell. */
  moments?: LiftMomentFacts;
}

/**
 * The exercises a lift post lists: the ones done, each with its sets and
 * first set. The whole list goes on the post, for "Save as routine"; the
 * feed card draws the first three.
 */
export function postedExercises(
  exercises: readonly WorkoutExercise[]
): PostedExercise[] {
  return exercises
    .filter((ex) => ex.sets.length > 0)
    .map((ex) => {
      const setCount = ex.sets.length;
      const targetReps = ex.sets[0].reps || 0;
      const targetWeightKg = ex.sets[0].weightKg || 0;
      return {
        name: ex.exerciseName,
        ...(ex.exerciseId ? { exerciseId: ex.exerciseId } : {}),
        summary: formatExerciseSummary({
          setCount,
          targetReps,
          targetWeightKg,
          exerciseId: ex.exerciseId,
        }),
        setCount,
        targetReps,
        targetWeightKg,
        ...(ex.superset !== undefined ? { superset: ex.superset } : {}),
      };
    });
}

/** The exercises done, and the weight moved. */
function liftFigures(lift: LiftForPost) {
  return {
    done: lift.exercises.filter((ex) => ex.sets.length > 0),
    tonnageKg: workoutTonnageKg({ exercises: lift.exercises }),
  };
}

/** What the share sheet shows before a lift is posted. */
export function liftPostPreview(
  lift: LiftForPost,
  unit: LiftUnit = "kg"
): ActivityPreview {
  const { done, tonnageKg } = liftFigures(lift);
  return {
    type: "workout",
    // A programme day by its type ("Pull"), as the feed names its post.
    title: generatedDayType(lift.title) ?? lift.title,
    meta: [
      `${done.length} exercise${done.length === 1 ? "" : "s"}`,
      tonnageKg > 0
        ? `${Math.round(liftVolumeIn(tonnageKg, unit)).toLocaleString()} ${liftUnitLabel(unit)} volume`
        : "",
      // Saved minutes carry the clock's seconds; the preview reads whole ones.
      lift.durationMinutes > 0 ? formatDuration(lift.durationMinutes * 60) : "",
    ].filter(Boolean),
  };
}

/** The post for a saved lift: what was done, never the plan. */
export function liftPost(
  author: {
    uid: string;
    displayName?: string | null;
    photoURL?: string | null;
  },
  lift: LiftForPost,
  decision: Pick<ShareDecision, "visibility"> & { caption?: string }
): ActivityPost {
  const { done, tonnageKg } = liftFigures(lift);
  const caption = decision.caption?.trim();
  const moments = liftPostMoments(lift.moments);
  // Every new best the finish screen listed, which the card's PR chip
  // counts; the moments name the strongest in each exercise.
  const prCount = lift.moments?.prs?.length ?? 0;
  return {
    authorId: author.uid,
    authorName: author.displayName || "Athlete",
    ...(author.photoURL ? { authorPhotoURL: author.photoURL } : {}),
    type: "workout",
    visibility: decision.visibility,
    ...(caption ? { caption } : {}),
    workoutName: lift.title,
    activityTitle: lift.title,
    exerciseCount: done.length,
    totalVolume: tonnageKg,
    duration: Math.round(lift.durationMinutes * 60),
    muscleGroups: [...new Set(done.map((ex) => ex.category).filter(Boolean))],
    exercises: postedExercises(done),
    ...(prCount > 0 ? { prCount } : {}),
    ...(moments.length > 0 ? { moments } : {}),
  };
}

/** One row of a lift post, as the feed card draws it. */
export interface LiftPostRow {
  name: string;
  /** The row's figures: "3 × 60 kg × 8", "3 × 8 BW", "3 × 60 s". */
  summary: string;
  /** The figures as numbers, for comparing a lift. Null on the oldest
   *  posts, which wrote a summary only. */
  structured: {
    setCount: number;
    targetReps: number;
    targetWeightKg: number;
  } | null;
  /** The superset it was done in (Mob1 call 2), on posts that say. */
  superset?: number;
}

const isNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

/**
 * One stored row, read: the row to draw, "not done" for an exercise the
 * post lists with no set done, or null for an item that is not a row.
 */
function readRow(
  item: unknown,
  unit: LiftUnit
): LiftPostRow | "not done" | null {
  if (!item || typeof item !== "object") return null;
  const ex = item as Record<string, unknown>;
  const name = typeof ex.name === "string" ? ex.name : "Exercise";
  const structured =
    isNumber(ex.setCount) &&
    isNumber(ex.targetReps) &&
    isNumber(ex.targetWeightKg)
      ? {
          setCount: ex.setCount,
          targetReps: ex.targetReps,
          targetWeightKg: ex.targetWeightKg,
        }
      : isNumber(ex.sets) && isNumber(ex.reps) && isNumber(ex.weightKg)
        ? {
            setCount: ex.sets,
            targetReps: ex.reps,
            targetWeightKg: ex.weightKg,
          }
        : null;
  if (!structured) {
    const summary = typeof ex.summary === "string" ? ex.summary : "";
    if (summary.trim() === NO_SETS_SUMMARY) return "not done";
    return { name, summary, structured: null };
  }
  if (Math.round(structured.setCount) <= 0) return "not done";
  const superset =
    isNumber(ex.superset) && ex.superset >= 1
      ? Math.round(ex.superset)
      : undefined;
  // Which lift it is decides "BW" and seconds. Older posts carry no id,
  // and the catalogue names the lift.
  const exerciseId =
    typeof ex.exerciseId === "string" && ex.exerciseId
      ? ex.exerciseId
      : EXERCISES.find((e) => e.name === name)?.id;
  return {
    name,
    summary: formatExerciseSummary({ ...structured, exerciseId }, unit),
    structured,
    ...(superset !== undefined ? { superset } : {}),
  };
}

/**
 * Whether a stored row is an exercise with a set done. Posts written now
 * list only those (`postedExercises`); posts shared from `/workout/:id`
 * before this module list every exercise in the workout, a skipped one
 * with no sets among them. A row that says nothing either way (a name
 * alone) counts as done.
 */
export function liftPostRowDone(item: unknown): boolean {
  return readRow(item, "kg") !== "not done";
}

/**
 * The exercise rows of any lift post in the feed, leaving out an exercise
 * with no set done. Posts carry one of three shapes, and the card draws
 * all of them:
 *
 * - `postedExercises`' (every post written now, and the finish screens'
 *   before it): the figures and a summary.
 * - The oldest posts': a name and a summary, no figures.
 * - Posts made from `/workout/:id` before this module: a name with `sets`,
 *   `reps` and `weightKg`, and no summary.
 *
 * The summary is formatted from the figures when there are any, so a
 * bodyweight or timed lift reads the same on every post.
 */
export function liftPostRows(
  raw: unknown,
  unit: LiftUnit = "kg"
): LiftPostRow[] {
  if (!Array.isArray(raw)) return [];
  const rows: LiftPostRow[] = [];
  for (const item of raw) {
    const row = readRow(item, unit);
    if (row && row !== "not done") rows.push(row);
  }
  return rows;
}

/**
 * How many exercises a lift post says were done, which is how many rows
 * its own page lists: a post whose rows carry figures holds every
 * exercise, so it is those rows. The oldest posts stored three rows with
 * no figures and the whole count, so theirs is the stored count, less any
 * row for an exercise with no set done, and never fewer than the rows.
 */
export function liftPostExerciseCount(post: {
  exercises?: unknown;
  exerciseCount?: unknown;
}): number {
  let drawn = 0;
  let notDone = 0;
  let wholeList = false;
  for (const item of Array.isArray(post.exercises) ? post.exercises : []) {
    const row = readRow(item, "kg");
    if (row === "not done") notDone += 1;
    else if (row) {
      drawn += 1;
      if (row.structured) wholeList = true;
    }
  }
  if (wholeList) return drawn;
  const stored = isNumber(post.exerciseCount)
    ? Math.max(0, Math.round(post.exerciseCount))
    : 0;
  return Math.max(drawn, stored - notDone);
}

/**
 * What a lift post's card leads with (owner, 28 November 2026): what the
 * person did, with the drawing smaller beside it. Every lift post led
 * with a large drawing of an exercise, so the feed read as the same
 * picture over and over; Hevy, Strava and Garmin put a session's figures
 * first, and Tonal its volume, large.
 *
 * - `best`: a new best. The strongest of the post's PR moments (Soc15),
 *   by estimated one-rep max, so a squat leads over a curl; else the PR
 *   line a post from before moments carries, which stored the weight
 *   alone.
 * - `set`: the session's lead lift as the post lists it: the exercise
 *   its drawing is of (`liftPostLeadExerciseId`), else the first row with
 *   a weight, else the first with reps. A post stores each exercise's
 *   first set, which its row draws ("4 × 100 kg × 5"), so the lead gives
 *   that set and never calls it a best.
 *
 * Null for a post with nothing to lead with: no best, and no row with
 * figures (the oldest posts stored a summary alone).
 */
export type LiftPostLead =
  | {
      kind: "best";
      exercise: string;
      /** The exercise's id, from the post's row of that name or the
       *  catalogue: its drawing, and a kettlebell's load in lb. */
      exerciseId?: string;
      weightKg: number;
      /** Null on an older post's PR line, which stored no reps. */
      reps: number | null;
      /** The moment it is, which the card's moment rows then leave out so
       *  it is not said twice. Null for an older post's PR line. */
      moment: PostMoment | null;
    }
  | {
      kind: "set";
      exercise: string;
      exerciseId?: string;
      /** 0 for a lift with no load: the body's own, or a timed hold. */
      weightKg: number;
      /** Reps, or seconds where `timed`. */
      reps: number;
      timed: boolean;
      sets: number;
    };

/** The fields of a post that `liftPostLead` reads. */
export interface LiftPostLeadInput {
  /** The post's moments, as read (`postMomentsOf`). */
  moments: readonly PostMoment[];
  exercises?: unknown;
  prHit?: unknown;
  prExercise?: unknown;
  prWeight?: unknown;
}

/** Each row of a post as the set it lists, the ones with reps alone. */
function readSets(exercises: unknown): {
  name: string;
  id?: string;
  sets: number;
  reps: number;
  kg: number;
}[] {
  const rows: ReturnType<typeof readSets> = [];
  for (const item of Array.isArray(exercises) ? exercises : []) {
    const row = readRow(item, "kg");
    if (!row || row === "not done" || !row.structured) continue;
    const reps = Math.round(row.structured.targetReps);
    if (!(reps > 0)) continue;
    const ex = item as Record<string, unknown>;
    rows.push({
      name: row.name,
      id:
        typeof ex.exerciseId === "string" && ex.exerciseId
          ? ex.exerciseId
          : EXERCISES.find((e) => e.name === row.name)?.id,
      sets: Math.round(row.structured.setCount),
      reps,
      kg: Math.max(0, row.structured.targetWeightKg),
    });
  }
  return rows;
}

/** An exercise's id by its name: the post's own row of that name first,
 *  then the catalogue. */
function exerciseIdByName(raw: unknown, name: string): string | undefined {
  for (const item of Array.isArray(raw) ? raw : []) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    if (
      row.name === name &&
      typeof row.exerciseId === "string" &&
      row.exerciseId
    )
      return row.exerciseId;
  }
  return EXERCISES.find((e) => e.name === name)?.id;
}

export function liftPostLead(post: LiftPostLeadInput): LiftPostLead | null {
  let best: Extract<PostMoment, { kind: "pr" }> | null = null;
  for (const moment of post.moments) {
    if (moment.kind !== "pr") continue;
    if (
      !best ||
      epley1RMExact(moment.weightKg, moment.reps) >
        epley1RMExact(best.weightKg, best.reps)
    )
      best = moment;
  }
  if (best) {
    const exerciseId = exerciseIdByName(post.exercises, best.exercise);
    return {
      kind: "best",
      exercise: best.exercise,
      ...(exerciseId ? { exerciseId } : {}),
      weightKg: best.weightKg,
      reps: best.reps,
      moment: best,
    };
  }
  if (
    post.prHit === true &&
    typeof post.prExercise === "string" &&
    post.prExercise.trim() &&
    isNumber(post.prWeight) &&
    post.prWeight > 0
  ) {
    const exercise = post.prExercise.trim();
    const exerciseId = exerciseIdByName(post.exercises, exercise);
    return {
      kind: "best",
      exercise,
      ...(exerciseId ? { exerciseId } : {}),
      weightKg: post.prWeight,
      reps: null,
      moment: null,
    };
  }
  const rows = readSets(post.exercises);
  const leadId = liftPostLeadExerciseId(post.exercises);
  const lead =
    (leadId ? rows.find((row) => row.id === leadId) : undefined) ??
    rows.find((row) => row.kg > 0) ??
    rows[0];
  if (!lead) return null;
  return {
    kind: "set",
    exercise: lead.name,
    ...(lead.id ? { exerciseId: lead.id } : {}),
    weightKg: lead.kg,
    reps: lead.reps,
    timed: isTimedExerciseId(lead.id),
    sets: lead.sets,
  };
}

/**
 * A post's lifts for its share card: each row's own set, and for the best
 * the post leads with, the weight and reps it was a best at, since the
 * row beside it holds only the first set. A best stored without its reps
 * (an older post's line) is not called one there.
 */
export function liftPostShareLifts(post: LiftPostLeadInput): ShareCardLift[] {
  const lead = liftPostLead(post);
  const best =
    lead?.kind === "best" && lead.reps !== null
      ? { name: lead.exercise, kg: lead.weightKg, reps: lead.reps }
      : null;
  return shareCardLifts(
    readSets(post.exercises).map((row) => {
      const at = best?.name === row.name ? best : row;
      return {
        name: row.name,
        ...(row.id ? { exerciseId: row.id } : {}),
        bestWeight: at.kg,
        bestReps: at.reps,
        ...(isTimedExerciseId(row.id) ? { repUnit: "seconds" } : {}),
      };
    }),
    best ? [best.name] : []
  );
}

/**
 * The drawing a lift post carries: the first exercise done that has a
 * card cut-out, which the post's own order makes the session's lead lift.
 * Older posts carry no ids, and the catalogue names the lift; they can
 * list an exercise with no set done, which is passed over. Null when no
 * exercise on the post has a drawing.
 */
export function liftPostLeadArt(raw: unknown): FormArtCutout | null {
  const id = liftPostLeadExerciseId(raw);
  return id ? getFormArtCutout(id) : null;
}

/** The id of the lift `liftPostLeadArt` draws, for a post that stores the
 *  lead lift rather than its exercises (a Space post's attached workout). */
export function liftPostLeadExerciseId(raw: unknown): string | null {
  if (!Array.isArray(raw)) return null;
  for (const item of raw) {
    if (!item || typeof item !== "object" || !liftPostRowDone(item)) continue;
    const ex = item as Record<string, unknown>;
    const id =
      typeof ex.exerciseId === "string" && ex.exerciseId
        ? ex.exerciseId
        : typeof ex.name === "string"
          ? EXERCISES.find((e) => e.name === ex.name)?.id
          : undefined;
    if (id && getFormArtCutout(id)) return id;
  }
  return null;
}

/**
 * Multi-rep-range PR tracking.
 * Buckets: 1RM, 3RM, 5RM, 8RM, 10RM+
 * Only fires after the user has ≥3 sessions with that exercise.
 *
 * PR map is persisted to Firestore (users/{uid}/stats/prMap)
 * after each workout for complete history beyond the 50-session window.
 */
import { isSetEligibleForStrengthPr } from "@/features/program/sessionSetPolicy";
import { epley1RMExact } from "@/lib/analytics";
import type { LiftUnit } from "@/lib/liftLoad";
import { formatKitLoad } from "@/features/program/loadSteps";

export type RepBucket = "1rm" | "3rm" | "5rm" | "8rm" | "10rm";

export interface ExercisePR {
  weight: number;
  reps: number;
  date: string;
}

export type PRMap = Record<string, Record<RepBucket, ExercisePR | null>>;

export function getRepBucket(reps: number): RepBucket {
  if (reps <= 1) return "1rm";
  if (reps <= 3) return "3rm";
  if (reps <= 5) return "5rm";
  if (reps <= 8) return "8rm";
  return "10rm";
}

export function repBucketLabel(bucket: RepBucket): string {
  switch (bucket) {
    case "1rm":
      return "1-Rep Max";
    case "3rm":
      return "3-Rep Max";
    case "5rm":
      return "5-Rep Max";
    case "8rm":
      return "8-Rep Max";
    case "10rm":
      return "10+ Rep Max";
  }
}

const EMPTY_BUCKETS: Record<RepBucket, ExercisePR | null> = {
  "1rm": null,
  "3rm": null,
  "5rm": null,
  "8rm": null,
  "10rm": null,
};

/**
 * Rebuilds the rep-bucket PR map from workout history.
 *
 * Filters with the SAME predicate the live path uses
 * (`isSetEligibleForStrengthPr`): no warm-ups, no timed holds. The live
 * gate alone was not enough, because this rebuild REPLACES the live-built
 * map whenever `stats/prMap` is missing or legacy — so records the live
 * path refused to create came back on the next rebuild, and two of them
 * were user-visible:
 *
 *   - A timed hold seeded rep-bucket records (a 20 kg / 60 s weighted
 *     plank filed under "10+ Rep Max"), which the compare sheet then
 *     displayed and the post-session persist wrote to the account. The
 *     app has already ruled a hold is not a rep-max anywhere it had
 *     been told (ExerciseHistory says "Longest hold"; the live PR gate
 *     refuses one).
 *   - A warm-up could seed a record that then SUPPRESSED a real PR: a
 *     historical 60 kg warm-up outranks today's 55 kg working set, so
 *     the working set fires nothing — the same phantom-suppression
 *     class as the malformed-set guard below, reached via honest data.
 *
 * A set with no `type` counts as working — pre-D2 documents carry none,
 * and that has always been the documented default (`src/lib/export.ts`).
 * Drop sets and failure sets stay ELIGIBLE, deliberately: the predicate's
 * own docblock distinguishes PR eligibility from progression eligibility
 * on exactly that axis, and excluding them here would erase real records.
 */
export function buildPRMap(
  workouts: {
    exercises: {
      exerciseName: string;
      repUnit?: "reps" | "seconds";
      sets: { weightKg: number; reps: number; type?: string }[];
    }[];
    date: string;
  }[]
): PRMap {
  const map: PRMap = {};
  for (const w of workouts) {
    for (const ex of w.exercises) {
      if (ex.repUnit === "seconds") continue;
      if (!map[ex.exerciseName]) map[ex.exerciseName] = { ...EMPTY_BUCKETS };
      for (const set of ex.sets) {
        if (!isSetEligibleForStrengthPr(set.type ?? "working", ex.repUnit)) {
          continue;
        }
        // Malformed legacy sets mint PHANTOM records that then suppress real
        // PRs forever (probe sweep 2026-08-05, verifier-confirmed):
        // `undefined <= 0` is false, so a set missing weightKg passed this
        // guard and recorded {weight: undefined} — every later real set
        // fails both `weight > undefined` and the tiebreak, blocking the
        // bucket permanently. And getRepBucket(undefined) returns "10rm"
        // (all <= comparisons false), filing a real weight under a phantom
        // bucket. A record needs BOTH fields real and positive.
        if (
          !Number.isFinite(set.weightKg) ||
          set.weightKg <= 0 ||
          !Number.isFinite(set.reps) ||
          set.reps <= 0
        ) {
          continue;
        }
        const bucket = getRepBucket(set.reps);
        const current = map[ex.exerciseName][bucket];
        // Retain the strongest estimate in each range, using the same
        // comparison as the live writer and recognition.
        if (
          !current ||
          epley1RMExact(set.weightKg, set.reps) >
            epley1RMExact(current.weight, current.reps)
        ) {
          map[ex.exerciseName][bucket] = {
            weight: set.weightKg,
            reps: set.reps,
            date: w.date,
          };
        }
      }
    }
  }
  return map;
}

/**
 * Advance the per-exercise session counts after a completed session.
 *
 * THE COUNTS MUST GROW OR THE CELEBRATIONS NEVER FIRE. `checkSetPR` /
 * `checkVolumePR` gate on `sessionCounts[name] >= 3` — a deliberate
 * "you've done this at least 3 times before" floor so a first attempt
 * doesn't spray confetti. WorkoutSession loaded the persisted counts,
 * never incremented them, and persisted the identical object back — so
 * once the stats doc existed, a new user froze at counts ≤ 2 and the
 * gate NEVER opened: no set-PR, no volume-PR, for anyone whose doc was
 * created before their third session, permanently. (Probe-measured
 * 2026-08-05: ten sessions of monotonically heavier bench, checkSetPR
 * null on every one, doc still `{Bench: 1}` at the end.) Any exercise
 * adopted after the doc existed froze at 0 the same way. The only path
 * that ever grew counts was the legacy rebuild-from-history, which is
 * skipped precisely when the doc exists.
 *
 * Pure and non-mutating; counts only ever go UP here (the floor of the
 * merge is the persisted value, so a partial history can't shrink
 * anyone's standing). Frozen production docs self-heal: three sessions
 * after this ships, the gate opens — no migration.
 */
export function bumpSessionCounts(
  counts: Record<string, number>,
  trainedExerciseNames: readonly string[]
): Record<string, number> {
  const next = { ...counts };
  for (const name of new Set(trainedExerciseNames)) {
    next[name] = (next[name] || 0) + 1;
  }
  return next;
}

export interface SetPR {
  /** Session-only row identity; not stored in the PR map. */
  setKey?: string;
  kind: "best" | "bucket-first";
  bucket: RepBucket;
  weight: number;
  reps: number;
  /** The best this set had to beat, which can be an earlier set of the
   *  same session. */
  previousBest: ExercisePR | null;
  /** Session-only: the exercise's best as the session started. The finish
   *  screen sums the session up against it, since `previousBest` after a
   *  few rising sets is only the set before. */
  bestBeforeSession?: ExercisePR | null;
}

/** The exercise's best set across its rep ranges, by estimated one-rep
 *  max: the set a new best has to beat. */
export function exerciseBest(
  prMap: PRMap,
  exerciseName: string
): ExercisePR | null {
  return Object.values(prMap[exerciseName] ?? {}).reduce<ExercisePR | null>(
    (best, record) => {
      if (
        !record ||
        !Number.isFinite(record.weight) ||
        !Number.isFinite(record.reps)
      )
        return best;
      return !best ||
        epley1RMExact(record.weight, record.reps) >
          epley1RMExact(best.weight, best.reps)
        ? record
        : best;
    },
    null
  );
}

/** Keep rep-range history independently of whether the set earns recognition. */
export function recordSetBest(
  map: PRMap,
  name: string,
  record: ExercisePR
): PRMap {
  if (
    !Number.isFinite(record.weight) ||
    !Number.isFinite(record.reps) ||
    record.weight <= 0 ||
    record.reps <= 0
  )
    return map;
  const bucket = getRepBucket(record.reps);
  const previous = map[name]?.[bucket];
  if (
    previous &&
    epley1RMExact(record.weight, record.reps) <=
      epley1RMExact(previous.weight, previous.reps)
  )
    return map;
  return {
    ...map,
    [name]: { ...(map[name] ?? EMPTY_BUCKETS), [bucket]: record },
  };
}

export function checkSetPR(
  exerciseName: string,
  weight: number,
  reps: number,
  prMap: PRMap,
  sessionCounts: Record<string, number>,
  minSessions: number = 3
): SetPR | null {
  if (
    !Number.isFinite(weight) ||
    !Number.isFinite(reps) ||
    weight <= 0 ||
    reps <= 0
  )
    return null;
  if ((sessionCounts[exerciseName] || 0) < minSessions) return null;
  const bucket = getRepBucket(reps);
  const current = prMap[exerciseName]?.[bucket];
  const previousBest = exerciseBest(prMap, exerciseName);
  if (
    previousBest &&
    epley1RMExact(weight, reps) >
      epley1RMExact(previousBest.weight, previousBest.reps)
  ) {
    return { kind: "best", bucket, weight, reps, previousBest };
  }
  if (!current)
    return { kind: "bucket-first", bucket, weight, reps, previousBest };
  return null;
}

export interface LiveSetPRPreview {
  previousBest: ExercisePR;
  bucket: RepBucket;
}

/**
 * Live threshold preview while the lifter dials weight or reps before
 * logging the set. Reuses `checkSetPR` verbatim so the preview only
 * lights up when completing this exact set will earn a real all-time
 * "best" moment (never warm-ups, timed holds, bucket-firsts, or
 * exercises below the 3-session floor).
 */
export function liveSetPRPreview(params: {
  exerciseName: string;
  setType?: string;
  repUnit?: "reps" | "seconds";
  weight: number;
  reps: number;
  completed?: boolean;
  prMap: PRMap;
  sessionCounts: Record<string, number>;
  minSessions?: number;
}): LiveSetPRPreview | null {
  const {
    exerciseName,
    setType,
    repUnit,
    weight,
    reps,
    completed = false,
    prMap,
    sessionCounts,
    minSessions = 3,
  } = params;
  if (completed || !exerciseName) return null;
  if (!isSetEligibleForStrengthPr(setType ?? "working", repUnit)) return null;
  const pr = checkSetPR(
    exerciseName,
    weight,
    reps,
    prMap,
    sessionCounts,
    minSessions
  );
  if (!pr || pr.kind !== "best" || !pr.previousBest) return null;
  return { previousBest: pr.previousBest, bucket: pr.bucket };
}

/** The sentence under a new best, its loads in the lifter's unit. */
export function setPRDescription(
  result: SetPR,
  unit: LiftUnit,
  exerciseId?: string
): string {
  const previous = result.previousBest;
  const load = (kg: number) => formatKitLoad(kg, unit, exerciseId);
  if (result.kind === "best" && previous) {
    return `${load(result.weight)} × ${result.reps} is a new best (was ${load(previous.weight)} × ${previous.reps}).`;
  }
  if (!previous)
    return `First logged at ${load(result.weight)} × ${result.reps}.`;
  const range: Record<RepBucket, string> = {
    "1rm": "1 rep",
    "3rm": "2–3 reps",
    "5rm": "4–5 reps",
    "8rm": "6–8 reps",
    "10rm": "9+ reps",
  };
  return `First time at ${range[result.bucket]}. Your best stays ${load(previous.weight)} × ${previous.reps}.`;
}

/* ================================
   SESSION-VOLUME PR (backlog #2, three-axis PR — Green, bench manual B1)
   Third axis: most total work (kg × reps) for an exercise in one session.
   Presentation policy: one celebration toast, no mechanism talk.
================================ */

export interface VolumeBest {
  volume: number;
  date: string;
}

export type VolumeBestMap = Record<string, VolumeBest>;

/** Sum of weight×reps over the given sets; zero-weight sets contribute 0. */
export function exerciseSessionVolume(
  sets: { weightKg: number; reps: number }[]
): number {
  return sets.reduce(
    (sum, s) =>
      s.weightKg > 0 && s.reps > 0 ? sum + s.weightKg * s.reps : sum,
    0
  );
}

/**
 * Best single-session volume per exercise across the workout history.
 *
 * Timed exercises are EXCLUDED, not scored differently. A hold's `reps` is
 * a duration, so weight × reps is not a weight moved — and the app already
 * has an answer for what a hold's best session means: ExerciseHistory
 * headlines "Longest hold" and picks its top set by duration. Volume is
 * simply not the axis for them, which is why the metric isn't even offered
 * there and why `isSetEligibleForStrengthPr` refuses a volume PR for one.
 *
 * This map is the last place that hadn't been told. It is PERSISTED
 * (`users/{uid}/stats/prMap.volumeBest`), so an unscored hold wasn't inert
 * — it wrote a weight×seconds figure under the name "volume" and kept it
 * there for whatever reads the map next.
 *
 * Warm-up sets are not volume either: the same predicate as `buildPRMap`
 * and the live session, so a rebuilt best is one a session can beat.
 */
export function buildVolumeBest(
  workouts: {
    exercises: {
      exerciseName: string;
      repUnit?: "reps" | "seconds";
      sets: { weightKg: number; reps: number; type?: string }[];
    }[];
    date: string;
  }[]
): VolumeBestMap {
  const best: VolumeBestMap = {};
  for (const w of workouts) {
    for (const ex of w.exercises) {
      if (ex.repUnit === "seconds") continue;
      const vol = exerciseSessionVolume(
        ex.sets.filter((set) =>
          isSetEligibleForStrengthPr(set.type ?? "working", ex.repUnit)
        )
      );
      if (vol > 0 && vol > (best[ex.exerciseName]?.volume ?? 0)) {
        best[ex.exerciseName] = { volume: vol, date: w.date };
      }
    }
  }
  return best;
}

/**
 * The volume-best map after a completed session, given the map loaded at
 * session start.
 *
 * Extracted from `WorkoutSession`'s persist block, which is where the
 * result is written to `users/{uid}/stats/prMap`. It lived inline in a
 * ~1900-line component with no test file, so the rule below could not be
 * exercised at all — the same reason `exerciseFromRoutine` moved out.
 *
 * `sets` must already be filtered to the completed, non-warm-up ones: the
 * caller owns the session-log shape, and `exerciseSessionVolume` takes
 * plain weight/reps pairs for the same reason.
 *
 * A timed exercise DELETES its entry rather than merely skipping it. The
 * map is carried forward by spreading the loaded copy, so skipping would
 * preserve a bogus weight×seconds figure written before this rule existed,
 * indefinitely. Deleting lets it shed the next time the movement is
 * actually trained.
 */
export function nextVolumeBest(
  current: VolumeBestMap,
  entries: {
    name: string;
    repUnit?: "reps" | "seconds";
    sets: { weightKg: number; reps: number }[];
  }[],
  date: string
): VolumeBestMap {
  const next: VolumeBestMap = { ...current };
  for (const entry of entries) {
    if (!entry.name) continue;
    if (entry.repUnit === "seconds") {
      delete next[entry.name];
      continue;
    }
    const vol = exerciseSessionVolume(entry.sets);
    if (vol > 0 && vol > (next[entry.name]?.volume ?? 0)) {
      next[entry.name] = { volume: vol, date };
    }
  }
  return next;
}

/**
 * Same gating philosophy as checkSetPR: needs history depth (minSessions)
 * so day-one sessions don't spray celebrations, and zero volume never fires
 * (bodyweight/uncalibrated work has no volume identity).
 */
export function checkVolumePR(
  exerciseName: string,
  sessionVolume: number,
  volumeBest: VolumeBestMap,
  sessionCounts: Record<string, number>,
  minSessions: number = 3
): boolean {
  if (sessionVolume <= 0) return false;
  if ((sessionCounts[exerciseName] || 0) < minSessions) return false;
  const current = volumeBest[exerciseName];
  return !current || sessionVolume > current.volume;
}

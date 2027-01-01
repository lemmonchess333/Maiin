/**
 * Data layer for the Weekly Review (Rev1). Fetch-on-open assembly — no
 * listeners, no new storage. All behavioural rules live in the pure
 * view-model (src/lib/weeklyReviewViewModel.ts); this module only reads
 * Firestore and adapts doc shapes.
 *
 * Cost profile (per the lock): the full review fetch runs only when the
 * page opens (~a week of small docs + two perf docs + PR baseline). The
 * ENTRY eligibility check is a handful of limit(1) probes, cached in
 * sessionStorage per (uid, week) so Home/Analytics mounts don't re-read.
 */
import { useCallback, useEffect, useState } from "react";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  where,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useAuth } from "@/lib/auth";
import { weekKeyMinusN } from "@/lib/performanceEngine";
import {
  probeHasDoc,
  probeReviewEligibility,
  reviewedWeekKey,
} from "@/lib/reviewEligibility";
import {
  buildWeeklyReview,
  weekBounds,
  type LiftWeekBest,
  type RunWeekBest,
  type WeekBest,
  type WeeklyReview,
  type WeeklyReviewData,
} from "@/lib/weeklyReviewViewModel";
import { epley1RMExact } from "@/lib/analytics";
import { workoutTonnageKg } from "@/hooks/useWorkouts";
import { resolveSnapshotCalorieTarget } from "@/lib/adaptiveTarget";
import { averageToldCalories } from "@/lib/taperNutrition";
import { isFoodDay } from "@/lib/foodDay";
import { useSubscription } from "@/lib/subscription";
import { isPaceEligible, isVolumeEligible } from "@/lib/runStatsEligibility";
import type { ProgramState } from "@/features/program/programTypes";
import { fetchSavedRuns, type SavedRun } from "@/lib/savedRuns";
import { runEffortSeconds } from "@/lib/runEfforts";
import {
  FASTEST_EFFORT_METERS,
  LONGEST_RUN_MIN_EARLIER,
} from "@/lib/postMoments";
import { fetchSavedWorkouts, type Workout } from "@/lib/savedWorkouts";
import { weekName, type WeekName } from "@/lib/weekName";
import {
  buildPRMap,
  checkSetPR,
  recordSetBest,
  type ExercisePR,
  type PRMap,
} from "@/lib/prTracking";
import { isSetEligibleForStrengthPr } from "@/features/program/sessionSetPolicy";
import { fetchBodyweightLogs } from "@/lib/api";
import { isActiveMealDoc } from "@/lib/mealTotals";
import { easeOffFits, type LighterWeekDoc } from "@/lib/lighterWeekOffer";
import { trainedMoreThanUsual } from "@/lib/performanceWeekBreakdown";
import { logger } from "@/lib/logger";
import { readString, remove, scopedKey, writeString } from "@/lib/localStore";
import { startDayKey } from "@/lib/startDay";
import {
  runDaysMarkedDone,
  missedOnlySkippedRuns,
  trainingWeek,
  type TrainingWeekInput,
} from "@/lib/trainingWeek";
import {
  resolveDeloadRecommended,
  resolveLoadBand,
} from "@/lib/performanceDocFields";

/* The reviewed week, the viewed key and the eligibility probes live in
   lib/reviewEligibility, which the Monday notification reads too. */
export {
  probeReviewEligibility,
  reviewedWeekKey,
  reviewViewedKey,
} from "@/lib/reviewEligibility";

/* Matches useUserPRMap's bound — ~3 months of heavy logging. The PR
 * baseline is honest within the same window the rest of the app uses. */
const PR_BASELINE_LIMIT = 200;

interface WorkoutDocLite {
  date: string;
  exercises: {
    exerciseId?: string;
    exerciseName: string;
    repUnit?: "reps" | "seconds";
    sets: { weightKg: number; reps: number; type?: string }[];
  }[];
}

/** The exercise's best across every rep range, as `checkSetPR` finds it. */
function exerciseBest(map: PRMap, exerciseName: string): ExercisePR | null {
  let top: ExercisePR | null = null;
  for (const record of Object.values(map[exerciseName] ?? {})) {
    if (
      record &&
      (!top ||
        epley1RMExact(record.weight, record.reps) >
          epley1RMExact(top.weight, top.reps))
    ) {
      top = record;
    }
  }
  return top;
}

/** How a count of new bests treats what has nothing before the period. */
interface NewBestsOptions {
  /** Measure it from where it began inside the period. A month or a year
   *  asks for this: a first year has nothing before it at all, and each of
   *  its bests would be a step up from nowhere. A week does not. */
  fromFirst?: boolean;
}

/**
 * The week's new bests: how many the sessions set, and the one that
 * moved furthest past the exercise's best from before the week (by
 * estimated one-rep max, the measure the bests are judged on), for the
 * recap's Best moment card. Ties go to the later session.
 *
 * The recap speaks for the whole week, so it counts bests as the finish
 * screen does, once per exercise and rep range, and measures each one
 * against where the week started. Beating the bench best on Monday and
 * again on Thursday is one new best, and the card names Thursday's.
 *
 * Whether a set fired is still judged against the running record, as
 * its session judged it, so a set the week had already beaten counts
 * for nothing even when it clears the best from before the week.
 */
export function weekNewBests(
  baseline: WorkoutDocLite[],
  weekWorkouts: WorkoutDocLite[],
  { fromFirst = false }: NewBestsOptions = {}
): { count: number; best: LiftWeekBest | null } {
  const beforeWeek = buildPRMap(baseline);
  /* Each exercise's best as its first session of the period ended. */
  const began = new Map<string, ExercisePR>();
  let map = beforeWeek;
  const sessionCounts: Record<string, number> = {};
  for (const w of baseline) {
    for (const ex of w.exercises) {
      sessionCounts[ex.exerciseName] =
        (sessionCounts[ex.exerciseName] || 0) + 1;
    }
  }
  /* `${exerciseName}:${bucket}`, the finish screen's key for a best. */
  const fired = new Set<string>();
  let best: LiftWeekBest | null = null;
  let bestGain = -Infinity;
  const chronological = [...weekWorkouts].sort((a, b) =>
    a.date.localeCompare(b.date)
  );
  for (const w of chronological) {
    for (const ex of w.exercises) {
      for (const set of ex.sets) {
        /* The gate the live session applies before celebrating a PR —
           replayed here because this count is a CLAIM about that week's
           sessions. Without it the recap counted PRs the sessions
           themselves refused to fire: a warm-up that happened to beat a
           bucket, and a hold whose longer duration read as
           same-weight-more-reps. Absent `type` means working (pre-D2
           docs; export.ts's documented default). */
        if (!isSetEligibleForStrengthPr(set.type ?? "working", ex.repUnit)) {
          continue;
        }
        const bucket = checkSetPR(
          ex.exerciseName,
          set.weightKg,
          set.reps,
          map,
          sessionCounts
        );
        if (bucket?.kind === "best") {
          fired.add(`${ex.exerciseName}:${bucket.bucket}`);
          /* A later best of an exercise had to beat the earlier ones to
             fire, so against this fixed starting point the week's top
             best of each exercise is also its biggest gain. */
          const previous =
            exerciseBest(beforeWeek, ex.exerciseName) ??
            (fromFirst ? (began.get(ex.exerciseName) ?? null) : null);
          const gain = previous
            ? epley1RMExact(set.weightKg, set.reps) /
                epley1RMExact(previous.weight, previous.reps) -
              1
            : 0;
          if (gain >= bestGain) {
            bestGain = gain;
            best = {
              exerciseId: ex.exerciseId ?? null,
              exerciseName: ex.exerciseName,
              weight: set.weightKg,
              reps: set.reps,
              date: w.date,
              previous: previous
                ? {
                    weight: previous.weight,
                    reps: previous.reps,
                    date: previous.date,
                  }
                : null,
            };
          }
        }
        map = recordSetBest(map, ex.exerciseName, {
          weight: set.weightKg,
          reps: set.reps,
          date: w.date,
        });
      }
    }
    for (const ex of w.exercises) {
      sessionCounts[ex.exerciseName] =
        (sessionCounts[ex.exerciseName] || 0) + 1;
      const first = exerciseBest(map, ex.exerciseName);
      if (first && !began.has(ex.exerciseName))
        began.set(ex.exerciseName, first);
    }
  }
  return { count: fired.size, best };
}

type RunBestDoc = Pick<
  SavedRun,
  | "day"
  | "distance"
  | "duration"
  | "avgPace"
  | "activityType"
  | "place"
  | "isInvalid"
  | "savedAnyway"
  | "bestEfforts"
  | "kmSplitSeconds"
>;

/**
 * The week's new running bests: fastest 1K / 5K / 10K efforts (using the
 * same `runEffortSeconds` and outdoor `isPaceEligible` rules as Bests and
 * RunSummary) and a new longest run once the runner has at least
 * `LONGEST_RUN_MIN_EARLIER` prior eligible runs. Counts each category once
 * per week and picks the largest fractional gain for the recap's Best moment.
 */
export function weekNewRunBests(
  baselineRuns: readonly RunBestDoc[],
  weekRuns: readonly RunBestDoc[],
  { fromFirst = false }: NewBestsOptions = {}
): { count: number; best: RunWeekBest | null; gain: number } {
  const baselineVol = baselineRuns.filter((r) => isVolumeEligible(r));
  const baselinePace = baselineRuns.filter((r) => isPaceEligible(r));

  const baselineFastest = new Map<number, { seconds: number; date: string }>();
  for (const run of baselinePace) {
    for (const meters of FASTEST_EFFORT_METERS) {
      const sec = runEffortSeconds(run, meters);
      if (sec === null) continue;
      const cur = baselineFastest.get(meters);
      if (!cur || sec < cur.seconds) {
        baselineFastest.set(meters, { seconds: sec, date: run.day });
      }
    }
  }

  let longest: { meters: number; date: string } | null = null;
  for (const run of baselineVol) {
    if (!longest || run.distance > longest.meters) {
      longest = { meters: run.distance, date: run.day };
    }
  }
  let volumeRuns = baselineVol.length;
  let baselineLongest = volumeRuns >= LONGEST_RUN_MIN_EARLIER ? longest : null;

  const runningFastest = new Map<number, number>();
  for (const [m, rec] of baselineFastest.entries()) {
    runningFastest.set(m, rec.seconds);
  }
  let runningLongest = baselineLongest?.meters ?? Infinity;

  const fired = new Set<string>();
  let best: RunWeekBest | null = null;
  let bestGain = -Infinity;

  const chronological = [...weekRuns].sort((a, b) =>
    a.day.localeCompare(b.day)
  );
  for (const run of chronological) {
    if (isPaceEligible(run)) {
      for (const meters of FASTEST_EFFORT_METERS) {
        const prev = baselineFastest.get(meters);
        const sec = runEffortSeconds(run, meters);
        if (!prev) {
          if (fromFirst && sec !== null) {
            baselineFastest.set(meters, { seconds: sec, date: run.day });
            runningFastest.set(meters, sec);
          }
          continue;
        }
        const toBeat = runningFastest.get(meters);
        if (sec !== null && toBeat !== undefined && sec < toBeat) {
          runningFastest.set(meters, sec);
          fired.add(`effort:${meters}`);
          const gain = (prev.seconds - sec) / prev.seconds;
          if (gain >= bestGain) {
            bestGain = gain;
            best = {
              kind: "run",
              metric: "fastestEffort",
              meters,
              seconds: sec,
              date: run.day,
              previous: {
                meters,
                seconds: prev.seconds,
                date: prev.date,
              },
            };
          }
        }
      }
    }

    if (
      baselineLongest &&
      isVolumeEligible(run) &&
      run.distance > runningLongest
    ) {
      runningLongest = run.distance;
      fired.add("longest");
      const gain =
        (run.distance - baselineLongest.meters) / baselineLongest.meters;
      if (gain >= bestGain) {
        bestGain = gain;
        best = {
          kind: "run",
          metric: "longestRun",
          meters: run.distance,
          date: run.day,
          previous: {
            meters: baselineLongest.meters,
            date: baselineLongest.date,
          },
        };
      }
    } else if (!baselineLongest && fromFirst && isVolumeEligible(run)) {
      if (!longest || run.distance > longest.meters) {
        longest = { meters: run.distance, date: run.day };
      }
      volumeRuns += 1;
      if (volumeRuns >= LONGEST_RUN_MIN_EARLIER) {
        baselineLongest = longest;
        runningLongest = longest.meters;
      }
    }
  }

  return { count: fired.size, best, gain: bestGain };
}

/* ── Entry eligibility (Home row + Analytics row) ─────────────── */

export type ReviewEligibility = "unknown" | "none" | "eligible";

/** The latest week this phone has seen a review for. */
const knownKey = (uid: string) => scopedKey("tropos.review.known", uid);

function eligCacheKey(uid: string, weekKey: string): string {
  return `tropos.review.elig:${uid}:${weekKey}`;
}

/**
 * Would the review render for the reviewed week? "eligible" covers both
 * the normal AND quiet variants (quiet needs the established check).
 * Cached per (uid, week) in sessionStorage so the probes run once each time
 * the app is opened. That a week has a review is kept on the phone too, so
 * Home draws its link with the week card: known a moment later, the link
 * wrapped the line it sits on and moved the cards under it. It is asked again
 * behind that, in case the week's sessions have gone.
 */
interface ReviewAnswer {
  /** Whose review, of which week: an answer speaks for no other. */
  about: string | null;
  eligibility: ReviewEligibility;
  /** The probes have answered since the app was opened. */
  asked: boolean;
}

/** What this phone knows before the probes answer. */
function knownAnswer(uid: string | null, weekKey: string): ReviewAnswer {
  if (!uid) return { about: null, eligibility: "unknown", asked: false };
  const about = `${uid}:${weekKey}`;
  try {
    const cached = sessionStorage.getItem(eligCacheKey(uid, weekKey));
    if (cached === "none" || cached === "eligible")
      return { about, eligibility: cached, asked: true };
  } catch {
    /* private mode — probe below */
  }
  return {
    about,
    eligibility: readString(knownKey(uid)) === weekKey ? "eligible" : "unknown",
    asked: false,
  };
}

export function useReviewEligibility(): {
  eligibility: ReviewEligibility;
  weekKey: string;
} {
  const { user } = useAuth();
  const weekKey = reviewedWeekKey();
  const uid = user?.uid ?? null;
  const [answer, setAnswer] = useState(() => knownAnswer(uid, weekKey));
  /* Home stays mounted, and iPhone apps stay in memory: left open over
     Sunday night, the week that has just ended is asked about afresh. */
  const about = uid ? `${uid}:${weekKey}` : null;
  /* The new week's answer from this render on: handed the old week's once
     more, Home settled its Monday on it. */
  let current = answer;
  if (answer.about !== about) {
    current = knownAnswer(uid, weekKey);
    setAnswer(current);
  }
  const { eligibility, asked } = current;

  useEffect(() => {
    if (!user || asked) return;
    let cancelled = false;
    (async () => {
      try {
        const result = await probeReviewEligibility(user.uid, weekKey);
        if (!cancelled) {
          setAnswer({
            about: `${user.uid}:${weekKey}`,
            eligibility: result,
            asked: true,
          });
          if (result === "eligible") writeString(knownKey(user.uid), weekKey);
          else if (readString(knownKey(user.uid)) === weekKey)
            remove(knownKey(user.uid));
          try {
            sessionStorage.setItem(eligCacheKey(user.uid, weekKey), result);
          } catch {
            /* private mode — recompute next mount */
          }
        }
      } catch (err) {
        logger.warn("[useReviewEligibility] probe failed", err);
        // Fail closed for a nicety row, unless this phone knows of the review.
        if (!cancelled)
          setAnswer((before) => ({
            ...before,
            eligibility:
              before.eligibility === "eligible" ? "eligible" : "none",
            asked: true,
          }));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user, weekKey, asked]);

  return { eligibility, weekKey };
}

/* ── Full review fetch (the page) ─────────────────────────────── */

/** The reviewed week itself, for the pages that show its sessions. */
export interface ReviewedWeek {
  /** "Week nine" (`weekName`), as Home's row names it. */
  name: WeekName;
  workouts: readonly Workout[];
  runs: readonly SavedRun[];
  /** Days whose planned run was marked done by hand (`runDaysMarkedDone`). */
  markedRunDays: readonly string[];
}

interface WeeklyReviewState {
  loading: boolean;
  review: WeeklyReview | null;
  week: ReviewedWeek | null;
  weekKey: string;
  /** The read failed: not the same as a week with nothing to review. */
  failed: boolean;
}

interface UseWeeklyReviewResult extends WeeklyReviewState {
  retry: () => void;
}

export function useWeeklyReview(): UseWeeklyReviewResult {
  const { user, profile } = useAuth();
  const { isPro } = useSubscription();
  const weekKey = reviewedWeekKey();
  const [state, setState] = useState<WeeklyReviewState>({
    loading: true,
    review: null,
    week: null,
    weekKey,
    failed: false,
  });
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => {
    setState((s) => ({ ...s, loading: true, failed: false }));
    setAttempt((n) => n + 1);
  }, []);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    (async () => {
      try {
        const { start, end } = weekBounds(weekKey);
        // Performance docs are keyed by COMPUTE date (PI1a), not week
        // start. The doc named after this week's Monday is the compute
        // from the week's first morning — LAST week's number — and on
        // many days no doc carries that exact id at all. The compute that
        // summarises the reviewed week landed after it ended: the latest
        // in (weekKey, weekKey + 7d]. The previous week's is the latest
        // at or before weekKey. Read by range, never by id.
        const nextKey = weekKeyMinusN(weekKey, -1);
        // The week before, for "2 more than the week before": its runs
        // here, its lifts from the PR baseline below, which reads the
        // latest sessions before this week.
        const beforeKey = weekKeyMinusN(weekKey, 1);
        const before = weekBounds(beforeKey);

        const [
          weekWorkoutDocs,
          savedRuns,
          mealsSnap,
          weighIns,
          perfSnap,
          prevPerfSnap,
          baselineDocs,
          programStateSnap,
          recentRunDocs,
        ] = await Promise.all([
          // The week's workouts and runs through their one readers, with
          // any finished on this phone and not yet synced.
          fetchSavedWorkouts(user.uid, { since: start, until: end }),
          // The week's runs by their Lift3 day, through the saved-run
          // reader: runs saved before `date` existed are no longer left out.
          fetchSavedRuns(user.uid, { since: start, until: end }),
          getDocs(
            query(
              collection(db, "users", user.uid, "meals"),
              where("date", ">=", start),
              where("date", "<=", end)
            )
          ),
          // The weight line is the only one that needs these: without them
          // the review leaves it out.
          fetchBodyweightLogs(user.uid).catch(() => []),
          getDocs(
            query(
              collection(db, "users", user.uid, "performance"),
              where("weekKey", ">", weekKey),
              where("weekKey", "<=", nextKey),
              orderBy("weekKey", "desc"),
              limit(1)
            )
          ),
          getDocs(
            query(
              collection(db, "users", user.uid, "performance"),
              where("weekKey", "<=", weekKey),
              orderBy("weekKey", "desc"),
              limit(1)
            )
          ),
          fetchSavedWorkouts(user.uid, {
            latest: PR_BASELINE_LIMIT,
            before: start,
          }),
          getDoc(doc(db, "users", user.uid, "programState", "current")),
          // Latest runs up to PR_BASELINE_LIMIT cover both the week before
          // and the pre-week baseline for running PBs without an extra query.
          fetchSavedRuns(user.uid, { latest: PR_BASELINE_LIMIT }),
        ]);
        if (cancelled) return;

        const baselineRuns = recentRunDocs.filter((r) => r.day < start);
        const runsBefore = baselineRuns.filter(
          (r) => r.day >= before.start && r.day <= before.end
        );

        const workouts = weekWorkoutDocs.map((w) => ({
          date: w.date,
          tonnageKg: workoutTonnageKg(w),
        }));

        const runs = savedRuns.map((run) => ({
          date: run.day,
          distanceMeters: run.distance,
          eligible: isVolumeEligible(run),
        }));

        // One entry per day with ≥1 active (non-deleted) meal.
        const byDay = new Map<string, number>();
        for (const d of mealsSnap.docs) {
          const m = d.data() as Record<string, unknown>;
          // HOME-MEALS-01 via the shared predicate — this was a correct
          // hand-written copy of the rule, which is exactly how a rule
          // ends up with several owners and one of them drifts.
          if (!isActiveMealDoc(m)) continue;
          if (typeof m.date !== "string") continue;
          const cals =
            typeof m.totalCalories === "number" ? m.totalCalories : 0;
          byDay.set(m.date, (byDay.get(m.date) || 0) + cals);
        }
        const mealDays = [...byDay.entries()].map(([date, calories]) => ({
          date,
          calories,
        }));

        const perfData = perfSnap.empty
          ? null
          : (perfSnap.docs[0].data() as Record<string, unknown>);
        const prevPerfData = prevPerfSnap.empty
          ? null
          : (prevPerfSnap.docs[0].data() as Record<string, unknown>);
        const perf =
          perfData && typeof perfData.performanceIndex === "number"
            ? {
                pi: perfData.performanceIndex,
                // Canonical read, BOTH fields. The deload half was moved to
                // the resolver on 2026-08-09; the band beside it kept its
                // raw `typeof === "string"` read, under a comment that said
                // "canonical" and made the pair look finished. Half a fix
                // reads worse than none, because it stops anyone looking.
                //
                // Three things the raw read got wrong, all of which end as
                // Weekly Review disagreeing with Home about the same week:
                //   - no derivation. `resolveLoadBand` is TOTAL — it falls
                //     back to `computeLoadBand(pi)`, the same pure function
                //     every writer used to produce the stored value. The
                //     raw read yields null on a doc that predates the
                //     field, and `verdictFor` then drops to delta copy
                //     ("Steady week.") while Home says "Backing off".
                //   - no validation. "Overreach" or a renamed enum passes
                //     `typeof === "string"` and then matches none of the
                //     `=== "overreach"` comparisons, so it silently reads
                //     as an unbanded week rather than being rejected.
                //   - no `labels.loadBand` legacy fallback.
                loadBand: resolveLoadBand(
                  perfData as Parameters<typeof resolveLoadBand>[0]
                ),
                deloadRecommended: resolveDeloadRecommended(
                  perfData as Parameters<typeof resolveDeloadRecommended>[0]
                ),
                // The week's own figures against the usual week, never
                // the band: the review says "more" only on these.
                trainedMore: trainedMoreThanUsual(
                  perfData as Parameters<typeof trainedMoreThanUsual>[0]
                ),
              }
            : null;
        const prevPi =
          prevPerfData && typeof prevPerfData.performanceIndex === "number"
            ? prevPerfData.performanceIndex
            : null;

        // Established = any deliberate event before the reviewed week.
        // The workout and run baselines already answer it for training;
        // probe meals only if neither has a prior session.
        let established = baselineDocs.length > 0 || baselineRuns.length > 0;
        if (!established) {
          established = await probeHasDoc(user.uid, "meals", start, null);
        }
        if (cancelled) return;

        // The reviewed week's counts, counted as Home and the finish
        // screens count them (`trainingWeek`). A free runner's plan has no
        // runs, so their weeks are done-only (Run9a). The week ahead is the
        // review's last card's to read, live (`WeekAheadEnding`).
        const programState = programStateSnap.exists()
          ? (programStateSnap.data() as Record<string, unknown>)
          : null;
        const planState = programState as TrainingWeekInput["programState"];
        const startKey = startDayKey(profile?.createdAt);
        const reviewed = trainingWeek({
          weekKey,
          profile,
          programState: planState,
          workouts: weekWorkoutDocs,
          runs: savedRuns,
          now: new Date(),
        });
        // The week before, counted the same way. Its lifts and runs come
        // from the latest 200 sessions before this week.
        const weekBefore = trainingWeek({
          weekKey: beforeKey,
          profile,
          programState: planState,
          workouts: baselineDocs.filter(
            (w) => w.date >= before.start && w.date <= before.end
          ),
          runs: runsBefore,
          now: new Date(),
        });

        // Adaptive-TDEE retune inside the reviewed week?
        const appliedAt = profile?.adaptiveCapState?.lastAppliedAt;
        let retuned = false;
        if (typeof appliedAt === "string") {
          const t = Date.parse(appliedAt);
          const startT = new Date(`${start}T00:00:00`).getTime();
          const endT = new Date(`${end}T23:59:59.999`).getTime();
          retuned = Number.isFinite(t) && t >= startT && t <= endT;
        }

        const snapshotTarget = resolveSnapshotCalorieTarget(profile, isPro);
        const data: WeeklyReviewData = {
          weekKey,
          workouts,
          runs,
          mealDays,
          weighIns,
          ...(() => {
            const liftBests = weekNewBests(baselineDocs, weekWorkoutDocs);
            const runBests = weekNewRunBests(baselineRuns, savedRuns);
            const totalCount = liftBests.count + runBests.count;
            let bestMoment: WeekBest | null = null;
            if (liftBests.best && runBests.best) {
              const liftGain = liftBests.best.previous
                ? epley1RMExact(liftBests.best.weight, liftBests.best.reps) /
                    epley1RMExact(
                      liftBests.best.previous.weight,
                      liftBests.best.previous.reps
                    ) -
                  1
                : 0;
              bestMoment =
                runBests.gain > liftGain ? runBests.best : liftBests.best;
            } else {
              bestMoment = liftBests.best ?? runBests.best;
            }
            return { prsHit: totalCount || null, bestMoment };
          })(),
          perf: perf && {
            ...perf,
            planMissed: !easeOffFits(perfData as LighterWeekDoc, reviewed),
          },
          prevPi,
          week: { lifts: reviewed.lifts, runs: reviewed.runs },
          runsSkipped: missedOnlySkippedRuns({
            weekKey,
            profile,
            programState: planState,
            workouts: weekWorkoutDocs,
            runs: savedRuns,
            now: new Date(),
          }),
          weekBefore: {
            weekKey: beforeKey,
            sessions: weekBefore.lifts.done + weekBefore.runs.done,
          },
          startKey,
          /* Resolved through the SAME precedence the PI's adherence
             scoring uses (adaptiveTarget's snapshot resolver, the pinned
             client copy of calorieTargetResolution.js) — not raw
             `targetCalories`, which for an engaged adaptive-TDEE user is
             the number the app deliberately stopped showing. This surface
             already knows the adaptive layer exists (adaptiveRetunedInWeek
             below); quoting the pre-adaptive target beside that would have
             the recap contradict both the app's guidance and the PI it
             sits next to. */
          calorieTarget: snapshotTarget
            ? averageToldCalories(
                snapshotTarget.value,
                profile,
                // The days the review averages (`isFoodDay`), so a taper's
                // lower or a carb load's higher target is compared with the
                // eating it was set for.
                mealDays
                  .filter(
                    (m) =>
                      isFoodDay(m.calories) && m.date >= start && m.date <= end
                  )
                  .map((m) => m.date)
              )
            : null,
          adaptiveRetunedInWeek: retuned,
          hideWeightNumber: Boolean(profile?.hideWeightNumber),
          established,
          goalProfile: profile
            ? {
                goalWeightKg: profile.goalWeightKg,
                weeklyRateKg: profile.weeklyRateKg,
                program: profile.program,
              }
            : null,
        };

        setState({
          loading: false,
          review: buildWeeklyReview(data),
          week: {
            name: weekName(
              weekKey,
              startKey,
              programState as ProgramState | null
            ),
            workouts: weekWorkoutDocs,
            runs: savedRuns,
            markedRunDays: runDaysMarkedDone({
              weekKey,
              profile,
              programState: planState,
              workouts: weekWorkoutDocs,
              runs: savedRuns,
            }),
          },
          weekKey,
          failed: false,
        });
      } catch (err) {
        logger.error("[useWeeklyReview] fetch failed", err);
        if (!cancelled)
          setState({
            loading: false,
            review: null,
            week: null,
            weekKey,
            failed: true,
          });
      }
    })();
    return () => {
      cancelled = true;
    };
    // profile identity churns; the review is a point-in-time snapshot per week.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.uid, weekKey, attempt]);

  return { ...state, retry };
}

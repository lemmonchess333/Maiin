import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { pendingWeights, weightSyncFailed } from "@/lib/weightQueue";
import { formatBodyWeightValue, type BodyWeightUnit } from "@/lib/weightUnits";
import {
  collection,
  query,
  getDocs,
  getDocsFromCache,
  orderBy,
  limit,
  type QuerySnapshot,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { formatDayMonth } from "@/utils/formatters";
import { localDateString, parseLocalDate } from "@/lib/dateHelpers";
import type { Workout } from "@/hooks/useWorkouts";
import type { UserProfile } from "@/lib/auth";
import { logger } from "@/lib/logger";
import { isVolumeEligible } from "@/lib/runStatsEligibility";
import { fetchSavedRuns, type RunSummaryItem } from "@/lib/savedRuns";
import { calcWeightTrend } from "@/utils/weightTrend";
import { collapseBodyweightLogs } from "@/lib/bodyweightLogs";

/** #984 direction signal for the home weight tile. Mapped from
 *  calcWeightTrend's "stable" → "flat". null = a weight exists but
 *  there isn't a usable history to call a direction (e.g. profile-
 *  only fallback weight, or a single log). */
export type WeightTrendDirection = "down" | "up" | "flat" | null;

interface WeightInfo {
  kg?: number;
  weight: string;
  date: string;
  rawDate: string | null;
}

interface PostWorkoutNudge {
  type: "lift" | "run" | "both";
  proteinRemaining: number;
}

/** How recently a session must have finished for the nudge to fire. */
const NUDGE_WINDOW_MINUTES = 120;

interface HomeDataState {
  /* Epoch ms of the most recent countable run finished today, or null.
     Drives the "run" half of the post-workout nudge — see the effect
     below for why a run cannot be recognised from `workouts`. */
  lastRunAtMs: number | null;
  lastWeightInfo: WeightInfo | null;
  /** Up to the last 7 unique dated weigh-ins (ascending) for WeightTile's sparkline. */
  recentWeights: { date: string; kg: number }[];
  /* #984 — direction derived from the logged weight history (7-day
     avg vs latest), used by the home tile when "Hide the number" is
     on. null when we can't call a direction (profile-fallback / one
     log). */
  weightTrend: WeightTrendDirection;
  loading: boolean;
  error: string | null;
}

/** Weigh-ins Home reads. It keeps the newest 30 days, and uses the
 *  newest one and the last week's direction; the chart and the adaptive
 *  targets read their own. Wider than 30 so a day weighed twice cannot
 *  crowd a distinct day out; the shared 400 would read a year's weigh-ins
 *  on every opening of the app. */
const HOME_BODYWEIGHT_READ_LIMIT = 60;

/** The weight tile's figures from a read of the newest weigh-ins. */
function weighInFigures(
  snap: QuerySnapshot,
  profileWeightKg: number | null | undefined,
  weightUnit: BodyWeightUnit
): {
  weightInfo: WeightInfo | null;
  recentWeights: { date: string; kg: number }[];
  weightTrend: WeightTrendDirection;
} {
  let weightInfo: WeightInfo | null = null;
  let recentWeights: { date: string; kg: number }[] = [];
  let weightTrend: WeightTrendDirection = null;
  if (snap.empty) {
    if (profileWeightKg) {
      weightInfo = {
        kg: profileWeightKg,
        weight: formatBodyWeightValue(profileWeightKg, weightUnit),
        date: "From profile",
        rawDate: null,
      };
    }
    return { weightInfo, recentWeights, weightTrend };
  }
  // Collapse duplicate same-day rows to one trustworthy observation per day
  // BEFORE the trend engine sees them — the adaptive-TDEE engine and this
  // Home trend previously counted every duplicate as an independent point
  // (only TrendWeight deduped, for display). Descending; capped to 30 for
  // the trend.
  const entries = collapseBodyweightLogs(
    snap.docs.map(function (snapshot) {
      const data = snapshot.data();
      return {
        id: snapshot.id,
        date: data.date,
        weight: data.weight,
        source: data.source,
        createdAt: data.createdAt,
        updatedAt: data.updatedAt,
      };
    })
  ).slice(0, 30);
  // The read cap is a bound, not a proof that every history yields 30 unique
  // days. If a full page still can't surface 30 distinct days, show the
  // trustworthy subset and log counts only (no uid/weight values).
  if (snap.docs.length === HOME_BODYWEIGHT_READ_LIMIT && entries.length < 30) {
    logger.warn(
      "[useHomeData] bodyweight history saturated the read cap with duplicates",
      { rawRows: snap.docs.length, uniqueDays: entries.length }
    );
  }
  if (entries.length > 0) {
    const sorted = [...entries].sort(function (a, b) {
      return a.date.localeCompare(b.date);
    });
    const latest = sorted[sorted.length - 1];
    weightInfo = {
      kg: latest.weight,
      weight: formatBodyWeightValue(latest.weight, weightUnit),
      date: formatDayMonth(new Date(latest.date + "T12:00:00")),
      rawDate: latest.date,
    };
    recentWeights = sorted.slice(-7).map((entry) => ({
      date: entry.date,
      kg: entry.weight,
    }));
    // #984 — derive direction from the logged history via the shared
    // calcWeightTrend util (7-day avg vs latest; unit-agnostic, so we feed
    // the raw kg values). Needs 2+ logs to be meaningful — a single log
    // can't have a direction, so we leave it null.
    if (sorted.length >= 2) {
      const t = calcWeightTrend(sorted);
      weightTrend = t
        ? t.direction === "stable"
          ? "flat"
          : t.direction
        : null;
    }
  }
  return { weightInfo, recentWeights, weightTrend };
}

export function useHomeData(
  user: { uid: string } | null,
  profile: UserProfile | null,
  workouts: Workout[],
  weightUnit: BodyWeightUnit,
  /**
   * The DAY's protein target — `useEffectiveTargets().protein`, the number
   * the macro rings on this same screen show. Passed in rather than read
   * here so Home's single `useEffectiveTargets()` instance is reused; a
   * second call would mean a second set of Firestore subscriptions.
   *
   * HOME-TARGET-01 ("one target everywhere") already did this for calories
   * — see the `dailyBurn` memo in Home.tsx, and the note above it recording
   * that `useHomeData` used to re-derive the burn inline under a "should
   * match Food's useEffectiveTargets" comment, deleted as a drift hazard.
   * Protein was missed, and it drifts for the same reason but by a
   * different mechanism: the STORED `targetProtein` is split with
   * `proteinMultiplierForGoal` (goal only), while the displayed target uses
   * `dayProteinMultiplier` (lift PHASE first, goal as fallback). Those agree
   * only when the goal is "cut", where both pin 2.2. A recomp user on a
   * strength phase at 80 kg stores 160 g and is shown 176 g; a lean-bulk
   * user stores 144 g and is shown 160 g. The nudge rendered the stored
   * figure directly beneath rings showing the other one.
   */
  effectiveProtein: number | null,
  /**
   * Today, and the protein logged in it: Home's day key and the diary's
   * total for that day (`useMeals().getDailyTotals`), the figure the macro
   * tiles on this screen show. This hook ran its own query for today's
   * meals, beside the ones Home already held, and it missed a meal logged
   * offline that the tiles counted.
   */
  today: { key: string; protein: number },
  /**
   * Saved runs Home already holds via `useClaimMapForProgram` (which covers
   * at least Monday - 1 day through today). Passing them avoids a duplicate
   * `fetchSavedRuns` Firestore read on Home mount, pull-refresh, and every
   * body-weight log. Omit to fall back to the standalone runs query.
   */
  savedRuns?: readonly RunSummaryItem[] | null
) {
  const hasExternalRuns = savedRuns !== undefined;
  const [state, setState] = useState<HomeDataState>({
    lastRunAtMs: null,
    lastWeightInfo: null,
    recentWeights: [],
    weightTrend: null,
    loading: true,
    error: null,
  });

  const externalLastRunAtMs = useMemo(() => {
    if (!savedRuns) return null;
    const startMs = parseLocalDate(today.key).getTime();
    let newest: number | null = null;
    for (const run of savedRuns) {
      if (!isVolumeEligible(run)) continue;
      const at = run.completedAt.getTime();
      if (at < startMs) continue;
      if (newest === null || at > newest) newest = at;
    }
    return newest;
  }, [savedRuns, today.key]);

  const [weightVersion, setWeightVersion] = useState(0);
  const [refreshTick, setRefreshTick] = useState(0);
  const prevRefreshTickRef = useRef(0);
  /** The question the figures on the tile answer, or null for none. */
  const answeredFor = useRef<readonly unknown[] | null>(null);
  const refresh = useCallback(() => {
    setRefreshTick((v) => v + 1);
  }, []);
  useEffect(() => {
    const refresh = () => {
      const latest = user?.uid
        ? pendingWeights(user.uid)
            .filter((item) => !item.undoOf)
            .reverse()
            .sort((a, b) => b.date.localeCompare(a.date))
            .at(0)
        : null;
      if (latest)
        setState((prev) => {
          if (
            prev.lastWeightInfo?.rawDate &&
            prev.lastWeightInfo.rawDate > latest.date
          )
            return prev;
          return {
            ...prev,
            lastWeightInfo: {
              kg: latest.kg,
              weight: formatBodyWeightValue(latest.kg, weightUnit),
              date: formatDayMonth(new Date(`${latest.date}T12:00:00`)),
              rawDate: latest.date,
            },
          };
        });
      setWeightVersion((v) => v + 1);
    };
    window.addEventListener("tropos:weight-changed", refresh);
    return () => window.removeEventListener("tropos:weight-changed", refresh);
  }, [user?.uid, weightUnit]);

  // Batch Firestore queries with Promise.allSettled
  useEffect(
    function () {
      if (!user?.uid) return;

      /* Home stays mounted behind the other tabs and this runs again each
         time it comes back. The figures on it stay, with no placeholder, and
         are read again behind that every time: a weigh-in made on another
         phone has no other way here, and an answer read offline is only this
         phone's copy. */
      const asked = [
        user.uid,
        weightUnit,
        profile?.weightKg,
        weightVersion,
        refreshTick,
        today.key,
        hasExternalRuns,
      ];
      const sameQuestion = !!answeredFor.current?.every((value, i) =>
        Object.is(value, asked[i])
      );

      let cancelled = false;
      const isPullRefresh = refreshTick !== prevRefreshTickRef.current;
      prevRefreshTickRef.current = refreshTick;
      if (!isPullRefresh && !sameQuestion) {
        // Left before the answer, this one is still to be asked, and so is
        // the one the figures were for.
        answeredFor.current = null;
        setState(function (prev) {
          return { ...prev, loading: true, error: null };
        });
      }

      const startOfToday = parseLocalDate(today.key);

      // The post-workout nudge asks when a run FINISHED, so when the caller
      // does not supply savedRuns we read yesterday + today (a run begun
      // before midnight belongs to yesterday) and keep those that finished
      // today. Through the saved-run reader, an offline run counts at once.
      const fetchRuns = hasExternalRuns
        ? Promise.resolve<RunSummaryItem[]>([])
        : (() => {
            const yesterday = new Date(startOfToday);
            yesterday.setDate(yesterday.getDate() - 1);
            return fetchSavedRuns(user.uid, {
              since: localDateString(yesterday),
            });
          })();

      const weighIns = query(
        collection(db, "users", user.uid, "bodyweightLogs"),
        orderBy("date", "desc"),
        // Read wider than the 30 days kept, then collapse to one row a
        // day, so a day weighed twice cannot crowd distinct days out.
        limit(HOME_BODYWEIGHT_READ_LIMIT)
      );
      const fetchWeight = getDocs(weighIns);
      const readWeighIns = (snap: QuerySnapshot) =>
        weighInFigures(snap, profile?.weightKg, weightUnit);

      // `getDocs` waits for the server, on every open of Home, and the tile
      // held its placeholder for the round trip. Draw the phone's own copy
      // meanwhile, while there is nothing on the tile yet; the server's
      // answer below replaces it.
      let fromPhone: ReturnType<typeof readWeighIns> | null = null;
      if (!isPullRefresh)
        void getDocsFromCache(weighIns)
          .then((snap) => {
            if (cancelled || snap.empty) return;
            const figures = readWeighIns(snap);
            fromPhone = figures;
            setState((prev) =>
              prev.loading && !prev.lastWeightInfo
                ? {
                    ...prev,
                    lastWeightInfo: figures.weightInfo,
                    recentWeights: figures.recentWeights,
                    weightTrend: figures.weightTrend,
                    loading: false,
                  }
                : prev
            );
          })
          .catch(() => {
            // Nothing kept on the phone: the server's answer is on its way.
          });

      Promise.allSettled([fetchRuns, fetchWeight]).then(function (results) {
        if (cancelled) return;

        const errors: string[] = [];
        let lastRunAtMs: number | null = null;
        let weightInfo: WeightInfo | null = null;
        let recentWeights: { date: string; kg: number }[] = [];
        let weightTrend: WeightTrendDirection = null;

        // Runs — read for the newest countable finish, which is the
        // post-workout nudge's only evidence a run happened. P0.5: skip
        // non-countable runs so a saved-anyway "too-fast" 20km / 0:08
        // misclick can't trigger a refuel prompt.
        if (!hasExternalRuns) {
          if (results[0].status === "fulfilled") {
            for (const run of results[0].value) {
              if (!isVolumeEligible(run)) continue;
              const at = run.completedAt.getTime();
              if (at < startOfToday.getTime()) continue;
              if (lastRunAtMs === null || at > lastRunAtMs) lastRunAtMs = at;
            }
          } else {
            logger.error("[useHomeData] runs fetch failed:", results[0].reason);
            errors.push("Couldn’t load your runs");
          }
        }

        // Weight
        if (results[1].status === "fulfilled") {
          ({ weightInfo, recentWeights, weightTrend } = readWeighIns(
            results[1].value
          ));
        } else {
          logger.error("[useHomeData] weight fetch failed:", results[1].reason);
          errors.push("Couldn’t load your weight");
          // The phone's own weigh-ins, already on the tile, stand; without
          // any, the weight on the profile.
          if (fromPhone)
            ({ weightInfo, recentWeights, weightTrend } = fromPhone);
          else if (profile?.weightKg) {
            const w = formatBodyWeightValue(profile.weightKg, weightUnit);
            weightInfo = {
              kg: profile.weightKg,
              weight: w,
              date: "From profile",
              rawDate: null,
            };
          }
        }

        // A failed read is asked again at the next look.
        answeredFor.current = errors.length > 0 ? null : asked;
        const next: HomeDataState = {
          lastRunAtMs,
          lastWeightInfo: weightInfo,
          recentWeights,
          weightTrend,
          loading: false,
          error: errors.length > 0 ? errors.join("; ") : null,
        };
        // The same answer again draws nothing.
        setState((prev) =>
          JSON.stringify(prev) === JSON.stringify(next) ? prev : next
        );
      });

      return function () {
        cancelled = true;
      };
    },
    [
      user?.uid,
      weightUnit,
      profile?.weightKg,
      weightVersion,
      refreshTick,
      today.key,
      hasExternalRuns,
    ]
  );

  const effectiveLastRunAtMs = hasExternalRuns
    ? externalLastRunAtMs
    : state.lastRunAtMs;

  // Post-workout nudge — uses Date.now() so must be in useEffect, not useMemo
  const [postWorkoutNudge, setPostWorkoutNudge] =
    useState<PostWorkoutNudge | null>(null);
  useEffect(
    function () {
      /* Lift vs run comes from WHICH COLLECTION the session landed in, not
         from an exercise field.

         It used to read `exercise.category`, testing `=== "cardio"` for the
         run half and `!== "cardio"` for the lift half. No document has ever
         carried that value, from either writer: the exercise catalogue
         spells it `"Cardio"` (capital), and the only path that actually
         persists the field — `useProgram.onCompleteDay` — writes
         `ex.movementCategory`, one of the nine MovementCategory values
         (`hip_dominant`, `core`, …). `exerciseMovementCategory.ts` says so
         outright: "Cardio and Full Body conditioning stay `core`".

         So `hasRun` was false for every user on every workout, `hasLift`
         true for every non-empty one, and the type was permanently "lift" —
         the "Post-run — refuel" copy in TodayEnergy could not render. And a
         run-only day showed nothing at all, because runs are not workout
         documents: the early return on "no workouts today" fired first.

         The nudge's own test fixture used `category: "push"`, a value from
         neither vocabulary, so it never exercised the comparison. */
      const now = Date.now();
      const todayWorkouts = workouts.filter(function (w) {
        return w.date === today.key;
      });

      // A workout with no `createdAt` reads as just-finished (its row was
      // written this session) — preserved from the original.
      const liftAtMs =
        todayWorkouts.length > 0
          ? todayWorkouts
              .reduce(function (a, b) {
                return (b.createdAt?.toMillis?.() || 0) >
                  (a.createdAt?.toMillis?.() || 0)
                  ? b
                  : a;
              })
              .createdAt?.toMillis?.() || now
          : null;

      function isRecent(atMs: number | null): boolean {
        if (atMs === null) return false;
        return Math.round((now - atMs) / 60000) <= NUDGE_WINDOW_MINUTES;
      }

      const hasLift = isRecent(liftAtMs);
      const hasRun = isRecent(effectiveLastRunAtMs);
      if (!hasLift && !hasRun) {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- clearing nudge when nothing finished recently
        setPostWorkoutNudge(null);
        return;
      }

      const type: PostWorkoutNudge["type"] =
        hasLift && hasRun ? "both" : hasRun ? "run" : "lift";

      // Same target the rings show, falling back to the stored baseline
      // only while the effective targets resolve.
      const targetProtein = effectiveProtein || profile?.targetProtein || 160;
      // Round — today's protein is a float sum of per-meal protein, so the
      // raw subtraction surfaces FP noise (e.g. 6.300000000000011g) straight
      // into the "Post-lift — Ng protein for recovery" nudge copy.
      const proteinRemaining = Math.round(
        Math.max(0, targetProtein - today.protein)
      );

      setPostWorkoutNudge({ type, proteinRemaining });
    },
    [
      workouts,
      effectiveLastRunAtMs,
      profile?.targetProtein,
      effectiveProtein,
      today.key,
      today.protein,
    ]
  );

  // Pending entries survive reload and take precedence until the atomic write lands.
  const queued = user?.uid ? pendingWeights(user.uid) : [];
  const pendingByDate = new Map<string, number>();
  for (const entry of queued) {
    if (entry.undoOf) pendingByDate.delete(entry.date);
    else pendingByDate.set(entry.date, entry.kg);
  }
  const latestPending = [...pendingByDate].sort(([a], [b]) =>
    b.localeCompare(a)
  )[0];
  const optimisticWeight =
    latestPending &&
    (!state.lastWeightInfo?.rawDate ||
      latestPending[0] >= state.lastWeightInfo.rawDate)
      ? {
          kg: latestPending[1],
          weight: formatBodyWeightValue(latestPending[1], weightUnit),
          date: formatDayMonth(new Date(`${latestPending[0]}T12:00:00`)),
          rawDate: latestPending[0],
        }
      : state.lastWeightInfo;
  const mergedWeightByDate = new Map<string, number>();
  for (const item of state.recentWeights) {
    mergedWeightByDate.set(item.date, item.kg);
  }
  for (const [date, kg] of pendingByDate) {
    mergedWeightByDate.set(date, kg);
  }
  const sortedWeights = [...mergedWeightByDate.entries()].sort(([a], [b]) =>
    a.localeCompare(b)
  );
  const recentEntries = sortedWeights.slice(-7);
  const mergedSeries = recentEntries.map(([, kg]) => kg);
  const weightDeltaKg =
    mergedSeries.length >= 2
      ? mergedSeries[mergedSeries.length - 1] - mergedSeries[0]
      : null;
  const weightDeltaPeriod = (() => {
    if (recentEntries.length < 2) return null;
    const firstMs = Date.parse(`${recentEntries[0][0]}T12:00:00Z`);
    const lastMs = Date.parse(
      `${recentEntries[recentEntries.length - 1][0]}T12:00:00Z`
    );
    if (!Number.isFinite(firstMs) || !Number.isFinite(lastMs)) return null;
    const spanDays = Math.max(1, Math.round((lastMs - firstMs) / 86_400_000));
    if (spanDays <= 14) return `${spanDays}d`;
    if (spanDays <= 60) return `${Math.round(spanDays / 7)}w`;
    return `${Math.round(spanDays / 30)}mo`;
  })();
  const latestDate = optimisticWeight?.rawDate ?? null;
  const previousEntry = latestDate
    ? ([...sortedWeights].reverse().find(([d]) => d < latestDate) ?? null)
    : null;
  const previousWeightInfo = previousEntry
    ? { kg: previousEntry[1], rawDate: previousEntry[0] }
    : null;
  const weightSyncStatus =
    queued.length > 0
      ? user?.uid && weightSyncFailed(user.uid)
        ? "Saved on this device · Sync needed"
        : !navigator.onLine
          ? "Saved on this device · Offline"
          : null
      : null;

  return {
    lastWeightInfo: optimisticWeight,
    previousWeightInfo,
    weightSyncStatus,
    weightAnnouncement:
      weightVersion > 0
        ? queued.length
          ? "Weight change saved on this device"
          : "Weight saved"
        : "",
    weightTrend: state.weightTrend,
    weightSparkline: mergedSeries,
    weightDeltaKg,
    weightDeltaPeriod,
    postWorkoutNudge,
    loading: state.loading,
    error: state.error,
    refresh,
  };
}

import SectionLabel from "@/components/ui/SectionLabel";
import { useMemo, useState, Suspense, useCallback } from "react";
import { lazyRetry } from "@/lib/lazyRetry";
import { useParams, useNavigate, useLocation, Link } from "react-router-dom";
import {
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Trophy,
  Search,
  Dumbbell,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import Collapse from "@/components/ui/Collapse";
import { IconButton } from "@/components/ui/IconButton";
import ExerciseThumb from "@/components/program/ExerciseThumb";
import { useWorkouts } from "@/hooks/useWorkouts";
import { EXERCISES } from "@/lib/exercises";
import { epley1RMExact } from "@/lib/analytics";
import { formatDayMonth } from "@/utils/formatters";
import { createdAtMs } from "@/lib/activityFeedItem";
import { useLiftUnit } from "@/hooks/useLiftUnit";
import { liftUnitLabel, liftVolumeIn, wholeLoadIn } from "@/lib/liftLoad";
import { formatKitLoad, kitLoadIn } from "@/features/program/loadSteps";
import { THEME } from "@/lib/theme";
import { haptic } from "@/lib/haptic";
import { goBackOr } from "@/lib/backNavigation";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { useSubscription } from "@/lib/subscription";
import { track } from "@/lib/paywallAnalytics";
import { HISTORY_UPGRADE_PATH, isRangeOpen } from "@/lib/historyAccess";
import RangeLabel from "@/components/analytics/RangeLabel";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import {
  localDateString,
  parseLocalDate,
  rollingWindowStart,
} from "@/lib/dateHelpers";
import { useLocalDateKey } from "@/hooks/useLocalDateKey";
import { isTimedExerciseId } from "@/features/program/repUnits";
import { bestSetsByReps } from "@/lib/repBuckets";
import { ONE_CARD_RADIUS } from "@/components/ui/cardClasses";
import { exerciseProgressReading } from "@/lib/historyReadings";
import ChartReading from "@/components/analytics/ChartReading";
import { hasLiftBoard } from "@/lib/liftBoardLifts";

const ExerciseProgressChart = lazyRetry(
  () => import("@/components/analytics/ExerciseProgressChart")
);
const ExerciseFormContent = lazyRetry(
  () => import("@/components/ExerciseFormContent")
);
const LiftBoardSection = lazyRetry(
  () => import("@/components/analytics/LiftBoardSection")
);

// Time ranges available on the chart. Mirrors History's main time-range
// pills so the mental model carries across pages.
const RANGE_DAYS: Record<string, number> = {
  "1M": 30,
  "3M": 90,
  "6M": 180,
  "1Y": 365,
  All: Infinity,
};
const RANGE_ORDER = ["1M", "3M", "6M", "1Y", "All"] as const;

// Which rep buckets to show in the PRs strip. Four is the sweet spot —
// 1/3/5/10 covers the most common programming targets without crowding
// the screen (Hevy shows six, but on mobile that wraps awkwardly).

type Metric = "1RM" | "Max Weight" | "Volume";

interface SessionSummary {
  /** The saved workout this session is part of: its row opens it. */
  workoutId: string;
  date: string;
  loggedAtMs: number;
  sets: { reps: number; weightKg: number }[];
  // Derived metrics per session.
  topSet: { reps: number; weightKg: number } | null;
  e1rm: number; // best estimated 1RM across the session
  maxWeight: number;
  volume: number;
  totalReps: number;
}

function topSetOf(
  sets: { reps: number; weightKg: number }[]
): { reps: number; weightKg: number } | null {
  if (sets.length === 0) return null;
  // Loaded sets use e1rm, then weight. Unweighted sets compare reps.
  let best: { reps: number; weightKg: number } = sets[0];
  let bestScore = epley1RMExact(best.weightKg, best.reps);
  for (const s of sets) {
    const score = epley1RMExact(s.weightKg, s.reps);
    if (
      (s.weightKg === 0 && best.weightKg === 0 && s.reps > best.reps) ||
      score > bestScore ||
      (score === bestScore && s.weightKg > best.weightKg)
    ) {
      best = s;
      bestScore = score;
    }
  }
  return best;
}

export default function ExerciseHistory() {
  const params = useParams<{ name: string }>();
  const decodedName = params.name ? decodeURIComponent(params.name) : "";
  // All-range sessions / all-time PRs need EVERY workout, not just the newest 50.
  const {
    workouts,
    loading,
    failed,
    refresh: retryWorkouts,
  } = useWorkouts({ coverage: "complete" });
  const navigate = useNavigate();
  const location = useLocation();
  // Loads are kg in the log; the lifter reads them in their unit (Lift18).
  const liftUnit = useLiftUnit();
  const unitLabel = liftUnitLabel(liftUnit);

  const [timeRange, setTimeRange] =
    useState<(typeof RANGE_ORDER)[number]>("3M");
  // Charts older than 3 months are Pro (whole-app grill Q84); the
  // all-time bests above the chart stay free.
  const { isPro } = useSubscription();
  const [metric, setMetric] = useState<Metric>("1RM");
  const [showLoads, setShowLoads] = useState(false);
  // Top-level tab: "progress" (chart + sessions), "form" (muscle
  // diagrams + instructions) or, on a barbell lift, "board" (the heaviest
  // set of each person you follow, Run30 call 3). Default depends on entry
  // point — opening
  // from Program (where the user is asking "how do I do this?") starts
  // on Form; from History / PR list (where the user is asking "how am
  // I trending?") starts on Progress. The caller threads the intent
  // through `navigate(..., { state: { initialTab: "form" } })`.
  const initialTab = (
    location.state as { initialTab?: "progress" | "form" } | null
  )?.initialTab;
  const [tab, setTab] = useState<"progress" | "form" | "board">(
    initialTab ?? "progress"
  );

  const exercise = useMemo(
    () => EXERCISES.find((e) => e.name === decodedName),
    [decodedName]
  );
  const isBodyweight = exercise?.equipment === "Bodyweight";
  // A barbell lift has a board of the people you follow (Run30 call 3).
  const boardId = hasLiftBoard(exercise?.id) ? exercise?.id : undefined;
  const isTimed =
    isTimedExerciseId(exercise?.id) ||
    workouts.some((workout) =>
      workout.exercises?.some(
        (entry) =>
          entry.exerciseName === decodedName && entry.repUnit === "seconds"
      )
    );
  const effectiveTab: "progress" | "form" | "board" =
    tab === "board" && !boardId ? "progress" : tab;
  const todayKey = useLocalDateKey();
  const formatBodyweightOrLoad = (
    weightKg: number,
    withUnit: boolean
  ): string => {
    if (weightKg === 0) return "BW";
    const formatted = withUnit
      ? formatKitLoad(weightKg, liftUnit, exercise?.id)
      : `${kitLoadIn(weightKg, liftUnit, exercise?.id)}`;
    return isBodyweight ? `+${formatted}` : formatted;
  };

  // Build chronological session summary for this specific exercise from
  // every logged workout. Kept as one useMemo keyed on `workouts` so the
  // heavy traversal runs once per data update, not on every render.
  const allSessions: SessionSummary[] = useMemo(() => {
    const out: SessionSummary[] = [];
    for (const w of workouts) {
      const entries = w.exercises?.filter(
        (e) => e.exerciseName === decodedName
      );
      if (!entries?.length) continue;
      // Coerce at the boundary, not at each of the four uses below. A
      // legacy set with a missing `weightKg` or `reps` otherwise poisons
      // ALL of them at once: `volume` becomes NaN, and because NaN wins
      // every comparison, `Math.max(maxWeight, undefined)` and the e1RM
      // running max stay NaN for the rest of the session too. Same
      // failure History fixed by routing tonnage through
      // `workoutTonnageKg`'s guarded multiply.
      const sets = entries
        .flatMap((entry) => entry.sets ?? [])
        .filter((s) => s.type !== "warmup")
        .map((s) => ({
          reps: s.reps || 0,
          weightKg: s.weightKg || 0,
        }));
      if (sets.length === 0) continue;
      const top = isTimed
        ? sets.reduce((best, set) => (set.reps > best.reps ? set : best))
        : topSetOf(sets);
      let e1rm = 0;
      let maxWeight = 0;
      let volume = 0;
      let totalReps = 0;
      for (const s of sets) {
        e1rm = Math.max(e1rm, epley1RMExact(s.weightKg, s.reps));
        maxWeight = Math.max(maxWeight, s.weightKg);
        volume += s.weightKg * s.reps;
        totalReps += s.reps;
      }
      out.push({
        workoutId: w.id,
        date: w.date,
        loggedAtMs: createdAtMs(w.createdAt),
        sets,
        topSet: top,
        e1rm,
        maxWeight,
        volume,
        totalReps,
      });
    }
    // Ascending by date so chart + "previous session" lookups run forward.
    out.sort(
      (a, b) => a.date.localeCompare(b.date) || a.loggedAtMs - b.loggedAtMs
    );
    return out;
  }, [workouts, decodedName, isTimed]);

  // Bests by reps — heaviest weight ever lifted at exactly that rep
  // count. For bodyweight exercises this is the heaviest ADDED weight
  // (e.g. weighted pull-ups stored as `weightKg = 10` for +10 kg);
  // pure BW sessions store `weightKg = 0` and just show "BW" with the
  // most recent date that achieved exactly that rep count.
  const repRangePRs = useMemo(() => bestSetsByReps(allSessions), [allSessions]);

  // Bodyweight charts use Reps / Volume; timed charts always use Seconds.
  // Keep a valid selection when navigating between exercise types.
  const metricOptions: Metric[] = isTimed
    ? ["1RM"]
    : isBodyweight
      ? ["1RM", "Volume"]
      : ["1RM", "Max Weight", "Volume"];
  const displayMetric = isTimed
    ? "1RM"
    : isBodyweight && metric === "Max Weight"
      ? "1RM"
      : metric;
  const metricLabel = isTimed
    ? "Longest hold"
    : isBodyweight && displayMetric === "1RM"
      ? "Total reps"
      : displayMetric === "1RM"
        ? "Estimated one-rep max"
        : displayMetric === "Max Weight"
          ? "Max weight"
          : "Volume";
  const chartUnit = isTimed
    ? "s"
    : isBodyweight && displayMetric !== "Volume"
      ? "reps"
      : unitLabel;

  // Compare the selected metric against every earlier session, including
  // sessions outside the visible range. Compare stored values before unit
  // conversion or display rounding; a tie is not a new record.
  const prSessions = useMemo(() => {
    const prs = new Set<string>();
    let runningBest = 0;
    for (const s of allSessions) {
      const score = isTimed
        ? (s.topSet?.reps ?? 0)
        : displayMetric === "Volume"
          ? s.volume
          : isBodyweight
            ? s.totalReps
            : displayMetric === "Max Weight"
              ? s.maxWeight
              : s.e1rm;
      if (score > runningBest) {
        runningBest = score;
        prs.add(s.workoutId);
      }
    }
    return prs;
  }, [allSessions, displayMetric, isBodyweight, isTimed]);

  // A whole top set keeps weight and reps together. Session IDs keep two
  // workouts on one day from sharing a comparison or a PR marker.
  const previousSets = useMemo(() => {
    const map = new Map<string, SessionSummary["topSet"]>();
    let previous: SessionSummary["topSet"] = null;
    for (const s of allSessions) {
      map.set(s.workoutId, previous);
      previous = s.topSet;
    }
    return map;
  }, [allSessions]);

  // Filter by time range. "All" passes everything through.
  const filteredSessions = useMemo(() => {
    const days = RANGE_DAYS[timeRange];
    if (!Number.isFinite(days)) return allSessions;
    /* `rollingWindowStart`, never a hand-rolled `today - days`. `s.date`
       is a LOCAL "YYYY-MM-DD" compared INCLUSIVELY, so subtracting the
       full `days` opens a window of `days + 1` dates — which made this
       page's "1M" a different span from the identically-labelled pill on
       History. One pill must mean one window wherever it appears;
       `analyticsWindowAgreement.test.ts` holds every range-pill surface
       to this helper. The helper also returns local midnight, which is
       what keeps the boundary on the user's own calendar day. */
    const cutoffStr = localDateString(
      rollingWindowStart(days, parseLocalDate(todayKey))
    );
    return allSessions.filter((s) => s.date >= cutoffStr);
  }, [allSessions, timeRange, todayKey]);

  // Header stat strip. Always over all-time data, not the filtered range,
  // so "all-time best" actually means all-time.
  const headerStats = useMemo(() => {
    const best1RM = allSessions.reduce((m, s) => Math.max(m, s.e1rm), 0);
    const maxReps = allSessions.reduce((m, s) => Math.max(m, s.totalReps), 0);
    const longestHold = allSessions.reduce(
      (m, s) => Math.max(m, s.topSet?.reps ?? 0),
      0
    );
    const totalSets = allSessions.reduce((t, s) => t + s.sets.length, 0);
    return {
      // Rounded where it is shown, once, in the lifter's unit.
      best1RM,
      maxReps,
      longestHold,
      totalSessions: allSessions.length,
      totalSets,
    };
  }, [allSessions]);

  // Chart series driven by the metric toggle. Y-axis semantics shift —
  // Recharts is fine with variable-scale data as long as each sub-array
  // is internally consistent.
  const chartData = useMemo(() => {
    return filteredSessions.map((s) => {
      let value = 0;
      if (isTimed) {
        value = s.topSet?.reps ?? 0;
      } else if (isBodyweight) {
        value =
          displayMetric === "Volume"
            ? liftVolumeIn(s.volume, liftUnit)
            : s.totalReps;
      } else if (displayMetric === "1RM") {
        value = wholeLoadIn(s.e1rm, liftUnit);
      } else if (displayMetric === "Max Weight") {
        value = kitLoadIn(s.maxWeight, liftUnit, exercise?.id);
      } else {
        value = liftVolumeIn(s.volume, liftUnit);
      }
      return { date: s.date, value, isPR: prSessions.has(s.workoutId) };
    });
  }, [
    filteredSessions,
    displayMetric,
    isBodyweight,
    isTimed,
    prSessions,
    liftUnit,
    exercise?.id,
  ]);

  /* The chart's first point in the range against its latest, under the
     chart's label and metric switch, which name what is measured: "Up
     15 kg since 19 Aug." */
  const progressText = exerciseProgressReading(
    chartData,
    chartUnit,
    parseLocalDate(todayKey)
  );
  const progressReading = progressText
    ? { text: progressText, waiting: false }
    : null;

  const goBack = useCallback(() => {
    haptic("light");
    goBackOr(navigate, "/program");
  }, [navigate]);

  if (loading && (tab !== "form" || !exercise)) {
    return (
      <div className={`space-y-4 pt-2 ${ONE_CARD_RADIUS}`}>
        <div className="h-8 bg-muted/50 rounded motion-safe:animate-pulse" />
        <div className="h-24 bg-muted/50 rounded-2xl motion-safe:animate-pulse" />
        <div className="h-48 bg-muted/50 rounded-2xl motion-safe:animate-pulse" />
      </div>
    );
  }

  // A failed read is not an exercise nobody has logged: both empty states
  // below would tell the person something untrue.
  if (failed && (tab !== "form" || !exercise)) {
    return (
      <div className="pt-2">
        <ErrorState
          title="Couldn’t load your sessions"
          retry={{ onClick: retryWorkouts }}
        />
      </div>
    );
  }

  // Exercise name didn't match anything in the database (user renamed
  // an exercise, or a typo in the URL). Still handle gracefully — the
  // shared hexagon EmptyState carries the single back affordance, so the
  // separate top "Back" button is dropped here (it duplicated the action).
  if (!exercise && allSessions.length === 0) {
    return (
      <EmptyState
        icon={Search}
        accent={THEME.lifting}
        headline="Exercise not found"
        sub={`"${decodedName}" isn’t in your logs or the exercise library.`}
        action={{ label: "Browse exercises", onClick: goBack }}
      />
    );
  }

  const hasNoSessions = allSessions.length === 0;
  const hasOnlyOneSession = allSessions.length === 1;

  return (
    /* A page arrives at once (DESIGN_GUIDE §14h): no fade or rise. */
    <div className={`space-y-4 pt-2 pb-8 ${ONE_CARD_RADIUS}`}>
      {/* ── Header ───────────────────────────────────────────────────── */}
      <div className="@container">
        <div className="flex items-center gap-2.5">
          <IconButton
            onClick={goBack}
            aria-label="Back"
            icon={<ChevronLeft className="size-5 text-foreground" />}
            className="rounded-full bg-card hover:bg-card surface-flat"
          />
          <ExerciseThumb
            exerciseId={exercise?.id ?? decodedName}
            size="sm"
            className="shrink-0 @max-[14rem]:hidden"
          />
          <div className="flex-1 min-w-0">
            <h1 className="text-h1 leading-tight tracking-tight font-extrabold text-foreground truncate">
              {decodedName}
            </h1>
            {exercise && (
              /* Wraps at larger text: "Barbell" ran past the screen at double
                 size on a 320px phone. */
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5">
                <SectionLabel
                  as="span"
                  className="font-bold text-lifting-strong"
                >
                  {exercise.muscleGroup}
                </SectionLabel>
                <span className="text-xs text-muted-foreground">
                  {exercise.equipment}
                </span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ── Tab toggle — Progress / Form. Shared SegmentedControl
            primitive (replaces a hand-rolled pill row that had no a11y —
            now a full WAI-ARIA radiogroup with roving tabindex + keyboard,
            and the same switch treatment as the Programme tabs). */}
      <SegmentedControl
        ariaLabel="Exercise view"
        /* The 36pt track History's control rows take, 44pt to tap. */
        size="sm"
        value={effectiveTab}
        onChange={(value) => {
          haptic("light");
          setTab(value);
        }}
        options={[
          { value: "progress", label: "Progress" },
          { value: "form", label: "Form" },
          ...(boardId
            ? [{ value: "board" as const, label: "Leaderboard" }]
            : []),
        ]}
      />

      {/* Statistics belong to Progress; Form can render while history loads.
          Totals are one line of figures on the page, each with its unit on
          the figure and its caption under it, not a tile each (§14r). The
          caption comes first in the markup, so a screen reader says what
          a figure counts before the figure. One to a row under 15.5em of
          page (larger text, from 1.35x on a 320px phone): a third of the
          page no longer held "Sessions" or "101 kg". Wide-first. */}
      {effectiveTab === "progress" && (
        <div className="@container">
          <dl className="grid grid-cols-3 gap-x-4 gap-y-3 @max-[15.5em]:grid-cols-1">
            <div className="flex flex-col-reverse">
              <dt className="text-xs font-semibold text-muted-foreground mt-0.5">
                {isTimed
                  ? "Longest hold"
                  : isBodyweight
                    ? "Max reps"
                    : "Best est. 1RM"}
              </dt>
              <dd className="text-lg font-extrabold font-figure tabular-nums text-foreground">
                {isTimed
                  ? headerStats.longestHold
                    ? `${headerStats.longestHold} s`
                    : "—"
                  : isBodyweight
                    ? headerStats.maxReps || "—"
                    : headerStats.best1RM
                      ? `${wholeLoadIn(headerStats.best1RM, liftUnit)}`
                      : "—"}
                {!isTimed && !isBodyweight && headerStats.best1RM > 0 && (
                  <>
                    {" "}
                    <span className="font-sans text-sm font-medium text-muted-foreground">
                      {unitLabel}
                    </span>
                  </>
                )}
              </dd>
            </div>
            <div className="flex flex-col-reverse">
              <dt className="text-xs font-semibold text-muted-foreground mt-0.5">
                Sessions
              </dt>
              <dd className="text-lg font-extrabold font-figure tabular-nums text-foreground">
                {headerStats.totalSessions}
              </dd>
            </div>
            <div className="flex flex-col-reverse">
              <dt className="text-xs font-semibold text-muted-foreground mt-0.5">
                Total sets
              </dt>
              <dd className="text-lg font-extrabold font-figure tabular-nums text-foreground">
                {headerStats.totalSets}
              </dd>
            </div>
          </dl>
        </div>
      )}

      {effectiveTab === "board" && boardId ? (
        <Suspense
          fallback={
            <div className="h-40 bg-muted/30 rounded-2xl motion-safe:animate-pulse" />
          }
        >
          <LiftBoardSection
            exerciseId={boardId}
            exerciseName={decodedName}
            sessions={allSessions}
            liftUnit={liftUnit}
          />
        </Suspense>
      ) : effectiveTab === "form" ? (
        <div className="rounded-2xl bg-card p-4 surface-flat">
          <Suspense
            fallback={
              <div className="h-40 bg-muted/30 rounded motion-safe:animate-pulse" />
            }
          >
            <ExerciseFormContent exerciseName={decodedName} />
          </Suspense>
        </div>
      ) : hasNoSessions ? (
        <EmptyState
          icon={Dumbbell}
          accent={THEME.lifting}
          headline="No sessions logged yet"
          sub={`Log ${decodedName} on a workout to start tracking your progression here.`}
          action={{ label: "Go to Train", href: "/program" }}
        />
      ) : (
        <>
          {/* ── Bests by reps ───────────────────────────────── */}
          {!isTimed && repRangePRs.length > 0 && (
            <div className="@container rounded-2xl bg-card p-4 space-y-3 surface-flat">
              <div className="flex items-center gap-2">
                <Trophy className="size-4 text-achievement" />
                <h3 className="text-base font-bold text-foreground">
                  Bests by reps
                </h3>
              </div>
              <div className="grid grid-cols-4 gap-2 @max-[15em]:grid-cols-2">
                {repRangePRs.map((pr) => (
                  <div key={pr.reps} className="text-center">
                    <SectionLabel>{pr.reps}RM</SectionLabel>
                    <p className="text-lg font-extrabold font-figure tabular-nums text-foreground mt-0.5">
                      {formatBodyweightOrLoad(pr.weightKg, false)}
                      {pr.weightKg > 0 && (
                        <>
                          {" "}
                          <span className="font-sans text-micro font-normal text-muted-foreground">
                            {unitLabel}
                          </span>
                        </>
                      )}
                    </p>
                    <p className="text-micro text-muted-foreground mt-0.5">
                      {formatDayMonth(parseLocalDate(pr.date))}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ── Training loads (%1RM) — collapsible reference strip ─── */}
          {!isTimed && !isBodyweight && headerStats.best1RM > 0 && (
            <div className="@container rounded-2xl bg-card surface-flat overflow-hidden">
              <Button
                type="button"
                variant="ghost"
                fullWidth
                aria-expanded={showLoads}
                aria-controls="exercise-training-loads"
                onClick={() => {
                  haptic("select");
                  setShowLoads((open) => !open);
                }}
                className="justify-between rounded-none px-4 py-3 text-sm font-semibold text-foreground"
                rightIcon={
                  <ChevronDown
                    aria-hidden="true"
                    className={`size-4 text-muted-foreground transition-transform ${showLoads ? "rotate-180" : ""}`}
                  />
                }
              >
                Training loads (%1RM)
              </Button>
              <Collapse
                open={showLoads}
                id="exercise-training-loads"
                className="border-t border-border/40 px-4 py-3"
              >
                <div className="grid grid-cols-4 gap-2 @max-[15em]:grid-cols-2">
                  {[95, 90, 85, 80, 75, 70, 65, 60].map((pct) => (
                    <div
                      key={pct}
                      className="rounded-lg bg-muted/50 px-2 py-2 text-center"
                    >
                      <p className="text-micro font-semibold font-mono tabular-nums text-muted-foreground">
                        {pct}%
                      </p>
                      <p className="mt-0.5 text-sm font-bold font-mono tabular-nums text-foreground">
                        {kitLoadIn(
                          (headerStats.best1RM * pct) / 100,
                          liftUnit,
                          exercise?.id
                        )}{" "}
                        <span className="text-micro font-normal text-muted-foreground">
                          {unitLabel}
                        </span>
                      </p>
                    </div>
                  ))}
                </div>
              </Collapse>
            </div>
          )}

          {/* ── Time range: the same track as Progress's own ranges. */}
          <SegmentedControl
            ariaLabel="Chart time range"
            size="sm"
            value={timeRange}
            onChange={(value) => {
              haptic("light");
              if (!isRangeOpen(value, isPro)) {
                track("paywall_cta_clicked", { source: "history" });
                navigate(HISTORY_UPGRADE_PATH);
                return;
              }
              setTimeRange(value);
            }}
            options={RANGE_ORDER.map((r) => ({
              value: r,
              label: <RangeLabel range={r} locked={!isRangeOpen(r, isPro)} />,
            }))}
          />

          {/* ── Chart with metric toggle ────────────────────────────── */}
          {hasOnlyOneSession ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              Log more sessions to see progression
            </p>
          ) : (
            <div className="@container rounded-2xl bg-card p-4 space-y-3 surface-flat">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <SectionLabel>Progression ({chartUnit})</SectionLabel>
                <SegmentedControl
                  ariaLabel="Progression metric"
                  value={displayMetric}
                  onChange={(value) => {
                    haptic("light");
                    setMetric(value);
                  }}
                  options={metricOptions.map((m) => ({
                    value: m,
                    label: isTimed
                      ? "Seconds"
                      : isBodyweight && m === "1RM"
                        ? "Reps"
                        : m === "1RM"
                          ? "Est. 1RM"
                          : m === "Max Weight"
                            ? "Max weight"
                            : m,
                  }))}
                  className="p-0.5 rounded-full [&_button]:flex-none [&_button]:min-w-[44px] [&_button]:rounded-full [&_button]:px-2 [&_button]:text-micro @max-[12em]:w-full @max-[12em]:flex-col @max-[12em]:rounded-2xl"
                />
              </div>
              <ChartReading line={progressReading} />
              <Suspense
                fallback={
                  <div className="h-40 bg-muted/30 rounded motion-safe:animate-pulse" />
                }
              >
                <ExerciseProgressChart
                  data={chartData}
                  accent={THEME.lifting}
                  metricLabel={metricLabel}
                  unit={chartUnit}
                />
              </Suspense>
            </div>
          )}

          {/* ── Recent sessions list ────────────────────────────────── */}
          <div className="rounded-2xl bg-card overflow-hidden surface-flat">
            <div className="px-4 pt-4 pb-3 border-b border-border/30">
              <h3 className="text-base font-bold text-foreground">
                Recent sessions
              </h3>
            </div>
            {filteredSessions.length === 0 ? (
              <div className="px-4 py-6 text-center space-y-2">
                <p className="text-xs text-muted-foreground">
                  No sessions in this range.
                </p>
                {isRangeOpen("All", isPro) && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      haptic("select");
                      setTimeRange("All");
                    }}
                  >
                    Show all time
                  </Button>
                )}
              </div>
            ) : (
              <div className="divide-y divide-border/20">
                {[...filteredSessions]
                  .reverse()
                  .slice(0, 20)
                  .map((s) => {
                    const previous = previousSets.get(s.workoutId);
                    const isPR = prSessions.has(s.workoutId);
                    const inlineSets = s.sets
                      .slice(0, 6)
                      .map((set) =>
                        isTimed
                          ? `${set.reps} s`
                          : `${formatBodyweightOrLoad(set.weightKg, false)}×${set.reps}`
                      );
                    const extraSetCount = s.sets.length - inlineSets.length;
                    return (
                      <Link
                        key={s.workoutId}
                        to={`/workout/${encodeURIComponent(s.workoutId)}`}
                        onClick={() => haptic("light")}
                        className="flex min-h-[44px] flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 transition-colors active:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
                      >
                        <div className="min-w-[min(100%,8em)] flex-1">
                          <div className="flex items-center gap-1.5">
                            <p className="text-xs font-medium text-foreground">
                              {formatDayMonth(parseLocalDate(s.date))}
                            </p>
                            {isPR && (
                              <span className="text-micro font-bold px-1.5 py-0.5 rounded-full bg-achievement/15 text-achievement-strong">
                                Best
                              </span>
                            )}
                          </div>
                          <p className="text-xs font-mono tabular-nums text-muted-foreground mt-0.5">
                            {s.sets.length} set{s.sets.length !== 1 ? "s" : ""}
                            {" · "}
                            {isTimed
                              ? `${s.totalReps} s total`
                              : isBodyweight
                                ? `${s.totalReps} reps total`
                                : `${Math.round(liftVolumeIn(s.volume, liftUnit)).toLocaleString()} ${unitLabel} volume`}
                          </p>
                          {inlineSets.length > 0 && (
                            <p className="mt-1 text-micro font-mono tabular-nums text-muted-foreground break-words">
                              {inlineSets.join(" · ")}
                              {extraSetCount > 0 ? ` +${extraSetCount}` : ""}
                            </p>
                          )}
                        </div>
                        <div className="ml-auto max-w-full text-right flex-shrink-0">
                          <p className="text-sm font-bold font-mono tabular-nums text-foreground">
                            {s.topSet
                              ? isTimed
                                ? `${s.topSet.reps} s`
                                : `${formatBodyweightOrLoad(s.topSet.weightKg, true)} × ${s.topSet.reps}`
                              : "—"}
                          </p>
                          {previous && (
                            <p className="text-xs font-medium font-mono tabular-nums text-muted-foreground mt-0.5">
                              Last:{" "}
                              {isTimed
                                ? `${previous.reps} s`
                                : `${formatBodyweightOrLoad(previous.weightKg, true)} × ${previous.reps}`}
                            </p>
                          )}
                        </div>
                        <ChevronRight
                          aria-hidden="true"
                          className="size-4 shrink-0 text-muted-foreground"
                        />
                      </Link>
                    );
                  })}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

import SectionLabel from "@/components/ui/SectionLabel";
import { useMemo, useState, Suspense, useCallback } from "react";
import { lazyRetry } from "@/lib/lazyRetry";
import { useParams, useNavigate, useLocation, Link } from "react-router-dom";
import { ChevronRight, ChevronDown, Trophy, Search } from "lucide-react";
import { LiftIcon } from "@/components/icons/TroposIcons";
import { BackButton } from "@/components/ui/BackButton";
import { Button } from "@/components/ui/Button";
import Collapse from "@/components/ui/Collapse";
import PageShell from "@/components/ui/PageShell";
import SectionHeading from "@/components/ui/SectionHeading";
import { useWorkouts } from "@/hooks/useWorkouts";
import { EXERCISES } from "@/lib/exercises";
import { epley1RMExact } from "@/lib/analytics";
import {
  formatDayMonth,
  formatWeekdayDayMonth,
  joinFacts,
} from "@/utils/formatters";
import { createdAtMs } from "@/lib/activityFeedItem";
import { useLiftUnit } from "@/hooks/useLiftUnit";
import { liftUnitLabel, liftVolumeIn, wholeLoadIn } from "@/lib/liftLoad";
import { sessionSetsLine } from "@/lib/setResult";
import {
  formatKitLoad,
  formatTargetLoad,
  kitLoadIn,
  onTheKitOrLighter,
} from "@/features/program/loadSteps";
import { dataColour } from "@/lib/theme";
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
import { workoutTitle } from "@/lib/workoutLabels";
import ExerciseThumb from "@/components/program/ExerciseThumb";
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

type Metric = "1RM" | "Max Weight" | "Volume";

interface SessionSummary {
  /** The saved workout this session is part of: its row opens it. */
  workoutId: string;
  /** The session's name, as its own page heads it. */
  title: string;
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
  /* The session picked on the chart; none picked is the latest. */
  const [pickedId, setPickedId] = useState<string | null>(null);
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
        title: workoutTitle(w),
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
  /* What the page's figure, the latest session's, is called. */
  const metricLabel = isTimed
    ? "Longest hold"
    : displayMetric === "Volume"
      ? "Volume"
      : isBodyweight
        ? "Total reps"
        : displayMetric === "1RM"
          ? "Estimated max"
          : "Heaviest set";
  const chartUnit = isTimed
    ? "s"
    : isBodyweight && displayMetric !== "Volume"
      ? "reps"
      : unitLabel;

  // The one session that holds the best of the chosen metric, over every
  // session and not only the visible range. Gold marks a best that stands:
  // on a lift that is going up, each session was a best on its day, and
  // half the list and half the chart were gold. Stored values are compared,
  // before unit conversion or display rounding, and a tie does not take it.
  const bestSessionId = useMemo(() => {
    let best: string | null = null;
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
        best = s.workoutId;
      }
    }
    return best;
  }, [allSessions, displayMetric, isBodyweight, isTimed]);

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

  const totalSets = useMemo(
    () => allSessions.reduce((t, s) => t + s.sets.length, 0),
    [allSessions]
  );

  /* One session's figure for a metric, in the lifter's unit. */
  const valueOf = useCallback(
    (s: SessionSummary, of: Metric): number => {
      if (isTimed) return s.topSet?.reps ?? 0;
      if (of === "Volume") return liftVolumeIn(s.volume, liftUnit);
      if (isBodyweight) return s.totalReps;
      if (of === "1RM") return wholeLoadIn(s.e1rm, liftUnit);
      return kitLoadIn(s.maxWeight, liftUnit, exercise?.id);
    },
    [exercise?.id, isBodyweight, isTimed, liftUnit]
  );

  // The best of every session, not of the range, so a best is a best.
  const bestOf = (of: Metric) =>
    allSessions.reduce((best, s) => Math.max(best, valueOf(s, of)), 0);
  const best1RM = allSessions.reduce((best, s) => Math.max(best, s.e1rm), 0);

  const chartData = useMemo(
    () =>
      filteredSessions.map((s) => ({
        date: s.date,
        value: valueOf(s, displayMetric),
        isPR: s.workoutId === bestSessionId,
      })),
    [filteredSessions, displayMetric, bestSessionId, valueOf]
  );

  const latestIndex = filteredSessions.length - 1;
  const foundIndex = filteredSessions.findIndex(
    (s) => s.workoutId === pickedId
  );
  const pickedIndex = foundIndex === -1 ? latestIndex : foundIndex;
  /* The session the figure, its line and the row under the chart are about. */
  const shown = filteredSessions[pickedIndex] ?? allSessions.at(-1);

  /* The chart's first point in the range against the session shown, under
     that session's own figure: "99 kg", "Up 15 kg since 19 Aug." */
  const progressText =
    pickedIndex === 0 && filteredSessions.length > 1
      ? "Where this chart starts."
      : exerciseProgressReading(
          chartData.slice(0, pickedIndex + 1),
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

  const waiting = loading && (tab !== "form" || !exercise);
  // A failed read is not an exercise nobody has logged: both empty states
  // below would tell the person something untrue.
  const unread = !waiting && failed && (tab !== "form" || !exercise);

  // Exercise name didn't match anything in the database (user renamed
  // an exercise, or a typo in the URL). Still handle gracefully — the
  // shared hexagon EmptyState carries the single back affordance, so the
  // separate top "Back" button is dropped here (it duplicated the action).
  if (!waiting && !unread && !exercise && allSessions.length === 0) {
    return (
      <EmptyState
        icon={Search}
        accent={dataColour("lifting")}
        headline="Exercise not found"
        sub={`"${decodedName}" isn’t in your logs or the exercise library.`}
        action={{ label: "Browse exercises", onClick: goBack }}
      />
    );
  }

  const hasNoSessions = allSessions.length === 0;
  const hasOnlyOneSession = allSessions.length === 1;
  const shownLine =
    shown?.topSet &&
    sessionSetsLine(shown.sets, shown.topSet, isTimed, liftUnit, exercise?.id);
  const unitOf = (of: Metric) =>
    isTimed ? "s" : isBodyweight && of !== "Volume" ? "reps" : unitLabel;
  const figure = (of: Metric, value: number) => (
    <>
      {value.toLocaleString()}{" "}
      <span className="font-sans text-sm font-medium text-muted-foreground">
        {unitOf(of)}
      </span>
    </>
  );

  return (
    <PageShell
      /* Two lines rather than a cut one: a third of the catalogue's names
         do not fit beside a button and a drawing at 393px. */
      title={<span className="block text-balance">{decodedName}</span>}
      eyebrow={<BackButton onClick={goBack} />}
      subtitle={
        exercise
          ? joinFacts([exercise.category, exercise.equipment.toLowerCase()])
          : undefined
      }
      className={ONE_CARD_RADIUS}
    >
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

      {waiting ? (
        /* The figure, its line and the chart, in their own places. */
        <div className="space-y-4" role="status" aria-label="Loading">
          <div className="space-y-2">
            <div className="h-[18px] w-32 rounded bg-muted motion-safe:animate-pulse" />
            <div className="h-[48px] w-40 rounded-xl bg-muted motion-safe:animate-pulse" />
            <div className="h-[24px] w-48 rounded bg-muted motion-safe:animate-pulse" />
          </div>
          <div className="h-[200px] rounded-2xl bg-muted motion-safe:animate-pulse" />
        </div>
      ) : unread ? (
        <ErrorState
          title="Couldn’t load your sessions"
          retry={{ onClick: retryWorkouts }}
        />
      ) : effectiveTab === "board" && boardId ? (
        <Suspense
          fallback={
            <div className="h-40 bg-muted rounded-2xl motion-safe:animate-pulse" />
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
              <div className="h-40 bg-muted rounded motion-safe:animate-pulse" />
            }
          >
            <ExerciseFormContent exerciseName={decodedName} />
          </Suspense>
        </div>
      ) : hasNoSessions ? (
        <EmptyState
          icon={LiftIcon}
          accent={dataColour("lifting")}
          headline="No sessions logged yet"
          sub={`Log ${decodedName} on a workout to start tracking your progression here.`}
          action={{ label: "Go to Train", href: "/program" }}
        />
      ) : (
        <>
          {/* ── The lift, as it stands: the latest session's figure, what it
              has done since the start of the range, and the line it drew.
              On the page itself, with no card. */}
          <section aria-label="Progress" className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0" aria-live="polite">
                <p className="text-sm font-medium text-muted-foreground">
                  {metricLabel}
                  {shown && `, ${formatDayMonth(parseLocalDate(shown.date))}`}
                  {/* Gold text alone, as a best is said everywhere else. */}
                  {shown?.workoutId === bestSessionId && (
                    <span className="font-semibold text-achievement-strong">
                      {" "}
                      · Best
                    </span>
                  )}
                </p>
                <p
                  className="mt-1 text-display font-extrabold font-figure text-foreground"
                  data-testid="exercise-figure"
                >
                  {(shown ? valueOf(shown, displayMetric) : 0).toLocaleString()}
                  {/* The space is the unit's size, not the figure's. */}
                  <span className="font-sans text-h3 font-semibold text-muted-foreground">
                    {" "}
                    {chartUnit}
                  </span>
                </p>
                <ChartReading
                  line={progressReading}
                  className="mt-1 text-base text-lifting-strong"
                />
              </div>
              {exercise && (
                <ExerciseThumb exerciseId={exercise.id} className="size-28" />
              )}
            </div>

            {hasOnlyOneSession ? (
              <p className="py-4 text-sm text-muted-foreground">
                Log more sessions to see progression
              </p>
            ) : (
              <Suspense
                fallback={
                  <div className="h-[200px] bg-muted rounded-2xl motion-safe:animate-pulse" />
                }
              >
                <ExerciseProgressChart
                  data={chartData}
                  accent={dataColour("lifting")}
                  metricLabel={metricLabel}
                  unit={chartUnit}
                  pickedIndex={pickedIndex}
                  onPick={(index) =>
                    setPickedId(filteredSessions[index]?.workoutId ?? null)
                  }
                />
              </Suspense>
            )}

            {/* The session the figure is about, and the way to it. */}
            {shown && (
              <Link
                to={`/workout/${encodeURIComponent(shown.workoutId)}`}
                onClick={() => haptic("light")}
                className="flex min-h-[56px] items-center gap-3 rounded-2xl bg-card px-4 py-3 surface-flat transition-colors active:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-base font-semibold text-foreground">
                    {shown.title}
                  </span>
                  <span className="block text-sm text-muted-foreground">
                    {formatWeekdayDayMonth(parseLocalDate(shown.date))}
                  </span>
                </span>
                {shownLine && (
                  <span className="text-sm font-semibold text-foreground">
                    <span aria-hidden="true">{shownLine.shown}</span>
                    <span className="sr-only">{shownLine.spoken}</span>
                  </span>
                )}
                <ChevronRight
                  aria-hidden="true"
                  className="size-4 shrink-0 text-muted-foreground"
                />
              </Link>
            )}

            {/* ── The all-time bests, which are also the chart's switch.
                The name comes first in the markup, so a screen reader says
                what a figure is before the figure. */}
            {metricOptions.length > 1 && (
              <SegmentedControl
                ariaLabel="Progression metric"
                emphasis="tabs"
                layout="fill-wrap"
                value={displayMetric}
                onChange={(value) => {
                  haptic("light");
                  setMetric(value);
                }}
                options={metricOptions.map((of) => ({
                  value: of,
                  label: (
                    <span className="flex flex-col-reverse items-center py-1.5">
                      <span className="text-xs font-medium">
                        {of === "Volume"
                          ? "Most volume"
                          : isBodyweight
                            ? "Most reps"
                            : of === "1RM"
                              ? "Best est. max"
                              : "Heaviest"}
                      </span>{" "}
                      <span className="text-base font-bold font-mono text-foreground">
                        {figure(of, bestOf(of))}
                      </span>
                    </span>
                  ),
                }))}
              />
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
          </section>

          {/* ── Bests by reps ───────────────────────────────── */}
          {/* One best is the row above over again. */}
          {!isTimed && repRangePRs.length > 1 && (
            <div className="@container rounded-2xl bg-card p-[16px] space-y-3 surface-flat">
              <SectionHeading size="compact">
                <span className="flex items-center gap-2">
                  <Trophy
                    aria-hidden="true"
                    className="size-4 text-achievement"
                  />
                  Bests by reps
                </span>
              </SectionHeading>
              <div className="grid grid-cols-4 gap-2 @max-[15em]:grid-cols-2">
                {repRangePRs.map((pr) => (
                  <div key={pr.reps}>
                    <SectionLabel>
                      {pr.reps} {pr.reps === 1 ? "rep" : "reps"}
                    </SectionLabel>
                    <p className="mt-0.5 text-base font-bold font-mono text-foreground">
                      {formatBodyweightOrLoad(pr.weightKg, false)}
                      {pr.weightKg > 0 && (
                        <>
                          {" "}
                          <span className="font-sans text-xs font-normal text-muted-foreground">
                            {unitLabel}
                          </span>
                        </>
                      )}
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {formatDayMonth(parseLocalDate(pr.date))}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ── What to put on the bar for a share of that max ────── */}
          {!isTimed && !isBodyweight && best1RM > 0 && (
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
                className="justify-between rounded-none px-[16px] py-3 text-left text-base font-semibold text-foreground"
                rightIcon={
                  <ChevronDown
                    aria-hidden="true"
                    className={`size-4 text-muted-foreground transition-transform ${showLoads ? "rotate-180" : ""}`}
                  />
                }
              >
                Weights for your level
              </Button>
              <Collapse
                open={showLoads}
                id="exercise-training-loads"
                className="px-[16px] pb-4"
              >
                <p className="text-sm text-muted-foreground">
                  Shares of your best estimated max, rounded down to a weight
                  you can load.
                </p>
                <div className="mt-3 grid grid-cols-4 gap-2 @max-[15em]:grid-cols-2">
                  {[95, 90, 85, 80, 75, 70, 65, 60].map((pct) => (
                    <div key={pct} className="rounded-lg bg-muted px-2 py-2">
                      <p className="text-xs font-medium text-muted-foreground">
                        {pct}%
                      </p>
                      <p className="mt-0.5 text-sm font-bold text-foreground">
                        {formatTargetLoad(
                          onTheKitOrLighter(
                            exercise?.id,
                            (best1RM * pct) / 100,
                            liftUnit
                          ),
                          liftUnit,
                          exercise?.id
                        )}
                      </p>
                    </div>
                  ))}
                </div>
              </Collapse>
            </div>
          )}

          {/* ── Recent sessions list ────────────────────────────────── */}
          <div className="@container rounded-2xl bg-card overflow-hidden surface-flat">
            <SectionHeading
              size="compact"
              className="px-[16px] pt-4 pb-1"
              action={
                <span className="text-xs text-muted-foreground">
                  {allSessions.length} in all, {totalSets}{" "}
                  {totalSets === 1 ? "set" : "sets"}
                </span>
              }
            >
              Recent sessions
            </SectionHeading>
            {filteredSessions.length === 0 ? (
              <div className="px-4 py-6 text-center space-y-2">
                <p className="text-sm text-muted-foreground">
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
              <div>
                {[...filteredSessions]
                  .reverse()
                  .slice(0, 20)
                  .map((s) => {
                    const isPR = s.workoutId === bestSessionId;
                    const line =
                      s.topSet &&
                      sessionSetsLine(
                        s.sets,
                        s.topSet,
                        isTimed,
                        liftUnit,
                        exercise?.id
                      );
                    return (
                      /* One line a session: its volume is the chart's, and
                         every set is on the workout it opens. At larger
                         text (a row under 15em) the sets drop under the
                         date together, rather than running out of it. */
                      <Link
                        key={s.workoutId}
                        to={`/workout/${encodeURIComponent(s.workoutId)}`}
                        onClick={() => haptic("light")}
                        className="row-divider [--row-start:16px] flex min-h-[44px] items-center gap-x-[12px] px-[16px] py-3 transition-colors active:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
                      >
                        <span className="flex min-w-0 flex-1 items-baseline justify-between gap-x-[12px] gap-y-0.5 @max-[15em]:flex-wrap">
                          <span className="shrink-0 text-sm text-muted-foreground">
                            {formatDayMonth(parseLocalDate(s.date))}
                          </span>
                          <span className="flex min-w-0 items-baseline gap-x-[8px] @max-[15em]:flex-wrap">
                            {/* Gold text alone, as a best is said
                                everywhere else (DS3). */}
                            {isPR && (
                              <span className="text-xs font-semibold text-achievement-strong">
                                Best
                              </span>
                            )}
                            <span
                              aria-hidden="true"
                              className="text-sm font-semibold text-foreground"
                            >
                              {line ? line.shown : "—"}
                            </span>
                            {line && (
                              <span className="sr-only">{line.spoken}</span>
                            )}
                          </span>
                        </span>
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
    </PageShell>
  );
}

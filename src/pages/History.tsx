import {
  useMemo,
  useEffect,
  useRef,
  useCallback,
  useState,
  Suspense,
} from "react";
import { lazyRetry } from "@/lib/lazyRetry";
import { haptic } from "@/lib/haptic";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { m } from "framer-motion";
import PageShell from "@/components/ui/PageShell";
import { pageItemVariant } from "@/components/ui/pageMotion";
import { useMeals } from "@/hooks/useMeals";
import { useMealsInRange } from "@/hooks/useMealsInRange";
import { useLifetimeMealStats } from "@/hooks/useLifetimeMealStats";
import { usePullToRefresh } from "@/hooks/usePullToRefresh";
import PullToRefreshIndicator from "@/components/ui/PullToRefreshIndicator";
import { useStallWatch } from "@/hooks/useStallWatch";
import { useRunningStats } from "@/hooks/useRunningStats";
import { useWorkouts, workoutTonnageKg } from "@/hooks/useWorkouts";
import {
  bestEfforts,
  recentWeeklyRunKm,
  runningPageInsight,
} from "@/lib/runInsights";
import { TRAINING_LOAD_DAYS } from "@/lib/trainingLoadWindow";
import { focusLabel } from "@/features/program/trainingBlock";
import type { PrimaryGoal } from "@/features/program/programTypes";
import { useLifetimeRunStats } from "@/hooks/useLifetimeRunStats";
import { useAuth, useUid } from "@/lib/auth";
import { noCountedSessionYet } from "@/lib/noCountedSession";
import {
  foodDayTargetRowsExpected,
  keepFoodDayTargetRows,
} from "@/lib/foodDayTargetsMemory";
import { useSubscription } from "@/lib/subscription";
import { track } from "@/lib/paywallAnalytics";
import {
  HISTORY_UPGRADE_PATH,
  isRangeOpen,
  lockedRanges,
} from "@/lib/historyAccess";
import { badgeShelfPath } from "@/lib/badgeShelfLink";
import { useEffectiveTargets } from "@/hooks/useEffectiveTargets";
import { useTrainingFuelData } from "@/hooks/useTrainingFuelData";
import { THEME } from "@/lib/theme";
import { adherenceTone } from "@/lib/adherenceTone";
import { buildDelta } from "@/lib/deltaFormat";
import { resolveBodyWeightUnit } from "@/lib/weightUnits";
import { leadPlan } from "@/lib/performanceWeekBreakdown";
import TimeRangePills from "@/components/analytics/TimeRangePills";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import SectionHeading from "@/components/ui/SectionHeading";
import { Button } from "@/components/ui/Button";
import { buttonClasses } from "@/components/ui/buttonClasses";
import { ONE_CARD_RADIUS } from "@/components/ui/cardClasses";
import ChartEntranceScope from "@/components/ui/ChartEntranceScope";
import PeriodSummaryCard, {
  type SummaryFigure,
} from "@/components/analytics/PeriodSummaryCard";
import PerformanceSection from "@/components/analytics/PerformanceSection";
import AnalyticsTrends from "@/components/analytics/AnalyticsTrends";
import AnalyticsMuscles from "@/components/analytics/AnalyticsMuscles";
const TrainingWeeksCard = lazyRetry(
  () => import("@/components/analytics/TrainingWeeksCard")
);
import {
  liftingBins,
  liftingFigures,
  runningBins,
  runningFigures,
} from "@/lib/trainingWeeks";
const LiftProgressCard = lazyRetry(
  () => import("@/components/analytics/LiftProgressCard")
);
const MuscleVolumeCard = lazyRetry(
  () => import("@/components/analytics/MuscleVolumeCard")
);
import { volumeTargetsFor } from "@/features/program/volumeTargets";
const RunPaceCard = lazyRetry(
  () => import("@/components/analytics/RunPaceCard")
);
const FastestKilometresCard = lazyRetry(
  () => import("@/components/analytics/FastestKilometresCard")
);
const WeightRateCard = lazyRetry(
  () => import("@/components/analytics/WeightRateCard")
);
const FoodDaysCard = lazyRetry(
  () => import("@/components/analytics/FoodDaysCard")
);
import { foodDaysReading } from "@/lib/foodDays";
import { useDailyTargetsInRange } from "@/hooks/useDailyTargetsInRange";
import {
  bodyLine,
  foodLine,
  goDeeperLines,
  liftingLine,
  runningLine,
} from "@/components/analytics/goDeeperLines";
import { currentWeightRate } from "@/utils/weightTrend";
import { attestedWeeklyRateKg } from "@/lib/goalWeightPlan";
import { useMacroPalette } from "@/hooks/useMacroPalette";
import {
  nutritionRows,
  predictionRow,
  weightRow,
  type TrendRow,
} from "@/components/analytics/trendRows";
import {
  countChange,
  distanceChange,
  previousRangeLabel,
  rollingRangeLabel,
  usualBinAmount,
  volumeChange,
} from "@/lib/periodSummary";
import { useBodyweightTrend } from "@/hooks/useBodyweightTrend";
import {
  paceTableFromFitness,
  predictedRaceTimesFromFitness,
} from "@/lib/runPaces";
const FoodAverages = lazyRetry(
  () => import("@/components/analytics/FoodAverages")
);
const WorkoutHistoryList = lazyRetry(
  () => import("@/components/workout/WorkoutHistoryList")
);
import SectionEmptyCTA from "@/components/analytics/SectionEmptyCTA";
import ProgressDayOne from "@/components/analytics/ProgressDayOne";
import AnalyticsGoDeeper, {
  AnalyticsBackRow,
  type AnalyticsPage,
} from "@/components/analytics/AnalyticsGoDeeper";
const RacePredictionsCard = lazyRetry(
  () => import("@/components/analytics/RacePredictionsCard")
);
const RunIntensitySplitCard = lazyRetry(
  () => import("@/components/analytics/RunIntensitySplitCard")
);
import { distanceLabel } from "@/lib/runLabels";
import { distanceIn, distanceUnitLabel } from "@/lib/distanceUnits";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import { useLiftUnit } from "@/hooks/useLiftUnit";
import { liftUnitLabel, liftVolumeIn } from "@/lib/liftLoad";
import { Footprints, Trophy, UtensilsCrossed } from "lucide-react";
import { SectionErrorBoundary } from "@/components/SectionErrorBoundary";
import {
  Skeleton,
  ChartSkeleton,
  PeriodSummarySkeleton,
  ProgressDayOneSkeleton,
} from "@/components/LoadingSkeleton";
import ArrivalFade from "@/components/ui/ArrivalFade";
import { useArrivedAfterLoading } from "@/hooks/useArrivedAfterLoading";
import {
  formatVolume,
  formatDistance,
  abbreviateK,
  formatDayMonth,
} from "@/utils/formatters";
import {
  track as trackHistoryEvent,
  type HistoryRange,
  type HistoryTab,
} from "@/lib/historyAnalytics";
import HistoryOfflineBanner from "@/components/analytics/HistoryOfflineBanner";
/* AnalyticsAnchorChips removed PR 7b follow-up — see note inline
   below where it would have rendered. */
import { useWeekPulse } from "@/hooks/useWeekPulse";
import {
  historyRange,
  liftFigures,
  liftingPageFigures,
  nutritionFigures,
  periodSummaryFigures,
  runRecordRows,
} from "@/lib/historyFigures";
import { trainingHistorySearch } from "@/lib/trainingHistory";
import {
  comparisonStartKey,
  rangeChangeReading,
  type RangeReadingKind,
} from "@/lib/historyReadings";
import type { ChartReadingLine } from "@/components/analytics/ChartReading";
import type { SummaryChange } from "@/lib/periodSummary";
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";
import { useDayMoment } from "@/hooks/useDayMoment";
import {
  computeMuscleRecovery,
  hitsFromWorkoutDocs,
  recoveryForHeatMapGroups,
  RECOVERY_LOOKBACK_DAYS,
} from "@/lib/muscleRecovery";

import { runIntensitySplit } from "@/lib/runIntensitySplit";
import WeeklyReviewRow from "@/components/analytics/WeeklyReviewRow";

const MuscleHeatMap = lazyRetry(
  () => import("@/components/analytics/MuscleHeatMap")
);
const HybridLoadCard = lazyRetry(
  () => import("@/components/analytics/HybridLoadCard")
);
const ConsistencyCalendarCard = lazyRetry(
  () => import("@/components/analytics/ConsistencyCalendarCard")
);
const ShoeMileageSection = lazyRetry(
  () => import("@/components/run/ShoeMileageSection")
);
const WeightLogSheet = lazyRetry(
  () => import("@/components/home/WeightLogSheet")
);
import { CALORIE_UNIT } from "@/utils/formatNutrition";

const PRsTab = lazyRetry(() => import("@/components/analytics/PRsTab"));
const TrendWeight = lazyRetry(() =>
  import("@/components/progress/TrendWeight").then((m) => ({
    default: m.TrendWeight,
  }))
);
const CalorieBalanceChart = lazyRetry(
  () => import("@/components/progress/CalorieBalanceChart")
);
const ProgressPhotos = lazyRetry(
  () => import("@/components/progress/ProgressPhotos")
);

/* Two tabs: Analytics and Bests (Trim1 calls 3(c) and 6, 11 November
   2026). The page is Progress since App1 Q4 (13 November 2026), so the
   first tab says Overview; its `?tab=` value stays "analytics" for the
   links already saved.

   Hist5b consolidated six tabs to three after the Performance fold and
   the PRs tab: Analytics, PRs and Badges. It called the Badges tab an
   interim place and said badges would move to the profile. They have:
   the profile shows a person's badges above their medals, and on your
   own "See all" opens the collection this tab held
   (`features/streaks/BadgeShelf.tsx`). A link that named the tab lands
   there (`BADGE_TAB_NAMES`, below).

   The third slot briefly held a MILESTONES chronology; do not bring it
   back. Its dominant entry kind was `lift-pr`, which the PRs tab already
   shows as a current-bests table and `ExerciseHistory`, one tap down the
   chevron on every PR row, already shows as a per-lift progression
   chart, and the PRs tab carries "Recent bests · Last 30 days" on top of
   that. A third, flatter projection of the same lifts is not a third
   role. */
type FilterTab = "analytics" | "prs";

const VALID_TABS: FilterTab[] = ["analytics", "prs"];

/* What the Badges tab was called, in `?tab=`, a `#` anchor or the
   `history-tab` hint: "badges", then "milestones" while the third slot
   was the chronology, then "badges" again. Each opens the badge
   collection on the person's own profile now. */
const BADGE_TAB_NAMES = new Set(["badges", "milestones"]);

/* Hist5c pin 11 — legacy `?tab=` redirect map. Old URLs from
   share-cards, bookmarks, and pre-Hist5 deep-links continue to
   work. The four sport-filtered values + the old "all" value all
   redirect to "analytics" (the unified scroll page). Performance
   redirects too: it is the overview's first section, and the
   reconciliation effect opens its details for a link that named it. */
const LEGACY_TAB_REDIRECTS: Record<string, FilterTab> = {
  all: "analytics",
  running: "analytics",
  lifting: "analytics",
  nutrition: "analytics",
  performance: "analytics",
};

/* The section anchors Performance used to be scrolled to. Older
   bookmarks and the links Home's Performance row made still carry
   `#performance`; each opens the overview with the score's details
   open. */
const PERFORMANCE_ANCHORS = new Set([
  "performance",
  "performance-expanded",
  "analytics-performance",
  "analytics-performance-detail",
]);

/* DS3: the Analytics tab is a short overview with pages behind it,
   chosen by `?view=`. Absent or unknown is the overview. Four pages hold
   one discipline's charts each, which used to stack into a single scroll
   about 4,700 px tall on a phone. There was a fifth, Performance, until
   Trim1 call 5 (11 November 2026): the score is shown once, on the
   overview, and what it is made of opens there in place. */
type AnalyticsView = "overview" | AnalyticsPage;
const ANALYTICS_VIEWS: AnalyticsView[] = ["lifting", "running", "body", "food"];

/* `?score=details`: the overview's Performance card with "Score details"
   open. In the URL so a refresh, a shared link and the links that used to
   open the Performance page all land on it. */
const SCORE_PARAM = "score";
const SCORE_DETAILS = "details";
/** The retired page's `?view=` value; it opens the details now. */
const RETIRED_PERFORMANCE_VIEW = "performance";

/* Pre-Hist5 `?tab=` values that named a discipline land on its page now,
   rather than on the top of one long scroll. */
const LEGACY_TAB_TO_VIEW: Partial<Record<string, AnalyticsView>> = {
  running: "running",
  lifting: "lifting",
  nutrition: "food",
};

// Module-level so the useCallback consuming it has a stable
// reference across renders (the exhaustive-deps lint rule rightly
// flags an in-component const). Mirrors TimeRangePills' default
// options.
const VALID_RANGES = ["1W", "1M", "3M", "6M", "1Y"] as const;
type ValidRange = (typeof VALID_RANGES)[number];

function FilterPills({
  filter,
  setFilter,
}: {
  filter: FilterTab;
  setFilter: (f: FilterTab) => void;
}) {
  // Canonical iOS "track" SegmentedControl — the same control Social's
  // tabs use. Replaced the bespoke scrolling brand-fill chip row (only
  // ever three short tabs, so the scroll + edge-fades were dead weight)
  // in the Social-uniformity pass.
  return (
    <SegmentedControl
      ariaLabel="History view"
      value={filter}
      onChange={setFilter}
      /* A 36pt track with 44pt options, as Train's Lift/Run switch
         (§14m rule 18): the row was 52pt. */
      size="sm"
      options={VALID_TABS.map((f) => ({
        value: f,
        label: f === "analytics" ? "Overview" : "Bests",
      }))}
    />
  );
}

/**
 * "runs", "runs and meals", "runs, workouts and meals".
 *
 * The stall notice names the stuck source because that is what makes a
 * recurrence diagnosable — but the user reads this sentence, so it has
 * to be a sentence. `useStallWatch` returns sorted internal keys, which
 * happen to be readable here; anything less obvious would need a label
 * map rather than being printed raw.
 */
function formatSourceList(sources: string[]): string {
  if (sources.length <= 1) return sources[0] ?? "data";
  return `${sources.slice(0, -1).join(", ")} and ${sources[sources.length - 1]}`;
}

export default function History() {
  const [searchParams, setSearchParams] = useSearchParams();

  // Hist4: URL `?tab=` is now the source of truth. The previous
  // "read URL, then clear it" pattern broke the lock's URL-
  // persistence requirement — and silently dropped other query
  // params (the now-fixed `?range=` collision). Filter is derived
  // from the URL on every render; setFilter writes back via
  // setSearchParams({replace:true}) so tab-tapping doesn't
  // accumulate browser history entries. Mirrors Soc5 + Food6.
  //
  // Deep-link sources (in resolution order, first hit wins) still
  // work — but ALL of them now reconcile into the URL on mount
  // rather than living in three separate side-channels:
  //   1. ?tab=... query param  ← canonical source going forward
  //   2. #<tab> URL fragment (P2c — /history#performance from the
  //      Home PerformanceCard)
  //   3. sessionStorage("history-tab") (StreakFlame + other in-app
  //      deep-links that prefer not to pollute the URL until
  //      mount)
  //   4. "all"
  const tabFromUrl = searchParams.get("tab");
  /* A link to the Badges tab this page had. Read here, on this render,
     so the page is never drawn for a frame before the person is sent to
     their badges. The anchor and the stored hint are one-shot entry
     points the reconciliation below clears, so they are read once. */
  const [hintNamedBadges] = useState(() => {
    if (typeof window === "undefined") return false;
    if (BADGE_TAB_NAMES.has(window.location.hash.replace(/^#/, "")))
      return true;
    try {
      return BADGE_TAB_NAMES.has(sessionStorage.getItem("history-tab") ?? "");
    } catch {
      return false; // private mode: nothing to read
    }
  });
  const linkNamesBadges =
    hintNamedBadges || (!!tabFromUrl && BADGE_TAB_NAMES.has(tabFromUrl));
  /* Resolve filter from URL with legacy-redirect awareness: legacy
     `?tab=running|lifting|nutrition|all` values map to "analytics"
     (the unified scroll page). The actual URL rewrite happens in
     the reconciliation effect below; this derivation makes the
     current render correct even before the rewrite lands. */
  const filter: FilterTab = (() => {
    if (!tabFromUrl) return "analytics";
    if (VALID_TABS.includes(tabFromUrl as FilterTab))
      return tabFromUrl as FilterTab;
    const redirected = LEGACY_TAB_REDIRECTS[tabFromUrl];
    if (redirected) return redirected;
    return "analytics";
  })();
  const setFilter = useCallback(
    (next: FilterTab) => {
      setSearchParams(
        (params) => {
          const updated = new URLSearchParams(params);
          if (next === "analytics") updated.delete("tab");
          else updated.set("tab", next);
          return updated;
        },
        { replace: true }
      );
    },
    [setSearchParams]
  );

  /* Which Analytics page is open. A legacy `?tab=running` resolves to its
     page on this very render, before the reconciliation below rewrites
     the URL, so the overview never flashes first. */
  const viewFromUrl = searchParams.get("view");
  const view: AnalyticsView = ANALYTICS_VIEWS.includes(
    viewFromUrl as AnalyticsView
  )
    ? (viewFromUrl as AnalyticsView)
    : ((tabFromUrl ? LEGACY_TAB_TO_VIEW[tabFromUrl] : undefined) ?? "overview");
  /* Whether the score's details are open. A link to the retired
     Performance page (`?view=performance`, `?tab=performance`, a
     `#performance` anchor) is read here, on this very render, rather than
     after the reconciliation below rewrites it, so it never shows the
     closed card for a frame. */
  const linkNamesPerformance =
    viewFromUrl === RETIRED_PERFORMANCE_VIEW ||
    tabFromUrl === RETIRED_PERFORMANCE_VIEW ||
    (typeof window !== "undefined" &&
      PERFORMANCE_ANCHORS.has(window.location.hash.replace(/^#/, "")));
  /* Q84: the score's details (its card and ring, its 12-week chart and
     average, what it is made of) and the ranges older than 3 months are
     Pro. The 0–100 number itself is free, small on the lead (the owner,
     18 November 2026). A free account's link to either lands on what it
     has: the lead, with its verdict and number, and 3 months. */
  const { isPro } = useSubscription();
  const navigate = useNavigate();
  const openHistoryPro = useCallback(() => {
    track("paywall_cta_clicked", { source: "history" });
    navigate(HISTORY_UPGRADE_PATH);
  }, [navigate]);
  const scoreOpen =
    isPro &&
    (searchParams.get(SCORE_PARAM) === SCORE_DETAILS || linkNamesPerformance);
  /* A replace, not a push: opening a fold is not a place to go back to. */
  const setScoreOpen = useCallback(
    (open: boolean) => {
      if (open && !isPro) {
        openHistoryPro();
        return;
      }
      setSearchParams(
        (params) => {
          const updated = new URLSearchParams(params);
          if (open) updated.set(SCORE_PARAM, SCORE_DETAILS);
          else updated.delete(SCORE_PARAM);
          return updated;
        },
        { replace: true }
      );
    },
    [setSearchParams, isPro, openHistoryPro]
  );
  /* A push, not a replace: the back gesture on a page returns to the
     overview, the way a pushed screen would. */
  const setView = useCallback(
    (next: AnalyticsView) => {
      setSearchParams((params) => {
        const updated = new URLSearchParams(params);
        if (next === "overview") updated.delete("view");
        else updated.set("view", next);
        return updated;
      });
    },
    [setSearchParams]
  );
  // A page opens at its top. Skipped on mount, where the browser owns
  // the scroll position.
  const viewMountedRef = useRef(false);
  useEffect(() => {
    if (!viewMountedRef.current) {
      viewMountedRef.current = true;
      return;
    }
    window.scrollTo({ top: 0 });
  }, [view]);

  // One-shot reconciliation on mount: if the URL doesn't already
  // carry a tab AND a hash / sessionStorage hint exists, promote
  // that hint to the URL so the rest of the page can rely on URL
  // as the single source of truth. Also clears the hash and the
  // sessionStorage entry so a later refresh doesn't silently force
  // a tab the user has since navigated away from.
  const reconciledRef = useRef(false);
  useEffect(() => {
    if (reconciledRef.current) return;
    reconciledRef.current = true;

    /* On the way to the profile's badges: nothing here to reconcile, and
       the stored hint has done its job. */
    if (linkNamesBadges) {
      try {
        sessionStorage.removeItem("history-tab");
      } catch {
        /* private mode */
      }
      return;
    }

    /* Hist5c pin 11 — rewrite any legacy `?tab=` value to the
       canonical Hist5 value on first mount. Share-cards / push
       notifications / bookmarks from before the tab consolidation
       still land on the right surface; the URL bar reflects the
       new contract once they arrive. A value that named a discipline
       opens its page, and Performance opens the score's details. */
    if (tabFromUrl && LEGACY_TAB_REDIRECTS[tabFromUrl]) {
      const legacyView = LEGACY_TAB_TO_VIEW[tabFromUrl];
      if (legacyView || tabFromUrl === RETIRED_PERFORMANCE_VIEW) {
        // One update: two setSearchParams calls in a tick overwrite
        // each other.
        setSearchParams(
          (params) => {
            const updated = new URLSearchParams(params);
            updated.delete("tab");
            if (legacyView) updated.set("view", legacyView);
            else updated.set(SCORE_PARAM, SCORE_DETAILS);
            return updated;
          },
          { replace: true }
        );
      } else {
        setFilter(LEGACY_TAB_REDIRECTS[tabFromUrl]);
      }
    }

    let hintedTab: FilterTab | null = null;
    if (typeof window !== "undefined") {
      const hashRaw = window.location.hash.replace(/^#/, "");
      if (VALID_TABS.includes(hashRaw as FilterTab)) {
        hintedTab = hashRaw as FilterTab;
      } else if (LEGACY_TAB_REDIRECTS[hashRaw]) {
        // #running / #lifting etc. legacy hash deep-links also redirect.
        hintedTab = LEGACY_TAB_REDIRECTS[hashRaw];
      }
    }
    if (!hintedTab) {
      try {
        const stashedRaw = sessionStorage.getItem("history-tab");
        if (stashedRaw) {
          if (VALID_TABS.includes(stashedRaw as FilterTab)) {
            hintedTab = stashedRaw as FilterTab;
          } else if (LEGACY_TAB_REDIRECTS[stashedRaw]) {
            hintedTab = LEGACY_TAB_REDIRECTS[stashedRaw];
          }
        }
      } catch {
        /* private mode — nothing to read */
      }
    }
    // Promote to URL only if URL doesn't already have a tab and
    // the hint isn't "analytics" (which is the URL-clean state).
    if (!tabFromUrl && hintedTab && hintedTab !== "analytics") {
      setFilter(hintedTab);
    }
    // Clear the side-channel hints regardless — URL now owns the
    // state, side-channels were one-shot entry points.
    try {
      sessionStorage.removeItem("history-tab");
    } catch {
      /* private mode */
    }
    /* The retired Performance page. `?view=performance` and the
       `#performance` anchors (Home's row, PR #635, and older bookmarks)
       named a page, and before that a section of one long scroll; the
       score's details open on the overview now. The render above already
       opened them; this moves that into the URL, which drops the hash and
       the dead `view`. Skipped when a legacy `?tab=` rewrite is in
       flight: two updates in one tick overwrite each other, and that
       rewrite says where it lands. Every other hash was a one-shot tab
       hint, and is stripped. */
    const currentHash =
      typeof window !== "undefined"
        ? window.location.hash.replace(/^#/, "")
        : "";
    const legacyRewrite = !!(tabFromUrl && LEGACY_TAB_REDIRECTS[tabFromUrl]);
    const retiredView = viewFromUrl === RETIRED_PERFORMANCE_VIEW;
    if (
      !legacyRewrite &&
      (retiredView || (PERFORMANCE_ANCHORS.has(currentHash) && !viewFromUrl))
    ) {
      setSearchParams(
        (params) => {
          const updated = new URLSearchParams(params);
          if (retiredView) updated.delete("view");
          updated.set(SCORE_PARAM, SCORE_DETAILS);
          return updated;
        },
        { replace: true }
      );
    } else if (currentHash) {
      window.history.replaceState(
        null,
        "",
        window.location.pathname + window.location.search
      );
    }
    // Intentionally only on mount — the ref guard ensures this
    // runs once per page load even if React renders the effect
    // multiple times.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Hist4: range persisted via URL `?range=` per the lock's "Tab +
  // range persistence via URL search params" pin. Default '1M'
  // remains the URL-clean state — when the user is on the default
  // we strip the param so /history reads cleanly. Matches the
  // pattern landed for Food6 ci5 (`?date=`) and Soc5 (`?tab=`).
  const rangeFromUrl = searchParams.get("range");
  const urlRange: ValidRange = (VALID_RANGES as readonly string[]).includes(
    rangeFromUrl ?? ""
  )
    ? (rangeFromUrl as ValidRange)
    : "1M";
  // A free account's link to a Pro range shows 3 months (Q84).
  const timeRange: ValidRange = isRangeOpen(urlRange, isPro) ? urlRange : "3M";
  const lockedTimeRanges = lockedRanges(VALID_RANGES, isPro);
  const setTimeRange = useCallback(
    (next: string) => {
      // Defensive: TimeRangePills passes a string. Reject unknown
      // values rather than letting them silently land in the URL.
      if (!(VALID_RANGES as readonly string[]).includes(next)) return;
      if (!isRangeOpen(next, isPro)) {
        openHistoryPro();
        return;
      }
      setSearchParams(
        (params) => {
          const updated = new URLSearchParams(params);
          if (next === "1M") updated.delete("range");
          else updated.set("range", next);
          return updated;
        },
        { replace: true }
      );
      trackHistoryEvent("history_range_changed", {
        range: next as HistoryRange,
        rangeType: "pill",
      });
    },
    [setSearchParams, isPro, openHistoryPro]
  );
  const rangeDays =
    timeRange === "1W"
      ? 7
      : timeRange === "1M"
        ? 30
        : timeRange === "3M"
          ? 90
          : timeRange === "6M"
            ? 180
            : 365;

  const {
    weeklyData,
    runs,
    loading: runsLoading,
    failed: runsError,
    refresh: refreshRangeRuns,
  } = useRunningStats(rangeDays);
  /* The training cards read a window of their own: the days the load
     model reads (`TRAINING_LOAD_DAYS`), whatever range the pill shows.
     Handed the pill's runs beside every workout, the same twelve weeks of
     training read form -1.9 on 3M and -10.1 on 1W (the 28 November
     audit, Appendix F). The marathon range's usual week is read from
     them too. */
  const { runs: trainingRuns, refresh: refreshTrainingRuns } =
    useRunningStats(TRAINING_LOAD_DAYS);
  const lifetimeRuns = useLifetimeRunStats();
  const refreshRuns = useCallback(() => {
    refreshRangeRuns();
    refreshTrainingRuns();
    lifetimeRuns.refresh();
  }, [refreshRangeRuns, refreshTrainingRuns, lifetimeRuns]);
  // Lifetime totals below need EVERY workout, not just the newest 50.
  const {
    workouts,
    loading: workoutsLoading,
    failed: workoutsFailed,
    refresh: refreshWorkouts,
  } = useWorkouts({
    coverage: "complete",
  });
  const uid = useUid();
  const {
    meals,
    deletedMeals,
    hasMore: mealsPastWindow,
    loading: mealsLoading,
    error: mealsError,
    refresh: refreshMeals,
  } = useMeals();
  /* The nutrition section reads its OWN range-scoped query rather than
     slicing the 400-doc `useMeals` window, which silently truncated 3M / 6M
     / 1Y for anyone logging more than a couple of meals a day. `* 2` because
     every stat card carries a delta against the preceding comparable period,
     so the fetch has to cover both halves. */
  const {
    meals: rangeMeals,
    loading: rangeMealsLoading,
    failed: rangeMealsFailed,
    retry: retryRangeMeals,
  } = useMealsInRange(uid, rangeDays * 2);
  // The window above is every meal for an account that fits in it, so the
  // lifetime figures read nothing more; past it, one read a session.
  const lifetimeMeals = useLifetimeMealStats({
    meals,
    deletedMeals,
    hasMore: mealsPastWindow,
    loading: mealsLoading,
    error: mealsError,
  });
  const { profile } = useAuth();
  /* The range's run minutes, easy and hard, measured from each run's
     heart rate or its kilometres against the runner's tempo pace, with no
     verdict (owner, 28 November). It was an 80/20 card. */
  const tempoSlowestPace = paceTableFromFitness(profile?.runFitness)
    ?.threshold[1];
  const intensitySplit = useMemo(
    () =>
      runIntensitySplit(runs, { tempoSlowestPace: tempoSlowestPace ?? null }),
    [runs, tempoSlowestPace]
  );
  /* This week as Home and the finish screens count it, read once: the
     lifts and runs the plan holds now (`trainingWeek`; grill Q14, one
     module for every weekly count). */
  const weekPulse = useWeekPulse();
  const plannedThisWeek =
    (weekPulse?.lifts?.planned ?? 0) + (weekPulse?.runs?.planned ?? 0);
  /* The range the pill names, read once for every figure below: its
     window, the range before it, and the days an account younger than
     the range has had (`historyFigures`). Such an account has nothing in
     the range before it to compare with. */
  /* Read at the day's moment, so a History left open overnight, or brought
     back the next morning, covers the new day's window (useDayMoment). */
  const now = useDayMoment();
  const range = useMemo(
    () => historyRange(rangeDays, { createdAt: profile?.createdAt, now }),
    [rangeDays, profile?.createdAt, now]
  );
  /* Kilometres a week over the last four weeks, for the marathon range:
     the runner's own weeks, never the chart's bars, which are days on 1W
     and months on 6M and 1Y. */
  const recentWeeklyKm = useMemo(
    () =>
      recentWeeklyRunKm(trainingRuns, {
        todayKey: range.todayKey,
        startKey: range.startKey,
      }),
    [trainingRuns, range.todayKey, range.startKey]
  );
  const { startKey, joinedInRange } = range;
  const historyReturnTo = `/history${searchParams.size ? `?${searchParams}` : ""}`;
  const periodHistoryHref = `/history/sessions${trainingHistorySearch({
    from: range.sinceKey,
    to: range.todayKey,
    sport: "all",
    search: "",
  })}`;
  const unit = useDistanceUnit();
  const liftUnit = useLiftUnit();
  /**
   * The cross-cutting gate. Only the surfaces that genuinely SPAN all
   * three disciplines may use it — the period summary counts runs and
   * lifts together, and the cold-start decision needs to know that all
   * three came back empty.
   *
   * The per-sport sections below each gate on their OWN hook instead.
   * They used to share this flag, which meant the slowest of the three
   * held every section: a user whose meals query was slow (it pages 400
   * docs) sat looking at skeletons under "Running" and "Lifting" whose
   * data had already arrived. Worse as a failure mode than as a
   * slowdown — one listener that never settles blanks the entire tab
   * with no partial content and no recovery affordance, which is what
   * "analytics doesn't load" looks like from the outside.
   *
   * Splitting them means a stuck discipline costs you that discipline,
   * not the page.
   */
  const dataLoading =
    runsLoading || workoutsLoading || mealsLoading || rangeMealsLoading;
  /* Whether those reads have answered since the page opened. Until they
     have, every list is empty, which says nothing about what is logged
     (`isAnalyticsColdStart`, below). A refresh later keeps the answer the
     first reads gave. Set while rendering, so the render the reads land
     on is already right. */
  const [readsAnswered, setReadsAnswered] = useState(!dataLoading);
  if (!dataLoading && !readsAnswered) setReadsAnswered(true);
  // The overview fades in where its placeholder was (Pol1).
  const overviewArrival = useArrivedAfterLoading(dataLoading);

  /* Names whichever reads are still outstanding after the watch's own
     wait (15 s), which the saved sessions list takes too for its sync
     notice. Purely diagnostic — it never cancels or fakes a result,
     because a slow read on a bad connection is a wait, not a fault. See
     useStallWatch. */
  const stalledSources = useStallWatch({
    runs: runsLoading,
    workouts: workoutsLoading,
    meals: mealsLoading,
  });

  // Hist4 perf telemetry. renderStartRef takes its timestamp from the
  // post-mount effect (rather than lazy useState which would trip
  // react-hooks/purity for performance.now() in render). Fires once
  // when dataLoading transitions to false — the moment the user sees
  // real content instead of skeleton state. Target: <500ms p95 per
  // Hist4 cross-cutting performance pin. Same shape as food / social.
  const renderStartRef = useRef<number>(0);
  const renderReportedRef = useRef(false);
  useEffect(() => {
    renderStartRef.current = performance.now();
  }, []);
  useEffect(() => {
    if (dataLoading || renderReportedRef.current) return;
    if (renderStartRef.current === 0) return;
    const ms = performance.now() - renderStartRef.current;
    trackHistoryEvent("history_initial_render_ms", {
      durationMs: Math.round(ms),
    });
    renderReportedRef.current = true;
  }, [dataLoading]);

  // Hist4: pull-to-refresh re-fetches the data source that actually
  // benefits from a re-pull (useRunningStats is a one-shot getDocs;
  // useWorkouts + useMeals are onSnapshot listeners already live).
  // Extracted into src/hooks/usePullToRefresh.ts (shared with
  // Social + Food) — the previous inline implementation's own
  // comment said "Same touch-handler shape as Social.tsx" so
  // triplication was already a known smell.
  //
  // useRunningStats.refresh kicks off a load but doesn't return a
  // settling promise — the loading flag will flip and back. Use
  // the hook's minDisplayMs=600 to hold the spinner long enough
  // to feel like confirmation without making the gesture feel
  // stuck. The more precise alternative would be to watch
  // runsLoading directly, but that introduces a render dependency
  // loop here.
  const {
    isRefreshing: pullRefreshing,
    pull,
    readyAt: pullReadyAt,
    bindProps: pullBindProps,
  } = usePullToRefresh({
    onRefresh: () => {
      refreshRuns();
      refreshWorkouts?.();
      void refreshMeals?.();
      retryRangeMeals?.();
    },
    minDisplayMs: 600,
  });

  /* The nutrition averages' "target N" reference line.
   *
   * This read `profile.macroTargets` — a field written ONCE, by Onboarding,
   * and by nothing since. The goal-weight recipe
   * (`buildGoalWeightPersistPayload`) wrote `targetCalories` and the gram
   * fields but not this one, and neither did the weigh-in patch. The field
   * is retired now (App1 Q24). So a
   * user who onboarded at maintenance and later set a goal weight kept
   * seeing their onboarding-day plan here — "target 2,650 kcal" against a
   * plan that had been 2,100 for months, widening with every goal change,
   * weigh-in and adaptive retune.
   *
   * Reads the same effective targets Home and Food render, so the number on
   * this page cannot disagree with the number on those. */
  const effectiveTargets = useEffectiveTargets();
  const trainingFuel = useTrainingFuelData(uid, range.todayKey);
  const macroTargets = {
    calories: effectiveTargets.finalTarget,
    protein: effectiveTargets.protein,
    carbs: effectiveTargets.carbs,
    fat: effectiveTargets.fat,
  };

  // Lifetime totals — all-time aggregates shown only on the "All" tab,
  // pinned at the very bottom as a quiet "you've come this far" footer.
  /* Runs come from a one-shot whole-collection read, so records older than
     any window still count toward a total that claims to be lifetime. Meals
     do too once they outgrow the `useMeals` window, which stops at the
     newest 400: counted from the window alone, both meal figures would
     saturate there, silently, since a capped count looks exactly like a
     real one. `useLifetimeMealStats` knows when the window is everything.

     Workouts still read `useWorkouts`. Whether that hook is bounded the
     same way is a separate question on a separate surface — not assumed
     either way here, and not fixed blind. */
  const lifetimeTotals = useMemo(() => {
    const liftVolume = workouts.reduce(
      (sum, workout) => sum + workoutTonnageKg(workout),
      0
    );
    return {
      runCount: lifetimeRuns.runCount,
      runKm: lifetimeRuns.totalDistanceM / 1000,
      liftCount: workouts.length,
      liftVolume,
      mealCount: lifetimeMeals.mealCount,
      daysLogged: lifetimeMeals.daysLogged,
    };
  }, [
    workouts,
    lifetimeMeals.mealCount,
    lifetimeMeals.daysLogged,
    lifetimeRuns.runCount,
    lifetimeRuns.totalDistanceM,
  ]);

  const runningTotals = useMemo(() => {
    const runCount = weeklyData.reduce((sum, week) => sum + week.runCount, 0);
    const runDistance = weeklyData.reduce(
      (sum, week) => sum + week.totalDistance,
      0
    );
    return { runCount, runDistance };
  }, [weeklyData]);

  /* The PRs tab's running records, from every run rather than the
     range's: all-time and last-30-days outdoor records, and indoor ones
     apart. `unit` too: the values are written in it. */
  const runningPRs = useMemo(
    () => runRecordRows(lifetimeRuns.runs, range, unit),
    [lifetimeRuns.runs, range, unit]
  );

  // Per-group recovery chips for the muscle heat map (Tier-2 #6 second
  // half). NOW-state — always computed over the last RECOVERY_LOOKBACK_DAYS
  // regardless of the page's TimeRange (the card labels the carve-out).
  const muscleRecovery = useMemo(() => {
    const lookbackKey = localDateString(
      addLocalDays(parseLocalDate(range.todayKey), -RECOVERY_LOOKBACK_DAYS)
    );
    const recent = workouts.filter((w) => w.date >= lookbackKey);
    const hits = hitsFromWorkoutDocs(recent);
    return recoveryForHeatMapGroups(
      computeMuscleRecovery(hits, range.todayKey)
    );
  }, [workouts, range.todayKey]);

  /* The range's sessions, kilograms and sets per muscle, the range
     before for the changes, and the PRs tab's lift records. */
  const liftingData = useMemo(
    () => liftFigures(workouts, range),
    [workouts, range]
  );

  /* Daily food across the range, out of the days this account has had
     in it. */
  const nutrition = useMemo(
    () => nutritionFigures(rangeMeals, range),
    [rangeMeals, range]
  );

  /* The read of every run has settled: the best-ever claims and the
     range before wait for it. */
  const allRunsKnown = !lifetimeRuns.loading && !lifetimeRuns.failed;

  /* DS3 period summary — the overview's first card. Sessions, kilograms
     and distance bar by bar across the range, and the range before it
     for the changes. */
  const periodSummary = useMemo(
    () =>
      periodSummaryFigures({
        range,
        workouts,
        windowRuns: runs,
        allRuns: lifetimeRuns.runs,
        allRunsKnown,
      }),
    [range, workouts, runs, lifetimeRuns.runs, allRunsKnown]
  );

  /* The Lifting page's reading of the range: each main lift's progress,
     the sets each muscle got a week against the range for the user's
     focus, the range's sets, and the weekly average the volume bars stand
     against. */
  const liftGoal = profile?.primaryGoal as PrimaryGoal | undefined;
  // What Train's volume card judges each muscle against, so the two never
  // disagree: the band at the person's level, its floor lowered to what
  // their days and time fit.
  const activePlan = trainingFuel.program;
  const muscleTargets = useMemo(
    () => (profile ? volumeTargetsFor(profile, activePlan) : undefined),
    [profile, activePlan]
  );
  const liftingInsight = useMemo(
    () =>
      liftingPageFigures(workouts, range, {
        primaryGoal: liftGoal,
        targets: muscleTargets,
        bins: periodSummary.bins,
      }),
    [workouts, range, liftGoal, muscleTargets, periodSummary.bins]
  );

  /* The Running page's reading of the range (`runningPageInsight`): pace
     by kind of run, best efforts, the longest run, time on the move and
     the weekly average. The best-ever claims wait for the one-shot read
     of every run; the function's header says why. */
  const runningInsight = useMemo(
    () => ({
      ...runningPageInsight({
        windowRuns: runs,
        allRuns: lifetimeRuns.runs,
        allRunsKnown,
        sinceKey: range.sinceKey,
        prevSinceKey: range.prevSinceKey,
        todayKey: range.todayKey,
        bins: periodSummary.bins,
      }),
      newSinceKey: range.newSinceKey,
    }),
    [runs, lifetimeRuns.runs, allRunsKnown, range, periodSummary.bins]
  );
  /* The Distance card's weekly average needs the runner's first run, so
     it waits for the read of every run, which lands after the card is
     drawn. While that read is out the average's key holds its line under
     the chart when the range's own runs already make an average, since an
     older first run can only add weeks to it, and the cards below stay
     where they are. The week the range's first run is in may not be a
     whole one, so the weeks are counted from the one after. */
  const runAveragePending = useMemo(() => {
    if (!lifetimeRuns.loading) return false;
    const firstWithRun = periodSummary.bins.findIndex((b) => b.runs > 0);
    const next =
      firstWithRun === -1 ? undefined : periodSummary.bins[firstWithRun + 1];
    if (!next) return false;
    return (
      usualBinAmount(periodSummary.bins, (b) => b.distanceM, {
        sinceKey: range.sinceKey,
        firstSessionKey: next.key,
      }) !== null
    );
  }, [lifetimeRuns.loading, periodSummary.bins, range.sinceKey]);

  /* Fastest kilometres needs that read as well, for the fastest ever
     beside each row. While the read is out the card is drawn from the
     range's runs, each distance run in the range with its fastest in the
     range (`FastestKilometresCard`), so it stands between the cards above
     it and Pace by run type from the start and the read moves neither. A
     distance last run before the range still lands with the read; nothing
     can say it is coming. */
  const heldEfforts = useMemo(
    () =>
      lifetimeRuns.loading
        ? bestEfforts(runs, {
            sinceKey: range.sinceKey,
            todayKey: range.todayKey,
          }).filter((row) => row.inRange !== null)
        : null,
    [lifetimeRuns.loading, runs, range.sinceKey, range.todayKey]
  );

  /* Each chart's figure against the range before, in a sentence
     (`historyReadings`): the overview's chosen figure, and the Lifting and
     Running pages' bars. An account younger than the range is told the
     day it starts comparing. */
  const comparesFromKey = comparisonStartKey(range);
  /* The runs before the range come from the read of every run, which
     lands after the range's own, and the sentence about them is a line or
     two over the card's figures and every card under it. So while that
     read is out and this range holds something (which is enough for
     there to be a sentence), the line holds its place with
     `standIn`: the sentence as it would read had the range before been
     empty, never shown, only measured (`ChartReading`). A read that
     failed is not waited for. */
  const rangeReading = (
    kind: RangeReadingKind,
    change: SummaryChange | null,
    previousKnown: boolean,
    noneInEither: boolean,
    standIn: SummaryChange | null = null
  ): ChartReadingLine | null => {
    const previousLabel = previousRangeLabel(timeRange);
    const text = rangeChangeReading({
      kind,
      change,
      previousKnown,
      previousLabel,
      comparesFromKey,
      noneInEither,
      today: range.now,
    });
    if (text) return { text, waiting: comparesFromKey !== null };
    if (previousKnown || !standIn || !lifetimeRuns.loading) return null;
    const held = rangeChangeReading({
      kind,
      change: standIn,
      previousKnown: true,
      previousLabel,
      today: range.now,
    });
    return held ? { text: held, waiting: false, pending: true } : null;
  };

  const summarySessions = liftingData.liftCount + runningTotals.runCount;
  const sessionsChange = countChange(
    summarySessions,
    periodSummary.prevRunCount === null
      ? null
      : liftingData.prevLiftCount + periodSummary.prevRunCount
  );
  const volumeRangeChange = volumeChange(
    liftingData.liftVolume,
    liftingData.prevLiftVolume,
    liftUnit
  );
  const distanceRangeChange = distanceChange(
    runningTotals.runDistance * 1000,
    periodSummary.prevRunM,
    unit
  );
  const liftedReading = rangeReading(
    "lifted",
    volumeRangeChange,
    true,
    liftingData.liftVolume === 0 && liftingData.prevLiftVolume === 0
  );
  const ranReading = rangeReading(
    "ran",
    distanceRangeChange,
    periodSummary.prevRunM !== null,
    runningTotals.runDistance === 0 && periodSummary.prevRunM === 0,
    distanceChange(runningTotals.runDistance * 1000, 0, unit)
  );
  const summaryFigures: SummaryFigure[] = [
    {
      metric: "sessions",
      value: String(summarySessions),
      unit: summarySessions === 1 ? "session" : "sessions",
      change: sessionsChange,
      reading: rangeReading(
        "sessions",
        sessionsChange,
        periodSummary.prevRunCount !== null,
        summarySessions === 0 &&
          liftingData.prevLiftCount + (periodSummary.prevRunCount ?? 0) === 0,
        countChange(summarySessions, 0)
      ),
    },
    {
      metric: "volume",
      value:
        liftingData.liftVolume > 0
          ? formatVolume(liftingData.liftVolume, liftUnit).value
          : "0",
      unit: `${liftUnitLabel(liftUnit)} lifted`,
      change: volumeRangeChange,
      reading: liftedReading,
    },
    {
      metric: "distance",
      value:
        runningTotals.runDistance > 0
          ? formatDistance(distanceIn(runningTotals.runDistance * 1000, unit))
          : "0",
      unit: `${distanceUnitLabel(unit)} run`,
      change: distanceRangeChange,
      reading: ranReading,
    },
  ];

  /* The overview's Trends: the measures that move, each with the page
     that charts it. Weight comes from the same trend read as the Body
     page's chart, so the row quotes the figure the chart draws. */
  const bodyweight = useBodyweightTrend();
  const [weightSheetOpen, setWeightSheetOpen] = useState(false);

  /* The Food page's day-by-day reading (`foodDays`): each finished day
     against the target it had that day, and protein over the trend
     weight. Hidden-number users get no protein per kg: with the protein
     figure beside it, it would give the weight away. Scoped to Food so
     Overview/Lifting/Running/Body don't hold an unused live listener. */
  const { targets: dayTargets, loading: dayTargetsLoading } =
    useDailyTargetsInRange(view === "food" ? uid : null, rangeDays);
  const foodDays = useMemo(
    () =>
      foodDaysReading({
        meals: rangeMeals,
        targets: dayTargets,
        sinceKey: range.sinceKey,
        todayKey: range.todayKey,
      }),
    [rangeMeals, dayTargets, range]
  );
  /* The two target rows hold their places while the targets are read,
     unless this phone saw the last read of this range find no day to
     judge: then the rows will not come, and a held place would close
     again (`foodDayTargetsMemory`). */
  const targetRowsExpected = foodDayTargetRowsExpected(uid, timeRange);
  const foodDaysRead =
    view === "food" &&
    !rangeMealsLoading &&
    !dayTargetsLoading &&
    foodDays.averageProtein !== null;
  const foodDaysJudged =
    foodDays.calories.judged > 0 || foodDays.protein.judged > 0;
  useEffect(() => {
    if (uid && foodDaysRead)
      keepFoodDayTargetRows(uid, timeRange, foodDaysJudged);
  }, [uid, timeRange, foodDaysRead, foodDaysJudged]);
  const latestTrendKg =
    bodyweight.points.length > 0
      ? bodyweight.points[bodyweight.points.length - 1].trend
      : null;
  /* Finished days only, as the card's other rows count them: the card
     says "Before today". */
  const proteinPerKg =
    !profile?.hideWeightNumber &&
    latestTrendKg !== null &&
    latestTrendKg > 0 &&
    foodDays.averageProtein !== null &&
    foodDays.averageProtein > 0
      ? foodDays.averageProtein / latestTrendKg
      : null;

  /* A live line on each Go deeper tile, from what its page shows. */
  const goDeeper = useMemo(
    () =>
      goDeeperLines({
        lifting: liftingLine(liftingInsight.progress),
        running: runningLine({
          pace: runningInsight.pace.rows,
          longest: runningInsight.longest,
          unit,
        }),
        body: bodyLine({
          kgPerWeek: currentWeightRate(bodyweight.points)?.kgPerWeek ?? null,
          unit: resolveBodyWeightUnit(profile?.preferredWeightUnit),
          hideNumber: !!profile?.hideWeightNumber,
        }),
        food: foodLine({
          daysLogged: nutrition.daysLogged,
          rangeDays: nutrition.days,
        }),
      }),
    [
      liftingInsight.progress,
      runningInsight.pace.rows,
      runningInsight.longest,
      unit,
      bodyweight.points,
      profile?.preferredWeightUnit,
      profile?.hideWeightNumber,
      nutrition.daysLogged,
      nutrition.days,
    ]
  );
  const targetCalories = effectiveTargets.finalTarget ?? 0;
  const targetProtein = effectiveTargets.protein ?? 0;
  const { accent: macroAccent } = useMacroPalette();
  const trendRows = useMemo(() => {
    const rows: TrendRow[] = [];
    const weight = weightRow({
      points: bodyweight.points,
      sinceKey: range.sinceKey,
      unit: resolveBodyWeightUnit(profile?.preferredWeightUnit),
      hideNumber: !!profile?.hideWeightNumber,
    });
    if (weight) rows.push(weight);
    rows.push(
      ...nutritionRows({
        daysLogged: nutrition.daysLogged,
        avgCalories: nutrition.avgCalories,
        avgProtein: nutrition.avgProtein,
        caloriesSeries: nutrition.caloriesSparkline,
        proteinSeries: nutrition.proteinSparkline,
        showSeries: nutrition.showSparklines,
        targetCalories,
        targetProtein,
        proteinColor: macroAccent.protein,
        caloriesColor: macroAccent.protein,
      })
    );
    const fitness = profile?.runFitness ?? null;
    const times = predictedRaceTimesFromFitness(fitness);
    const prediction = predictionRow({
      tenKSeconds: times ? times["10k"] : null,
      source: fitness?.source,
    });
    if (prediction) rows.push(prediction);
    return rows;
  }, [
    macroAccent.protein,
    bodyweight.points,
    range,
    profile?.preferredWeightUnit,
    profile?.hideWeightNumber,
    profile?.runFitness,
    nutrition,
    targetCalories,
    targetProtein,
  ]);

  /* Hist5d cross-cut + Hist5 grill Q2 Stress 6 — section auto-hide
     two-tier rule. Only applies on the "all" filter; per-sport
     filtered tabs always render their section (the user explicitly
     chose that sport, so CTA + empty-state belong there).

       Tier 1: lifetime=0 AND window=0 → suppress entire section
                (silent for users who don't use this sport)
       Tier 2: lifetime>0 AND window=0 → section header + inline
                "No X in this period" note (returning user, dormant
                this window)
       Tier 3: window>0 → full content (unchanged) */
  const runningHasLifetime = lifetimeTotals.runCount > 0;
  const runningHasWindow = runs.length > 0;
  const liftingHasLifetime = lifetimeTotals.liftCount > 0;
  const lifetimeVolume = formatVolume(lifetimeTotals.liftVolume, liftUnit);
  const liftingHasWindow = liftingData.liftCount > 0;
  const nutritionHasLifetime = lifetimeTotals.daysLogged > 0;
  const nutritionHasWindow = nutrition.avgCalories > 0;

  /* Hist5b — sport-filtered tabs dropped; sections live as scroll
     anchors inside the Analytics tab now. Tier-1 suppression
     applies when the user is on Analytics (it never applied to
     dedicated sport tabs even before — those got dropped, not
     re-routed). */
  /**
   * A failed runs read produces `runs: []` and `lifetimeRuns.runCount: 0`
   * — byte-identical to a user who has never run. Tier-1 suppression then
   * removes the Running section entirely, so the ONE surface that could
   * have told the user something went wrong is the surface that deletes
   * itself. Keeping the section visible on failure is what makes the
   * error reportable at all.
   */
  const runsFailed = runsError || lifetimeRuns.failed;
  const liftingFailed = workoutsFailed;
  const nutritionFailed = Boolean(mealsError) || rangeMealsFailed;
  const failedSources: string[] = [];
  if (runsFailed) failedSources.push("runs");
  if (liftingFailed) failedSources.push("workouts");
  if (nutritionFailed) failedSources.push("meals");
  const showRunningSection =
    runningHasLifetime || runningHasWindow || runsFailed;
  const showLiftingSection =
    liftingHasLifetime || liftingHasWindow || liftingFailed;
  const showNutritionSection =
    nutritionHasLifetime || nutritionHasWindow || nutritionFailed;

  const renderRunningEmptyNote = runningHasLifetime && !runningHasWindow;
  const renderLiftingEmptyNote = liftingHasLifetime && !liftingHasWindow;
  const renderNutritionEmptyNote = nutritionHasLifetime && !nutritionHasWindow;

  /* True cold-start: the user has never logged a run, lift, or meal, so
     every sport section is Tier-1 suppressed. Rather than show a wall of
     zeroed figures plus a redundant "PI appears later" strip,
     render ONE calm card that sets the expectation. The moment anything is
     logged, lifetime>0 flips this off and the normal analytics return.

     Only the reads can say it. While they are out lists are empty for
     every account, so nothing logged so far is not yet day one: the first
     time, the page waits for them (`readsAnswered`), and while a later
     read is out (a refresh, another range) the last answer stands. */
  const nothingLoggedSoFar =
    !showRunningSection && !showLiftingSection && !showNutritionSection;
  const [coldStartSettled, setColdStartSettled] = useState(false);
  if (!dataLoading && coldStartSettled !== nothingLoggedSoFar)
    setColdStartSettled(nothingLoggedSoFar);
  const isAnalyticsColdStart =
    readsAnswered && (dataLoading ? coldStartSettled : nothingLoggedSoFar);
  /* Which shape the overview keeps while the reads are out. The profile
     can say one thing before any of them: the server stamps
     `launchMilestones` empty at setup and writes `firstSession` on the
     first session that counts, so an account with the map and no
     `firstSession` has no counted session on the server. It says nothing
     of meals, of a session that does not count, or of one saved a moment
     ago or still waiting to sync, and a meal alone ends day one. So for
     such an account the page keeps the first-week card's shape, as a
     placeholder with none of its words, and the card or the overview
     takes its place once the reads say which it is; a read that shows
     something logged ends the wait at once. Any other account (one set
     up before the stamp has no map) keeps the populated overview's
     shape. The route's placeholder has both shapes too
     (`HistorySkeleton`'s `dayOne`), for whoever mounts it to choose by
     the same field. */
  const noCountedSession = noCountedSessionYet(profile);
  const dayOneExpected =
    !readsAnswered && noCountedSession && nothingLoggedSoFar;
  /* The first-week card or its placeholder: no Performance, no "This
     period" heading, range or range card. */
  const keepsDayOneShape = isAnalyticsColdStart || dayOneExpected;

  /* The Badges tab is on the profile now: a link that named it goes to
     the person's own badge collection. */
  if (linkNamesBadges && uid) {
    return <Navigate to={badgeShelfPath(uid)} replace />;
  }

  /* One visit for the page's charts: each comes in once (owner,
     29 November 2026), and a view switch that brings one back draws it
     as it stands. */
  const page = (
    <PageShell
      {...pullBindProps}
      className={ONE_CARD_RADIUS}
      title="Progress"
      actions={
        <Link
          to={periodHistoryHref}
          state={{ returnTo: historyReturnTo }}
          onClick={() => haptic("light")}
          className={buttonClasses({ variant: "ghost" })}
        >
          All sessions
        </Link>
      }
      /* Hist4: sustained-offline notice (30s threshold). Additive to the
         global Layout banner — surfaces only after the disconnect has
         lasted 30s and clarifies that Analytics reads from the Firestore
         local cache while offline. In the shell's banner slot, above the
         title, where Food and Train keep theirs. */
      banner={<HistoryOfflineBanner />}
    >
      <PullToRefreshIndicator
        pull={pull}
        readyAt={pullReadyAt}
        refreshing={pullRefreshing}
      />

      {/* The tab-level switch belongs to the overview and the PRs and
          Badges tabs. A page is a screen pushed from the overview, and its
          way back is the Overview row: with the switch over it too, a page
          stacked three control rows under the title (52 + 44 + 52 pt,
          40% of the first screen with the tab bar; §14m rules 17-18). */}
      {(filter !== "analytics" || view === "overview") && (
        <m.div variants={pageItemVariant}>
          <FilterPills
            filter={filter}
            setFilter={(next) => {
              setFilter(next);
              trackHistoryEvent("history_tab_selected", {
                tab: next as HistoryTab,
              });
            }}
          />
        </m.div>
      )}

      <Suspense
        fallback={
          <div className="py-8 text-center text-muted-foreground text-sm motion-safe:animate-pulse">
            Loading progress…
          </div>
        }
      >
        {filter === "prs" ? (
          <SectionErrorBoundary sectionName="prs-tab">
            <PRsTab
              runningPRs={runningPRs}
              lifetimePRs={liftingData.lifetimePRs}
              recentLiftPRs={liftingData.recentLiftPRs}
              hasAnyLifetimeRun={lifetimeTotals.runCount > 0}
              hasAnyLifetimeWorkout={lifetimeTotals.liftCount > 0}
              loading={runsLoading || workoutsLoading || lifetimeRuns.loading}
              sportMode={(() => {
                const schedule = profile?.weekSchedule;
                if (!schedule || schedule.length === 0) return "both";
                const hasLift = schedule.some(
                  (d) => d.type === "lift" || d.type === "both"
                );
                const hasRun =
                  schedule.some((d) => d.type === "run" || d.type === "both") ||
                  (profile?.runFrequency != null &&
                    profile.runFrequency !== "none");
                if (!hasLift && hasRun) return "run";
                if (hasLift && !hasRun) return "lift";
                return "both";
              })()}
            />
          </SectionErrorBoundary>
        ) : (
          <>
            {/* A deeper page's one control row: the way back to the
                overview, and beside it the range that scopes the page.
                The range keeps 15em; where the row cannot give it that
                (a 320pt phone, larger text) it wraps under the way back. */}
            {filter === "analytics" && view !== "overview" && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <AnalyticsBackRow onBack={() => setView("overview")} />
                <div className="min-w-[min(100%,15em)] flex-1">
                  <TimeRangePills
                    selected={timeRange}
                    onChange={setTimeRange}
                    locked={lockedTimeRanges}
                  />
                </div>
              </div>
            )}

            {/* Hist6: Performance pinned to the top, range-independent
                (the last 7 days). The range below scopes only the
                history under it, so changing it never moves the lead.
                App1 Q10: the lead is the verdict and the last 7 days
                against the usual week, with the 0–100 number small
                beside the window, free (the owner, 18 November 2026).
                Its details, opened in place under "Score details", are
                Pro (Q84), and Progress is the one page that shows the
                score (Q12). Suppressed in cold-start:
                the "Your first week starts here" card below stands in
                until the first session is logged. */}
            {filter === "analytics" &&
              view === "overview" &&
              !keepsDayOneShape && (
                <SectionErrorBoundary sectionName="performance-section">
                  <PerformanceSection
                    /* A meal alone clears the cold-start gate, so this can
                       render for someone with no session at all, and the
                       score is server-written, so someone who has just
                       logged their first workout reaches it too. */
                    hasLoggedSession={
                      workouts.length > 0 || lifetimeRuns.runCount > 0
                    }
                    /* Until the page's reads answer it cannot say what
                       is logged, or that this is not day one, when the
                       section is not drawn at all. */
                    sessionsKnown={readsAnswered}
                    distanceUnit={unit}
                    detailsOpen={scoreOpen}
                    onToggleDetails={setScoreOpen}
                    detailsLocked={!isPro}
                    /* The plan the score's adherence counted against
                       and this week's own count, so the lead says "3 of
                       5 planned sessions" only when the two agree. */
                    plan={leadPlan(profile, weekPulse)}
                  />
                </SectionErrorBoundary>
              )}

            {/* "This period" (owner, 28 November 2026: fewer, clearer
                sections in the order a person reads them). Each section
                of the overview sits about 32 pt from the next (§14m rule
                20), PageShell's space-y-4 and a pt-4 of its own, with its
                cards 12 pt apart under its heading: the range pill
                and the range's summary with its chart, under one heading
                on the page. The range scopes everything under it apart
                from Fitness and form, which reads its own 84 days. On a
                page the pill shares the way back's row, above. Before the
                first session the page has no period to show yet, so the
                pill stands alone over the first-week card. */}
            {view === "overview" && (
              <section aria-label="This period" className="space-y-3 pt-4">
                {!(filter === "analytics" && keepsDayOneShape) && (
                  <SectionHeading>This period</SectionHeading>
                )}
                {!keepsDayOneShape && (
                  <TimeRangePills
                    selected={timeRange}
                    onChange={setTimeRange}
                    locked={lockedTimeRanges}
                  />
                )}
                {/* The range card's own shape (Pol1), so the chart
                    arriving moves nothing under it. Day one has no
                    range card to hold a place for. */}
                {!keepsDayOneShape && filter === "analytics" && dataLoading && (
                  <PeriodSummarySkeleton />
                )}
                {filter === "analytics" &&
                  !dataLoading &&
                  !isAnalyticsColdStart && (
                    <ArrivalFade {...overviewArrival} className="space-y-3">
                      <SectionErrorBoundary sectionName="period-summary">
                        <PeriodSummaryCard
                          title={rollingRangeLabel(timeRange)}
                          comparedWith={
                            joinedInRange ? null : previousRangeLabel(timeRange)
                          }
                          sinceLabel={
                            startKey
                              ? `Since you joined on ${formatDayMonth(parseLocalDate(startKey))}`
                              : undefined
                          }
                          figures={summaryFigures}
                          bins={periodSummary.bins}
                          granularity={periodSummary.granularity}
                          sessionsLink={{
                            to: periodHistoryHref,
                            returnTo: historyReturnTo,
                          }}
                          /* This week's planned sessions from the plan as
                             it is now (`trainingWeek`, the count Home and
                             the finish screens show), not the days asked
                             for at setup, which are written once (App1's
                             third settings fault). */
                          plannedThisWeek={plannedThisWeek}
                          distanceUnit={unit}
                        />
                      </SectionErrorBoundary>
                      <SectionErrorBoundary sectionName="consistency-calendar">
                        <Suspense fallback={null}>
                          <ConsistencyCalendarCard
                            workouts={workouts}
                            runs={trainingRuns}
                            todayKey={range.todayKey}
                            distanceUnit={unit}
                            liftUnit={liftUnit}
                            returnTo={historyReturnTo}
                          />
                        </Suspense>
                      </SectionErrorBoundary>
                    </ArrivalFade>
                  )}
              </section>
            )}

            {/* Hist5b pin 1 — sticky anchor chip row. Only renders on
              the Analytics tab AND only when there are 2+ sections
              to jump between (single-section users don't need an
              anchor menu — they ARE always on the only chip). */}
            {/* Hist5 PR 7b follow-up: removed the sticky AnalyticsAnchorChips
              row. Three pill rows stacked above the content (Tabs +
              TimeRange + sticky chips) read as chrome-heavy on iPhone,
              AND the chip row's `backdrop-blur-md` + `position:
              sticky` inside framer-motion's transformed motion.div was
              choking iOS Safari scroll. Reference apps (Strava Stats,
              Hevy Stats, NRC) navigate analytics by single scroll,
              not by anchor chips. The chip set was a recovery of
              affordance lost when sport-filtered tabs dropped — users
              who navigated by sport can still see each section's
              sport-coded header inline as they scroll. */}

            {/* Loading — always show a skeleton while the run/workout/meal
                queries resolve, INCLUDING for eventual cold-start users.
                Previously the cold-start card was gated on `!dataLoading`
                while the skeleton was nested under `!isAnalyticsColdStart`,
                so the `dataLoading && isAnalyticsColdStart` window (a fresh
                user's first Analytics load) rendered NOTHING — a blank tab.
                Splitting the three states keeps them mutually exclusive and
                exhaustive: loading → skeleton, then cold-start → card, else
                → overview. */}

            {/*
              Skeletons that never resolve were the shape of the original
              "analytics doesn't load" report, and the shape nothing could
              observe: a Firestore listener that neither fires nor errors
              logs nothing, and `navigator.onLine` stays true because the
              network is fine — it's the SDK stream that's dead. So the
              user waited forever and there was no evidence afterwards.

              This says so out loud after 15s and names the source, which
              is also what makes a second report diagnosable. Reload
              rather than retry: two of the three are onSnapshot
              subscriptions with no re-subscribe handle from here, and
              remounting the page genuinely re-establishes them.
            */}
            {filter === "analytics" &&
              view === "overview" &&
              stalledSources.length > 0 && (
                <div
                  role="status"
                  className="p-4 rounded-2xl bg-card space-y-2 surface-flat"
                >
                  <p className="text-sm font-semibold text-foreground">
                    Still loading your {formatSourceList(stalledSources)}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    This is taking longer than it should. Your data is safe.
                  </p>
                  <Button
                    variant="secondary"
                    onClick={() => window.location.reload()}
                  >
                    Reload
                  </Button>
                </div>
              )}

            {filter === "analytics" &&
              view === "overview" &&
              !dataLoading &&
              failedSources.length > 0 && (
                <div
                  role="alert"
                  className="p-4 rounded-2xl bg-card space-y-2 surface-flat"
                >
                  <p className="text-sm font-semibold text-foreground">
                    Couldn’t load your {formatSourceList(failedSources)}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Your data is safe. Tropos couldn’t read it just now.
                  </p>
                  <Button
                    variant="secondary"
                    onClick={() => {
                      if (runsFailed) refreshRuns();
                      if (liftingFailed) refreshWorkouts?.();
                      if (nutritionFailed) {
                        void refreshMeals?.();
                        retryRangeMeals?.();
                      }
                    }}
                  >
                    Try again
                  </Button>
                </div>
              )}

            {/* Cold-start: one calm expectation-setting card instead of a
                wall of zeroed rings + redundant PI strip. It stays while
                a refresh reads again, as `isAnalyticsColdStart` does. */}
            {filter === "analytics" &&
              view === "overview" &&
              isAnalyticsColdStart && (
                <ArrivalFade {...overviewArrival}>
                  {/* The person's own first week, over the words and
                      the button the card has always had (owner,
                      6 December 2026, DESIGN_GUIDE §14w). */}
                  <ProgressDayOne />
                </ArrivalFade>
              )}
            {/* Its place, kept in its own shape while only the profile
                has spoken (`dayOneExpected`). */}
            {filter === "analytics" &&
              view === "overview" &&
              dayOneExpected && <ProgressDayOneSkeleton />}

            {filter === "analytics" &&
              view === "overview" &&
              !dataLoading &&
              !isAnalyticsColdStart && (
                <ArrivalFade {...overviewArrival} className="space-y-4 pt-4">
                  <SectionErrorBoundary sectionName="trends">
                    <AnalyticsTrends rows={trendRows} onOpen={setView} />
                  </SectionErrorBoundary>
                  {/* "Muscles and form": what the training is doing to
                      you, the muscles the range's sets went to, Fitness
                      and form, and the load pattern, under one heading on
                      the page (owner, 28 November 2026). Each card can be
                      empty for a while (no lifting in the range, under 5
                      active days in 6 weeks, under 4 in the last 7), so
                      the heading hides when none of them draws anything:
                      `:has()` sees the cards as they arrive, the lazy
                      Fitness and form included, where a count made here
                      would have to load its model to know. */}
                  <section
                    aria-label="Muscles and form"
                    className="space-y-3 pt-4 [&:not(:has(>[data-section-cards]>*))]:hidden"
                  >
                    <SectionHeading>Muscles and form</SectionHeading>
                    <div data-section-cards="" className="space-y-3">
                      <SectionErrorBoundary sectionName="muscles">
                        <AnalyticsMuscles
                          data={liftingData.muscleData}
                          onOpen={() => setView("lifting")}
                        />
                      </SectionErrorBoundary>
                      <Suspense fallback={null}>
                        <HybridLoadCard
                          workouts={workouts}
                          runs={trainingRuns}
                          todayKey={range.todayKey}
                          programState={trainingFuel.program}
                          weekSchedule={profile?.weekSchedule}
                        />
                      </Suspense>
                    </div>
                  </section>
                </ArrivalFade>
              )}

            {/* The way into the four pages. Shown in cold start too: the
                Body page holds a weight chart that needs no session. */}
            {filter === "analytics" && view === "overview" && !dataLoading && (
              <ArrivalFade {...overviewArrival} className="pt-4 space-y-3">
                <AnalyticsGoDeeper onOpen={setView} lines={goDeeper} />
                {!scoreOpen && <WeeklyReviewRow />}
              </ArrivalFade>
            )}

            {/* On its own page a section renders whatever its data: each
                one's own branches say "log your first run" and the like,
                which the overview's "has anything" gates never let it. */}
            {filter === "analytics" && view === "running" && (
              <section
                id="analytics-running"
                aria-label="Running analytics"
                className="space-y-2"
              >
                <SectionHeading className="text-running-strong">
                  Running
                </SectionHeading>
                {runsLoading ? (
                  <div className="grid grid-cols-2 gap-2">
                    <Skeleton className="h-24 w-full rounded-xl" />
                    <Skeleton className="h-24 w-full rounded-xl" />
                  </div>
                ) : runsFailed ? (
                  /* Ordered BEFORE the empty branches deliberately: a
                     failed read arrives as `runs: []`, so any empty-state
                     check above this would claim the user has never run.
                     Retry re-issues the same one-shot getDocs — the read
                     is idempotent, and the usual cause (a transient
                     network or a wedged stream) clears on a second go. */
                  <div className="p-4 rounded-2xl bg-card space-y-2 surface-flat">
                    <p className="text-sm font-semibold text-foreground">
                      Couldn’t load your runs
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Your runs are safe. Tropos couldn’t read them just now.
                    </p>
                    <Button
                      variant="sport-tinted"
                      onClick={() => refreshRuns()}
                    >
                      Try again
                    </Button>
                  </div>
                ) : renderRunningEmptyNote ? (
                  <>
                    <p className="text-xs text-muted-foreground italic px-1">
                      No runs in this period
                    </p>
                    {/* Predictions and shoe mileage are today-snapshots, so an
                        empty WINDOW doesn't hide them — only an empty lifetime does. */}
                    <SectionErrorBoundary sectionName="race-predictions">
                      <RacePredictionsCard recentWeeklyKm={recentWeeklyKm} />
                    </SectionErrorBoundary>
                    <SectionErrorBoundary sectionName="shoe-mileage">
                      <ShoeMileageSection />
                    </SectionErrorBoundary>
                  </>
                ) : runs.length === 0 ? (
                  /* The page's empty start keeps its domain's colour in the
                     tinted form (§14i), as Train's Realign does: History
                     draws no coloured filled button (§14m rules 10, 12). */
                  <SectionEmptyCTA
                    icon={
                      <Footprints className="size-5 shrink-0 text-running" />
                    }
                    text="Complete your first run to see running analytics here"
                    to="/run"
                    ctaLabel="Start run"
                    variant="sport-tinted"
                  />
                ) : (
                  <>
                    <SectionErrorBoundary sectionName="run-weeks">
                      <TrainingWeeksCard
                        title="Distance"
                        subtitle={rollingRangeLabel(timeRange)}
                        figures={runningFigures({
                          distanceM: runningTotals.runDistance * 1000,
                          runs: runningTotals.runCount,
                          seconds: runningInsight.seconds,
                          unit,
                        })}
                        bins={periodSummary.bins}
                        granularity={periodSummary.granularity}
                        sport="running"
                        verdict={ranReading}
                        reading={runningBins(unit)}
                        onPick={(b) =>
                          trackHistoryEvent("history_chart_tap_attempted", {
                            chart: "distance",
                            binKey: b.key,
                          })
                        }
                        average={
                          runningInsight.averageM === null
                            ? null
                            : distanceIn(runningInsight.averageM, unit)
                        }
                        averageText={
                          runningInsight.averageM === null
                            ? ""
                            : distanceLabel(runningInsight.averageM, unit)
                        }
                        averagePending={runAveragePending}
                        footer={
                          runningInsight.longest && (
                            <p className="text-sm text-muted-foreground">
                              Longest run{" "}
                              <span className="font-mono tabular-nums font-semibold text-foreground">
                                {distanceLabel(
                                  runningInsight.longest.distanceM,
                                  unit
                                )}
                              </span>{" "}
                              ·{" "}
                              {formatDayMonth(
                                parseLocalDate(runningInsight.longest.date)
                              )}
                            </p>
                          )
                        }
                      />
                    </SectionErrorBoundary>
                    {intensitySplit.measuredRuns > 0 && (
                      <SectionErrorBoundary sectionName="run-intensity-split">
                        <RunIntensitySplitCard
                          split={intensitySplit}
                          rangeLabel={rollingRangeLabel(timeRange)}
                        />
                      </SectionErrorBoundary>
                    )}
                    <SectionErrorBoundary sectionName="fastest-kilometres">
                      <FastestKilometresCard
                        rows={heldEfforts ?? runningInsight.efforts}
                        allTimePending={heldEfforts !== null}
                        unit={unit}
                        subtitle={rollingRangeLabel(timeRange)}
                        newSinceKey={runningInsight.newSinceKey}
                      />
                    </SectionErrorBoundary>
                    <SectionErrorBoundary sectionName="run-pace">
                      <RunPaceCard
                        rows={runningInsight.pace.rows}
                        intervalsLeftOut={runningInsight.pace.intervalsLeftOut}
                        unit={unit}
                        subtitle={rollingRangeLabel(timeRange)}
                        comparedWith={previousRangeLabel(timeRange)}
                      />
                    </SectionErrorBoundary>
                    <SectionErrorBoundary sectionName="race-predictions">
                      <RacePredictionsCard recentWeeklyKm={recentWeeklyKm} />
                    </SectionErrorBoundary>
                    <SectionErrorBoundary sectionName="shoe-mileage">
                      <ShoeMileageSection />
                    </SectionErrorBoundary>
                  </>
                )}
              </section>
            )}

            {filter === "analytics" && view === "lifting" && (
              <section
                id="analytics-lifting"
                aria-label="Lifting analytics"
                className="space-y-2"
              >
                <SectionHeading className="text-lifting-strong">
                  Lifting
                </SectionHeading>
                {workoutsLoading ? (
                  <div className="space-y-2">
                    <Skeleton className="h-24 w-full rounded-xl" />
                    <ChartSkeleton />
                  </div>
                ) : liftingFailed ? (
                  <div
                    role="alert"
                    className="p-4 rounded-2xl bg-card space-y-2 surface-flat"
                  >
                    <p className="text-sm font-semibold text-foreground">
                      Couldn’t load your workouts
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Your workouts are safe. Tropos couldn’t read them just
                      now.
                    </p>
                    <Button
                      variant="lifting-tinted"
                      onClick={() => refreshWorkouts?.()}
                    >
                      Try again
                    </Button>
                  </div>
                ) : renderLiftingEmptyNote ? (
                  <p className="text-xs text-muted-foreground italic px-1">
                    No workouts in this period
                  </p>
                ) : liftingData.liftCount === 0 ? (
                  <SectionEmptyCTA
                    icon={<Trophy className="size-5 shrink-0 text-lifting" />}
                    text="Log a workout to see your lifting analytics here"
                    to="/program"
                    ctaLabel="Start lift"
                    variant="lifting-tinted"
                  />
                ) : (
                  <>
                    <SectionErrorBoundary sectionName="lift-progress">
                      <LiftProgressCard
                        rows={liftingInsight.progress}
                        subtitle={rollingRangeLabel(timeRange)}
                        hasSessions={liftingData.liftCount > 0}
                      />
                    </SectionErrorBoundary>
                    <SectionErrorBoundary sectionName="lift-weeks">
                      <TrainingWeeksCard
                        title="Volume"
                        subtitle={rollingRangeLabel(timeRange)}
                        figures={liftingFigures({
                          volumeKg: liftingData.liftVolume,
                          sessions: liftingData.liftCount,
                          sets: liftingInsight.sets,
                          unit: liftUnit,
                        })}
                        bins={periodSummary.bins}
                        granularity={periodSummary.granularity}
                        sport="lifting"
                        verdict={liftedReading}
                        reading={liftingBins(liftUnit)}
                        onPick={(b) =>
                          trackHistoryEvent("history_chart_tap_attempted", {
                            chart: "volume",
                            binKey: b.key,
                          })
                        }
                        average={
                          liftingInsight.averageKg === null
                            ? null
                            : liftVolumeIn(liftingInsight.averageKg, liftUnit)
                        }
                        averageText={
                          liftingInsight.averageKg === null
                            ? ""
                            : `${abbreviateK(liftVolumeIn(liftingInsight.averageKg, liftUnit))} ${liftUnitLabel(liftUnit)}`
                        }
                      />
                    </SectionErrorBoundary>
                    <SectionErrorBoundary sectionName="muscle-volume">
                      <MuscleVolumeCard
                        rows={liftingInsight.muscles}
                        weeks={liftingInsight.muscleWeeks}
                        focus={focusLabel(liftGoal ?? "general")}
                      />
                    </SectionErrorBoundary>
                    <SectionErrorBoundary sectionName="muscle-heatmap">
                      <MuscleHeatMap
                        data={liftingData.muscleData}
                        accentColor={THEME.lifting}
                        recovery={muscleRecovery}
                      />
                    </SectionErrorBoundary>
                  </>
                )}
              </section>
            )}

            {filter === "analytics" &&
              view === "lifting" &&
              !workoutsLoading &&
              !liftingFailed && (
                <SectionErrorBoundary sectionName="workout-history-list">
                  <WorkoutHistoryList workouts={workouts} />
                </SectionErrorBoundary>
              )}

            {/* Weight is a body measurement, not a food one, and the code
                said so three times before it said it once: TrendWeight was
                rendered in all three branches of the Nutrition section,
                each with a comment noting that weight is independent of
                meal logging. The section's own gate disagreed —
                `showNutritionSection` is meal-based, so a user who logged
                weight and never logged a meal got no weight chart at all.
                Its own section, gated on nothing but the tab, settles both:
                the workaround comments go, and the weight-only user gets
                their chart. */}
            {filter === "analytics" && view === "body" && (
              <section
                id="analytics-body"
                aria-label="Body analytics"
                className="space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <SectionHeading>Body</SectionHeading>
                  {uid && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        haptic("light");
                        setWeightSheetOpen(true);
                      }}
                      className="min-h-[44px]"
                    >
                      Log weight
                    </Button>
                  )}
                </div>
                <SectionErrorBoundary sectionName="trend-weight">
                  <TrendWeight
                    timeRange={timeRange}
                    points={bodyweight.points}
                  />
                </SectionErrorBoundary>
                <SectionErrorBoundary sectionName="weight-rate">
                  <WeightRateCard
                    points={bodyweight.points}
                    unit={resolveBodyWeightUnit(profile?.preferredWeightUnit)}
                    targetKgPerWeek={attestedWeeklyRateKg(profile)}
                    hideNumber={!!profile?.hideWeightNumber}
                    today={range.now}
                  />
                </SectionErrorBoundary>
              </section>
            )}

            {/* Photos show what the weight chart above cannot, so they sit
                under it. The section carries its own heading. */}
            {filter === "analytics" && view === "body" && (
              <SectionErrorBoundary sectionName="progress-photos">
                <ProgressPhotos
                  weightPoints={bodyweight.points}
                  weightUnit={resolveBodyWeightUnit(
                    profile?.preferredWeightUnit
                  )}
                  hideWeightNumber={!!profile?.hideWeightNumber}
                />
              </SectionErrorBoundary>
            )}

            {filter === "analytics" && view === "food" && (
              <section
                id="analytics-nutrition"
                aria-label="Food analytics"
                className="@container space-y-2"
              >
                {/* Its sport-coded peers on this page are section
                    headings coloured by a `-strong` utility. This one once
                    rendered at the in-card caption weight in the bare
                    `--nutrition` identity, which measures 2.54:1 on the
                    page against a 4.5:1 floor. The identity is for fills
                    and icons; `-strong` is the theme-aware AA step. */}
                <SectionHeading className="text-nutrition-strong">
                  Food
                </SectionHeading>
                {mealsLoading || rangeMealsLoading ? (
                  <div className="space-y-2">
                    <Skeleton className="h-24 w-full rounded-xl" />
                    <ChartSkeleton />
                  </div>
                ) : nutritionFailed ? (
                  <div
                    role="alert"
                    className="p-4 rounded-2xl bg-card space-y-2 surface-flat"
                  >
                    <p className="text-sm font-semibold text-foreground">
                      Couldn’t load your food diary
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Your meals are safe. Tropos couldn’t read them just now.
                    </p>
                    <Button
                      variant="nutrition-tinted"
                      onClick={() => {
                        void refreshMeals?.();
                        retryRangeMeals?.();
                      }}
                    >
                      Try again
                    </Button>
                  </div>
                ) : renderNutritionEmptyNote ? (
                  <>
                    <p className="text-xs text-muted-foreground italic px-1">
                      {rangeMeals.some((m) => m.date >= range.sinceKey)
                        ? "Only partial logs in this period"
                        : "No meals logged in this period"}
                    </p>
                  </>
                ) : nutrition.avgCalories === 0 ? (
                  <>
                    <SectionEmptyCTA
                      icon={
                        <UtensilsCrossed className="size-5 shrink-0 text-nutrition-strong" />
                      }
                      text="Log meals to see your nutrition trends here"
                      to="/food"
                      ctaLabel="Log meal"
                      variant="nutrition-tinted"
                    />
                  </>
                ) : (
                  <>
                    {/* Adherence row — first-class signal, not a footnote.
                  The bands, why they exist and why every one of them
                  takes an AA text step live in `adherenceTone`, which is
                  pure and pinned. */}
                    {(() => {
                      const tone = adherenceTone(nutrition.adherence);
                      return (
                        <div
                          className="flex items-center justify-between mt-2 px-3 py-2 rounded-xl"
                          style={{ background: tone.bg }}
                        >
                          <p className="text-xs text-foreground">
                            Logged{" "}
                            <span className="font-semibold font-mono tabular-nums">
                              {nutrition.daysLogged}
                            </span>{" "}
                            of{" "}
                            <span className="font-mono tabular-nums">
                              {nutrition.days}
                            </span>{" "}
                            days
                          </p>
                          <p
                            className="text-xs font-semibold font-mono tabular-nums"
                            style={{ color: tone.color }}
                          >
                            {nutrition.adherence}%
                          </p>
                        </div>
                      );
                    })()}
                    {/* Hist5c pin 9 — sample-size guard. The warning misfires at
                  extreme sparsity: at 1W with 2/7 days logged (28%) the
                  warning fires AND the user is in cold-start mode where
                  the meta-warning adds noise rather than signal. Require
                  ≥5 logged days before the "too few logged days" message
                  appears — below that, the user already understands they
                  haven't logged much. */}
                    {nutrition.adherence < 50 && nutrition.daysLogged >= 5 && (
                      <p className="text-micro text-warning-strong -mt-1 italic">
                        Averages below are based on too few logged days to be
                        reliable.
                      </p>
                    )}
                    {/* Calories lead, the macros follow as rows. The
                        line and the change are left out when the range
                        is too thin for them (`nutritionFigures`). */}
                    {(() => {
                      const macroKcal =
                        nutrition.avgProtein * 4 +
                        nutrition.avgCarbs * 4 +
                        nutrition.avgFat * 9;
                      const share = (kcal: number) =>
                        macroKcal > 0
                          ? `${Math.round((kcal / macroKcal) * 100)}% of kcal`
                          : undefined;
                      return (
                        <FoodAverages
                          lead={{
                            key: "calories",
                            label: "Avg calories",
                            value: nutrition.avgCalories.toLocaleString(),
                            unit: "kcal/day",
                            delta: nutrition.showDelta
                              ? buildDelta(
                                  nutrition.avgCalories,
                                  nutrition.prevAvgCalories
                                )
                              : null,
                            target: macroTargets?.calories
                              ? `target ${macroTargets.calories.toLocaleString()} ${CALORIE_UNIT}`
                              : undefined,
                            note: effectiveTargets.learnedMaintenance
                              ? `est. burn ${Math.round(effectiveTargets.learnedMaintenance).toLocaleString()} ${CALORIE_UNIT}/day`
                              : undefined,
                            sparkline: nutrition.showSparklines
                              ? nutrition.caloriesSparkline
                              : undefined,
                            lineColor: macroAccent.protein,
                          }}
                          rows={[
                            {
                              key: "protein",
                              label: "Protein",
                              value: nutrition.avgProtein.toString(),
                              unit: "g/day",
                              delta: nutrition.showDelta
                                ? buildDelta(
                                    nutrition.avgProtein,
                                    nutrition.prevAvgProtein
                                  )
                                : null,
                              target: macroTargets?.protein
                                ? `target ${macroTargets.protein}g`
                                : undefined,
                              note: share(nutrition.avgProtein * 4),
                              sparkline: nutrition.showSparklines
                                ? nutrition.proteinSparkline
                                : undefined,
                              lineColor: macroAccent.protein,
                            },
                            {
                              key: "carbs",
                              label: "Carbs",
                              value: nutrition.avgCarbs.toString(),
                              unit: "g/day",
                              delta: nutrition.showDelta
                                ? buildDelta(
                                    nutrition.avgCarbs,
                                    nutrition.prevAvgCarbs
                                  )
                                : null,
                              target: macroTargets?.carbs
                                ? `target ${macroTargets.carbs}g`
                                : undefined,
                              note: share(nutrition.avgCarbs * 4),
                              sparkline: nutrition.showSparklines
                                ? nutrition.carbsSparkline
                                : undefined,
                              lineColor: macroAccent.carbs,
                            },
                            {
                              key: "fat",
                              label: "Fat",
                              value: nutrition.avgFat.toString(),
                              unit: "g/day",
                              delta: nutrition.showDelta
                                ? buildDelta(
                                    nutrition.avgFat,
                                    nutrition.prevAvgFat
                                  )
                                : null,
                              target: macroTargets?.fat
                                ? `target ${macroTargets.fat}g`
                                : undefined,
                              note: share(nutrition.avgFat * 9),
                              sparkline: nutrition.showSparklines
                                ? nutrition.fatSparkline
                                : undefined,
                              lineColor: macroAccent.fat,
                            },
                          ]}
                        />
                      );
                    })()}
                    {/* Drawn with the meals, which are in by here. The
                        rows the days' targets fill hold their places
                        until those land (`FoodDaysCard`): waiting for
                        every read, the section arrived late and pushed
                        the two cards under it down the screen. */}
                    <SectionErrorBoundary sectionName="food-days">
                      <FoodDaysCard
                        reading={foodDays}
                        proteinPerKg={proteinPerKg}
                        targetsPending={dayTargetsLoading && targetRowsExpected}
                      />
                    </SectionErrorBoundary>

                    <SectionErrorBoundary sectionName="calorie-balance">
                      <CalorieBalanceChart
                        meals={rangeMeals}
                        timeRange={timeRange}
                        learnedMaintenance={effectiveTargets.learnedMaintenance}
                      />
                    </SectionErrorBoundary>
                  </>
                )}
              </section>
            )}

            {filter === "analytics" &&
              view === "overview" &&
              !dataLoading &&
              lifetimeTotals.runCount +
                lifetimeTotals.liftCount +
                lifetimeTotals.daysLogged >
                0 && (
                <section
                  id="analytics-lifetime"
                  aria-label="Lifetime totals"
                  className="space-y-2 pt-4"
                >
                  <SectionHeading>Lifetime</SectionHeading>
                  {/* One line of three figures on the page, each with its
                      unit on the figure and a plain caption under it.
                      Side by side while 17em allows (a 320px phone at the
                      designed size), stacked below: at larger text
                      "115.2k kg" was wider than a third. */}
                  <div className="@container">
                    <dl className="grid grid-cols-3 @max-[17em]:grid-cols-1 gap-x-4 gap-y-3">
                      <div>
                        <dt className="sr-only">Distance run</dt>
                        <dd className="text-lg font-extrabold font-figure tabular-nums text-foreground leading-tight">
                          {/* In the reader's unit. */}
                          {abbreviateK(
                            distanceIn(lifetimeTotals.runKm * 1000, unit)
                          )}{" "}
                          <span className="font-sans text-xs font-medium text-muted-foreground">
                            {distanceUnitLabel(unit)}
                          </span>
                        </dd>
                        <dd className="text-micro font-mono tabular-nums text-muted-foreground mt-0.5">
                          {lifetimeTotals.runCount.toLocaleString()}{" "}
                          {lifetimeTotals.runCount === 1 ? "run" : "runs"}
                        </dd>
                      </div>
                      <div>
                        <dt className="sr-only">Weight lifted</dt>
                        <dd className="text-lg font-extrabold font-figure tabular-nums text-foreground leading-tight">
                          {lifetimeVolume.value}
                          {lifetimeVolume.unit && " "}
                          {lifetimeVolume.unit && (
                            <span className="font-sans text-xs font-medium text-muted-foreground">
                              {lifetimeVolume.unit}
                            </span>
                          )}
                        </dd>
                        <dd className="text-micro font-mono tabular-nums text-muted-foreground mt-0.5">
                          {lifetimeTotals.liftCount.toLocaleString()}{" "}
                          {/* "lifts", as the figure beside it says "runs":
                              the range card's "sessions" counts both. */}
                          {lifetimeTotals.liftCount === 1 ? "lift" : "lifts"}
                        </dd>
                      </div>
                      <div>
                        <dt className="sr-only">Food</dt>
                        <dd className="text-lg font-extrabold font-figure tabular-nums text-foreground leading-tight">
                          {lifetimeTotals.daysLogged.toLocaleString()}{" "}
                          <span className="font-sans text-xs font-medium text-muted-foreground">
                            {lifetimeTotals.daysLogged === 1 ? "day" : "days"}
                          </span>
                        </dd>
                        <dd className="text-micro text-muted-foreground mt-0.5">
                          logged
                        </dd>
                      </div>
                    </dl>
                  </div>
                </section>
              )}
          </>
        )}
      </Suspense>
      {weightSheetOpen && uid && (
        <Suspense fallback={null}>
          {(() => {
            const latest = bodyweight.points.at(-1);
            const prev = bodyweight.points
              .filter((p) => p.date < range.todayKey)
              .at(-1);
            return (
              <WeightLogSheet
                uid={uid}
                unit={resolveBodyWeightUnit(profile?.preferredWeightUnit)}
                initialKg={latest?.actual}
                lastLoggedDate={latest?.date}
                previousKg={prev?.actual}
                previousLoggedDate={prev?.date}
                onClose={() => setWeightSheetOpen(false)}
              />
            );
          })()}
        </Suspense>
      )}
    </PageShell>
  );
  return <ChartEntranceScope>{page}</ChartEntranceScope>;
}

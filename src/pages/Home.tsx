import {
  useState,
  useEffect,
  useMemo,
  useCallback,
  useRef,
  Suspense,
} from "react";
import { lazyRetry } from "@/lib/lazyRetry";
import TrialEndingStrip from "@/components/home/TrialEndingStrip";
import HomeProOffer from "@/components/home/HomeProOffer";
import TwoPanes, { Pane } from "@/components/ui/TwoPanes";
import { lbToKg, resolveBodyWeightUnit } from "@/lib/weightUnits";
import { useAuth } from "@/lib/auth";
import { badgeShelfPath } from "@/lib/badgeShelfLink";
import { useWorkouts } from "@/hooks/useWorkouts";
import { useHomeMoment } from "@/hooks/useHomeMoment";
import { useSettledVisit } from "@/hooks/useSettledVisit";
import HomeMomentRow from "@/components/home/HomeMomentRow";
import { useTrainingReturn } from "@/features/program/useTrainingReturn";
import {
  raceCheckDismissKey,
  raceLongRunCheck,
} from "@/features/program/raceLongRunCheck";
import { APPLIED } from "@/features/program/programOutcome";
import { START_ON_ARRIVAL_PARAM } from "@/features/run/startOnArrival";
import { useMeals } from "@/hooks/useMeals";
import { useHomeData } from "@/hooks/useHomeData";
import { useLifetimeRunStats } from "@/hooks/useLifetimeRunStats";
import { isWithinActivationWindow } from "@/lib/activationFraming";
import { homeMealsWindow } from "@/lib/homeMealsWindow";
import {
  firstWeek,
  isFirstWeekWorkoutEligible,
  type FirstWeekItemKey,
} from "@/lib/firstWeek";
import { EASY_RACE_SAVED } from "@/lib/easyRace";
import { currentFellBehindPrompt } from "@/lib/fellBehindPrompt";
import { firstWeekAction, firstWeekPriorityTask } from "@/lib/firstWeekAction";
import { unlockSpeech } from "@/lib/speechUnlock";
import FirstWeekCard from "@/components/home/FirstWeekCard";
import StarterDoneCard from "@/components/run/StarterDoneCard";
import { starterGoalReached } from "@/features/program/starterProgress";
import { datedRuns } from "@/features/program/fetchRecentLayoff";
import { track as trackLifecycle } from "@/lib/lifecycleAnalytics";
import { recordHomeReady } from "@/lib/perfTelemetry";
import { firstScreenReady } from "@/lib/firstScreen";
import NewBadgeRow from "@/components/home/NewBadgeRow";
import HealthRunsRow from "@/components/home/HealthRunsRow";
import WidgetsRow from "@/components/home/WidgetsRow";
import TrainingRecapRow from "@/components/home/TrainingRecapRow";
import YearRecapRow from "@/components/home/YearRecapRow";

import { useSubscription } from "@/lib/subscription";
import { useHomeProgram } from "@/features/program/useHomeProgram";
import { lastSetsBySlot } from "@/features/program/lastSets";
import { useRollingSessionContexts } from "@/features/program/useRollingSessionContexts";
import { raceHasLegsLighter } from "@/features/program/afterRace";
import { raceWeekNeedsBuilding } from "@/features/program/programMaintenance";
import { useWeeklyDayMap } from "@/hooks/useFirestore";
import { useStreaks } from "@/features/streaks/useStreaks";
import { Link, useNavigate } from "react-router-dom";
import { m, AnimatePresence } from "framer-motion";
import PageShell from "@/components/ui/PageShell";
import { pageItemVariant } from "@/components/ui/pageMotion";
import PullToRefreshIndicator from "@/components/ui/PullToRefreshIndicator";
import BrandMark from "@/components/ui/BrandMark";
import { usePullToRefresh } from "@/hooks/usePullToRefresh";
import { useWaterLog } from "@/hooks/useWaterLog";
import { toast } from "@/lib/toast";
import { realignResultMessage } from "@/lib/realignCopy";
import { HomeSkeleton, Skeleton } from "@/components/LoadingSkeleton";
import { PhotoHeroFrame } from "@/components/home/SessionHero";
import { useKeepAnswer, useLastAnswer } from "@/hooks/useLastAnswer";
import { useRememberedHeight } from "@/hooks/useRememberedHeight";
import { SectionErrorBoundary } from "@/components/SectionErrorBoundary";
import { summariseWeek } from "@/lib/weekSummary";
import { weekDays } from "@/lib/trainingWeek";
import LongRunNotice from "@/components/program/LongRunNotice";
import { useMondayLiftLine } from "@/features/program/useMondayLiftLine";
import { movedToTomorrow } from "@/features/program/carriedRun";
import { layOutWeek, manageLiftOn } from "@/lib/layOutWeek";
import { todaySession } from "@/lib/todaySession";
import { weekStripDays } from "@/lib/weekStripDays";
import { useHomeWidgetSnapshot } from "@/hooks/useHomeWidgetSnapshot";
import { runModeWithPlan } from "@/features/program/programMaintenance";
import { setupSport, trainingKind } from "@/lib/trainingKind";
import {
  freeRunHeroLine,
  heroIsFreeRun,
  heroKicker,
  heroLead,
  nextSessionLine,
  planPosition,
  weekSessions,
} from "@/lib/homeHero";
import { useSavedRuns } from "@/hooks/useSavedRuns";
import type { RunWindow } from "@/lib/savedRuns";
import { resolveLiftUnit } from "@/lib/liftLoad";
import { startDayKey } from "@/lib/startDay";
import { loggedAgo } from "@/lib/loggedAgo";
import { useClaimMapForProgram } from "@/hooks/useClaimMapForProgram";
import { goalReachedOffer } from "@/lib/goalWeightPlan";
import { getNutritionPhase } from "@/lib/nutritionPhase";
import { markDeficitStopSaid } from "@/lib/deficitStopped";
import { useDeficitStopped } from "@/hooks/useDeficitStopped";
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "@/lib/dateHelpers";
import { useEffectiveTargets } from "@/hooks/useEffectiveTargets";
import { useDismissOnce } from "@/hooks/useDismissOnce";
import { useCountUp } from "@/hooks/useCountUp";
import { useLocalDateKey } from "@/hooks/useLocalDateKey";
import { useSessionsInFlight } from "@/hooks/useSessionsInFlight";

import { StreakFlame } from "@/components/StreakFlame";
import Avatar from "@/components/Avatar";
import { formatShortWeekdayDayMonth } from "@/utils/formatters";
import WeekStrip from "@/components/home/WeekStrip";
import WeekSessions from "@/components/home/WeekSessions";
import DotPair from "@/components/ui/DotPair";
import InlineNumerals from "@/components/ui/InlineNumerals";
import { Card } from "@/components/ui/Card";
import { cardClasses } from "@/components/ui/cardClasses";
import SectionHeading from "@/components/ui/SectionHeading";
import DayPeekCard from "@/components/home/DayPeekCard";
import { useSurface } from "@/components/SurfaceCoordinatorProvider";
import { useEducationCard } from "@/components/EducationLaneProvider";
import StackedCTACards from "@/components/home/StackedCTACards";
import {
  isScheduledHardRun,
  useTodayReadiness,
} from "@/hooks/useTodayReadiness";
import { useBodySignals } from "@/hooks/useBodySignals";
import {
  buildEasierSession,
  summarizeEasier,
} from "@/features/program/easierToday";
import VerifyEmailBanner from "@/components/home/VerifyEmailBanner";
import StepsPrimingModal from "@/components/home/StepsPrimingModal";
import { useSteps } from "@/hooks/useSteps";
import { stepsFeedTheTarget } from "@/lib/stepActivity";
import WaterCard from "@/components/home/WaterCard";
import WeightTile from "@/components/home/WeightTile";

import TodayEnergy from "@/components/home/TodayEnergy";
import WeeklyReviewEntry from "@/components/home/WeeklyReviewEntry";
import WeekSummary from "@/components/home/WeekSummary";
import { Button } from "@/components/ui/Button";
import { useSnoozeDismiss } from "@/hooks/useSnoozeDismiss";

import { track as trackHomeEvent } from "@/lib/homeAnalytics";
import TrackSectionView from "@/components/home/TrackSectionView";
import TrialEndedDialog from "@/components/home/TrialEndedDialog";
import { targetHasAdapted } from "@/hooks/useTrialReminder";
import { shouldShowHomeProStrip } from "@/lib/homeProStrip";
import { useRacePlanLocked } from "@/hooks/useRacePlanLock";
import { trainingDayMacros } from "@/lib/proExamples";
import { proEndedAt, racePlanAfterPro } from "@/lib/racePlanAccess";
import { usePriorHomeVisit } from "@/hooks/usePriorHomeVisit";
import { isCheckoutTrialEligible } from "@/lib/subscription";
import { DEFAULT_PLAN } from "@/lib/proPlans";
import {
  offersTrial,
  useStoreTrialEligibility,
} from "@/hooks/useStoreTrialEligibility";
import { resolveDistanceUnit } from "@/lib/distanceUnits";
import { useRacePredictionCapture } from "@/hooks/useRacePredictionLog";

const ProModal = lazyRetry(() => import("@/components/ProModal"));

/* Home2d-pin-1: DayActionSheet lazy-loads on Home (closed on mount, so it
   hydrates on demand instead of shipping in Home's initial chunk).
   Mirrors the App.tsx route-level lazy() pattern. */
const DayActionSheet = lazyRetry(
  () => import("@/components/program/DayActionSheet")
);

/* The rest of Home's sheets lazy-load the same way. Every one is closed
   when Home first draws, and four of them carried the bottom sheet (vaul
   and Radix) into Home's first paint. The weight sheet opens on a tap, so
   Home fetches it once it has drawn (below) and the tap does not wait. */
const loadWeightLogSheet = () => import("@/components/home/WeightLogSheet");
const WeightLogSheet = lazyRetry(loadWeightLogSheet);
const loadStreakScreen = () => import("@/features/streaks/StreakScreen");
const StreakScreen = lazyRetry(loadStreakScreen);
const BadgeEarnedModal = lazyRetry(() =>
  import("@/features/streaks/BadgeEarnedModal").then((m) => ({
    default: m.BadgeEarnedModal,
  }))
);
const GoalReachedSheet = lazyRetry(
  () => import("@/components/home/GoalReachedSheet")
);
const DeficitStoppedSheet = lazyRetry(
  () => import("@/components/home/DeficitStoppedSheet")
);
const FellBehindSheet = lazyRetry(
  () => import("@/components/program/FellBehindSheet")
);
const LiftReturnSheet = lazyRetry(
  () => import("@/components/program/LiftReturnSheet")
);
const RunReturnHero = lazyRetry(
  () => import("@/components/program/RunReturnHero")
);

/** A plain week's card, in px: its place before this phone has drawn one. */
const WEEK_CARD_HEIGHT = 182;

export default function Home() {
  const { user, profile, updateProfile, refreshProfile } = useAuth();
  const homeVisitUid = user?.uid ?? null;
  const {
    hadPriorVisit: hadPriorHomeVisit,
    markVisited: markHomeVisited,
    firstVisitThisOpen: firstHomeVisitThisOpen,
  } = usePriorHomeVisit(homeVisitUid);
  const firstHomeVisit = !hadPriorHomeVisit;
  // home-declutter 6b — uid-scoped monthly snooze for the post-trial
  // upgrade strip (shared-device rule: one account's snooze must not
  // hide the funnel for the next).
  const { snoozed: proStripSnoozed, snooze: snoozeProStrip } = useSnoozeDismiss(
    `tropos-pro-strip-snooze:${user?.uid ?? "anon"}`,
    30
  );
  const {
    workouts,
    getWorkoutsForDate,
    loading: workoutsLoading,
    failed: workoutsFailed,
    refresh: refreshWorkouts,
  } = useWorkouts();

  const effectiveTargets = useEffectiveTargets();
  const { isPro, isInTrial, trialDaysLeft } = useSubscription();
  // PR-1: pull the action callbacks too so the new DayActionSheet
  // (mounted from DayPeekCard's Manage CTA) can dispatch
  // override/skip/complete without re-implementing them here.
  const {
    programState,
    loading: programLoading,
    sessionPending: programSessionPending,
    maintenanceFailed: programMaintenanceFailed,
    retry: retryProgram,
    retrying: programRetrying,
    overrideRunDay,
    markManualComplete,
    skipRunDay,
    skipWorkoutDay,
    restoreRunDay,
    restoreWorkoutDay,
    moveRunDay,
    carryRunToMonday,
    undoCarriedRun,
    dismissFellBehindPrompt,
    realignRacePlan,
    setRaceEasy,
    returnToStage,
    easeBackIn,
    recentLayoff,
    recentRuns,
    controller: programController,
  } = useHomeProgram();
  // The goal race's prediction, recorded as the plan runs so the race can
  // be judged against it (`racePrediction.ts`).
  useRacePredictionCapture(programState);
  const weeklyDayMap = useWeeklyDayMap();
  const navigate = useNavigate();
  const {
    currentStreak: streak,
    pickUp: streakPickUp,
    longestStreak,
    hasLoggedToday,
    loading: streakLoading,
    loadFailed: streakLoadFailed,
    newBadge,
    dismissNewBadge,
  } = useStreaks();
  const {
    day: waterDay,
    ml: waterMl,
    target: waterTargetMl,
    logWater,
    drinks: waterDrinks,
    removeDrink: removeWaterDrink,
    servingMl,
    syncStatus: waterSyncStatus,
    retry: retryWater,
    loading: waterLoading,
  } = useWaterLog();

  // The day comes from the shared local date key, which moves at midnight
  // and when the app returns to the foreground. Today's session
  // (`todaySession`), the strip, the day peek, the week's counts and
  // tomorrow's session all read it, so an app resumed the next morning
  // names the new day rather than the one it was opened on.
  const todayKey = useLocalDateKey();
  const mondayLift = useMondayLiftLine(programState, profile, todayKey);
  // Run24 (3): a plan with no race date's weeks, for each run's reason on
  // the day peek and the day's sheet.
  const rollingContexts = useRollingSessionContexts({
    profile,
    programState,
    recentLayoff,
    recentRuns,
    today: todayKey,
  });
  // The day, and the moment Home read it: both move when the day turns, so
  // a new account's window and a trial's end are measured on the same day
  // as everything else here.
  const { today, nowMs } = useMemo(
    () => ({ today: parseLocalDate(todayKey), nowMs: new Date().getTime() }),
    [todayKey]
  );
  const currentWeekKey = localWeekKey(today);
  const activeTrialStartKey = useMemo(() => {
    const started = profile?.subscriptionTrial?.startedAt;
    if (!started) return null;
    const ms = Date.parse(started);
    return Number.isFinite(ms) ? localDateString(new Date(ms)) : null;
  }, [profile?.subscriptionTrial?.startedAt]);
  const mealsWindow = useMemo(
    () =>
      homeMealsWindow(
        currentWeekKey,
        startDayKey(profile?.createdAt),
        today,
        activeTrialStartKey
      ),
    [currentWeekKey, today, profile?.createdAt, activeTrialStartKey]
  );
  const {
    meals,
    loading: mealsLoading,
    error: mealsError,
    refresh: refreshMeals,
    getDailyTotals,
  } = useMeals(mealsWindow);

  // Home2 perf telemetry. renderStartRef takes its timestamp from
  // the post-mount effect (rather than lazy useState — that would
  // trip react-hooks/purity for performance.now() in render). Fires
  // once when the primary data sources (meals + program) finish
  // loading — that's the moment the user sees real content rather
  // than skeleton state. Target: <500ms p95 per Home2 cross-cutting
  // performance pin. Same shape as food / social / history.
  const homeRenderStartRef = useRef<number>(0);
  const homeRenderReportedRef = useRef(false);
  useEffect(function () {
    homeRenderStartRef.current = performance.now();
  }, []);
  useEffect(
    function () {
      if (mealsLoading || programLoading || homeRenderReportedRef.current)
        return;
      if (homeRenderStartRef.current === 0) return;
      const ms = performance.now() - homeRenderStartRef.current;
      trackHomeEvent("home_initial_render_ms", { durationMs: Math.round(ms) });
      recordHomeReady();
      // What waited for this screen starts once it has been painted.
      requestAnimationFrame(() => setTimeout(firstScreenReady));
      homeRenderReportedRef.current = true;
    },
    [mealsLoading, programLoading]
  );
  const prevStreakRef = useRef<number>(0);
  const [streakBounce, setStreakBounce] = useState(false);
  const [showWeightSheet, setShowWeightSheet] = useState(false);
  const [streakOpen, setStreakOpen] = useState(false);
  // After Home's first paint, not in it: the weight tile's and the
  // flame's taps open something that is already here. A failed fetch is
  // the lazy()'s to retry.
  useEffect(() => {
    void loadWeightLogSheet().catch(() => {});
    void loadStreakScreen().catch(() => {});
  }, []);
  const [showProModal, setShowProModal] = useState(false);
  // HealthKit steps (native iOS only; web resolves to status "unavailable"
  // so the priming modal never opens). Steps feed the activity level offer
  // on Food (whole-app grill Q31), so Home asks to connect them only where
  // they can change the target: an account on the formula's target with no
  // number of its own (`stepsFeedTheTarget`).
  const stepsData = useSteps();
  const stepsFeedTarget = stepsFeedTheTarget({
    adaptiveSource: effectiveTargets.adaptiveSource,
    manualTarget: !!profile?.customCalorieTarget,
  });
  // First-week card dismissal — persisted once-ever (audit #7). It keeps the
  // welcome checklist's key, so anyone who closed that card is not shown
  // this one. Visibility is data-derived below (firstWeek.ts); this is only
  // the explicit "I tapped the X" signal.
  const { dismissed: welcomeDismissed, dismiss: dismissCoachMarks } =
    useDismissOnce("tropos-welcome-checklist-dismissed");

  // PR-J Q3 chunk B3c — single source of truth for derived run-day
  // completion across all of Home's surfaces (WeekStrip dot, DayPeek
  // "Run completed" copy, today-resolver's run.isCompleted). Q5
  // chunk B3f forwards unclaimedByDate to DayActionSheet for the
  // same-date paradox hint (P74), and Q5 chunk B3g forwards it to
  // DayPeekCard for the extras rows.
  const {
    claimMap,
    unclaimedByDate,
    runs: savedRuns,
    longRunOffer,
    loading: savedRunsLoading,
    refresh: refreshClaimMap,
  } = useClaimMapForProgram(programState);

  // Run9's starter goal reached, by the saved runs as the rollover weighs
  // them: Home says Done, with the next goal offered once.
  const starterDone = useMemo(
    () => starterGoalReached(profile, programState, datedRuns(savedRuns)),
    [profile, programState, savedRuns]
  );

  // The week laid out (TrainWk1 step 2): each session on a day, lifts that
  // slide to the next lift day when theirs passes. Today's card, the strip,
  // the day peek, its Manage sheet, "tomorrow" and the week's counts all
  // read this one answer, so no two of them name two different lifts.
  const week = useMemo(
    () =>
      layOutWeek({
        weekKey: currentWeekKey,
        today: todayKey,
        profile,
        programState,
        workouts,
        runs: savedRuns,
        claimMap,
      }),
    [
      currentWeekKey,
      todayKey,
      profile,
      programState,
      workouts,
      savedRuns,
      claimMap,
    ]
  );

  // The day the account began: the days before it plan nothing, on the
  // strip and in the week's counts (startDay.ts).
  const startKey = useMemo(
    () => startDayKey(profile?.createdAt),
    [profile?.createdAt]
  );

  // DS3 "This week": lifts and runs as every screen counts the week
  // (`trainingWeek`), and the week's food days (`foodDay.ts`).
  const weekCounts = useMemo(
    function () {
      /* A food day is decided by its calories, and the loaded meals are
         the record of them. While they are read, or could not be, the
         week has no food count: the daily log keeps how many meals a day
         had, not their calories, so it cannot say. */
      const mealsKnown = !mealsLoading && !mealsError;
      const caloriesByDate = mealsKnown
        ? new Map(
            weekDays(currentWeekKey).map((day) => [
              day,
              getDailyTotals(day).calories,
            ])
          )
        : null;
      return summariseWeek({
        training: week.count,
        caloriesByDate,
        startKey,
      });
    },
    [
      startKey,
      currentWeekKey,
      week.count,
      getDailyTotals,
      mealsLoading,
      mealsError,
    ]
  );

  // Hybrid loop — cross-discipline "today" guidance (yesterday's training →
  // today's plan + fuel). Null while data loads / nothing to surface.
  // Threads Home's OWN workouts subscription in — the hook previously
  // opened a duplicate onSnapshot on users/{uid}/workouts just to read
  // yesterday (PROGRAM-ADAPT-01 reliability fix).
  const streakDisplay = useCountUp(streak, {
    sessionKey: "streak",
    duration: 0.5,
  });

  useEffect(
    function () {
      const prev = prevStreakRef.current;
      prevStreakRef.current = streak;
      if (streak > prev && prev > 0) {
        setStreakBounce(true);
        const t = setTimeout(function () {
          setStreakBounce(false);
        }, 800);
        return function () {
          clearTimeout(t);
        };
      }
    },
    [streak]
  );

  const weightUnit = resolveBodyWeightUnit(profile?.preferredWeightUnit);
  // Today's food, from the diary Home already holds: the totals Food shows
  // for the same day, a meal logged offline included.
  const todayIntake = useMemo(
    () => getDailyTotals(todayKey),
    [getDailyTotals, todayKey]
  );
  const {
    lastWeightInfo,
    previousWeightInfo,
    weightTrend,
    weightSparkline,
    weightDeltaKg,
    weightDeltaPeriod,
    weightSyncStatus,
    weightAnnouncement,
    postWorkoutNudge,
    loading: homeDataLoading,
    refresh: refreshHomeData,
  } = useHomeData(
    user,
    profile,
    workouts,
    weightUnit,
    // HOME-TARGET-01, protein half: the post-workout nudge must quote the
    // same target the macro rings on this screen show.
    effectiveTargets?.protein ?? null,
    { key: todayKey, protein: todayIntake.protein },
    savedRuns
  );

  const trialActivityNote = useMemo(() => {
    if (!activeTrialStartKey || !profile?.subscriptionTrial) return null;
    const trialLifts = workouts.filter(
      (w) =>
        w.date &&
        w.date >= activeTrialStartKey &&
        (w.exercises?.length ?? 0) > 0
    ).length;
    const trialRuns = (recentRuns ?? []).filter((r) =>
      Boolean(r.date && r.date >= activeTrialStartKey)
    ).length;
    const trialSessions = trialLifts + trialRuns;
    const trialMeals = meals.filter(
      (m) => m.date >= activeTrialStartKey
    ).length;
    const parts: string[] = [];
    if (trialSessions > 0)
      parts.push(
        `${trialSessions} ${trialSessions === 1 ? "session" : "sessions"}`
      );
    if (trialMeals > 0)
      parts.push(`${trialMeals} ${trialMeals === 1 ? "meal" : "meals"}`);
    return parts.length > 0 ? `${parts.join(" and ")} logged so far.` : null;
  }, [
    activeTrialStartKey,
    profile?.subscriptionTrial,
    workouts,
    recentRuns,
    meals,
  ]);

  // Meal history for the energy row's cold-start state. TodayEnergy gets
  // no meal-pattern insight or post-workout nudge — one voice per screen;
  // that detail lives in the Food tab.
  // The meals in Home's window: in the first fortnight, every one since
  // the account began, which is all the first-meal prompt asks; past it,
  // nothing reads the count.
  const totalLifetimeMeals = meals.length;

  // When the account began and when its plan was set up. Each is a
  // Firestore Timestamp once persisted (a serverTimestamp() sentinel has no
  // toMillis, so it reads null until the first server round-trip).
  const createdAtMs = useMemo(
    function () {
      const c = profile?.createdAt as { toMillis?: () => number } | undefined;
      return c && typeof c.toMillis === "function" ? c.toMillis() : null;
    },
    [profile?.createdAt]
  );
  const onboardingCompletedAtMs = useMemo(() => {
    const completed = profile?.onboardingCompletedAt as
      { toMillis?: () => number } | undefined;
    return completed && typeof completed.toMillis === "function"
      ? completed.toMillis()
      : null;
  }, [profile?.onboardingCompletedAt]);
  // #972 cold-start activation framing, and the first week, count from the
  // plan's setup, which the server stamps, not from sign-up: sign-up can
  // come days before the plan. An account set up before setup was stamped
  // (12 October 2026) is long past its first week, and gets no framing.
  const activationStartMs = onboardingCompletedAtMs;
  // Home's Pro strip for a free account (homeProStrip.ts). Trial
  // eligibility decides the copy: a first-timer is offered the trial,
  // an account that has had one is offered the plans, and so is anyone
  // the App Store says has had it under another account. The trial is
  // offered once the personal target is ready (whole-app grill Q71, Q87),
  // so the 7 days start on it; before then the strip offers the plans.
  const storeTrialEligibility = useStoreTrialEligibility();
  const proStripTrialEligible = offersTrial(
    isCheckoutTrialEligible(profile),
    storeTrialEligibility,
    DEFAULT_PLAN
  );
  // A half, marathon or ultra plan past its free first week (whole-app
  // grill Q85, Run27 (18)): today's planned run keeps its card, with Pro
  // and a free run offered on it (`todaySession`); the race itself still
  // starts.
  // The hook also records the account's free week as used, once.
  const runPlanLocked = useRacePlanLocked(programState?.runPlan);
  // D4: Sunday's long run, offered on Monday. Not on a plan that waits on
  // Pro, whose runs don't start.
  const mondayOffer =
    longRunOffer?.when === "today" && !runPlanLocked ? longRunOffer : null;
  // On Sunday, the long run already put on tomorrow.
  const longRunMoved = movedToTomorrow(programState, todayKey);
  const proStripOffersTrial =
    proStripTrialEligible && effectiveTargets.personalTarget != null;
  const showProStrip = shouldShowHomeProStrip({
    isPro,
    isInTrial,
    snoozed: proStripSnoozed,
    createdAtMs,
    onboardingCompletedAtMs,
    hadPriorHomeVisit,
    nowMs,
  });
  // Only pay for the full lifetime-runs read while the user is inside the
  // activation window — an established runner never reads their whole runs
  // collection just to drive cold-start copy.
  const inActivationWindow = isWithinActivationWindow(activationStartMs, nowMs);
  const {
    runCount: lifetimeRunCount,
    loading: runStatsLoading,
    failed: runStatsFailed,
    refresh: refreshLifetimeRuns,
  } = useLifetimeRunStats({
    enabled: inActivationWindow,
    refreshOnFocus: true,
  });
  // A workout closed with its sets kept, or a run left before it was
  // saved, is offered back on the session card (`todaySession`).
  const {
    drafts: draftsInFlight,
    run: runInFlight,
    routines: routinesInFlight,
  } = useSessionsInFlight(user?.uid);
  // Today's session card: which card shows and what it says.
  const session = useMemo(
    () =>
      todaySession({
        today: todayKey,
        profile,
        programState,
        claimMap,
        workouts,
        week,
        runs: savedRuns,
        validWorkoutCount: workouts.filter(isFirstWeekWorkoutEligible).length,
        createdAtMs: activationStartMs,
        nowMs,
        lifetimeRuns: runStatsLoading ? null : lifetimeRunCount,
        lifetimeMeals: totalLifetimeMeals,
        runPlanLocked,
        inFlight: {
          drafts: draftsInFlight,
          run: runInFlight,
          routines: routinesInFlight,
        },
      }),
    [
      todayKey,
      profile,
      programState,
      claimMap,
      workouts,
      week,
      savedRuns,
      activationStartMs,
      nowMs,
      runStatsLoading,
      lifetimeRunCount,
      totalLifetimeMeals,
      runPlanLocked,
      draftsInFlight,
      runInFlight,
      routinesInFlight,
    ]
  );
  // Readiness above the lift hero's Start (whole-app grill Q41): the
  // morning question, or a word and its fact, and the easier session on a
  // Steady or Go easy day, unless a race has the week light already. Free;
  // sleep and heart from Apple Health join it for Pro on the phone once
  // Health is asked (Q76, as recommended).
  const heroLift = session.lift;
  const heroRun = session.run;
  // A run that waits on Pro is not one the day has to leave legs for.
  const heroRunHard = !heroRun?.locked && isScheduledHardRun(heroRun?.runDay);
  const bodySignals = useBodySignals(isPro);
  const todayReadiness = useTodayReadiness(
    heroLift?.workout ?? undefined,
    bodySignals.signals,
    {
      todayHardRun: heroRunHard,
      recentWorkouts: workouts,
      raceWeek: programState?.raceWeek,
      lightLegs: heroLift?.isLightForLongRun,
    }
  );
  const liftReadiness = useMemo(() => {
    const day = heroLift?.workout;
    if (
      !heroLift ||
      !day ||
      !heroLift.isStartable ||
      heroLift.inProgress ||
      !heroLift.startTarget.includes("start=1")
    ) {
      return null;
    }
    return {
      today: {
        ...todayReadiness,
        readiness: todayReadiness.lift ?? todayReadiness.readiness,
      },
      connectBody: bodySignals.canConnect ? bodySignals.connect : null,
      easierTarget: `${heroLift.startTarget}&easier=1`,
      easierSummary: summarizeEasier(
        buildEasierSession(day, session.restContext, {
          smallPlates: programState?.settings?.smallPlates === true,
          loadUnit: programState?.settings?.loadUnit,
        })
      ),
    };
  }, [
    heroLift,
    todayReadiness,
    bodySignals.canConnect,
    bodySignals.connect,
    session.restContext,
    programState,
  ]);
  const runReadiness = useMemo(() => {
    if (
      !heroRun ||
      !heroRun.runDay ||
      heroRun.completed ||
      heroRun.locked ||
      heroRun.inProgress ||
      !heroRunHard
    ) {
      return null;
    }
    const easierTarget = heroRun.startTarget.includes("?")
      ? `${heroRun.startTarget}&easier=1`
      : `${heroRun.startTarget}?easier=1`;
    return {
      today: {
        ...todayReadiness,
        readiness: todayReadiness.run ?? todayReadiness.readiness,
      },
      connectBody: bodySignals.canConnect ? bodySignals.connect : null,
      easierTarget,
      easierSummary: "swap to an easy run",
    };
  }, [
    heroRun,
    heroRunHard,
    todayReadiness,
    bodySignals.canConnect,
    bodySignals.connect,
  ]);
  // The hero's words around the session (homeHero.ts): the kicker beside
  // the date, the week's count and the next session beside the segments.
  const heroPositionLabel = useMemo(
    () => planPosition(programState, todayKey),
    [programState, todayKey]
  );
  const kicker = heroKicker(session, heroPositionLabel);
  /* Last time for each lift of the plan, as Train's "Last:" line reads it:
     the saved session that ran its slot, else its exercise's last
     (`lastSetsBySlot`). The hero's line sets today against it, so Home and
     Train name one last time. */
  const planLifts = useMemo(
    () => programState?.workouts?.flatMap((day) => day.exercises) ?? [],
    [programState?.workouts]
  );
  const lastSetsOf = useMemo(
    () => lastSetsBySlot(workouts, planLifts),
    [workouts, planLifts]
  );
  /* A free run's line is the week's distance against last week's
     (`freeRunHeroLine`), so the runs from last week's Monday on are read,
     and only while the hero is a free run. A day early, as the claim
     window reads, for a run recorded east of here before this midnight. */
  const freeRunHero = heroIsFreeRun(session);
  const freeRunWindow = useMemo<RunWindow | null>(
    () =>
      freeRunHero
        ? {
            since: localDateString(
              addLocalDays(
                parseLocalDate(localWeekKey(parseLocalDate(todayKey))),
                -8
              )
            ),
          }
        : null,
    [freeRunHero, todayKey]
  );
  const freeRunRead = useSavedRuns(freeRunWindow);
  const freeRunDone = session.rest?.kind === "free-run" && !!session.rest.done;
  const freeRunLine = useMemo(
    () =>
      freeRunHero
        ? freeRunHeroLine({
            // No line while the runs are read, or when they could not be:
            // an empty list would say no run was ever saved.
            runs:
              freeRunRead.loading || freeRunRead.failed
                ? null
                : freeRunRead.runs,
            todayKey,
            unit: resolveDistanceUnit(profile?.preferredDistanceUnit),
            first:
              session.run?.isFirst ??
              (inActivationWindow &&
                !runStatsLoading &&
                lifetimeRunCount === 0),
            doneToday: freeRunDone,
          })
        : null,
    [
      freeRunHero,
      freeRunDone,
      freeRunRead.loading,
      freeRunRead.failed,
      freeRunRead.runs,
      todayKey,
      profile?.preferredDistanceUnit,
      session.run?.isFirst,
      inActivationWindow,
      runStatsLoading,
      lifetimeRunCount,
    ]
  );
  const nextSession = nextSessionLine(session.next, session);
  // Relative time string for weight tile
  const weightRelativeTime = useMemo(
    function () {
      if (!lastWeightInfo) return "No weigh-ins yet";
      if (!lastWeightInfo.rawDate) return "From profile";
      return loggedAgo(lastWeightInfo.rawDate, todayKey);
    },
    [lastWeightInfo, todayKey]
  );

  const [peekDate, setPeekDate] = useState<string | null>(null);
  // PR-1: which date the DayActionSheet is managing. Null = closed.
  // Distinct from peekDate so the peek can stay expanded behind the
  // sheet (the sheet is a temporary overlay, the peek is a longer-
  // lived summary).
  const [manageDate, setManageDate] = useState<string | null>(null);
  // PR-L L4 — fell-behind prompt. The sheet opens automatically
  // when the server-written flag is present AND the user hasn't
  // dismissed it this session yet.
  //
  // The session-shadow latch is what makes the "soft dismissal"
  // path tolerable. The three action buttons (skip/shift/compress)
  // each call a writer that clears `programState.pendingFellBehindPrompt`
  // via the usual setProgramState path, so the sheet unmounts
  // naturally on success. But the BottomSheet primitive also
  // dismisses on outside-tap / Escape / swipe (FellBehindSheet's
  // `onOpenChange={(o) => !o && onClose()}` wires this through) —
  // those paths leave the Firestore flag in place by design
  // (sheet re-opens on next app launch). Without this latch, the
  // sheet would immediately re-render open within the same
  // session, since `useProgram` doesn't onSnapshot programState
  // and pendingFellBehindPrompt stays set in local state.
  const [fellBehindDismissedFor, setFellBehindDismissedFor] = useState<
    string | null
  >(null);
  const fellBehindPrompt = currentFellBehindPrompt(programState, todayKey);
  const fellBehindOpen =
    !!fellBehindPrompt && fellBehindDismissedFor !== fellBehindPrompt.weekKey;

  // #995 tier-4 coordinator registrations. Each surface keeps its own
  // eligibility + persistence; the coordinator shows at most one per app-open
  // (Trial > FellBehind > Badge > Priming). Badge is suppressed in a
  // fell-behind visit and dropped — not deferred — if it loses.
  //
  // Trial-expiry eligibility is a pure derivation off `nowMs`, the moment
  // Home mounted (no Date.now() in render → satisfies react-hooks/purity);
  // it replaces the old set-state-in-effect one-time check. It compares
  // instants, so it reads the mount time rather than `today`, which is
  // the day's midnight.
  const rcTrialLapsed = !!(
    !isPro &&
    profile?.revenueCat?.periodType === "trial" &&
    profile.revenueCat.entitlementActive === false &&
    profile.revenueCat.expiresAt &&
    new Date(profile.revenueCat.expiresAt).getTime() < nowMs
  );
  const trialExpiredEligible = !!(
    profile &&
    !isPro &&
    !isInTrial &&
    !profile.trialExpiryPromptShown &&
    ((profile.trialExpiresAt &&
      new Date(profile.trialExpiresAt).getTime() < nowMs) ||
      rcTrialLapsed)
  );
  const trialSurface = useSurface({
    id: "trial-expired",
    priority: 40,
    eligible: trialExpiredEligible,
  });
  const fellBehindSurface = useSurface({
    id: "fell-behind",
    priority: 30,
    eligible: fellBehindOpen,
  });
  /* A waiting badge is a row on Home that opens it when tapped
     (NewBadgeRow, ADR-0004's amendment); it no longer opens over Home on its
     own, so it is not one of the surfaces the coordinator arbitrates. */
  const [badgeOpen, setBadgeOpen] = useState(false);

  /**
   * Coming back after a break, one check for both sports (App1 Q35,
   * `trainingReturn.ts`): each sport measured the same way from what was
   * done, lifts from logged sessions and runs from saved ones, rather than
   * from the programme's own idea of what should have happened: a plan full
   * of uncompleted days is not evidence of absence, and someone training
   * off plan is not away. A sport the plan does not hold is never greeted.
   */
  const {
    lift: liftReturn,
    run: runReturn,
    runPending,
  } = useTrainingReturn({
    profile,
    programState,
    programLoading,
    todayKey,
    workouts,
  });
  // `useDismissOnce` scopes by uid, so a dismissal cannot leak across a
  // shared device; the key identifies the absence, so dismissing settles
  // this one and a later gap asks again.
  const { dismissed: liftReturnDismissed, dismiss: dismissLiftReturn } =
    useDismissOnce(`tropos-lift-return:${liftReturn.dismissKey ?? "none"}`);
  const liftReturnSurface = useSurface({
    id: "lift-return",
    priority: 28,
    eligible:
      liftReturn.welcomeBack &&
      !liftReturnDismissed &&
      programState?.runPlan?.pause?.kind !== "ill",
    // The run side speaks first when it has something to say about the same
    // absence: two welcome-backs in one visit is the pile-up the coordinator
    // exists to prevent, and the run sheet carries the race stakes.
    suppressedBy: ["fell-behind"],
  });

  /**
   * The runner's return (`runReturn.ts`), the running half of the one
   * check above: a free runner two weeks away is offered an easy run, a
   * race plan three weeks away opens the fell-behind sheet in its
   * welcome-back register. Measured from saved runs by the rule the lift's
   * is measured with from logged sessions, and asked once per absence: the
   * key is the last run's day.
   *
   * Below the lift's return: easing back is the only way a lifter's loads
   * come down after a break, while a race plan's weeks are already planned
   * from the layoff read. So a hybrid away from both is asked about the
   * weights first and about running on the next visit, if they still have
   * not run. The weekly check's own sheet greets the same absence, so it
   * stands this down, and answering it settles this one (below).
   */
  const { dismissed: runReturnDismissed, dismiss: dismissRunReturn } =
    useDismissOnce(`tropos-run-return:${runReturn.dismissKey ?? "none"}`);
  // Today's eligible run only. A return must never borrow a future run,
  // bring back an earlier one, or bypass a locked or completed plan.
  const returnRunDay =
    heroRun?.runDay?.date === todayKey &&
    !heroRunHard &&
    heroRun.runDay.type === "easy" &&
    !heroRun.locked &&
    !heroRun.completed &&
    !heroRun.inProgress &&
    (heroRun.runDay.status ?? "planned") === "planned"
      ? heroRun.runDay
      : null;
  const plannedReturnId =
    returnRunDay?.userOverride || returnRunDay?.templateId;
  // Replace only the run that would lead Home. Leave a recovery, another
  // sport and a scheduled rest or harder day in their own places. Recheck
  // on render too: a saved run can arrive after the coordinator chose us.
  const canReturnToRun =
    !runInFlight &&
    !heroRun?.inProgress &&
    !heroRun?.locked &&
    !heroRun?.completed &&
    !programState?.runPlan?.pause &&
    programState?.runPlan?.phase !== "recovery";
  const canReplaceRun =
    canReturnToRun &&
    heroLead(session) === "run" &&
    !freeRunDone &&
    !heroLift?.inProgress &&
    !session.inProgressElsewhere?.length &&
    (!heroRun?.runDay || !!returnRunDay);
  // Give history up to 1.5s, then only a possible gap gets a separate
  // 1.5s to confirm. A late answer waits for the next visit so it can't
  // move the ordinary Start button under a thumb.
  const returnDay = `${homeVisitUid}:${todayKey}`;
  const [deferredReturn, setDeferredReturn] = useState("");
  const welcomeAtEntry = useSettledVisit(runReturn.offer === "easy-run");
  const deferred = deferredReturn === returnDay;
  const waitingForRun =
    !programLoading && canReplaceRun && !deferred ? runPending : null;
  useEffect(() => {
    if (!waitingForRun) return;
    const timer = window.setTimeout(() => setDeferredReturn(returnDay), 1500);
    return () => window.clearTimeout(timer);
  }, [waitingForRun, returnDay]);
  const runReturnEligible =
    runReturn.offer !== null &&
    !runReturnDismissed &&
    (runReturn.offer === "rebuild"
      ? canReturnToRun
      : canReplaceRun && (!deferred || welcomeAtEntry));
  const runReturnSurface = useSurface({
    id: "run-return",
    priority: 27,
    eligible: runReturnEligible,
    suppressedBy: ["fell-behind"],
  });
  /* Each return to the app starts a new visit, and the coordinator picks
     again. A welcome already on Home stays drawn while it does, and goes only
     if something else is picked. */
  const [welcomeUp, setWelcomeUp] = useState(false);
  if (!runReturnSurface.pending && welcomeUp !== runReturnSurface.active)
    setWelcomeUp(runReturnSurface.active);
  const welcomeShown =
    runReturnSurface.active || (runReturnSurface.pending && welcomeUp);
  const closeRunReturn = () => {
    dismissRunReturn();
    runReturnSurface.dismiss();
  };
  /**
   * Run24 (11), deep dive D14: the weekly check of a race against the long
   * runs actually done (`raceLongRunCheck`). It opens the fell-behind sheet
   * in its race register once a week, below the weekly check's own sheet
   * and the run return, which greet the same runner first.
   */
  const raceCheck = useMemo(
    () =>
      raceLongRunCheck({ profile, programState, recentRuns, today: todayKey }),
    [profile, programState, recentRuns, todayKey]
  );
  const { dismissed: raceCheckDismissed, dismiss: dismissRaceCheck } =
    useDismissOnce(raceCheckDismissKey(raceCheck?.weekKey ?? null));
  const raceCheckSurface = useSurface({
    id: "race-check",
    priority: 26,
    eligible: raceCheck !== null && !raceCheckDismissed,
    suppressedBy: ["fell-behind", "run-return"],
  });
  const closeRaceCheck = () => {
    dismissRaceCheck();
    raceCheckSurface.dismiss();
  };
  /** Run15 (deep dive D11): what the welcome-back sheets read a race's
   *  reach from (`FellBehindSheet`'s `raceReach`). */
  const raceReach = useMemo(
    () =>
      profile ? { profile, programState, recentRuns, today: todayKey } : null,
    [profile, programState, recentRuns, todayKey]
  );
  /** D3: the race ahead run easy, saved and said. */
  const runRaceEasy = async () => {
    if ((await setRaceEasy(true)).status !== "applied")
      throw new Error("The race wasn’t set to easy");
    toast.success(EASY_RACE_SAVED);
  };
  /** Re-plan the race from today, and say what was built. A refusal or a
   *  failed save has already been said by the writer. Whether it landed. */
  const realignAndSay = async (): Promise<boolean> => {
    const result = await realignRacePlan();
    if (result.status !== "applied") return false;
    if (profile?.raceGoal) {
      toast.success(
        realignResultMessage({
          timing: result.timing,
          distance: profile.raceGoal.distance,
          weeksLeft: result.weeksLeft,
        })
      );
    }
    return true;
  };

  // Goal-reached prompt. The nutrition direction is evaluated on every Home
  // visit, not only inside a Settings edit — otherwise a cutter who arrives
  // at goal keeps the full deficit indefinitely. The weigh-in→profile mirror
  // keeps profile.weightKg fresh, which is what makes this condition
  // reliable enough to evaluate on every Home visit. Asked once per goal
  // VALUE (uid-scoped): the deadband wobbles, and a re-firing prompt is a
  // nag — changing the goal in Settings re-arms the ask.
  const goalOffer = useMemo(
    () => (profile ? goalReachedOffer(profile) : null),
    [profile]
  );
  const { dismissed: goalReachedDismissed, dismiss: dismissGoalReached } =
    useDismissOnce(`tropos-goal-reached:${goalOffer?.goalWeightKg ?? 0}`);
  const goalReachedSurface = useSurface({
    id: "goal-reached",
    priority: 25,
    eligible: !!goalOffer && !goalReachedDismissed,
    suppressedBy: ["fell-behind", "trial-expired"],
  });
  // A weigh-in that ended a loss under a BMI of 18.5 is said once, whatever
  // was answered above, and once the app has read the new plan.
  const deficitStopped = useDeficitStopped(user?.uid);
  const deficitStoppedSurface = useSurface({
    id: "deficit-stopped",
    priority: 29,
    eligible: deficitStopped && getNutritionPhase(profile) === "recomp",
    suppressedBy: ["fell-behind", "trial-expired"],
  });
  const stepsPrimingSurface = useSurface({
    id: "steps-priming",
    priority: 4,
    eligible:
      stepsFeedTarget &&
      stepsData.ready &&
      stepsData.status === "unprompted" &&
      !stepsData.primingShown &&
      !firstHomeVisit &&
      !firstHomeVisitThisOpen,
  });

  // #995 tier-3 education lane (≤1 inline card at a time). The first-week
  // card wins over the two explainer banners (priorities set at their call
  // sites: body-metrics 20 > expenditure 10).
  // Data-derived visibility: a new account's first seven days from its
  // plan's setup, until each item is done or the card is closed
  // (firstWeek.ts). It waits for every count it ticks from, so no row
  // ticks and then unticks as they load.
  // Its rows are what the plan trains now (`trainingKind`, App1 Q23), so a
  // lifter who starts running in their first week is offered a first run.
  const planKind = useMemo(
    () => trainingKind(profile, programState),
    [profile, programState]
  );
  const weekSessionCount = weekSessions(weekCounts, planKind.runs);
  const firstWeekLifts = planKind.lifts;
  const firstWeekRuns = planKind.runs;
  const racePlanNeedsBuild =
    !!profile &&
    !!programState &&
    raceWeekNeedsBuilding(programState, profile, todayKey);
  const raceWeekBuilding = racePlanNeedsBuild && !programMaintenanceFailed;
  const firstWeekCountsLoaded =
    !programLoading &&
    !!programState &&
    !racePlanNeedsBuild &&
    (!firstWeekLifts || (!workoutsLoading && !workoutsFailed)) &&
    (!firstWeekRuns || (!runStatsLoading && !runStatsFailed));
  // Still on its way to that: a read that failed, or a race week that could
  // not be built, is not.
  const firstWeekCounting =
    programLoading ||
    raceWeekBuilding ||
    (firstWeekLifts && workoutsLoading) ||
    (firstWeekRuns && runStatsLoading);
  const firstWeekStartKey = startDayKey(profile?.onboardingCompletedAt);
  const firstWeekWorkoutCount = workouts.filter(
    isFirstWeekWorkoutEligible
  ).length;
  const priorityTask = firstWeekPriorityTask(session);
  const firstWeekState = useMemo(
    () =>
      firstWeekCountsLoaded
        ? firstWeek({
            startKey: firstWeekStartKey,
            todayKey,
            lifts: firstWeekLifts,
            runs: firstWeekRuns,
            workoutCount: firstWeekWorkoutCount,
            runCount: lifetimeRunCount,
            dismissed: welcomeDismissed,
            priorityTask,
          })
        : null,
    [
      firstWeekCountsLoaded,
      firstWeekStartKey,
      todayKey,
      firstWeekLifts,
      firstWeekRuns,
      firstWeekWorkoutCount,
      lifetimeRunCount,
      welcomeDismissed,
      priorityTask,
    ]
  );
  const welcomeCard = useEducationCard({
    id: "welcome-coachmark",
    priority: 30,
    eligible: firstWeekState !== null,
  });
  /* Its place, held from the first draw until the sessions are counted, on
     a phone that showed it last time. It came in a moment after Home did and
     pushed the food card off the screen, at every launch of a first week.
     Counted again (a pull to refresh), it goes by the count before. */
  const firstWeekLast = useLastAnswer(
    "tropos-first-week-shown",
    firstWeekCountsLoaded
  );
  useKeepAnswer(
    "tropos-first-week-shown",
    welcomeDismissed
      ? false
      : firstWeekCountsLoaded
        ? firstWeekState !== null
        : null
  );
  const { measure: measureFirstWeek, height: firstWeekHeight } =
    useRememberedHeight(user?.uid ? "home-first-week" : null, {
      keepFor: user?.uid,
    });
  const holdsFirstWeek =
    firstWeekLast &&
    firstWeekCounting &&
    // Still within the seven days, and not closed.
    firstWeek({
      startKey: firstWeekStartKey,
      todayKey,
      lifts: true,
      runs: true,
      workoutCount: 0,
      runCount: 0,
      dismissed: welcomeDismissed,
    }) !== null;
  const firstWeekImpressionUid = useRef<string | null>(null);
  useEffect(() => {
    if (
      !welcomeCard.visible ||
      !firstWeekState ||
      !user?.uid ||
      firstWeekImpressionUid.current === user.uid
    )
      return;
    firstWeekImpressionUid.current = user.uid;
    // A first-week number: the setup answer, as the server's stamp is.
    trackLifecycle("first_week_card_viewed", {
      sport: setupSport(profile),
      firstWeekDay: firstWeekState.day,
    });
  }, [welcomeCard.visible, firstWeekState, user?.uid, profile]);

  const homeVisitSettled = firstWeekCountsLoaded;
  // A race plan's week being built or a stored week rolling over / reconciling
  // is loading, not an error: holding the hero placeholder prevents an outdated
  // lift animation (e.g. yesterday's row) from flashing before today's lands.
  // It is held only so long: upkeep that has not finished in a few seconds,
  // or at all offline, reads as failed (`HOME_MAINTENANCE_PATIENCE_MS`), and
  // the stored plan is drawn rather than a grey card for as long as there
  // is no signal.
  const maintenanceReconciling =
    Boolean(programSessionPending) && !programMaintenanceFailed;
  /* A race week that could not be built leaves the runs unknown, not the
     lifts: today's lift and the week are drawn as the plan has them, with a
     line saying what is missing. On a day with no lift there is nothing
     true to say about today, since a run may be planned. */
  const raceWeekFailed = racePlanNeedsBuild && programMaintenanceFailed;
  const trainingUnavailable =
    !programLoading &&
    (!programState ||
      (firstWeekLifts && !workoutsLoading && workoutsFailed) ||
      (raceWeekFailed && !(session.lift && heroLead(session) === "lift")));
  /* The hero waits for what decides it: the programme, pending programme
     maintenance/rollover, a race plan's week being built, and the workouts
     (a new account's first-workout offer must not flash before the real
     count). */
  const heroPlaceholder =
    programLoading ||
    maintenanceReconciling ||
    raceWeekBuilding ||
    // Keep the run's place while the coordinator picks. Resume never waits.
    !!waitingForRun ||
    (runReturn.offer === "easy-run" &&
      runReturnSurface.pending &&
      !welcomeShown) ||
    (firstWeekLifts && workoutsLoading);
  // The kicker beside the date is the hero's, so it waits with it: "Your
  // first workout" is not said before the workouts say so.
  const headerKicker =
    !heroPlaceholder && !trainingUnavailable ? kicker : undefined;
  const showWeekStrip =
    !programLoading &&
    (!firstWeekLifts || (!workoutsLoading && !workoutsFailed)) &&
    !!programState &&
    !raceWeekBuilding;
  // The one line about the person at the head of the week card, on the days
  // there is one (`homeMoment.ts`).
  const { moment: homeMoment, waiting: momentWaiting } = useHomeMoment({
    ready: showWeekStrip,
    todayKey,
    uid: homeVisitUid,
    profile,
    programState,
    workouts,
    workoutsLoading,
    workoutsFailed,
    runs: savedRuns,
    runsLoading: savedRunsLoading,
  });
  const retryTraining = () => {
    retryProgram();
    if (workoutsFailed) refreshWorkouts?.();
  };
  useEffect(() => {
    if (!homeVisitSettled || homeVisitUid === null) return;
    markHomeVisited();
  }, [homeVisitSettled, homeVisitUid, markHomeVisited]);
  /* A first-week row opens its session as Home's card would: its Start,
     its Resume, or the plan when it can't start today (`firstWeekAction`).
     Home has no walk of its own (App1, whole-app grill Q27). */
  const openFirstWeekItem = (key: FirstWeekItemKey) => {
    closePeek();
    if (firstWeekState) {
      trackLifecycle("first_week_task_selected", {
        sport: setupSport(profile),
        task: key,
        firstWeekDay: firstWeekState.day,
      });
    }
    const action = firstWeekAction(key, session);
    trackHomeEvent("home_card_tapped", {
      card: key === "run" ? "first_week_run" : "first_week_workout",
      action: action.mode,
    });
    if (action.unlockRunSpeech) unlockSpeech();
    navigate(action.target);
  };
  /* EVERY day in the strip opens its detail card, today included.
     There is no special case for today, and the argument for one — that
     its peek would duplicate the session cards below — does not hold.
     The cards are usually already on screen when the strip is, so
     scrolling to them is a tap that visibly does nothing, the one
     outcome a control must never have. And the peek is not a duplicate:
     it also carries the day's nutrition row, its unclaimed extras and
     the Manage action, none of which the CTA cards show.

     This is also what makes DayPeekCard's `dateKey === todayKey` diary
     link reachable. That branch shipped with the row and, with today
     unreachable, no user could ever hit it. */
  /* DS3 retired the "Tap a day for details" hint with the legend it sat
     in: the day circles are buttons and read as ones. */
  const handleDayTap = useCallback(function (dk: string) {
    setPeekDate(function (p) {
      return p === dk ? null : dk;
    });
  }, []);
  const closePeek = useCallback(function () {
    setPeekDate(null);
  }, []);
  /* Today's session card and the week card under it, at the heights they
     last had on this day of the week: Home reads the programme again on
     every return, and their placeholders then are the size of what lands.
     By weekday, and kept on the phone, because a plan repeats by the week:
     the first open on a Tuesday holds last Tuesday's card, which is a
     session's on a session day and a rest day's on a rest day. */
  const weekday = parseLocalDate(todayKey).getDay();
  const { measure: measureHero, height: heroHeight } = useRememberedHeight(
    user?.uid ? `home-hero:${weekday}` : null,
    { keepFor: user?.uid }
  );
  const { measure: measureWeekCard, height: weekCardHeight } =
    useRememberedHeight(user?.uid ? `home-week:${weekday}` : null, {
      keepFor: user?.uid,
    });
  const { measure: measureWeekLine, height: weekLineHeight } =
    useRememberedHeight(user?.uid ? `home-week-line:${weekday}` : null, {
      keepFor: user?.uid,
    });
  const peekW = useMemo(
    function () {
      return peekDate ? getWorkoutsForDate(peekDate) : [];
    },
    [peekDate, getWorkoutsForDate]
  );
  // The day being managed, as the week lays it out: its Manage sheet acts
  // on the lift the day card names.
  const manageLift = useMemo(
    () => manageLiftOn(week.days.find((d) => d.date === manageDate) ?? null),
    [week, manageDate]
  );
  const peekT = useMemo(
    function () {
      return peekDate
        ? getDailyTotals(peekDate)
        : { calories: 0, protein: 0, carbs: 0, fat: 0, mealCount: 0 };
    },
    [peekDate, getDailyTotals]
  );
  /* The Home Screen and Lock Screen widgets (Wid1) draw what this page
     has just drawn: today's session, the week's segments and count, the
     streak, the day's food and water. Written once every source has
     loaded, and not while the training plan could not be read, so a
     widget never shows a half-loaded day; the last good snapshot stays
     and dims after a day (W8d). With no plan at all the widget says so. */
  const widgetTrainingReady =
    !programLoading &&
    !raceWeekBuilding &&
    !raceWeekFailed &&
    (!firstWeekLifts || (!workoutsLoading && !workoutsFailed)) &&
    !savedRunsLoading;
  // The week's segments, as the strip draws them, from the same layout.
  const widgetStrip = useMemo(
    () => weekStripDays(week, todayKey),
    [week, todayKey]
  );
  const widgetUid = user?.uid ?? null;
  // By value: the week's count and the drinks list are new objects on every
  // render, and the snapshot is rebuilt only when what it says changes.
  const { done: widgetWeekDone, of: widgetWeekOf } = weekSessionCount;
  const widgetDrinkIds = waterDrinks.map((drink) => drink.id).join(" ");
  // A read that failed is settled too: what it could not read is left out
  // of the snapshot rather than holding the rest back.
  const widgetWaterSettled = !waterLoading || !!waterSyncStatus;
  const widgetStreakSettled = !streakLoading || streakLoadFailed;
  const widgetFreeRunner =
    profile?.runMode === "freeform" &&
    runModeWithPlan(profile, programState) === "freeform" &&
    planKind.runs;
  const widgetInput = useMemo(
    () =>
      widgetUid &&
      profile &&
      widgetTrainingReady &&
      !mealsLoading &&
      widgetWaterSettled &&
      widgetStreakSettled
        ? {
            todayKey,
            uid: widgetUid,
            session,
            freeRunLine,
            planPosition: heroPositionLabel,
            strip: widgetStrip,
            week: { done: widgetWeekDone, of: widgetWeekOf },
            hasPlan: !!programState,
            freeRunner: widgetFreeRunner,
            raceGoal: profile.raceGoal,
            distanceUnit: resolveDistanceUnit(profile.preferredDistanceUnit),
            streak:
              streakLoading || streakLoadFailed
                ? null
                : {
                    days: streak,
                    pickUpDays: streakPickUp?.was,
                    best: longestStreak,
                    loggedToday: hasLoggedToday,
                  },
            // TodayEnergy's figures: no protein goal below the
            // essential-fat floor (Nutr3).
            food: mealsError
              ? null
              : {
                  eaten: todayIntake.calories,
                  target: effectiveTargets.finalTarget,
                  protein: todayIntake.protein,
                  proteinTarget: effectiveTargets.targetInfeasible
                    ? 0
                    : effectiveTargets.protein,
                },
            water: waterLoading
              ? null
              : {
                  ml: waterMl,
                  targetMl: waterTargetMl,
                  servingMl,
                  drinkIds: widgetDrinkIds ? widgetDrinkIds.split(" ") : [],
                },
          }
        : null,
    [
      widgetUid,
      profile,
      widgetTrainingReady,
      mealsLoading,
      widgetWaterSettled,
      widgetStreakSettled,
      waterLoading,
      streakLoading,
      todayKey,
      session,
      freeRunLine,
      heroPositionLabel,
      widgetStrip,
      widgetWeekDone,
      widgetWeekOf,
      programState,
      widgetFreeRunner,
      streakLoadFailed,
      streak,
      streakPickUp?.was,
      longestStreak,
      hasLoggedToday,
      mealsError,
      todayIntake.calories,
      todayIntake.protein,
      effectiveTargets.finalTarget,
      effectiveTargets.targetInfeasible,
      effectiveTargets.protein,
      waterMl,
      waterTargetMl,
      servingMl,
      widgetDrinkIds,
    ]
  );
  useHomeWidgetSnapshot(widgetInput);

  const refreshFreeRuns = freeRunRead.refresh;
  const refreshSteps = stepsData.refresh;
  const handlePullRefresh = useCallback(async () => {
    refreshWorkouts?.();
    retryWater?.();
    refreshClaimMap?.();
    refreshHomeData?.();
    if (freeRunHero) refreshFreeRuns?.();
    if (inActivationWindow) refreshLifetimeRuns?.();
    await Promise.allSettled([
      refreshMeals?.(),
      refreshProfile?.(),
      refreshSteps?.(),
    ]);
  }, [
    refreshWorkouts,
    refreshMeals,
    retryWater,
    refreshClaimMap,
    refreshHomeData,
    freeRunHero,
    refreshFreeRuns,
    inActivationWindow,
    refreshLifetimeRuns,
    refreshProfile,
    refreshSteps,
  ]);
  const {
    isRefreshing: pullRefreshing,
    pull,
    readyAt: pullReadyAt,
    bindProps: pullBindProps,
  } = usePullToRefresh({
    onRefresh: handlePullRefresh,
    minDisplayMs: 600,
  });

  if (!profile) return <HomeSkeleton />;

  const runReturnHero =
    runReturnEligible &&
    welcomeShown &&
    runReturn.offer === "easy-run" &&
    runReturn.daysAway !== null ? (
      <Suspense fallback={<PhotoHeroFrame photo={null} data-hero-pending="" />}>
        <RunReturnHero
          onClose={closeRunReturn}
          onEasyRun={(templateId) => {
            closePeek();
            navigate(
              heroRun && templateId === plannedReturnId
                ? heroRun.startTarget
                : `/run?template=${templateId}&${START_ON_ARRIVAL_PARAM}=1`
            );
          }}
          profile={profile}
          programState={programState}
          returnToStage={returnToStage}
          onStart={(run) => {
            closePeek();
            const params = new URLSearchParams({
              template: run.templateId,
              ...(run.scheduledRunId && {
                scheduledRunId: run.scheduledRunId,
              }),
              [START_ON_ARRIVAL_PARAM]: "1",
            });
            navigate(`/run?${params.toString()}`);
          }}
          todayKey={todayKey}
          firstName={
            (profile?.displayName || user?.displayName)?.trim().split(/\s+/)[0]
          }
          lastRunTemplateId={runReturn.lastRunTemplateId}
          planned={
            plannedReturnId && heroRun
              ? {
                  id: plannedReturnId,
                  name: heroRun.name,
                  dose: heroRun.dose,
                }
              : undefined
          }
          daysAway={runReturn.daysAway}
        />
      </Suspense>
    ) : null;

  /* Every hero is a photograph behind the header, and so is the frame that
     holds its place. A plan that could not be read, or a lifting day with
     no workout linked, opens on a notice instead. */
  const overPhoto =
    heroPlaceholder || (!trainingUnavailable && heroLead(session) !== null);

  return (
    <PageShell
      {...pullBindProps}
      overPhoto={overPhoto}
      /* The first session can be used before the diary arrives. Keep
         data-page-ready and the Home timing tied to their original pair
         of reads so measurements remain comparable. */
      data-launch-home={heroPlaceholder ? "pending" : "ready"}
      data-page-ready={!mealsLoading && !programLoading ? "" : undefined}
      /* DS4 call 2: no large title above the hero, which names the
         screen; the date is its kicker, with the plan's position or a new
         person's first session beside it (`heroKicker`). "Today" stays the
         page's h1 for a screen reader. The mark before the date signs the
         app's first page, small, and is where the launch animation sets
         its mark down. */
      eyebrow={
        <DotPair
          /* The mark and the date hold together, and each stays whole: at
             large text the row wraps the streak and avatar under it, or the
             week under the date, and never a word of the date alone. */
          first={
            <span className="inline-flex items-center gap-x-1.5 whitespace-nowrap">
              <BrandMark className="h-[22px] text-foreground" />
              <span className="font-bold text-foreground">
                {formatShortWeekdayDayMonth(today)}
              </span>
            </span>
          }
          second={
            headerKicker && <InlineNumerals>{headerKicker}</InlineNumerals>
          }
        />
      }
      title="Today"
      titleHidden
      actions={
        <>
          {/* The flame opens the streak's days (Mob1 call 4): a month of
              logged and covered days, and the way to the badges. */}
          <button
            type="button"
            onClick={() => setStreakOpen(true)}
            aria-haspopup="dialog"
            aria-label={
              streak > 0
                ? `${streak}-day streak, show the days`
                : streakPickUp
                  ? `${streakPickUp.was}-day streak, log today to keep it, show the days`
                  : "Streak history and badges"
            }
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <StreakFlame
              streak={streak}
              bounce={streakBounce}
              display={<m.span>{streakDisplay}</m.span>}
            />
          </button>
          {/* Settings opens from the user's own avatar (DS3): the photo when
              there is one, otherwise the initial on the chrome's neutral
              tint (DS10 call 1: purple means lifting). The
              accessible name stays "Settings" because that is what it
              opens. */}
          <Link
            to="/settings"
            aria-label="Settings"
            className="inline-flex items-center justify-center size-11 rounded-full motion-safe:active:scale-[0.97] transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          >
            <Avatar
              photoURL={profile.photoURL}
              displayName={profile.displayName || user?.displayName}
              size="md"
              fallbackBg="hsl(var(--foreground) / 0.1)"
              fallbackColor="hsl(var(--foreground))"
            />
          </Link>
        </>
      }
    >
      <PullToRefreshIndicator
        pull={pull}
        readyAt={pullReadyAt}
        refreshing={pullRefreshing}
      />
      {programController}
      {/* A store trial's last two days (Sub1 pin 12): when it ends and what
          it costs after, with the store's own page to manage it. It sells
          nothing, so it is not the page's Pro offer (`HomeProOffer`, at
          the foot): it stays here, seen before the charge. */}
      <TrialEndingStrip
        trial={profile.subscriptionTrial}
        activityNote={trialActivityNote}
      />
      {/* Streak count stays in the header. Recovery remains available through
          Food's date picker; native reminders are deferred in POST_LAUNCH.md. */}

      {/* Two panes where the screen has room for two (the iPhone Duo's
          inner display open on its side, DESIGN_DECISIONS §14aa): training
          on one side; anything to answer, food, water and weight on the
          other, the gap on the fold. One column on a phone, as before,
          and the same elements either way, so a fold re-flows them. */}
      <TwoPanes>
        <Pane>
          {/* DS4 Home: today's session as the hero, then the week under it,
          then food, water and weight, then how the week is going. The hero
          names the screen, so nothing above it carries a title; "This
          week" heads the summary at the foot.

          home-declutter 4a — sessions FIRST. Today's lift, run or rest is
          the page's primary action and leads. A group, so its name is
          one a screen reader can use: a name on a roleless div is not. */}
          <m.div
            role="group"
            aria-label="Today’s training"
            variants={pageItemVariant}
          >
            {heroPlaceholder ? (
              // The height the hero last had today, so what is under it does
              // not jump when the session lands. On the day's first visit
              // that is not known: a session day's is the guess, and a rest
              // day's hero, which is shorter, still moves the page once.
              <div style={heroHeight ? { height: heroHeight } : undefined}>
                <PhotoHeroFrame photo={null} data-hero-pending="" />
              </div>
            ) : trainingUnavailable ? (
              <Card tone="flat" className="space-y-3">
                <div className="space-y-1">
                  <SectionHeading>Training isn’t ready</SectionHeading>
                  <p className="text-sm text-muted-foreground">
                    {programState && raceWeekFailed
                      ? "Your runs for this week haven’t loaded."
                      : "Today’s training hasn’t loaded."}
                  </p>
                </div>
                <Button
                  variant="secondary"
                  fullWidth
                  loading={programRetrying}
                  onClick={retryTraining}
                >
                  Retry
                </Button>
              </Card>
            ) : (
              <TrackSectionView section="stacked_cta">
                <SectionErrorBoundary sectionName="quick-actions">
                  <div ref={measureHero}>
                    <StackedCTACards
                      session={session}
                      runReturnHero={runReturnHero}
                      liftReadiness={liftReadiness}
                      runReadiness={runReadiness}
                      offerEasier={homeMoment?.kind === "streak"}
                      unit={resolveDistanceUnit(profile?.preferredDistanceUnit)}
                      todayKey={todayKey}
                      liftUnit={resolveLiftUnit(profile?.liftingWeightUnit)}
                      smallPlates={programState?.settings?.smallPlates === true}
                      freeRunLine={freeRunLine}
                      lastSetsOf={lastSetsOf}
                      isPro={isPro}
                      longRunNotice={
                        (mondayOffer || longRunMoved) && (
                          <LongRunNotice
                            offer={mondayOffer}
                            moved={longRunMoved}
                            liftLine={mondayLift}
                            unit={resolveDistanceUnit(
                              profile?.preferredDistanceUnit
                            )}
                            onCarry={carryRunToMonday}
                            onUndo={undoCarriedRun}
                          />
                        )
                      }
                      navigate={function (p: string) {
                        closePeek();
                        navigate(p);
                      }}
                    />
                  </div>
                </SectionErrorBoundary>
              </TrackSectionView>
            )}
          </m.div>

          {raceWeekFailed && !trainingUnavailable && (
            <div
              role="status"
              className="flex items-center justify-between gap-3"
            >
              <p className="text-sm text-muted-foreground">
                Your runs for this week haven’t loaded.
              </p>
              <Button
                variant="secondary"
                className="shrink-0"
                loading={programRetrying}
                onClick={retryTraining}
              >
                Retry
              </Button>
            </div>
          )}

          {/* The week card's place while the programme is read, at the height
          it last had, or a plain week's before it has been drawn: without
          it the card arrived under the hero and pushed the food card down
          its whole height. */}
          {((heroPlaceholder && !showWeekStrip) || momentWaiting) && (
            <div
              aria-hidden="true"
              className="rounded-xl bg-muted motion-safe:animate-pulse"
              style={{ height: weekCardHeight ?? WEEK_CARD_HEIGHT }}
            />
          )}

          {/* The week folds into the hero (DS4 call 5): a card one step down
          from it, the week's sessions done and the next one over seven
          segments, each a day that opens its peek. */}
          {showWeekStrip && !momentWaiting && (
            <m.div variants={pageItemVariant} className="space-y-3">
              {/* WeekStrip + DayPeekCard render raw program/profile/claim data.
            Isolated in a SectionErrorBoundary so a data-shape bug here
            degrades to a single "couldn't load" card (and still logs via
            captureError) instead of taking the whole Home page into
            RouteErrorBoundary. */}
              <SectionErrorBoundary sectionName="week-strip">
                <div
                  ref={measureWeekCard}
                  className={cardClasses({
                    size: "compact",
                    tone: "flat",
                    padded: false,
                    className: "space-y-3 px-4 pt-4 pb-3.5",
                  })}
                >
                  {homeMoment && (
                    <HomeMomentRow
                      moment={homeMoment}
                      onOpenStreak={() => setStreakOpen(true)}
                    />
                  )}
                  <WeekSessions
                    brief={homeMoment !== null}
                    done={weekSessionCount.done}
                    of={weekSessionCount.of}
                    extra={weekSessionCount.extra}
                    counted={!workoutsLoading && !savedRunsLoading}
                    next={nextSession}
                    measure={measureWeekLine}
                    heldHeight={weekLineHeight}
                  />
                  <WeekStrip
                    todayKey={todayKey}
                    dayMap={weeklyDayMap}
                    week={week}
                    selectedDate={peekDate}
                    onDayTap={handleDayTap}
                  />
                  {/* What the count above is made of, and the way into the
                  Weekly Review while one waits (Trim1 call 1). Hidden when
                  neither renders anything so no orphan hairline divider sits
                  at the bottom of the week card. */}
                  <div className="empty:hidden flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-border pt-3">
                    {!homeMoment && (
                      <SectionErrorBoundary sectionName="week-summary">
                        <WeekSummary
                          counts={weekCounts}
                          runner={planKind.runs}
                          foodPending={mealsLoading && !mealsError}
                        />
                      </SectionErrorBoundary>
                    )}
                    {homeMoment?.kind !== "review" && (
                      <SectionErrorBoundary sectionName="weekly-review-entry">
                        <WeeklyReviewEntry />
                      </SectionErrorBoundary>
                    )}
                  </div>
                </div>
                <AnimatePresence>
                  {peekDate && (
                    <DayPeekCard
                      dateKey={peekDate}
                      todayKey={todayKey}
                      day={week.days.find((d) => d.date === peekDate) ?? null}
                      profile={profile}
                      programState={programState}
                      claimMap={claimMap}
                      extras={unclaimedByDate.get(peekDate) ?? []}
                      workouts={peekW}
                      dailyTotals={peekT}
                      sessionsLoading={workoutsLoading || savedRunsLoading}
                      rollingContexts={rollingContexts}
                      onClose={function () {
                        setPeekDate(null);
                      }}
                      onManage={function (dk) {
                        setManageDate(dk);
                      }}
                    />
                  )}
                </AnimatePresence>
              </SectionErrorBoundary>
            </m.div>
          )}

          {/* Run9's starter goal reached: a plain Done under today's session,
          with the next goal offered once (dismissed here or on Train). */}
          {starterDone && profile?.starterGoal?.startedOn && (
            <StarterDoneCard
              startedOn={profile.starterGoal.startedOn}
              navigate={navigate}
            />
          )}

          {/* A new account's first seven days, under today's session: the
          session is the day's action, this is what the week is for.
          Routed through the education lane so it doesn't stack with the
          explainer banners (#995). */}
          {holdsFirstWeek && firstWeekHeight && (
            <div
              data-first-week-held
              aria-hidden="true"
              style={{ height: firstWeekHeight }}
            >
              <Skeleton className="h-full rounded-xl" />
            </div>
          )}
          {welcomeCard.visible && firstWeekState && (
            <m.div ref={measureFirstWeek} variants={pageItemVariant}>
              <FirstWeekCard
                week={firstWeekState}
                onDismiss={dismissCoachMarks}
                onOpen={openFirstWeekItem}
              />
            </m.div>
          )}
        </Pane>
        <Pane>
          {newBadge && !badgeOpen && (
            <NewBadgeRow
              name={newBadge.name}
              onOpen={() => setBadgeOpen(true)}
            />
          )}

          {/* Runs from Apple Health (Run31): the offer for someone whose plan
          has running, the question naming what was found, or the run
          that arrived since the app was last open. Renders nothing for
          anyone else. */}
          <SectionErrorBoundary sectionName="health-runs">
            <HealthRunsRow runner={planKind.runs} />
          </SectionErrorBoundary>

          {/* The week before a yearly Pro plan renews: the year, opened on tap
          (App1 Q56). Renders nothing for anyone else. */}
          <SectionErrorBoundary sectionName="year-recap">
            <YearRecapRow />
          </SectionErrorBoundary>

          {/* The month just gone, for the first week of a month, and the year
          with it in January, for everyone. Nothing in the other weeks. */}
          <SectionErrorBoundary sectionName="training-recap">
            <TrainingRecapRow />
          </SectionErrorBoundary>

          {/* The iPhone's widgets, offered once from the third session in
          the lists Home already holds. */}
          <SectionErrorBoundary sectionName="widgets">
            <WidgetsRow
              sessions={
                workouts.filter(isFirstWeekWorkoutEligible).length +
                savedRuns.length
              }
            />
          </SectionErrorBoundary>

          {/* Email accounts verify after the plan; this asks, under today's
          session rather than above it. Renders nothing once verified. */}
          <SectionErrorBoundary sectionName="verify-email">
            <VerifyEmailBanner />
          </SectionErrorBoundary>

          <m.div variants={pageItemVariant}>
            <TrackSectionView section="today_energy">
              <SectionErrorBoundary sectionName="today-intake">
                <TodayEnergy
                  calories={todayIntake.calories}
                  protein={todayIntake.protein}
                  carbs={todayIntake.carbs}
                  fat={todayIntake.fat}
                  targets={effectiveTargets}
                  mealsLoading={mealsLoading}
                  mealsError={mealsError}
                  onRetryMeals={refreshMeals}
                  // Computed by useHomeData against the same protein target
                  // the macro figures show (HOME-TARGET-01).
                  postWorkoutNudge={postWorkoutNudge}
                />
              </SectionErrorBoundary>
            </TrackSectionView>
          </m.div>

          {/* Water and weight share a row; items-stretch keeps the pair
          equal-height. */}
          <m.div variants={pageItemVariant} className="@container">
            <div className="grid grid-cols-2 @max-[16em]:grid-cols-1 gap-3 items-stretch">
              <SectionErrorBoundary sectionName="water">
                <WaterCard
                  compact
                  day={waterDay}
                  ml={waterMl}
                  targetMl={waterTargetMl}
                  servingMl={servingMl}
                  syncStatus={waterSyncStatus}
                  onRetry={retryWater}
                  drinks={waterDrinks}
                  onRemoveDrink={removeWaterDrink}
                  onLog={function (deltaMl) {
                    closePeek();
                    return logWater(deltaMl);
                  }}
                />
              </SectionErrorBoundary>
              <SectionErrorBoundary sectionName="weight">
                <WeightTile
                  lastWeight={lastWeightInfo?.weight || null}
                  weightUnit={weightUnit}
                  onLogWeight={function () {
                    closePeek();
                    setShowWeightSheet(true);
                  }}
                  lastWeightDate={weightRelativeTime}
                  syncStatus={weightSyncStatus}
                  saveAnnouncement={weightAnnouncement}
                  loading={homeDataLoading}
                  hideNumber={profile?.hideWeightNumber}
                  weightTrend={weightTrend}
                  sparklinePoints={weightSparkline}
                  deltaKg={weightDeltaKg}
                  deltaPeriod={weightDeltaPeriod}
                />
              </SectionErrorBoundary>
            </div>
          </m.div>

          {/* The page's one Pro offer, after everything the person came to
          Home for (owner, 28 November 2026: one Pro prompt a screen, below
          the main content). Nothing while the trial-ended prompt is open,
          so the two never ask at once. */}
          <HomeProOffer
            trialDaysLeft={isInTrial ? trialDaysLeft : null}
            showStrip={showProStrip && !trialSurface.active}
            stripOffersTrial={proStripOffersTrial}
            stripTrialEligible={proStripTrialEligible}
            onSnoozeStrip={snoozeProStrip}
            onOpenProModal={function () {
              setShowProModal(true);
            }}
          />
        </Pane>
      </TwoPanes>

      <AnimatePresence>
        {streakOpen && user && (
          <Suspense fallback={null}>
            <StreakScreen
              onClose={() => setStreakOpen(false)}
              /* The badges are on the profile, above the medals (Trim1
                 call 3(c)). */
              badgesTo={badgeShelfPath(user.uid)}
            />
          </Suspense>
        )}
      </AnimatePresence>

      {/* Weight Log Bottom Sheet */}
      <AnimatePresence>
        {showWeightSheet && user && (
          <Suspense fallback={null}>
            <WeightLogSheet
              uid={user.uid}
              unit={weightUnit}
              lastLoggedDate={lastWeightInfo?.rawDate}
              previousKg={previousWeightInfo?.kg}
              previousLoggedDate={previousWeightInfo?.rawDate}
              initialKg={
                lastWeightInfo?.kg ??
                (lastWeightInfo?.weight && weightUnit !== "st"
                  ? weightUnit === "lbs"
                    ? lbToKg(Number(lastWeightInfo.weight))
                    : Number(lastWeightInfo.weight)
                  : undefined)
              }
              onClose={() => setShowWeightSheet(false)}
            />
          </Suspense>
        )}
      </AnimatePresence>

      {/* PR-1: per-day action sheet, opened by the peek's Manage
          CTA. Centralised dispatch of override / complete / skip
          for runs + skip for lifts — the three actions that were
          Week-tab-only pre-PR-1.

          Home2d-pin-1: wrapped in Suspense so the lazy()-imported
          chunk hydrates without blocking Home's first paint.
          fallback={null} because the drawer renders nothing while
          closed (open=false) — there's no visual real-estate to
          skeleton against, and the closed-state shape is identical
          to a nothing-rendered placeholder. */}
      <Suspense fallback={null}>
        <DayActionSheet
          open={manageDate !== null}
          onClose={function () {
            setManageDate(null);
          }}
          dateKey={manageDate}
          profile={profile}
          programState={programState}
          claimMap={claimMap}
          unclaimedByDate={unclaimedByDate}
          overrideRunDay={overrideRunDay}
          markManualComplete={markManualComplete}
          skipRunDay={skipRunDay}
          skipWorkoutDay={skipWorkoutDay}
          restoreRunDay={restoreRunDay}
          restoreWorkoutDay={restoreWorkoutDay}
          moveRunDay={moveRunDay}
          longRunOffer={longRunOffer}
          carryRunToMonday={carryRunToMonday}
          undoCarriedRun={undoCarriedRun}
          lift={manageLift}
          rollingContexts={rollingContexts}
        />
      </Suspense>

      <Suspense fallback={null}>
        {goalOffer && profile && user && (
          <GoalReachedSheet
            open={goalReachedSurface.active}
            offer={goalOffer}
            profile={profile}
            updateProfile={updateProfile}
            onResolved={() => {
              dismissGoalReached();
              goalReachedSurface.dismiss();
            }}
          />
        )}
      </Suspense>

      <Suspense fallback={null}>
        {deficitStopped && user && (
          <DeficitStoppedSheet
            open={deficitStoppedSurface.active}
            target={effectiveTargets.everydayTarget}
            manual={!!profile?.customCalorieTarget}
            onClose={() => {
              markDeficitStopSaid(user.uid);
              deficitStoppedSurface.dismiss();
            }}
          />
        )}
      </Suspense>

      <Suspense fallback={null}>
        {liftReturn.daysAway !== null && liftReturn.welcomeBack && (
          <LiftReturnSheet
            open={liftReturnSurface.active}
            onClose={() => {
              dismissLiftReturn();
              liftReturnSurface.dismiss();
            }}
            onEaseBack={async () => {
              if (!(await easeBackIn(liftReturn.easeBackShare))) {
                throw new Error("The plan wasn’t eased back");
              }
            }}
            daysAway={liftReturn.daysAway}
            easeBackFirst={liftReturn.easeBackFirst}
            easeBackShare={liftReturn.easeBackShare}
            legsLighter={
              programState ? raceHasLegsLighter(programState) : false
            }
          />
        )}
      </Suspense>

      <Suspense fallback={null}>
        {fellBehindPrompt && (
          <FellBehindSheet
            open={fellBehindSurface.active}
            onClose={() => {
              setFellBehindDismissedFor(fellBehindPrompt.weekKey);
              fellBehindSurface.dismiss();
              // The weekly check's sheet has just spoken to this absence;
              // the run return does not greet it a second time.
              if (runReturn.offer) dismissRunReturn();
            }}
            prompt={fellBehindPrompt}
            dismissFellBehindPrompt={dismissFellBehindPrompt}
            realignRacePlan={async () => {
              if (!(await realignAndSay()))
                throw new Error("The plan wasn’t realigned");
            }}
            onRaceMoved={(path) => {
              // "My race moved" — clear the flag and route to the dedicated
              // run-plan editor (Run-Split); retired the +7d auto-shift guess.
              // Left before the engine loaded, the flag stands until Monday.
              void dismissFellBehindPrompt().catch(() => {});
              navigate(path);
            }}
            raceModeActive={
              profile?.runMode === "race_prep" && !!profile.raceGoal
            }
            recentLayoff={recentLayoff}
            raceReach={raceReach}
            onRunEasy={runRaceEasy}
          />
        )}
      </Suspense>

      {/* Only decisions about a race plan still need the rebuild sheet. */}
      <Suspense fallback={null}>
        {runReturn.offer === "rebuild" && (
          <FellBehindSheet
            open={runReturnEligible && runReturnSurface.active}
            onClose={closeRunReturn}
            surface="run-return"
            // No weekly prompt to clear: "Not now" here changes nothing.
            dismissFellBehindPrompt={async () => APPLIED}
            realignRacePlan={async () => {
              // A rebuild that didn't land keeps the sheet open to try
              // again, as the weekly prompt's flag would stay set.
              if (!(await realignAndSay()))
                throw new Error("The plan wasn’t rebuilt");
            }}
            onRaceMoved={(path) => {
              closeRunReturn();
              navigate(path);
            }}
            raceModeActive
            // The offer is made from the detrained line, so this is the
            // layoff a rebuild plans from.
            recentLayoff="detrained"
            raceReach={raceReach}
            onRunEasy={runRaceEasy}
          />
        )}
        {raceCheck && profile?.raceGoal && (
          <FellBehindSheet
            open={raceCheckSurface.active}
            onClose={closeRaceCheck}
            surface="race-check"
            // No weekly prompt to clear: "Not now" settles this week's check.
            dismissFellBehindPrompt={async () => APPLIED}
            realignRacePlan={async () => {
              if (!(await realignAndSay()))
                throw new Error("The plan wasn’t realigned");
            }}
            onRaceMoved={(path) => {
              closeRaceCheck();
              navigate(path);
            }}
            raceModeActive
            recentLayoff="none"
            raceReach={raceReach}
            raceCheck={{
              ...raceCheck,
              distance: profile.raceGoal.distance,
              unit: resolveDistanceUnit(profile.preferredDistanceUnit),
            }}
          />
        )}
      </Suspense>

      <Suspense fallback={null}>
        <BadgeEarnedModal
          badge={badgeOpen ? newBadge : null}
          onDismiss={() => {
            dismissNewBadge();
            setBadgeOpen(false);
          }}
        />
      </Suspense>

      {/* Steps priming (surface B) — native only, at most once ever. Arbitrated
          through useSurface so it never stacks over FellBehind / Trial modals. */}
      <StepsPrimingModal
        open={stepsPrimingSurface.active}
        onConnect={stepsData.connect}
        onDismiss={function () {
          stepsPrimingSurface.dismiss();
          void stepsData.dismissPriming();
        }}
      />

      {/* Trial expired — one-time prompt. Home owns the surface slot and
          the one-time flag; the dialog is presentation only. Keep Pro lands
          on the offer page (the product, then the plans), tagged so the
          funnel can read this entry. */}
      <AnimatePresence>
        {trialSurface.active && (
          <TrialEndedDialog
            targetAdapted={targetHasAdapted(profile?.adaptiveCapState)}
            macrosShifted={trainingDayMacros(profile, programState) !== null}
            racePlan={racePlanAfterPro({
              runPlan: programState?.runPlan,
              raceDistance: profile?.raceGoal?.distance,
              freeWeekUsed: profile?.racePlanFreeWeekUsed === true,
              proEndedAt: proEndedAt(profile),
            })}
            onDismiss={function () {
              trialSurface.dismiss();
              updateProfile({ trialExpiryPromptShown: true });
            }}
            onKeep={function () {
              trialSurface.dismiss();
              updateProfile({ trialExpiryPromptShown: true });
              navigate("/upgrade?from=trial_end");
            }}
          />
        )}
      </AnimatePresence>

      {/* ProModal for trial/upgrade strip */}
      <AnimatePresence>
        {showProModal && (
          <Suspense fallback={null}>
            <ProModal
              onClose={function () {
                setShowProModal(false);
              }}
            />
          </Suspense>
        )}
      </AnimatePresence>
    </PageShell>
  );
}

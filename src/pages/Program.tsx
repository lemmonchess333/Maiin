import { getNutritionPhase } from "@/lib/nutritionPhase";
import { returnWeekOf } from "@/features/program/returnWeek";
import { useSessionsInFlight } from "@/hooks/useSessionsInFlight";
import {
  workoutInProgress,
  runInProgress,
  storedRunName,
  storedRunTemplate,
} from "@/lib/sessionsInFlight";
import InProgressStrip from "@/components/session/InProgressStrip";
import { useLocalDateKey } from "@/hooks/useLocalDateKey";
import { racePaceWorkFor } from "@/lib/racePace";
import { resolveDistanceUnit } from "@/lib/distanceUnits";
import {
  useState,
  useRef,
  useEffect,
  useCallback,
  useMemo,
  Suspense,
} from "react";
import { lazyRetry } from "@/lib/lazyRetry";
import { Link, useNavigate } from "react-router-dom";
import { usePageSearchParams } from "@/hooks/usePageSearchParams";
import { canStartNextWeek } from "@/features/program/programEngine";
import { useProgramEngine } from "@/features/program/useProgramEngine";
import { useLiftSession } from "@/features/program/useLiftSession";
import { lightLegsBeforeLine } from "@/features/program/beforeRace";
import { isRaceRestDay } from "@/features/program/raceRest";
import {
  lastRaceWas,
  legFreeLine,
  legsComingBack,
  weekAfterNextLine,
  weeksToNextRace,
} from "@/features/program/afterRace";
import { useAuth, type UserProfile, useUidForStorageKey } from "@/lib/auth";
import { useHeldBack } from "@/hooks/useHeldBack";
import { useWorkouts } from "@/hooks/useWorkouts";
import { useClaimMapForProgram } from "@/hooks/useClaimMapForProgram";
import { getWeeklyRunTarget } from "@/lib/scheduleUtils";
import { buildWeeksLeft } from "@/features/program/nearRace";
import { ADJUST_WEEK_PATH, liftsWait, runsAreOff } from "@/lib/runPause";
import { returnSpokenOf } from "@/lib/returnRunWhy";
import OpenDayCard from "@/components/program/OpenDayCard";
import RunPauseBanner from "@/components/program/RunPauseBanner";
import ProgrammeRunSection from "@/components/program/ProgrammeRunSection";
import ProgramOfflineBanner from "@/components/program/ProgramOfflineBanner";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { Collapse } from "@/components/ui/Collapse";
import { buttonClasses } from "@/components/ui/buttonClasses";
import LiftSessionView from "@/components/program/LiftSessionView";
import LiftSessionOverlays from "@/components/program/LiftSessionOverlays";
import ProgrammeWeekSelector from "@/components/program/ProgrammeWeekSelector";
import type { ProgrammeWeekSelectorCell } from "@/components/program/ProgrammeWeekSelector";
import UnifiedTrainWeekStrip from "@/components/program/UnifiedTrainWeekStrip";

const loadQuickStart = () =>
  import("@/components/program/TrainQuickStartSheet");
const TrainQuickStartSheet = lazyRetry(loadQuickStart);
import {
  dayFocusLabel,
  generatedDayType,
  liftDayNameIn,
  liftWeekDayNames,
} from "@/lib/liftDayLabel";
import { deloadDismissKey, levelSuggestionWaits } from "@/lib/programNotices";
import { isRunDayComplete } from "@/lib/scheduledRunCompletion";
import { useDismissOnce } from "@/hooks/useDismissOnce";
import TrainingBlockCard from "@/components/program/TrainingBlockCard";
import ExperienceSuggestionCard from "@/components/program/ExperienceSuggestionCard";
import { blockOfferBlockedByRace } from "@/features/program/represcribe";
import { liftWeekLabel, recoveryWeekCounter } from "@/lib/liftWeekLabel";
import WeekPhaseRow from "@/components/program/WeekPhaseRow";
import type { RaceDistance } from "@/features/program/programTypes";
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "@/lib/dateHelpers";
import { easyWeeksBanner } from "@/lib/easyWeeksAfterRace";
import { isRecoveryRunDay } from "@/lib/runSessionExplainer";
import { buildWeekPlanIcs, icsFile } from "@/lib/planCalendarIcs";
import { shareFile } from "@/lib/shareFile";
import {
  layOutWeek,
  type LayoutDay,
  type SessionUnderWay,
} from "@/lib/layOutWeek";
import { isScheduledRaceRunDay, RUN_TEMPLATES } from "@/lib/workoutTemplates";
import { runSessionName } from "@/lib/runSessionAbout";
import {
  CalendarPlus,
  Feather,
  HelpCircle,
  MoreHorizontal,
  FastForward,
  Plus,
  Play,
  ArrowRight,
  AlertTriangle,
} from "lucide-react";
import PageShell from "@/components/ui/PageShell";
import PullToRefreshIndicator from "@/components/ui/PullToRefreshIndicator";
import { usePullToRefresh } from "@/hooks/usePullToRefresh";
import { lighterWeekAllowed } from "@/features/program/weekPrescription";
import { haptic } from "@/lib/haptic";
import { toast } from "@/lib/toast";
import { resolveDayPagerDelta } from "@/lib/dayPagerSwipe";
import { useRunFitnessAutoDerive } from "@/hooks/useRunFitnessAutoDerive";
import { useRacePredictionCapture } from "@/hooks/useRacePredictionLog";
import { TrainSkeleton } from "@/components/LoadingSkeleton";
import { ErrorState } from "@/components/ui/ErrorState";
import { track as trackProgrammeEvent } from "@/lib/programmeAnalytics";
import TrackProgrammeSectionView from "@/components/program/TrackProgrammeSectionView";
import DeloadBanner from "@/components/program/DeloadBanner";
import { usePerformanceWeeks } from "@/hooks/usePerformance";
import { resolveRunPlan } from "@/lib/runPlanResolver";
import {
  lighterWeekOffer,
  lighterWeekOfferCanStand,
} from "@/lib/lighterWeekOffer";
import {
  keepLighterWeekOfferRecord,
  lighterWeekOfferToDraw,
  lighterWeekOfferToKeep,
  readLighterWeekOfferRecord,
  rememberedLighterWeekOffer,
} from "@/lib/lighterWeekOfferMemory";
import { runHeaderLine } from "@/lib/runHeaderLine";
import { keepTrainCard, rememberedTrainCard } from "@/lib/trainCardMemory";
import { rollingGoalOf } from "@/features/program/programMaintenance";
import { deloadRunSwapCount } from "@/lib/deloadChangeSummary";
import GuideHint from "@/components/guide/GuideHint";

/**
 * IMPORTANT:
 * React error #310 is very commonly caused by hook order mismatches when gated UI
 * flips between renders (e.g. subscription/features loading).
 *
 * Fix: split into a gate component + inner component (`ProgramInner`).
 */
export default function Program() {
  return <ProgramInner />;
}

/** How long Train keeps its placeholder for the sessions once it has the
 *  plan. They are on the phone too and usually a moment behind it; a week
 *  whose runs this phone has never read has to ask the server. */
const SESSIONS_PATIENCE_MS = 1000;

function ProgramInner() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = usePageSearchParams();
  const program = useProgramEngine();
  const {
    programState,
    prescription,
    loading,
    completeWorkoutDay,
    advanceToNextWeek,
    viewWeek,
    viewingHistoryIndex,
    viewedWorkouts,
    viewedWeekNumber,
    applyEaseWeek,
    revertEaseWeek,
    applyCrowdedWeek,
    revertCrowdedWeek,
    carryRunToMonday,
    overrideRunDay,
    undoCarriedRun,
    changeRunPause,
    skipRecoveryEarly,
    realignRacePlan,
    dismissFellBehindPrompt,
    setRaceEasy,
    repeatRunWeek,
    recentLayoff,
    recentRuns,
    applyDeloadWeek,
    revertDeloadWeek,
    startTrainingBlock,
    adoptLegacyTrainingBlock,
    releaseTrainingBlock,
    keepTrainingBlockFocus,
  } = program;
  const { profile, refreshProfile } = useAuth();
  const todayKey = useLocalDateKey();
  const inFlight = useSessionsInFlight(profile?.uid);
  useRunFitnessAutoDerive();
  useRacePredictionCapture(programState);

  const {
    weeks: perfWeeks,
    currentWeek: perfWeek,
    previousWeek: perfPreviousWeek,
    loading: perfLoading,
    failed: perfFailed,
    refresh: refreshPerformance,
  } = usePerformanceWeeks(3);

  const {
    workouts: recentWorkouts,
    loading: workoutsLoading,
    refresh: refreshWorkouts,
  } = useWorkouts();

  const claims = useClaimMapForProgram(programState, todayKey);

  /* The plan can be here before what has been done of it, and a finished
     day drawn from the plan alone says it is still to do. */
  const sessionsUnread = useHeldBack({
    waiting: !loading,
    ready: !workoutsLoading && !claims.loading,
    patienceMs: SESSIONS_PATIENCE_MS,
  });

  const handleApplyDeload = useCallback(async (): Promise<boolean> => {
    const ok = await applyDeloadWeek();
    if (!ok) {
      toast.error(
        "Couldn’t take a lighter week. Check your connection and try again."
      );
      return false;
    }
    toast.success("A lighter week: fewer sets, at the same weights", {
      duration: 8000,
      action: {
        label: "Undo",
        onClick: () => {
          void revertDeloadWeek().then((reverted) => {
            if (reverted) {
              trackProgrammeEvent("programme_deload_banner_action", {
                action: "undo",
              });
              toast.success("Back to the full plan this week");
            } else {
              toast.error("Couldn’t undo the lighter week.");
            }
          });
        },
      },
    });
    return true;
  }, [applyDeloadWeek, revertDeloadWeek]);

  const runsTarget = getWeeklyRunTarget(profile);

  // Deep-link URL parameters preserved across navigation (Home / Your plan / Run detail).
  const urlTab = searchParams.get("tab");
  const urlRday = (() => {
    const raw = searchParams.get("rday");
    return raw && /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : null;
  })();
  const urlDay = (() => {
    const raw = searchParams.get("day");
    if (raw == null) return null;
    const n = Number.parseInt(raw, 10);
    return Number.isInteger(n) && n >= 0 ? n : null;
  })();

  // Unified selection state for the current week (date-pinned via layOutWeek)
  // plus optional overflow lift index from `week.stillToDo` and history index.
  const [chosenDate, setChosenDate] = useState<string | null>(urlRday);
  const [chosenOverflowLift, setChosenOverflowLift] = useState<number | null>(
    null
  );
  const [historyDayIndex, setHistoryDayIndex] = useState<number>(urlDay ?? 0);
  const [direction, setDirection] = useState(0);

  // Pin a just-completed lift in view for the rest of its day even before the
  // saved workout document arrives from Firestore (`Program.newDay.test.tsx`).
  const [pinnedCompleted, setPinnedCompleted] = useState<{
    day: string;
    index: number;
  } | null>(null);
  const prevCompletedMaskRef = useRef<{
    week: number;
    mask: boolean[];
  } | null>(null);

  // UI state
  const [orderHelpRequest, setOrderHelpRequest] = useState(0);
  const [showOverflow, setShowOverflow] = useState(false);
  const [quickStartOpen, setQuickStartOpen] = useState(false);
  const [quickStartMounted, setQuickStartMounted] = useState(false);
  const openQuickStart = useCallback(() => {
    setQuickStartMounted(true);
    setQuickStartOpen(true);
  }, []);
  const [advancing, setAdvancing] = useState(false);

  const session = useLiftSession({
    programState,
    inFlight,
    linkedDay: urlDay,
    viewingHistory: viewingHistoryIndex !== null,
    savedWorkouts: recentWorkouts,
    savedRuns: claims.runs,
    runClaims: claims.evidenceReady ? claims.claimMap : undefined,
  });
  const { todayIndex } = session;

  const touchStartRef = useRef({ x: 0, y: 0 });
  const [reorderMode, setReorderMode] = useState(false);

  const noticeWeekKey = `w${
    viewingHistoryIndex !== null
      ? (viewedWeekNumber ?? 1)
      : (programState?.weekNumber ?? 1)
  }`;
  const deloadNotice = useDismissOnce(deloadDismissKey(noticeWeekKey));
  const storageUid = useUidForStorageKey();
  const [offerMemory, setOfferMemory] = useState(() => ({
    uid: storageUid,
    record: readLighterWeekOfferRecord(storageUid),
  }));
  if (offerMemory.uid !== storageUid) {
    setOfferMemory({
      uid: storageUid,
      record: readLighterWeekOfferRecord(storageUid),
    });
  }

  const [ignoreUrlDeepLink, setIgnoreUrlDeepLink] = useState(false);

  // Track day/week rollovers at render time to clear stale manual picks and
  // finished-lift pins when a new calendar day or programme week arrives.
  const currentRolloverKey = programState
    ? viewingHistoryIndex !== null
      ? `h${viewingHistoryIndex}`
      : `w${programState.weekNumber}|${todayKey}`
    : "";
  const [lastRolloverKey, setLastRolloverKey] = useState(currentRolloverKey);
  if (currentRolloverKey && currentRolloverKey !== lastRolloverKey) {
    const wasInitialized = lastRolloverKey !== "";
    setLastRolloverKey(currentRolloverKey);
    if (wasInitialized) {
      setChosenDate(null);
      setChosenOverflowLift(null);
      setPinnedCompleted(null);
      setIgnoreUrlDeepLink(true);
      setHistoryDayIndex(todayIndex >= 0 ? todayIndex : 0);
    }
  }

  // Canonical 7-day hybrid week layout shared with Home and the iOS widget.
  const currentWeekKey = useMemo(
    () => localWeekKey(parseLocalDate(todayKey)),
    [todayKey]
  );
  const inProgressSessions = useMemo<SessionUnderWay[]>(() => {
    const list: SessionUnderWay[] = [];
    if (session.resumable) {
      list.push({ sport: "lift", index: session.resumable.dayIndex });
    } else if (session.workoutInFlight) {
      list.push({ sport: "lift", index: null });
    }
    if (inFlight.run) {
      list.push({
        sport: "run",
        runDayId: inFlight.run.config.planMetadata?.scheduledRunId ?? null,
      });
    }
    return list;
  }, [session.resumable, session.workoutInFlight, inFlight.run]);

  const weekLayout = useMemo(
    () =>
      layOutWeek({
        weekKey: currentWeekKey,
        today: todayKey,
        profile,
        programState,
        workouts: recentWorkouts,
        runs: claims.runs,
        claimMap: claims.claimMap,
        inProgress: inProgressSessions,
      }),
    [
      currentWeekKey,
      todayKey,
      profile,
      programState,
      recentWorkouts,
      claims.runs,
      claims.claimMap,
      inProgressSessions,
    ]
  );

  // Detect a workout transitioning from incomplete → completed on the current
  // day so Train keeps the finished session in view for the rest of today.
  useEffect(() => {
    if (!programState || viewingHistoryIndex !== null) return;
    const mask = programState.workouts.map((w) => Boolean(w.completed));
    const prev = prevCompletedMaskRef.current;
    if (prev && prev.week === programState.weekNumber) {
      const justFinished = mask.findIndex((done, i) => done && !prev.mask[i]);
      if (justFinished >= 0) {
        setPinnedCompleted({ day: todayKey, index: justFinished });
      }
    }
    prevCompletedMaskRef.current = { week: programState.weekNumber, mask };
  }, [programState, viewingHistoryIndex, todayKey]);

  const selectDate = useCallback(
    (dateKey: string) => {
      setChosenDate(dateKey);
      setChosenOverflowLift(null);
      setPinnedCompleted(null);
      setReorderMode(false);
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.set("rday", dateKey);
          next.delete("day");
          return next;
        },
        { replace: true }
      );
      window.scrollTo(0, 0);
    },
    [setSearchParams]
  );

  const selectOverflowLift = useCallback(
    (liftIndex: number) => {
      setChosenOverflowLift(liftIndex);
      setPinnedCompleted(null);
      setReorderMode(false);
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.set("day", String(liftIndex));
          next.delete("rday");
          return next;
        },
        { replace: true }
      );
      window.scrollTo(0, 0);
    },
    [setSearchParams]
  );

  // Read-only pull-to-refresh across Train. Disabled while reorderMode is
  // active so dragging exercises vertically never competes with pull-to-refresh.
  const runSectionRefreshRef = useRef<(() => void) | null>(null);
  const handlePullRefresh = useCallback(async () => {
    refreshWorkouts?.();
    refreshPerformance?.();
    claims.refresh?.();
    runSectionRefreshRef.current?.();
    await Promise.allSettled([refreshProfile?.()]);
  }, [refreshWorkouts, refreshPerformance, claims, refreshProfile]);

  const {
    isRefreshing: pullRefreshing,
    pull,
    readyAt: pullReadyAt,
    bindProps: pullBindProps,
  } = usePullToRefresh({
    onRefresh: handlePullRefresh,
    minDisplayMs: 600,
    enabled: !reorderMode,
  });

  if (loading || sessionsUnread) {
    return <TrainLoading profile={profile} todayKey={todayKey} />;
  }

  if (!programState || !prescription) {
    return (
      <ErrorState
        pageTitle
        title="Couldn’t load your programme"
        description="Something went wrong fetching your training plan. Check your connection and try again."
        retry={{ label: "Retry", onClick: () => window.location.reload() }}
      />
    );
  }

  // ── Computed values ──
  const isViewingHistory = viewingHistoryIndex !== null;
  const displayWorkouts = isViewingHistory
    ? (viewedWorkouts ?? [])
    : programState.workouts;
  const displayWeekNumber = isViewingHistory
    ? (viewedWeekNumber ?? 1)
    : programState.weekNumber;
  const liftDayCount = displayWorkouts.length;
  const allComplete =
    liftDayCount > 0 && displayWorkouts.every((d) => d.completed || d.skipped);
  const canStartNext = canStartNextWeek(programState);
  const history = programState.weekHistory ?? [];
  const viewedWeekLighter =
    isViewingHistory && history[viewingHistoryIndex]?.lighter === true;
  const weekDayNames = liftWeekDayNames(displayWorkouts.map((w) => w.dayName));

  const resolvedRunPlan = resolveRunPlan(profile, programState, todayKey);
  const runMode = profile?.runMode ?? "freeform";
  const rollingGoal = rollingGoalOf(programState, profile);
  const hasStructuredRuns =
    runMode !== "freeform" ||
    Boolean(rollingGoal) ||
    (programState.runDays?.length ?? 0) > 0;
  const showUnifiedWeekStrip =
    !isViewingHistory && (liftDayCount > 0 || hasStructuredRuns);

  // Resolve the active calendar day (and optional overflow lift) from user pick,
  // deep link (?rday, ?day, ?tab=run), or today's default.
  const dateHoldingLift = (liftIndex: number): string | null => {
    const found = weekLayout.days.find((d) =>
      d.sessions.some(
        (s) => s.sport === "lift" && s.plan && s.index === liftIndex
      )
    );
    return found?.date ?? null;
  };

  const defaultRunDate = (): string => {
    const todayDay = weekLayout.days.find((d) => d.date === todayKey);
    if (todayDay && todayDay.lanes.run !== "none") return todayDay.date;
    const nextRunDay = weekLayout.days.find(
      (d) =>
        d.date >= todayKey &&
        d.sessions.some(
          (s) =>
            s.sport === "run" &&
            s.plan &&
            (s.state === "today" ||
              s.state === "planned" ||
              s.state === "in-progress")
        )
    );
    return nextRunDay?.date ?? todayKey;
  };

  const effectiveUrlDay = ignoreUrlDeepLink ? null : urlDay;
  const effectiveUrlRday = ignoreUrlDeepLink ? null : urlRday;

  const defaultUnifiedDate = (): string => {
    if (
      effectiveUrlRday &&
      weekLayout.days.some((d) => d.date === effectiveUrlRday)
    ) {
      return effectiveUrlRday;
    }
    if (urlTab === "run") {
      return defaultRunDate();
    }
    if (effectiveUrlDay !== null && liftDayCount > 0) {
      const clamped = Math.min(effectiveUrlDay, liftDayCount - 1);
      const liftDate = dateHoldingLift(clamped);
      if (liftDate) return liftDate;
    }
    const todayDay = weekLayout.days.find((d) => d.date === todayKey);
    if (
      todayDay &&
      (todayDay.lanes.lift !== "none" || todayDay.lanes.run !== "none")
    ) {
      return todayDay.date;
    }
    if (weekLayout.nextSession?.date) {
      return weekLayout.nextSession.date;
    }
    return todayDay?.date ?? weekLayout.days[0]?.date ?? todayKey;
  };

  const activeOverflowLift = (() => {
    if (isViewingHistory || chosenDate !== null) return null;
    if (chosenOverflowLift !== null && chosenOverflowLift < liftDayCount) {
      return chosenOverflowLift;
    }
    if (
      chosenDate === null &&
      effectiveUrlRday === null &&
      urlTab !== "run" &&
      effectiveUrlDay !== null &&
      liftDayCount > 0
    ) {
      const clamped = Math.min(effectiveUrlDay, liftDayCount - 1);
      if (!dateHoldingLift(clamped)) return clamped;
    }
    return null;
  })();

  const selectedDate =
    chosenDate && weekLayout.days.some((d) => d.date === chosenDate)
      ? chosenDate
      : defaultUnifiedDate();
  const selectedLayoutDay: LayoutDay | undefined = weekLayout.days.find(
    (d) => d.date === selectedDate
  );

  // Determine which lift index (if any) belongs to the currently selected view.
  const activePinnedLift =
    !isViewingHistory &&
    pinnedCompleted &&
    pinnedCompleted.day === todayKey &&
    chosenDate === null &&
    chosenOverflowLift === null &&
    pinnedCompleted.index < liftDayCount
      ? pinnedCompleted.index
      : null;

  const dayPlanLift = selectedLayoutDay?.sessions.find(
    (s): s is Extract<LayoutDay["sessions"][number], { sport: "lift" }> =>
      s.sport === "lift" && s.plan && s.index !== null
  );
  const dayPlanRun = selectedLayoutDay?.sessions.find(
    (s): s is Extract<LayoutDay["sessions"][number], { sport: "run" }> =>
      s.sport === "run" && s.plan
  );

  const historyIdx =
    liftDayCount > 0 ? Math.min(historyDayIndex, liftDayCount - 1) : 0;

  const activeLiftIndex: number | null = isViewingHistory
    ? liftDayCount > 0
      ? historyIdx
      : null
    : activeOverflowLift !== null
      ? activeOverflowLift
      : activePinnedLift !== null
        ? activePinnedLift
        : (dayPlanLift?.index ?? null);

  const hasLiftOnView = activeLiftIndex !== null && liftDayCount > 0;
  const hasRunOnView =
    !isViewingHistory && activeOverflowLift === null && Boolean(dayPlanRun);
  const isDoubleDay = hasLiftOnView && hasRunOnView;
  const isRestDay =
    !isViewingHistory &&
    showUnifiedWeekStrip &&
    !hasLiftOnView &&
    !hasRunOnView;
  const runFirstToday =
    isDoubleDay && (urlTab === "run" || weekLayout.runFirst);
  const liftFinishedOnView =
    activeLiftIndex !== null &&
    Boolean(
      displayWorkouts[activeLiftIndex]?.completed ||
      displayWorkouts[activeLiftIndex]?.skipped
    );
  const runFinishedOnView =
    dayPlanRun?.state === "done" || dayPlanRun?.state === "skipped";
  // Hybrid double day: keep one full-size hero with a primary Start CTA and
  // step the second session down to a compact card + secondary button, unless
  // the leading session is already finished and the second is now up next.
  const liftSecondaryOnDoubleDay =
    isDoubleDay && runFirstToday && (!runFinishedOnView || liftFinishedOnView);
  const runSecondaryOnDoubleDay =
    isDoubleDay && !runFirstToday && (!liftFinishedOnView || runFinishedOnView);

  // Historical lift selector cells (past weeks are lift-only archived snapshots).
  const historySelectorCells: ProgrammeWeekSelectorCell[] = isViewingHistory
    ? displayWorkouts.map((w, i) => ({
        key: String(i),
        center: String(i + 1),
        bottomLabel: generatedDayType(w.dayName)
          ? weekDayNames[i]
          : dayFocusLabel(w.dayName),
        status: w.completed ? "completed" : w.skipped ? "skipped" : "upcoming",
        isToday: false,
      }))
    : [];

  // In-progress banners
  const { workoutInFlight, resumable } = session;
  const liftStrip =
    workoutInFlight &&
    workoutInProgress(workoutInFlight, (dayIndex) =>
      liftDayNameIn(
        programState.workouts.map((w) => w.dayName),
        dayIndex,
        programState.workouts[dayIndex].dayName
      )
    );
  const liftStripOnCard =
    resumable !== null &&
    !isViewingHistory &&
    activeLiftIndex === resumable.dayIndex;
  const runStrip = inFlight.run
    ? runInProgress(
        inFlight.run,
        storedRunName(
          inFlight.run.config,
          racePaceWorkFor(
            storedRunTemplate(inFlight.run.config),
            profile,
            programState.runPlan
          ),
          resolveDistanceUnit(profile?.preferredDistanceUnit)
        )
      )
    : null;

  const blockAnchorIds = [
    ...new Set(
      (programState?.workouts ?? [])
        .flatMap((w) => w.exercises)
        .filter((ex) => ex.isAccessory === false)
        .map((ex) => ex.exerciseId)
    ),
  ].slice(0, 3);

  // Lighter week offer decision (unified once across lifting + running)
  const offerPlan = {
    lighterWeekAllowed: !!programState && lighterWeekAllowed(programState),
    currentWeek: programState?.runPlan?.currentWeek,
    totalWeeks: programState?.runPlan?.totalWeeks,
    distance: resolvedRunPlan.raceGoal?.distance as RaceDistance | undefined,
  };
  const lighterOffer = lighterWeekOffer({
    week: perfWeek,
    previous: perfPreviousWeek,
    before:
      perfWeeks.length >= 3 && perfWeeks.at(-2) === perfPreviousWeek
        ? perfWeeks.at(-3)
        : null,
    plan: {
      lifts: programState?.workouts?.length ?? 0,
      runs: programState?.runDays?.length ?? 0,
    },
    ...offerPlan,
  });
  const offerUnread = perfLoading || perfFailed;
  const rememberedOffer = rememberedLighterWeekOffer(
    offerMemory.record,
    noticeWeekKey
  );
  const shownOffer = lighterWeekOfferToDraw({
    unread: offerUnread,
    offer: lighterOffer,
    remembered: rememberedOffer,
    dismissed: deloadNotice.dismissed,
    canStand: lighterWeekOfferCanStand(offerPlan),
  });
  const showDeloadSuggest = shownOffer !== null;
  const offerToKeep = isViewingHistory
    ? undefined
    : lighterWeekOfferToKeep({
        unread: offerUnread,
        offer: lighterOffer,
        dismissed: deloadNotice.dismissed,
        week: noticeWeekKey,
      });
  const deloadAdvice =
    showDeloadSuggest &&
    programState.currentPhase !== "deload" &&
    !deloadNotice.dismissed;

  const programRunHeaderLine = runHeaderLine({
    runMode,
    raceGoal: resolvedRunPlan.raceGoal,
    currentWeek: programState?.runPlan?.currentWeek,
    totalWeeks: programState?.runPlan?.totalWeeks,
    phase: programState?.runPlan?.phase,
    recoveryEndDate: programState?.runPlan?.recoveryEndDate,
    todayKey,
    leadInWeek:
      programState?.runPlan?.leadInWeek === currentWeekKey
        ? programState.runPlan.leadInWeek
        : null,
    starterStage:
      programState?.runPlan?.mode === "starter"
        ? programState.runPlan.stage
        : null,
    rollingGoal,
  });

  const handleAdvanceWeek = async () => {
    setAdvancing(true);
    try {
      await advanceToNextWeek();
      haptic("success");
    } catch {
      haptic("error");
      toast.error("Couldn’t start next week. Try again.");
    } finally {
      setAdvancing(false);
    }
  };

  // Historical lift week navigation
  const canGoBack = history.length > 0;
  const canGoForward = isViewingHistory;
  const goBack = () => {
    setReorderMode(false);
    if (isViewingHistory) {
      const newIdx = (viewingHistoryIndex ?? 0) - 1;
      viewWeek(newIdx >= 0 ? newIdx : null);
    } else if (history.length > 0) {
      viewWeek(history.length - 1);
    }
  };
  const goForward = () => {
    if (!isViewingHistory) return;
    setReorderMode(false);
    const vi = viewingHistoryIndex ?? 0;
    if (vi < history.length - 1) viewWeek(vi + 1);
    else viewWeek(null);
  };

  // Swipe left/right across the 7-day unified strip (or archived week sessions)
  const selectedDayIdx = Math.max(
    0,
    weekLayout.days.findIndex((d) => d.date === selectedDate)
  );
  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartRef.current = {
      x: e.touches[0].clientX,
      y: e.touches[0].clientY,
    };
  };
  const handleTouchEnd = (e: React.TouchEvent) => {
    let el = e.target as HTMLElement | null;
    while (el && el !== e.currentTarget) {
      if (el.dataset.swipeCard) return;
      el = el.parentElement;
    }
    const dx = e.changedTouches[0].clientX - touchStartRef.current.x;
    const dy = e.changedTouches[0].clientY - touchStartRef.current.y;
    if (isViewingHistory) {
      const delta = resolveDayPagerDelta(
        dx,
        dy,
        historyIdx,
        displayWorkouts.length
      );
      if (delta !== 0) {
        haptic("select");
        setDirection(delta);
        setHistoryDayIndex(historyIdx + delta);
      }
      return;
    }
    const delta = resolveDayPagerDelta(
      dx,
      dy,
      selectedDayIdx,
      weekLayout.days.length
    );
    if (delta !== 0) {
      const nextDay = weekLayout.days[selectedDayIdx + delta];
      if (nextDay) {
        haptic("select");
        setDirection(delta);
        selectDate(nextDay.date);
      }
    }
  };

  // Single unified header subtitle (never repeated 3x!)
  const liftWeekText =
    liftWeekLabel(
      isViewingHistory
        ? {
            weekNumber: displayWeekNumber,
            primaryGoal: programState.primaryGoal,
            currentPhase: viewedWeekLighter ? "deload" : "progression",
            archived: true,
          }
        : programState,
      todayKey,
      profile?.experience
    ) ?? `Week ${displayWeekNumber}`;

  const unifiedSubtitle = (() => {
    if (isViewingHistory) {
      const daysText =
        liftDayCount === 1
          ? "1\u00a0day a\u00a0week"
          : `${liftDayCount}\u00a0days a\u00a0week`;
      return (
        <WeekPhaseRow
          weekNumber={displayWeekNumber}
          label={liftWeekText}
          suffix={` · ${daysText}`}
          onPrevWeek={goBack}
          onNextWeek={goForward}
          canGoPrev={canGoBack}
          canGoNext={canGoForward}
        />
      );
    }
    if (liftDayCount === 0) {
      return programRunHeaderLine;
    }
    const parts: string[] = [];
    if (
      runMode === "race_prep" &&
      resolvedRunPlan.raceGoal &&
      programState.runPlan?.currentWeek != null &&
      programState.runPlan?.totalWeeks != null
    ) {
      // Prefer liftWeekLabel's canonical phase naming (Base, Build, Lighter
      // week, Taper, Race, Recovery) so Train's header stays in step with the
      // race block and lift week banners instead of dropping Base/Build.
      const liftParts = liftWeekText.split(" · ");
      const liftPhase =
        liftParts.length >= 2 ? liftParts[liftParts.length - 1] : null;
      const isCanonicalRacePhase =
        liftPhase === "Base" ||
        liftPhase === "Build" ||
        liftPhase === "Taper" ||
        liftPhase === "Race" ||
        liftPhase === "Recovery" ||
        liftPhase === "Building back" ||
        liftPhase === "Lighter week";
      // A recovery has its own counter. Falling back to the race block's
      // week here would put Train a whole block out of step with Home.
      if (isCanonicalRacePhase || recoveryWeekCounter(programState, todayKey)) {
        parts.push(liftWeekText);
      } else {
        parts.push(
          `Week ${programState.runPlan.currentWeek + 1} of ${programState.runPlan.totalWeeks}`
        );
        const racePhaseWord =
          programState.raceWeek === "taper"
            ? "Taper"
            : programState.raceWeek === "race"
              ? "Race"
              : programState.raceWeek === "after" &&
                  lastRaceWas(programState) !== "not-run"
                ? "Recovery"
                : programState.currentPhase === "deload"
                  ? "Lighter week"
                  : null;
        if (racePhaseWord) {
          parts.push(racePhaseWord);
        }
      }
      parts.push(
        resolvedRunPlan.raceGoal.eventName ||
          programRunHeaderLine.split(" · ")[1] ||
          "Race prep"
      );
    } else {
      parts.push(liftWeekText);
      if (hasStructuredRuns && runsTarget > 0) {
        parts.push(
          `${liftDayCount} ${liftDayCount === 1 ? "lift" : "lifts"} · ${runsTarget} ${runsTarget === 1 ? "run" : "runs"}`
        );
      } else {
        parts.push(
          liftDayCount === 1
            ? "1\u00a0day a\u00a0week"
            : `${liftDayCount}\u00a0days a\u00a0week`
        );
      }
    }
    const labelText = parts.join(" · ");
    if (canGoBack) {
      return (
        <WeekPhaseRow
          weekNumber={displayWeekNumber}
          label={labelText}
          onPrevWeek={goBack}
          onNextWeek={goForward}
          canGoPrev={canGoBack}
          canGoNext={canGoForward}
        />
      );
    }
    return labelText;
  })();

  // Preserve incoming query params when opening Your plan so Back restores exact state.
  const yourPlanSearch = searchParams.toString();
  const yourPlanState = {
    returnTo: yourPlanSearch ? `/program?${yourPlanSearch}` : "/program",
  };

  // Concise run label helper for UnifiedTrainWeekStrip accessible names
  const distanceUnit = resolveDistanceUnit(profile?.preferredDistanceUnit);
  const runLabelForDay = (day: LayoutDay): string | null => {
    const plannedRun = day.sessions.find(
      (s): s is Extract<LayoutDay["sessions"][number], { sport: "run" }> =>
        s.sport === "run" && s.plan
    );
    if (!plannedRun?.runDay) return null;
    const tplId =
      plannedRun.runDay.userOverride ?? plannedRun.runDay.templateId;
    const tpl = tplId ? RUN_TEMPLATES.find((t) => t.id === tplId) : undefined;
    if (!tpl) return null;
    const rp = racePaceWorkFor(tpl, profile, programState.runPlan);
    return runSessionName(tpl, rp, distanceUnit);
  };

  const runPause = programState.runPlan?.pause;

  // Sticky compact CTA in the scrolled PageShell header bar so users inspecting
  // exercises below the fold can start/resume without scrolling back up.
  const compactAction = (() => {
    if (isViewingHistory) return null;
    if (hasLiftOnView && activeLiftIndex !== null) {
      const selectedLift = displayWorkouts[activeLiftIndex];
      if (!selectedLift || selectedLift.completed || selectedLift.skipped) {
        return null;
      }
      if (liftStripOnCard && resumable && liftStrip) {
        const allDoneSets =
          typeof liftStrip.totalSets === "number" &&
          liftStrip.totalSets > 0 &&
          typeof liftStrip.sets === "number" &&
          liftStrip.sets >= liftStrip.totalSets;
        return (
          <Button
            variant="primary"
            size="sm"
            onClick={() => {
              haptic();
              session.resume(resumable);
            }}
            leftIcon={
              allDoneSets ? (
                <ArrowRight className="size-3.5" />
              ) : (
                <Play className="size-3.5 fill-current" />
              )
            }
            className="rounded-full px-3.5 text-xs font-bold shadow-sm"
          >
            {allDoneSets ? "Finish" : "Resume"}
          </Button>
        );
      }
      // D2: with an illness the lifts wait, here as on the card below.
      if (activeLiftIndex === todayIndex && !liftsWait(runPause)) {
        return (
          <Button
            variant="primary"
            size="sm"
            onClick={() => {
              haptic("light");
              session.start(activeLiftIndex);
            }}
            leftIcon={<Play className="size-3.5 fill-current" />}
            className="rounded-full px-3.5 text-xs font-bold shadow-sm"
          >
            Start
          </Button>
        );
      }
    }
    return null;
  })();

  // A runner's week whose runs are off has no taper or lighter week to speak
  // of: its banner asked for short, easy runs in race week.
  const noWeekToEase = liftDayCount === 0 && runsAreOff(runPause);
  const nextMonday = localDateString(
    addLocalDays(parseLocalDate(localWeekKey(parseLocalDate(todayKey))), 7)
  );
  // A run-only plan's week after a marathon is told once, by the run
  // section's own banner (`easyWeeksBanner`).
  const easyWeeksShown =
    easyWeeksBanner(programState.runPlan, todayKey) !== null;
  // Race week's card says why there is no lifting before the race: once the
  // race is run it has nothing left to say.
  const raceRun =
    programState.raceWeek === "race" &&
    (programState.runDays ?? []).some(
      (runDay) =>
        isScheduledRaceRunDay(runDay) &&
        !!runDay.id &&
        isRunDayComplete(runDay.id, claims.claimMap)
    );
  const deloadBannerNode =
    raceRun ||
    (liftDayCount === 0 &&
      easyWeeksShown &&
      programState.raceWeek === "after") ? null : (
      <TrackProgrammeSectionView section="deload_banner">
        <DeloadBanner
          visible={showDeloadSuggest && !noWeekToEase}
          drawnBefore={rememberedOffer !== null}
          reason={shownOffer?.reason}
          dismissed={deloadNotice.dismissed}
          onDismiss={deloadNotice.dismiss}
          weekKey={`w${displayWeekNumber}`}
          deloadActive={programState.currentPhase === "deload" && !noWeekToEase}
          runsEased={deloadRunSwapCount(programState)}
          raceWeek={programState.raceWeek}
          lastRace={lastRaceWas(programState)}
          legFree={
            lightLegsBeforeLine(programState) ?? legFreeLine(programState)
          }
          nextWeek={weekAfterNextLine(programState)}
          legsBack={programState.workouts.some(legsComingBack)}
          nextRaceIn={weeksToNextRace(programState)}
          raceRest={isRaceRestDay(programState.runPlan, todayKey)}
          runsStayEasy={
            !runsAreOff(runPause) &&
            isRecoveryRunDay(programState.runPlan, nextMonday)
          }
          returning={
            returnWeekOf(
              returnSpokenOf(programState.runPlan),
              localWeekKey(parseLocalDate(todayKey))
            )?.hard === 0
          }
          // With the race's taper next there is no building left to do.
          buildsAgain={
            profile?.runMode !== "race_prep" ||
            !profile.raceGoal ||
            (buildWeeksLeft(profile.raceGoal, todayKey) ?? 1) > 0
          }
          sport={liftDayCount === 0 ? "run" : "lift"}
          onApply={handleApplyDeload}
        />
      </TrackProgrammeSectionView>
    );

  // Whether ProgrammeRunSection should mount: on any day with a scheduled run,
  // when opened via an explicit `?tab=run` deep link (even for a freeform
  // lifter), on any day for a run-only user, on a Rest day when a structured
  // run plan (Race / Rolling / Starter) provides context below the rest card,
  // or while in post-race recovery so the recovery banner stays visible on
  // lift days during a run-free recovery week, the next race booked or not.
  const explicitRunDeepLink =
    urlTab === "run" && chosenDate === null && chosenOverflowLift === null;
  /** The runs are off and the day holds nothing else: said over its one rest
   *  card, which stood twice with the reason between them. */
  const pausedOnRest =
    isRestDay &&
    !!selectedLayoutDay &&
    !isViewingHistory &&
    runsAreOff(runPause)
      ? runPause!
      : null;
  /** The page says it over the day's own card: the rest card, or a lift that
   *  waits too (`LiftSessionView`). The run section then says it no second
   *  time, and draws no card of its own for a day with no run. */
  const pauseSaidAbove =
    pausedOnRest !== null ||
    (hasLiftOnView &&
      !isViewingHistory &&
      !liftSecondaryOnDoubleDay &&
      liftsWait(runPause));
  const shouldMountRunSection =
    !isViewingHistory &&
    Boolean(profile) &&
    (hasRunOnView ||
      explicitRunDeepLink ||
      liftDayCount === 0 ||
      (isRestDay && hasStructuredRuns) ||
      resolvedRunPlan.inRecovery ||
      easyWeeksShown);

  // The day Train opens on by itself, whose card its placeholder is the
  // height of next time: not a past week, a day picked or one linked to.
  const opensHere =
    !isViewingHistory &&
    chosenDate === null &&
    chosenOverflowLift === null &&
    effectiveUrlDay === null &&
    effectiveUrlRday === null &&
    urlTab === null;

  const canExportWeek = (profile?.weekSchedule?.length ?? 0) > 0;
  const canTakeLighterWeek =
    liftDayCount > 0 && !isViewingHistory && lighterWeekAllowed(programState);
  const hasMenu = canExportWeek || canTakeLighterWeek || liftDayCount > 1;

  return (
    <PageShell
      {...pullBindProps}
      title="Train"
      banner={<ProgramOfflineBanner />}
      subtitle={unifiedSubtitle}
      subtitleBelow
      compactAction={compactAction}
      actions={
        <>
          <IconButton
            variant="ghost"
            // Fetched as the finger lands, so the sheet rises on the tap.
            onPointerDown={() => void loadQuickStart().catch(() => {})}
            onClick={() => {
              haptic("light");
              openQuickStart();
            }}
            aria-label="Quick start"
            aria-haspopup="dialog"
            aria-expanded={quickStartOpen}
            icon={<Plus className="size-5" />}
          />
          <Link
            to="/program/plan"
            state={yourPlanState}
            className={buttonClasses({ variant: "ghost" })}
          >
            Your plan
          </Link>
          {hasLiftOnView && reorderMode && (
            <Button
              variant="ghost"
              onClick={() => setReorderMode(false)}
              className="px-3 text-xs font-semibold text-foreground"
            >
              Done
            </Button>
          )}
          {hasMenu && (
            <IconButton
              variant="ghost"
              onClick={() => setShowOverflow(true)}
              aria-label="More options"
              aria-haspopup="dialog"
              aria-expanded={showOverflow}
              icon={<MoreHorizontal className="size-5" />}
              // px, as the 44px target is: in rem it grew with the text and
              // left the screen at double size.
              className="-mr-[12px]"
            />
          )}
        </>
      }
    >
      <PullToRefreshIndicator
        pull={pull}
        readyAt={pullReadyAt}
        refreshing={pullRefreshing}
      />
      <LighterWeekOfferKeeper uid={storageUid} keep={offerToKeep} />
      {opensHere && (
        <TrainCardKeeper
          uid={storageUid}
          todayKey={todayKey}
          card={hasLiftOnView && !liftSecondaryOnDoubleDay ? "short" : "tall"}
        />
      )}

      {/* ── Unified 7-day hybrid week strip (replaces Lift | Run switcher) ── */}
      {showUnifiedWeekStrip && (
        <TrackProgrammeSectionView section="day_stepper">
          <div data-guide-anchor="train-order">
            <UnifiedTrainWeekStrip
              week={weekLayout}
              selectedDate={activeOverflowLift !== null ? null : selectedDate}
              selectedStillToDoIndex={activeOverflowLift}
              onSelectDate={(dateKey) => {
                const nextIdx = weekLayout.days.findIndex(
                  (d) => d.date === dateKey
                );
                if (nextIdx >= 0 && nextIdx !== selectedDayIdx) {
                  setDirection(nextIdx > selectedDayIdx ? 1 : -1);
                }
                selectDate(dateKey);
              }}
              onSelectStillToDo={selectOverflowLift}
              liftDayNames={weekDayNames}
              runLabelForDay={runLabelForDay}
            />
          </div>
          <Collapse open={!!liftStrip && !liftStripOnCard} className="pt-3">
            {() =>
              liftStrip && (
                <InProgressStrip
                  session={liftStrip}
                  onResume={() =>
                    resumable
                      ? session.resume(resumable)
                      : navigate(liftStrip.resumeTarget)
                  }
                />
              )
            }
          </Collapse>
          {runStrip && (
            <div className="pt-3">
              <InProgressStrip
                session={runStrip}
                onResume={() => navigate(runStrip.resumeTarget)}
              />
            </div>
          )}
        </TrackProgrammeSectionView>
      )}

      {/* ── Historical lift week strip (read-only archive view) ── */}
      {isViewingHistory && historySelectorCells.length > 0 && (
        <ProgrammeWeekSelector
          sport="lift"
          ariaLabel="Lift sessions"
          cells={historySelectorCells}
          selectedKey={String(historyIdx)}
          onSelect={(key) => {
            const next = Number(key);
            setDirection(next > historyIdx ? 1 : -1);
            setHistoryDayIndex(next);
          }}
        />
      )}

      <GuideHint
        key={orderHelpRequest}
        requested={orderHelpRequest > 0}
        id="train-order"
        placement="bottom"
        when={
          liftDayCount > 1 &&
          !isViewingHistory &&
          !session.sessionOpen &&
          !showOverflow &&
          !quickStartOpen
        }
      />

      {/* ── Advance Week (all lifts done, current week, never race week) ── */}
      {canStartNext && !isViewingHistory && liftDayCount > 0 && (
        <div className="pt-2 pb-1">
          <Button
            fullWidth
            onClick={handleAdvanceWeek}
            disabled={advancing}
            leftIcon={<FastForward className="size-4" />}
          >
            {advancing ? "Starting…" : "Start next week"}
          </Button>
        </div>
      )}

      {/* ── Hybrid clash note on double days with heavy legs + hard run ── */}
      {isDoubleDay && selectedLayoutDay?.clash && (
        <div className="flex items-start gap-2.5 rounded-xl bg-muted px-3.5 py-2.5 text-xs text-foreground">
          <AlertTriangle
            className="mt-0.5 size-4 shrink-0 text-warning-strong"
            aria-hidden="true"
          />
          <p className="leading-snug">
            Heavy legs and a hard run fall on the same day. Separate them by a
            few hours, or move the run in{" "}
            <Link
              to="/program/plan"
              state={yourPlanState}
              className="font-semibold underline underline-offset-2"
            >
              Your plan
            </Link>
            .
          </p>
        </div>
      )}

      {/* ── Run-first ordering on hybrid double days when runner-led ── */}
      {runFirstToday && shouldMountRunSection && profile && (
        <ProgrammeRunSection
          profile={profile}
          programState={programState}
          runsTarget={runsTarget}
          applyEaseWeek={applyEaseWeek}
          revertEaseWeek={revertEaseWeek}
          applyCrowdedWeek={applyCrowdedWeek}
          revertCrowdedWeek={revertCrowdedWeek}
          carryRunToMonday={carryRunToMonday}
          overrideRunDay={overrideRunDay}
          undoCarriedRun={undoCarriedRun}
          changeRunPause={changeRunPause}
          skipRecoveryEarly={skipRecoveryEarly}
          realignRacePlan={realignRacePlan}
          dismissFellBehindPrompt={dismissFellBehindPrompt}
          setRaceEasy={setRaceEasy}
          repeatRunWeek={repeatRunWeek}
          recentLayoff={recentLayoff}
          recentRuns={recentRuns}
          refreshRef={runSectionRefreshRef}
          controlledDateKey={selectedDate}
          unifiedMode
          pauseSaidAbove={pauseSaidAbove}
        />
      )}

      {/* ── Selected day's Lift session ── */}
      {hasLiftOnView && activeLiftIndex !== null && (
        <TrackProgrammeSectionView section="session_card">
          <LiftSessionView
            programState={programState}
            program={program}
            session={session}
            dayIndex={activeLiftIndex}
            workouts={displayWorkouts}
            weekNumber={displayWeekNumber}
            viewingHistory={isViewingHistory}
            recentWorkouts={recentWorkouts}
            reorderMode={reorderMode}
            direction={direction}
            weekAdvice={deloadAdvice}
            secondarySession={liftSecondaryOnDoubleDay}
            onStartReorder={
              !isViewingHistory ? () => setReorderMode(true) : undefined
            }
            onSkipped={(nextUp) => {
              const targetDate = dateHoldingLift(nextUp);
              if (targetDate) selectDate(targetDate);
              else selectOverflowLift(nextUp);
            }}
            pagerProps={{
              "data-swipe-pager": true,
              "data-swipe-at-start": isViewingHistory
                ? historyIdx <= 0
                : selectedDayIdx <= 0,
              "data-swipe-at-end": isViewingHistory
                ? historyIdx >= displayWorkouts.length - 1
                : selectedDayIdx >= weekLayout.days.length - 1,
              onTouchStart: handleTouchStart,
              onTouchEnd: handleTouchEnd,
            }}
            between={
              <>
                {deloadBannerNode}
                <ExperienceSuggestionCard
                  suppressed={levelSuggestionWaits({
                    weekNotice: deloadAdvice,
                    raceWeek: programState.raceWeek,
                    inRecovery: resolvedRunPlan.inRecovery,
                  })}
                  workouts={programState?.workouts}
                  context={{
                    weekNumber: programState?.weekNumber,
                    nutritionGoal: getNutritionPhase(profile),
                  }}
                />
              </>
            }
            after={
              profile?.uid &&
              programState && (
                <TrainingBlockCard
                  uid={profile.uid}
                  block={programState.trainingBlock}
                  currentFocus={programState.primaryGoal ?? "general"}
                  experience={profile?.experience}
                  liftDaysPerWeek={programState.workouts.length}
                  mainCompoundIds={blockAnchorIds}
                  trainingWhy={profile?.trainingWhy?.trim() ?? ""}
                  hasTrained={recentWorkouts.length > 0}
                  raceTaperActive={blockOfferBlockedByRace({
                    runMode: profile?.runMode,
                    raceDistance: profile?.raceGoal?.distance,
                    raceTargetDate: profile?.raceGoal?.targetDate,
                    today: todayKey,
                  })}
                  onStart={startTrainingBlock}
                  onAdoptLegacy={adoptLegacyTrainingBlock}
                  onRelease={releaseTrainingBlock}
                  onKeepFocus={keepTrainingBlockFocus}
                  hideRunningRow
                  hideCreateRow
                />
              )
            }
          />
        </TrackProgrammeSectionView>
      )}

      {/* ── A day with nothing of the plan on it: rest, or what was done ── */}
      {isRestDay && selectedLayoutDay && (
        <div
          className="space-y-3"
          data-swipe-pager
          data-swipe-at-start={selectedDayIdx <= 0}
          data-swipe-at-end={selectedDayIdx >= weekLayout.days.length - 1}
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
        >
          {pausedOnRest && (
            <RunPauseBanner
              pause={pausedOnRest}
              today={todayKey}
              onAsk={() => navigate(ADJUST_WEEK_PATH)}
            />
          )}
          <OpenDayCard
            day={selectedLayoutDay}
            workouts={recentWorkouts}
            runs={claims.runs}
            nextLift={
              liftDayCount > 0 && todayIndex >= 0 && !allComplete
                ? {
                    name: weekDayNames[todayIndex],
                    onOpen: () => {
                      const nextDate = dateHoldingLift(todayIndex);
                      if (nextDate) selectDate(nextDate);
                      else selectOverflowLift(todayIndex);
                    },
                  }
                : null
            }
            onQuickStart={openQuickStart}
            runsOff={runsAreOff(programState.runPlan?.pause)}
          />
          {!shouldMountRunSection && deloadBannerNode}
        </div>
      )}

      {/* ── Run session / Race plan / Rolling / Starter section ── */}
      {!runFirstToday && shouldMountRunSection && profile && (
        <ProgrammeRunSection
          profile={profile}
          programState={programState}
          runsTarget={runsTarget}
          applyEaseWeek={applyEaseWeek}
          revertEaseWeek={revertEaseWeek}
          applyCrowdedWeek={applyCrowdedWeek}
          revertCrowdedWeek={revertCrowdedWeek}
          carryRunToMonday={carryRunToMonday}
          overrideRunDay={overrideRunDay}
          undoCarriedRun={undoCarriedRun}
          changeRunPause={changeRunPause}
          skipRecoveryEarly={skipRecoveryEarly}
          realignRacePlan={realignRacePlan}
          dismissFellBehindPrompt={dismissFellBehindPrompt}
          setRaceEasy={setRaceEasy}
          repeatRunWeek={repeatRunWeek}
          recentLayoff={recentLayoff}
          recentRuns={recentRuns}
          refreshRef={runSectionRefreshRef}
          controlledDateKey={selectedDate}
          unifiedMode
          secondarySession={
            runSecondaryOnDoubleDay || (hasLiftOnView && !hasRunOnView)
          }
          hideNonRunDayCard={
            (hasLiftOnView || isRestDay) &&
            (!explicitRunDeepLink || pauseSaidAbove)
          }
          pauseSaidAbove={pauseSaidAbove}
          lighterWeekNotice={!hasLiftOnView ? deloadBannerNode : null}
          lighterWeekOffered={deloadAdvice}
        />
      )}

      {/* The time chooser and the active lift workout overlay */}
      <LiftSessionOverlays
        session={session}
        programState={programState}
        completeWorkoutDay={completeWorkoutDay}
        firstWorkout={!workoutsLoading && recentWorkouts.length === 0}
      />

      {/* Header `+` Quick Start sheet (Empty workout, Free run, Circuit, Saved routines, Cross-training) */}
      {quickStartMounted && (
        <Suspense fallback={null}>
          <TrainQuickStartSheet
            open={quickStartOpen}
            onOpenChange={setQuickStartOpen}
            weightKg={profile?.weightKg ?? null}
            todayKey={todayKey}
          />
        </Suspense>
      )}

      {/* What this week can do that no other place offers. The plan's own
          settings are on Your plan, beside this button, and a session's
          order is in the session's menu: listed here too, one job had two
          names. */}
      <BottomSheet
        open={showOverflow}
        onOpenChange={(open) => {
          if (!open) setShowOverflow(false);
        }}
        title="This week"
        maxHeight="max-h-[82dvh]"
      >
        <div className="overflow-y-auto px-3 pt-1 pb-4 space-y-1">
          {canTakeLighterWeek && (
            <Button
              variant="ghost"
              fullWidth
              onClick={() => {
                setShowOverflow(false);
                void handleApplyDeload();
              }}
              className="min-h-11 justify-start gap-3 rounded-xl px-3 py-3 text-left font-normal hover:bg-muted"
            >
              <Feather
                className="size-5 shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
              <span className="flex-1 min-w-0">
                <span className="block text-sm font-medium text-foreground">
                  Take a lighter week
                </span>
                <span className="block text-xs text-muted-foreground">
                  Fewer sets this week, at the same weights
                </span>
              </span>
            </Button>
          )}
          {liftDayCount > 1 && (
            <Button
              variant="ghost"
              fullWidth
              onClick={() => {
                setShowOverflow(false);
                setOrderHelpRequest((request) => request + 1);
              }}
              className="min-h-11 justify-start gap-3 rounded-xl px-3 py-3 text-left font-normal hover:bg-muted"
            >
              <HelpCircle
                className="size-5 shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
              <span className="flex-1 min-w-0">
                <span className="block text-sm font-medium text-foreground">
                  How workout order works
                </span>
                <span className="block text-xs text-muted-foreground">
                  Why your split follows a rotation
                </span>
              </span>
            </Button>
          )}
          {canExportWeek && (
            <Button
              variant="ghost"
              fullWidth
              onClick={async () => {
                setShowOverflow(false);
                haptic();
                const ics = buildWeekPlanIcs({
                  schedule: profile?.weekSchedule ?? [],
                  workouts: programState?.workouts ?? [],
                  nextWorkoutOverride:
                    programState?.nextWorkoutOverride ?? null,
                  runDays:
                    profile?.runMode === "freeform"
                      ? []
                      : (programState?.runDays ?? undefined),
                  raceGoal:
                    profile?.runMode === "race_prep"
                      ? (profile?.raceGoal ?? null)
                      : null,
                  todayKey,
                  referenceDate: parseLocalDate(todayKey),
                });
                const file = icsFile(ics, `tropos-week-${todayKey}.ics`);
                const outcome = await shareFile(file);
                if (outcome === "shared" || outcome === "downloaded") {
                  toast.success("Week exported to calendar");
                } else if (outcome === "failed") {
                  toast.error("Couldn’t export calendar. Try again.");
                }
              }}
              className="min-h-11 justify-start gap-3 rounded-xl px-3 py-3 text-left font-normal hover:bg-muted"
            >
              <CalendarPlus
                className="size-5 shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
              <span className="flex-1 min-w-0">
                <span className="block text-sm font-medium text-foreground">
                  Export week to calendar
                </span>
                <span className="block text-xs text-muted-foreground">
                  Save this week’s sessions as an .ics file
                </span>
              </span>
            </Button>
          )}
        </div>
      </BottomSheet>
    </PageShell>
  );
}

/**
 * Keeps the phone's copy of the lighter-week offer in step with what
 * Train drew (`lighterWeekOfferMemory`): a record to store, null to
 * forget it, undefined to leave it. Draws nothing.
 */
function LighterWeekOfferKeeper({
  uid,
  keep,
}: {
  uid: string;
  keep: string | null | undefined;
}) {
  useEffect(() => {
    keepLighterWeekOfferRecord(uid, keep);
  }, [uid, keep]);
  return null;
}

const weekdayOf = (dateKey: string) => parseLocalDate(dateKey).getDay();

/** Train's placeholder, its card as tall as the one this weekday opened on
 *  last time. */
function TrainLoading({
  profile,
  todayKey,
}: {
  profile: UserProfile | null;
  todayKey: string;
}) {
  const card = rememberedTrainCard(profile, weekdayOf(todayKey));
  return <TrainSkeleton tallCard={card === "tall"} />;
}

/** Keeps which card Train opened on, for its placeholder the next time. */
function TrainCardKeeper({
  uid,
  todayKey,
  card,
}: {
  uid: string;
  todayKey: string;
  card: "short" | "tall";
}) {
  useEffect(() => {
    keepTrainCard(uid, weekdayOf(todayKey), card);
  }, [uid, todayKey, card]);
  return null;
}

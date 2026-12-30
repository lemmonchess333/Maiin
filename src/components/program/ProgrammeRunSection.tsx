import { easyWeeksIn } from "@/features/program/recoveryRace";
import { nameWithOffer } from "@/lib/offeredTrial";
import OfferedTrialButton from "@/components/run/OfferedTrialButton";
import NonRaceGoalProgress from "@/components/run/NonRaceGoalProgress";
import { firstHardBack, returnWeekOf } from "@/features/program/returnWeek";
import {
  easingWeekName,
  easyWeekRestLine,
  easyWeeksBanner,
} from "@/lib/easyWeeksAfterRace";
import {
  FIRST_HARD_BACK_LINE,
  isTimedLongRun,
  returnRunWhy,
  returnSpokenOf,
} from "@/lib/returnRunWhy";
import { weekDone } from "@/lib/trainingWeek";
import { plannedIntervalPaceSPerKm, withPlannedRest } from "@/lib/intervalRest";
import {
  isRunCoachingEligible,
  runEvidenceDate,
} from "@/lib/runExecutionEvidence";
import { useLocalDateKey } from "@/hooks/useLocalDateKey";
import { useDayMoment } from "@/hooks/useDayMoment";
import { useMotionSafe } from "@/hooks/useMotionSafe";
import { m } from "framer-motion";
import { DURATION_FAST, EASE_OUT } from "@/lib/motion";
import RunPlanPurpose from "@/components/run/RunPlanPurpose";
/**
 * Programme Run tab — hybrid training cockpit.
 *
 * Navigation cleanup (2026-05-31): the Run tab is now driven by a single
 * date-pinned ProgrammeWeekSelector (shared with the Lift tab) that controls
 * a selected-day command card: Start run for today's planned run, View run
 * for another day's (+ secondary Start free run), or "Rest day" / "Lift
 * day" + Start free run, all on the same SessionCommandCard. This replaced the global "next planned run" SessionCommandCard
 * (which ignored the selected day) and the in-tab HybridWeekRail. The
 * RaceCockpitCard (race progress) renders BELOW the command card. Freeform
 * keeps its "Start a run" hero with no selector ("start whenever" — no
 * scheduled runs). Locked model (Run9a): freeform substrate + optional
 * race-goal overlay — no structured mode, no mode chips. The banner stack +
 * race-today / race-recent / recovery / fell-behind hero states stay as
 * top overlays, unchanged. Active plan editing deep-links to
 * /settings/run-plan (the focused run-plan editor; originally
 * /settings/training per Run8 PR1a, superseded by the Set1.2 nested
 * Settings IA). See ADR-0002 (dual scheduling
 * ontology), CLAUDE.md → "Training plan primitives", and
 * src/lib/runProgrammeViewModel.ts.
 *
 * Historical context (pre-cockpit) follows.
 *
 * PR-4 + PR-B: Programme Run tab — operational hero + inline mode
 * picker, configuration wizard as escape hatch.
 *
 * PR-4 inverted the hierarchy so the operational content (Start
 * CTA, race progress, this-week's-runs) sits in hero position
 * and configuration moved to the footer. PR-B then restored the
 * three-segment mode chip row (Freeform / Structured / Race Prep)
 * — but wired safely to a composing handler that runs
 * `updateProfile` AND `refreshRunSchedule` atomically (PR-0d's
 * direct-write bug is not reintroduced). The chip row sits
 * directly under the section header and above per-mode hero
 * content. The footer "Change plan ›" link deep-links to the focused
 * run-plan editor at /settings/run-plan (Pgm4 → Set1.2).
 *
 * Mode-change semantics by target:
 *
 *   freeform   → updateProfile({ runMode }) + refreshRunSchedule
 *                (early-returns internally, idempotent)
 *   structured → updateProfile({ runMode, runTargetWriteFields })
 *                with default target=3 when current target is 0
 *                + refreshRunSchedule which regenerates runDays
 *                via scheduleStructuredWeekV2
 *   race_prep  → DEFERRED: chip tap reveals the inline race-goal
 *                form (PR-B3). Writes happen on form save via
 *                handleSaveRaceGoal — same composing pattern.
 *
 * raceGoal preservation on mode exit: silent preserve (Phase A R1
 * audit confirmed every read of `profile.raceGoal` / `runPlan.raceGoal`
 * is gated by `runMode === "race_prep"`, so a preserved goal cannot
 * leak into another mode's UI). On race_prep → structured → race_prep
 * the form prefills from the preserved goal.
 *
 * What stays from PR-0d / PR-1 / PR-4:
 *   - A run's own page (`/program/run/:date`, TrainWk1 call 2) keeps
 *     manual-complete / skip-run / template swap / move; the card's ⋯
 *     opens it.
 *   - Race-elapsed + compressed-plan banners + race progress
 *     card + this-week's-runs per-day list — unchanged.
 *   - Footer "Change plan ›" deep-links to /settings/run-plan
 *     (the focused run-plan editor).
 */

import {
  Suspense,
  useState,
  useMemo,
  useRef,
  useCallback,
  useEffect,
  type ReactNode,
  type RefObject,
} from "react";
import { lazyRetry } from "@/lib/lazyRetry";
import {
  summarizeCrossTrainingRange,
  useCrossTrainingSessions,
} from "@/lib/crossTraining";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { restPhoto, runPhoto } from "@/lib/homePhotos";
import { runPoseFor, runPoseUrl } from "@/lib/runPoses";
import RunFormSheet from "@/components/run/RunFormSheet";
import FreeRunRecent from "@/components/run/FreeRunRecent";
import { readString, writeString } from "@/lib/localStore";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  ArrowRight,
  Check,
  Play,
  ChevronRight,
  Lock,
  MoreHorizontal,
  Timer,
  X,
} from "lucide-react";
import { BikeIcon, RaceIcon, RunIcon } from "@/components/icons/TroposIcons";

const CrossTrainingSheet = lazyRetry(
  () => import("@/components/run/CrossTrainingSheet")
);
const RaceStrategySheet = lazyRetry(
  () => import("@/components/run/RaceStrategySheet")
);
import { differenceInCalendarDays, format } from "date-fns";
import { toast } from "@/lib/toast";
import { logger } from "@/lib/logger";
import { sessionPaceDisplay } from "@/lib/runLabels";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import {
  getScheduledRunStatus,
  isScheduledRunStartable,
  skippedRunLabel,
} from "@/lib/scheduledRunStatus";
import { isRunDayComplete } from "@/lib/scheduledRunCompletion";
import { resolveRunPlan } from "@/lib/runPlanResolver";
import { getRunHeroState } from "@/lib/runHeroState";
import { getFreeformCadence } from "@/lib/freeformCadence";
import { resolveRunContextualPrompt } from "@/lib/runContextualPrompt";
import { realignResultMessage } from "@/lib/realignCopy";
import type {
  PauseOutcome,
  ProgramOutcome,
  RealignOutcome,
} from "@/features/program/programOutcome";
import { useRunningStats } from "@/hooks/useRunningStats";
import { useClaimMapForProgram } from "@/hooks/useClaimMapForProgram";
import { haptic } from "@/lib/haptic";
import { unlockSpeech } from "@/lib/speechUnlock";
import { resolveDayPagerDelta } from "@/lib/dayPagerSwipe";
import {
  prescriptivePaceTableFromFitness,
  easyRunAdvice,
  resolveSessionPaces,
  raceDistanceKeyFromKm,
} from "@/lib/runPaces";
import { planRunDaysLine } from "@/lib/planRunDaysLine";
import { runDoseLine } from "@/lib/runDose";
import { longRunPaceSPerKm } from "@/lib/sizingPace";
import { targetHeartRateItems } from "@/lib/hrZones";
import { profileMaxHr } from "@/lib/maxHeartRate";
import { keepsEasyFirst } from "@/features/program/crowdedRunWeeks";
import {
  takenBack,
  type RunPauseChange,
} from "@/features/program/runPauseChange";
import { ADJUST_WEEK_PARAM, runsAreOff } from "@/lib/runPause";
import AdjustWeekSheet from "./AdjustWeekSheet";
import EaseWeekNudgeCard from "./EaseWeekNudgeCard";
import {
  evaluateEaseWeekNudge,
  evaluatePostEaseBounce,
  type EaseWeekNudgeInput,
} from "@/lib/easeWeekNudge";
import {
  canRepeatWeek,
  stoppedEarlyThisWeek,
  weekRepeats,
} from "@/features/program/ladderChoice";
import {
  getLastShownAt,
  setLastShownAt,
  getDismissedWeekKey,
  setDismissedWeekKey,
  getEasedWeekKey,
} from "@/lib/easeWeekNudgeMarkers";
import { planEasierWeek } from "@/lib/adjustWeek";
import {
  planNewRunnerBuildFrom,
  planNewRunnerUntil,
} from "@/features/program/newRunner";
import { track as trackProgram } from "@/lib/programAnalytics";
import RaceCockpitCard from "./RaceCockpitCard";
import StarterGoalCard from "./StarterGoalCard";
import StarterDoneCard from "@/components/run/StarterDoneCard";
import {
  STARTER_GOAL_NAME,
  starterDoneKey,
  starterGoalReached,
  starterProgress,
} from "@/features/program/starterProgress";
import { useDismissOnce } from "@/hooks/useDismissOnce";
import RaceDayPlanCard from "./RaceDayPlanCard";
import { recentRunningContext } from "@/lib/recentRunningContext";
import RaceWeeksAhead from "./RaceWeeksAhead";
import RunPauseBanner from "./RunPauseBanner";
import RollingPlanCard from "./RollingPlanCard";
import { datedRuns } from "@/features/program/fetchRecentLayoff";
import {
  weeksOfReturn,
  type DatedRun,
  type LayoffClass,
} from "@/features/program/layoffDetection";
import {
  isRoadDistance,
  sizesLongRunsInTime,
} from "@/features/program/runPlanTiming";
import {
  isRecoveryRunDay,
  runSessionPresentation,
  weekHoldsQuality,
} from "@/lib/runSessionExplainer";
import { runSessionAbout, runSessionName } from "@/lib/runSessionAbout";
import { racePaceWorkFor } from "@/lib/racePace";
import {
  isRunWalkTemplateId,
  isTimeTrialTemplateId,
} from "@/lib/workoutTemplates";
import SessionCommandCard from "./SessionCommandCard";
import FollowHeight from "@/components/ui/FollowHeight";
import { useRacePlanLocked } from "@/hooks/useRacePlanLock";
import { freeRunOffer } from "@/features/program/freeRunOffer";
import { easeIsThisWeeks } from "@/features/program/reductionWeek";
import { useProCtaLabel } from "@/hooks/useProCtaLabel";
import { RACE_PLAN_UPGRADE_PATH } from "@/lib/racePlanAccess";
import { track as trackPaywall } from "@/lib/paywallAnalytics";
import ProgrammeWeekSelector from "./ProgrammeWeekSelector";
import type { ProgrammeWeekSelectorCell } from "./ProgrammeWeekSelector";
import {
  buildRaceCockpitViewModel,
  defaultRunDayKey,
  raceDaysAgoLabel,
  raceDistanceLabel,
  raceElapsedBannerCopy,
  raceTitle,
  runCardStatus,
  runStripLabel,
} from "@/lib/runProgrammeViewModel";
import { withStartOnArrival } from "@/features/run/startOnArrival";
import { runSessionPath } from "@/lib/sessionPages";
import {
  EASY_RACE_SAVED,
  EASY_RACE_UNDONE,
  easyRaceChosen,
} from "@/lib/easyRace";
import {
  PLAN_STARTS_HERE,
  WEEK_STAYS,
  currentFellBehindPrompt,
} from "@/lib/fellBehindPrompt";
import { plannedDaysCopy, plannedDaysOffer } from "@/lib/plannedDaysOffer";
import {
  NEAR_RACE_PARAM,
  nearRaceAfterBreak,
  nearRaceNote,
  raceIsInLine,
  SYMPTOM_FREE_DAYS,
} from "@/features/program/nearRace";
import { rebuildChangesWeek } from "@/features/program/rebuildPreview";
import { useMondayLiftLine } from "@/features/program/useMondayLiftLine";
import { movedToTomorrow } from "@/features/program/carriedRun";
import EasyRaceCard from "./EasyRaceCard";
import LongRunNotice from "./LongRunNotice";
import NearRaceSheet from "./NearRaceSheet";
import { resolveTrainingWindow } from "@/lib/trainingResolver";
import { Banner } from "@/components/ui/Banner";
import { IconButton } from "@/components/ui/IconButton";
import {
  localDateString,
  localWeekKey,
  addLocalDays,
  parseLocalDate,
} from "@/lib/dateHelpers";
import type { UserProfile } from "@/lib/auth";
import { useUidForStorageKey } from "@/lib/auth";
import { noCountedSessionYet } from "@/lib/noCountedSession";
import {
  rollingGoalOf,
  runModeWithPlan,
} from "@/features/program/programMaintenance";
import { ROLLING_GOAL_NAMES } from "@/features/program/rollingPlan";
import { useRollingSessionContexts } from "@/features/program/useRollingSessionContexts";
import {
  goalDayName,
  goalDayStart,
  goalDayQuestion,
  raceGoalEntry,
} from "@/lib/raceGoalEntry";
import type {
  ProgramState,
  RaceDistance,
  ScheduledRunDay,
} from "@/features/program/programTypes";

interface ProgrammeRunSectionProps {
  profile: UserProfile;
  programState: ProgramState | null;
  /** Weekly run-day target. 0 for freeform users with no run plan;
   *  non-zero for structured/race_prep. Surfaces the "Configure
   *  your runs" CTA when a non-freeform mode is selected but the
   *  target is 0 (malformed plan). Freeform users see the hero
   *  regardless. */
  runsTarget: number;
  /** RUN-EASE-01: the whole easier week as one command (resolves to the
   *  number of runs the server actually changed), and its undo. */
  applyEaseWeek: (
    swaps: ReadonlyArray<{ key: string | number; toTemplateId: string }>
  ) => Promise<number | null>;
  revertEaseWeek: () => Promise<{ ok: boolean; message?: string }>;
  /** D1: the runs that don't fit a crowded week, taken out in one command,
   *  and put back. */
  applyCrowdedWeek: (runDayIds: readonly string[]) => Promise<ProgramOutcome>;
  /** D4: Sunday's long run on the Monday after, and back. */
  carryRunToMonday: (runDayId: string) => Promise<ProgramOutcome>;
  overrideRunDay: (runDayId: string, templateId: string) => Promise<boolean>;
  undoCarriedRun: (runDayId: string) => Promise<ProgramOutcome>;
  revertCrowdedWeek: () => Promise<ProgramOutcome>;
  /** D2: save that something hurts, that the person is ill, or that it is
   *  better, in one write. */
  changeRunPause: (change: RunPauseChange) => Promise<PauseOutcome>;
  /** PR-C + Run9 ENG(j): atomic writer to exit the recovery phase
   *  early. Resolves the exit via `resolveRecoveryExit` — the race is
   *  done, so the user returns to FREEFORM (plan + raceGoal cleared),
   *  UNLESS a newer future race was set during the recovery window,
   *  in which case race_prep is preserved and only the recovery phase
   *  clears. Called from the in-recovery "Skip recovery early" action
   *  and the recovery-complete banner's "Back to freeform" action. */
  skipRecoveryEarly: () => Promise<ProgramOutcome>;
  /** Run9 phase-3 (Slice DE) — re-anchor the race plan to today (keep the
   *  race date). When it lands, the timing, so the in-tab Realign banner can
   *  toast the finish-safely / compressed / healthy copy; a refusal is
   *  said by the writer. */
  realignRacePlan: () => Promise<RealignOutcome>;
  /** D3: say the race ahead will be run easy, or take that back. */
  setRaceEasy: (easy: boolean) => Promise<ProgramOutcome>;
  /** E2: do this week again, or take that back. */
  repeatRunWeek: (repeat: boolean) => Promise<ProgramOutcome>;
  /** Clears `pendingFellBehindPrompt` without a plan change — used by the
   *  in-tab "My race moved →" path before routing to the date editor. */
  dismissFellBehindPrompt: () => Promise<ProgramOutcome>;
  /** Today's layoff reading (`useProgram`'s): the race plan's weeks ahead
   *  are built with it, as the rollover builds next week (R23). Required,
   *  as on every regen site: left out, a returning runner's outline would
   *  show the quality sessions their plan holds back. */
  recentLayoff: LayoffClass;
  /** The recent runs read with it (`useProgram`'s `recentRuns`), whose
   *  pace the weeks ahead size a running starting point's climb at. */
  recentRuns?: readonly DatedRun[] | null;
  /** Train's lighter-week offer while it shows (`DeloadBanner`, from the
   *  one decision `lighterWeekOffer` makes for both sports, whole-app
   *  grill Q11): first among the week's notices. The banner stays mounted
   *  to open and close, so this is set whether or not it draws anything. */
  lighterWeekNotice?: ReactNode;
  /** That offer is on the page now, here or under the day's lift. While it
   *  is, the ease-week nudge waits, one advice notice at a time, since a
   *  lighter week shortens the runs too. */
  lighterWeekOffered?: boolean;
  /** Pull-to-refresh hook from Program.tsx: when the Run tab is mounted,
   *  registers a read-only refresh of the 30-day run stats and claim map. */
  refreshRef?: RefObject<(() => void) | null>;
  /** When driven by Train's unified 7-day week strip, locks the active run
   *  day to this YYYY-MM-DD key instead of maintaining a separate strip. */
  controlledDateKey?: string | null;
  /** Unified Train layout: hides the duplicate week strip, unboxes Why this
   *  run to match LiftPurpose, removes Social rows & duplicate week count from
   *  RaceCockpitCard, and removes the bottom Cross-training/free-run clutter
   *  now housed in Train's + Quick start sheet and Race card. */
  unifiedMode?: boolean;
  /** In unified mode on a lift-only or rest day, let Program.tsx own the
   *  day's card rather than rendering a duplicate Lift day / Rest day run card. */
  hideNonRunDayCard?: boolean;
  /** The page has said the runs are off over the day's own card. */
  pauseSaidAbove?: boolean;
  /** A lift leads above: draw the run's card small, with a secondary Start,
   *  so one photograph and one primary button lead the screen. */
  secondarySession?: boolean;
}

/** Two actions in a wrapping row: side by side while both labels fit on
 *  one line, each the row's width once they do not (a small phone, or
 *  larger text), rather than a label broken over two lines in a pill. */
const ACTION_PAIR = "flex-auto";

/** Run plan opened on a plan with no race date, Keep fit chosen (Run24
 *  (3)): what follows a race, and what free running is offered. */
const AFTER_RACE_PLAN_PATH = "/settings/run-plan?goal=keep_fit";

export default function ProgrammeRunSection({
  profile,
  programState,
  runsTarget,
  applyEaseWeek,
  revertEaseWeek,
  applyCrowdedWeek,
  carryRunToMonday,
  overrideRunDay,
  undoCarriedRun,
  revertCrowdedWeek,
  changeRunPause,
  skipRecoveryEarly,
  realignRacePlan,
  dismissFellBehindPrompt,
  setRaceEasy,
  repeatRunWeek,
  recentLayoff,
  recentRuns,
  lighterWeekNotice = null,
  lighterWeekOffered = false,
  refreshRef,
  controlledDateKey = null,
  unifiedMode = false,
  hideNonRunDayCard = false,
  pauseSaidAbove = false,
  secondarySession = false,
}: ProgrammeRunSectionProps) {
  const navigate = useNavigate();
  const todayKeyDerivation = useLocalDateKey();
  const mondayLift = useMondayLiftLine(
    programState,
    profile,
    todayKeyDerivation
  );
  // A run's own page (TrainWk1 call 2): the run, why it is in the week,
  // change it for the day, move, skip, mark as done. Opened from the card's
  // ⋯, where the day's sheet opened, and back to this tab and day.
  const openRunPage = (dateKey: string | null | undefined) => {
    if (dateKey) navigate(runSessionPath(dateKey));
  };
  // The day the person picked on the run-week selector (date-pinned,
  // ADR-0002), or null until they pick one; the tab then opens on
  // `defaultRunDayKey` (today's run, else the week's next one). It drives
  // the selected-day command card so the selector controls the content
  // beneath it. Mirror the selected run day into the URL (?rday=YYYY-MM-DD),
  // the sibling of the Lift day selector's ?day, so opening a run/plan
  // detail and pressing back restores the day instead of snapping to today.
  // An out-of-window value degrades gracefully (the runWindow lookup below
  // falls back to today).
  const [searchParams, setSearchParams] = useSearchParams();
  const [chosenDateKey, setChosenDateKey] = useState<string | null>(() => {
    const raw = searchParams.get("rday");
    return raw && /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : null;
  });
  const selectRunDay = useCallback(
    (key: string) => {
      setChosenDateKey(key);
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.set("rday", key);
          return next;
        },
        { replace: true }
      );
    },
    [setSearchParams]
  );
  // PR-4: recent-run context for the freeform hero. 30-day window
  // is bounded by the hook's `where('completedAt', '>=', ...)`
  // clause; returns a `loading` flag the hero shell consumes for
  // non-blocking paint.
  // localStorage is per-DEVICE; every dismissal below records a decision by
  // one ACCOUNT, so each key carries the uid. Unscoped, the constant
  // "set a race goal" key meant the second account on a shared phone never
  // saw that prompt at all.
  const storageUid = useUidForStorageKey();
  const unit = useDistanceUnit();
  const [showCrossTraining, setShowCrossTraining] = useState(false);
  const [showRaceStrategy, setShowRaceStrategy] = useState(false);
  const [nearRaceOpen, setNearRaceOpen] = useState(false);
  const nearRaceAsked = searchParams.has(NEAR_RACE_PARAM);
  const closeNearRace = () => {
    setNearRaceOpen(false);
    if (nearRaceAsked)
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.delete(NEAR_RACE_PARAM);
          return next;
        },
        { replace: true }
      );
  };
  const { sessions: crossTrainingSessions } =
    useCrossTrainingSessions(storageUid);
  const weekCrossTraining = useMemo(() => {
    const todayDate = parseLocalDate(todayKeyDerivation);
    const weekStart = localWeekKey(todayDate);
    const weekEnd = localDateString(addLocalDays(parseLocalDate(weekStart), 6));
    return summarizeCrossTrainingRange(
      crossTrainingSessions,
      weekStart,
      weekEnd,
      profile.weightKg ?? null
    );
  }, [crossTrainingSessions, todayKeyDerivation, profile.weightKg]);
  const {
    runs,
    weeklyData,
    loading: runsLoading,
    failed: runsFailed,
    evidenceReady: runsEvidenceReady,
    refresh: refreshRuns,
  } = useRunningStats(30);
  // PR-J Q3 chunk B3b — single source of truth for derived
  // completion. Subscribes to users/{uid}/runs + reads
  // programState.manualCompletions; forwarded to RunWeekStrip so
  // the strip's ✅ tracks manual/saved-run/legacy completions. Read
  // from the plan Train already holds: the old wrapper called
  // useProgram() again, which started a second engine, empty, beside
  // Train's. The extras a day's run did not claim are its page's.
  const {
    claimMap,
    longRunOffer,
    refresh: refreshClaimMap,
  } = useClaimMapForProgram(programState);

  useEffect(() => {
    if (!refreshRef) return;
    refreshRef.current = () => {
      refreshRuns?.();
      refreshClaimMap?.();
    };
    return () => {
      refreshRef.current = null;
    };
  }, [refreshRef, refreshRuns, refreshClaimMap]);

  // Run8 PR1a — mode pills + race-goal form removed from this
  // surface. Mode + race goal now live on `/settings/run-plan`
  // (the focused RunPlanSettings editor). The Programme page no longer
  // owns those writers; the race card's, the race-elapsed banner's or
  // the footer's "Edit run plan" navigates there.

  // Run7 Q10 — per-week dismissibility for action-prompting banners.
  // raceElapsed is the only banner that's both action-prompting AND
  // dismissible per the spec (state-derived recovery + compressed
  // stay visible; isNoShow + recoveryEnded host critical actions and
  // shouldn't be dismissed either). Dismissal is keyed by this week's
  // localWeekKey so each Monday rollover the banner re-surfaces if
  // the race is still elapsed.
  const thisWeekKeyForDismissal = localWeekKey(
    parseLocalDate(todayKeyDerivation)
  );
  const raceElapsedDismissKey = `${storageUid}:tropos.dismiss.raceElapsed.${thisWeekKeyForDismissal}`;
  // Run13 (RUN-02): the proactive Adjust-this-week sheet.
  const [adjustOpen, setAdjustOpen] = useState(false);
  // Home's card for eased or absent runs opens it by link; the parameter
  // goes as the sheet closes.
  const adjustAsked = searchParams.has(ADJUST_WEEK_PARAM);
  const closeAdjust = () => {
    setAdjustOpen(false);
    if (!adjustAsked) return;
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete(ADJUST_WEEK_PARAM);
        return next;
      },
      { replace: true }
    );
  };
  // The running form guide, opened from under the day's run.
  const [runFormOpen, setRunFormOpen] = useState(false);
  const runFormLink = (
    <Button
      variant="ghost"
      className="gap-2 px-0 text-xs font-normal text-muted-foreground hover:bg-transparent"
      onClick={() => {
        haptic();
        setRunFormOpen(true);
      }}
    >
      <RunIcon className="size-3.5 shrink-0" aria-hidden="true" />
      Running form
    </Button>
  );
  // Run14: when the sheet is opened from the ease-week nudge it lands
  // straight on the easier preview; the normal "Adjust this week" entry
  // clears this so it still opens on the intent chooser.
  const [adjustInitialIntent, setAdjustInitialIntent] = useState<
    "easier" | undefined
  >(undefined);
  // Run14: the ease-week nudge, dismissed for the rest of this week.
  const [easeNudgeDismissed, setEaseNudgeDismissed] = useState<string | null>(
    null
  );
  const [raceElapsedDismissed, setRaceElapsedDismissed] = useState<boolean>(
    () => readString(raceElapsedDismissKey) === "1"
  );
  function dismissRaceElapsedBanner() {
    setRaceElapsedDismissed(true);
    // Storage unavailable / quota — the in-memory state still hides the
    // banner for this session.
    writeString(raceElapsedDismissKey, "1");
  }

  // Run24 (3): free running holding a plan with no race date draws as a
  // plan, its week and its Start, as the retired structured week did.
  const currentMode = runModeWithPlan(profile, programState);
  const rollingGoal = rollingGoalOf(programState, profile);
  // Its weeks' places in the plan, for each run's "Why this run" here.
  const rollingContexts = useRollingSessionContexts({
    profile,
    programState,
    recentLayoff,
    recentRuns,
    today: todayKeyDerivation,
  });
  /* R4 — read the run plan through the resolver, not the mirror.
   *
   * `profile.raceGoal` is canonical; `programState.runPlan.raceGoal` is a
   * mirror written by a later regeneration. Reading the mirror alone meant
   * that between the two writes — profile saved, regen not yet run — a
   * race-prep user's entire race surface vanished. `resolveRunPlan`
   * reconciles them (profile wins, mirror backfills) and owns the single
   * definition of the recovery window, which was hand-derived here. */
  const resolvedRunPlan = useMemo(
    () => resolveRunPlan(profile, programState, todayKeyDerivation),
    [profile, programState, todayKeyDerivation]
  );
  const raceGoal = resolvedRunPlan.raceGoal ?? undefined;
  // Run9: a goal run on your own names its day for the
  // distance ("Your 10K") rather than "Race day".
  const ownGoal = raceGoalEntry(raceGoal) === "own";
  const goalDay = goalDayName(raceGoal);
  // Q85, Run27 (18): a half, marathon or ultra plan past its free first
  // week. Today's planned session offers Pro; the race itself and free runs
  // still start.
  const planLocked = useRacePlanLocked(programState?.runPlan);
  const proCtaLabel = useProCtaLabel();
  // B4: a runner ready for a short run-up runs the ordinary plan in it, so
  // the card's note on a compressed one is not theirs.
  const raceCompressed =
    !!programState?.runPlan?.compressed &&
    !programState.runPlan.blockInputs?.readyShort;
  /* `belowFloor` is persisted on runPlan (programTypes.ts). This read was
     added to carry it to the cockpit — but the JSX prop was never passed, so
     until 2026-08-13 the value stopped here and every below-floor plan still
     rendered the COMPRESSED copy, which describes interval work and a
     long-run build that a finish-safely plan does not have. */
  const raceBelowFloor = !!programState?.runPlan?.belowFloor;
  // Memoised: `programState?.runDays ?? []` produces a fresh array
  // reference on every render when the field is undefined, which
  // would invalidate the downstream useMemo deps.
  const runDays = useMemo(
    () => programState?.runDays ?? [],
    [programState?.runDays]
  );
  // The run days from this week on. Past race week a race plan keeps race
  // week's days for the race's own ending (`raceAwaitsItsEnding`): the
  // no-show banner reads the race day among them, but none is this week's
  // run to start, nor one of this week's runs done.
  const runDaysFromThisWeek = useMemo(() => {
    const monday = localWeekKey(parseLocalDate(todayKeyDerivation));
    return runDays.filter((rd) => !rd.date || rd.date >= monday);
  }, [runDays, todayKeyDerivation]);

  // Race-elapsed is a cheap render-time derivation; not memoised
  // because the comparison against "now" is impure and useMemo
  // would be flagged. Sub-microsecond cost; ran every render is
  // Local date-string compare — elapsed only AFTER race day, not during it.
  // Parsing the target as UTC midnight and comparing to now marked the race
  // elapsed partway through race day for non-UTC users, dropping the race
  // template to freeform on race day. Matches isRacePlanElapsed
  // (runPlanMetadata.ts) and Run.tsx's copy.
  const raceElapsed = !!(
    raceGoal?.targetDate && localDateString() > raceGoal.targetDate
  );

  // Run9 (l): race-recent ("did you race?") dismissal. When the user taps
  // "I didn't race", hide the prompt for the rest of the T+1..T+3 window
  // (keyed by the race date so a new race resets it) and let the server's
  // dailyRaceReconciliationSweep flip race_no_show at T+3 — the client NEVER
  // writes that status (PR-L: race-day transitions are server-owned; the hook
  // is a pure reader). Same once-only localStorage pattern as
  // raceElapsedDismissed; safe because race-recent only fires 1–3 days after a
  // past race, by which point a newly-set future race has remounted the page.
  const raceRecentDismissKey = `${storageUid}:tropos.dismiss.raceRecent.${raceGoal?.targetDate ?? "none"}`;
  const [raceRecentDismissed, setRaceRecentDismissed] = useState<boolean>(
    () => readString(raceRecentDismissKey) === "1"
  );
  function dismissRaceRecent() {
    setRaceRecentDismissed(true);
    // Storage unavailable / quota — the in-memory state still hides the
    // prompt for this session.
    writeString(raceRecentDismissKey, "1");
    toast("Noted. You can set your next race in Run plan.");
  }

  // #975: one-time "Set a race goal" nudge for freeform runners — the skip
  // path from onboarding (race_prep with no date now lands on the freeform
  // substrate, Run9a) and anyone else on freeform who hasn't set a goal.
  // Routes to the Race Goal Planner on /settings/run-plan (where runway
  // feedback lives — the bare onboarding date field gave none). Dismissible
  // via the same localStorage pattern as raceRecent; and it disappears
  // naturally once a goal IS set, because the mode flips to race_prep and
  // this whole freeform block stops rendering ("dismisses after use").
  const SET_RACE_GOAL_DISMISS_KEY = `${storageUid}:tropos.dismiss.setRaceGoal`;
  const [setRaceGoalDismissed, setSetRaceGoalDismissed] = useState<boolean>(
    () => readString(SET_RACE_GOAL_DISMISS_KEY) === "1"
  );
  function dismissSetRaceGoal() {
    setSetRaceGoalDismissed(true);
    // Storage unavailable / quota — in-memory state still hides it for this
    // session.
    writeString(SET_RACE_GOAL_DISMISS_KEY, "1");
  }

  // PR-C: post-race card state derivation. Driven by:
  //   - the race-day runDay status (planned / completed_* / race_no_show)
  //   - runPlan.phase ("recovery" or undefined)
  //   - today vs runPlan.recoveryEndDate (in-recovery / ended-grace / past-grace)
  //
  // Variants:
  //   inRecovery       → "Recovering — N days left" + Skip-recovery link
  //   recoveryEnded    → "Recovery complete. What's next?" + Set next race / Back to freeform
  //   noShow           → "We marked this as no-show. Log it now if you ran." + Log race now / Set next race / Manage plan
  //
  // Outside these three: fall back to the legacy "Race day has passed"
  // banner (covers e.g. an old elapsed race where recovery already
  // ran its course and the +7d grace cleared phase).
  const raceDayRunDay = raceGoal
    ? runDays.find((rd) => rd.date === raceGoal.targetDate)
    : null;
  const raceDayStatus = raceDayRunDay
    ? getScheduledRunStatus(raceDayRunDay)
    : null;
  const phase = programState?.runPlan?.phase;
  const recoveryEndDate = programState?.runPlan?.recoveryEndDate;
  /* Was hand-derived here from phase + recoveryEndDate + a locally-computed
   * today. That derivation existed in ~6 places with slightly different
   * notions of "today", which is the drift runPlanResolver was built to end;
   * this reads its single definition instead. `phase` / `recoveryEndDate`
   * stay because getRunHeroState takes the RAW fields and does its own
   * thing with them — narrowing that is a separate job. */
  const { inRecovery, recoveryEnded } = resolvedRunPlan;
  const isNoShow = raceDayStatus === "race_no_show";
  // Run9 (k)/(f): the ONE-AT-A-TIME actionable prompt slot. The resolver
  // picks a single prompt by locked precedence (no-show > recovery-complete >
  // fell-behind) so two of these can never stack. Persistent attributes
  // (compressed / taper / week N-of-M) are deliberately NOT routed here — they
  // stay as their own always-visible notes (and migrate to a RaceHeader in a
  // later slice). Run9 phase-3 (Slice DE): fell-behind now feeds the real
  // server flag — the in-tab Realign action lands below so the prompt is
  // actionable.
  // D2: something hurts, or the person is ill: the plan is easing the runs
  // or has taken them off, so nothing here asks for the missed ones or
  // offers to ease the week again.
  const pause = programState?.runPlan?.pause ?? null;
  const takesBack =
    !!programState &&
    takenBack(programState, {
      today: todayKeyDerivation,
      recentLayoff,
      recentRuns: recentRuns ?? null,
    }) !== null;
  // D3: only while the flag is about the week just ended.
  const pendingFellBehind = !!currentFellBehindPrompt(
    programState,
    todayKeyDerivation
  );
  /** D3: back from a break with no build week left. */
  const nearRace = useMemo(
    () =>
      nearRaceAfterBreak({
        profile,
        programState,
        recentRuns,
        today: todayKeyDerivation,
      }),
    [profile, programState, recentRuns, todayKeyDerivation]
  );
  /** D3: "Plan for three?", once a block, for any plan with run days. */
  const daysOffer = useMemo(
    () =>
      plannedDaysOffer({
        profile,
        programState,
        recentRuns,
        today: todayKeyDerivation,
      }),
    [profile, programState, recentRuns, todayKeyDerivation]
  );
  const { dismissed: daysAnswered, dismiss: answerDays } = useDismissOnce(
    daysOffer?.dismissKey ?? "tropos-planned-days:none"
  );
  const plannedDays = daysOffer !== null && !daysAnswered;
  const contextualPrompt =
    currentMode === "race_prep" && raceGoal
      ? resolveRunContextualPrompt({
          isNoShow,
          recoveryEnded,
          // Not until the runs are read: with a race close, the notice under
          // it is another one, and the first drew for a moment.
          pendingFellBehind: pendingFellBehind && recentRuns !== null,
          nearRace: nearRace !== null,
          plannedDays,
        })
      : plannedDays
        ? "plan-days"
        : null;
  /** D3: whether a realign would give this week other runs. */
  const realignChanges = useMemo(
    () =>
      contextualPrompt !== "fell-behind" ||
      rebuildChangesWeek({
        profile,
        programState,
        recentLayoff,
        recentRuns,
        today: todayKeyDerivation,
      }),
    [
      contextualPrompt,
      profile,
      programState,
      recentLayoff,
      recentRuns,
      todayKeyDerivation,
    ]
  );
  const raceIsEasy = easyRaceChosen(programState, raceGoal?.targetDate);
  const recoveryDaysLeft = useMemo(() => {
    if (!inRecovery || !recoveryEndDate) return 0;
    // Recovery ends on a local date; DST days need not last 24 hours.
    // The date key also refreshes this count when the app crosses midnight.
    return Math.max(
      0,
      differenceInCalendarDays(
        parseLocalDate(recoveryEndDate),
        parseLocalDate(todayKeyDerivation)
      )
    );
  }, [inRecovery, recoveryEndDate, todayKeyDerivation]);

  // PR-4: surface the first non-terminal runDay as a promoted
  // "Next planned run" Start card on non-freeform modes. The
  // same `/run?template=…&scheduledRunId=…` URL pattern Home's
  // RunCTACard and trainingResolver.startUrl emit.
  const nextStartable: ScheduledRunDay | null = useMemo(() => {
    if (currentMode === "freeform") return null;
    // Run9 (ENG e / item 4): startability has TWO completion truths — the
    // stored `status` AND the claim-map (a saved run that matched this slot by
    // date+bucket without ever flipping `status` off "planned"). A slot is
    // genuinely startable only when its status says so AND no claim/manual
    // completion covers it; otherwise "Next planned run" would promote an
    // already-run slot and "all runs done" would never fire after a claimed log.
    return (
      runDaysFromThisWeek.find(
        (rd) =>
          isScheduledRunStartable(getScheduledRunStatus(rd)) &&
          !(rd.id && isRunDayComplete(rd.id, claimMap))
      ) ?? null
    );
  }, [currentMode, runDaysFromThisWeek, claimMap]);

  // `nextStartable` is still derived above — it feeds the hero state machine
  // and the "all runs done" affirmation. The old "next planned run" command
  // card (which promoted nextStartable regardless of the selected day) was
  // replaced by the date-driven selected-day card; per the locked UX the card
  // must reflect the SELECTED date, never a global next-run.
  const allRunsDone =
    currentMode !== "freeform" &&
    runDaysFromThisWeek.length > 0 &&
    !nextStartable &&
    // Runs taken off are not runs done.
    !runsAreOff(programState?.runPlan?.pause);

  // Run9's starter goal: where it stands this week, weighed by the saved
  // runs as the rollover weighs them, and whether it is reached.
  const savedRuns = useMemo(() => datedRuns(runs), [runs]);
  const starterView =
    currentMode === "starter"
      ? starterProgress(programState, profile.starterGoal, savedRuns)
      : null;
  const starterDone = starterGoalReached(profile, programState, savedRuns);
  // Done's answer, held here as well as by the card: while Done shows, it
  // is the next goal on offer, and the race prompt waits.
  const starterDoneAnswer = useDismissOnce(
    starterDoneKey(profile.starterGoal?.startedOn ?? "")
  );
  const starterDoneShowing =
    starterDone &&
    !!profile.starterGoal?.startedOn &&
    !starterDoneAnswer.dismissed;
  // Offered on the free running hero to someone new to running who has not
  // had the goal, until dismissed (per account on this device).
  const { dismissed: starterOfferDismissed, dismiss: dismissStarterOffer } =
    useDismissOnce("tropos-starter-offer");
  const starterOffered =
    currentMode === "freeform" &&
    profile.runFrequency === "new" &&
    !profile.starterGoal &&
    !starterOfferDismissed;
  // Run24 (3): a plan with no race date, offered on free running.
  const { dismissed: rollingOfferDismissed, dismiss: dismissRollingOffer } =
    useDismissOnce("tropos-rolling-plan-offer");
  // One offer at a time on free running, the next once it is dismissed
  // (owner, 28 November 2026; `freeRunOffer.ts` holds the order).
  const runOffer = freeRunOffer({
    starterOffered,
    starterDoneShowing,
    raceGoalDismissed: setRaceGoalDismissed,
    rollingDismissed: rollingOfferDismissed,
    hasNonRaceGoal: !!profile.nonRaceGoal,
    newToRunning: profile.runFrequency === "new" && !profile.starterGoal,
  });

  // Run8 PR1c — hero state machine. Single discriminator replaces
  // the scattered `currentMode === X && raceGoal && ...` conjunctions
  // for hero-adjacent decisions. Initially used to gate the L12
  // overflow `...` button so it only renders on the four states the
  // locked plan calls for (planned-today / catch-up / race-today /
  // race-prep-week). Future renders can switch on the state name
  // directly instead of re-deriving the conditions.
  const tomorrowKeyDerivation = localDateString(addLocalDays(new Date(), 1));
  const heroState = getRunHeroState({
    mode: currentMode,
    raceGoal: raceGoal ?? null,
    phase: phase ?? null,
    recoveryEndDate: recoveryEndDate ?? null,
    nextStartable,
    todayKey: todayKeyDerivation,
    tomorrowKey: tomorrowKeyDerivation,
    hasRunDays: runDays.length > 0,
  });

  // ── Cockpit view models (pure derivations in runProgrammeViewModel) ──
  // Race cockpit identity card data (null when no race goal — the card
  // simply doesn't render). todayKey is passed in so the helper stays
  // deterministic and unit-testable.
  // A runner's first week back from a break: the card says so, not "Taper".
  const comingBack = programState?.runPlan?.comingBack;
  const returnWeek = returnWeekOf(
    comingBack,
    localWeekKey(parseLocalDate(todayKeyDerivation))
  );
  const firstWeekBack = returnWeek?.week === 1 && returnWeek.hard === 0;
  // Their recent running is from before the break, for as long as the plan
  // holds the return.
  const easedBack = !!comingBack && weeksOfReturn(comingBack) > 1;
  // The weeks a race plan keeps easy after a marathon or longer.
  const easyWeeks = easyWeeksBanner(programState?.runPlan, todayKeyDerivation);
  const raceCockpitVM = useMemo(
    () =>
      buildRaceCockpitViewModel({
        raceGoal,
        currentWeek: programState?.runPlan?.currentWeek,
        totalWeeks: programState?.runPlan?.totalWeeks,
        shortBase: programState?.runPlan?.shortBase,
        compressed: raceCompressed,
        belowFloor: raceBelowFloor,
        easyWeeks: easyWeeksIn(
          programState?.runPlan?.recoveryRace,
          raceGoal?.targetDate ?? "",
          programState?.runPlan?.totalWeeks ?? 0
        ),
        todayKey: todayKeyDerivation,
      }),
    [
      raceGoal,
      programState?.runPlan?.currentWeek,
      programState?.runPlan?.totalWeeks,
      programState?.runPlan?.shortBase,
      programState?.runPlan?.recoveryRace,
      raceCompressed,
      raceBelowFloor,
      todayKeyDerivation,
    ]
  );
  // The race card is on screen: a race plan with its race still ahead.
  // It carries the tab's ways into the run plan editor and Adjust this
  // week, so nothing else on the tab offers them while it shows.
  const showRaceCard =
    currentMode === "race_prep" &&
    !!raceGoal &&
    !raceElapsed &&
    raceCockpitVM !== null;
  // The race-elapsed banner's words, or null when it doesn't show: race
  // day has passed and nothing else (race today, "did you race?",
  // recovery, its end, a no-show) has taken the race over. Like the race
  // card, it carries the way into the run plan editor while it shows.
  const raceElapsedBanner =
    currentMode === "race_prep" &&
    raceGoal &&
    raceElapsed &&
    heroState !== "race-recent" &&
    heroState !== "race-today" &&
    !inRecovery &&
    !recoveryEnded &&
    !isNoShow &&
    !raceElapsedDismissed
      ? raceElapsedBannerCopy(raceGoal, todayKeyDerivation, ownGoal)
      : null;

  // ── Run14: ease-week nudge (RUN-05) ────────────────────────────────
  // Suggest+approve: evaluate the harder-streak trigger + every
  // suppression rule (all in the pure module), and render a quiet
  // evidence-first card that opens AdjustWeekSheet preselected. The
  // engine never changes anything — the user applies in the sheet.
  const coachingRuns = useMemo(
    () =>
      runs.filter(isRunCoachingEligible).map((r) => ({
        ...r,
        date: runEvidenceDate(r),
        completedAtMs: r.completedAt.getTime(),
      })),
    [runs]
  );
  const coachingReady =
    !runsLoading && !runsFailed && runsEvidenceReady !== false;
  // B7: every run of the month, by its own day, for Keep fit's question.
  const monthRuns = useMemo(
    () =>
      coachingReady
        ? runs.map((r) => ({ ...r, date: runEvidenceDate(r) }))
        : null,
    [runs, coachingReady]
  );
  // Run20 (5): the day a new runner's first weeks end, for easing a week.
  const newRunnerUntil = planNewRunnerUntil(profile, programState?.runPlan);
  // Eng1 call 16: the highest long run the block has held, for an easier
  // week's long run, a rung under it.
  const blockInputs = programState?.runPlan?.blockInputs;
  const heldLongKm = blockInputs?.heldLongKm;
  const heldLongMinutes = blockInputs?.heldLongMinutes;
  const heldLong = useMemo(
    () => ({ km: heldLongKm, minutes: heldLongMinutes }),
    [heldLongKm, heldLongMinutes]
  );
  // D1: what a crowded week's cut is read with. A run a saved run covers is
  // done, whatever its own status says; and the weeks back from ten days off
  // or more are already cut by the plan. A week back that is about its full
  // length can still be a crowded one: the week after one with a single run
  // in it is such a week, and the choice was gone when it was wanted again.
  const crowdedWeek = useMemo(
    () => ({
      isDone: (runDayId: string) => isRunDayComplete(runDayId, claimMap),
      returning:
        recentLayoff === "detrained" ||
        (returnWeekOf(
          programState?.runPlan?.comingBack,
          localWeekKey(parseLocalDate(todayKeyDerivation))
        )?.of ?? 0) > 1,
      easyFirst: keepsEasyFirst(
        programState?.runWeekHistory,
        localWeekKey(parseLocalDate(todayKeyDerivation))
      ),
    }),
    [
      claimMap,
      recentLayoff,
      programState?.runPlan?.comingBack,
      programState?.runWeekHistory,
      todayKeyDerivation,
    ]
  );
  // Eng1 call 17: every plan with runs can be eased, not only a race plan.
  const hasRunPlan =
    (currentMode === "race_prep" && !!raceGoal && !raceElapsed) ||
    currentMode === "rolling" ||
    currentMode === "starter";
  // E2: a new runner's week can be done again, where there is nothing to
  // ease, and that is what the card offers them.
  const repeats = weekRepeats(programState, todayKeyDerivation);
  const canRepeat =
    !repeats && canRepeatWeek(programState, profile, todayKeyDerivation);
  const easeInput = useMemo(
    (): EaseWeekNudgeInput => ({
      hasRunPlan,
      runs: coachingReady ? coachingRuns : [],
      today: todayKeyDerivation,
      // Never tell a tapering / racing / recovering runner to ease more.
      phaseSuppressed:
        inRecovery ||
        recoveryEnded ||
        raceCockpitVM?.phaseLabel === "Taper" ||
        raceCockpitVM?.phaseLabel === "Race",
      // Nothing left to ease this week ⇒ already eased (or no quality
      // runs remain) — no persisted flag needed.
      weekAlreadyEased:
        repeats ||
        planEasierWeek(runDays, todayKeyDerivation, newRunnerUntil, heldLong)
          .length === 0,
      canRepeat,
      stoppedEarly: stoppedEarlyThisWeek(
        savedRuns,
        programState,
        todayKeyDerivation
      ),
      fellBehindPending: contextualPrompt === "fell-behind",
      dismissedWeekKey: getDismissedWeekKey(profile.uid),
      lastShownAt: getLastShownAt(profile.uid),
    }),
    [
      repeats,
      canRepeat,
      savedRuns,
      programState,
      hasRunPlan,
      coachingRuns,
      coachingReady,
      todayKeyDerivation,
      inRecovery,
      recoveryEnded,
      raceCockpitVM?.phaseLabel,
      runDays,
      newRunnerUntil,
      heldLong,
      contextualPrompt,
      profile.uid,
    ]
  );
  const easeNudge = useMemo(
    () => evaluateEaseWeekNudge(easeInput),
    [easeInput]
  );
  // The starter goal's card keeps the offer once the notice has been closed
  // or has had its turn.
  const repeatOffered = useMemo(
    () =>
      canRepeat &&
      evaluateEaseWeekNudge({
        ...easeInput,
        dismissedWeekKey: null,
        lastShownAt: null,
      }).show,
    [canRepeat, easeInput]
  );
  const repeatWeek = async (repeat: boolean) => {
    if ((await repeatRunWeek(repeat)).status !== "applied") return;
    toast.success(
      repeat
        ? "Next week is this week again."
        : "Next week moves on as planned."
    );
  };
  const dismissalScope = `${profile.uid}:${localWeekKey(parseLocalDate(todayKeyDerivation))}`;
  const easeNudgeVisible =
    easeNudge.show &&
    !pause &&
    easeNudgeDismissed !== dismissalScope &&
    // One advice notice at a time: the lighter week shortens the runs too.
    !lighterWeekOffered;
  // A6: trigger-aware counts — the card copy branches on which signal
  // fired (user-authored ratings vs measured pace misses).
  const easeNudgeTrigger = easeNudge.show ? easeNudge.trigger : null;
  const easeNudgeCount = !easeNudge.show
    ? 0
    : easeNudge.trigger === "harder_ratings"
      ? easeNudge.harderCount
      : easeNudge.trigger === "short_sessions"
        ? easeNudge.shortCount
        : easeNudge.trigger === "stopped_early"
          ? 0
          : easeNudge.slowCount;
  const easeNudgeTotal = !easeNudge.show
    ? 0
    : easeNudge.trigger === "harder_ratings"
      ? easeNudge.ratedCount
      : easeNudge.trigger === "short_sessions"
        ? easeNudge.comparedCount
        : easeNudge.trigger === "stopped_early"
          ? 0
          : easeNudge.judgedCount;
  // Record the 14-day cooldown + fire analytics the first render the card
  // is visible. The pure module treats "shown today" as still-showable
  // (sinceShown === 0), so writing the marker here never self-suppresses.
  useEffect(() => {
    if (!easeNudgeVisible) return;
    setLastShownAt(profile.uid, todayKeyDerivation);
    trackProgram("ease_week_nudge_shown", { trigger: easeNudgeTrigger });
  }, [easeNudgeVisible, profile.uid, todayKeyDerivation, easeNudgeTrigger]);

  // A6: the post-ease bounce read — the week AFTER an applied easier
  // week, one factual line on whether the quality came back. Pure,
  // informational only; renders nothing in every other week.
  const postEaseBounce = useMemo(
    () =>
      evaluatePostEaseBounce({
        easedWeekKey: getEasedWeekKey(profile.uid),
        today: todayKeyDerivation,
        runs: coachingReady ? coachingRuns : [],
      }),
    [profile.uid, todayKeyDerivation, coachingReady, coachingRuns]
  );

  // ── Run-week selector (date-pinned, ADR-0002) ──────────────────────
  /* The CALENDAR week — anchored on `WEEK_STARTS_ON` (Monday), the same
     window Home's WeekStrip renders — resolved through the same shared resolver Home/WeekStrip/
     DayActionSheet use. Run-scope only: no lift lanes, the Lift tab owns
     lifting. The selector drives `selectedDateKey`; the selected-day
     command card below reads from it.

     Three reasons it is not a rolling today-first window:

     1. This selector is deliberately drawn in Home's WeekStrip visual
        language, so two near-identical strips windowing differently gives
        the same control two meanings with nothing on screen to tell them
        apart.
     2. A race block is structured in WEEKS ("Week 1/26" above). Any
        7-day window that does not begin on the week's first day spans two
        plan weeks, so the mileage on screen belongs to a different week
        than the header — true by construction, not an edge case.
     3. `resolveTrainingWindow` derives its `currentWeekKey` gate from
        `startDate`, and that gate gives `resolveRunDayForDate` its
        priority-3 legacy fallback. Anchoring on the week's first day makes
        `localWeekKey(weekStart) === localWeekKey(today)` hold for all
        seven days, so a legacy-shaped runDay (no `date`, no `weekKey`)
        resolves across the whole strip instead of going null the moment
        the window crossed into next week. Narrow — post-migration docs
        carry `date` and match on priority 1 — but it is the same guard
        Home's strip is anchored to keep. */
  const weekStartKey = localWeekKey(parseLocalDate(todayKeyDerivation));
  const runWindow = useMemo(
    () =>
      resolveTrainingWindow({
        startDate: parseLocalDate(weekStartKey),
        days: 7,
        profile,
        programState,
        claimMap,
      }),
    [weekStartKey, profile, programState, claimMap]
  );
  const runSelectorCells: ProgrammeWeekSelectorCell[] = useMemo(
    () =>
      runWindow.map((d) => {
        const run = d.run;
        const hasRun = !!run.runDay;
        const status: ProgrammeWeekSelectorCell["status"] = !hasRun
          ? "rest"
          : run.isCompleted
            ? "completed"
            : run.status === "skipped"
              ? "skipped"
              : "upcoming";
        const date = parseLocalDate(d.dateKey);
        return {
          key: d.dateKey,
          // The narrow token, not the first letter of the short one — same
          // result, but it says "one-letter weekday" rather than leaving a
          // slice to be re-derived. Matches Home's strip: the letter row is
          // a fixed frame on both, so position disambiguates S/S and T/T.
          topLabel: format(date, "EEEEE"),
          center: String(date.getDate()),
          bottomLabel: hasRun ? runStripLabel(run.template, unit) : "",
          status,
          isToday: d.dateKey === todayKeyDerivation,
        };
      }),
    [runWindow, todayKeyDerivation, unit]
  );

  /* The SELECTED day for the command card — taken straight from the
     already-resolved week (the selector only ever selects a day in it), so
     there is no second resolver pass over the same window. `startUrl`
     already carries ?template=&scheduledRunId= when startable.

     The fallback for a stale `?rday` is TODAY, found by key rather than by
     index. On a calendar week index 0 is the week's first day (Monday), so
     an index-based fallback answers a stale link with the start of the week
     instead of the day the user is on. */
  const todayIdx = Math.max(
    0,
    runWindow.findIndex((d) => d.dateKey === todayKeyDerivation)
  );
  // Until the person picks a day, the tab opens on today's run, or on the
  // week's next one when today has none to start, as the Lift tab opens on
  // its next session. Derived on every render, so it follows the plan as it
  // loads rather than freezing on the first, empty, paint.
  const selectedDateKey =
    controlledDateKey ??
    chosenDateKey ??
    defaultRunDayKey(runWindow, todayKeyDerivation);
  // In the weeks after a marathon the plan keeps easy, a day with no run
  // asks for rest, not a free run.
  const selectedRestLine =
    currentMode === "race_prep"
      ? easyWeekRestLine(programState?.runPlan, selectedDateKey)
      : null;
  const selectedDay =
    runWindow.find((d) => d.dateKey === selectedDateKey) ?? runWindow[todayIdx];
  const motionSafe = useMotionSafe();
  const [prevRunDate, setPrevRunDate] = useState(selectedDay.dateKey);
  const [runDirection, setRunDirection] = useState<-1 | 0 | 1>(0);
  if (selectedDay.dateKey !== prevRunDate) {
    setRunDirection(selectedDay.dateKey > prevRunDate ? 1 : -1);
    setPrevRunDate(selectedDay.dateKey);
  }
  const selectedRun = selectedDay.run;
  const selectedSavedRunId = selectedRun.runDay?.id
    ? claimMap.get(selectedRun.runDay.id)?.claimedSavedRunId
    : undefined;

  // Run day-pager — swipe left/right across the run week to change the
  // selected day, mirroring the Lift tab's session swiper (shared
  // resolveDayPagerDelta thresholds). At the window boundary it does nothing
  // and the outer tab-swipe takes over via the data-swipe-pager contract on
  // the wrapper below.
  const runTouchStartRef = useRef({ x: 0, y: 0 });
  // Same reasoning as `selectedDay`: an unfound key resolves to today's
  // index, not to the start of the week, so a swipe after a stale link
  // continues from the day the card is actually showing.
  const selectedRunIdxRaw = runWindow.findIndex(
    (d) => d.dateKey === selectedDateKey
  );
  const selectedRunIdx = selectedRunIdxRaw >= 0 ? selectedRunIdxRaw : todayIdx;
  const handleRunTouchStart = (e: React.TouchEvent) => {
    runTouchStartRef.current = {
      x: e.touches[0].clientX,
      y: e.touches[0].clientY,
    };
  };
  const handleRunTouchEnd = (e: React.TouchEvent) => {
    const dx = e.changedTouches[0].clientX - runTouchStartRef.current.x;
    const dy = e.changedTouches[0].clientY - runTouchStartRef.current.y;
    const delta = resolveDayPagerDelta(
      dx,
      dy,
      selectedRunIdx,
      runWindow.length
    );
    if (delta !== 0) {
      haptic("light");
      selectRunDay(runWindow[selectedRunIdx + delta].dateKey);
    }
  };
  const selectedTemplate = selectedRun.template;
  const selectedIsRace = selectedTemplate?.type === "race";
  // Once the race is recorded its day is for rest: the card opens the race
  // and starts nothing.
  const raceDone = selectedIsRace && selectedRun.isCompleted;
  // Run21 (2): a long run that finishes at race pace says so, by the
  // launch's own gate.
  const selectedRacePace = racePaceWorkFor(
    selectedTemplate,
    profile,
    programState?.runPlan
  );
  // F3: the first hard session back from three weeks off is run by feel. A
  // tempo at the goal pace keeps the goal's.
  const selectedByFeel =
    selectedRacePace?.kind !== "tempo" &&
    firstHardBack(programState, selectedRun.runDay);
  const selectedName = nameWithOffer(
    runSessionName(selectedTemplate, selectedRacePace, unit),
    selectedRun.runDay
  );
  const selectedPurpose =
    selectedTemplate && selectedRun.runDay
      ? runSessionPresentation({
          type: selectedTemplate.type,
          templateId: selectedTemplate.id,
          currentWeek: programState?.runPlan?.currentWeek,
          totalWeeks: programState?.runPlan?.totalWeeks,
          shortBase: programState?.runPlan?.shortBase,
          distance:
            programState?.runPlan?.raceGoal?.distance ??
            profile.raceGoal?.distance,
          weekHasQuality: weekHoldsQuality(runDays, selectedRun.runDay.weekKey),
          racePace: selectedRacePace?.kind,
          inRecovery: isRecoveryRunDay(
            programState?.runPlan,
            selectedRun.runDay.date
          ),
          rolling: selectedRun.runDay.weekKey
            ? rollingContexts?.get(selectedRun.runDay.weekKey)
            : null,
          returning: returnRunWhy(
            selectedRun.runDay,
            runDays,
            returnSpokenOf(programState?.runPlan),
            unit,
            selectedByFeel
          ),
        })
      : { purpose: null, weekLabel: null };
  // Non-breaking spaces: on a narrow card the eyebrow breaks before the
  // date, never inside it ("Up next · Tue 27" over "Oct").
  const selectedDateLabel = format(
    parseLocalDate(selectedDateKey),
    // eslint-disable-next-line tropos/date-treatment -- this file is being reworded in a pass of its own; move this onto formatShortWeekdayDayMonth there
    "EEE d MMM"
  ).replace(/ /g, " ");
  // Adaptive Paces: the user's personalised pace for the selected session,
  // surfaced on the command card so the "made for you" pace is visible where
  // the run is started — not just in Settings. Band-first via the shared
  // sessionPaceDisplay rule (mirrors DayActionSheet). Null when there's no
  // benchmark (the run then shows distance/type only, as before), for
  // run-walk, which is run by feel (Run20 (5)), and for a time trial, whose
  // run is how its pace is found (Run24 (4)).
  const easyAdvice = easyRunAdvice(
    prescriptivePaceTableFromFitness(profile.runFitness)
  );
  const selectedPaceLabel: string | null = (() => {
    if (
      !selectedTemplate ||
      selectedByFeel ||
      isRunWalkTemplateId(selectedTemplate.id) ||
      isTimeTrialTemplateId(selectedTemplate.id)
    )
      return null;
    // A2: a tempo at the goal pace shows that pace, the one the run will
    // set, with or without a benchmark.
    if (selectedRacePace?.kind === "tempo") {
      return sessionPaceDisplay(
        { targetPace: Math.round(selectedRacePace.goalPaceS) },
        unit
      );
    }
    const table = prescriptivePaceTableFromFitness(profile.runFitness ?? null);
    if (!table) return null;
    return sessionPaceDisplay(
      resolveSessionPaces(selectedTemplate.type, table, {
        raceDistanceKey: raceDistanceKeyFromKm(
          selectedTemplate.config.targetDistanceKm
        ),
      }),
      unit
    );
  })();
  // Target HR zone for the selected session — the HR companion to the pace
  // (mirrors DayActionSheet). Measured max, else the age estimate; null when
  // neither, so the card just shows pace/type as before.
  const selectedHrItems: string[] = (() => {
    // The first hard run back is by feel: no pace, and no heart rate.
    if (!selectedTemplate || selectedByFeel) return [];
    const { maxHr } = profileMaxHr(profile);
    return targetHeartRateItems(selectedTemplate.type, maxHr, {
      raceDistanceKm: selectedTemplate.config.targetDistanceKm,
      short: true,
    });
  })();

  // Meta line for the selected run: the dose, the pace when there is one,
  // and the heart rate ("30 min · 112–147 bpm"). The title names the session
  // and the feel line above gives its effort in words, so neither the type
  // nor the zone's name is said again here; the day's sheet keeps them.
  const selectedRunMeta: string[] = (() => {
    if (!selectedTemplate) return [];
    const meta: string[] = [];
    // Run21 (5): a long run's minutes at the runner's own pace. The distance
    // and the minutes are two facts, as Home's hero has them, so the line can
    // break between them: as one they ran out of the card at large text.
    meta.push(
      ...runDoseLine(
        selectedTemplate,
        longRunPaceSPerKm(profile, programState?.runPlan),
        plannedIntervalPaceSPerKm(profile.runFitness),
        unit
      ).split(" · ")
    );
    if (selectedPaceLabel) meta.push(selectedPaceLabel);
    meta.push(...selectedHrItems);
    return meta;
  })();
  // Free-run fallback URL (Run.tsx parses ?type=freerun on mount).
  const FREE_RUN_URL = "/run?type=freerun";
  // Suppress the selected-day card when a race state-overlay hero already
  // owns today's slot AND today is what's selected — avoids a double CTA.
  const selectedIsToday = selectedDateKey === todayKeyDerivation;
  /* Today's planned session on a locked plan offers Pro (Q85), with a free
     run and a plan that is free beside it. Another day's still opens to be
     looked over; the race itself still starts. */
  const selectedLocked =
    planLocked && selectedIsToday && !!selectedTemplate && !selectedIsRace;
  const heroOwnsSelectedToday =
    selectedIsToday &&
    (heroState === "race-today" || heroState === "race-recent");

  // Selected-day card eyebrow — temporal status relative to the SELECTED
  // date (Due today / Tomorrow / Pending for a past-but-startable slot / Up
  // next for the first run still to do / Upcoming after it). The date is
  // the week's, above the card, where the day is picked and stays marked;
  // only a day with no run is named by it (selectedDateLabel).
  const selectedEyebrow = runCardStatus(
    selectedDateKey,
    { today: todayKeyDerivation, tomorrow: tomorrowKeyDerivation },
    runWindow
  );

  // Freeform hero data — last run from the recent-30-day window
  // + this week's bucket.
  //
  // PR-F: "This week" must match the actual current calendar
  // week, not "the most recent week with any runs." Previously
  // `weeklyData[weeklyData.length - 1]` returned whichever week
  // last had a run logged — so for users who hadn't run in 10
  // days, it labelled last week's data as "This week." Filter by
  // explicit weekKey match instead.
  const lastRun = runs[0] ?? null;
  const thisWeekKey = localWeekKey(new Date());
  const thisWeek = weeklyData.find((w) => w.week === thisWeekKey) ?? null;
  // The week's runs and distance as every week counts them (`weekDone`,
  // trainingWeek.ts); the bin above keeps the week's pace.
  const thisWeekDone = weekDone({
    weekKey: thisWeekKey,
    workouts: [],
    runs,
  });

  // Run9 R2-1: freeform's hero leads with a DESCRIPTIVE cadence line — not a
  // target or progress bar (that's the structure the model deliberately
  // drops). getFreeformCadence owns the copy rules: cold-start (no count),
  // lapsed (re-invite, never "0×"), or an N× cadence over the rolling window.
  // The window is bounded by useRunningStats(30) above, so "lapsed" only
  // surfaces for runs 4–~4.3 weeks old; older history reads as cold-start,
  // which shares the same invitational copy.
  const cadenceNow = useDayMoment();
  const freeformCadence = useMemo(
    () =>
      getFreeformCadence(
        runs.map((r) => r.completedAt),
        cadenceNow
      ),
    [runs, cadenceNow]
  );

  const modeLabel =
    currentMode === "rolling" && rollingGoal
      ? ROLLING_GOAL_NAMES[rollingGoal]
      : currentMode === "race_prep"
        ? "Race prep"
        : currentMode === "starter"
          ? "30-minute goal"
          : "Freeform";

  // Run8 PR1a — handleModeChange + handleSaveRaceGoal removed.
  // Mode + race goal writers moved to Settings (then /settings/training;
  // today the focused /settings/run-plan editor). See
  // `/root/.claude/plans/gentle-giggling-creek.md`.

  // PR-C + Run9 ENG(j): skip-recovery-early handler. Calls the
  // dedicated useProgram writer (`skipRecoveryEarly`) which resolves
  // the exit via `resolveRecoveryExit`: back to FREEFORM (plan +
  // raceGoal cleared) — the race is done and recorded — unless a
  // newer future race was set during recovery, in which case
  // race_prep is preserved and only the recovery phase clears.
  const recoveryBusyRef = useRef(false);
  const realignBusyRef = useRef(false);

  async function handleSkipRecoveryEarly(): Promise<void> {
    if (recoveryBusyRef.current) return;
    recoveryBusyRef.current = true;
    try {
      await skipRecoveryEarly();
      haptic("success");
    } catch (e) {
      haptic("error");
      logger.error("[handleSkipRecoveryEarly] failed", e);
      toast.error("Couldn’t end recovery early. Try again.");
    } finally {
      recoveryBusyRef.current = false;
    }
  }

  // Run9 phase-3 (Slice DE): in-tab Realign. Re-anchors the race plan to today
  // (keeping the race date) and toasts the timing result — compressed, or the
  // honest finish-safely line below the taper floor.
  async function handleRealign(): Promise<void> {
    if (realignBusyRef.current) return;
    realignBusyRef.current = true;
    try {
      const result = await realignRacePlan();
      // A refusal or a failed save has already been said by the writer.
      if (result.status === "applied" && raceGoal) {
        haptic("success");
        toast.success(
          realignResultMessage({
            timing: result.timing,
            distance: raceGoal.distance as RaceDistance,
            weeksLeft: result.weeksLeft,
          })
        );
      }
    } catch (e) {
      haptic("error");
      logger.error("[handleRealign] failed", e);
      toast.error("Couldn’t realign your race plan. Try again.");
    } finally {
      realignBusyRef.current = false;
    }
  }

  // Run8 PR1a — `selectedMode` collapsed into `currentMode`. The
  // visual-intent + showRaceForm layers existed only because the
  // mode pills + race-goal form lived on this surface. With both
  // removed, `currentMode` (the last-saved profile.runMode) is the
  // only source of truth for reads on this page.

  // B2: a week of few minutes runs fewer days than chosen, and says so.
  const runDaysLine = profile
    ? planRunDaysLine({
        profile,
        programState,
        recentLayoff,
        recentRuns,
        today: todayKeyDerivation,
      })
    : null;

  /** D3: run the race ahead easy, or take that back. */
  async function saveRaceEasy(easy: boolean): Promise<boolean> {
    if ((await setRaceEasy(easy)).status !== "applied") return false;
    toast.success(easy ? EASY_RACE_SAVED : EASY_RACE_UNDONE);
    return true;
  }

  /** The race card's and the ongoing plan's "Adjust this week". */
  function openAdjustWeek(): void {
    if (contextualPrompt === "fell-behind") void dismissFellBehindPrompt();
    // Opens on the intent chooser, not the nudge's preselected easier
    // preview.
    setAdjustInitialIntent(undefined);
    trackProgram("adjust_week_opened", { source: "cockpit" });
    setAdjustOpen(true);
  }

  // D2: what the plan is doing about something that hurts, or an illness,
  // until the person says it is better. Over the session card while the runs
  // are off, when there is no session to lead with; under it otherwise.
  const pauseNotice = pause && hasRunPlan && (
    <RunPauseBanner
      pause={pause}
      today={todayKeyDerivation}
      onAsk={openAdjustWeek}
    />
  );
  const runsOff = runsAreOff(pause);
  const onLadder = pause?.kind === "ladder";

  // The week's notices, drawn under the session card in every mode (DS4).
  const weekNotices = (
    <>
      {/* The lighter-week offer, the one decision for both sports (Q11):
          a week-level warning, so first. */}
      {lighterWeekNotice}

      {!runsOff && pauseNotice}

      {/* D4: Sunday's long run, for today; on Sunday, the way back once it
          is on tomorrow. Draws nothing on any other day, and offers nothing
          on a plan that waits on Pro. */}
      {hasRunPlan && (
        <LongRunNotice
          offer={planLocked ? null : longRunOffer}
          moved={movedToTomorrow(programState, todayKeyDerivation)}
          liftLine={mondayLift}
          unit={unit}
          onCarry={carryRunToMonday}
          onUndo={undoCarriedRun}
        />
      )}

      {/* Run7 Q6 + Q10: the banners, in severity-urgency order (warnings
          before info), on the shared <Banner> primitive — info = coral 6%,
          warning = amber 8%, no error variant (errors are toasts).
          State-derived banners (inRecovery, raceCompressed) stay
          non-dismissible; raceElapsed is action-prompting and dismissible
          per-week via localStorage. They sit under the day's session card
          (DS4, §14m rule 1), as Home's banners sit under its hero and the
          Lift tab's lighter week under its card: the card's top within
          260pt and its Start on the first screen whatever is showing. */}

      {/* Warning: race day has passed (the elapsed fallback). Dismissible
          per-week — once the user acknowledges, it stays hidden until
          Monday rollover when the dismissal key resets. Its button is the
          tab's way into the run plan editor while it shows. */}
      {raceElapsedBanner && (
        <Banner
          variant="warning"
          title={raceElapsedBanner.title}
          description={raceElapsedBanner.description}
          action={
            <Button
              variant="sport"
              fullWidth
              onClick={() => {
                haptic();
                navigate("/settings/run-plan", {
                  state: { backTo: "/program", backLabel: "Train" },
                });
              }}
            >
              Edit run plan
            </Button>
          }
          onDismiss={dismissRaceElapsedBanner}
          dismissLabel="Dismiss race elapsed banner"
        />
      )}

      {/* Run9 (k): the compressed-plan note moved OFF the banner stack into
          the persistent RaceHeader below (a calm note, not an amber banner),
          so it never competes with the actionable contextual-prompt slot. */}

      {/* Warning: race-day no-show. Hosts critical actions (Log race
          now / Set next race / Manage plan) so the banner
          itself is the affordance — not dismissible. Run9: gated by the
          single contextual-prompt slot (precedence over recovery-complete). */}
      {contextualPrompt === "no-show" && raceGoal && (
        <Banner
          variant="warning"
          title={raceTitle(raceGoal, todayKeyDerivation)}
          description="We marked this as no-show after 3 days with no log. Log it now if you ran it."
          action={
            /* One filled coral CTA per banner, the run's main action
               (DESIGN_GUIDE §14i: running CTAs are `sport`); the rest
               are secondary. */
            <div className="flex flex-col gap-2">
              <Button
                variant="sport"
                fullWidth
                onClick={() => {
                  if (raceDayRunDay?.id) {
                    haptic();
                    navigate(
                      `/run?scheduledRunId=${encodeURIComponent(raceDayRunDay.id)}`
                    );
                  }
                }}
              >
                Log race now
              </Button>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="secondary"
                  className={ACTION_PAIR}
                  onClick={() => {
                    haptic();
                    navigate("/settings/run-plan", {
                      state: { backTo: "/program", backLabel: "Train" },
                    });
                  }}
                >
                  Set next race
                </Button>
                <Button
                  variant="secondary"
                  className={ACTION_PAIR}
                  onClick={() => {
                    haptic();
                    navigate("/settings/run-plan", {
                      state: { backTo: "/program", backLabel: "Train" },
                    });
                  }}
                >
                  Manage plan
                </Button>
              </div>
            </div>
          }
        />
      )}

      {/* Warning: malformed plan (non-freeform mode with no scheduled
          runs and no race goal). Action-prompting but critical —
          dismissing would hide the only Configure plan entry point. */}
      {currentMode !== "freeform" && runsTarget === 0 && !raceGoal && (
        <Banner
          variant="warning"
          title="Configure your runs"
          description={
            currentMode === "starter"
              ? "Your 30-minute goal has no run days yet. Open Configure plan to add two or three."
              : currentMode === "rolling"
                ? "Your plan has no run days yet. Open Configure plan to add two or more."
                : `You’re on ${modeLabel.toLowerCase()} mode but no run days are scheduled. Open Configure plan to add them.`
          }
          action={
            <Button
              variant="sport"
              fullWidth
              onClick={() => {
                haptic();
                navigate("/settings/run-plan", {
                  state: { backTo: "/program", backLabel: "Train" },
                });
              }}
            >
              Configure plan
            </Button>
          }
        />
      )}

      {/* Info: recovery complete. Hosts critical "Set next race" /
          "Back to freeform" prompts — non-dismissible. Run9: gated by
          the single contextual-prompt slot (yields to no-show).
          RUN-L1: the second action is labelled for what the writer
          actually does post-Run9 — resolveRecoveryExit returns the
          user to freeform (the locked two-state model has no
          structured mode to switch to). */}
      {/* Run24 (3), deep dive D7: the plan offers what comes next rather
          than stopping: a plan with no race date (Run plan opens on it,
          Keep fit chosen), the next race, or no plan for now. */}
      {contextualPrompt === "recovery-complete" && (
        <Banner
          variant="info"
          title="Recovery complete"
          description="Keep your running going with a plan, or set your next race."
          action={
            <div className="flex flex-wrap gap-2">
              <Button
                variant="sport"
                className={ACTION_PAIR}
                onClick={() => {
                  haptic();
                  navigate(AFTER_RACE_PLAN_PATH);
                }}
              >
                Choose a plan
              </Button>
              <Button
                variant="secondary"
                className={ACTION_PAIR}
                onClick={() => {
                  haptic();
                  navigate("/settings/run-plan", {
                    state: { backTo: "/program", backLabel: "Train" },
                  });
                }}
              >
                Set next race
              </Button>
              <Button
                variant="ghost"
                className={ACTION_PAIR}
                onClick={handleSkipRecoveryEarly}
              >
                No plan for now
              </Button>
            </div>
          }
        />
      )}

      {/* Info: fell-behind (Run9 phase-3 Slice DE). Server flag set after a
          week under 50% of target. One calm prompt + one-tap Realign (keep the
          race date, re-plan from today) + a "my race moved" route to the date
          editor. Gated by the single contextual-prompt slot (yields to no-show
          + recovery-complete). */}
      {contextualPrompt === "fell-behind" && raceGoal && (
        <Banner
          variant="info"
          title="Last week didn’t go to plan"
          description={
            realignChanges
              ? "Realign keeps your race date and re-plans the remaining weeks from today."
              : recentLayoff === "detrained" || returnWeek
                ? PLAN_STARTS_HERE
                : WEEK_STAYS
          }
          action={
            <div className="flex flex-col gap-2">
              {/* Tinted, not filled: the session card's Start is the
                  screen's one filled button (DS4, §14m rule 21; §14i's
                  tinted run action). */}
              {realignChanges && (
                <Button
                  variant="sport-tinted"
                  fullWidth
                  onClick={handleRealign}
                >
                  Realign my plan
                </Button>
              )}
              {!realignChanges &&
                recentLayoff !== "detrained" &&
                !returnWeek && (
                  <Button
                    variant="sport-tinted"
                    fullWidth
                    onClick={() => {
                      haptic();
                      openAdjustWeek();
                    }}
                  >
                    Make this week easier
                  </Button>
                )}
              <Button
                variant="secondary"
                fullWidth
                onClick={() => {
                  haptic();
                  void dismissFellBehindPrompt();
                  navigate("/settings/run-plan", {
                    state: { backTo: "/program", backLabel: "Train" },
                  });
                }}
              >
                My race moved →
              </Button>
            </div>
          }
        />
      )}

      {/* D3: back from a break with every week left a taper week. The sheet
          asks whether they have been ill before it offers a thing. */}
      {contextualPrompt === "near-race" && nearRace && (
        <Banner
          variant="info"
          title={raceIsInLine(nearRace.daysToRace).replace(/\.$/, "")}
          description={nearRaceNote(nearRace)}
          action={
            <Button
              variant="sport-tinted"
              onClick={() => {
                haptic();
                setNearRaceOpen(true);
              }}
            >
              Decide about the race
            </Button>
          }
        />
      )}

      {/* D3: "Plan for three?" Taking it opens the run plan on that many
          days, and nothing changes until it is saved. */}
      {contextualPrompt === "plan-days" && daysOffer && (
        <Banner
          variant="info"
          title={plannedDaysCopy(daysOffer).title}
          description={plannedDaysCopy(daysOffer).body}
          action={
            <div className="flex flex-wrap gap-2">
              <Button
                variant="sport-tinted"
                className={ACTION_PAIR}
                onClick={() => {
                  haptic();
                  answerDays();
                  navigate(plannedDaysCopy(daysOffer).path, {
                    state: { backTo: "/program", backLabel: "Train" },
                  });
                }}
              >
                {plannedDaysCopy(daysOffer).accept}
              </Button>
              <Button
                variant="ghost"
                className={ACTION_PAIR}
                onClick={() => {
                  haptic("light");
                  answerDays();
                }}
              >
                Not now
              </Button>
            </div>
          }
        />
      )}

      {/* Info: in recovery (state-derived — visibility tracks
          runPlan.phase === "recovery"; user can't dismiss). */}
      {currentMode === "race_prep" && raceGoal && inRecovery && (
        <Banner
          variant="info"
          title={`Recovering · ${recoveryDaysLeft} day${recoveryDaysLeft === 1 ? "" : "s"} left`}
          description="Easy runs only until then, while your legs recover from the race."
          action={
            <Button variant="sport-tinted" onClick={handleSkipRecoveryEarly}>
              Skip recovery early
            </Button>
          }
        />
      )}

      {/* The same, once the next race is booked: the plan is that race's,
          and its first weeks stay easy. */}
      {currentMode === "race_prep" && raceGoal && !inRecovery && easyWeeks && (
        <Banner
          variant="info"
          title={easyWeeks.title}
          description={easyWeeks.description}
        />
      )}

      {/* Run9's starter goal reached: a plain Done and the next goal,
          offered once, the same card Home shows. */}
      {starterDoneShowing && profile.starterGoal?.startedOn && (
        <StarterDoneCard
          startedOn={profile.starterGoal.startedOn}
          navigate={navigate}
          answer={starterDoneAnswer}
        />
      )}
    </>
  );

  return (
    /* Run7 Q1: outer "Run training" coral container dropped — sections
       separated by vertical spacing alone. Run sub-tab is the contextual
       anchor; no need for a second container chrome around it. */
    <section aria-label="Run training" className="space-y-4">
      {/* The visible "Run training" coral section label (Run7 Q6) was removed
          to align the Run tab's vertical rhythm with the Lift tab: the Lift tab
          has no "Lift training" header above its content, so this label pushed
          the Run content ~one row out of step and made the page jump when
          toggling tabs. The active "Run" segment already names the section, and
          the `aria-label="Run training"` on the <section> above still provides
          the screen-reader landmark name — so no sr-only heading is needed here
          (an sr-only h2 as the first child of this `space-y-4` flow would also
          re-introduce a 16px top margin on the first visible row). */}

      {/* Run8 PR1a's section subtitle (mode + week-of-N + days-to-race, tap →
          /settings/training) was REMOVED here. It was fully redundant: the
          tab-aware page header (`programRunHeaderLine` in Program.tsx) now
          carries the same mode + week context ("Race prep · Marathon · Week
          2/20" / "30 minutes without stopping · Stage 3 of 9"), and the
          RaceCockpitCard below shows days-to-race. Worse, as a row directly above the day-selector it
          forced the Run selector's day circles ~33px lower than the Lift tab's
          (the selector also has a weekday-letter row the Lift one lacks), so
          the stepper visibly jumped when toggling tabs. The way into the
          editor is the race card's "Edit run plan", or the footer link when
          there is no race card. */}

      {/* ── Hero: freeform ──────────────────────────────────────────
          Start CTA + last-run + this-week summary lines. Empty
          state when the user has no recent runs.
          Run7 Q7: subtle coral 6% tint (was gradient 18%→8%), icon
          container coral ~10% (was 13%). Same treatment applied to
          the Next · Pending card below for visual coherence. */}
      {currentMode === "freeform" && (
        <div className="space-y-3">
          {/* DS3: the same session card the Lift tab and a planned run
              use, where a hand-built row carried a gradient "Go" pill.
              It leads the tab (DS4): the goal's progress follows it, with
              the week's notices between, as on the Lift tab. */}
          <SessionCommandCard
            eyebrow="Start a run"
            sport="run"
            title="Pick your pace today"
            description="Easy, tempo, long or just go."
            meta={[]}
            photo={secondarySession ? null : runPhoto(null, todayKeyDerivation)}
            figure={
              <img
                src={runPoseUrl(runPoseFor(undefined))}
                alt=""
                draggable={false}
                decoding="async"
                className="h-20 w-auto"
              />
            }
            primaryActionLabel="Start run"
            primaryActionVariant={secondarySession ? "secondary" : undefined}
            onPrimaryAction={() => {
              haptic();
              navigate("/run");
            }}
          />
          <div className="px-4">{runFormLink}</div>
          {weekNotices}
          <NonRaceGoalProgress
            goal={profile.nonRaceGoal}
            runs={runs}
            loading={runsLoading}
            failed={runsFailed}
          />

          {/* Recent runs. While they are read the block holds its own
              place: the shape it had on this account's last visit, or for
              an account the server knows has saved no session yet, the
              first-run sentence (`FreeRunRecent`). */}
          <FreeRunRecent
            loading={runsLoading}
            failed={runsFailed}
            cadence={freeformCadence}
            week={
              thisWeek
                ? {
                    metres: thisWeekDone.metres,
                    runs: thisWeekDone.runs,
                    avgPace: thisWeek.avgPace,
                  }
                : null
            }
            lastRun={lastRun}
            unit={unit}
            uid={storageUid}
            now={cadenceNow}
            weekKey={thisWeekKey}
            newAccount={noCountedSessionYet(profile)}
          />

          {/* Run9: the 30-minute goal, offered to a free runner who said
              they are new to running and has not had it. Opens Run plan on
              it; dismissed once. */}
          {runOffer === "starter" && (
            <Card tone="flat" className="@container flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  haptic();
                  navigate("/settings/run-plan?goal=starter");
                }}
                className="flex-1 flex items-center gap-3 text-left min-w-0"
                style={{ minHeight: 44 }}
              >
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-bold text-running-strong">
                    New to running?
                  </p>
                  <p className="text-base font-bold text-foreground">
                    Run {STARTER_GOAL_NAME}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    About nine weeks, from short runs with walks between.
                  </p>
                </div>
                <ChevronRight className="size-4 text-muted-foreground shrink-0 @max-[16em]:hidden" />
              </button>
              <IconButton
                variant="ghost"
                aria-label="Dismiss the 30-minute goal"
                icon={<X className="size-4" />}
                className="-my-2 -mr-2 shrink-0 text-muted-foreground"
                onClick={() => {
                  haptic();
                  dismissStarterOffer();
                }}
              />
            </Card>
          )}

          {/* Run24 (3), deep dive D7: a plan with no race date, offered to a
              free runner until dismissed (per account on this device). One
              offer shows at a time (`runOffer`): this one waits while the
              30-minute goal is offered and while the starter goal's Done
              shows, which offer their own next goal. */}
          {runOffer === "rolling" && (
            <Card tone="flat" className="@container flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  haptic();
                  navigate(AFTER_RACE_PLAN_PATH);
                }}
                className="flex-1 flex items-center gap-3 text-left min-w-0"
                style={{ minHeight: 44 }}
              >
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-bold text-running-strong">
                    Ongoing plan
                  </p>
                  <p className="text-base font-bold text-foreground">
                    Keep your running going
                  </p>
                  <p className="text-sm text-muted-foreground">
                    Keep fit, build to 5K or 10K, or get faster at 5K. A lighter
                    week every fourth.
                  </p>
                </div>
                <ChevronRight className="size-4 text-muted-foreground shrink-0 @max-[16em]:hidden" />
              </button>
              <IconButton
                variant="ghost"
                aria-label="Dismiss the plan with no race date"
                icon={<X className="size-4" />}
                className="-my-2 -mr-2 shrink-0 text-muted-foreground"
                onClick={() => {
                  haptic();
                  dismissRollingOffer();
                }}
              />
            </Card>
          )}

          {/* #975: one-time "Set a race goal" entry. Routes to the Race Goal
              Planner (/settings/run-plan). Dismissible; once a goal is set the
              mode flips to race_prep and this freeform block stops rendering.
              One offer at a time (`runOffer`): for someone with no race this
              one leads, unless their plan says otherwise. */}
          {runOffer === "race-goal" && (
            <Card tone="flat" className="@container flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  haptic();
                  navigate("/settings/run-plan", {
                    state: { backTo: "/program", backLabel: "Train" },
                  });
                }}
                className="flex-1 flex items-center gap-3 text-left min-w-0"
                style={{ minHeight: 44 }}
              >
                {/* DS3: a plain card, words first. The tinted trophy tile
                    it led with repeated the coral the eyebrow already
                    carries. */}
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-bold text-running-strong">
                    Set a race goal
                  </p>
                  <p className="text-base font-bold text-foreground">
                    Training for a race?
                  </p>
                  <p className="text-sm text-muted-foreground">
                    Pick a distance and date, and we’ll build the plan.
                  </p>
                </div>
                <ChevronRight className="size-4 text-muted-foreground shrink-0 @max-[16em]:hidden" />
              </button>
              <IconButton
                variant="ghost"
                aria-label="Dismiss set a race goal"
                icon={<X className="size-4" />}
                className="-my-2 -mr-2 shrink-0 text-muted-foreground"
                onClick={() => {
                  haptic();
                  dismissSetRaceGoal();
                }}
              />
            </Card>
          )}
        </div>
      )}

      {/* Run8 PR1a — the "Race prep not set up yet → Set race goal"
          inline form lives on /settings/run-plan now. The section
          subtitle above ("Race Prep · Set your race goal") deeplinks
          users there when their race_prep mode is missing a goal. */}

      {/* RaceCockpitCard (race progress identity) moved BELOW the selector +
          selected-day command card — see the "race progress" block further
          down. The actionable race-day / race-recent heroes stay on top. */}

      {/* ── Hero: race-today (T+0 — the race itself) ────────────────
          Run8 PR1c L14 + Run9 follow-on: race day is the culmination of the
          whole plan, not "just another Next run", so it gets its own
          celebratory hero instead of falling through to the generic Next card
          (which is suppressed for this state below). A race flag + "Start
          race" CTA (logs against the race-day slot — onRunCreated writes the
          recovery entry server-side, exactly as the no-show / race-recent
          paths do) + an overflow that opens the race day's own page
          for the DNF / DNS edge cases. */}
      {heroState === "race-today" && raceGoal && (
        <div className="w-full rounded-2xl border border-running/40 bg-card p-4 space-y-4 surface-flat">
          <div className="flex items-start gap-3">
            <RaceIcon
              className="mt-0.5 size-6 shrink-0 text-running"
              aria-hidden="true"
            />
            <div className="flex-1 min-w-0">
              <p className="text-xs font-bold text-running-strong">{goalDay}</p>
              <h2 className="mt-1 text-h1 font-extrabold text-foreground text-balance">
                {raceDistanceLabel(raceGoal.distance)} · Today
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                This is the one you’ve been training for. Good luck out there.
              </p>
            </div>
            {/* Overflow → the race day's own page, with its DNF / DNS
                (PR1d). */}
            <IconButton
              onClick={() => {
                haptic();
                openRunPage(raceDayRunDay?.date);
              }}
              aria-label={
                ownGoal
                  ? "More options for this run"
                  : "More options for race day"
              }
              icon={<MoreHorizontal aria-hidden="true" />}
              className="shrink-0 -mr-2 -mt-1"
            />
          </div>
          <Button
            variant="sport"
            size="lg"
            fullWidth
            leftIcon={<Play className="size-4" fill="currentColor" />}
            onClick={() => {
              haptic();
              navigate(
                raceDayRunDay?.id
                  ? `/run?scheduledRunId=${encodeURIComponent(raceDayRunDay.id)}`
                  : "/run"
              );
            }}
          >
            {goalDayStart(raceGoal)}
          </Button>
        </div>
      )}

      {/* ── Hero: race-recent ("did you race?") ─────────────────────
          Run9 (l): T+1..T+3 after the race date, before the server's
          dailyRaceReconciliationSweep flips the slot to race_no_show.
          A finisher who hasn't logged yet must NOT be nagged with a
          "catch-up" Start card on the elapsed race slot — so this calm
          prompt OCCUPIES the operational slot (the Next card below is
          suppressed for this state) and offers the two honest answers:
            • Log it → log the race against the race-day slot; onRunCreated
              writes the recovery entry server-side and the recovery hero
              takes over.
            • I didn't race → dismiss for the rest of the window; the
              server owns the race_no_show flip at T+3 (PR-L — the client
              never writes that status). */}
      {heroState === "race-recent" && raceGoal && !raceRecentDismissed && (
        <div className="w-full rounded-2xl border border-transparent bg-card p-4 space-y-3 surface-flat">
          <div className="flex items-start gap-3">
            <RunIcon
              className="mt-0.5 size-5 shrink-0 text-running"
              aria-hidden="true"
            />
            <div className="flex-1 min-w-0">
              <p className="text-xs font-semibold mb-0.5 text-running-strong">
                {goalDayQuestion(raceGoal)}
              </p>
              <p className="text-sm font-bold text-foreground">
                {raceDistanceLabel(raceGoal.distance)}
                {" · "}
                {raceDaysAgoLabel(raceGoal.targetDate, todayKeyDerivation)}
              </p>
              <p className="text-micro text-muted-foreground">
                Log it to start your recovery week, or let us know if you sat
                this one out.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="sport"
              className={ACTION_PAIR}
              onClick={() => {
                haptic();
                navigate(
                  raceDayRunDay?.id
                    ? `/run?scheduledRunId=${encodeURIComponent(raceDayRunDay.id)}`
                    : "/run"
                );
              }}
            >
              Log it
            </Button>
            <Button
              variant="secondary"
              className={ACTION_PAIR}
              onClick={() => {
                haptic();
                dismissRaceRecent();
              }}
            >
              {ownGoal ? "I didn’t run it" : "I didn’t race"}
            </Button>
          </div>
        </div>
      )}

      {/* ── Run-week selector + selected-day command card ───────────────
          The single Run day-navigator (date-pinned, ADR-0002), sharing the
          Lift tab's visual language and vertical position. It DRIVES the
          card below: tap a day → that day's command card. Non-freeform only —
          freeform has no scheduled runs ("start whenever"); its hero above
          owns the Start CTA. */}
      {currentMode !== "freeform" && (
        <div
          className="space-y-3"
          data-swipe-pager
          data-swipe-at-start={selectedRunIdx <= 0}
          data-swipe-at-end={selectedRunIdx >= runWindow.length - 1}
          onTouchStart={handleRunTouchStart}
          onTouchEnd={handleRunTouchEnd}
        >
          {!unifiedMode && (
            <ProgrammeWeekSelector
              sport="run"
              ariaLabel="Run week"
              cells={runSelectorCells}
              /* The RESOLVED day, not the raw state. A stale `?rday` falls
                 back to today for the command card below, and passing the
                 unresolved key here left the strip with nothing highlighted
                 while the card showed today — the two halves of one control
                 disagreeing about what is selected. */
              selectedKey={selectedDay.dateKey}
              onSelect={selectRunDay}
            />
          )}

          {runsOff && !pauseSaidAbove && pauseNotice}

          {/* The selected-day command card. Suppressed only when a race
              state-overlay hero (race-today / race-recent) already owns
              today's slot AND today is selected — the selector still lets
              the user browse other days. */}
          {/* Another day's card follows its height over 240 ms, so the
              plan's card below moves with it: a run day's card is 100 px
              taller than a lift day's, and the plan's card jumped by that
              at every tap (the owner's recording, 1 December 2026). The
              words change at once: a day is picked too often to wait on. */}
          {!heroOwnsSelectedToday &&
            !(
              hideNonRunDayCard &&
              !(selectedRun.isStartable && !selectedRun.isCompleted) &&
              !selectedRun.isCompleted &&
              selectedRun.status !== "skipped"
            ) && (
              <FollowHeight>
                <m.div
                  /* On its photograph the card stays up from day to day, as
                     the Lift tab's does (`SessionPhotoCard`). */
                  key={secondarySession ? selectedDay.dateKey : "card"}
                  initial={
                    runDirection === 0 || !secondarySession
                      ? false
                      : motionSafe({ opacity: 0.45, x: runDirection * 14 })
                  }
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ duration: DURATION_FAST, ease: EASE_OUT }}
                >
                  {selectedRun.isStartable && !selectedRun.isCompleted ? (
                    <div className="space-y-2">
                      <SessionCommandCard
                        sport="run"
                        turn={{
                          day: selectedDay.dateKey,
                          direction: runDirection,
                        }}
                        photo={
                          secondarySession
                            ? null
                            : runPhoto(selectedTemplate?.type, selectedDateKey)
                        }
                        figure={
                          <img
                            src={runPoseUrl(runPoseFor(selectedTemplate?.type))}
                            alt=""
                            draggable={false}
                            decoding="async"
                            className="h-20 w-auto"
                          />
                        }
                        eyebrow={selectedEyebrow}
                        title={selectedName}
                        /* Run21 (2): the session's one feel line. Its shape
                     is "What it is", in "Why this run" below. */
                        description={
                          selectedLocked
                            ? "Your race plan is part of Pro. Race day and the runs you record stay free."
                            : selectedByFeel
                              ? FIRST_HARD_BACK_LINE
                              : selectedTemplate
                                ? runSessionAbout(selectedTemplate, {
                                    racePace: selectedRacePace,
                                    timedForNow: isTimedLongRun(
                                      selectedRun?.runDay
                                    ),
                                    easyAdvice,
                                  }).feel
                                : undefined
                        }
                        /* No plan position ("Base · week 1 of 10"): the page
                     header, the race card's date line and its rail say
                     it already. */
                        meta={selectedRunMeta}
                        /* Today's run starts from here, straight into the run, as
                     the Lift tab's Start begins its workout and Home's
                     Start does (`startOnArrival`). Another day's opens the
                     run's own card to look it over (secondary ArrowRight rather
                     than a filled Play button so future days read calmly). */
                        /* A locked day leads with the run that is free, as
                     Home does; Pro is beside it, under its lock. */
                        primaryActionIcon={
                          !selectedIsToday ? (
                            <ArrowRight className="size-4" aria-hidden="true" />
                          ) : undefined
                        }
                        primaryActionVariant={
                          !selectedLocked &&
                          (!selectedIsToday || secondarySession)
                            ? "secondary"
                            : undefined
                        }
                        primaryActionLabel={
                          selectedLocked
                            ? "Free run"
                            : selectedIsToday
                              ? selectedIsRace
                                ? "Start race"
                                : "Start run"
                              : selectedIsRace
                                ? "View race"
                                : "View run"
                        }
                        onPrimaryAction={() => {
                          haptic();
                          // startUrl carries ?template=&scheduledRunId= so the run
                          // fulfils this exact planned slot (claim-map binding).
                          const url =
                            (!selectedLocked && selectedRun.startUrl) ||
                            FREE_RUN_URL;
                          if (selectedIsToday) unlockSpeech();
                          navigate(
                            selectedIsToday ? withStartOnArrival(url) : url
                          );
                        }}
                        onManage={() => {
                          haptic();
                          openRunPage(selectedDateKey);
                        }}
                      />
                      {!selectedLocked && (
                        <OfferedTrialButton
                          run={selectedRun.runDay}
                          onSwap={overrideRunDay}
                        />
                      )}
                      {selectedLocked && (
                        <div className="flex flex-wrap gap-2">
                          <Button
                            variant="secondary"
                            className="flex-auto max-w-full"
                            onClick={() => {
                              haptic();
                              trackPaywall("paywall_cta_clicked", {
                                source: "race_plan",
                              });
                              navigate(RACE_PLAN_UPGRADE_PATH);
                            }}
                          >
                            <Lock className="size-4" aria-hidden="true" />
                            {proCtaLabel}
                          </Button>
                          <Button
                            variant="secondary"
                            className="flex-auto max-w-full"
                            onClick={() => {
                              haptic();
                              navigate("/settings/run-plan");
                            }}
                          >
                            Change to a free plan
                          </Button>
                        </div>
                      )}
                      {unifiedMode ? (
                        <div className="flex flex-wrap items-start gap-x-5 px-3 [&>details[open]]:basis-full">
                          <RunPlanPurpose
                            purpose={selectedPurpose.purpose}
                            template={
                              selectedTemplate &&
                              withPlannedRest(
                                selectedTemplate,
                                plannedIntervalPaceSPerKm(profile.runFitness)
                              )
                            }
                            racePace={selectedRacePace}
                            easyAdvice={easyAdvice}
                            run={selectedRun.runDay}
                            runDays={runDays}
                          />
                          {runFormLink}
                        </div>
                      ) : (
                        <div className="divide-y divide-border/40 rounded-2xl border border-transparent bg-card px-3.5 surface-flat">
                          <RunPlanPurpose
                            purpose={selectedPurpose.purpose}
                            template={
                              selectedTemplate &&
                              withPlannedRest(
                                selectedTemplate,
                                plannedIntervalPaceSPerKm(profile.runFitness)
                              )
                            }
                            racePace={selectedRacePace}
                            easyAdvice={easyAdvice}
                            run={selectedRun.runDay}
                            runDays={runDays}
                          />
                          {/* Secondary: an ad-hoc run that does NOT fulfil the
                              plan slot. A locked day offers it above. */}
                          {!selectedLocked && (
                            <Button
                              variant="ghost"
                              fullWidth
                              className="justify-between px-0 text-xs font-medium text-muted-foreground hover:text-foreground"
                              onClick={() => {
                                haptic();
                                navigate(FREE_RUN_URL);
                              }}
                            >
                              <span className="inline-flex items-center gap-2">
                                <RunIcon
                                  className="size-3.5 text-running-strong"
                                  aria-hidden="true"
                                />
                                Start free run instead
                              </span>
                              <ChevronRight
                                className="size-4 shrink-0 text-muted-foreground"
                                aria-hidden="true"
                              />
                            </Button>
                          )}
                        </div>
                      )}
                    </div>
                  ) : (
                    // No startable run on the selected day: done, skipped, or
                    // nothing planned. The same card as a planned run, so every
                    // day is drawn at one size, as the Lift tab's are; it
                    // offers a free run, except once the race is run or while
                    // the runs are off.
                    <SessionCommandCard
                      sport="run"
                      turn={{
                        day: selectedDay.dateKey,
                        direction: runDirection,
                      }}
                      photo={
                        secondarySession
                          ? null
                          : selectedRun.isCompleted ||
                              selectedRun.status === "skipped"
                            ? runPhoto(selectedTemplate?.type, selectedDateKey)
                            : selectedDay.scheduleType === "lift"
                              ? runPhoto(null, selectedDateKey)
                              : restPhoto(selectedDateKey)
                      }
                      figure={
                        <img
                          src={runPoseUrl("run-easy")}
                          alt=""
                          draggable={false}
                          decoding="async"
                          className="h-20 w-auto"
                        />
                      }
                      eyebrow={
                        selectedRun.isCompleted
                          ? "Done"
                          : selectedRun.status === "skipped"
                            ? skippedRunLabel(selectedRun.runDay)
                            : selectedDateLabel
                      }
                      title={
                        selectedRun.isCompleted ||
                        selectedRun.status === "skipped"
                          ? selectedName
                          : selectedDay.scheduleType === "lift"
                            ? // Run-scope card, but the day is not a rest day:
                              // Home names it a lift day.
                              "Lift day"
                            : "Rest day"
                      }
                      description={
                        raceDone
                          ? selectedIsToday
                            ? "Rest now and let your legs recover."
                            : undefined
                          : selectedRun.isCompleted
                            ? "Add another whenever you like."
                            : selectedRun.status === "skipped"
                              ? "You can still head out."
                              : selectedDay.scheduleType === "lift"
                                ? runsOff
                                  ? "No run on this day."
                                  : (selectedRestLine ??
                                    "Head out for a free run if you like.")
                                : runsOff
                                  ? "Nothing to do today."
                                  : (selectedRestLine ??
                                    "Head out whenever you like.")
                      }
                      meta={[]}
                      primaryActionLabel={
                        raceDone || (runsOff && !selectedRun.isCompleted)
                          ? undefined
                          : "Start free run"
                      }
                      primaryActionVariant={
                        secondarySession ||
                        (selectedRestLine && !selectedRun.isCompleted)
                          ? "secondary"
                          : undefined
                      }
                      onPrimaryAction={() => {
                        haptic();
                        navigate(FREE_RUN_URL);
                      }}
                      onManage={
                        selectedRun.status === "skipped" ||
                        selectedRun.isCompleted
                          ? () => {
                              haptic();
                              openRunPage(selectedDateKey);
                            }
                          : undefined
                      }
                      action={
                        selectedRun.isCompleted && selectedSavedRunId ? (
                          <div className="space-y-2">
                            <Button
                              variant="secondary"
                              className="text-base"
                              fullWidth
                              onClick={() => {
                                haptic();
                                navigate(`/run/${selectedSavedRunId}`);
                              }}
                            >
                              View this run
                            </Button>
                            {!raceDone && (
                              <Button
                                variant="ghost"
                                fullWidth
                                onClick={() => {
                                  haptic();
                                  navigate(FREE_RUN_URL);
                                }}
                              >
                                Start free run
                              </Button>
                            )}
                          </div>
                        ) : undefined
                      }
                    />
                  )}
                </m.div>
              </FollowHeight>
            )}

          {weekNotices}

          {/* The starter goal's week, where a race plan has its card. */}
          {starterView && (
            <StarterGoalCard
              progress={starterView}
              paused={!!pause}
              repeat={
                repeats || (repeatOffered && !easeNudgeVisible)
                  ? (repeat) => void repeatWeek(repeat)
                  : null
              }
              onAdjustWeek={openAdjustWeek}
            />
          )}

          {/* Run24 (3): a plan with no race date's card, where a race plan
              has its own, with the weeks ahead. */}
          {currentMode === "rolling" && rollingGoal && (
            <RollingPlanCard
              goal={rollingGoal}
              profile={profile}
              programState={programState}
              recentLayoff={recentLayoff}
              recentRuns={recentRuns}
              monthRuns={monthRuns}
              today={todayKeyDerivation}
              onAdjustWeek={openAdjustWeek}
            />
          )}

          {/* Race progress identity card — moved BELOW the selected-day card
              (cockpit reorder). Race-prep only; the actionable race-day /
              race-recent heroes stay on top. */}
          {showRaceCard && raceCockpitVM && (
            <RaceCockpitCard
              distanceLabel={raceCockpitVM.distanceLabel}
              eventName={raceCockpitVM.eventName ?? undefined}
              targetDate={raceCockpitVM.targetDate}
              daysToRace={raceCockpitVM.daysToRace}
              // On the ladder the plan's weeks stand still: which one it is
              // says nothing of the runs.
              currentWeek={onLadder ? null : raceCockpitVM.currentWeek}
              totalWeeks={onLadder ? null : raceCockpitVM.totalWeeks}
              phaseLabel={onLadder ? null : raceCockpitVM.phaseLabel}
              phaseWeeks={onLadder ? undefined : raceCockpitVM.phaseWeeks}
              inTaper={raceCockpitVM.inTaper && !runsOff}
              returning={firstWeekBack && !runsOff}
              easing={
                onLadder || runsOff
                  ? null
                  : easingWeekName(
                      programState?.runPlan,
                      localWeekKey(parseLocalDate(todayKeyDerivation))
                    )
              }
              compressed={raceCockpitVM.compressed}
              /* belowFloor implies compressed but must be surfaced
                   separately — the compressed copy describes interval work
                   trimmed and a long-run progression shortened, and a
                   below-floor plan has neither. The view model has carried
                   this since it was added for exactly that reason; only this
                   hop was missing, so the card fell through to the compressed
                   branch and described training the plan does not contain. */
              belowFloor={raceCockpitVM.belowFloor}
              noBuild={raceCockpitVM.noBuild}
              /* PR4 cross-link — the PROFILE copy is canonical for the
                   catalogue binding (runPlan.raceGoal is the schedule's
                   snapshot and doesn't carry it). */
              raceSpaceId={profile.raceGoal?.eventSpaceId}
              hideSocialRows={unifiedMode}
              hideWeekCount={unifiedMode}
              onRaceStrategy={
                unifiedMode &&
                !raceIsEasy &&
                currentMode === "race_prep" &&
                raceGoal &&
                isRoadDistance(raceGoal.distance)
                  ? () => {
                      haptic("light");
                      setShowRaceStrategy(true);
                    }
                  : undefined
              }
              /* R23: the plan's coming weeks, a week a row. */
              weeksAhead={
                <>
                  {/* Not in a taper, whose runs get shorter. */}
                  {runDaysLine && !raceCockpitVM.inTaper && (
                    <p className="text-sm text-muted-foreground">
                      {runDaysLine}
                    </p>
                  )}
                  <RaceWeeksAhead
                    profile={profile}
                    programState={programState}
                    recentLayoff={recentLayoff}
                    recentRuns={recentRuns}
                    today={todayKeyDerivation}
                  />
                </>
              }
              /* Run13 (RUN-02): the standing, proactive week adjustment,
                   not gated on falling behind. Hidden in recovery and just
                   after the race, which own their own flows. Opening clears
                   a pending fell-behind prompt first (Run9c, one primary
                   action). */
              onAdjustWeek={
                !inRecovery && !recoveryEnded ? openAdjustWeek : undefined
              }
              onEdit={() => {
                haptic();
                navigate("/settings/run-plan", {
                  state: { backTo: "/program", backLabel: "Train" },
                });
              }}
            />
          )}

          {/* A7 — race execution card: A/B/C goals + negative-split table.
              Self-gates to taper + race week (raceDayPlanVisible) and to
              having at least one time to pace from (goal or benchmark).
              `targetTimeS` reads the PROFILE copy — the canonical store for
              the goal time (runPlan.raceGoal is the schedule's snapshot and
              doesn't carry it). */}
          {/* Run26 (2): an ultra or a trail race is run by effort, so it
              gets no pace table. */}
          {/* D3: a race to be run easy has its own card in the plan's place. */}
          {currentMode === "race_prep" && raceIsEasy && !raceElapsed && (
            <EasyRaceCard onRaceIt={() => void saveRaceEasy(false)} />
          )}
          {currentMode === "race_prep" &&
            !raceIsEasy &&
            raceGoal &&
            isRoadDistance(raceGoal.distance) &&
            !sizesLongRunsInTime(raceGoal) &&
            !raceElapsed &&
            // Nothing to pace or pack for until the runs are back.
            !runsOff &&
            raceCockpitVM && (
              <RaceDayPlanCard
                distance={raceGoal.distance}
                targetTimeS={profile.raceGoal?.targetTimeS ?? null}
                runFitness={profile.runFitness ?? null}
                recentWeeklyKm={
                  !runsLoading && !runsFailed
                    ? recentRunningContext(
                        runs,
                        parseLocalDate(todayKeyDerivation)
                      ).averageWeeklyKm
                    : null
                }
                currentWeek={programState?.runPlan?.currentWeek ?? null}
                totalWeeks={programState?.runPlan?.totalWeeks ?? null}
                beforeBreak={easedBack}
              />
            )}

          {/* Run14: the ease-week nudge, under the race card whose Adjust
              this week row it opens preselected. It has already run all
              its scope + suppression rules in the pure module. */}
          {/* A6: the post-ease bounce line — one factual sentence the week
              after an applied easier week. Informational, no actions; the
              nudge machinery stays independently available. */}
          {postEaseBounce && (
            <p className="text-xs text-muted-foreground px-1">
              {postEaseBounce === "recovered"
                ? "Your latest tempo was inside its pace window. One run does not tell the whole story; the plan is unchanged."
                : postEaseBounce === "above_window"
                  ? "Your latest tempo was faster than its pace window. The plan is unchanged."
                  : "Your latest tempo was slower than its pace window. Adjust this week, on your race plan, can ease it."}
            </p>
          )}

          {easeNudgeVisible && easeNudgeTrigger && (
            <EaseWeekNudgeCard
              trigger={easeNudgeTrigger}
              repeat={canRepeat}
              count={easeNudgeCount}
              total={easeNudgeTotal}
              evidence={
                easeNudge.show && easeNudge.trigger === "short_sessions"
                  ? easeNudge.evidence
                  : undefined
              }
              unit={unit}
              onEase={() => {
                haptic();
                trackProgram("ease_week_nudge_applied");
                if (canRepeat) {
                  void repeatWeek(true);
                  return;
                }
                setAdjustInitialIntent("easier");
                setAdjustOpen(true);
              }}
              onDismiss={() => {
                haptic();
                setDismissedWeekKey(profile.uid, thisWeekKeyForDismissal);
                setEaseNudgeDismissed(dismissalScope);
                trackProgram("ease_week_nudge_dismissed");
              }}
            />
          )}

          {/* E2: the starter goal's own card says this for its plan. */}
          {repeats && !starterView && (
            <div className="flex flex-wrap items-center justify-between gap-x-3 rounded-xl bg-card px-4 py-1 surface-flat">
              <p className="py-2 text-sm text-foreground">
                Next week is this week again.
              </p>
              <Button
                variant="ghost"
                className="-mx-4"
                onClick={() => void repeatWeek(false)}
              >
                Move on instead
              </Button>
            </div>
          )}

          {allRunsDone && (
            <div className="flex items-center justify-center gap-1.5 rounded-xl bg-card p-3 text-center text-sm text-foreground surface-flat">
              <Check
                className="size-4 text-running-strong"
                aria-hidden="true"
              />
              <span className="font-medium">All runs done this week</span>
            </div>
          )}
        </div>
      )}

      {/* Cross-training & anytime race pacing tools — hidden in unified mode
          where Cross-training lives in Train's + Quick start sheet and Race
          pacing & fueling lives inside the Race card. */}
      {!unifiedMode && (
        <div className="flex flex-wrap items-center justify-center gap-x-1 pt-1">
          <Button
            variant="ghost"
            onClick={() => {
              haptic("light");
              setShowCrossTraining(true);
            }}
          >
            <BikeIcon className="size-4 text-running" aria-hidden="true" />
            {weekCrossTraining.totalMinutes > 0 ? (
              <span>
                Cross-training ·{" "}
                <span className="font-mono tabular-nums">
                  {weekCrossTraining.totalMinutes} min
                </span>
              </span>
            ) : (
              "Cross-training"
            )}
          </Button>
          {currentMode === "race_prep" &&
            raceGoal &&
            isRoadDistance(raceGoal.distance) && (
              <Button
                variant="ghost"
                onClick={() => {
                  haptic("light");
                  setShowRaceStrategy(true);
                }}
              >
                <Timer className="size-4 text-running" aria-hidden="true" />
                Race pacing &amp; fuelling
              </Button>
            )}
        </div>
      )}

      {/* The way into the run plan editor (/settings/run-plan) when there
          is no race card or race-elapsed banner to carry it: a free
          runner, and a race plan that is over or recovering with no such
          banner showing. With either on screen, its own "Edit run plan" is
          the one way in. */}
      {!showRaceCard && !raceElapsedBanner && (
        <div className="flex justify-end pt-2 border-t border-border/30">
          <Button
            variant="ghost"
            onClick={() => {
              haptic();
              navigate("/settings/run-plan", {
                state: { backTo: "/program", backLabel: "Train" },
              });
            }}
            className="gap-0.5 px-2 -my-1 -mr-1 text-xs font-medium text-muted-foreground hover:text-foreground"
          >
            Edit run plan
            <ChevronRight className="size-3.5" />
          </Button>
        </div>
      )}

      {/* Run13 (RUN-02): proactive week-adjustment sheet. Eng1 call 17:
          a plan with no race date and the starter goal open it from the
          ease-week nudge too. D1: a plan with no race date has its own row
          for it, since a week is crowded with or without a race. */}
      {(raceGoal || hasRunPlan) && (
        <AdjustWeekSheet
          open={adjustOpen || adjustAsked}
          unit={unit}
          onClose={closeAdjust}
          newRunnerUntil={newRunnerUntil}
          newRunnerBuildFrom={planNewRunnerBuildFrom(programState?.runPlan)}
          heldLong={heldLong}
          initialIntent={adjustInitialIntent}
          runDays={runDays}
          hasRace={currentMode === "race_prep" && !!raceGoal}
          crowdedWeek={crowdedWeek}
          weekSchedule={profile.weekSchedule ?? []}
          applyCrowdedWeek={applyCrowdedWeek}
          revertCrowdedWeek={revertCrowdedWeek}
          pause={pause}
          changeRunPause={changeRunPause}
          takesBack={takesBack}
          askedReason={
            searchParams.get(ADJUST_WEEK_PARAM) === "ill" && !pause
              ? "ill"
              : undefined
          }
          // D3: in race week the race is the next question, whether the runs
          // have just come off or just come back.
          onRunPauseChanged={(change) => {
            const isRaceWeek =
              !!raceGoal &&
              differenceInCalendarDays(
                parseLocalDate(raceGoal.targetDate),
                parseLocalDate(todayKeyDerivation)
              ) <= SYMPTOM_FREE_DAYS;
            if (
              isRaceWeek &&
              (change.kind === "better" ||
                (change.kind === "pause" && runsAreOff({ kind: change.pause })))
            )
              setNearRaceOpen(true);
          }}
          applyEaseWeek={applyEaseWeek}
          revertEaseWeek={revertEaseWeek}
          // The snapshot's own week guard is the truth about whether Undo
          // will work, so the affordance is gated on the same comparison the
          // server makes rather than on mere presence — a snapshot stranded
          // by a rollover would otherwise offer an Undo that always refuses.
          // The run week it was taken in, not the lift week's number: a
          // quiet week held the number and kept the old Undo, and "Start
          // next week" moved it and lost this week's (`reductionWeek.ts`).
          easedThisWeek={!!programState && easeIsThisWeeks(programState)}
          // A6's eased-week marker is the sheet's own job, keyed by uid.
          uid={profile.uid}
        />
      )}
      {nearRace && (
        <NearRaceSheet
          open={nearRaceOpen || nearRaceAsked}
          onClose={closeNearRace}
          race={nearRace}
          onRunEasy={async () => {
            if (!(await saveRaceEasy(true)))
              throw new Error("The race wasn’t set to easy");
          }}
          onEditPlan={(path) => {
            if (pendingFellBehind) void dismissFellBehindPrompt();
            navigate(path, {
              state: { backTo: "/program", backLabel: "Train" },
            });
          }}
          onNotNow={async () => {}}
          surface={null}
        />
      )}
      <RunFormSheet open={runFormOpen} onOpenChange={setRunFormOpen} />
      {showCrossTraining && (
        <Suspense fallback={null}>
          <CrossTrainingSheet
            open
            onClose={() => setShowCrossTraining(false)}
            uid={storageUid}
            weightKg={profile.weightKg ?? null}
            defaultDateKey={todayKeyDerivation}
          />
        </Suspense>
      )}
      {showRaceStrategy && (
        <Suspense fallback={null}>
          <RaceStrategySheet
            open
            onClose={() => setShowRaceStrategy(false)}
            initialDistance={
              raceGoal && isRoadDistance(raceGoal.distance)
                ? raceGoal.distance
                : "half"
            }
            initialTargetTimeS={profile.raceGoal?.targetTimeS ?? null}
            /* The race card plans this race: no other distances on offer,
               and what is set stays set for it. */
            race={
              raceGoal && isRoadDistance(raceGoal.distance)
                ? {
                    distance: raceGoal.distance,
                    name: raceGoal.eventName?.trim() || null,
                    dateKey: raceGoal.targetDate,
                  }
                : null
            }
          />
        </Suspense>
      )}
    </section>
  );
}

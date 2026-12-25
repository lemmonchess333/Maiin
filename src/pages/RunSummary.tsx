import CompletionExtras from "@/components/workout/CompletionExtras";
import { hillsOver, type RunHills } from "@/lib/workHills";
import SessionBadge from "@/components/workout/SessionBadge";
import RecoveryFoodButton from "@/components/workout/RecoveryFoodButton";
import OptionalSummaryBoundary from "@/components/OptionalSummaryBoundary";
import { recoveryFoodPath } from "@/lib/recoveryFood";
import SectionHeading from "@/components/ui/SectionHeading";
import { cn } from "@/lib/utils";
import {
  useState,
  useEffect,
  useId,
  useMemo,
  useRef,
  useSyncExternalStore,
  Suspense,
} from "react";
import { useLocation, useNavigate, Navigate } from "react-router-dom";
import { readString, writeString } from "@/lib/localStore";
import { lazyRetry } from "@/lib/lazyRetry";
import { doc } from "firebase/firestore";
import { updateDocGuarded } from "@/lib/firestoreWrite";
import {
  queueDurableWrite,
  pendingDocumentWrites,
  subscribeQueuedWrites,
  queuedWritesVersion,
  flushQueue,
} from "@/lib/offlineQueue";
import EditDistance from "@/components/run/EditDistance";
import FinishFlight from "@/components/run/FinishFlight";
import { useFinishFlight } from "@/hooks/useFinishFlight";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { routeCarriesFlight } from "@/lib/finishFlight";
import { afterOverlayLeaves } from "@/lib/backDismiss";
import { auth, db } from "../lib/firebase";
import { localDateString } from "../lib/dateHelpers";
import { racePlanWeek, racePlanWeekLabel } from "../lib/racePlanWeek";
import { resolveRunPlan } from "../lib/runPlanResolver";
import { spaceDef } from "@/features/spaces/spaceDefs";
import { useAuth } from "../lib/auth";
import { useOnlineStatus } from "../hooks/useOnlineStatus";
import { logger } from "../lib/logger";
import { appErrorMessage } from "@/lib/callableErrors";
import {
  detectBestEfforts,
  toGPX,
  estimateRunCalories,
  splitPointRange,
} from "../lib/gps";
import { clipRouteEnds, DEFAULT_CLIP_METERS } from "@/lib/shareCard/polyline";
import { postedActivityId, type SessionShareAction } from "../lib/sessionPost";
import type { GPSPoint, Split } from "../lib/gps";
import type { RunConfig } from "../components/run/RunSetupModal";
import RunMap from "../components/run/RunMapLazy";
import FinishFigure from "@/components/workout/FinishFigure";
import FinishHero from "@/components/workout/FinishHero";
import {
  finishKicker,
  finishRegister,
  rewardLine,
  rewardSentence,
  type RewardLineContext,
} from "@/lib/finishMoment";
import { runPoseFor, runPoseUrl } from "@/lib/runPoses";
import { formatClock, joinFacts } from "@/utils/formatters";
import { haptic } from "@/lib/haptic";
import { goBackOr } from "@/lib/backNavigation";
import SegmentedControl from "../components/ui/SegmentedControl";
import SplitsTable from "../components/run/SplitsTable";
import BestEffortsCard from "../components/run/BestEffortsCard";
import RunResultsCard from "../components/run/RunResultsCard";
import { useRunSegmentEfforts } from "@/hooks/useRunSegmentEfforts";
import { FINISH_SEGMENT_WAIT_MS, segmentPlacings } from "@/lib/segments";
import {
  runPlacings,
  type PlacedRun,
  type RunPlacing,
} from "@/lib/runPlacings";
import { holdPlacedRun } from "@/lib/runPlacingHistory";
import ElevationProfile from "../components/analytics/ElevationProfile";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { CALORIE_UNIT, formatCalories } from "@/utils/formatNutrition";
import { calculatePaceTrend, type PaceTrendResult } from "../lib/paceTrends";
import { readRunHistory, type SavedRun } from "../lib/savedRuns";
import PaceInsightCard from "../components/run/PaceInsightCard";
import {
  usePaceInsightFromRuns,
  type PaceInsightRun,
} from "../hooks/usePaceInsight";
import { usePrivacyZones } from "../hooks/usePrivacyZones";
import { applyPrivacyZones, type PrivacyZone } from "../lib/privacyZones";
import { useShoes } from "../hooks/useShoes";
import { useProgram } from "../features/program/useProgram";
import { datedRuns } from "../features/program/fetchRecentLayoff";
import { isStarterPlanRunning } from "../features/program/programMaintenance";
import {
  asksRanAll,
  RAN_ALL_OPTIONS,
  RAN_ALL_QUESTION,
} from "../features/program/ranAllOfIt";
import type { RanAll } from "../types/run";
import { changeStands } from "../features/program/programOutcome";
import { getAdherenceLabel, runTemplateIdOf } from "../lib/runPlanMetadata";
import { RUN_TEMPLATES } from "../lib/workoutTemplates";
import { plannedRunVerdict, workPaceSeconds } from "../lib/plannedRunVerdict";
import { pinnedWorkPace } from "../lib/runSegments";
import type { WorkPortion } from "../hooks/useSessionPlayer";
import type { RunLapSplit } from "@/lib/runLaps";
import { paceMinSec, distanceLabel2, distanceValue } from "../lib/runLabels";
import { splitsForDisplay } from "../lib/gps";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import { useIsDarkTheme } from "@/hooks/useIsDarkTheme";
import {
  distanceIn,
  type DistanceUnit,
  paceUnitLabel,
  distanceUnitLabel,
  elevationUnitLabel,
} from "@/lib/distanceUnits";
import RunStatGrid from "@/components/run/RunStatGrid";
import HeartRateSummaryCard from "@/components/run/HeartRateSummaryCard";
import { useWeekPulse, type PendingRun } from "../hooks/useWeekPulse";
import {
  allocateRunId,
  completeRun,
  earlierRunHistory,
  runDay,
  runStart,
  runPostRoute,
  type FinishedRun,
} from "@/lib/runCompletion";
import {
  earlierSessions,
  isFirstOfSport,
  isFirstSession,
  type EarlierSessions,
} from "@/lib/firstSession";
import {
  runPostMoments,
  type PostMoment,
  type RunHistory,
  type StreakChange,
} from "@/lib/postMoments";
import { useStreaks } from "@/features/streaks/useStreaks";
import {
  RUN_NAME_MAX,
  runNameOf,
  runNameTemplate,
  runPostName,
} from "@/lib/runName";
import { racePaceWorkFor } from "@/lib/racePace";
import { isPaceEligible, isVolumeEligible } from "../lib/runStatsEligibility";
import {
  runPlanFacts,
  runPlanFinished,
  type RunPlanFacts,
} from "@/lib/runPlanFacts";
import { useDismissOnce } from "@/hooks/useDismissOnce";
import { starterDoneKey } from "@/features/program/starterProgress";
import { STARTER_STAGES } from "@/features/program/starterPlan";
import { predictedRaceTimesFromFitness } from "@/lib/runPaces";
import { startDayKey } from "@/lib/startDay";
import type { FinishedSession } from "@/lib/anniversaries";
import AnniversaryGate from "@/components/workout/AnniversaryGate";
import { goalRaceRecord, isGoalRaceRun } from "@/lib/racePrediction";
import { elapsedSecondsOf, raceSeconds, runTimeStat } from "@/lib/runElapsed";
import { useRacePredictionLog } from "@/hooks/useRacePredictionLog";
import RacePredictionResult from "@/components/run/RacePredictionResult";
import { clearStoredRun, readStoredRun } from "../lib/runResumeStorage";
import type { RunSessionIdentity } from "@/lib/runSessionIdentity";
import { useConnectedTrainingPrefs } from "@/hooks/useConnectedTrainingPrefs";
import {
  clearHeartRateSession,
  getHeartRateSession,
  getRecoveredHeartRateSession,
} from "@/lib/heartRateSession";
import {
  heartRateCoverageBand,
  summarizeHeartRate,
  type HeartRateSample,
} from "@/lib/hrZones";
import { profileMaxHr } from "@/lib/maxHeartRate";
import { queueHealthWorkoutExport } from "@/lib/healthWorkoutExport";
import { clearWatchRunSession } from "@/lib/watchRunBridge";
import { queueWatchRunSyncStatus } from "@/lib/watchRunSyncStatus";
import { announceRouteShare, exportTrace, shareGpx } from "@/lib/shareRoute";
import { toast } from "@/lib/toast";
import { track as trackLifecycle } from "@/lib/lifecycleAnalytics";
import {
  WifiOff,
  Check,
  CheckCircle,
  Trophy,
  ChevronLeft,
  AlertCircle,
  Pencil,
  Share,
} from "lucide-react";
import PaceLegend from "@/components/run/PaceLegend";
import MapDisc from "@/components/run/MapDisc";
import { BackButton } from "@/components/ui/BackButton";
import RunRouteMapOverlays from "@/components/run/RunRouteMapOverlays";
import { ConfirmDialog } from "../components/ui/ConfirmDialog";
import {
  canExportGpx,
  canShowDiscard,
  unsizedRunHeading,
  hasUnsavedFieldEdits,
  canShowDone,
  canShowNormalSave,
  canShowRetrySave,
  canShowSaveAnyway,
  canShowShare,
  getInvalidRunReason,
  isOutdoorGpsRun,
  requiresManualDistance,
  type InvalidRunReason,
  type SaveStatus,
} from "../lib/runGuards";
import { getDistanceComparison } from "@/lib/funComparisons";
import { elevationLabel, runTemplateName } from "@/lib/runLabels";
import { formatDayMonthYear } from "@/utils/formatters";
import { gradeAdjustedPace } from "../lib/gradeAdjustedPace";

/** Why a save stopped short when the privacy zones could not be checked
 *  (offline before they had loaded, or the read refused). Shown in the
 *  Retry banner, under "Couldn't save your run". */
const PRIVACY_ZONES_UNCHECKED =
  "Privacy zones are cut from the route before it’s saved, and they couldn’t be checked. Try again when you’re online.";

/* Reusable retry banner. Shown above the action row on a save
 * failure. Uses the semantic warning Banner primitive rather than
 * running coral so error states don't cross sport-coding or drop
 * secondary text contrast on a tinted wash. */
function RetryBanner({
  error,
  onRetry,
}: {
  error: string | null;
  onRetry: () => void;
}) {
  return (
    <Banner
      variant="warning"
      icon={<AlertCircle className="size-[18px]" aria-hidden="true" />}
      title="Couldn’t save your run"
      description={error || "Couldn’t save this run."}
      action={
        <Button variant="primary" className="shrink-0" onClick={onRetry}>
          Retry
        </Button>
      }
    />
  );
}

/* Focused review card for runs that fall below the
 * isInvalidRun thresholds (under 50m or under 30s). Replaces the
 * weak `distance===0 && elapsed<30 && !saved` guard the file used
 * to carry. Restrained / informational styling — no destructive red
 * on the title; the run was simply too short, not broken.
 *
 * Saving anyway does NOT promote the run to the full summary —
 * InvalidRunReview owns its own saved-state UI ("Saved anyway" +
 * Done). Sharing / GPX export / map / charts are deliberately absent
 * because none of them make sense for sub-50m noise. */
// An optional detail, loaded on its own: from its own file, so it brings
// only the card and not the workout finish screen it once shared a file with.
const WeekPulseView = lazyRetry(() => import("@/components/WeekPulseView"), {
  reloadOnChunkError: false,
});
const RunFinishWeek = lazyRetry(
  () => import("@/components/run/RunFinishWeek"),
  { reloadOnChunkError: false }
);
/* A finished plan's weeks and the starter goal's next goals come with a
   plan's reward only, a few times in a runner's life: loaded then. */
const PlanWeeksBar = lazyRetry(() => import("@/components/run/PlanWeeksBar"), {
  reloadOnChunkError: false,
});
const StarterNextGoals = lazyRetry(
  () => import("@/components/run/StarterNextGoals"),
  { reloadOnChunkError: false }
);
const SavedSessionKudos = lazyRetry(
  () => import("@/components/social/SavedSessionKudos"),
  { reloadOnChunkError: false }
);
const RunFlyoverModal = lazyRetry(
  () => import("@/components/run/RunFlyoverModal"),
  { reloadOnChunkError: false }
);
import ShareCardSheet from "@/components/share/ShareCardSheetLazy";
import CircleShareSheet from "@/components/social/CircleShareSheetLazy";
import { loadShareCardSheet } from "@/components/share/loadShareCardSheet";
import { loadCircleShareSheet } from "@/components/social/loadCircleShareSheet";
import { useLoadAhead } from "@/hooks/useLoadAhead";

/** The two sheets behind Share, fetched once the screen has settled. */
const SHEETS_AHEAD = [loadShareCardSheet, loadCircleShareSheet];

interface InvalidRunReviewProps {
  unit: DistanceUnit;
  distanceKm: number;
  elapsedSeconds: number;
  formatTime: (s: number) => string;
  outdoorGps: boolean;
  /** Drives the body-copy variant. 'too-short' is the original
   *  shipped reason; 'too-fast' surfaces when the user fat-fingers
   *  the manual distance input (typing 20 instead of 2.0). */
  reason: InvalidRunReason;
  saveStatus: SaveStatus;
  saveError: string | null;
  isOnline: boolean;
  pendingSync: boolean;
  /** Set when the run came from treadmill / manual flows so the
   *  Edit distance affordance only surfaces for runs whose
   *  distance was user-typed (and therefore correctable). Outdoor
   *  GPS runs aren't editable from this screen — the distance
   *  came from a sensor, not a typo. */
  canEditDistance: boolean;
  onSave: () => void;
  onDiscard: () => void;
  onDone: () => void;
  onEditDistance: (newDistanceMeters: number) => void;
}

function InvalidRunReview({
  unit,
  distanceKm,
  elapsedSeconds,
  formatTime,
  outdoorGps,
  reason,
  saveStatus,
  saveError,
  isOnline,
  pendingSync,
  canEditDistance,
  onSave,
  onDiscard,
  onDone,
  onEditDistance,
}: InvalidRunReviewProps) {
  const formattedDuration = formatTime(elapsedSeconds);
  const formattedDistance = `${distanceIn(distanceKm * 1000, unit).toFixed(2)} ${unit}`;
  const showSaveAnyway = canShowSaveAnyway({ isInvalid: true, saveStatus });
  const showDiscard = canShowDiscard({ saveStatus });
  const showRetry = canShowRetrySave({ saveStatus });
  const showDone = canShowDone({ saveStatus });
  const isSaved = saveStatus === "saved";

  /* Heading + body are reason-aware before save and saved-aware after.
     Saved includes an offline local write, so it must not claim that
     the run is already on the server. The offline sync note stays below.
     Heading priority: saved > too-fast > too-short. Body mirrors.
     'too-fast' only fires for manual-distance modes (treadmill /
     manual) when the implied speed exceeds 12 m/s — the canonical
     fat-finger case. */
  const heading = isSaved
    ? "Saved"
    : reason === "too-fast"
      ? "Check the distance"
      : "Run too short";
  const bodyCopy = isSaved
    ? null
    : reason === "too-fast"
      ? `We recorded ${formattedDuration} and ${formattedDistance}, which works out faster than a sprint. Was the distance different?`
      : outdoorGps
        ? `We recorded ${formattedDuration} and ${formattedDistance}. This may have happened before GPS locked.`
        : `We recorded ${formattedDuration} and ${formattedDistance}. This is below the minimum distance or duration for a normal summary.`;

  return (
    <div className="mx-4 mt-3 mb-6 p-4 rounded-2xl bg-card space-y-3 surface-flat">
      {/* Announce the saved heading without repeating the pre-save warning. */}
      <div className="space-y-2" aria-live="polite">
        <p className="text-base font-semibold text-foreground">{heading}</p>
        {bodyCopy && (
          <p className="text-sm text-muted-foreground leading-relaxed">
            {bodyCopy}
          </p>
        )}
      </div>

      {showRetry && <RetryBanner error={saveError} onRetry={onSave} />}

      {showDone && (
        <div className="space-y-3 pt-1">
          {/* Drop the redundant online "Saved anyway." note now that
              the heading is the authoritative saved state. The
              offline variant stays — it conveys real sync status the
              heading copy doesn't. */}
          {pendingSync && (
            <p className="text-xs text-muted-foreground text-center">
              {isOnline
                ? "Saved on this phone · waiting to sync."
                : "Saved on this phone. Syncs when you’re back online."}
            </p>
          )}
          <Button
            variant="secondary"
            fullWidth
            onClick={onDone}
            leftIcon={<CheckCircle size={16} aria-hidden="true" />}
          >
            Done
          </Button>
        </div>
      )}

      {/* Edit-distance affordance — surfaces only for treadmill /
          manual runs in pre-saved state. The most useful action
          for a fat-finger 'too-fast' (e.g. typed 20 instead of 2.0)
          is correcting the typo, not discarding or saving wrong
          data. Outdoor GPS runs are skipped because the distance
          came from a sensor — there's no typo to correct. When the
          edit produces a valid run, RunSummary's parent re-derives
          isInvalid from the new distance and the user lands on
          the normal valid summary path. */}
      {canEditDistance && (showSaveAnyway || showDiscard) && (
        <div className="pt-1">
          <EditDistance
            unit={unit}
            distanceKm={distanceKm}
            onCommit={onEditDistance}
          />
        </div>
      )}

      {(showSaveAnyway || showDiscard) && (
        <div className="space-y-2 pt-1">
          {showSaveAnyway && (
            <Button
              variant="secondary"
              fullWidth
              onClick={onSave}
              disabled={saveStatus === "saving"}
            >
              {saveStatus === "saving" ? "Saving…" : "Save anyway"}
            </Button>
          )}
          {showDiscard && (
            <Button variant="destructive-tinted" fullWidth onClick={onDiscard}>
              Discard
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

interface RunData {
  identity?: RunSessionIdentity | null;
  recordingStartedAt?: number | null;
  finishedAt?: number;
  watchRevision?: number;
  watchCompanionUsed?: boolean;
  savedRun?: {
    uid: string;
    id: string;
    notes: string;
    relativeEffort: "easier" | "matched" | "harder" | null;
    ranAll?: RanAll | null;
    /** The name the run was saved and posted under. */
    name?: string;
  };
  points: GPSPoint[];
  distance: number;
  elapsed: number;
  splits: Split[];
  elevationGain: number;
  runConfig?: RunConfig | null;
  intervalData?: RunConfig["intervals"];
  // PR H (audit P1 #9): route-quality metrics computed in Run.tsx
  // at finish time. Null for non-GPS sources (treadmill / manual).
  routeQuality?: import("../lib/routeQuality").RouteQuality | null;
  /** The time and distance in the session's work segments
   *  (`useSessionPlayer`), null for a run with none. */
  workPortion?: WorkPortion | null;
  /** F3: the hills in them (`hillsOver`). */
  workHills?: RunHills | null;
  /** Per-interval or manual lap splits captured during the run. */
  lapSplits?: RunLapSplit[];
}

export default function RunSummary() {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, profile } = useAuth();
  const recoveryUid = user?.uid;
  const {
    prefs: connectedPrefs,
    loading: connectedPrefsLoading,
    failed: connectedPrefsFailed,
  } = useConnectedTrainingPrefs();
  const recoveredState = useMemo<RunData | null>(() => {
    if (location.state || !recoveryUid) return null;
    const stored = readStoredRun(recoveryUid);
    if (stored?.phase !== "finished" || !stored.finish) return null;
    return {
      ...stored.finish,
      identity: stored.identity ?? null,
      recordingStartedAt: stored.recordingStartedAt ?? null,
      watchRevision: stored.watchRevision,
      points: stored.points,
      runConfig: stored.config,
    };
  }, [location.state, recoveryUid]);
  const routeState = location.state as RunData | null;
  const state =
    routeState?.identity && user?.uid && routeState.identity.uid !== user.uid
      ? null
      : (routeState ?? recoveredState);
  const [heartRatePreview, setHeartRatePreview] =
    useState<ReturnType<typeof summarizeHeartRate>>(null);
  // The max the zones are drawn on: measured, else the age estimate
  // (`profileMaxHr`, the one reading every zone in the app uses).
  const { maxHr: profileMax } = profileMaxHr(profile);
  // In-memory only (cleared automatically on unmount) so Export GPX can still
  // emit Garmin gpxtpx:hr extensions after Save clears the session store.
  const capturedHeartRateSamplesRef = useRef<HeartRateSample[]>([]);
  useEffect(() => {
    // Any run with a session: the Watch reads outdoor runs, and a paired
    // Bluetooth sensor any run, the treadmill's too. With no readings the
    // summary is null and no card shows, as the save below decides.
    if (!user?.uid || !state?.identity || state.identity.uid !== user.uid)
      return;
    let active = true;
    void getRecoveredHeartRateSession(user.uid, state.identity.sessionId)
      .then(async ({ samples, activeIntervals }) => {
        if (!active) return;
        if (samples.length > 0) capturedHeartRateSamplesRef.current = samples;
        const maxHr = profileMax;
        const summary = summarizeHeartRate(
          samples,
          activeIntervals,
          maxHr,
          state.elapsed
        );
        if (summary) {
          const { computeAerobicDecoupling } =
            await import("@/lib/aerobicDecoupling");
          if (!active) return;
          const decoupling = computeAerobicDecoupling({
            samples,
            activeIntervals,
            points: state.points ?? [],
            plan: state.runConfig,
            movingSecondsOverride: state.elapsed,
          });
          setHeartRatePreview(
            decoupling ? { ...summary, decoupling } : summary
          );
        }
      })
      .catch((error) =>
        logger.warn("[RunSummary] Heart rate unavailable", error)
      );
    return () => {
      active = false;
    };
  }, [
    user?.uid,
    state?.identity,
    state?.elapsed,
    state?.points,
    state?.runConfig,
    profileMax,
  ]);
  const unit = useDistanceUnit();
  // The basemap follows the theme on screen, not the profile field.
  const darkTheme = useIsDarkTheme();
  const receipt = state?.savedRun?.uid === user?.uid ? state?.savedRun : null;
  const runOwnerRef = useRef(user?.uid);
  const {
    zones: privacyZones,
    loading: privacyZonesLoading,
    error: privacyZonesError,
    confirmZones: confirmPrivacyZones,
  } = usePrivacyZones();
  const { isOnline } = useOnlineStatus();
  const { updateMileage, defaultShoe } = useShoes();
  // PR-J Q2 chunk B2: completeRunDay deleted. The saved-run write
  // alone is the completion signal now — derivation (Q1 P27)
  // surfaces ✅ via the claim map when a matching saved run lands.
  // `skipRunDay` is retained for the "skip" affordance in the
  // reconciliation card; `markManualComplete` covers the
  // "yes I did do this scheduled run" reconciliation path
  // (Q5 P74 — DayActionSheet's contextual hint).
  const { markManualComplete, skipRunDay, programState } = useProgram();
  /* The streak a run's post measures against (Soc15), and whether it is
     the first session, as the first Save found them: a retry finds the run
     already in the streak. Null until then. */
  const { streakWithDay } = useStreaks();
  /* What the saved run's post says happened, and the earlier runs it was
     measured against: the finish's reward or summary is picked from them
     (DS4 call 3). Null until this screen saves the run. */
  /* When the screen opened: the kicker's end time for a run that kept
     no finish time. */
  const [openedAt] = useState(() => Date.now());
  const [finishFacts, setFinishFacts] = useState<{
    moments: PostMoment[];
    history: RunHistory | null;
    /** The account's first run though it has lifted before. */
    firstOfSport: boolean;
    /** Where its 1K, 5K and 10K placed among the runner's own (Run29). */
    placings: RunPlacing[];
    /** The plan this run finished, as it stood at the save: its length,
     *  for the reward's bar of weeks, and whether it was the starter goal,
     *  whose next goals the reward offers. Null when it finished none. */
    planFinish: { weeks: number; starter: boolean } | null;
  } | null>(null);
  const atFirstSave = useRef<{
    streak: StreakChange | null;
    firstSession: boolean;
  } | null>(null);
  /* The run as an anniversary reads it (App1 Q58), once it is saved. */
  const [anniversaryRun, setAnniversaryRun] = useState<FinishedSession | null>(
    null
  );
  // P3-1: reconciliation choice — 'pending' until the user picks,
  // then 'completed' / 'skipped' / 'dismissed' once they do.
  //
  // P3-1 follow-up: the dismissal persists across mounts of the
  // same saved run via localStorage keyed on the Firestore docId
  // (captured after addDoc resolves below). Re-visits don't
  // re-fire the prompt for an already-decided run.
  const [reconciliation, setReconciliation] = useState<
    "pending" | "completed" | "skipped" | "dismissed"
  >("pending");
  const [reconciliationBusy, setReconciliationBusy] = useState(false);
  const reconciliationBusyRef = useRef(false);
  const updatingRef = useRef(false);
  const [savedRunId, setSavedRunId] = useState<string | null>(
    receipt?.id ?? null
  );
  const runIdRef = useRef<string | null>(
    receipt?.id ?? state?.identity?.runId ?? null
  );
  const savingRef = useRef(false);
  useSyncExternalStore(
    subscribeQueuedWrites,
    queuedWritesVersion,
    queuedWritesVersion
  );
  const pendingSync =
    !!user?.uid &&
    !!savedRunId &&
    pendingDocumentWrites(user.uid, `users/${user.uid}/runs`).some(
      (entry) => entry.id === savedRunId
    );
  /* What the notes and effort fields held at the moment the run was
     written. Both stay editable after saving, but the Save button is gone
     by then and Done only navigates — so a correction typed at that point
     was silently dropped. Comparing against this is what tells the two
     apart: unchanged since the write (nothing to do) versus edited after
     it (an update the user is owed). */
  const [savedFields, setSavedFields] = useState<{
    notes: string;
    relativeEffort: "easier" | "matched" | "harder" | null;
    ranAll: RanAll | null;
  } | null>(
    receipt
      ? {
          notes: receipt.notes,
          relativeEffort: receipt.relativeEffort,
          ranAll: receipt.ranAll ?? null,
        }
      : null
  );
  const [updating, setUpdating] = useState(false);
  const [selectedSplitKm, setSelectedSplitKm] = useState<number | null>(null);
  const [scrubPoint, setScrubPoint] = useState<GPSPoint | null>(null);
  const [flyoverOpen, setFlyoverOpen] = useState(false);
  /* The flight the finish opens on (`useFinishFlight`), decided from the
     run as it arrived. */
  const reducedMotion = useReducedMotion();
  const flight = useFinishFlight(() =>
    state
      ? {
          finishedAt: state.finishedAt,
          now: openedAt,
          saved: !!receipt,
          outdoorGps: isOutdoorGpsRun(state.runConfig),
          distanceM: state.distance,
          isOnline,
          reducedMotion,
          visible: document.visibilityState === "visible",
        }
      : null
  );
  const mapContainerRef = useRef<HTMLDivElement>(null);
  /* The finish screen's share action. A chain resumed after a failure sets
     it again for the same run id, and sessionPost remembers a run's post
     by that id, so the run is never posted twice. */
  const [shareAction, setShareAction] = useState<
    SessionShareAction | undefined
  >();
  /* Must run once per saved run, however many times the chain is resumed
     after a failure: a second call double-counts the distance. */
  const mileageAppliedRef = useRef(false);

  // Pull dismissal state from localStorage whenever the saved-run
  // id arrives. The doc id is the natural unique key — different
  // off-plan runs for the same scheduled slot still each get one
  // prompt-then-quiet cycle. Read while rendering, once per id (React's
  // "adjust state during render" idiom), so a run already decided never
  // paints the prompt for a commit before it hides.
  const [dismissalReadFor, setDismissalReadFor] = useState<string | null>(null);
  if (savedRunId && dismissalReadFor !== savedRunId) {
    setDismissalReadFor(savedRunId);
    // Unavailable storage (private mode, blocked) reads as not dismissed:
    // the prompt re-fires per mount and the user can dismiss again. Same
    // end state, just one extra tap in the rare error path.
    if (readString(`tropos:reconcileDismissed:${savedRunId}`) === "1")
      setReconciliation("dismissed");
  }
  const [shareOpen, setShareOpen] = useState(false);
  useLoadAhead(SHEETS_AHEAD);
  // CIRCLE-SESSION-01 — explicit summary-only Circle share, offered
  // only after a PLANNED run is saved. The sheet mounts lazily so its
  // Goal Space reads never fire unless the user taps the action.
  const [circleShareOpen, setCircleShareOpen] = useState(false);
  /* Save flow state. Replaces a single `saved: boolean` so the UI can
     distinguish "still working", "succeeded", and "failed — retry".
     A toast was the only failure signal previously; on Safari PWA the
     toast can race-render behind the bottom chrome and the user is
     left without feedback. The `error` state drives an inline banner
     above the action stack with a Retry button. `saved` is kept as a
     derived const so out-of-scope readers (the H1 copy, the
     'Run saved' confirmation strip, the offline notice) keep working
     without rippling the migration through every condition in
     this commit. */
  const [saveStatus, setSaveStatus] = useState<SaveStatus>(
    receipt ? "saved" : "idle"
  );
  const [saveError, setSaveError] = useState<string | null>(null);
  const saved = saveStatus === "saved";
  /* Done replaces Save run, pinned last (Pol1). The button that had focus
     goes with the save, so focus moves to Done, unless something else on
     the screen already holds it. */
  const doneRef = useRef<HTMLButtonElement>(null);
  const doneShown = canShowDone({ saveStatus });
  useEffect(() => {
    if (!doneShown) return;
    const active = document.activeElement;
    if (!active || active === document.body)
      doneRef.current?.focus({ preventScroll: true });
  }, [doneShown]);
  const [notes, setNotes] = useState(receipt?.notes ?? "");
  /* RUN-03: optional one-tap post-run effort signal ("how did it feel vs
     what you expected?"). Structured so the engine can later distinguish
     "completed, felt easy" from "completed, too hard" — notes no longer
     carry the whole reflection burden. Null = skipped (never required).
     Deliberately NOT fed into the performance score (that would need the
     trainingLoad-standalone lock revisited); v1 is a stored calibration
     signal only. */
  const [relativeEffort, setRelativeEffort] = useState<
    "easier" | "matched" | "harder" | null
  >(receipt?.relativeEffort ?? null);
  /* "Did you run all of it?", asked after a run-walk or non-stop session:
     what moves the run-walk ladder on (`countsForLadder`). Null while
     unanswered, as saved. */
  const [ranAll, setRanAll] = useState<RanAll | null>(receipt?.ranAll ?? null);
  /* The run's name as typed in its field; null until the runner types,
     so the field shows the name the run was given (`runPostName`) and
     follows it while the plan and profile load. */
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false);
  /* Sprint 3 Edit-distance: when the user corrects a fat-fingered
     manual / treadmill distance from InvalidRunReview, the new
     value overrides state.distance for every downstream
     derivation (avgPace, invalidReason, runData on save). Null
     means "use the original recorded distance". Outdoor GPS runs
     never hit this path — the distance came from a sensor. */
  const [editedDistanceMeters, setEditedDistanceMeters] = useState<
    number | null
  >(null);

  // Fetch past runs ONCE per account — feeds both the pace-trend badge and
  // the pace-insight card, one query for two consumers. Hardened with a
  // cancelled flag + try/catch so an unmount mid-flight or a failed read
  // can't setState on a dead component or leave the insight loading
  // forever. The run on this screen is handed to both separately (and
  // dropped from the history by id), so the read does not follow it.
  // Following it would read every run the account has, routes and all,
  // again on every corrected distance and on the save.
  const uid = user?.uid;
  const hasRun = state != null;
  const [historyRead, setHistoryRead] = useState<{
    uid: string;
    runs: SavedRun[];
    /** The whole history (readRunHistory): the post's firsts and bests are
     *  claimed only from that; the pace widgets read the runs either way. */
    known: boolean;
  } | null>(null);
  useEffect(() => {
    if (!uid || !hasRun) return;
    let cancelled = false;
    (async () => {
      /* Saved runs carry their source and validity fields, so paceTrends
         can exclude treadmill / manual / invalid / savedAnyway records — a
         treadmill 2:38/km can't masquerade as a PR against historical
         outdoor runs. */
      const { runs, known } = await readRunHistory(uid);
      if (!cancelled) setHistoryRead({ uid, runs, known });
    })();
    return () => {
      cancelled = true;
    };
  }, [uid, hasRun]);
  /* Whether the account had a session before this run, for its post's
     "First session on Tropos" (Soc15): two documents a kind, read once as
     the screen opens. Null until known, and whenever it can't be. */
  const earlierSessionRef = useRef<EarlierSessions | null>(null);
  const ownRunId = state?.identity?.runId ?? receipt?.id ?? null;
  useEffect(() => {
    if (!uid || !hasRun) return;
    let cancelled = false;
    void earlierSessions(uid, { runId: ownRunId }).then((earlier) => {
      if (!cancelled) earlierSessionRef.current = earlier;
    });
    return () => {
      cancelled = true;
    };
  }, [uid, hasRun, ownRunId]);
  const paceHistory = useMemo<PaceInsightRun[]>(
    () => (historyRead && historyRead.uid === uid ? historyRead.runs : []),
    [historyRead, uid]
  );
  const paceHistoryLoading = !historyRead || historyRead.uid !== uid;
  const paceTrend = useMemo<PaceTrendResult | null>(() => {
    if (!state || !historyRead || historyRead.uid !== uid) return null;
    return calculatePaceTrend(
      {
        // Once saved, this run is in the history read above.
        id: state.savedRun?.id,
        distance: state.distance,
        avgPace:
          state.elapsed > 0 && state.distance > 0
            ? (state.elapsed / state.distance) * 1000
            : 0,
        completedAt: new Date(),
        activityType: state.runConfig?.activityType,
        // A treadmill run (Pgm8) has no trend, whatever its type.
        place: state.runConfig?.place,
        templateId: runTemplateIdOf(state.runConfig?.planMetadata),
      },
      historyRead.runs,
      /* "New best" only for a pace Bests lists (App1 Q15), and only
         against the whole history, as the post's bests are claimed. */
      {
        records: historyRead.known
          ? historyRead.runs.filter((run) => isPaceEligible(run))
          : null,
      }
    );
  }, [state, historyRead, uid]);

  /* Fun distance comparison. Two constraints shape this.
     MEMOISED because `getDistanceComparison` picks at RANDOM among the
     eligible lines — recomputing in the render body reshuffles the text
     on every unrelated re-render (save status, map load, online flip),
     and this page re-renders plenty.
     Declared ABOVE the `!state` early return, like the pace hooks, so
     hook order stays stable; it therefore reads `state` defensively and
     repeats the edited-distance fallback rather than using the
     `distance` binding, which is destructured below the return. */
  const funComparison = useMemo(() => {
    const meters = editedDistanceMeters ?? state?.distance;
    return meters ? getDistanceComparison(meters / 1000) : null;
  }, [editedDistanceMeters, state?.distance]);

  const points = useMemo(
    () => (state ? applyPrivacyZones(state.points, privacyZones) : []),
    [state, privacyZones]
  );
  /* The run's segment results (Run30 call 1). The server times a saved run
     on its segments a few seconds after the run reaches it (onRunCreated),
     so the finish listens for them, from the moment this screen's save is
     on the server and the phone is online, for FINISH_SEGMENT_WAIT_MS, and
     shows nothing until they arrive. A run saved offline is listened for
     once it syncs; a run that never syncs while the screen is open shows
     none. The first time the conditions hold is kept (React's adjust state
     during render), so going offline after does not drop rows that came. */
  const [segmentsFor, setSegmentsFor] = useState<string | null>(null);
  if (
    segmentsFor === null &&
    finishFacts !== null &&
    savedRunId !== null &&
    saveStatus === "saved" &&
    isOnline &&
    !pendingSync &&
    (state?.points.length ?? 0) > 1
  )
    setSegmentsFor(savedRunId);
  const segmentEfforts = useRunSegmentEfforts(user?.uid, segmentsFor, {
    listenMs: FINISH_SEGMENT_WAIT_MS,
  });
  const segmentResults = useMemo(
    () => segmentPlacings(segmentEfforts.rows),
    [segmentEfforts.rows]
  );

  // Keep the run's clock independently of the coordinates privacy zones cut.
  const startedAt = state?.identity?.startedAt ?? state?.points[0]?.timestamp;
  /* The date the run goes out of the app under (the share card, a GPX's
     track): its start, as the saved run's own page has it. A run begun on
     Sunday night and shared after midnight is Sunday's. */
  const runDate = startedAt !== undefined ? new Date(startedAt) : new Date();

  /* This run as the screen's two week lines count it, saved or not yet.
     One read of the week (`useWeekPulse`, counted by `trainingWeek`) feeds
     the card and the plan row, so the two cannot disagree. Above the
     `!state` return with the other hooks, so it reads `state` defensively
     and repeats the edited-distance fallback. */
  const pendingWeekRun = useMemo<PendingRun | null>(() => {
    if (!state) return null;
    const runDistance = editedDistanceMeters ?? state.distance;
    const type = state.runConfig?.activityType;
    return {
      id: savedRunId,
      // A run with no trace (entered by hand) is today's.
      date:
        state.identity?.startLocalDate ??
        (startedAt ? localDateString(new Date(startedAt)) : null),
      distance: runDistance,
      duration: state.elapsed,
      isInvalid: type
        ? getInvalidRunReason({
            activityType: type,
            place: state.runConfig?.place,
            distanceKm: (runDistance ?? 0) / 1000,
            elapsedSeconds: state.elapsed ?? 0,
          }) !== null
        : false,
    };
  }, [state, editedDistanceMeters, savedRunId, startedAt]);
  const weekPulse = useWeekPulse(0, pendingWeekRun);
  /* The goal race (`isGoalRaceRun`, the server's rule for a race run): on
     its date, valid, not on a treadmill, and at least 95% of its distance,
     however it was started. Only then is the prediction log read, to compare the race
     with what Tropos predicted and keep that on the saved run. */
  const goalRace =
    pendingWeekRun && profile
      ? resolveRunPlan(
          profile,
          programState,
          pendingWeekRun.date ?? localDateString()
        ).raceGoal
      : null;
  // `=== true`: a plain boolean, which the pace candidate below can memo on
  // (React Compiler reads a call's result as something that may change).
  const isGoalRace =
    !!goalRace &&
    !!pendingWeekRun &&
    isGoalRaceRun(
      {
        ...pendingWeekRun,
        date: pendingWeekRun.date ?? localDateString(),
        // A treadmill run is not the race (`isTreadmillRun`).
        place: state?.runConfig?.place,
        activityType: state?.runConfig?.activityType,
      },
      goalRace
    ) === true;
  const raceLog = useRacePredictionLog(user?.uid, isGoalRace);
  /* The starter goal's Done, answered once for Home, Train and here: a
     next goal taken on the finish of the run that reached it answers it. */
  const starterDone = useDismissOnce(
    starterDoneKey(profile?.starterGoal?.startedOn ?? "")
  );
  const nextId = useId();

  // Pace insight — reuse the already-fetched history. The just-saved run
  // is the candidate that can cross the threshold; dedupe it out of the
  // historical copy by document id. These hooks run BEFORE the `if (!state)`
  // early return to keep hook order stable.
  const currentPaceCandidate = useMemo<PaceInsightRun | null>(() => {
    if (!state || !saved || !savedRunId) return null;
    const distance = editedDistanceMeters ?? state.distance;
    const duration = state.elapsed;
    const elapsedSeconds = elapsedSecondsOf(
      state.recordingStartedAt,
      state.finishedAt
    );
    return {
      id: savedRunId,
      distance,
      duration,
      completedAt: new Date(),
      avgPace: duration > 0 && distance > 0 ? (duration / distance) * 1000 : 0,
      activityType: state.runConfig?.activityType ?? "freerun",
      // A treadmill run's pace was typed: it suggests no benchmark (Pgm8).
      place: state.runConfig?.place ?? null,
      isInvalid: false,
      savedAnyway: false,
      // What decides whether it was an effort (Pgm8 R1): a tempo by its
      // work segments, unless they were pinned to a goal pace.
      workPortion: state.workPortion ?? null,
      workPacePinned: pinnedWorkPace(state.runConfig?.segments) !== null,
      // Run24 (4): a time trial is read by its work as a race.
      templateId: runTemplateIdOf(state.runConfig?.planMetadata),
      // Run27 (14): a run started on a hot or extreme day never lowers
      // the benchmark; a fast one still raises it.
      ...(state.runConfig?.hotDay === true ? { hotDay: true } : {}),
      // Run28 call 4: the goal race is read on its elapsed time.
      ...(isGoalRace ? { goalRace: true } : {}),
      ...(elapsedSeconds !== null ? { elapsedSeconds } : {}),
    };
  }, [state, saved, savedRunId, editedDistanceMeters, isGoalRace]);

  const paceInsightRuns = useMemo(
    () =>
      currentPaceCandidate
        ? [
            currentPaceCandidate,
            ...paceHistory.filter((run) => run.id !== currentPaceCandidate.id),
          ]
        : paceHistory,
    [currentPaceCandidate, paceHistory]
  );

  const paceInsight = usePaceInsightFromRuns(paceInsightRuns, {
    // Only after a VALID outdoor run is saved — never the invalid/save-anyway
    // review path.
    enabled:
      saved &&
      currentPaceCandidate !== null &&
      isPaceEligible(currentPaceCandidate),
    loading: paceHistoryLoading,
    // Run24 (4): a runner's first paces are offered on the run that earns
    // them.
    firstPaces: true,
  });

  const bestEfforts = useMemo(
    () =>
      state
        ? detectBestEfforts(
            state.points,
            editedDistanceMeters ?? state.distance
          )
        : [],
    [state, editedDistanceMeters]
  );

  // A redirect is an element, not a call made while rendering: React Router
  // warns on navigate() in render, and a re-render before the navigation
  // commits would fire it twice.
  // F3: a tempo is judged by its work, so by the hills in it; any other run,
  // and a tempo with no record of its work, by the whole route's.
  const workPace = workPaceSeconds(state?.workPortion);
  const judgedHills = useMemo(
    () =>
      state?.runConfig?.activityType === "tempo" && workPace
        ? (state.workHills ?? null)
        : hillsOver(state?.points),
    [state, workPace]
  );

  if (
    !state ||
    (state.savedRun && state.savedRun.uid !== user?.uid) ||
    (state.identity && state.identity.uid !== user?.uid)
  ) {
    return <Navigate to="/" replace />;
  }

  const {
    distance: originalDistance,
    elapsed,
    splits,
    elevationGain,
    runConfig,
    intervalData,
  } = state;
  /* `distance` is the effective distance — either the original
     recorded value or the user-edited override from
     InvalidRunReview's Edit distance flow. Every downstream
     derivation (pace, calories, invalid reason, runData on save)
     reads from this so the edit propagates cleanly without
     touching each call site. */
  const distance = editedDistanceMeters ?? originalDistance;
  /* The goal race's record: the predictions made before it started. None
     until the log has been read, so a race saved before then keeps none
     rather than one that says Tropos predicted nothing. */
  const raceRecord =
    isGoalRace && goalRace && raceLog.loaded
      ? goalRaceRecord(raceLog.log, goalRace, startedAt ?? null)
      : null;
  /* Mile laps are recomputed from the trace rather than converted — a mile
     split is a different CUT of the run. They and the best efforts read
     the full trace: privacy zones hide where the run went, not how far
     or how fast it was, so only the map and the shared route are cut. */
  const { splits: displaySplits, lapUnit } = splitsForDisplay(
    unit,
    state.points,
    splits
  );
  const selectedSplit =
    selectedSplitKm !== null
      ? (displaySplits.find((s) => s.km === selectedSplitKm) ?? null)
      : null;
  const splitHighlight = (() => {
    if (!selectedSplit || points.length < 2) return null;
    const fullRange = splitPointRange(state.points, selectedSplit.km, lapUnit);
    if (!fullRange) return null;
    if (points === state.points) return fullRange;
    const fromTs = state.points[fullRange.from]?.timestamp;
    const toTs = state.points[fullRange.to]?.timestamp;
    if (typeof fromTs !== "number" || typeof toTs !== "number") {
      return splitPointRange(points, selectedSplit.km, lapUnit);
    }
    let mappedFrom = -1;
    let mappedTo = -1;
    for (let i = 0; i < points.length; i++) {
      const ts = points[i].timestamp;
      if (mappedFrom === -1 && ts >= fromTs) mappedFrom = i;
      if (ts <= toTs) mappedTo = i;
    }
    return mappedFrom !== -1 && mappedTo > mappedFrom
      ? { from: mappedFrom, to: mappedTo }
      : null;
  })();
  const flyoverPoints =
    privacyZonesLoading || privacyZonesError || points.length < 2
      ? []
      : profile?.hideSharedRouteEnds === false
        ? points
        : clipRouteEnds(points, DEFAULT_CLIP_METERS);
  const calories = estimateRunCalories(distance, profile?.weightKg || 70);
  const avgPaceSeconds =
    elapsed > 0 && distance > 0 ? (elapsed / distance) * 1000 : 0;
  /* Elapsed time (Run28 call 2): from the clock's start to the finish.
     `elapsed` is the moving time. A race, the goal race or a Race effort,
     is timed on elapsed time (call 4 and its STATUS), as Strava times a
     run tagged Race. */
  const recordedElapsed = elapsedSecondsOf(
    state.recordingStartedAt,
    state.finishedAt
  );
  const raceTimeS = raceSeconds(elapsed, recordedElapsed);

  /* `distance` is metres throughout the run flow (useGPS.ts:118-120
     accumulates via Haversine in metres, RunSummary already converts
     for display via /1000). isInvalidRun expects km. */
  const distanceKm = (distance ?? 0) / 1000;
  const elapsedSeconds = elapsed ?? 0;
  const activityType = runConfig?.activityType;
  /* The distance was typed in (TreadmillMode): on the treadmill, the place,
     whatever the type (Pgm8), or a run tracked without GPS. Typed, so the
     finish screen can correct it. */
  const typedDistance = requiresManualDistance(runConfig);

  // Run8-Vocab — adherence chip in the summary header.
  // Maps runConfig.planMetadata → "Planned" / "Custom" / "Extra"
  // (or null when there's no plan context). Locked vocab in
  // `.claude/plans/programme-run-followups.md` row `Run8-Vocab`.
  const adherenceLabel = getAdherenceLabel(runConfig?.planMetadata);

  // CIRCLE-SESSION-01 — was this run a PLANNED session? True when it
  // fulfilled a scheduled slot: an explicit scheduledRunId linkage, or
  // a plan-matched template (matchedPlanExact non-null ⇒ "Planned" /
  // "Custom" adherence). offPlan ("Extra") and freeform runs are NOT
  // planned — the Circle share action stays hidden for them.
  const isPlannedSession = (() => {
    const pm = runConfig?.planMetadata;
    if (!pm || pm.offPlan) return false;
    return pm.scheduledRunId !== null || pm.matchedPlanExact !== null;
  })();

  // Run8 PR3b — state-aware completion hero copy. When the run was
  // tied to a planned template AND was at least somewhat-sized
  // (>200m + >60s, matching the existing "Great run!" threshold),
  // surface the template name + adherence verb so the user sees
  // "Easy 30 complete ✓" rather than the generic "Great run!". The
  // verb tracks adherence:
  //   Planned → "complete ✓"
  //   Custom  → "· custom"
  //   Extra / null → fall through to the generic celebratory copy.
  // Source of truth for template name: RUN_TEMPLATES looked up by
  // plannedTemplateId or actualTemplateId.
  /* Whether "Did you run all of it?" is asked (`asksRanAll`). */
  const asksIfRanAll = asksRanAll(
    runTemplateIdOf(runConfig?.planMetadata),
    !!programState && !!profile && isStarterPlanRunning(programState, profile)
  );
  /* Apply a correction made AFTER the run was written. Scoped to the two
     fields that stay editable — a distance or a route change post-save is
     a different operation with different downstream effects (PRs, weekly
     stats, challenge progress), and belongs with saved-session editing
     rather than here. */
  const notesDirty = hasUnsavedFieldEdits({
    saved: savedFields,
    notes,
    relativeEffort,
    ranAll,
  });

  const handleUpdateFields = async (opts?: { leaving?: boolean }) => {
    if (
      !savedRunId ||
      !user?.uid ||
      !notesDirty ||
      updating ||
      updatingRef.current
    ) {
      return true;
    }
    updatingRef.current = true;
    setUpdating(true);
    const next = {
      notes: notes.trim(),
      relativeEffort,
      ...(asksIfRanAll ? { ranAll } : {}),
    };
    try {
      if (pendingSync || !navigator.onLine) {
        queueDurableWrite(
          user.uid,
          `users/${user.uid}/runs`,
          savedRunId,
          next,
          true
        );
        if (navigator.onLine) void flushQueue(db, user.uid).catch(() => {});
      } else {
        await updateDocGuarded(
          doc(db, "users", user.uid, "runs", savedRunId),
          next
        );
      }
      setSavedFields({ ...next, ranAll });
      if (!opts?.leaving) {
        navigate(".", {
          replace: true,
          state: {
            ...state,
            savedRun: {
              ...state?.savedRun,
              uid: user.uid,
              id: savedRunId,
              ...next,
            },
          },
        });
        toast.success("Changes saved");
      }
      return true;
    } catch (err) {
      logger.error("[RunSummary] field update failed", err);
      toast.error("Couldn’t save your changes. Try again.");
      return false;
    } finally {
      updatingRef.current = false;
      setUpdating(false);
    }
  };

  const heroTemplateName = (() => {
    const pm = runConfig?.planMetadata;
    if (!pm) return null;
    const tmplId = pm.plannedTemplateId || pm.actualTemplateId;
    if (!tmplId) return null;
    const tmpl = RUN_TEMPLATES.find((t) => t.id === tmplId);
    return tmpl ? runTemplateName(tmpl.name, unit) : null;
  })();
  /* What the run did to its plan (`runPlanFacts`): the planned day it
     counted for, which the finish names ("Easy 30 done") whatever the run
     was started as, from the runs read even offline; and the race plan's
     week it finished, a moment on its post, only against the whole
     history, as the post's firsts and bests are claimed. Worked out on
     each render from what the screen holds: the plan's days and the runs
     around them are few. */
  const planFacts: RunPlanFacts = (() => {
    if (!historyRead || historyRead.uid !== uid)
      return { day: null, plan: null };
    const facts = runPlanFacts({
      run: {
        id: savedRunId ?? receipt?.id ?? state.identity?.runId ?? "this-run",
        day: pendingWeekRun?.date ?? localDateString(),
        distance,
        avgPace: avgPaceSeconds,
        templateId: runTemplateIdOf(runConfig?.planMetadata),
        activityType,
        place: runConfig?.place ?? null,
        scheduledRunId: runConfig?.planMetadata?.scheduledRunId ?? null,
        counts: !(pendingWeekRun?.isInvalid ?? false),
        atSeconds: Math.floor(openedAt / 1000),
      },
      earlierRuns: historyRead.runs,
      programState,
      raceGoal: goalRace,
    });
    return historyRead.known ? facts : { day: facts.day, plan: null };
  })();
  /* Whether this run finished its plan (`runPlanFinished`): the goal race,
     or the run that reached the starter goal. Then the finish is the
     plan's reward (rules 29-32), and the post says the plan complete. */
  const planFinished = runPlanFinished({
    goalRace: isGoalRace,
    profile,
    programState,
    earlierRuns:
      historyRead && historyRead.uid === uid && historyRead.known
        ? datedRuns(historyRead.runs.filter((run) => run.id !== savedRunId))
        : null,
    run: {
      date: pendingWeekRun?.date ?? localDateString(),
      distance,
      duration: elapsed,
      templateId: runTemplateIdOf(runConfig?.planMetadata) ?? undefined,
      ...(ranAll ? { ranAll } : {}),
    },
    counts: !(pendingWeekRun?.isInvalid ?? false),
  });

  /* The planned day this run counted for, by its session's name. */
  const plannedDayName = (() => {
    const day = planFacts.day;
    if (!day) return null;
    const tmpl = RUN_TEMPLATES.find(
      (t) => t.id === (day.userOverride ?? day.templateId)
    );
    return tmpl ? runTemplateName(tmpl.name, unit) : null;
  })();
  /* The name the run is given before the runner changes it: the planned
     session's, a race-pace finish included (Run21 (2)), else its type's,
     else the time of day it started. */
  const nameTemplate = runNameTemplate(runConfig);
  const givenName = runPostName(
    { runConfig, startedAt, points: state.points },
    {
      unit,
      racePace: racePaceWorkFor(nameTemplate, profile, programState?.runPlan),
    }
  );
  const runName = nameDraft ?? givenName;
  /* What Save writes: the field's name, trimmed, else the given one. */
  const nameToSave = runName.trim() ? runNameOf({ name: runName }) : givenName;

  /* DS4 call 3: the reward or the calm summary, from what the saved run's
     post says happened. Before the save, and on a return to a run saved
     earlier, it is the summary. */
  const finishRegistered = finishFacts
    ? finishRegister(finishFacts.moments, "run", {
        firstOfSport: finishFacts.firstOfSport,
      })
    : null;
  const finishReward =
    finishRegistered?.register === "reward" ? finishRegistered : null;
  /* A finished plan (rules 29-32): the reward opens on the drawn runner,
     as the mockup the owner approved has it, with the plan's weeks under
     its sentence; the route moves under the first screen. */
  const finishPlan = finishReward?.moment.kind === "planComplete";
  const planReward = finishPlan ? (finishFacts?.planFinish ?? null) : null;
  const routeBand = points.length > 1 && !finishPlan;
  /* Today's predicted 5K for the starter's next goals, from a confirmed
     benchmark only, as the race predictions read it; none, and the 5K
     keeps its line. */
  const fitness = profile?.runFitness;
  const fiveKToday =
    planReward?.starter && fitness && !fitness.pendingConfirmation
      ? (predictedRaceTimesFromFitness(fitness)?.["5k"] ?? null)
      : null;
  const finishLineContext: RewardLineContext = {
    sport: "run",
    distanceUnit: unit,
    loadIn: (kg) => kg,
    loadUnit: "kg",
    fastestBefore:
      finishReward?.moment.kind === "fastestEffort"
        ? (finishFacts?.history?.fastestSeconds[finishReward.moment.meters] ??
          null)
        : null,
  };
  const finishLine = finishReward
    ? rewardLine(finishReward.moment, finishLineContext)
    : null;
  /* A routine run that finished its race plan's week says so, as the
     lift's finish does ("You finished week 3 of 10."), its figure in the
     run's coral. Not a reward: a week of a plan comes every week. */
  const weekMoment = finishReward
    ? null
    : finishFacts?.moments.find((moment) => moment.kind === "planWeek");
  const weekLine = weekMoment
    ? rewardLine(weekMoment, finishLineContext)
    : null;
  /* The share card's form of it, which names no one ("Ran 5K in …"). */
  const finishCardLine = finishReward
    ? rewardSentence(
        rewardLine(finishReward.moment, {
          ...finishLineContext,
          voice: "card",
        })
      )
    : undefined;

  const heroCopy = (() => {
    const sized = (distance || 0) > 200 && (elapsed || 0) > 60;
    /* "Run saved" is a claim about the WRITE, so it waits for one — see
       `unsizedRunHeading`, which owns the rule and its reasoning. */
    if (!sized) return unsizedRunHeading({ saveStatus });
    /* The session done, as the lift's finish names it ("Pull A done"),
       never a cheer or a save's confirmation (DS4 words rules). */
    if (heroTemplateName && adherenceLabel === "Planned") {
      return `${heroTemplateName} done`;
    }
    /* A run that counted for a planned day is that day's session, however
       it was started (owner, 29 November 2026): a free run that filled
       Tuesday's tempo is "Tempo 5K done". */
    if (plannedDayName) return `${plannedDayName} done`;
    if (heroTemplateName && adherenceLabel === "Custom") {
      return `${heroTemplateName} · custom`;
    }
    return "Run done";
  })();

  // Runna-style plan-vs-actual verdict (running competitive doc P0 #3): how a
  // PLANNED session's pace compared with its target, including the "keep
  // the easy days easy" nudge. `plannedRunVerdict` holds the rules.
  // A typed whole-run distance cannot measure the session's work segments
  // or support a planned pace verdict, including a GPS → manual fallback.
  const paceVerdict = typedDistance
    ? null
    : plannedRunVerdict({
        planMetadata: runConfig?.planMetadata,
        place: runConfig?.place,
        avgPaceSeconds,
        workPaceSeconds: workPace,
        workClimbPerKm: judgedHills?.climbPerKm ?? null,
        workDropPerKm: judgedHills?.dropPerKm ?? null,
        byFeel: runConfig?.byFeel === true,
        pinnedPaceSeconds: pinnedWorkPace(runConfig?.segments),
        distance,
        runFitness: profile?.runFitness,
        unit,
        // A hot day's run is never judged slow, and one adjusted for heat
        // is judged against the paces it was set (heatAdjustment.ts).
        hotDay: runConfig?.hotDay === true,
        heatAdjustment: runConfig?.heatAdjustment ?? null,
      });

  // The context-aware primary stat, a card above the stats card of four.
  // Intervals get a work-set summary ("N × distance @ pace") instead of
  // the raw session average pace, which mixes work and rest and reads
  // slow. A race gets its finishing time, the figure a racer wants under
  // the distance headline. Every other run has none: the distance
  // headline and the stats card of four are its read.
  const primaryStat = (() => {
    if (activityType === "intervals") {
      const iv = runConfig?.intervals;
      if (!iv) return null;
      const distLabel =
        iv.workDistance && iv.workDistance >= 1000
          ? `${(iv.workDistance / 1000).toFixed(iv.workDistance % 1000 === 0 ? 0 : 1)}K`
          : iv.workDistance
            ? `${iv.workDistance} m`
            : iv.workDuration
              ? `${Math.round(iv.workDuration / 60)} min`
              : null;
      if (!distLabel) return null;
      // Spaced units, as everywhere: "5 × 400 m @ 4:30 /km".
      const paceLabel = iv.workPace
        ? ` @ ${paceMinSec(iv.workPace, unit)} ${paceUnitLabel(unit)}`
        : "";
      return {
        kind: "intervals" as const,
        value: `${iv.reps} × ${distLabel}${paceLabel}`,
        label: iv.workPace ? "work-set target pace" : "work-set structure",
      };
    }
    if (activityType === "race") {
      // A race's time is its elapsed time (Run28 call 4 and its STATUS).
      const secs = raceTimeS;
      const h = Math.floor(secs / 3600);
      const m = Math.floor((secs % 3600) / 60);
      const s = secs % 60;
      const timeStr =
        h > 0
          ? `${h}:${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`
          : `${m}:${s.toString().padStart(2, "0")}`;
      return {
        kind: "race" as const,
        value: timeStr,
        label:
          distance > 0 ? `Race · ${distanceLabel2(distance, unit)}` : "Race",
      };
    }
    return null;
  })();

  /* A race plan's week, as Train's header says it (`racePlanWeek`): the
     plan's week up to race day, the recovery's after it, and none once
     the race has passed with no recovery running. Read on the run's own
     day, as the week card is: a run begun on Sunday night and reviewed
     after midnight is still that week's, and a race run late on race day
     is still race week's. */
  const summaryDay = pendingWeekRun?.date ?? localDateString();
  const raceWeek =
    profile?.runMode === "race_prep"
      ? racePlanWeek({
          raceGoal: resolveRunPlan(profile, programState, summaryDay).raceGoal,
          runPlan: programState?.runPlan,
          todayKey: summaryDay,
        })
      : null;

  /* When activityType is missing (legacy runs / malformed payload),
     treat as valid. Better to show a real summary than trap the user
     in InvalidRunReview because we can't reason about the mode.

     `invalidReason` is derived alongside `isInvalid` so InvalidRunReview
     can speak truthfully about WHY a run was rejected. 'too-fast' fires
     when the user fat-fingers the manual distance input on a
     treadmill (e.g. types `20` instead of `2.0`); 'too-short' covers
     the original sub-50m / sub-30s thresholds. */
  const invalidReason = activityType
    ? getInvalidRunReason({
        activityType,
        place: runConfig?.place,
        distanceKm,
        elapsedSeconds,
      })
    : null;
  const isInvalid = invalidReason !== null;
  /* The flight stands over this screen while its route waits for the
     privacy zones, and flies what they leave of it. A route they cut most
     of, or could not be read for, opens on the finish. */
  const flightOn =
    flight.phase !== "over" &&
    !isInvalid &&
    !privacyZonesError &&
    (privacyZonesLoading || routeCarriesFlight(flyoverPoints, distance));
  if (flight.phase !== "over" && !flightOn) flight.end();
  const outdoorGps = activityType ? isOutdoorGpsRun(runConfig) : false;

  /* Run13 item 4 — grade-adjusted pace, DISPLAY-ONLY. Outdoor GPS runs
     with material climb (≥8 m/km, gated in the module) get one calm
     flat-equivalent line under the stat grids. Treadmill / manual runs
     have no real elevation signal, and invalid runs have no pace worth
     adjusting. Feeds nothing — paceTrends / PR flags stay on raw pace. */
  const gap =
    outdoorGps && !isInvalid
      ? gradeAdjustedPace({
          distanceMeters: distance,
          durationSeconds: elapsed,
          elevationGainMeters: elevationGain,
        })
      : null;

  /* Skip the ConfirmDialog gate when the run is already sub-threshold
     — there's nothing meaningful to lose, and adding a second
     confirmation on top of InvalidRunReview's own action stack just
     gates the user out of the only safe exit. Valid runs still hit
     the confirm so a stray Discard tap doesn't blow away real data.
     Plain const, not useCallback — sits below the `if (!state)` early
     return, so a hook call would violate rules-of-hooks. */
  const handleDiscard = () => {
    if (isInvalid) {
      haptic("medium");
      // Phase B3: invalid-run shortcut also clears any persisted
      // snapshot so the discarded run can't be resurrected by the
      // chooser on next /run open.
      if (user?.uid) {
        clearStoredRun(user.uid);
        if (state.identity) {
          clearHeartRateSession(user.uid, state.identity.sessionId);
          void clearWatchRunSession(state.identity.sessionId);
        }
      }
      navigate("/");
    } else {
      haptic("warning");
      setShowDiscardConfirm(true);
    }
  };

  const handleSave = async () => {
    if (
      !user ||
      auth.currentUser?.uid !== user.uid ||
      runOwnerRef.current !== user.uid
    )
      return;
    /* Double-submit guard. The Save button is also disabled while
       saving, but the inline Retry banner can call handleSave again —
       this stops a flap if the user mashes it. */
    if (savingRef.current) return;
    savingRef.current = true;
    haptic("medium");
    setSaveStatus("saving");
    setSaveError(null);

    // The shoe the run's distance goes on: the one picked in RunSetupModal,
    // else the current default. Mileage used to move only for a shoe
    // picked explicitly, so a runner who started on the default saw none.
    const effectiveShoeId = runConfig?.shoeId ?? defaultShoe?.id ?? null;
    try {
      /* Privacy zones come out of the trace before the run is written, as
         the Privacy Policy says. The trace on screen was cut with whatever
         the zone listener had delivered, which is nothing before its first
         answer or after it fails, so a run saved then kept its whole
         trace. The save now waits for zones the server has confirmed: the
         listener's last server answer, else a server read. If neither can
         be had, nothing is written and the Retry banner says why. A run
         with no trace has nothing to cut, and a Retry that resumes a run
         already queued writes no trace again (its zones were cut then). */
      let savedPoints = points;
      if (savedRunId === null && state.points.length > 0) {
        let zones: PrivacyZone[];
        try {
          zones = await confirmPrivacyZones();
        } catch (error) {
          logger.warn("[RunSave] privacy zones unconfirmed:", error);
          throw new Error(PRIVACY_ZONES_UNCHECKED);
        }
        // The trace on screen was cut with these same zones; keep it, so
        // the saved route matches the map.
        if (zones !== privacyZones) {
          savedPoints = applyPrivacyZones(state.points, zones);
        }
        // The wait can outlast the account the run belongs to.
        if (
          auth.currentUser?.uid !== user.uid ||
          runOwnerRef.current !== user.uid
        ) {
          setSaveStatus("idle");
          return;
        }
      }
      /* The save (`completeRun`): the device's copy is queued before any
         server write, under an id a retry keeps. A Retry after the run was
         saved but a later step failed resumes against that id rather than
         writing a second run, which onRunCreated would credit twice
         (challenges, lifetime totals, weekly distance). */
      let heartRate: ReturnType<typeof summarizeHeartRate> = null;
      if (state.identity) {
        try {
          const captured = await getRecoveredHeartRateSession(
            user.uid,
            state.identity.sessionId
          );
          if (auth.currentUser?.uid !== user.uid) {
            setSaveStatus("idle");
            return;
          }
          if (captured.samples.length > 0) {
            capturedHeartRateSamplesRef.current = captured.samples;
          }
          const maxHr = profileMax;
          const rawHeartRate = summarizeHeartRate(
            captured.samples,
            captured.activeIntervals,
            maxHr,
            elapsed
          );
          if (rawHeartRate) {
            const { computeAerobicDecoupling } =
              await import("@/lib/aerobicDecoupling");
            const decoupling = computeAerobicDecoupling({
              samples: captured.samples,
              activeIntervals: captured.activeIntervals,
              points: state.points ?? [],
              plan: runConfig,
              movingSecondsOverride: elapsed,
            });
            heartRate = decoupling
              ? { ...rawHeartRate, decoupling }
              : rawHeartRate;
            setHeartRatePreview(heartRate);
          }
        } catch (error) {
          logger.warn("[RunSave] Heart rate unavailable:", error);
        }
      }
      // Stage optional export before the durable run write. A process kill
      // between those writes must not lose the opt-in. The worker waits for
      // this exact run on the server and checks current consent before it
      // writes HealthKit, so an uncompleted Save cannot create a workout.
      const saveRunId =
        savedRunId ??
        runIdRef.current ??
        state.identity?.runId ??
        allocateRunId(user.uid);
      runIdRef.current = saveRunId;
      const healthCandidate =
        outdoorGps &&
        !isInvalid &&
        state.recordingStartedAt != null &&
        state.finishedAt != null;
      const healthIntentReady =
        !healthCandidate ||
        queueHealthWorkoutExport(
          user.uid,
          saveRunId,
          connectedPrefs.saveWorkoutsToHealth,
          {
            provisional:
              !connectedPrefs.saveWorkoutsToHealth &&
              (connectedPrefsLoading || connectedPrefsFailed),
          }
        );
      const finishedRun: FinishedRun = {
        ...(state.identity ? { identity: state.identity } : {}),
        startedAt,
        recordingStartedAt: state.recordingStartedAt ?? undefined,
        finishedAt: state.finishedAt,
        heartRate,
        points: savedPoints,
        distance,
        elapsed,
        avgPaceSeconds,
        calories,
        elevationGain,
        splits,
        runConfig,
        intervalData,
        notes,
        relativeEffort,
        ...(asksIfRanAll ? { ranAll } : {}),
        paceVerdictTone: paceVerdict?.tone ?? null,
        isInvalid,
        invalidReason: invalidReason ?? null,
        routeQuality: state.routeQuality ?? null,
        workPortion: state.workPortion ?? null,
        lapSplits: state.lapSplits,
        shoeId: effectiveShoeId,
        bestEfforts,
        name: nameToSave,
        racePrediction: raceRecord,
        ...(isGoalRace && goalRace?.eventSpaceId
          ? { raceEventSpaceId: goalRace.eventSpaceId }
          : {}),
      };
      /* What the run's post says happened (Soc15): the earlier runs this
         screen read, the streak and whether it is the first session. A
         moment never costs the save: the streak is left out if it can't
         be worked out. */
      if (!atFirstSave.current) {
        let streak: StreakChange | null = null;
        try {
          streak = streakWithDay(runDay(finishedRun));
        } catch (err) {
          logger.warn("[RunSave] streak for the post not read", err);
        }
        atFirstSave.current = {
          streak,
          firstSession: isFirstSession(earlierSessionRef.current),
        };
      }
      finishedRun.moments = {
        ...atFirstSave.current,
        history:
          historyRead && historyRead.uid === user.uid && historyRead.known
            ? earlierRunHistory(historyRead.runs, saveRunId)
            : null,
        plan: planFacts.plan,
        planFinished,
      };
      const completion = completeRun({
        uid: user.uid,
        author: {
          displayName: profile?.displayName,
          photoURL: profile?.photoURL,
        },
        runId: saveRunId,
        alreadySaved: savedRunId !== null,
        run: finishedRun,
        // Loading or unread privacy settings withhold the route.
        route: runPostRoute(savedPoints, {
          withheld: Boolean(privacyZonesLoading || privacyZonesError),
          showEnds: profile?.hideSharedRouteEnds === false,
        }),
        unit,
      });
      const savedId = completion.runId;
      if (
        state.identity &&
        state.watchCompanionUsed &&
        state.finishedAt !== undefined
      ) {
        const queuedOnWatch = queueWatchRunSyncStatus({
          uid: user.uid,
          runId: savedId,
          sessionId: state.identity.sessionId,
          revision: (state.watchRevision ?? 0) + 1,
          elapsedSeconds: elapsed,
          distanceMeters: distance,
          paceSecondsPerKm:
            elapsed > 0 && distance > 0 ? (elapsed / distance) * 1000 : null,
          recordedAtMs: state.finishedAt,
          unit,
        });
        if (!queuedOnWatch) void clearWatchRunSession(state.identity.sessionId);
      } else if (state.identity) {
        void clearWatchRunSession(state.identity.sessionId);
      }
      if (!healthIntentReady)
        toast.warning(
          "Run saved, but Apple Health export could not be prepared."
        );
      runIdRef.current = savedId;
      setSavedRunId(savedId);
      // A reload of this browser-history entry must reopen the same saved run.
      navigate(".", {
        replace: true,
        state: {
          ...state,
          distance,
          savedRun: {
            uid: user.uid,
            id: savedId,
            notes: notes.trim(),
            relativeEffort,
            ranAll,
            name: nameToSave,
          },
        },
      });
      // The baseline for "edited since saving" — the values that actually
      // went into the document, not the ones on screen a moment later.
      setSavedFields({ notes: notes.trim(), relativeEffort, ranAll });

      // Activation funnel: a real saved run, once a run (a resumed save
      // has fired it). A run saved anyway is not one.
      // A Watch run also says how much of it the heart rate covered, as a
      // band: the release's measurement of paired runs and coverage.
      if (!isInvalid && !completion.resumed) {
        if (state.watchCompanionUsed)
          trackLifecycle("run_completed", {
            watchCompanion: true,
            heartRateCoverage: heartRateCoverageBand(heartRate),
          });
        else trackLifecycle("run_completed");
      }

      // Sharing happens on the finish screen once the run is saved:
      // automatically when the user has said so, or from its share button.
      // A run saved anyway is never offered.
      setShareAction(completion.share);

      // Update shoe mileage against whichever shoe was resolved above —
      // once per valid run (see mileageAppliedRef). A run saved anyway
      // (e.g. a car ride or GPS glitch) never inflates shoe wear.
      if (!isInvalid && effectiveShoeId && !mileageAppliedRef.current) {
        mileageAppliedRef.current = true;
        // Shoe bookkeeping must not hold an accepted run's confirmation open.
        void updateMileage(effectiveShoeId, distance / 1000)
          .then((alert) => {
            if (auth.currentUser?.uid !== user.uid || !navigator.onLine) return;
            if (alert === "replace") {
              toast.error(
                "This pair is past its recommended mileage. Consider replacing it.",
                { duration: 5000 }
              );
            } else if (alert === "warning") {
              toast.warning(
                "Your shoes are at 85% of their recommended mileage.",
                { duration: 5000 }
              );
            }
          })
          .catch((error) =>
            logger.warn("[RunSave] shoe mileage update failed:", error)
          );
      }

      /* The run as the placings read it, ordered by when it started, as
         its saved `startedAt` is. */
      const placedRun: PlacedRun = {
        id: saveRunId,
        completedAt: new Date(),
        startedAt: runStart(finishedRun),
        distance,
        duration: elapsed,
        avgPace: avgPaceSeconds,
        activityType: runConfig?.activityType || "freerun",
        place: runConfig?.place ?? null,
        isInvalid,
        savedAnyway: isInvalid,
        bestEfforts,
      };
      /* A run's page opened next ranks against the history with this run
         in it, without reading it again. */
      holdPlacedRun(user.uid, placedRun);
      setFinishFacts({
        moments: runPostMoments(
          { distance, bestEfforts },
          finishedRun.moments ?? undefined
        ),
        history: finishedRun.moments?.history ?? null,
        firstOfSport: isFirstOfSport(earlierSessionRef.current, "run"),
        /* Your top three (Run29), against the whole history only, as the
           post's bests are claimed. */
        placings:
          historyRead && historyRead.uid === user.uid && historyRead.known
            ? runPlacings(placedRun, historyRead.runs)
            : [],
        /* A race plan's length, or the starter goal's stages. */
        planFinish: planFinished
          ? isGoalRace
            ? programState?.runPlan?.totalWeeks
              ? { weeks: programState.runPlan.totalWeeks, starter: false }
              : null
            : { weeks: STARTER_STAGES, starter: true }
          : null,
      });
      setAnniversaryRun({
        id: saveRunId,
        sport: "run",
        day: runDay(finishedRun),
        counts: isVolumeEligible({
          distance,
          duration: elapsed,
          isInvalid,
        }),
        metres: distance,
      });
      setSaveStatus("saved");
      setSaveError(null);
      haptic("success");

      // The complete run is now durable in the retry queue. The active-run
      // snapshot can be cleared without losing the recovery copy.
      if (user?.uid) {
        clearStoredRun(user.uid);
        if (state.identity) {
          clearHeartRateSession(user.uid, state.identity.sessionId);
        }
      }

      // ── Phase B1: programme reconciliation ───────────────────────
      // Mark the scheduled run day complete IFF the saved run is a
      // valid, exact-template match of today's planned run. Off-plan
      // runs (different template, rest day, completed day) do NOT
      // complete the day — the user can do the planned run later.
      //
      // Fire-and-forget: the saved-run flow is already complete by
      // PR-J Q2 chunk B2: post-save completeRunDay call dropped.
      // The saved-run write that just happened is the completion
      // signal — the derivation's claim walk picks it up on next
      // useProgram render.

      /* Auto-navigation timeouts (800ms online / 1800ms offline) were
         removed: they teleported the user back to home without their
         consent, often before they could read the confirmation, and
         broke a "review your run" UX entirely. The user now stays on
         the screen until they tap Done. */
    } catch (error) {
      logger.error("[RunSave] Failed:", error);
      // The privacy-zone and storage sentences are the app's own; an
      // SDK error's text is not copy.
      const message = appErrorMessage(error, "Couldn’t save this run");
      setSaveStatus("error");
      setSaveError(message);
      haptic("error");
      /* Toast still fires as supplementary feedback for users who
         scrolled away or have the app backgrounded; the inline retry
         banner above the action row is the durable affordance. */
      toast.error("Couldn’t save this run. Try again below.");
    } finally {
      savingRef.current = false;
    }
  };

  const handleShare = () => {
    haptic("light");
    setShareOpen(true);
  };

  const handleExportGPX = () => {
    haptic("light");
    if (privacyZonesLoading || privacyZonesError) {
      toast.error("Couldn’t check your privacy settings. Try again");
      return;
    }
    const rawPoints = state?.points ?? [];
    const exportedPoints = exportTrace(rawPoints, privacyZones, {
      hideEnds: profile?.hideSharedRouteEnds !== false,
    });
    if (rawPoints.length >= 2 && exportedPoints.length < 2) {
      toast.error(
        "That route is inside a privacy zone, so there’s nothing to export"
      );
      return;
    }
    const hrSamples =
      capturedHeartRateSamplesRef.current.length > 0
        ? capturedHeartRateSamplesRef.current
        : user?.uid && state?.identity
          ? getHeartRateSession(user.uid, state.identity.sessionId).samples
          : undefined;
    // Track name travels into other apps with the export — a stable
    // "22 Aug 2026", not whatever the device locale renders.
    // The raw fixes, cut by the privacy zones on those coordinates.
    const gpx = toGPX(
      exportedPoints,
      `Tropos Run ${formatDayMonthYear(runDate)}`,
      hrSamples && hrSamples.length > 0
        ? { heartRateSamples: hrSamples }
        : undefined
    );
    /* The share sheet on the iPhone, where a blob download is dropped
       without a word, and a download on the web; the same handover and
       the same words as RunDetail's Export GPX. */
    void shareGpx(gpx, `tropos-run-${Date.now()}.gpx`).then(announceRouteShare);
  };

  /* Races plan PR4: a saved race-type run whose goal is bound to a real
     race space can be posted there. Navigation only (?compose=1 opens the
     space composer once membership allows): nothing is posted without an
     explicit write in the space. */
  const raceSpace =
    activityType === "race" && profile?.raceGoal?.eventSpaceId
      ? spaceDef(profile.raceGoal.eventSpaceId)
      : undefined;
  const raceCommunity = raceSpace?.kind === "race" ? raceSpace : undefined;
  /* Treadmill runs have no track to export. */
  const showGpx = canExportGpx({
    isInvalid: false,
    isOutdoorGpsRun: outdoorGps,
    saveStatus,
  });
  const shareExtras =
    (isPlannedSession && user) || raceCommunity || showGpx ? (
      <>
        {isPlannedSession && user && (
          /* CIRCLE-SESSION-01: a summary-only share for planned runs. The
             sheet publishes just the `session_completed` event
             (privacy-fenced), never distance, pace, route or any number. */
          <Button
            variant="secondary"
            fullWidth
            onClick={() => {
              setShareOpen(false);
              setCircleShareOpen(true);
            }}
          >
            Share to circle
          </Button>
        )}
        {raceCommunity && (
          <Button
            variant="secondary"
            fullWidth
            onClick={() => navigate(`/space/${raceCommunity.id}?compose=1`)}
          >
            Post in {raceCommunity.name} community
          </Button>
        )}
        {showGpx && (
          <Button
            variant="secondary"
            fullWidth
            onClick={() => {
              setShareOpen(false);
              handleExportGPX();
            }}
          >
            Export GPX
          </Button>
        )}
      </>
    ) : undefined;

  const formatTime = (secs: number): string => {
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    const s = secs % 60;
    if (h > 0)
      return `${h}:${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
    return `${m}:${s.toString().padStart(2, "0")}`;
  };

  const timeStat = runTimeStat(elapsed, recordedElapsed, formatTime);
  /* A race's time is its elapsed time. With no pause in it that is the time
     the headline gives, and the page would say it twice. */
  const shownPrimaryStat =
    primaryStat?.kind === "race" && !timeStat.detail ? null : primaryStat;

  const leaveFinish = () => {
    haptic("light");
    if (!saved) {
      // Avoid navigate(-1) back into /run while the finished snapshot
      // is still stored (which immediately bounces back to /run-summary).
      navigate("/program?tab=run", { replace: true });
    } else {
      goBackOr(navigate, "/program?tab=run");
    }
  };

  const renderRouteMap = (edge: "band" | "card") => (
    <>
      <RunMap
        points={points}
        currentPoint={null}
        interactive={true}
        distanceMarkers={true}
        markerUnit={unit}
        height="h-full"
        darkMode={darkTheme}
        paceColored={avgPaceSeconds > 0}
        avgPaceSecPerKm={avgPaceSeconds}
        drawIn={edge === "band"}
        highlight={splitHighlight}
        highlightTone="running"
        fitHighlight
        focusPoint={scrubPoint}
      />
      <RunRouteMapOverlays
        selectedSplit={splitHighlight ? selectedSplit : null}
        lapUnit={lapUnit}
        unit={unit}
        onClearSplit={() => setSelectedSplitKm(null)}
        splitPillTestId="run-summary-map-split-pill"
        showFlyover={flyoverPoints.length > 1}
        onOpenFlyover={() => {
          setSelectedSplitKm(null);
          setFlyoverOpen(true);
        }}
        inset={edge === "band" ? "band" : "edge"}
      />
    </>
  );

  /* What comes next, after the run's own day, as the kicker reads it: a run
     begun on Sunday night and saved after midnight leaves Monday's run next,
     not Tuesday's. */
  const nextRunLine = (() => {
    const next = programState?.runDays
      ?.filter(
        (day) =>
          day.date &&
          day.date > summaryDay &&
          !day.completed &&
          day.status !== "skipped" &&
          day.status !== "race_no_show"
      )
      .sort((a, b) => a.date!.localeCompare(b.date!))[0];
    const template =
      next?.date &&
      RUN_TEMPLATES.find(
        (template) => template.id === (next.userOverride ?? next.templateId)
      );
    if (!next?.date || !template) return null;
    return joinFacts([
      `Next: ${runTemplateName(template.name, unit)}`,
      new Date(`${next.date}T12:00:00`).toLocaleDateString("en-GB", {
        weekday: "long",
      }),
    ]);
  })();

  return (
    <div
      className="min-h-screen bg-background text-foreground"
      // Outside Layout, so it pads for the status bar and home indicator
      // itself, and for the iPhone Duo's side column (0 on a portrait iPhone).
      style={{
        paddingTop: "var(--safe-top)",
        paddingBottom: "var(--safe-bottom)",
        paddingLeft: "var(--safe-left)",
        paddingRight: "var(--safe-right)",
      }}
    >
      {/* Back sits over the run's band, out of the way of its map. */}
      <div
        className={cn(
          "px-4",
          isInvalid || !routeBand ? "pt-4" : "absolute z-20 pt-[16px]"
        )}
      >
        {isInvalid || !routeBand ? (
          <BackButton onClick={leaveFinish} />
        ) : (
          <MapDisc aria-label="Back" icon={ChevronLeft} onClick={leaveFinish} />
        )}
      </div>

      {isInvalid ? (
        /* InvalidRunReview supplies its own title + body + action stack
           and is the entire visible content for sub-threshold runs. The
           weak `distance===0 && elapsed<30 && !saved` warning that
           previously lived here is gone — InvalidRunReview replaces it
           and gates correctly on actual thresholds (50m / 30s) instead
           of the both-conditions-must-be-true bypass. */
        <InvalidRunReview
          unit={unit}
          distanceKm={distanceKm}
          elapsedSeconds={elapsedSeconds}
          formatTime={formatTime}
          outdoorGps={outdoorGps}
          reason={invalidReason ?? "too-short"}
          saveStatus={saveStatus}
          saveError={saveError}
          isOnline={isOnline}
          pendingSync={pendingSync}
          /* Edit distance only for treadmill / manual — outdoor
             GPS distance came from a sensor, no typo to fix. */
          canEditDistance={typedDistance}
          onSave={handleSave}
          onDiscard={handleDiscard}
          onDone={() => {
            haptic("light");
            navigate("/");
          }}
          onEditDistance={(newDistanceMeters) =>
            setEditedDistanceMeters(newDistanceMeters)
          }
        />
      ) : (
        <>
          {/* DS4 (§14m rules 23 and 29-31): the finish opens on the run's
              map as a full-bleed band, or on the runner without one; then
              the date and time, the run done, the distance as the one
              display figure, and one line. A first, a new best or a streak
              milestone is the reward, in its own colour; any other run is
              the calm summary. The route is the run's coral, deeper where
              it was faster and lighter where slower, and it draws itself
              in as the screen opens (owner, 29 November 2026). Saved, the
              map's band grows to fill the screen above the footer (6rem)
              less 4.5rem, so the top of the stats card peeks above Share
              and Done as the cue that there is more. */}
          <div
            className={cn(
              "flex flex-col",
              doneShown &&
                "min-h-[calc(100svh-var(--safe-top)-var(--safe-bottom)-10.5rem)]"
            )}
          >
            <div className="flex flex-1 flex-col px-4">
              <FinishHero
                fill={doneShown}
                kicker={finishKicker(
                  startedAt,
                  state.finishedAt ??
                    (startedAt !== undefined
                      ? startedAt + elapsed * 1000
                      : openedAt)
                )}
                tone={finishReward?.tone ?? null}
                confetti={finishReward?.confetti ?? false}
                band={
                  routeBand ? (
                    <div className="absolute inset-0 flex flex-col">
                      <div
                        ref={mapContainerRef}
                        data-finish-band
                        className="relative -mx-4 min-h-0 flex-1 overflow-hidden"
                      >
                        {/* After the flight, so its map draws the route in as
                            the flight lifts, and one map works at a time. */}
                        {!flightOn && renderRouteMap("band")}
                      </div>
                      {/* The route is drawn in the run's pace here as on the
                          saved run, so it has the same key under it. */}
                      {avgPaceSeconds > 0 && <PaceLegend className="pb-0" />}
                    </div>
                  ) : undefined
                }
                picture={
                  routeBand ? undefined : (
                    <FinishFigure
                      src={runPoseUrl(
                        runPoseFor(
                          activityType === "tempo" ||
                            activityType === "intervals" ||
                            activityType === "race"
                            ? activityType
                            : undefined
                        )
                      )}
                      // The plan's reward draws its runner at the mockup's
                      // 220 px, so its weeks and next goals fit under it.
                      className={finishPlan ? "max-h-[13.75rem]" : undefined}
                    />
                  )
                }
                title={heroCopy}
                titleLevel={1}
                figure={{
                  to: distance,
                  format: (metres) => distanceValue(metres, unit, 2),
                }}
                caption={`${distanceUnitLabel(unit)} in ${formatClock(elapsed)}`}
                line={
                  finishLine ??
                  weekLine ??
                  (paceVerdict?.speaks ? paceVerdict.line : null)
                }
                lineTone={weekLine ? "running" : null}
                compactObject={finishPlan}
                lineIcon={
                  finishReward?.tone === "achievement" ? "trophy" : null
                }
                week={
                  /* As on a lift's finish: the week, with what comes next as
                     its caption. A finished plan shows its own weeks. */
                  doneShown && !finishPlan ? (
                    <OptionalSummaryBoundary>
                      <Suspense fallback={<div className="h-[76px]" />}>
                        <RunFinishWeek
                          sessionDay={summaryDay}
                          next={nextRunLine}
                        />
                      </Suspense>
                    </OptionalSummaryBoundary>
                  ) : null
                }
              />
              {planReward && (
                <div className="mt-5 min-h-8 w-full">
                  <OptionalSummaryBoundary>
                    <Suspense fallback={null}>
                      <PlanWeeksBar
                        weeks={planReward.weeks}
                        unit={planReward.starter ? "stage" : "week"}
                      />
                    </Suspense>
                  </OptionalSummaryBoundary>
                </div>
              )}
              {/* The starter goal reached: what comes next, on the spot, the
                  same goals Home's and Train's Done card offers (owner, 29
                  November 2026). Taking one answers that card too; Done here
                  does not, so the card still asks on Home. */}
              {planReward?.starter && profile?.starterGoal?.startedOn && (
                <section
                  aria-labelledby={nextId}
                  className="mt-6 w-full space-y-2 text-left"
                >
                  <SectionHeading id={nextId} size="compact">
                    What’s next
                  </SectionHeading>
                  <OptionalSummaryBoundary>
                    <Suspense fallback={null}>
                      <StarterNextGoals
                        labelledBy={nextId}
                        fiveKSeconds={fiveKToday}
                        onSelect={(path) => {
                          starterDone.dismiss();
                          navigate(path);
                        }}
                      />
                    </Suspense>
                  </OptionalSummaryBoundary>
                </section>
              )}
            </div>
          </div>

          {/* The plan's reward stands on the runner, as a lift's reward on
              its lift: the run's route comes under it. */}
          {finishPlan && points.length > 1 && (
            <div
              ref={mapContainerRef}
              className="relative mx-4 mt-6 h-56 overflow-hidden rounded-2xl"
            >
              {renderRouteMap("card")}
            </div>
          )}
          {finishPlan && points.length > 1 && avgPaceSeconds > 0 && (
            <PaceLegend className="mx-4 pb-0" />
          )}

          {/* Below the first screen: the week, the run's numbers, its
              splits and climb, and what the runner adds to it. */}
          <div className="h-6" aria-hidden="true" />

          {/* Results, as Strava's: under the reward, the distances this
              run placed 1st to 3rd at (Run29), then its segments that
              placed (Run30 call 1), which join it when the server has
              timed them. A new best at a distance is the reward above.
              Under a reward's sentence it says none of its own. */}
          {finishFacts &&
            (finishFacts.placings.length > 0 || segmentResults.length > 0) && (
              <div className="mx-4 mb-4">
                <RunResultsCard
                  placings={finishFacts.placings}
                  segments={segmentResults}
                  runId={savedRunId}
                  unit={unit}
                  rewardAbove={finishLine !== null}
                />
              </div>
            )}

          {/* The badge this run earned sits directly below the hero and results
              (same placement as lift's SessionCompleteScreen), instead of
              buried at the bottom below splits, elevation, shoes and notes. */}
          {saved && <SessionBadge className="mx-4 pb-4" />}

          {/* Offline notice */}
          {!isOnline && !saved && (
            <div className="mx-4 mb-4 px-4 py-3 rounded-xl border border-border bg-muted flex items-center gap-2.5 text-sm">
              <WifiOff size={20} className="shrink-0 text-warning-strong" />
              <div>
                <p className="font-medium text-foreground text-xs">
                  You’re offline
                </p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Run will sync automatically when you reconnect
                </p>
              </div>
            </div>
          )}

          {/* Post-completion kudos (Phase 2) — after the run is banked, if
              someone the user follows also trained today. Renders nothing
              otherwise; once/day; dismissible. */}
          {saved && (
            <OptionalSummaryBoundary>
              <Suspense fallback={null}>
                <SavedSessionKudos
                  uid={user?.uid}
                  fromName={profile?.displayName}
                  className="mx-4 mb-4"
                />
              </Suspense>
            </OptionalSummaryBoundary>
          )}

          {/* P3-1: save-time mismatch reconciliation.
          Fires only when the saved run is off-plan AND points at a
          still-planned scheduled slot. A run that matches its planned
          day completes it through the claims (useClaimMapForProgram), with no
          write here; this is the "you did something else, what should
          the scheduled slot do?" dialog. State is local to this
          RunSummary mount.

          Conditions for the card to appear:
            - run was saved successfully (saved === true)
            - run is valid (the invalid-save banner handles those)
            - planMetadata indicates a real plan context (mode !== freeform,
              scheduledRunId or plannedRunDayIndex present)
            - planMetadata.offPlan === true (mismatch occurred)
            - the scheduled run is still in `planned` status (no point
              reconciling a terminal-state day)
            - the user hasn't picked an option yet (reconciliation
              still 'pending') */}
          {saved &&
            !isInvalid &&
            reconciliation === "pending" &&
            (() => {
              const m = runConfig?.planMetadata;
              if (!m) return null;
              if (m.planMode === "freeform") return null;
              if (!m.offPlan) return null;
              const refKey = m.scheduledRunId ?? m.plannedRunDayIndex;
              if (refKey === null || refKey === undefined) return null;
              // Resolve current scheduled-run status from programState. If
              // the runDay is already terminal (completed / skipped / etc.)
              // there's nothing to reconcile — the user must have already
              // resolved it elsewhere (Week tab overflow, for instance).
              const runDay = programState?.runDays?.find((rd) =>
                typeof refKey === "string"
                  ? rd.id === refKey
                  : rd.dayIndex === refKey
              );
              if (runDay && runDay.status && runDay.status !== "planned")
                return null;

              const plannedTypeLabel = m.plannedTemplateType ?? "planned run";

              return (
                <div className="mx-4 mb-4 p-4 rounded-2xl border border-border bg-muted space-y-3">
                  <div>
                    <p className="text-sm font-semibold text-foreground">
                      Off-plan save
                    </p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {`This didn’t match today’s ${plannedTypeLabel}. What should happen to the planned run?`}
                    </p>
                  </div>
                  <div className="grid grid-cols-1 gap-2">
                    <Button
                      variant="sport-tinted"
                      fullWidth
                      disabled={reconciliationBusy}
                      onClick={async () => {
                        if (reconciliationBusyRef.current) return;
                        reconciliationBusyRef.current = true;
                        setReconciliationBusy(true);
                        haptic("light");
                        try {
                          // PR-J Q2 chunk B2: reconciliation now writes
                          // to manualCompletions (Q2 P11) instead of
                          // setting status=completed_exact. The slot's ✅
                          // derives from the OR over (saved-run match,
                          // manual map, legacy status) per Q1 P27.
                          // `refKey` is the runDay.id when present; the
                          // dayIndex fallback was a pre-PR-J overload, so a
                          // legacy key completes the slot this card found.
                          // "Marked complete" only when it was: a refusal
                          // (a race completes by logging it) is said by the
                          // writer, and the card stays.
                          const runDayId =
                            typeof refKey === "string" ? refKey : runDay?.id;
                          if (!runDayId) return;
                          const outcome = await markManualComplete(runDayId);
                          if (changeStands(outcome))
                            setReconciliation("completed");
                        } catch (err) {
                          logger.warn(
                            "[RunSummary] reconciliation: markManualComplete failed:",
                            err
                          );
                          toast.error("Couldn’t update your plan. Try again.");
                        } finally {
                          reconciliationBusyRef.current = false;
                          setReconciliationBusy(false);
                        }
                      }}
                    >
                      Mark scheduled run complete
                    </Button>
                    <Button
                      variant="secondary"
                      fullWidth
                      disabled={reconciliationBusy}
                      onClick={async () => {
                        if (reconciliationBusyRef.current) return;
                        reconciliationBusyRef.current = true;
                        setReconciliationBusy(true);
                        haptic("light");
                        try {
                          const outcome = await skipRunDay(refKey);
                          if (changeStands(outcome))
                            setReconciliation("skipped");
                        } catch (err) {
                          logger.warn(
                            "[RunSummary] reconciliation: skipRunDay failed:",
                            err
                          );
                          toast.error("Couldn’t update your plan. Try again.");
                        } finally {
                          reconciliationBusyRef.current = false;
                          setReconciliationBusy(false);
                        }
                      }}
                    >
                      Skip scheduled run
                    </Button>
                    <Button
                      variant="ghost"
                      fullWidth
                      disabled={reconciliationBusy}
                      onClick={() => {
                        haptic("light");
                        setReconciliation("dismissed");
                        // Persist so re-mounts of this same saved run
                        // don't re-prompt. Same key the dismissal read
                        // above uses.
                        // Storage unavailable — the dismissal still
                        // sticks for this mount via React state; it just
                        // won't survive a re-mount. Acceptable degraded
                        // mode.
                        if (savedRunId) {
                          writeString(
                            `tropos:reconcileDismissed:${savedRunId}`,
                            "1"
                          );
                        }
                      }}
                    >
                      Leave open (decide later)
                    </Button>
                  </div>
                </div>
              );
            })()}

          {/* P3-1: post-reconciliation confirmation pill. Replaces the
          prompt once the user picks an option so they get clear
          feedback that the choice landed. Auto-fades visually by
          living in the same flow position as the prompt. */}
          {saved &&
            !isInvalid &&
            (reconciliation === "completed" ||
              reconciliation === "skipped") && (
              <div
                className="mx-4 mb-4 px-4 py-2.5 rounded-xl text-xs"
                style={{
                  background: "hsl(var(--muted) / 0.5)",
                  color: "hsl(var(--muted-foreground))",
                }}
              >
                {reconciliation === "completed"
                  ? "Scheduled run marked complete."
                  : "Scheduled run skipped."}
              </div>
            )}

          {/* The context-aware primary stat, for intervals and races
              only, above the stats card of four. A race's is its time,
              under the distance headline at the top of the page. Every
              other run goes from the headline to the stats card. */}
          {shownPrimaryStat && (
            <div className="mx-4 mb-3 p-4 rounded-2xl text-center surface-flat bg-running/8">
              <p className="text-3xl font-extrabold font-figure text-running-strong">
                {shownPrimaryStat.value}
              </p>
              <p className="text-xs text-muted-foreground mt-1">
                {shownPrimaryStat.label}
              </p>
            </div>
          )}

          {/* The goal race against what Tropos predicted for it. */}
          <RacePredictionResult
            record={raceRecord}
            actualS={raceTimeS}
            className="mx-4 mb-3"
          />

          {/* Stats (DS3): pace, calories and climb in one card, the
              distance and the time having moved up to the headline. Each
              figure is plain: pace was the hydration teal and calories the
              success green, colour spent on nothing. */}
          <div className="px-4 mb-4">
            <RunStatGrid
              stats={[
                // The headline has said the time ("km in 30:12"), so it is
                // here only when the clock and the moving time differ.
                ...(timeStat.detail ? [timeStat] : []),
                {
                  label: "Average pace",
                  value: paceMinSec(avgPaceSeconds, unit),
                  unit: paceUnitLabel(unit),
                  // What the climb cost, under the pace it explains.
                  detail: gap
                    ? {
                        label: "On the flat",
                        value: paceMinSec(gap.gapSecondsPerKm, unit),
                      }
                    : undefined,
                },
                {
                  label: "Calories",
                  value: formatCalories(calories),
                  unit: CALORIE_UNIT,
                },
                // Climb is read from the trace: a treadmill or typed-in
                // run has none to show, and "0 m" would say it was flat.
                ...(state.points.length > 1
                  ? [
                      {
                        label: "Elevation gain",
                        value: elevationLabel(elevationGain, unit, false),
                        unit: elevationUnitLabel(unit),
                      },
                    ]
                  : []),
              ]}
            />
          </div>
          {/* The run half of the completion delight beat (the lift side
              has `getVolumeComparison`), under the stats card, which peeks
              above the footer. Lives in the VALID branch, so a
              sub-threshold GPS glitch never claims "40 Olympic pool
              lengths". */}
          {funComparison && (
            <p className="px-4 -mt-2 mb-4 text-sm text-muted-foreground">
              {funComparison}
            </p>
          )}
          {heartRatePreview && (
            <div className="px-4 mb-4">
              <HeartRateSummaryCard summary={heartRatePreview} />
            </div>
          )}

          {/* Rev1 PR2 — what this run did to your week. The card reads the
              week when this screen opens, which is before Save, so it is
              handed this run to count; once saved, the id keeps it from
              being counted twice. Null while loading; no jank. Saved, the
              first screen draws the week instead (`RunFinishWeek`). */}
          {(!doneShown || finishPlan) && (
            <div className="px-4 mb-4">
              <OptionalSummaryBoundary>
                <Suspense fallback={null}>
                  <WeekPulseView pulse={weekPulse} />
                </Suspense>
              </OptionalSummaryBoundary>
            </div>
          )}

          {/* Pace Trend Badge + Run8-Vocab Adherence chip.
              Adherence chip surfaces "Planned" / "Custom" / "Extra"
              against the user's plan when planMetadata is present
              (null for freeform / legacy runs — chip hidden). Sits
              alongside the pace-trend badge in the same centered
              row so the user reads both signals together. */}
          {((paceTrend && paceTrend.trend !== "no-data") || adherenceLabel) && (
            <div className="mx-4 mb-4 flex justify-center flex-wrap gap-2">
              {paceTrend && paceTrend.trend !== "no-data" && (
                <span
                  className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-sm font-semibold ${paceTrend.className}`}
                >
                  {paceTrend.trend === "pr" && (
                    /* Inherits the badge's --achievement-strong rather
                       than carrying the identity: the gold identity is
                       the weakest of the semantic set (2.91:1 on a /15
                       chip, per index.css) and this icon sits inside a
                       tint of its own colour. */
                    <Trophy size={16} />
                  )}{" "}
                  {paceTrend.label}
                </span>
              )}
              {adherenceLabel && (
                /* Same row, same 14px semibold, and all three chips
                   were short. "Extra" painted the raw --running
                   IDENTITY as small text, which tokenContrast.test.ts
                   pins at only the 3:1 LARGE-text bar ("fixed
                   identity, large text only") — it takes the coral AA
                   step now. "Planned" had the right text step on a
                   frozen hex tint. "Custom" was --muted-foreground on
                   a /10 tint OF ITSELF: 4.06:1 on the page canvas,
                   4.49:1 on muted, because a tint of the text colour
                   can only eat into its own contrast. It sits on
                   --muted, the house raised-tile surface, at 5.10:1.
                   `text-foreground` there would have been 15:1, making
                   the least notable state the loudest label in the
                   row; the other chips land at 4.50-4.82, so this
                   keeps the three even. Tints are classes now, so
                   tokenContrast measures the two stepped ones. */
                <span
                  className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-sm font-semibold ${
                    adherenceLabel === "Extra"
                      ? "bg-running/10 text-running-strong"
                      : adherenceLabel === "Custom"
                        ? "bg-muted text-muted-foreground"
                        : "bg-muted text-foreground"
                  }`}
                  aria-label={`Plan adherence: ${adherenceLabel}`}
                >
                  {adherenceLabel === "Planned" && (
                    <CheckCircle
                      className="size-4 shrink-0 text-success-strong"
                      aria-hidden="true"
                    />
                  )}
                  {adherenceLabel}
                </span>
              )}
            </div>
          )}

          {/* A race plan's week. The week's runs against the plan's are
              the card's above: this row counted them a second time. */}
          {raceWeek && (
            <div className="mx-4 mb-4 px-3 py-2.5 rounded-xl bg-card border border-transparent flex items-center justify-center text-xs surface-flat">
              <span className="font-semibold text-foreground">
                {racePlanWeekLabel(raceWeek, "long")}
              </span>
            </div>
          )}

          {/* Best efforts: the quickest 1K / 5K / 10K anywhere in the
              track. The same card a saved run shows. */}
          {bestEfforts.length > 0 && (
            <div className="px-4 mb-4">
              <BestEffortsCard efforts={bestEfforts} />
            </div>
          )}

          {/* Splits: one table, lap, pace and climb, with a bar per lap
              for its speed, and the only view of the laps here. A saved
              run shows the same table. */}
          {(displaySplits.length > 0 || (state.lapSplits?.length ?? 0) > 0) && (
            <div className="px-4 mb-4">
              <SplitsTable
                splits={displaySplits}
                lapUnit={lapUnit}
                unit={unit}
                lapSplits={state.lapSplits}
                averagePaceSeconds={avgPaceSeconds}
                selectedSplit={selectedSplitKm}
                onSelectSplit={setSelectedSplitKm}
                onShowOnMap={
                  points.length > 1
                    ? () =>
                        mapContainerRef.current?.scrollIntoView({
                          block: "start",
                        })
                    : undefined
                }
              />
            </div>
          )}

          {/* Elevation profile */}
          {points.length > 0 && (
            <div className="px-4 mb-4">
              <ElevationProfile points={points} onScrubPoint={setScrubPoint} />
            </div>
          )}

          {/* Actions — the inline "Share to feed" toggle was replaced by
          the ShareComposerSheet that opens after Save. The composer
          covers the same surface (feed visibility + remembered default)
          plus optional caption, so duplicating the toggle here would
          be confusing. */}
          <div className="px-4 space-y-2">
            {/* The run's name, edited where it stands: prefilled, and given
                back if left empty. Once the run is written its name has
                gone with it, and out on the post, so it is shown, not
                edited; a Retry after that resumes the same run. */}
            {savedRunId === null &&
            (canShowNormalSave({ isInvalid: false, saveStatus }) ||
              canShowRetrySave({ saveStatus })) ? (
              <div className="relative">
                <input
                  type="text"
                  value={runName}
                  onChange={(e) => setNameDraft(e.target.value)}
                  onBlur={() => {
                    if (!runName.trim()) setNameDraft(null);
                  }}
                  aria-label="Run name"
                  readOnly={saveStatus === "saving"}
                  maxLength={RUN_NAME_MAX}
                  autoComplete="off"
                  enterKeyHint="done"
                  dir="auto"
                  className="ds-input pr-11 text-base font-bold"
                />
                <Pencil
                  aria-hidden="true"
                  className="pointer-events-none absolute right-4 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                />
              </div>
            ) : (
              receipt?.name && (
                <p
                  dir="auto"
                  className="text-base font-bold text-foreground break-words"
                >
                  {receipt.name}
                </p>
              )
            )}
            {/* What the run-walk ladder counts by, so it is asked first. As
                skippable as the effort below: unanswered, the run counts if
                it lasted most of the session. */}
            {!isInvalid && asksIfRanAll && (
              <div className="space-y-2">
                <SectionHeading size="compact" className="px-1">
                  {RAN_ALL_QUESTION}
                </SectionHeading>
                <SegmentedControl
                  options={[...RAN_ALL_OPTIONS]}
                  value={ranAll}
                  onChange={(v) => setRanAll((cur) => (cur === v ? null : v))}
                  ariaLabel={RAN_ALL_QUESTION}
                  layout="fill-wrap"
                />
              </div>
            )}
            {/* RUN-03: optional one-tap effort check-in. Hidden for invalid
                runs (nothing meaningful to calibrate against). Skippable —
                null is a first-class answer, so no segment starts selected
                and saving without touching it is fine. The notes field
                below keeps free text but no longer owns "how did it feel". */}
            {!isInvalid && (
              <div className="space-y-2">
                <SectionHeading size="compact">How did it feel?</SectionHeading>
                <SegmentedControl
                  options={[
                    { value: "easier", label: "Easier" },
                    { value: "matched", label: "About right" },
                    { value: "harder", label: "Harder" },
                  ]}
                  value={relativeEffort}
                  onChange={(v) =>
                    // Tap the selected segment again to clear (back to skipped).
                    setRelativeEffort((cur) => (cur === v ? null : v))
                  }
                  ariaLabel="How did this run feel compared to what you expected?"
                  layout="fill-wrap"
                />
              </div>
            )}
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Any notes about this run…"
              aria-label="Run notes"
              rows={3}
              className="ds-input resize-none text-sm"
            />

            {/* A manually-entered distance is a TYPED number, so it can be
                wrong by any amount — 5 km for a 6 km treadmill run is as
                wrong as it gets while still looking ordinary. The
                invalid-run review cannot serve this: it needs the number
                to breach a threshold before it appears, which is exactly
                what a plausible typo does not do.
                Outdoor GPS is excluded: that distance came from a sensor,
                and there is no typo to fix. Pre-save only — afterwards the
                figure is on the account and correcting it is a different
                operation. */}
            {typedDistance &&
              canShowNormalSave({ isInvalid: false, saveStatus }) && (
                <EditDistance
                  unit={unit}
                  distanceKm={distanceKm}
                  onCommit={setEditedDistanceMeters}
                />
              )}

            {/* Pace insight — surfaced at the post-run decision moment,
                before navigation. Only in this valid-run post-save stack;
                explicit approve/dismiss, never a silent benchmark change. */}
            {saved && paceInsight.insight && (
              <PaceInsightCard
                insight={paceInsight.insight}
                onAccept={paceInsight.accept}
                onDismiss={paceInsight.dismiss}
              />
            )}

            {/* A finished plan's first screen holds its plan's weeks, so what
                comes next is said here. */}
            {saved && finishPlan && nextRunLine && (
              <p className="text-sm text-muted-foreground">{nextRunLine}</p>
            )}
            {saved && (
              <CompletionExtras share={shareAction} badge={false} kind="run" />
            )}

            {/* The save action the post-save fields never had. It appears
                only once they differ from what was written, so a user who
                changes nothing sees the same two-button stack as before —
                and one who corrects a note is not left with Done as the
                only way out, which discarded the correction. */}
            {notesDirty && (
              <Button
                variant="secondary"
                fullWidth
                onClick={() => void handleUpdateFields()}
                loading={updating}
              >
                Save changes
              </Button>
            )}

            {doneShown && (
              /* FOOD-02: post-run → Food handoff, the same link the lift's
                 finish has (App1 Q30). Only rendered in the valid-run path
                 (this whole stack is), post-save. */
              <RecoveryFoodButton
                onClick={async () => {
                  haptic("light");
                  if (notesDirty) {
                    const ok = await handleUpdateFields({ leaving: true });
                    if (!ok) return;
                  }
                  navigate(recoveryFoodPath("run"));
                }}
              />
            )}

            {canShowDiscard({ saveStatus }) && (
              <Button
                variant="destructive-tinted"
                fullWidth
                onClick={handleDiscard}
              >
                Discard
              </Button>
            )}
          </div>

          {/* The page's one main action stays in thumb reach, as on the
              lift's finish (Pol1): pinned to the bottom of the screen
              while the page scrolls under it. Save run before the save,
              wherever the splits run to, then Done in its place. */}
          {(canShowNormalSave({ isInvalid: false, saveStatus }) ||
            canShowRetrySave({ saveStatus }) ||
            doneShown) && (
            <div
              data-testid="summary-footer"
              className={cn(
                "sticky bottom-0 z-10 mt-4 border-t border-border/35 bg-background px-4",
                // Saved, the lift finish's footer to the pixel.
                doneShown
                  ? "pt-2.5 pb-[calc(0.4rem+var(--safe-bottom))]"
                  : "pt-3 pb-[calc(0.75rem+var(--safe-bottom))]"
              )}
            >
              {canShowRetrySave({ saveStatus }) ? (
                /* A failed save keeps its answer where Save run was: the
                   same RetryBanner InvalidRunReview uses. A toast fires
                   too, but Safari's bottom chrome can hide it. */
                <RetryBanner error={saveError} onRetry={handleSave} />
              ) : doneShown ? (
                /* One Share: the card, and under it the run's other ways
                   out (its Circle, its race's community, its GPX file).
                   Done is the screen's one filled button, neutral (DS4
                   call 1a); under them, the save's state. */
                <>
                  <div className="flex gap-3">
                    {canShowShare({ isInvalid: false, saveStatus }) && (
                      <Button
                        variant="outline"
                        size="lg"
                        className="flex-1"
                        onClick={handleShare}
                        leftIcon={
                          <Share className="size-4" aria-hidden="true" />
                        }
                      >
                        Share
                      </Button>
                    )}
                    <Button
                      ref={doneRef}
                      variant="neutral"
                      size="lg"
                      className="flex-[1.4]"
                      loading={updating}
                      onClick={async () => {
                        haptic("light");
                        if (notesDirty) {
                          const ok = await handleUpdateFields({
                            leaving: true,
                          });
                          if (!ok) return;
                        }
                        navigate("/program?tab=run");
                      }}
                    >
                      Done
                    </Button>
                  </div>
                  <p
                    role="status"
                    className="mt-1.5 flex items-center justify-center gap-1 text-xs text-muted-foreground"
                  >
                    {!pendingSync && (
                      <Check className="size-3.5" aria-hidden="true" />
                    )}
                    {pendingSync
                      ? isOnline
                        ? "Saved on this phone · waiting to sync"
                        : "Saved on this phone. Syncs when you’re back online"
                      : "Saved"}
                  </p>
                </>
              ) : (
                <Button
                  variant="neutral"
                  fullWidth
                  onClick={handleSave}
                  loading={saveStatus === "saving"}
                >
                  Save run
                </Button>
              )}
            </div>
          )}
        </>
      )}

      {/* CIRCLE-SESSION-01 — lazily mounted: zero Goal Space reads
          unless the user explicitly opens the share flow. */}
      {user && circleShareOpen && (
        <CircleShareSheet
          open
          onOpenChange={setCircleShareOpen}
          uid={user.uid}
        />
      )}

      {/* The 50th or 100th session, a year of Tropos or 1,000 km, full
          screen over the saved finish (App1 Q58). It counts from the
          runs this screen already read, when it read them all. */}
      {user && (
        <AnniversaryGate
          uid={user.uid}
          session={anniversaryRun}
          startDay={startDayKey(profile?.createdAt)}
          runs={
            historyRead?.known && historyRead.uid === user.uid
              ? historyRead.runs
              : null
          }
          held={shareOpen || flyoverOpen || flightOn}
        />
      )}

      {flyoverOpen && flyoverPoints.length > 1 && (
        <Suspense fallback={null}>
          <RunFlyoverModal
            points={flyoverPoints}
            title={runName}
            distanceM={distance}
            durationSec={elapsed}
            avgPaceSecPerKm={avgPaceSeconds}
            climbM={elevationGain ?? 0}
            unit={unit}
            splits={lapUnit === unit ? displaySplits : undefined}
            onClose={() => setFlyoverOpen(false)}
          />
        </Suspense>
      )}

      {flightOn && (
        <FinishFlight
          points={privacyZonesLoading ? null : flyoverPoints}
          title={runName}
          distanceM={distance}
          durationSec={elapsed}
          avgPaceSecPerKm={avgPaceSeconds}
          climbM={elevationGain ?? 0}
          unit={unit}
          splits={lapUnit === unit ? displaySplits : undefined}
          onReady={flight.onReady}
          onLeave={flight.end}
          onSave={() => {
            flight.end();
            afterOverlayLeaves(() => void handleSave());
          }}
        />
      )}

      {/* S1 share-card system — customization sheet + new renderer */}
      {shareOpen && (
        <ShareCardSheet
          open={shareOpen}
          onOpenChange={setShareOpen}
          extras={shareExtras}
          data={{
            template: "run",
            handle: profile?.displayName || "Athlete",
            // Posted to the feed: the card links to the post while public.
            postId: postedActivityId(shareAction),
            // Saved: any other card's page goes with the run (Soc17).
            runId: savedRunId ?? undefined,
            // The finish screen's words and colour, on the card (DS4).
            headline: heroCopy,
            line: finishCardLine,
            tone: finishReward?.tone,
            date: formatDayMonthYear(runDate),
            points: privacyZonesLoading || privacyZonesError ? [] : points,
            distanceKm: distance / 1000,
            durationSec: elapsed,
            paceSecPerKm: avgPaceSeconds,
            elevationM: elevationGain ?? undefined,
            splits: displaySplits.map((s) => ({
              lap: s.km,
              paceSecPerKm: s.paceSeconds,
            })),
          }}
        />
      )}

      <ConfirmDialog
        open={showDiscardConfirm}
        title="Discard this run?"
        description="This can’t be undone."
        confirmLabel="Discard"
        destructive
        onConfirm={() => {
          haptic("heavy");
          setShowDiscardConfirm(false);
          if (user?.uid) {
            clearStoredRun(user.uid);
            if (state.identity) {
              clearHeartRateSession(user.uid, state.identity.sessionId);
              void clearWatchRunSession(state.identity.sessionId);
            }
          }
          navigate("/");
        }}
        onCancel={() => setShowDiscardConfirm(false)}
      />
    </div>
  );
}

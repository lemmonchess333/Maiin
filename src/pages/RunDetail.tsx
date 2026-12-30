import {
  formatDayMonthYear,
  formatWeekdayDayMonthYear,
} from "@/utils/formatters";
import {
  Suspense,
  useEffect,
  useState,
  useRef,
  useCallback,
  useMemo,
  type CSSProperties,
} from "react";
import { useParams, useNavigate, useLocation } from "react-router-dom";
import { trainingHistoryReturnTo } from "@/lib/trainingHistory";
import { goBackOr } from "@/lib/backNavigation";
import { haptic } from "@/lib/haptic";
import { lazyRetry } from "@/lib/lazyRetry";
import {
  ChevronLeft,
  Info,
  AlertTriangle,
  Navigation,
  MoreHorizontal,
  Share,
  Bookmark,
  Repeat,
  Pencil,
  Spline,
  Scissors,
  Download,
} from "lucide-react";
import MapDisc from "@/components/run/MapDisc";
import RunRouteMapOverlays from "@/components/run/RunRouteMapOverlays";
import { Button } from "@/components/ui/Button";
import { ChoiceSheet } from "@/components/ui/ChoiceSheet";
import { SettingsGroup, SettingsRow } from "@/components/settings/SettingsList";
import { IconButton } from "@/components/ui/IconButton";
import { BackButton } from "@/components/ui/BackButton";
import { usePrivacyZones } from "@/hooks/usePrivacyZones";
import { applyPrivacyZones } from "@/lib/privacyZones";
import { clipRouteEnds, DEFAULT_CLIP_METERS } from "@/lib/shareCard/polyline";
import { useShareRoute } from "@/hooks/useShareRoute";
import { saveRoute } from "@/lib/savedRoutes";
import { logger } from "@/lib/logger";
import { toast } from "@/lib/toast";
import {
  describeRouteConfidence,
  type RouteQuality,
} from "../lib/routeQuality";
import { useProfileSelector, useUid } from "../lib/auth";
import { runTemplateIdOf } from "../lib/runPlanMetadata";
import {
  asksRanAll,
  asRanAll,
  RAN_ALL_QUESTION,
} from "@/features/program/ranAllOfIt";
import type { RanAll } from "@/types/run";
import {
  isOutdoorGpsRun,
  isTreadmillRun,
  type RunSource,
} from "../lib/runGuards";
import { gradeAdjustedPace } from "../lib/gradeAdjustedPace";
import RunMap from "../components/run/RunMapLazy";
import PaceLegend from "../components/run/PaceLegend";
import SplitsTable from "../components/run/SplitsTable";
import BestEffortsCard, {
  type BestEffort,
} from "../components/run/BestEffortsCard";
import { KEPT_ROUTE_POINTS } from "@/lib/routeSegments";
import { useRunPlacings } from "@/hooks/useRunPlacings";
import { useRouteHistory } from "@/hooks/useRouteHistory";
import { useRaceHistory } from "@/hooks/useRaceHistory";
import {
  canChooseGhost,
  gapWords,
  ghostOf,
  ghostRace,
  pointAtClock,
  routeLine,
  type GhostChoice,
  type RouteRun,
} from "@/lib/runGhost";
import {
  canChooseRaceGhost,
  raceGhostOf,
  raceHistoryLine,
  raceSplitGhostRace,
} from "@/lib/raceGhost";
import type { FlyoverGhost } from "@/components/run/PlayerHud";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import type { PlacedRun } from "@/lib/runPlacings";
import { keptBestEfforts, parseSavedRun } from "@/lib/savedRuns";
import { healthImportOf } from "@/lib/healthRunRecord";
import { HEALTH_RUNS_COPY, sourceLine } from "@/lib/healthRunCopy";
import ElevationProfile from "../components/analytics/ElevationProfile";
import { Card } from "@/components/ui/Card";
import SectionLabel from "@/components/ui/SectionLabel";
import ShareCardSheet from "@/components/share/ShareCardSheetLazy";
import DeleteSessionAction from "@/components/session/DeleteSessionAction";
import SessionLoadState from "@/components/session/SessionLoadState";
import { useSessionDoc } from "@/hooks/useSessionDoc";
import {
  distanceLabel,
  distanceValue,
  noSplitsReason,
  paceMinSec,
} from "@/lib/runLabels";
import {
  distanceUnitLabel,
  elevationUnitLabel,
  paceUnitLabel,
} from "@/lib/distanceUnits";
import RunStatGrid from "@/components/run/RunStatGrid";
import HeartRateSummaryCard from "@/components/run/HeartRateSummaryCard";
import { isSteadyRunPlan, type RunPacePlan } from "@/lib/steadyRun";
import RacePredictionResult from "@/components/run/RacePredictionResult";
import {
  defaultStretch,
  moveNearerEnd,
  nearestPointIndex,
  type PointRange,
} from "@/lib/segments";
import { parseGoalRaceRecord } from "@/lib/racePrediction";
import { elapsedSecondsOf, raceSeconds, runTimeStat } from "@/lib/runElapsed";
import {
  detectBestEfforts,
  movingClockMs,
  splitPointRange,
  splitsForDisplay,
  type GPSPoint,
} from "@/lib/gps";
import {
  parseRunLapSplits,
  uncertainIntervalTotal,
  reliableEffortTrace,
} from "@/lib/runLaps";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import { useIsDarkTheme } from "@/hooks/useIsDarkTheme";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { elevationLabel, runTitle } from "@/lib/runLabels";
import { CALORIE_UNIT, formatCalories } from "@/utils/formatNutrition";
import { parseLocalDate } from "@/lib/dateHelpers";
import { isRunDateKey } from "@/lib/runExecutionEvidence";
import { isVolumeEligible } from "@/lib/runStatsEligibility";

const RenameRunSheet = lazyRetry(
  () => import("@/components/run/RenameRunSheet")
);
const RunNotesSheet = lazyRetry(() => import("@/components/run/RunNotesSheet"));
const RunCropSheet = lazyRetry(() => import("@/components/run/RunCropSheet"));
/* Loaded only when the runner opens the interactive 3D Flyover stage. */
const RunFlyoverModal = lazyRetry(
  () => import("@/components/run/RunFlyoverModal")
);
/* Loaded on the first tap of "Make a segment", not with the page. */
const SegmentMaker = lazyRetry(() => import("@/components/run/SegmentMaker"));
/* The run's segment efforts arrive from the server after the page has
   drawn, so the card's code can too. */
const RunSegmentEfforts = lazyRetry(
  () => import("@/components/run/RunSegmentEfforts")
);
/* The runner's shoe list loads asynchronously after the page has drawn. */
const RunDetailShoeCard = lazyRetry(
  () => import("@/components/run/RunDetailShoeCard")
);

/**
 * The finish screen's "How did it feel?" answer, as a saved run reads it
 * back. The answer is against what the runner expected, so the words say
 * so. Anything else stored there reads as no answer.
 */
function effortLine(relativeEffort: unknown): string | null {
  switch (relativeEffort) {
    case "easier":
      return "Easier than expected";
    case "matched":
      return "About right";
    case "harder":
      return "Harder than expected";
    default:
      return null;
  }
}

/** The answer to "Did you run all of it?", as the run's page states it. */
function ranAllLine(ranAll: RanAll | null): string | null {
  if (ranAll === null) return null;
  if (ranAll === "all") return "Ran all of it";
  return ranAll === "some" ? "Walked some" : "Stopped early";
}

const textOf = (value: unknown) =>
  typeof value === "string" && value ? value : null;

function asRelativeEffort(
  value: unknown
): "easier" | "matched" | "harder" | null {
  return value === "easier" || value === "matched" || value === "harder"
    ? value
    : null;
}

/** A saved best effort that can be shown: a named distance and a time. */
function isBestEffort(value: unknown): value is BestEffort {
  const effort = value as Partial<BestEffort> | null;
  return (
    typeof effort?.label === "string" &&
    typeof effort.time === "number" &&
    Number.isFinite(effort.time) &&
    effort.time > 0 &&
    typeof effort.distance === "number" &&
    Number.isFinite(effort.distance)
  );
}

export default function RunDetail() {
  const { runId } = useParams<{ runId: string }>();
  const uid = useUid();
  return <RunDetailContent key={`${uid ?? ""}:${runId ?? ""}`} />;
}

function RunDetailContent() {
  const unit = useDistanceUnit();
  const { runId } = useParams<{ runId: string }>();
  const navigate = useNavigate();
  const historyReturnTo = trainingHistoryReturnTo(useLocation().state);
  const uid = useUid();
  const hideSharedRouteEnds = useProfileSelector((p) => p?.hideSharedRouteEnds);
  const profileWeightKg = useProfileSelector((p) => p?.weightKg);
  const profileDisplayName = useProfileSelector((p) => p?.displayName);
  // The day a running starter goal began, null for anyone not on one.
  const starterSince = useProfileSelector((p) =>
    p?.runMode === "starter" ? (p.starterGoal?.startedOn ?? null) : null
  );
  // The basemap follows the theme on screen, not the profile field.
  const darkTheme = useIsDarkTheme();
  const shareRouteWithPrivacy = useShareRoute();
  const privacy = usePrivacyZones();
  const savingRouteRef = useRef(false);
  const exportingTcxRef = useRef(false);
  const [savingRoute, setSavingRoute] = useState(false);
  const [exportingTcx, setExportingTcx] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const {
    status: runStatus,
    data: run,
    retry: retryRun,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } = useSessionDoc<Record<string, any> & { id: string }>(
    uid ?? undefined,
    "runs",
    runId
  );
  const [shareOpen, setShareOpen] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  /* The sheet loads on the first tap of the pencil, not with the page. */
  const [renameWanted, setRenameWanted] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [notesWanted, setNotesWanted] = useState(false);
  const [reflectionOverride, setReflectionOverride] = useState<{
    doc: Record<string, unknown>;
    notes: string | null;
    relativeEffort: "easier" | "matched" | "harder" | null;
    ranAll?: RanAll | null;
  } | null>(null);
  const [cropOpen, setCropOpen] = useState(false);
  const [cropWanted, setCropWanted] = useState(false);
  const [flyoverOpen, setFlyoverOpen] = useState(false);
  /* The name just saved, shown before the page reads the run again. */
  const [renamed, setRenamed] = useState<string | null>(null);
  const lapSplits = useMemo(
    () => parseRunLapSplits(run?.lapSplits),
    [run?.lapSplits]
  );
  const [replaying, setReplaying] = useState(false);
  /* The stretch being made a segment (Run26 call 3); null while the maker
     is closed. The map draws it, and a tap on the map moves its nearer
     end. */
  const [segmentRange, setSegmentRange] = useState<PointRange | null>(null);
  const [selectedSplitKm, setSelectedSplitKm] = useState<number | null>(null);
  const [scrubPoint, setScrubPoint] = useState<GPSPoint | null>(null);
  const [replayIndex, setReplayIndex] = useState(0);
  const reducedMotion = useReducedMotion();
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const replayRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const replayEndRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const sharedPoints = useMemo(
    () =>
      privacy.loading || privacy.error
        ? []
        : applyPrivacyZones<GPSPoint>(run?.points ?? [], privacy.zones),
    [run?.points, privacy.loading, privacy.error, privacy.zones]
  );

  const flyoverPoints = useMemo(() => {
    if (sharedPoints.length < 2) return [];
    return hideSharedRouteEnds === false
      ? sharedPoints
      : clipRouteEnds(sharedPoints, DEFAULT_CLIP_METERS);
  }, [sharedPoints, hideSharedRouteEnds]);

  /* Best efforts, as the finish screen listed them: saved with the run,
     worked out from the full trace. A run saved before they were kept
     has them searched in its kept track, but only when that track is
     whole. A thinned one (`KEPT_ROUTE_POINTS`) can only start and end a
     stretch on a kept point and cuts the route's corners, so its times
     read slow, measured on a straight route: 2 s on a 10 km run's 1K,
     10 s on a half marathon's, 25 s on a marathon's, up to 80 s on a
     winding 10K. A slow figure under "Best efforts" is worse than none.
     A run saved despite invalid figures has no efforts worth naming, as
     it had none on the finish screen. Memoised: the route replay
     re-renders this page twenty times a second. */
  const keptTrack = run?.points as GPSPoint[] | undefined;
  const keptDistance = run?.distance as number | undefined;
  const savedEfforts = run?.bestEfforts as unknown;
  const savedInvalid = run?.isInvalid === true;
  const bestEfforts = useMemo(() => {
    if (savedInvalid) return [];
    /* What the run saved, unless its kept trace has a step faster than
       any runner, which efforts timed before 2 Nov 2026 crossed: then the rule
       as it is now, on a trace kept whole, or none (`keptBestEfforts`,
       which Bests reads too). */
    const kept = keptBestEfforts({
      points: keptTrack,
      distance: keptDistance,
      bestEfforts: savedEfforts,
    });
    if (Array.isArray(savedEfforts) || !kept.splitsStandIn)
      return kept.efforts.filter(isBestEffort);
    return Array.isArray(keptTrack) &&
      keptTrack.length > 1 &&
      keptTrack.length < KEPT_ROUTE_POINTS
      ? detectBestEfforts(keptTrack, keptDistance ?? 0)
      : [];
  }, [keptTrack, keptDistance, savedEfforts, savedInvalid]);

  /* Your top three (Run29): the place the efforts above hold among the
     runs that started before this one, as those runs are now. The run is
     read as the saved-run reader reads every run it is ranked against
     (`parseSavedRun`: its start, its type, where it was run), and the
     times ranked are the ones the card shows. */
  const parsedRun = useMemo(
    () => (run && runId ? parseSavedRun(runId, run) : null),
    [run, runId]
  );
  const placingRun = useMemo<PlacedRun | null>(
    () => (parsedRun ? { ...parsedRun, bestEfforts } : null),
    [parsedRun, bestEfforts]
  );
  const placings = useRunPlacings(uid ?? undefined, placingRun);

  /* The ghost (Run32): the runs before this one on its route, and the one
     its Replay and 3D flyover race, your best by default or last time.
     Memoised, as above: the read starts again for a new run object. */
  const routeRun = useMemo<RouteRun | null>(
    () =>
      parsedRun && Array.isArray(keptTrack)
        ? { ...parsedRun, points: keptTrack }
        : null,
    [parsedRun, keptTrack]
  );
  const routeHistory = useRouteHistory(uid, routeRun);
  const raceHistoryResult = useRaceHistory(uid, parsedRun);
  const [ghostChoice, setGhostChoice] = useState<GhostChoice>("best");
  const ghostRun = routeHistory ? ghostOf(routeHistory, ghostChoice) : null;
  const raceGhostRun = raceHistoryResult
    ? raceGhostOf(raceHistoryResult, ghostChoice)
    : null;
  const race = useMemo(() => {
    if (routeRun && raceGhostRun) {
      return raceSplitGhostRace(routeRun, raceGhostRun);
    }
    return routeRun && ghostRun ? ghostRace(routeRun, ghostRun) : null;
  }, [routeRun, raceGhostRun, ghostRun]);
  const ghostSummaryLine = useMemo(() => {
    if (raceHistoryResult && parsedRun) {
      return raceHistoryLine(raceHistoryResult, parsedRun);
    }
    if (routeHistory && routeRun) {
      return routeLine(routeHistory, routeRun);
    }
    return null;
  }, [raceHistoryResult, parsedRun, routeHistory, routeRun]);
  const canSwitchGhost = raceHistoryResult
    ? canChooseRaceGhost(raceHistoryResult)
    : routeHistory
      ? canChooseGhost(routeHistory)
      : false;
  const flyoverGhost = useMemo<FlyoverGhost | null>(
    () =>
      race
        ? {
            race,
            choice: ghostChoice,
            onSwitch: canSwitchGhost
              ? () =>
                  setGhostChoice((choice) =>
                    choice === "best" ? "last" : "best"
                  )
              : undefined,
          }
        : null,
    [race, ghostChoice, canSwitchGhost]
  );

  const startReplay = useCallback(() => {
    if (!run?.points?.length) return;
    if (replayRef.current) clearInterval(replayRef.current);
    if (replayEndRef.current) clearTimeout(replayEndRef.current);
    setReplayIndex(0);
    setReplaying(true);
    const step = Math.max(1, Math.ceil(run.points.length / 60));
    const last = run.points.length - 1;
    // The index lives here, not in a state updater: React may call an
    // updater twice, and each call would start its own end timer.
    let index = 0;
    replayRef.current = setInterval(() => {
      index = Math.min(last, index + step);
      setReplayIndex(index);
      if (index >= last) {
        clearInterval(replayRef.current!);
        replayRef.current = null;
        replayEndRef.current = setTimeout(() => {
          replayEndRef.current = null;
          setReplaying(false);
        }, 600);
      }
    }, 50);
  }, [run]);

  // Cleanup replay interval
  useEffect(() => {
    return () => {
      if (replayRef.current) clearInterval(replayRef.current);
      if (replayEndRef.current) clearTimeout(replayEndRef.current);
    };
  }, []);

  /* Three states, three different words and actions. A single `!run`
     check cannot tell them apart — it renders one spinner for a run that
     is still arriving, one that was deleted and one the network failed to
     fetch, and the last two never stop. Retry belongs only on `failed`:
     on a deleted run it is a control that can never succeed. */
  if (runStatus !== "ready" || !run)
    return (
      <SessionLoadState
        status={runStatus}
        icon={Navigation}
        loadingLabel="Loading run"
        missingHeadline="Run not found"
        missingSub="It may have been deleted, or the link belongs to another account."
        failedHeadline="Couldn’t load this run"
        failedSub="Check your connection and try again. Nothing has been changed."
        onRetry={retryRun}
        backHref={historyReturnTo ?? "/history"}
        backLabel="History"
      />
    );

  const avgPace =
    run.duration > 0 && run.distance > 0
      ? (run.duration / run.distance) * 1000
      : 0;
  /* What the run was and where it was run: a treadmill run is one by its
     place, or by its type when saved before Pgm8. The GPS guard and the
     title read both. */
  const kind: RunSource = {
    activityType: run.activityType,
    place: run.place,
  };

  // Splits are per-lap segments derived from the GPS trace
  // (`calculateSplits` in lib/gps.ts — needs ≥2 points and at least one full
  // lap). A run legitimately has zero in three cases, so instead of a raw "0"
  // the tile explains the actual reason (`noSplitsReason`): no GPS trace at
  // all (treadmill / "track without GPS" manual runs), a run shorter than
  // one lap (a kilometre, or a mile for a miles reader), or GPS present but
  // no split data recorded.
  /* Mile laps are a different CUT of the run, made at its finish from the
     full trace: see splitsForDisplay for a run that kept none. */
  const { splits: displaySplits, lapUnit } = splitsForDisplay(unit, {
    splits: run.splits,
    mileSplits: run.mileSplits,
  });
  const splitCount = displaySplits.length;
  const hasGpsTrace = (run.points?.length ?? 0) > 1;
  const uncertainTotal =
    isOutdoorGpsRun(kind) &&
    uncertainIntervalTotal(lapSplits, run.routeQuality);
  const canCutRoute =
    !!uid && !!runId && hasGpsTrace && isOutdoorGpsRun(kind) && !run.isInvalid;
  const selectedSplit =
    selectedSplitKm !== null
      ? (displaySplits.find((s) => s.km === selectedSplitKm) ?? null)
      : null;
  const splitHighlight =
    !segmentRange && !replaying && selectedSplit !== null && hasGpsTrace
      ? splitPointRange(run.points, selectedSplit.km, lapUnit)
      : null;

  /* Run13 item 4 — grade-adjusted pace, DISPLAY-ONLY. Outdoor GPS runs
     with material climb (≥8 m/km, gated in the module) get the
     flat-equivalent under the average pace; treadmill / manual runs
     have no real elevation signal (a treadmill run by its place since
     Pgm8, or by its type before). Legacy runs without an activityType
     pass the outdoor guard (existing convention) but gate out on a
     missing elevationGain. Feeds nothing — trends / PRs stay raw. */
  const gap = isOutdoorGpsRun(kind)
    ? gradeAdjustedPace({
        distanceMeters: run.distance ?? 0,
        durationSeconds: run.duration ?? 0,
        elevationGainMeters: run.elevationGain ?? 0,
      })
    : null;
  const splitsEmptyReason = noSplitsReason(hasGpsTrace, run.distance, lapUnit);

  /* The ghost while Replay plays: where it was when this run was at the
     replayed point, and how far apart the two were there. */
  const replayedPoint = replaying
    ? (run.points?.[replayIndex] as GPSPoint | undefined)
    : undefined;
  const replayGhost =
    race && replayedPoint ? race.at(movingClockMs(replayedPoint)) : null;
  const replayGhostPoint = replayGhost
    ? pointAtClock(run.points as GPSPoint[], replayGhost.ghostClockMs)
    : null;
  const currentRelativeEffort =
    reflectionOverride?.doc === run
      ? reflectionOverride.relativeEffort
      : asRelativeEffort(run.relativeEffort);
  const currentNotes =
    reflectionOverride?.doc === run
      ? (reflectionOverride.notes ?? "")
      : typeof run.notes === "string"
        ? run.notes.trim()
        : "";
  /* "Did you run all of it?": asked of a run-walk or non-stop session, and
     of any run of a running starter goal, whose stages it is weighed by. */
  const currentRanAll =
    reflectionOverride?.doc === run && reflectionOverride.ranAll !== undefined
      ? reflectionOverride.ranAll
      : asRanAll(run.ranAll);
  const asksIfRanAll =
    isVolumeEligible(run) &&
    asksRanAll(
      runTemplateIdOf({
        actualTemplateId: textOf(run.actualTemplateId),
        plannedTemplateId: textOf(run.plannedTemplateId),
      }),
      !!starterSince && typeof run.date === "string" && run.date >= starterSince
    );
  const feltLine =
    [ranAllLine(currentRanAll), effortLine(currentRelativeEffort)]
      .filter(Boolean)
      .join(" · ") || null;
  const notes = currentNotes;

  const formatTime = (secs: number): string => {
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    const s = Math.floor(secs % 60);
    if (h > 0)
      return `${h}:${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
    return `${m}:${s.toString().padStart(2, "0")}`;
  };
  /* Elapsed time (Run28 call 2): from the clock's start to the finish, as
     the run was stamped; `duration` is the moving time. The goal race is
     timed on elapsed time (call 4). */
  const recordedElapsed = elapsedSecondsOf(
    run.recordingStartedAt,
    run.recordingEndedAt
  );

  /* The run's name, as it was saved and posted (`runName.ts`). A run
     saved before runs were named reads as its type. A named treadmill
     run says where it was run on its date line instead. */
  const savedName =
    typeof run.name === "string" && run.name.trim() ? run.name.trim() : null;
  const runName = renamed ?? savedName;
  const heading = runName ?? runTitle(kind);
  const treadmillNote = runName && isTreadmillRun(kind) ? " · Treadmill" : "";

  // A run synced later still belongs to the day it started. Legacy records
  // without a valid date retain their completion-time fallback.
  const date = isRunDateKey(run.date)
    ? parseLocalDate(run.date)
    : run.completedAt?.toDate?.();
  const dateStr = date ? formatWeekdayDayMonthYear(date) : "";

  const healthSource = healthImportOf(run.healthImport);

  const goBack = () => {
    haptic("light");
    goBackOr(navigate, historyReturnTo ?? "/history");
  };

  const openRename = () => {
    haptic("light");
    setRenameWanted(true);
    setRenameOpen(true);
  };

  const handleShare = () => {
    haptic("light");
    setShareOpen(true);
  };

  const shareThisRoute = () => {
    const label = heading;
    shareRouteWithPrivacy(
      `${label} · ${distanceLabel(run.distance, unit)}`,
      run.points
    );
  };

  // Save this run's trace as a reusable favourite (source "run") — the
  // "save/reuse" half of route planning v1. Same store the planner and GPX
  // import write to; it then appears under Saved routes in run setup.
  const saveThisRoute = async () => {
    if (!uid || savingRouteRef.current) return;
    savingRouteRef.current = true;
    setSavingRoute(true);
    const label = heading;
    try {
      await saveRoute(uid, {
        name: `${label} · ${distanceLabel(run.distance, unit)}`,
        points: run.points,
        source: "run",
      });
      toast.success("Route saved. Find it in run setup");
    } catch (err) {
      logger.error("[RunDetail] saveRoute failed", err);
      toast.error("Couldn’t save route");
    } finally {
      savingRouteRef.current = false;
      setSavingRoute(false);
    }
  };

  const exportThisRunTcx = async () => {
    if (exportingTcxRef.current) return;
    exportingTcxRef.current = true;
    setExportingTcx(true);
    try {
      const { exportRunTcx } = await import("@/lib/exportRunTcx");
      const startedAtMs =
        (run.startedAt as { toDate?: () => Date } | undefined)
          ?.toDate?.()
          ?.getTime() ??
        (
          run.recordingStartedAt as { toMillis?: () => number } | undefined
        )?.toMillis?.() ??
        run.points?.[0]?.timestamp ??
        (run.completedAt?.toDate
          ? run.completedAt.toDate().getTime() - (run.duration ?? 0) * 1000
          : date
            ? date.getTime() +
              12 * 3_600_000 -
              Math.min(run.duration ?? 0, 12 * 3_600) * 1000
            : Date.now());
      const hr = run.heartRate as
        { averageBpm?: number; maxBpm?: number } | undefined;
      await exportRunTcx({
        heading,
        fileLabel: `${heading} · ${distanceLabel(run.distance, unit)}`,
        hasGpsTrace,
        points: run.points ?? [],
        privacy: {
          ...privacy,
          hideEnds: hideSharedRouteEnds !== false,
        },
        startedAtMs,
        distanceMeters: typeof run.distance === "number" ? run.distance : 0,
        durationSeconds: typeof run.duration === "number" ? run.duration : 0,
        calories: typeof run.calories === "number" ? run.calories : undefined,
        avgHeartRate: hr?.averageBpm,
        maxHeartRate: hr?.maxBpm,
      });
    } catch (err) {
      logger.error("[RunDetail] exportRunTcx failed", err);
      toast.error("Couldn’t export TCX. Try again.");
    } finally {
      exportingTcxRef.current = false;
      setExportingTcx(false);
    }
  };

  return (
    <div className="min-h-screen bg-background pb-24">
      {/* The route is the picture of a run, so it is the page's: edge to
          edge and up to the top, with round controls 16px in. It was a
          square box inside the margins, beside cards with round corners,
          with two buttons over the foot of the route. In its column on a
          wide screen it is a card again. */}
      {run.points?.length > 1 ? (
        <div
          ref={mapContainerRef}
          className="relative -mx-[16px] -mt-6 h-[352px] overflow-hidden sm:-mt-7 md:mx-0 md:mt-0 md:rounded-2xl"
          /* What the map says of itself starts 8px under the row of discs
             (16 + 44 px): with no signal, "Map tiles unavailable" ran under
             Share. */
          style={{ "--map-overlay-top": "68px" } as CSSProperties}
        >
          <RunMap
            points={run.points}
            currentPoint={null}
            interactive={true}
            height="h-full"
            paceColored={avgPace > 0}
            avgPaceSecPerKm={avgPace}
            darkMode={darkTheme}
            /* The finish screen's map of the same run numbers its
               kilometres; this one said nothing of where they fell. */
            distanceMarkers
            markerUnit={unit}
            replayIndex={replaying ? replayIndex : undefined}
            highlight={segmentRange ?? splitHighlight}
            highlightTone={segmentRange ? "chrome" : "running"}
            fitHighlight={!segmentRange && !replaying}
            focusPoint={replaying ? null : scrubPoint}
            ghostPoint={replayGhostPoint}
            onMapTap={(at) =>
              setSegmentRange((range) =>
                range
                  ? moveNearerEnd(range, nearestPointIndex(run.points, at))
                  : range
              )
            }
          />
          <div className="pointer-events-none absolute inset-x-[16px] top-[16px] z-10 flex items-center justify-between">
            <MapDisc
              aria-label="Back"
              icon={ChevronLeft}
              onClick={goBack}
              className="pointer-events-auto"
            />
            {!replaying && (
              <div className="pointer-events-auto flex gap-2">
                <MapDisc
                  aria-label="Share"
                  icon={Share}
                  onClick={handleShare}
                />
                <MapDisc
                  aria-label="More"
                  icon={MoreHorizontal}
                  onClick={() => {
                    haptic("light");
                    setMoreOpen(true);
                  }}
                />
              </div>
            )}
          </div>
          {/* The gap to the ghost while Replay plays (Run32). Not a live
              region: it changes twenty times a second. The line under
              the stats says the result. */}
          {replayGhost && (
            <p
              data-testid="run-replay-ghost"
              className="pointer-events-none absolute top-[16px] right-[16px] z-10 inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-white/15 bg-black/55 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur-md transparency-reduce:backdrop-blur-none transparency-reduce:bg-black"
            >
              <span
                aria-hidden="true"
                className="size-2.5 shrink-0 rounded-full bg-running/50 ring-1 ring-white/60"
              />
              <span className="font-mono tabular-nums">
                {gapWords(replayGhost.gapSec, ghostChoice)}
              </span>
            </p>
          )}
          <RunRouteMapOverlays
            selectedSplit={splitHighlight ? selectedSplit : null}
            lapUnit={lapUnit}
            unit={unit}
            onClearSplit={() => setSelectedSplitKm(null)}
            splitPillTestId="run-map-split-pill"
            showFlyover={flyoverPoints.length > 1 && !replaying}
            onOpenFlyover={() => {
              setSelectedSplitKm(null);
              setFlyoverOpen(true);
            }}
          />
        </div>
      ) : (
        /* No map: the same controls, on the page. */
        <div className="-mt-2 flex items-center justify-between">
          <BackButton onClick={goBack} />
          <div className="-mr-[12px] flex">
            {uid && runId && (
              <IconButton
                aria-label="Rename run"
                icon={<Pencil className="size-5" />}
                onClick={openRename}
              />
            )}
            <IconButton
              aria-label="Share"
              icon={<Share className="size-5" />}
              onClick={handleShare}
            />
          </div>
        </div>
      )}

      {/* The key to the route's colours, under the map it keys. Only with a
          pace-coloured map: a trace, and an average pace to colour it
          against (without one the map draws a plain line). */}
      {run.points?.length > 1 && avgPace > 0 && <PaceLegend />}

      <div className="pt-4 space-y-4">
        {/* Making a segment: under the map it draws on, before the rest. */}
        {segmentRange && uid && runId && (
          <Suspense fallback={null}>
            <SegmentMaker
              runId={runId}
              points={run.points}
              range={segmentRange}
              onRangeChange={setSegmentRange}
              unit={unit}
              onCancel={() => setSegmentRange(null)}
              onMade={(segmentId) => {
                setSegmentRange(null);
                toast.success("Segment saved");
                navigate(`/segment/${segmentId}`);
              }}
            />
          </Suspense>
        )}

        {/* Saved-anyway notice. Surfaces only when the run was
            persisted with `isInvalid: true` (PR #480 metadata). The
            user already saw InvalidRunReview at save time and chose
            to keep the record — this banner is a historical
            reminder so when they revisit a 0.00km / 0:02 entry they
            know why it looks weird. Calm informational tone (muted
            card, Info icon, not red/alarm) — these are records the
            user deliberately kept, not warnings. Reason-aware body
            mirrors the wording from InvalidRunReview to keep the
            saved-state and historical-view voices consistent.
            P0.5 stat hygiene already excludes these from totals,
            so the banner is honest: the run is here, but it doesn't
            count toward stats. */}
        {/* PR H (audit P1 #9): route-quality chip. Surfaces only when
            the saved quality is patchy / poor — "good" runs stay
            quiet so the chip doesn't become noise on the 95% of
            healthy outdoor runs. Honest tone: tells the user the
            trace isn't authoritative without implying they didn't
            actually run. */}
        {run.routeQuality &&
          (run.routeQuality as RouteQuality).confidence !== "good" && (
            <div className="flex items-start gap-2.5 p-3 rounded-xl bg-muted border border-border">
              <AlertTriangle
                size={16}
                className="mt-0.5 shrink-0 text-warning-strong"
                aria-hidden="true"
              />
              <div className="space-y-1">
                <p className="text-sm font-semibold text-foreground">
                  {describeRouteConfidence(
                    (run.routeQuality as RouteQuality).confidence
                  )}
                </p>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  {(run.routeQuality as RouteQuality).backgroundGapMs > 60_000
                    ? `App was backgrounded for ${Math.round((run.routeQuality as RouteQuality).backgroundGapMs / 1000)}s during this run. Keep Tropos open during outdoor runs for the most accurate route.`
                    : "GPS signal was noisy or intermittent. Distance and pace estimates are approximate."}
                </p>
              </div>
            </div>
          )}

        {run.isInvalid && (
          <div className="flex items-start gap-2.5 p-3 rounded-xl bg-muted/60 border border-border">
            <Info
              size={16}
              className="mt-0.5 shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
            <div className="space-y-1">
              <p className="text-sm font-semibold text-foreground">
                Saved despite invalid metrics
              </p>
              <p className="text-xs text-muted-foreground leading-relaxed">
                {run.invalidReason === "too-fast"
                  ? "We saved this despite an unrealistic implied pace. Distance and time may not reflect a real run. Excluded from your weekly totals and stats."
                  : "We saved this despite being below the minimum distance or duration for a normal summary. Excluded from your weekly totals and stats."}
              </p>
            </div>
          </div>
        )}

        {/* Header (DS3): the run's type, then the distance as the page's
            one big number, then when. A treadmill run says so (`runTitle`,
            Pgm8). Share and Rename stand with the page's other controls,
            at the top, so the figure has the row to itself. */}
        <div>
          <p
            dir="auto"
            className="break-words text-base font-semibold text-running-strong"
          >
            {heading}
          </p>
          <h1 className="mt-1 text-display font-extrabold font-figure leading-none text-foreground">
            {uncertainTotal ? (
              <span className="font-sans text-h3 font-bold">
                GPS distance unavailable
              </span>
            ) : (
              <>
                {distanceValue(run.distance, unit, 2)}{" "}
                <span className="font-sans text-h3 font-semibold text-muted-foreground">
                  {distanceUnitLabel(unit)}
                </span>
              </>
            )}
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {dateStr}
            {treadmillNote}
          </p>
          {/* A run added from Apple Health says so, and what recorded it
              (Run31). One no Apple Watch or iPhone recorded also says
              what it does not count toward (call 3). */}
          {healthSource && (
            <p dir="auto" className="mt-1 text-sm text-muted-foreground">
              {sourceLine(healthSource.sourceName)}
              {!healthSource.recordedByDevice && (
                <span className="block">
                  {HEALTH_RUNS_COPY.sourceOwnRecord}
                </span>
              )}
            </p>
          )}
        </div>

        <RunStatGrid
          stats={[
            runTimeStat(run.duration ?? 0, recordedElapsed, formatTime),
            {
              label: "Average pace",
              value: uncertainTotal ? "—" : paceMinSec(avgPace, unit),
              unit: paceUnitLabel(unit),
              // What the climb cost, under the pace it explains.
              detail:
                !uncertainTotal && gap
                  ? {
                      label: "On the flat",
                      value: paceMinSec(gap.gapSecondsPerKm, unit),
                    }
                  : undefined,
            },
            // Climb is read from the trace: a treadmill or typed-in run
            // has none to show, and "0 m" would say it was flat.
            ...(hasGpsTrace
              ? [
                  {
                    label: "Elevation gain",
                    value: elevationLabel(run.elevationGain ?? 0, unit, false),
                    unit: elevationUnitLabel(unit),
                  },
                ]
              : []),
            {
              label: "Calories",
              value: formatCalories(run.calories ?? 0),
              unit: CALORIE_UNIT,
            },
          ]}
        />

        {/* The run's place against earlier runs of this race or route (Run32):
            the times run, against your best before it. Replay and the 3D
            flyover race the ghost it names, or last time. */}
        {ghostSummaryLine && (
          <div data-testid="run-route-line" className="space-y-2">
            <p className="flex items-start gap-1.5 text-sm text-muted-foreground">
              <Repeat className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>{ghostSummaryLine}</span>
            </p>
            {canSwitchGhost && (
              <div className="flex flex-col gap-1">
                <span className="text-sm text-muted-foreground">
                  Replay against
                </span>
                <SegmentedControl<GhostChoice>
                  ariaLabel="Replay against"
                  size="sm"
                  value={ghostChoice}
                  onChange={setGhostChoice}
                  options={[
                    { value: "best", label: "Your best" },
                    { value: "last", label: "Last time" },
                  ]}
                />
              </div>
            )}
          </div>
        )}

        {/* A goal race against what Tropos predicted for it, as the
            finish screen showed it (`racePrediction` on the run). */}
        <RacePredictionResult
          record={parseGoalRaceRecord(run.racePrediction)}
          actualS={raceSeconds(run.duration, recordedElapsed)}
        />

        <HeartRateSummaryCard
          summary={run.heartRate}
          steady={isSteadyRunPlan(
            (run.runConfig as RunPacePlan | null | undefined) ?? {
              activityType: run.activityType as string | undefined,
            }
          )}
        />

        {/* No splits: say why, once, where the split bars would be.
            Splits are per-kilometre (or per-mile) segments of the GPS
            trace; a run has none without a trace, under one lap, or when
            the trace recorded none. */}
        {splitCount === 0 && (
          <p className="text-sm text-muted-foreground">
            Splits · {splitsEmptyReason}
          </p>
        )}

        {/* What the runner said about it on the finish screen: how it
            felt against what they expected, and their notes — now editable
            later from the run page too. */}
        {feltLine || notes ? (
          <Card tone="flat" className="space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              {feltLine ? (
                <div className="min-w-0 flex-1">
                  <SectionLabel>How it felt</SectionLabel>
                  <p className="mt-1 text-sm font-semibold text-foreground">
                    {feltLine}
                  </p>
                </div>
              ) : (
                <div className="min-w-0 flex-1">
                  <SectionLabel>Notes</SectionLabel>
                </div>
              )}
              {uid && runId && (
                <Button
                  type="button"
                  variant="ghost"
                  size="md"
                  className="-mr-2 -mt-1 min-h-11 shrink-0 text-xs text-muted-foreground"
                  onClick={() => {
                    haptic("light");
                    setNotesWanted(true);
                    setNotesOpen(true);
                  }}
                >
                  Edit
                </Button>
              )}
            </div>
            {notes && (
              <div>
                {feltLine && <SectionLabel>Notes</SectionLabel>}
                <p
                  className={
                    feltLine
                      ? "mt-1 whitespace-pre-line break-words text-sm text-foreground"
                      : "whitespace-pre-line break-words text-sm text-foreground"
                  }
                >
                  {notes}
                </p>
              </div>
            )}
          </Card>
        ) : null}

        {/* Shoe attribution: view or edit the running shoe for this session,
            so imported GPX/TCX runs or mis-attributed runs feed shoe mileage. */}
        {uid && runId && (
          <Suspense fallback={null}>
            <RunDetailShoeCard
              uid={uid}
              runId={runId}
              storedShoeId={
                typeof run.shoeId === "string"
                  ? run.shoeId
                  : typeof (run.runConfig as { shoeId?: unknown } | undefined)
                        ?.shoeId === "string"
                    ? ((run.runConfig as { shoeId: string }).shoeId ?? null)
                    : null
              }
              distanceMeters={
                typeof run.distance === "number" ? run.distance : 0
              }
              volumeEligible={isVolumeEligible(run)}
              unit={unit}
            />
          </Suspense>
        )}

        {/* The finish screen's two cards, in its order: best efforts,
            then one splits table. */}
        {!uncertainTotal && (
          <BestEffortsCard efforts={bestEfforts} placings={placings} />
        )}
        {/* Run26 call 3: the segments this run was timed on. */}
        <Suspense fallback={null}>
          <RunSegmentEfforts uid={uid ?? undefined} runId={runId} unit={unit} />
        </Suspense>
        {(displaySplits.length > 0 || lapSplits.length > 0) && (
          <SplitsTable
            splits={uncertainTotal ? [] : displaySplits}
            lapUnit={lapUnit}
            unit={unit}
            lapSplits={lapSplits}
            reliableEfforts={
              hasGpsTrace &&
              !run.isInvalid &&
              isOutdoorGpsRun(kind) &&
              reliableEffortTrace(run.routeQuality)
            }
            averagePaceSeconds={avgPace}
            selectedSplit={selectedSplitKm}
            onSelectSplit={setSelectedSplitKm}
            onShowOnMap={
              hasGpsTrace
                ? () =>
                    mapContainerRef.current?.scrollIntoView({
                      behavior: reducedMotion ? "auto" : "smooth",
                      block: "start",
                    })
                : undefined
            }
          />
        )}

        {/* Elevation profile */}
        {run.points?.length > 0 && (
          <ElevationProfile points={run.points} onScrubPoint={setScrubPoint} />
        )}

        {/* What to do with the run, after its own numbers and charts, since
            the page is for reading it (DS3): one button, and the rest a row
            each, as the workout's page lists its own. They were up to eight
            buttons in four styles (audit, 23 December 2026). "Export run",
            not "Share": the header's Share makes a picture card, this
            hands over a file. */}
        <div className="space-y-2">
          {hasGpsTrace && (
            <Button
              variant="sport"
              size="lg"
              fullWidth
              leftIcon={<Repeat className="size-4" aria-hidden="true" />}
              onClick={() => {
                haptic("light");
                navigate("/run", {
                  state: { followRoute: run.points, followRun: routeRun },
                });
              }}
            >
              Run this route again
            </Button>
          )}
          <SettingsGroup>
            {uid &&
              runId &&
              ((asksIfRanAll && !currentRanAll) || (!feltLine && !notes)) && (
                <SettingsRow
                  icon={Pencil}
                  label={
                    asksIfRanAll && !currentRanAll
                      ? RAN_ALL_QUESTION
                      : "Add notes or effort"
                  }
                  onClick={() => {
                    setNotesWanted(true);
                    setNotesOpen(true);
                  }}
                />
              )}
            {hasGpsTrace && (
              <SettingsRow
                icon={Bookmark}
                label="Save route"
                chevron={false}
                disabled={savingRoute}
                onClick={() => void saveThisRoute()}
              />
            )}
            {/* Run26 call 3: a segment is cut from an outdoor run with GPS
                that counts. Opens under the map, which scrolls into view. */}
            {canCutRoute && (
              <SettingsRow
                icon={Spline}
                label="Make a segment"
                disabled={segmentRange !== null}
                onClick={() => {
                  setSegmentRange(defaultStretch(run.points));
                  window.scrollTo({ top: 0 });
                }}
              />
            )}
            {canCutRoute && run.points.length >= 4 && (
              <SettingsRow
                icon={Scissors}
                label="Crop route"
                onClick={() => {
                  setCropWanted(true);
                  setCropOpen(true);
                }}
              />
            )}
            {/* A run with a route has two files to choose from; one without
                has a TCX alone, so its row makes it. */}
            <SettingsRow
              icon={Download}
              label="Export run"
              chevron={hasGpsTrace}
              disabled={exportingTcx}
              onClick={() =>
                hasGpsTrace ? setExportOpen(true) : void exportThisRunTcx()
              }
            />
          </SettingsGroup>
        </div>

        {/* ADR-0012. Last on the page and behind a confirm: a records
            correction for a mis-log, not a primary action. A phone-in-
            pocket accidental "run" is the case this exists for. */}
        {uid && runId && (
          <DeleteSessionAction
            uid={uid}
            kind="run"
            id={runId}
            /* Runs shared since the delete-link fix carry this; older
               shared runs read null and get the honest "post stays"
               copy. */
            sharedActivityId={(run?.sharedActivityId as string) ?? null}
          />
        )}
      </div>

      {uid && runId && renameWanted && (
        <Suspense fallback={null}>
          <RenameRunSheet
            key={renameOpen ? "open" : "closed"}
            open={renameOpen}
            onOpenChange={setRenameOpen}
            uid={uid}
            runId={runId}
            currentName={heading}
            shared={typeof run.sharedActivityId === "string"}
            onRenamed={setRenamed}
          />
        </Suspense>
      )}

      <ChoiceSheet
        open={moreOpen}
        onClose={() => setMoreOpen(false)}
        title="Run options"
        logTag="runMore"
        choices={[
          {
            id: "replay",
            label: "Replay on the map",
            variant: "secondary",
            onSelect: async () => {
              setSelectedSplitKm(null);
              window.scrollTo({ top: 0 });
              startReplay();
            },
          },
          ...(uid && runId
            ? [
                {
                  id: "rename",
                  label: "Rename run",
                  variant: "secondary" as const,
                  onSelect: async () => openRename(),
                },
              ]
            : []),
        ]}
      />

      <ChoiceSheet
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        title="Export run"
        logTag="runExport"
        choices={[
          {
            id: "gpx",
            label: "GPX file",
            sublabel: "The route, for maps",
            variant: "secondary",
            onSelect: async () => shareThisRoute(),
          },
          {
            id: "tcx",
            label: "TCX file",
            sublabel: "The whole run, for training apps",
            variant: "secondary",
            onSelect: exportThisRunTcx,
          },
        ]}
      />

      {uid && runId && notesWanted && (
        <Suspense fallback={null}>
          <RunNotesSheet
            key={notesOpen ? "open" : "closed"}
            open={notesOpen}
            onOpenChange={setNotesOpen}
            uid={uid}
            runId={runId}
            initialNotes={notes}
            initialEffort={currentRelativeEffort}
            {...(asksIfRanAll ? { initialRanAll: currentRanAll } : {})}
            onSaved={(next) =>
              setReflectionOverride({
                doc: run,
                notes: next.notes,
                relativeEffort: next.relativeEffort,
                ...(next.ranAll !== undefined ? { ranAll: next.ranAll } : {}),
              })
            }
          />
        </Suspense>
      )}

      {uid &&
        runId &&
        cropWanted &&
        Array.isArray(run.points) &&
        run.points.length >= 4 && (
          <Suspense fallback={null}>
            <RunCropSheet
              key={cropOpen ? "open" : "closed"}
              open={cropOpen}
              onOpenChange={setCropOpen}
              uid={uid}
              runId={runId}
              run={{
                points: run.points as GPSPoint[],
                distance: run.distance,
                duration: run.duration,
                elevationGain: run.elevationGain,
                calories: run.calories,
                splits: run.splits,
                mileSplits: run.mileSplits,
                bestEfforts,
                lapSplits,
                recordingStartedAtMs:
                  (
                    run.recordingStartedAt as
                      { toMillis?: () => number } | undefined
                  )?.toMillis?.() ?? null,
              }}
              weightKg={profileWeightKg || 70}
              unit={unit}
              hasHeartRate={run.heartRate != null}
              onCropped={retryRun}
            />
          </Suspense>
        )}

      {/* S1 share-card system — customization sheet + new renderer */}
      {shareOpen && (
        <ShareCardSheet
          open={shareOpen}
          onOpenChange={setShareOpen}
          data={{
            template: "run",
            handle: profileDisplayName ?? "Athlete",
            date: date ? formatDayMonthYear(date) : "",
            // Shared to the feed: the card links to the post while public.
            postId:
              typeof run.sharedActivityId === "string"
                ? run.sharedActivityId
                : undefined,
            // Any other card's page goes with the run (Soc17).
            runId,
            points: sharedPoints,
            distanceKm: run.distance / 1000,
            durationSec: run.duration,
            paceSecPerKm: avgPace,
            elevationM: run.elevationGain ?? undefined,
            /* The card names each row's lap in the sharer's unit, so it
               takes only rows cut in it; `paceSeconds` is sec/km either
               way. */
            splits: (lapUnit === unit ? displaySplits : []).map((s) => ({
              lap: s.km,
              paceSecPerKm: s.paceSeconds,
            })),
          }}
        />
      )}

      {flyoverOpen && flyoverPoints.length > 1 && (
        <Suspense fallback={null}>
          <RunFlyoverModal
            points={flyoverPoints}
            title={heading}
            distanceM={typeof run.distance === "number" ? run.distance : 0}
            durationSec={typeof run.duration === "number" ? run.duration : 0}
            avgPaceSecPerKm={avgPace}
            climbM={run.elevationGain ?? 0}
            unit={unit}
            splits={lapUnit === unit ? displaySplits : undefined}
            onClose={() => setFlyoverOpen(false)}
            ghost={flyoverGhost}
          />
        </Suspense>
      )}
    </div>
  );
}

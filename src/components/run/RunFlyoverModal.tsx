import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  Compass,
  Map as MapIcon,
  Pause,
  Play,
  RotateCcw,
  Share2,
  Video,
  X,
} from "lucide-react";
import { basemapCreditText } from "@/lib/basemap";
import {
  OVERVIEW_PITCH_DEG,
  planFlight,
  type FlownRun,
  type PlannedFlight,
} from "@/lib/flyover/flight";
import { completedLapsAt, flightFigureScale } from "@/lib/runFlyover";
import { canRecordFlyoverVideo } from "@/lib/flyoverVideoSupport";
import {
  gapWords,
  pointAtClock,
  type GhostChoice,
  type GhostRace,
} from "@/lib/runGhost";
import type { FlyoverVideoRecorder } from "@/lib/flyoverVideoExport";
import {
  distanceUnitLabel,
  paceUnitLabel,
  type DistanceUnit,
} from "@/lib/distanceUnits";
import { distanceValue, elevationLabel, paceMinSec } from "@/lib/runLabels";
import { shareFile } from "@/lib/shareFile";
import { toast } from "@/lib/toast";
import { formatClock } from "@/utils/formatters";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { useDarkStage } from "@/hooks/useDarkStage";
import { useFocusTrap } from "@/hooks/useFocusTrap";
import { useFlyoverMap } from "@/hooks/useFlyoverMap";
import { useBackDismiss } from "@/lib/backDismiss";
import { haptic } from "@/lib/haptic";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import FinishFlightHud, {
  type FlightVideo,
} from "@/components/run/FinishFlightHud";
import FlightText from "@/components/run/FlightText";
import FlightTimeline from "@/components/run/FlightTimeline";

/** The ghost in the flyover (Run32): a past run of yours on this route
 *  or an earlier edition of the same catalogue race. */
export interface FlyoverGhost {
  race: Pick<GhostRace, "at">;
  choice: GhostChoice;
  /** Switches between your best and last time; absent when they are the
   *  same run. */
  onSwitch?: () => void;
}

/** The flyover as a run's finish opens on it (`useFinishFlight`): it plays
 *  once, under the finish's own words, and ends on Save run. */
export interface FlyoverFinish {
  /** The run's climb, metres; none without one. */
  climbM: number;
  /** The map is drawn and the flight is starting. */
  onReady: () => void;
  onSave: () => void;
}

interface RunFlyoverModalProps extends FlownRun {
  title: string;
  unit: DistanceUnit;
  onClose: () => void;
  /** The ghost, raced along the line as a faded dot with the gap in the
   *  HUD. Never drawn into the exported video: a video is made to be
   *  shared, and nobody else sees your ghost (Run32 call 4). */
  ghost?: FlyoverGhost | null;
  finish?: FlyoverFinish;
}

const SPEEDS = [1, 2, 4] as const;
type SpeedMultiplier = (typeof SPEEDS)[number];
type CameraMode = "follow" | "overview";

/** A clip rests on the whole route this long before it ends, ms. */
const CLIP_HOLD_MS = 500;
/** And waits this long at most for a slow phone's camera to get there. */
const CLIP_WAIT_MS = 3_000;

/**
 * Full-screen interactive MapLibre 3D Flyover replay for any outdoor run.
 *
 * Flies a tilted 3D camera along the GPS trace over the city at dusk
 * (`flyoverStyle`), on its own calm line (`buildFlyoverCamera`), with live
 * ticking distance/clock/pace/elevation HUD, split milestone callouts,
 * speed controls (`1× / 2× / 4×`), follow/overview camera toggle, and an
 * interactive timeline scrubber. Ends on a 3D overview pull-out across the
 * entire completed route. It starts when the map has drawn.
 *
 * With `finish` it is the flight a run's finish opens on: no player, the
 * distance counting up as the screen's figure (`FinishFlightHud`), and
 * Share video and Save run where it lands.
 *
 * Under Reduce Motion, opens directly in the tilted overview with the full
 * route drawn and manual timeline scrubbing (no continuous camera swooping).
 *
 * The clock (`flyover/clock.ts`) is where the flight is. The map and every
 * figure follow it directly, and React draws only what happens: playing,
 * landing, a split.
 *
 * With a ghost (Run32), a faded dot races along the line where your past
 * run was at the same moment, and the HUD says how far apart you were
 * ("12 s ahead of your best"). It is left out while a video is made.
 */
export default function RunFlyoverModal({
  points,
  distanceM,
  durationSec,
  avgPaceSecPerKm,
  ...rest
}: RunFlyoverModalProps) {
  const reducedMotion = useReducedMotion();
  /* The run as it stood when this opened. The page under it works its
     points out again on every render, and a new array here would build the
     map again and start the flight over. */
  const [flight] = useState(() =>
    planFlight(
      { points, distanceM, durationSec, avgPaceSecPerKm },
      { finish: rest.finish !== undefined, still: reducedMotion }
    )
  );
  return flight && <Flyover flight={flight} {...rest} />;
}

function Flyover({
  flight,
  onClose,
  title,
  unit,
  ghost = null,
  finish,
}: Omit<RunFlyoverModalProps, keyof FlownRun> & { flight: PlannedFlight }) {
  const { track, timing, clock, now, chaseView } = flight;
  const { points, avgPaceSecPerKm } = flight.run;
  const reducedMotion = useReducedMotion();
  const dialogRef = useFocusTrap<HTMLDivElement>(
    true,
    finish ? "overlay" : "first"
  );
  useDarkStage();

  const [playing, setPlaying] = useState(!reducedMotion);
  const [speedIndex, setSpeedIndex] = useState(0);
  const [cameraMode, setCameraMode] = useState<CameraMode>(
    reducedMotion ? "overview" : "follow"
  );
  const [splitBadge, setSplitBadge] = useState<number | null>(null);
  /* The flight has reached the end once: from here on the finish offers
     what comes next, whatever the timeline is doing. */
  const [landed, setLanded] = useState(false);
  const [recording, setRecording] = useState(false);
  const [exportPercent, setExportPercent] = useState(0);
  const [recordedFile, setRecordedFile] = useState<File | null>(null);
  const exportSupported = useMemo(() => canRecordFlyoverVideo(), []);

  /* At the end of the run, wherever the timeline was moved from. */
  const finished = useSyncExternalStore(
    clock.subscribe,
    () => clock.ms >= timing.durationMs
  );

  const speed: SpeedMultiplier = SPEEDS[speedIndex];
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const cameraModeRef = useRef<CameraMode>(cameraMode);
  const lastLapRef = useRef(0);
  const splitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const recorderRef = useRef<FlyoverVideoRecorder | null>(null);
  const exportRafRef = useRef<number>(0);
  const activeSplitRef = useRef<number | null>(null);
  const exportCancelledRef = useRef(false);
  const exportingRef = useRef(false);
  /* Read by the frame loop, which outlives a render. */
  const ghostRef = useRef(ghost);
  const finishRef = useRef(finish);
  useEffect(() => {
    ghostRef.current = ghost;
    finishRef.current = finish;
  }, [ghost, finish]);

  useEffect(() => {
    cameraModeRef.current = cameraMode;
  }, [cameraMode]);

  const cancelExport = useCallback(() => {
    exportCancelledRef.current = true;
    exportingRef.current = false;
    if (exportRafRef.current) {
      cancelAnimationFrame(exportRafRef.current);
      exportRafRef.current = 0;
    }
    recorderRef.current?.cancel();
    recorderRef.current = null;
    setRecording(false);
    setExportPercent(0);
  }, []);

  const handleClose = useCallback(() => {
    cancelExport();
    onClose();
  }, [cancelExport, onClose]);

  useBackDismiss(true, handleClose);
  const closeRef = useRef(handleClose);
  useEffect(() => {
    closeRef.current = handleClose;
  }, [handleClose]);

  // Escape key closes cleanly (cancelling any in-flight video export).
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        handleClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [handleClose]);

  useEffect(
    () => () => {
      exportCancelledRef.current = true;
      exportingRef.current = false;
      if (splitTimerRef.current) clearTimeout(splitTimerRef.current);
      if (exportRafRef.current) cancelAnimationFrame(exportRafRef.current);
      recorderRef.current?.cancel();
      recorderRef.current = null;
    },
    []
  );

  const { mapRef, ribbonRef, ready, onFlightFrame } = useFlyoverMap({
    containerRef: mapContainerRef,
    flight,
    still: reducedMotion,
    openingView: () =>
      cameraModeRef.current === "follow"
        ? chaseView(now().progress)
        : { ...chaseView(1), pitch: OVERVIEW_PITCH_DEG, bearing: 0 },
    onDrawn: () => {
      drawRun();
      // At rest over the whole route: Reduce Motion, or a map made again
      // after the landing.
      if (cameraModeRef.current === "overview" || clock.ms >= timing.durationMs)
        fitOverview(false);
      finishRef.current?.onReady();
    },
    onFail: () => closeRef.current(),
  });

  const fitOverview = useCallback(
    (animate: boolean) => {
      const map = mapRef.current;
      if (!map) return;
      /* The words at the foot, as tall as this phone's text makes them,
         and the rest of the screen for the route. MapLibre adds this to
         the padding the camera already has. */
      const foot = finishRef.current
        ? (dialogRef.current?.querySelector<HTMLElement>("[data-flight-foot]")
            ?.offsetHeight ?? 0)
        : 0;
      const height = dialogRef.current?.clientHeight ?? 0;
      map.fitBounds(track.bounds, {
        padding: finishRef.current
          ? {
              top: 60,
              bottom: Math.max(
                0,
                Math.min(foot, height * 0.55) - flight.padding.bottom
              ),
              left: 36,
              right: 36,
            }
          : { top: 150, bottom: 200, left: 36, right: 36 },
        pitch: OVERVIEW_PITCH_DEG,
        bearing: 0,
        duration:
          !animate || reducedMotion ? 0 : finishRef.current ? 1800 : 900,
      });
    },
    [track, flight, reducedMotion, dialogRef, mapRef]
  );

  /** The run as it stands at the clock's time. */
  const drawRun = useCallback(() => {
    const at = now();
    ribbonRef.current?.moveTo(at.distM);
    // The ghost, on the line where you were when you had covered what it
    // had. Not on a part of the line the flyover leaves off, and never
    // while a video is made.
    const race = exportingRef.current ? null : ghostRef.current?.race;
    ribbonRef.current?.showGhost(
      race ? pointAtClock(points, race.at(at.clockMs).ghostClockMs) : null
    );
  }, [now, points, ribbonRef]);

  const moveCamera = useCallback(() => {
    if (cameraModeRef.current === "follow" && !reducedMotion)
      mapRef.current?.jumpTo(chaseView(now().progress));
  }, [chaseView, now, reducedMotion, mapRef]);

  // The clock moves the runner and the camera in one step, so the map draws
  // the two of them in one frame.
  useEffect(
    () =>
      clock.subscribe(() => {
        drawRun();
        moveCamera();
      }),
    [clock, drawRun, moveCamera]
  );

  // The ghost drawn again where it now is: a switch between your best and
  // last time, and the end of a video, which left it out.
  useEffect(() => {
    if (!recording) drawRun();
  }, [ghost, recording, drawRun]);

  // Animate playback via requestAnimationFrame, once there is a map to fly over.
  useEffect(() => {
    if (!playing || !ready || recording || reducedMotion) return;
    let rafId = 0;
    let lastTime = performance.now();

    const tick = (at: number) => {
      const dtMs = Math.min(80, Math.max(0, at - lastTime));
      onFlightFrame(at - lastTime);
      lastTime = at;
      clock.set(Math.min(timing.durationMs, clock.ms + dtMs * speed));

      const lap = completedLapsAt(now().distM, unit);
      if (lap > lastLapRef.current) {
        lastLapRef.current = lap;
        // Not on the finish: a marathon there is a kilometre every quarter
        // second, which is a buzz.
        if (!finishRef.current) haptic("tick");
        setSplitBadge(lap);
        if (splitTimerRef.current) clearTimeout(splitTimerRef.current);
        splitTimerRef.current = setTimeout(() => setSplitBadge(null), 1600);
      }

      if (clock.ms >= timing.durationMs) {
        setPlaying(false);
        setLanded(true);
        haptic("light");
        fitOverview(true);
        return;
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [
    playing,
    ready,
    recording,
    reducedMotion,
    speed,
    unit,
    clock,
    timing,
    now,
    fitOverview,
    onFlightFrame,
  ]);

  const shareRecordedFile = useCallback(async (file: File) => {
    const outcome = await shareFile(file);
    if (outcome !== "failed" && finishRef.current) {
      // Its own foot says so (`FinishFlightHud`): a toast there would stand
      // over Save run.
    } else if (outcome === "shared") {
      toast.success("Flyover video shared");
    } else if (outcome === "downloaded") {
      toast.success("Flyover video saved");
    } else if (outcome === "blocked") {
      // On iOS WKWebView the async recording outlasts the original tap gesture;
      // the ready "Share video" button provides the fresh tap the share sheet needs.
      toast.success("Video ready. Tap Share video.");
    } else if (outcome === "failed") {
      toast.error("Couldn’t share the flyover video. Try again.");
    }
  }, []);

  const unitWord = distanceUnitLabel(unit);

  const startExport = async () => {
    const map = mapRef.current;
    if (!map || recording || recorderRef.current || exportingRef.current)
      return;
    exportingRef.current = true;
    haptic("select");
    // The ghost leaves before the first frame of the video, not with it.
    drawRun();
    exportCancelledRef.current = false;
    setRecordedFile(null);
    setPlaying(false);
    setRecording(true);
    setExportPercent(0);

    let recorder: FlyoverVideoRecorder | null = null;
    try {
      const { createFlyoverVideoRecorder, loadFlyoverVideoFonts } =
        await import("@/lib/flyoverVideoExport");
      await loadFlyoverVideoFonts();
      if (!exportCancelledRef.current) {
        recorder = createFlyoverVideoRecorder(title);
      }
    } catch {
      recorder = null;
    }

    if (exportCancelledRef.current || !recorder || mapRef.current !== map) {
      exportingRef.current = false;
      recorder?.cancel();
      setRecording(false);
      if (!exportCancelledRef.current && mapRef.current === map) {
        toast.error("Video export isn’t supported on this device.");
      }
      return;
    }

    recorderRef.current = recorder;

    const exportCameraMode: CameraMode = reducedMotion ? "overview" : "follow";
    cameraModeRef.current = exportCameraMode;
    setCameraMode(exportCameraMode);
    if (exportCameraMode === "overview") {
      fitOverview(false);
    }

    lastLapRef.current = 0;
    activeSplitRef.current = null;
    setSplitBadge(null);
    clock.set(0);

    const runMs = Math.min(
      9_500,
      Math.max(6_500, track.defaultDurationMs * 0.65)
    );
    const finaleMs = reducedMotion ? 800 : finish ? 2_300 : 1_400;
    const totalMs = runMs + finaleMs;
    const creditText = basemapCreditText(map);

    let startTs = 0;
    let finaleStarted = false;
    /* When the camera came to rest over the whole route. The map times the
       pull-back itself and starts it late on a slow frame, so a clip that
       ended on the clock alone could cut it off with the route half shown. */
    let restedAt: number | null = null;
    let splitUntilMs = 0;
    let lastReportedPct = -1;

    const finishExport = async () => {
      exportRafRef.current = 0;
      const active = recorderRef.current;
      recorderRef.current = null;
      if (!active) {
        exportingRef.current = false;
        return;
      }
      const file = await active.stop();
      exportingRef.current = false;
      if (exportCancelledRef.current) return;
      setRecording(false);
      setExportPercent(0);
      if (!file) {
        toast.error("Couldn’t create the flyover video. Try again.");
        return;
      }
      setRecordedFile(file);
      haptic("heavy");
      void shareRecordedFile(file);
    };

    const stepFrame = (at: number) => {
      if (recorderRef.current !== recorder) return;
      if (startTs === 0) startTs = at;
      const elapsed = at - startTs;

      const p = Math.min(1, elapsed / runMs);
      if (!finaleStarted) {
        clock.set(timing.msAt(p));

        const lap = completedLapsAt(now().distM, unit);
        if (lap > lastLapRef.current) {
          lastLapRef.current = lap;
          activeSplitRef.current = lap;
          splitUntilMs = elapsed + 1_300;
          setSplitBadge(lap);
        } else if (activeSplitRef.current !== null && elapsed > splitUntilMs) {
          activeSplitRef.current = null;
          setSplitBadge(null);
        }

        if (p >= 1) {
          finaleStarted = true;
          activeSplitRef.current = null;
          setSplitBadge(null);
          fitOverview(true);
        }
      }

      const hudSample = now();
      const mapCanvas =
        typeof map.getCanvas === "function" ? map.getCanvas() : null;
      recorder.drawFrame(mapCanvas, {
        title,
        distanceValue: distanceValue(hudSample.distM, unit, 2),
        distanceUnit: unitWord,
        figureScale: flightFigureScale(
          distanceValue(track.totalDistM, unit, 2)
        ),
        elapsedClock: formatClock(Math.round(hudSample.elapsedSec)),
        // The finish's clip says what its flight says: the run's own pace
        // and the climb so far. The player's follows the runner.
        paceText: `${paceMinSec(finish ? avgPaceSecPerKm : hudSample.paceSecPerKm, unit)} ${paceUnitLabel(unit)}`,
        elevationText: finish
          ? finish.climbM >= 1
            ? `${elevationLabel(finish.climbM * hudSample.climbShare, unit)} up`
            : undefined
          : track.hasAltitude && hudSample.altitude != null
            ? elevationLabel(Math.round(hudSample.altitude), unit)
            : undefined,
        splitLabel:
          activeSplitRef.current !== null
            ? `${activeSplitRef.current} ${unitWord} split`
            : null,
        progress: p,
        creditText,
      });

      const pct = Math.min(100, Math.round((elapsed / totalMs) * 100));
      if (pct !== lastReportedPct) {
        lastReportedPct = pct;
        setExportPercent(pct);
      }

      if (finaleStarted && restedAt === null && !map.isMoving())
        restedAt = elapsed;
      const held = restedAt !== null && elapsed >= restedAt + CLIP_HOLD_MS;
      if (elapsed >= totalMs + (held ? 0 : CLIP_WAIT_MS)) {
        void finishExport();
        return;
      }
      exportRafRef.current = requestAnimationFrame(stepFrame);
    };

    exportRafRef.current = requestAnimationFrame(stepFrame);
  };

  const seekTo = (progress: number) => {
    if (recording) return;
    clock.set(timing.msAt(progress));
    lastLapRef.current = completedLapsAt(now().distM, unit);
  };

  const togglePlay = () => {
    if (recording) return;
    haptic("select");
    if (finished) {
      lastLapRef.current = 0;
      setSplitBadge(null);
      clock.set(0);
      setPlaying(true);
      return;
    }
    setPlaying((prev) => !prev);
  };

  const toggleCamera = () => {
    if (recording) return;
    haptic("select");
    const nextMode: CameraMode =
      cameraMode === "follow" ? "overview" : "follow";
    cameraModeRef.current = nextMode;
    setCameraMode(nextMode);
    if (nextMode === "overview") {
      fitOverview(true);
    } else {
      moveCamera();
    }
  };

  const cycleSpeed = () => {
    if (recording) return;
    haptic("select");
    setSpeedIndex((i) => (i + 1) % SPEEDS.length);
  };

  // Full-bleed MapLibre 3D stage, up out of the dark once it has drawn.
  const mapStage = (
    <div
      className={cn(
        "absolute inset-0 transition-opacity duration-500 motion-reduce:transition-none",
        ready ? "opacity-100" : "opacity-0"
      )}
    >
      <div ref={mapContainerRef} data-map-theme="dark" className="size-full" />
    </div>
  );

  if (finish) {
    const video: FlightVideo = recording
      ? { state: "making", percent: exportPercent }
      : recordedFile
        ? { state: "ready" }
        : exportSupported
          ? { state: "offered" }
          : { state: "none" };
    return (
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={`${title}, your route`}
        data-testid="finish-flight"
        className="fixed inset-0 z-50 flex flex-col bg-stage text-stage-foreground outline-none pl-[var(--safe-left)] pr-[var(--safe-right)]"
      >
        {mapStage}
        <FinishFlightHud
          title={title}
          unit={unit}
          distanceM={track.totalDistM}
          avgPaceSecPerKm={avgPaceSecPerKm}
          climbM={finish.climbM}
          clock={clock}
          now={now}
          landed={landed && !recording}
          video={video}
          onVideo={() =>
            recordedFile
              ? void shareRecordedFile(recordedFile)
              : void startExport()
          }
          onCancelVideo={() => {
            // Back to where it landed: the clip had started the route again.
            cancelExport();
            clock.set(timing.durationMs);
            fitOverview(false);
          }}
          onLeave={handleClose}
          onSave={() => {
            cancelExport();
            finish.onSave();
          }}
        />
      </div>
    );
  }

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={`${title} 3D flyover`}
      data-testid="run-flyover-modal"
      className="fixed inset-0 z-50 flex flex-col bg-stage text-stage-foreground pl-[var(--safe-left)] pr-[var(--safe-right)]"
    >
      {mapStage}

      {/* Top HUD scrim + live ticking metrics */}
      <div className="pointer-events-none relative z-10 bg-gradient-to-b from-stage/70 via-stage/55 via-70% to-transparent px-4 pt-[calc(var(--safe-top)+12px)] pb-8">
        <div className="pointer-events-auto flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-stage-foreground">
              3D Flyover
            </p>
            <h2 className="truncate text-base font-bold text-stage-foreground">
              {title}
            </h2>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {recording ? (
              <>
                <span
                  data-testid="flyover-export-progress"
                  aria-live="polite"
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-running/12 px-3 text-xs font-semibold text-stage-foreground ring-1 ring-running/50"
                >
                  <span
                    aria-hidden="true"
                    className="size-2 rounded-full bg-running"
                  />
                  Recording{" "}
                  <span className="font-mono tabular-nums">
                    {exportPercent}%
                  </span>
                </span>
                <Button
                  variant="ghost"
                  onClick={cancelExport}
                  className="bg-black/45 hover:bg-black/65 text-stage-foreground"
                >
                  Cancel
                </Button>
              </>
            ) : recordedFile ? (
              <Button
                variant="sport"
                leftIcon={<Share2 className="size-4" />}
                onClick={() => void shareRecordedFile(recordedFile)}
              >
                Share video
              </Button>
            ) : exportSupported ? (
              <Button
                variant="ghost"
                leftIcon={<Video className="size-4" />}
                onClick={() => void startExport()}
                className="bg-black/45 hover:bg-black/65 text-stage-foreground"
              >
                Export
              </Button>
            ) : null}
            <IconButton
              aria-label="Close flyover"
              variant="ghost"
              icon={<X className="size-5 text-stage-foreground" />}
              onClick={handleClose}
              className="shrink-0 bg-black/45 hover:bg-black/65 text-stage-foreground"
            />
          </div>
        </div>

        {/* Live ticking stats */}
        <div
          data-testid="flyover-hud"
          className="mt-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1"
        >
          <p className="text-2xl font-extrabold font-figure tabular-nums text-stage-foreground">
            <FlightText
              clock={clock}
              say={() => distanceValue(now().distM, unit)}
            />{" "}
            <span className="font-sans text-sm font-semibold">{unitWord}</span>
          </p>
          <div className="flex items-center gap-3 text-xs text-stage-foreground">
            <FlightText
              clock={clock}
              say={() => formatClock(Math.round(now().elapsedSec))}
              className="font-mono tabular-nums font-semibold"
            />
            <FlightText
              clock={clock}
              say={() =>
                `${paceMinSec(now().paceSecPerKm, unit)} ${paceUnitLabel(unit)}`
              }
              className="font-mono tabular-nums"
            />
            {track.hasAltitude && (
              <FlightText
                clock={clock}
                say={() => {
                  const { altitude } = now();
                  return altitude == null
                    ? ""
                    : elevationLabel(Math.round(altitude), unit);
                }}
                className="font-mono tabular-nums"
              />
            )}
          </div>
        </div>

        {/* The ghost (Run32): how far apart you were, and the switch
            between your best and last time. */}
        {ghost && !recording && (
          <div
            data-testid="flyover-ghost"
            className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1"
          >
            <p className="inline-flex min-w-0 items-center gap-1.5 text-xs font-semibold text-stage-foreground">
              <span
                aria-hidden="true"
                className="size-2.5 shrink-0 rounded-full bg-running/45 ring-1 ring-stage-foreground/60"
              />
              <FlightText
                clock={clock}
                say={() =>
                  gapWords(ghost.race.at(now().clockMs).gapSec, ghost.choice)
                }
                className="font-mono tabular-nums"
              />
            </p>
            {ghost.onSwitch && (
              <Button
                variant="ghost"
                onClick={() => {
                  haptic("select");
                  ghost.onSwitch?.();
                }}
                className="pointer-events-auto bg-black/45 hover:bg-black/65 text-stage-foreground"
              >
                {ghost.choice === "best" ? "Race last time" : "Race your best"}
              </Button>
            )}
          </div>
        )}

        {/* Transient split milestone callout as runner crosses each km/mi */}
        {splitBadge !== null && (
          <div className="mt-2">
            <span
              data-testid="flyover-split-pill"
              className="inline-flex items-center gap-1 rounded-full bg-running/12 px-2.5 py-0.5 text-xs font-semibold text-stage-foreground ring-1 ring-running/50"
            >
              <span className="font-mono tabular-nums">
                {splitBadge} {unitWord}
              </span>{" "}
              split
            </span>
          </div>
        )}
      </div>

      {/* Bottom control dock */}
      <div className="relative z-10 mt-auto bg-gradient-to-t from-black/85 via-black/55 to-transparent px-4 pt-10 pb-[calc(env(safe-area-inset-bottom)+16px)]">
        {/* Interactive timeline scrubber */}
        <FlightTimeline
          clock={clock}
          now={now}
          totalDistM={track.totalDistM}
          unit={unit}
          disabled={recording}
          onHold={() => setPlaying(false)}
          onSeek={seekTo}
        />

        {/* Playback controls */}
        <div className="mt-1 flex items-center justify-between gap-2">
          <Button
            variant="ghost"
            disabled={recording}
            onClick={toggleCamera}
            leftIcon={
              cameraMode === "follow" ? (
                <Compass className="size-4" />
              ) : (
                <MapIcon className="size-4" />
              )
            }
            className="whitespace-nowrap px-3 text-stage-foreground hover:bg-stage-foreground/10"
          >
            {cameraMode === "follow" ? "3D Follow" : "Overview"}
          </Button>

          <Button
            variant="sport"
            disabled={recording}
            onClick={togglePlay}
            leftIcon={
              finished ? (
                <RotateCcw className="size-4" />
              ) : playing ? (
                <Pause className="size-4" />
              ) : (
                <Play className="size-4" />
              )
            }
            className="px-6"
          >
            {finished ? "Replay" : playing ? "Pause" : "Play"}
          </Button>

          <Button
            variant="ghost"
            disabled={recording}
            aria-label={`Playback speed ${speed}x`}
            onClick={cycleSpeed}
            className="min-w-[56px] font-mono tabular-nums text-stage-foreground hover:bg-stage-foreground/10"
          >
            {speed}×
          </Button>
        </div>
      </div>
    </div>
  );
}

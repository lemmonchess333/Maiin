import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import * as maplibregl from "maplibre-gl";
import "@/lib/maplibreWorker";
import "maplibre-gl/dist/maplibre-gl.css";
import {
  Compass,
  Map as MapIcon,
  Mountain,
  Pause,
  Play,
  RotateCcw,
  Share2,
  Video,
  X,
} from "lucide-react";
import type { GPSPoint } from "@/lib/gps";
import { THEME } from "@/lib/theme";
import {
  TERRAIN_DEM_SOURCE_ID,
  addBasemapCredit,
  applyFlyoverTerrain,
  basemapCreditText,
} from "@/lib/basemap";
import {
  FLYOVER_BUILDINGS,
  FLYOVER_INK,
  flyoverStyle,
} from "@/lib/flyoverStyle";
import { splitRouteSegments } from "@/lib/routeSegments";
import {
  buildFlyoverCamera,
  buildFlyoverTrack,
  completedLapsAt,
  finishFlightMs,
  flightFigureScale,
  flyoverPaceAt,
  flyoverTip,
  sampleFlyover,
  type FlyoverSample,
} from "@/lib/runFlyover";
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
import { useBackDismiss } from "@/lib/backDismiss";
import { haptic } from "@/lib/haptic";
import { logger } from "@/lib/logger";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import FinishFlightHud, {
  type FlightVideo,
} from "@/components/run/FinishFlightHud";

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

interface RunFlyoverModalProps {
  points: GPSPoint[];
  title: string;
  /** The run's distance, metres: what the count lands on. The route is
   *  flown without its private ends, so its own length is less. */
  distanceM: number;
  durationSec: number;
  avgPaceSecPerKm: number;
  unit: DistanceUnit;
  onClose: () => void;
  /** The ghost, raced along the line as a faded dot with the gap in the
   *  HUD. Never drawn into the exported video: a video is made to be
   *  shared, and nobody else sees your ghost (Run32 call 4). */
  ghost?: FlyoverGhost | null;
  finish?: FlyoverFinish;
}

const NO_GHOST = {
  type: "FeatureCollection" as const,
  features: [],
};

/** Puts the flight over the real hills or over the city. False when this
 *  device cannot draw the hills: it stays over the city. */
function layGround(map: maplibregl.Map, hills: boolean): boolean {
  const applied = applyFlyoverTerrain(map, {
    enabled: hills,
    darkMode: true,
    beforeLayerId: "flyover-ghost-line",
  });
  map.setLayoutProperty(
    FLYOVER_BUILDINGS.id,
    "visibility",
    hills && applied ? "none" : "visible"
  );
  return applied;
}

/** What the map draws of the run at one moment: the line behind the
 *  runner, its last stretch in warm light, and the runner. */
function runSoFar(sample: FlyoverSample, totalDistM: number) {
  const part = <G,>(name: string, geometry: G) => ({
    type: "Feature" as const,
    geometry,
    properties: { part: name },
  });
  return {
    type: "FeatureCollection" as const,
    features: [
      part("trail", {
        type: "MultiLineString" as const,
        coordinates: sample.trailLines,
      }),
      part("tip", {
        type: "LineString" as const,
        coordinates: flyoverTip(sample.trailLines, totalDistM),
      }),
      part("runner", {
        type: "Point" as const,
        coordinates: [sample.lon, sample.lat],
      }),
    ],
  };
}
const SPEEDS = [1, 2, 4] as const;
type SpeedMultiplier = (typeof SPEEDS)[number];
type CameraMode = "follow" | "overview";

const CHASE_PITCH_DEG = 63;
const OVERVIEW_PITCH_DEG = 40;
/** How far the camera rises over the middle of the flight, zoom levels. */
const CRUISE_RISE = 0.5;
/** The finish's words stand over the foot of the map, so its camera holds
 *  the runner above the middle, px. The player's runner is in the middle. */
const FINISH_CAMERA_PADDING = { top: 60, bottom: 240, left: 0, right: 0 };
const NO_PADDING = { top: 0, bottom: 0, left: 0, right: 0 };
/** A route this hilly, metres from its lowest point to its highest, opens on
 *  the real hills; any other on the city. Never both: MapLibre lays the line
 *  on the hills under the buildings, which then hide the run. The hills
 *  button swaps them. */
const HILLY_M = 120;
/** A clip rests on the whole route this long before it ends, ms. */
const CLIP_HOLD_MS = 500;
/** And waits this long at most for a slow phone's camera to get there. */
const CLIP_WAIT_MS = 3_000;
/** A phone's third pixel is lost on a moving map, and costs twice the work. */
const MAX_PIXEL_RATIO = 2;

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
 * With a ghost (Run32), a faded dot races along the line where your past
 * run was at the same moment, and the HUD says how far apart you were
 * ("12 s ahead of your best"). It is left out while a video is made.
 */
export default function RunFlyoverModal({
  onClose,
  title,
  unit,
  ghost = null,
  finish,
  ...run
}: RunFlyoverModalProps) {
  const reducedMotion = useReducedMotion();
  const dialogRef = useFocusTrap<HTMLDivElement>(
    true,
    finish ? "overlay" : "first"
  );
  useDarkStage();

  /* The run as it stood when this opened. The page under it works its
     points out again on every render, and a new array here would build the
     map again and start the flight over. */
  const [{ points, distanceM, durationSec, avgPaceSecPerKm }] = useState(run);
  const [track] = useState(() =>
    buildFlyoverTrack(points, durationSec, avgPaceSecPerKm, distanceM)
  );
  const cameraAt = useMemo(() => track && buildFlyoverCamera(track), [track]);
  const flightMs = !track
    ? 0
    : finish
      ? finishFlightMs(track.totalDistM)
      : track.defaultDurationMs;

  const [progress, setProgress] = useState(reducedMotion ? 1 : 0);
  const [playing, setPlaying] = useState(!reducedMotion);
  const [speedIndex, setSpeedIndex] = useState(0);
  const [cameraMode, setCameraMode] = useState<CameraMode>(
    reducedMotion ? "overview" : "follow"
  );
  const [splitBadge, setSplitBadge] = useState<number | null>(null);
  const [mapReady, setMapReady] = useState(false);
  /* The flight has reached the end once: from here on the finish offers
     what comes next, whatever the timeline is doing. */
  const [landed, setLanded] = useState(false);
  const [terrainEnabled, setTerrainEnabled] = useState(
    (track?.reliefM ?? 0) >= HILLY_M
  );
  const [terrainFailed, setTerrainFailed] = useState(false);
  const [recording, setRecording] = useState(false);
  const [exportPercent, setExportPercent] = useState(0);
  const [recordedFile, setRecordedFile] = useState<File | null>(null);
  const exportSupported = useMemo(() => canRecordFlyoverVideo(), []);

  const speed: SpeedMultiplier = SPEEDS[speedIndex];
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const progressRef = useRef(progress);
  const playingRef = useRef(playing);
  const speedRef = useRef<SpeedMultiplier>(speed);
  const cameraModeRef = useRef<CameraMode>(cameraMode);
  const terrainEnabledRef = useRef(terrainEnabled);
  const lastLapRef = useRef(0);
  const splitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrubbingRef = useRef(false);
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
  const followPadding = finish ? FINISH_CAMERA_PADDING : NO_PADDING;

  useEffect(() => {
    playingRef.current = playing;
  }, [playing]);
  useEffect(() => {
    speedRef.current = speed;
  }, [speed]);
  useEffect(() => {
    cameraModeRef.current = cameraMode;
  }, [cameraMode]);
  useEffect(() => {
    terrainEnabledRef.current = terrainEnabled;
  }, [terrainEnabled]);
  useEffect(() => {
    progressRef.current = progress;
  }, [progress]);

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

  const fitOverview = useCallback(
    (animate: boolean) => {
      const map = mapRef.current;
      if (!map || !track) return;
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
                Math.min(foot, height * 0.55) - followPadding.bottom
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
    [track, reducedMotion, dialogRef, followPadding]
  );

  const renderFrameToMap = useCallback(
    (p: number, moveCamera: boolean) => {
      const map = mapRef.current;
      if (!map || !track) return;
      const sample = sampleFlyover(track, p);

      const runSrc = map.getSource("flyover-run") as
        maplibregl.GeoJSONSource | undefined;
      runSrc?.setData(runSoFar(sample, track.totalDistM));

      // The ghost, on the line where you were when you had covered what it
      // had. Not on a part of the line the flyover leaves off, and never
      // while a video is made.
      const race = ghostRef.current?.race;
      const ghostAt =
        race && !exportingRef.current
          ? pointAtClock(points, race.at(sample.clockMs).ghostClockMs)
          : null;
      const ghostSrc = map.getSource("flyover-past") as
        maplibregl.GeoJSONSource | undefined;
      ghostSrc?.setData(
        ghostAt
          ? {
              type: "Feature",
              geometry: {
                type: "Point",
                coordinates: [ghostAt.lon, ghostAt.lat],
              },
              properties: {},
            }
          : NO_GHOST
      );

      if (moveCamera && cameraModeRef.current === "follow" && !reducedMotion) {
        const look = cameraAt!(p);
        map.jumpTo({
          center: [look.lon, look.lat],
          bearing: look.bearing,
          pitch: CHASE_PITCH_DEG,
          zoom: track.chaseZoom - CRUISE_RISE * Math.sin(p * Math.PI),
          padding: followPadding,
        });
      }
    },
    [track, cameraAt, points, reducedMotion, followPadding]
  );

  // Initialize MapLibre 3D canvas once per modal lifecycle.
  useEffect(() => {
    if (!mapContainerRef.current || !track || !cameraAt || mapRef.current)
      return;
    const initialSample = sampleFlyover(track, progressRef.current);
    const look = cameraAt(progressRef.current);
    const following = cameraModeRef.current === "follow";

    let map: maplibregl.Map;
    try {
      map = new maplibregl.Map({
        container: mapContainerRef.current,
        style: flyoverStyle(),
        center: [look.lon, look.lat],
        zoom: track.chaseZoom,
        pitch: following ? CHASE_PITCH_DEG : OVERVIEW_PITCH_DEG,
        bearing: following ? look.bearing : 0,
        maxPitch: 68,
        attributionControl: false,
        interactive: true,
        pixelRatio: Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO),
        // Retain WebGL drawing buffer so 9:16 flyover video export composites crisp frames.
        canvasContextAttributes: { preserveDrawingBuffer: true },
      });
    } catch (error) {
      // No WebGL to draw with. The page under this is whole without it.
      logger.warn("[RunFlyover] map not made", error);
      closeRef.current();
      return;
    }
    const removeCredit = addBasemapCredit(map, "top-right");
    mapRef.current = map;

    const onLoad = () => {
      const ghostCoords = splitRouteSegments(points)
        .filter((seg) => seg.length > 1)
        .map((seg) => seg.map((p) => [p.lon, p.lat]));

      map.addSource("flyover-ghost", {
        type: "geojson",
        data: {
          type: "Feature",
          geometry: { type: "MultiLineString", coordinates: ghostCoords },
          properties: {},
        },
      });
      map.addLayer({
        id: "flyover-ghost-line",
        type: "line",
        source: "flyover-ghost",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": FLYOVER_INK.ahead,
          "line-width": 3,
        },
      });
      map.addLayer(FLYOVER_BUILDINGS);

      // The line so far, its warm end and the runner, in one source: from
      // two, the dot reached the screen a frame apart from its line.
      map.addSource("flyover-run", {
        type: "geojson",
        lineMetrics: true,
        data: runSoFar(initialSample, track.totalDistM),
      });
      map.addLayer({
        id: "flyover-trail-glow",
        type: "line",
        source: "flyover-run",
        filter: ["==", ["get", "part"], "trail"],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": FLYOVER_INK.trail,
          "line-width": 22,
          "line-blur": 18,
          "line-opacity": 0.7,
        },
      });
      map.addLayer({
        id: "flyover-trail-line",
        type: "line",
        source: "flyover-run",
        filter: ["==", ["get", "part"], "trail"],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": FLYOVER_INK.trail,
          "line-width": 6.5,
        },
      });
      // Warm light on the last stretch, running up to the runner.
      map.addLayer({
        id: "flyover-tip-line",
        type: "line",
        source: "flyover-run",
        filter: ["==", ["get", "part"], "tip"],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-width": 6.5,
          "line-gradient": [
            "interpolate",
            ["linear"],
            ["line-progress"],
            0,
            FLYOVER_INK.trail,
            1,
            FLYOVER_INK.tip,
          ],
        },
      });

      // The ghost (Run32), faded, under the runner: drawn by the map so it
      // sits on the 3D ground with the line.
      map.addSource("flyover-past", { type: "geojson", data: NO_GHOST });
      map.addLayer({
        id: "flyover-past-dot",
        type: "circle",
        source: "flyover-past",
        paint: {
          "circle-radius": 6,
          "circle-color": THEME.running,
          "circle-opacity": 0.45,
          "circle-stroke-color": THEME.neutral[50],
          "circle-stroke-width": 2,
          "circle-stroke-opacity": 0.6,
        },
      });

      // The runner, drawn once, by the map itself: on the ground with the
      // line, and in the exported video. A second marker over the map
      // floated apart from it on the 3D ground and showed two dots.
      map.addLayer({
        id: "flyover-runner-halo",
        type: "circle",
        source: "flyover-run",
        filter: ["==", ["get", "part"], "runner"],
        paint: {
          "circle-radius": 22,
          "circle-color": FLYOVER_INK.tip,
          "circle-blur": 1,
          "circle-opacity": 0.8,
        },
      });
      map.addLayer({
        id: "flyover-runner-dot",
        type: "circle",
        source: "flyover-run",
        filter: ["==", ["get", "part"], "runner"],
        paint: {
          "circle-radius": 8,
          "circle-color": FLYOVER_INK.runner,
          "circle-stroke-color": FLYOVER_INK.trail,
          "circle-stroke-width": 3.5,
        },
      });

      if (terrainEnabledRef.current && !layGround(map, true))
        setTerrainFailed(true);

      if (cameraModeRef.current === "overview" || reducedMotion) {
        fitOverview(false);
      }
      setMapReady(true);
      finishRef.current?.onReady();
    };

    const onMapError = (e: maplibregl.ErrorEvent) => {
      if ((e as { sourceId?: string }).sourceId !== TERRAIN_DEM_SOURCE_ID)
        return;
      layGround(map, false);
      setTerrainEnabled(false);
      setTerrainFailed(true);
    };

    map.on("error", onMapError);
    if (map.loaded()) onLoad();
    else map.on("load", onLoad);

    return () => {
      map.off("error", onMapError);
      map.off("load", onLoad);
      removeCredit();
      map.remove();
      mapRef.current = null;
    };
  }, [track, cameraAt, points, reducedMotion, fitOverview]);

  // The ghost drawn again where it now is: a switch between your best and
  // last time, and the end of a video, which left it out.
  useEffect(() => {
    if (recording) return;
    renderFrameToMap(progressRef.current, false);
  }, [ghost, recording, renderFrameToMap]);

  // Out of the video from its first frame: the layer is hidden in the
  // map's style at once, where emptying its data waits on the map's
  // worker.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.getLayer("flyover-past-dot")) return;
    map.setLayoutProperty(
      "flyover-past-dot",
      "visibility",
      recording ? "none" : "visible"
    );
  }, [recording]);

  // Animate playback via requestAnimationFrame, once there is a map to fly over.
  useEffect(() => {
    if (!playing || !mapReady || recording || !track || reducedMotion) return;
    let rafId = 0;
    let lastTime = performance.now();

    const tick = (now: number) => {
      const dtMs = Math.min(80, Math.max(0, now - lastTime));
      lastTime = now;
      const step =
        (dtMs / flightMs) *
        speedRef.current *
        flyoverPaceAt(progressRef.current);
      const nextP = Math.min(1, progressRef.current + step);
      progressRef.current = nextP;

      renderFrameToMap(nextP, true);
      setProgress(nextP);

      const sample = sampleFlyover(track, nextP);
      const lap = completedLapsAt(sample.distM, unit);
      if (lap > lastLapRef.current) {
        lastLapRef.current = lap;
        // Not on the finish: a marathon there is a kilometre every quarter
        // second, which is a buzz.
        if (!finishRef.current) haptic("tick");
        setSplitBadge(lap);
        if (splitTimerRef.current) clearTimeout(splitTimerRef.current);
        splitTimerRef.current = setTimeout(() => setSplitBadge(null), 1600);
      }

      if (nextP >= 1) {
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
    mapReady,
    recording,
    track,
    flightMs,
    unit,
    reducedMotion,
    renderFrameToMap,
    fitOverview,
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

  if (!track) return null;

  const sample = sampleFlyover(track, progress);
  const finished = progress >= 1;
  const unitWord = distanceUnitLabel(unit);
  const ghostGap =
    ghost && !recording ? ghost.race.at(sample.clockMs).gapSec : null;

  const startExport = async () => {
    const map = mapRef.current;
    if (!map || recording || recorderRef.current || exportingRef.current)
      return;
    exportingRef.current = true;
    haptic("select");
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
    progressRef.current = 0;
    setProgress(0);
    renderFrameToMap(0, !reducedMotion);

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

    const stepFrame = (now: number) => {
      if (recorderRef.current !== recorder) return;
      if (startTs === 0) startTs = now;
      const elapsed = now - startTs;

      const p = Math.min(1, elapsed / runMs);
      if (!finaleStarted) {
        progressRef.current = p;
        renderFrameToMap(p, !reducedMotion);
        setProgress(p);

        const current = sampleFlyover(track, p);
        const lap = completedLapsAt(current.distM, unit);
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

      const hudSample = sampleFlyover(track, p);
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

  const seekTo = (nextP: number) => {
    if (recording) return;
    const clamped = Math.max(0, Math.min(1, nextP));
    progressRef.current = clamped;
    const nextSample = sampleFlyover(track, clamped);
    lastLapRef.current = completedLapsAt(nextSample.distM, unit);
    setProgress(clamped);
    renderFrameToMap(clamped, true);
  };

  const togglePlay = () => {
    if (recording) return;
    haptic("select");
    if (finished) {
      lastLapRef.current = 0;
      setSplitBadge(null);
      progressRef.current = 0;
      setProgress(0);
      renderFrameToMap(0, true);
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
      renderFrameToMap(progressRef.current, true);
    }
  };

  const cycleSpeed = () => {
    if (recording) return;
    haptic("select");
    setSpeedIndex((i) => (i + 1) % SPEEDS.length);
  };

  const scrubFromPointer = (e: PointerEvent<HTMLDivElement>) => {
    if (recording) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    seekTo(frac);
  };

  const handleScrubberKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (recording) return;
    const step = 0.05;
    if (e.key === "ArrowRight" || e.key === "ArrowUp") {
      e.preventDefault();
      setPlaying(false);
      seekTo(progress + step);
    } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
      e.preventDefault();
      setPlaying(false);
      seekTo(progress - step);
    } else if (e.key === "Home") {
      e.preventDefault();
      setPlaying(false);
      seekTo(0);
    } else if (e.key === "End") {
      e.preventDefault();
      setPlaying(false);
      seekTo(1);
    }
  };

  // Full-bleed MapLibre 3D stage, up out of the dark once it has drawn.
  const mapStage = (
    <div
      className={cn(
        "absolute inset-0 transition-opacity duration-500 motion-reduce:transition-none",
        mapReady ? "opacity-100" : "opacity-0"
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
          durationSec={track.totalDurationSec}
          avgPaceSecPerKm={avgPaceSecPerKm}
          climbM={finish.climbM}
          progress={progress}
          distanceSoFarM={sample.distM}
          elapsedSoFarSec={sample.elapsedSec}
          climbShare={sample.climbShare}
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
            seekTo(1);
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
      <div className="pointer-events-none relative z-10 bg-gradient-to-b from-black/80 via-black/45 to-transparent px-4 pt-[calc(var(--safe-top)+12px)] pb-8">
        <div className="pointer-events-auto flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-stage-muted">3D Flyover</p>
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
            {distanceValue(sample.distM, unit)}{" "}
            <span className="font-sans text-sm font-semibold text-stage-muted">
              {unitWord}
            </span>
          </p>
          <div className="flex items-center gap-3 text-xs text-stage-muted">
            <span className="font-mono tabular-nums font-semibold text-stage-foreground">
              {formatClock(Math.round(sample.elapsedSec))}
            </span>
            <span className="font-mono tabular-nums">
              {paceMinSec(sample.paceSecPerKm, unit)} {paceUnitLabel(unit)}
            </span>
            {track.hasAltitude && sample.altitude != null && (
              <span className="font-mono tabular-nums">
                {elevationLabel(Math.round(sample.altitude), unit)}
              </span>
            )}
          </div>
        </div>

        {/* The ghost (Run32): how far apart you were, and the switch
            between your best and last time. */}
        {ghost && ghostGap !== null && (
          <div
            data-testid="flyover-ghost"
            className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1"
          >
            <p className="inline-flex min-w-0 items-center gap-1.5 text-xs font-semibold text-stage-foreground">
              <span
                aria-hidden="true"
                className="size-2.5 shrink-0 rounded-full bg-running/45 ring-1 ring-stage-foreground/60"
              />
              <span className="font-mono tabular-nums">
                {gapWords(ghostGap, ghost.choice)}
              </span>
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
        <div
          role="slider"
          tabIndex={0}
          data-testid="flyover-scrubber"
          aria-label="Flyover timeline"
          aria-disabled={recording || undefined}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progress * 100)}
          aria-valuetext={`${distanceValue(sample.distM, unit)} ${unitWord} of ${distanceValue(track.totalDistM, unit)} ${unitWord}`}
          className="flex min-h-11 items-center touch-none select-none cursor-ew-resize rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-running"
          onPointerDown={(e) => {
            if (recording) return;
            scrubbingRef.current = true;
            setPlaying(false);
            e.currentTarget.setPointerCapture?.(e.pointerId);
            scrubFromPointer(e);
          }}
          onPointerMove={(e) => {
            if (!scrubbingRef.current || recording) return;
            scrubFromPointer(e);
          }}
          onPointerUp={() => {
            scrubbingRef.current = false;
          }}
          onPointerCancel={() => {
            scrubbingRef.current = false;
          }}
          onKeyDown={handleScrubberKey}
        >
          <div className="relative h-1.5 w-full rounded-full bg-stage-foreground/25">
            <div
              className="h-full rounded-full bg-running"
              style={{ width: `${progress * 100}%` }}
            />
            <span
              aria-hidden="true"
              className="absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-stage-foreground ring-2 ring-running"
              style={{ left: `${progress * 100}%` }}
            />
          </div>
        </div>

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
            className="text-stage-foreground hover:bg-stage-foreground/10"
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

          <div className="flex items-center gap-1">
            {!terrainFailed && (
              <IconButton
                variant="ghost"
                disabled={recording}
                aria-label={
                  terrainEnabled ? "Disable 3D hills" : "Enable 3D hills"
                }
                aria-pressed={terrainEnabled}
                icon={<Mountain className="size-4" />}
                onClick={() => {
                  if (recording) return;
                  haptic("select");
                  setTerrainEnabled(!terrainEnabled);
                  // Before the map has drawn, it opens on the choice.
                  if (mapRef.current && mapReady)
                    layGround(mapRef.current, !terrainEnabled);
                }}
                className={
                  terrainEnabled
                    ? "bg-running/12 text-stage-foreground ring-1 ring-running/50 hover:bg-running/18"
                    : "text-stage-muted hover:bg-stage-foreground/10"
                }
              />
            )}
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
    </div>
  );
}

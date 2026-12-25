import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type RefObject,
} from "react";
import type * as maplibregl from "maplibre-gl";
import { useFlyoverMap } from "@/hooks/useFlyoverMap";
import { TERRAIN_DEM_SOURCE_ID } from "@/lib/basemap";
import { FlightCamera, type CameraMode } from "@/lib/flyover/camera";
import type { PlannedFlight } from "@/lib/flyover/flight";
import {
  cameraPx,
  frameFor,
  UNDER_TITLE_PX,
  type FlightFrame,
  type Pose,
} from "@/lib/flyover/framing";
import { SteadyGround } from "@/lib/flyover/ground";
import { SWAY_MS, type FlightShots } from "@/lib/flyover/shots";
import type { RunRibbon } from "@/lib/flyover/ribbonLayer";
import { haptic } from "@/lib/haptic";
import { completedLapsAt } from "@/lib/runFlyover";
import { pointAtClock, type GhostRace } from "@/lib/runGhost";

/** `landed` is the count at its end, wherever the camera is: it has a second
 *  more to rise, and then it sways. */
export type FlightPhase =
  "loading" | "flying" | "paused" | "landed" | "filming";

/** With a map to do it on. */
type Act = Exclude<FlightPhase, "loading">;

export const SPEEDS = [1, 2, 0.5] as const;

/** The longest one frame moves the film, ms: a phone that stopped for a
 *  second goes on from where it was, and does not skip. */
const LONGEST_FRAME_MS = 80;
/** The sway is too slow to need more: thirty frames a second. */
const SWAY_FRAME_MS = 32;
/** A finger that has gone this far is moving the map, px. */
const DRAG_PX = 8;

interface FlightPlayerOptions {
  flight: PlannedFlight;
  /** The dialog, which the words are measured on. */
  stageRef: RefObject<HTMLElement | null>;
  containerRef: RefObject<HTMLDivElement | null>;
  /** The flight a run's finish opens on. */
  finish: boolean;
  /** Reduce Motion: it opens where it would end, and nothing moves but the
   *  runner, by hand. */
  still: boolean;
  ghost: Pick<GhostRace, "at"> | null;
  onDrawn: () => void;
  /** There is no WebGL to draw a map with. */
  onFail: () => void;
}

/**
 * Plays a flight: one clock, one camera, one loop. The clock is where the
 * film is; the runner, the figures and the camera all follow from it, and
 * the loop runs only while something moves. React hears of what happens
 * (it landed, it was paused, someone took the map), never of a frame.
 */
export function useFlightPlayer({
  flight,
  stageRef,
  containerRef,
  finish,
  still,
  ghost,
  onDrawn,
  onFail,
}: FlightPlayerOptions) {
  const { clock, now, track } = flight;
  const [camera] = useState(
    () => new FlightCamera(still ? "overview" : "follow", still)
  );
  const [mode, setMode] = useState<CameraMode>(camera.mode);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(1);
  /* What it is doing, for a loop that outlives a render, and the same for
     the screen. */
  const opensAs = still ? "landed" : "flying";
  const act = useRef<Act>(opensAs);
  const [shown, setShown] = useState<Act>(opensAs);
  const wake = useRef<() => void>(() => {});
  const go = useCallback((next: Act) => {
    act.current = next;
    setShown(next);
    wake.current();
  }, []);
  /** Landed and to be left alone: no more swaying. */
  const settled = useRef(false);
  const plannedSpeed = useRef<number>(1);
  const ghostRef = useRef(ghost);
  const lastPose = useRef<Pose | null>(null);
  const [ground] = useState(() => new SteadyGround());
  /* Made by the hook below, which has to be handed what is done with them. */
  const mapRef = useRef<maplibregl.Map | null>(null);
  const ribbonRef = useRef<RunRibbon | null>(null);

  /** The run as it stands at the clock's time. */
  const drawRun = useCallback(() => {
    const at = now();
    ribbonRef.current?.moveTo(at.distM);
    // The ghost, on the line where you were when you had covered what it
    // had. Not on a part of the line the flyover leaves off, and never
    // while a video is made.
    const race = act.current === "filming" ? null : ghostRef.current;
    ribbonRef.current?.showGhost(
      race
        ? pointAtClock(flight.run.points, race.at(at.clockMs).ghostClockMs)
        : null
    );
  }, [now, flight, ribbonRef]);

  const moveCamera = useCallback(
    (atMs: number) => {
      const pose = camera.look(flight.shots.at(clock.ms), atMs);
      const map = mapRef.current;
      const { frame } = flight;
      // The whole route, looked at, is the same picture every frame.
      if (!pose || !map || !frame || pose === lastPose.current) return;
      lastPose.current = pose;
      const stance = ground.stance(
        map,
        camera.way(flight.shots),
        clock.ms,
        atMs,
        cameraPx(frame.height)
      );
      map.setCenterClampedToGround(!stance);
      const view = flight.viewOf(pose);
      map.jumpTo(
        stance
          ? {
              ...view,
              pitch: view.pitch - stance.tilt,
              elevation: stance.height,
            }
          : view
      );
    },
    [camera, flight, clock, mapRef, ground]
  );

  const layOut = useCallback(
    (atSpeed: number) => {
      plannedSpeed.current = atSpeed;
      const frame = measure(stageRef.current);
      flight.layOut(frame, atSpeed);
      // The map's credit goes under the buttons, in line with them, and not
      // half behind one (`basemapCredit.css`).
      const { style } = containerRef.current!;
      style.setProperty("--map-overlay-top", `${frame.top - UNDER_TITLE_PX}px`);
      style.setProperty("--map-overlay-right", "4px");
      if (still) restStill(camera, flight);
    },
    [flight, camera, still, stageRef, containerRef]
  );
  // Declared before the map's own effect, which opens it on the first shot.
  useEffect(() => {
    layOut(plannedSpeed.current);
    const onResize = () => {
      if (act.current === "filming") return;
      layOut(plannedSpeed.current);
      const at = performance.now();
      const { shots } = flight;
      if (camera.mode === "overview" && !still)
        camera.overview(
          shots.whole(lastPose.current?.bearing ?? shots.rest.bearing),
          shots.at(clock.ms),
          at
        );
      moveCamera(at);
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [layOut, moveCamera, camera, clock, flight, still]);

  const { ready, onFlightFrame } = useFlyoverMap({
    mapRef,
    ribbonRef,
    containerRef,
    flight,
    still,
    openingView: () => {
      const plan = flight.shots.at(clock.ms);
      return flight.viewOf(camera.look(plan, performance.now()) ?? plan);
    },
    onDrawn: () => {
      drawRun();
      onDrawn();
    },
    onFail,
  });

  useEffect(() => clock.subscribe(drawRun), [clock, drawRun]);
  // Drawn again where it now is: a switch between your best and last time,
  // and the end of a video, which left it out.
  useEffect(() => {
    ghostRef.current = ghost;
    drawRun();
  }, [ghost, shown, drawRun]);

  useEffect(() => {
    if (!ready) return;
    let frame = 0;
    let last = 0;
    let laps = completedLapsAt(now().distM, flight.run.unit);

    /** Moves the film on by a frame. False when there is nothing to move. */
    const step = (gapMs: number, atMs: number): boolean => {
      const { landedMs, durationMs } = flight.shots;
      const end = settled.current ? durationMs : durationMs + SWAY_MS;
      const flying = act.current === "flying";
      const landing =
        act.current === "landed" && camera.mode === "follow" && clock.ms < end;
      if (flying) onFlightFrame(gapMs);
      if (flying || landing)
        clock.set(
          Math.min(
            landing ? end : durationMs,
            clock.ms + Math.max(0, Math.min(LONGEST_FRAME_MS, gapMs))
          )
        );
      const lap = completedLapsAt(now().distM, flight.run.unit);
      // Not on the finish: a marathon there is a kilometre every quarter
      // second, which is a buzz.
      if (flying && !finish && lap > laps) haptic("tick");
      laps = lap;
      if (flying && clock.ms >= landedMs) {
        haptic("light");
        go("landed");
      }
      moveCamera(atMs);
      return flying || landing || camera.moving;
    };
    const tick = (atMs: number) => {
      frame = 0;
      const gap = atMs - last;
      const swaying =
        act.current === "landed" && clock.ms > flight.shots.durationMs;
      if (swaying && !camera.moving && gap < SWAY_FRAME_MS)
        return wake.current();
      last = atMs;
      if (act.current !== "filming" && step(gap, atMs)) wake.current();
      else last = 0;
    };
    wake.current = () => {
      if (frame) return;
      if (last === 0) last = performance.now();
      frame = requestAnimationFrame(tick);
    };
    wake.current();
    return () => {
      wake.current = () => {};
      cancelAnimationFrame(frame);
    };
  }, [
    ready,
    flight,
    clock,
    now,
    camera,
    finish,
    go,
    moveCamera,
    onFlightFrame,
  ]);

  // In flight the camera passes over the hills. Moved by hand it stands on
  // them, from the moment the map itself has hold of the height: a moment
  // sooner and it drops there first.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const stand = () => {
      if (camera.mode === "free") map.setCenterClampedToGround(true);
    };
    const onTile = (e: maplibregl.MapSourceDataEvent) => {
      if (e.sourceId === TERRAIN_DEM_SOURCE_ID && e.tile) ground.changed();
    };
    map.on("dragstart", stand);
    map.on("zoomstart", stand);
    map.on("sourcedata", onTile);
    return () => {
      map.off("dragstart", stand);
      map.off("zoomstart", stand);
      map.off("sourcedata", onTile);
    };
  }, [ready, camera, mapRef, ground]);

  // Nobody is watching: it is where it is when they come back.
  useEffect(() => {
    const onHidden = () => {
      if (document.hidden && act.current === "landed") settled.current = true;
    };
    document.addEventListener("visibilitychange", onHidden);
    return () => document.removeEventListener("visibilitychange", onHidden);
  }, []);

  const take = () => {
    camera.take();
    ground.letGo();
    // Where it was put last is not where it is any more.
    lastPose.current = null;
    setMode("free");
  };
  /** Where the person has left the map. */
  const theirs = () =>
    camera.mode === "free" && mapRef.current
      ? poseOf(mapRef.current)
      : undefined;

  const finger = useRef<{ x: number; y: number } | null>(null);
  /** A finish plays its flight through, and a video is not to be nudged:
   *  the map takes no hands until they are over. */
  const handsOff =
    shown === "filming" || (finish && shown !== "landed" && !still);
  const letGo = () => {
    finger.current = null;
    camera.release(flight.shots.at(clock.ms), performance.now());
    wake.current();
  };
  /** For the map's own element: a finger or a mouse on it. */
  const hands = {
    onPointerDown: (e: PointerEvent) => {
      if (handsOff) return;
      // A second finger is a pinch or a turn. Landed, any touch is the
      // person's: it was only swaying until they came.
      if (finger.current || act.current === "landed") take();
      else camera.hold();
      finger.current = { x: e.clientX, y: e.clientY };
    },
    onPointerMove: (e: PointerEvent) => {
      const from = finger.current;
      if (!from || camera.mode === "free") return;
      if (Math.hypot(e.clientX - from.x, e.clientY - from.y) > DRAG_PX) take();
    },
    onPointerUp: letGo,
    onPointerCancel: letGo,
    onWheel: () => {
      if (!handsOff) take();
    },
    onKeyDown: (e: KeyboardEvent) => {
      if (!handsOff && /^(Arrow|[-+=])/.test(e.key)) take();
    },
  };

  /** The other camera: up over the whole route, or back with the runner.
   *  Landed, and under Reduce Motion, it is always back to the resting
   *  shot. */
  const toggleCamera = () => {
    const at = performance.now();
    const { shots } = flight;
    const plan = shots.at(clock.ms);
    const from = theirs();
    if (still || act.current === "landed")
      camera.overview(shots.rest, plan, at, from);
    else if (camera.mode === "follow")
      // Seen the way it is flying now, so going up is no turn at all.
      camera.overview(
        shots.whole(lastPose.current?.bearing ?? plan.bearing),
        plan,
        at
      );
    else camera.follow(plan, at, from);
    setMode(camera.mode);
    moveCamera(at);
    wake.current();
  };

  const changeSpeed = () => {
    const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
    setSpeed(next);
    // At rest there is nothing to go faster. The next flight is planned for it.
    if (act.current === "landed") return;
    layOut(next);
    camera.carryOver(flight.shots.at(clock.ms), performance.now());
    wake.current();
  };

  const togglePlay = () => {
    if (act.current !== "landed") {
      go(act.current === "flying" ? "paused" : "flying");
      return;
    }
    if (speed !== plannedSpeed.current) layOut(speed);
    settled.current = false;
    clock.set(0);
    startAgain();
    // Out of the dark, as the first time: between the end's view of the
    // route and the opening's a camera would have half a turn to make.
    containerRef.current?.parentElement?.animate?.(
      [{ opacity: 0 }, { opacity: 1 }],
      { duration: 500, easing: "ease-out" }
    );
    go("flying");
  };

  /** A new picture, wherever the clock is. */
  const startAgain = () => {
    const at = performance.now();
    camera.cut();
    ground.cut();
    if (still) restStill(camera, flight);
    else camera.follow(flight.shots.at(clock.ms), at);
    setMode(camera.mode);
    moveCamera(at);
  };

  /** To this far along the run, 0 to 1. */
  const seek = (progress: number) => {
    const distM = progress * track.totalDistM;
    const end = distM >= track.totalDistM;
    const { shots } = flight;
    settled.current = false;
    clock.set(end && still ? shots.durationMs : shots.msAtDistance(distM));
    go(end ? "landed" : "paused");
    moveCamera(performance.now());
  };

  const pause = () => {
    if (act.current === "flying") go("paused");
  };

  /* The video plays its own film on this same map: what was on the screen
     is put away, and brought back when it is done. */
  const putAway = useRef<{
    shots: FlightShots;
    frame: FlightFrame;
    ms: number;
    phase: "paused" | "landed";
  } | null>(null);
  const beginFilm = (): maplibregl.Map | null => {
    const { shots, frame } = flight;
    if (!ready || !mapRef.current || !frame || act.current === "filming")
      return null;
    const landed = act.current === "landed";
    settled.current = true;
    putAway.current = {
      shots,
      frame,
      ms: landed ? shots.durationMs : clock.ms,
      phase: landed ? "landed" : "paused",
    };
    go("filming");
    // The ghost leaves before the first frame of the video, not with it.
    drawRun();
    return mapRef.current;
  };
  const showFilm = (frame: FlightFrame): FlightShots => {
    flight.show(flight.film(frame), frame, 0);
    startAgain();
    return flight.shots;
  };
  const filmTo = (ms: number, atMs: number) => {
    clock.set(ms);
    moveCamera(atMs);
  };
  const endFilm = () => {
    const before = putAway.current;
    if (!before) return;
    putAway.current = null;
    flight.show(before.shots, before.frame, before.ms);
    startAgain();
    go(before.phase);
  };

  return {
    mapRef,
    ready,
    phase: ready ? shown : ("loading" as const),
    camera: mode,
    speed,
    hands,
    handsOff,
    toggleCamera,
    changeSpeed,
    togglePlay,
    seek,
    pause,
    beginFilm,
    showFilm,
    filmTo,
    endFilm,
  };
}

export type FlightPlayer = ReturnType<typeof useFlightPlayer>;

/** Reduce Motion's one picture: the whole route, as the flight would end. */
function restStill(camera: FlightCamera, flight: PlannedFlight) {
  const { rest } = flight.shots;
  camera.overview(rest, rest, 0);
}

const poseOf = (map: maplibregl.Map): Pose => {
  const { lng, lat } = map.getCenter();
  return {
    lon: lng,
    lat,
    zoom: map.getZoom(),
    bearing: map.getBearing(),
    pitch: map.getPitch(),
  };
};

/** The screen as it is, with what its words take, at this phone's text
 *  size. Each end's own fade into the picture is the padding on its inner
 *  side, and the picture may have that. */
function measure(stage: HTMLElement | null): FlightFrame {
  const taken = (end: "head" | "foot") => {
    const words = stage?.querySelector<HTMLElement>(`[data-flight-${end}]`);
    if (!words) return 0;
    const { paddingTop, paddingBottom } = getComputedStyle(words);
    const fade = parseFloat(end === "head" ? paddingBottom : paddingTop) || 0;
    return Math.max(0, words.offsetHeight - fade);
  };
  return frameFor(
    stage?.clientWidth || window.innerWidth,
    stage?.clientHeight || window.innerHeight,
    { headPx: taken("head"), footPx: taken("foot") }
  );
}

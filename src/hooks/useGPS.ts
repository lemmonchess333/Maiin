import { useState, useRef, useCallback, useEffect } from "react";
import {
  VelocityKalmanFilter,
  fixTimestamp,
  isTraceStep,
  isValidReading,
  pausedMsOf,
  readingVerdict,
  segmentMetres,
  totalDistance,
} from "../lib/gps";
import { isFixInHand, isStartAccuracy } from "../lib/gpsStart";
import { getLocationSource, type LocationWatch } from "../lib/locationSource";
import { logger } from "../lib/logger";
import type { GPSPoint } from "../lib/gps";

export type GPSSignalQuality =
  "searching" | "weak" | "fair" | "good" | "strong";

interface GPSState {
  points: GPSPoint[];
  /** Monotonic revision counter bumped on every trail change so consumers can
   *  memoize without O(N) array cloning on every GPS fix. */
  pointsVersion: number;
  currentPoint: GPSPoint | null;
  /** Latest location received before the trace has a point: from the
   *  pre-run warm watch, and while a run waits for the fix that starts it.
   *  The launch map and Finding GPS show it, with its accuracy, without
   *  touching the recording trace (`points` / `currentPoint`). */
  warmPoint: GPSPoint | null;
  distance: number;
  isTracking: boolean;
  error: string | null;
  gpsAccuracy: number | null;
  permissionState: PermissionState | null;
  signalQuality: GPSSignalQuality;
  /**
   * Wall-clock ms of the last fix RECEIVED. `null` until the first fix of
   * this tracking session arrives. Consumers compare
   * `Date.now() - lastFixAt` to detect mid-run GPS loss.
   *
   * This used to mean "the last fix that actually moved
   * `distanceRef.current`", which is a different question and made the
   * GPS-loss banner fire on a runner who was simply standing still.
   * `isValidReading` rejects any fix within 1m of the previous one — a
   * correct jitter filter, without which stationary GPS noise would
   * accumulate phantom distance — and a rejected fix did not stamp this
   * field. So waiting at a crossing, stretching before the first step, or
   * pausing to look at the phone all froze it, and after 8s the screen
   * said "GPS recovering · last fix Ns ago" and kept saying it, while the
   * accuracy chip sat at ±6m with full green bars because THAT is updated
   * on every fix regardless.
   *
   * Reported from a device on 2026-08-13 with the tell in plain sight: the
   * banner's age ran exactly `elapsed + 3s` in every screenshot — the age
   * of the first fix, never replaced.
   *
   * Stamped once, at the top of the position handler, on every fix that
   * arrives. "Has a fix arrived recently" is a question about reception,
   * so it is answered by reception and nothing else; fix QUALITY is the
   * accuracy chip's job, and whether the athlete moved is `distance`'s.
   */
  lastFixAt: number | null;
}

/** The latest fix to arrive, from either watch, and when it was taken. */
interface LatestFix {
  lat: number;
  lon: number;
  accuracy: number;
  altitude: number | null;
  speed: number | null;
  at: number;
}

function latestFixOf(pos: GeolocationPosition, arrivedAt: number): LatestFix {
  const { latitude, longitude, accuracy, altitude, speed } = pos.coords;
  return {
    lat: latitude,
    lon: longitude,
    accuracy,
    altitude,
    speed,
    at: fixTimestamp(pos.timestamp, arrivedAt, null),
  };
}

function getSignalQuality(accuracy: number | null): GPSSignalQuality {
  if (accuracy === null) return "searching";
  if (accuracy <= 8) return "strong";
  if (accuracy <= 15) return "good";
  if (accuracy <= 30) return "fair";
  return "weak";
}

export function useGPS(elapsedSeconds = 0) {
  const [state, setState] = useState<GPSState>({
    points: [],
    pointsVersion: 0,
    currentPoint: null,
    warmPoint: null,
    distance: 0,
    isTracking: false,
    error: null,
    gpsAccuracy: null,
    permissionState: null,
    signalQuality: "searching",
    lastFixAt: null,
  });

  const watchRef = useRef<LocationWatch | null>(null);
  /* The run screen's watch before Start (`warm`), which records nothing:
     it keeps the signal shown and `latestFixRef` current, so Start usually
     finds the fix that starts the clock already in hand (Run25 call 2). */
  const warmRef = useRef<LocationWatch | null>(null);
  const latestFixRef = useRef<LatestFix | null>(null);
  /* While a run waits for its first good fix (`startAwaitingFix`),
     only a fix within GPS_START_ACCURACY_M becomes the first point, and
     never stamped before `armedAtRef`, the tap of Start. Cleared by that
     fix, or by Start anyway (`startAnyway`). */
  const awaitingStartFixRef = useRef(false);
  const armedAtRef = useRef(0);
  /** The tap of Start, for the `start` that `startAwaitingFix` calls. */
  const startArmRef = useRef<number | null>(null);
  // iOS-Safari/PWA fallback: see the watchdog in `start()`. `pollRef` is the
  // getCurrentPosition polling interval; `watchHealthyRef` flips true the
  // first time watchPosition actually delivers a fix.
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const watchHealthyRef = useRef(false);
  const sessionTokenRef = useRef(0);
  /* The trace's smoothing (gps.ts). It takes every fix the trace could
     use, moving or still, and is started again whenever the trace is:
     a fresh run, a re-anchored start, the end of a hold, a restored trail. */
  const filterRef = useRef(new VelocityKalmanFilter());
  const pointsRef = useRef<GPSPoint[]>([]);
  const distanceRef = useRef(0);
  const elapsedRef = useRef(elapsedSeconds);
  // PR H (audit P1 #9): track rejected-fix count for route-quality
  // scoring. Pre-PR-H `isValidReading` silently dropped poor fixes
  // and we had no aggregate signal to surface on the run summary.
  const rejectedFixCountRef = useRef(0);
  // First-fix acquisition. `acquireStartRef` marks when we began waiting for
  // the very first fix; `provisionalStartRef` is true while the run started on
  // a COARSE fix (>150 m) that hasn't been re-anchored by a good fix yet.
  // Indoors / in cities iOS's first fixes are 200 m–1 km until GPS warms up;
  // the old code required ≤150 m to even start, so it silently rejected every
  // fix and spun "Acquiring GPS" forever. We now start on whatever arrives
  // after a short grace, then re-anchor the start to the first good fix so the
  // recorded track + distance stay clean.
  const acquireStartRef = useRef<number | null>(null);
  const provisionalStartRef = useRef(false);
  /** ms to wait for a ≤150 m first fix before starting on a coarse one. */
  const FIRST_FIX_RELAX_MS = 6000;
  /* Holds — the run's clock stopped (pause, auto-pause; Run.tsx
     drives `pause`/`resume` from the same state that stops its timer).
     While held, fixes move the map's dot but nothing joins the trace or the
     distance, so GPS drift at a crossing is never distance. The time held
     is added up in `pausedTotalMsRef` and stamped on every later point as
     `pausedMs`, which is how splits and best efforts take it out.
     `resumedAtRef` is when the last hold ended: a fix TAKEN before it was
     taken while held, however late it arrives. */
  const heldSinceRef = useRef<number | null>(null);
  const pausedTotalMsRef = useRef(0);
  const resumedAtRef = useRef(0);
  useEffect(() => {
    elapsedRef.current = elapsedSeconds;
  }, [elapsedSeconds]);

  // Check geolocation permission on mount
  useEffect(() => {
    if (!navigator.permissions) return;
    let cancelled = false;
    let permStatus: PermissionStatus | null = null;
    const onChange = () => {
      if (permStatus) {
        setState((s) => ({ ...s, permissionState: permStatus!.state }));
      }
    };
    navigator.permissions
      .query({ name: "geolocation" })
      .then((result) => {
        if (cancelled) return;
        permStatus = result;
        setState((s) => ({ ...s, permissionState: result.state }));
        result.addEventListener("change", onChange);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      // PermissionStatus objects are long-lived and shared across the
      // browser session — without removing the listener on unmount,
      // every consumer mount accumulates a fresh listener (and calls
      // setState on a stale component instance after unmount).
      if (permStatus) permStatus.removeEventListener("change", onChange);
    };
  }, []);

  /** Stop the run screen's warm watch. */
  const cool = useCallback(() => {
    if (warmRef.current) {
      warmRef.current.clear();
      warmRef.current = null;
    }
  }, []);

  /**
   * Watch location before Start, recording nothing (useGpsWarmup): every
   * fix moves the signal shown and is kept as the latest, which Start reads
   * for a fix in hand (Run25 call 2). It never asks for location (the
   * source's "warm" watch), and a run's own watch, once running, stands in
   * for it.
   */
  const warm = useCallback(() => {
    if (warmRef.current || watchRef.current || !navigator.geolocation) return;
    warmRef.current = getLocationSource().watch(
      { enableHighAccuracy: true, maximumAge: 0 },
      (pos) => {
        const fix = latestFixOf(pos, Date.now());
        latestFixRef.current = fix;
        const warmPoint: GPSPoint = {
          lat: fix.lat,
          lon: fix.lon,
          altitude: fix.altitude,
          accuracy: fix.accuracy,
          speed: fix.speed,
          timestamp: fix.at,
          rawLat: fix.lat,
          rawLon: fix.lon,
        };
        setState((s) => ({
          ...s,
          warmPoint,
          gpsAccuracy: pos.coords.accuracy,
          signalQuality: getSignalQuality(pos.coords.accuracy),
        }));
      },
      // Quiet, except that a refusal is worth knowing: the setup screen
      // then stops showing a signal it cannot get, and the run screen says
      // how to turn location on.
      (err) => {
        if (err.code === 1)
          setState((s) => ({ ...s, permissionState: "denied" }));
      },
      "warm"
    );
  }, []);

  /**
   * Begin the run's own watch, and a fresh trace when none is recorded.
   * Returns true when the trace began on a fix already in hand
   * (`startAwaitingFix`), which is the moment to start the run's clock.
   */
  const start = useCallback(() => {
    if (!navigator.geolocation) {
      setState((s) => ({ ...s, error: "Geolocation not supported" }));
      return false;
    }
    // The run's own watch takes over from the run screen's.
    cool();

    let startedOnFix = false;
    if (pointsRef.current.length === 0) {
      filterRef.current.reset();
      pointsRef.current = [];
      distanceRef.current = 0;
      // PR H: reset rejected-fix count on a fresh tracking session
      // for the same reason lastFixAt resets — avoid bleed from a
      // previous run.
      rejectedFixCountRef.current = 0;
      acquireStartRef.current = Date.now();
      provisionalStartRef.current = false;
      // A fresh trace starts on a running clock with nothing held.
      heldSinceRef.current = null;
      pausedTotalMsRef.current = 0;
      resumedAtRef.current = 0;
      awaitingStartFixRef.current = false;
      const at = startArmRef.current;
      startArmRef.current = null;
      if (at !== null) {
        const fix = latestFixRef.current;
        if (fix && isFixInHand(fix, at)) {
          /* The fix in hand is where the runner stands as Start is tapped,
           so it is the first point, stamped then: the trace, its splits
           and the run's clock all start at that one instant. */
          filterRef.current.process(fix.lat, fix.lon, fix.accuracy, at);
          pointsRef.current = [
            {
              lat: fix.lat,
              lon: fix.lon,
              altitude: fix.altitude,
              accuracy: fix.accuracy,
              speed: fix.speed,
              timestamp: at,
              rawLat: fix.lat,
              rawLon: fix.lon,
            },
          ];
          startedOnFix = true;
        } else {
          awaitingStartFixRef.current = true;
          armedAtRef.current = at;
        }
      }
      const first = pointsRef.current[0] ?? null;
      /* Reset lastFixAt on a fresh tracking session so a 'GPS lost'
       flag from a previous run doesn't bleed into this one. The
       first valid fix in this session will populate it. */
      setState((s) => ({
        ...s,
        lastFixAt: null,
        points: pointsRef.current,
        pointsVersion: s.pointsVersion + 1,
        ...(first
          ? {
              currentPoint: first,
              distance: 0,
              isTracking: true,
              error: null,
            }
          : {}),
      }));
    }

    const options: PositionOptions = {
      enableHighAccuracy: true,
      maximumAge: elapsedRef.current > 1800 ? 3000 : 0,
      timeout: elapsedRef.current > 1800 ? 15000 : 12000,
    };

    const handleFix: PositionCallback = (pos) => {
      {
        const { latitude, longitude, accuracy, altitude, speed } = pos.coords;
        const arrivedAt = Date.now();
        const lastPoint =
          pointsRef.current[pointsRef.current.length - 1] || null;
        const elapsedMs =
          pointsRef.current.length > 0
            ? arrivedAt - pointsRef.current[0].timestamp
            : 0;

        // Always update accuracy display even if reading is rejected —
        // and, for the same reason, record that a fix ARRIVED. Everything
        // below this point can decline to record the position (too coarse,
        // implausibly fast, less than a metre of movement) without any of
        // that being evidence about reception.
        latestFixRef.current = latestFixOf(pos, arrivedAt);
        const quality = getSignalQuality(accuracy);
        // Until the trace has its first point, where the phone thinks it is
        // is what the map shows, with how sure it is. It joins no trace.
        const around =
          pointsRef.current.length === 0
            ? {
                warmPoint: {
                  lat: latitude,
                  lon: longitude,
                  altitude,
                  accuracy,
                  speed,
                  timestamp: arrivedAt,
                  rawLat: latitude,
                  rawLon: longitude,
                },
              }
            : null;
        setState((s) => ({
          ...s,
          ...around,
          gpsAccuracy: accuracy,
          signalQuality: quality,
          lastFixAt: arrivedAt,
        }));

        /* When the fix was TAKEN, not when it got here — the two part
         company when the OS delivers fixes late or in a batch. Reception
         (`lastFixAt` above) stays on arrival: that is its question. */
        const fixAt = fixTimestamp(
          pos.timestamp,
          arrivedAt,
          lastPoint?.timestamp ?? null
        );

        const GOOD_FIX_M = 150;
        const raw = { lat: latitude, lon: longitude };
        /** The fix through the filter, which predicts across the time
         *  since the last fix it took. */
        const smooth = () =>
          filterRef.current.process(latitude, longitude, accuracy, fixAt);
        const makePoint = (at: { lat: number; lon: number }): GPSPoint => {
          return {
            lat: at.lat,
            lon: at.lon,
            altitude,
            accuracy,
            speed,
            timestamp: fixAt,
            rawLat: latitude,
            rawLon: longitude,
            // Only once something has been held: an absent field reads as 0,
            // and Firestore gets no field it does not need.
            ...(pausedTotalMsRef.current > 0
              ? { pausedMs: pausedTotalMsRef.current }
              : {}),
          };
        };

        // ── Held (pause, auto-pause). The dot follows the runner
        // and auto-resume reads the fix's speed — from fixes that would
        // have been recorded, as before — but nothing joins the trace or
        // the distance. Not counted as rejected either: a held fix is not a
        // bad one. A fix TAKEN before the last resume was taken while held,
        // however late it arrives, so it is dropped the same way.
        if (heldSinceRef.current !== null || fixAt < resumedAtRef.current) {
          if (
            heldSinceRef.current !== null &&
            isValidReading(pos.coords, lastPoint, elapsedMs / 1000, fixAt)
          ) {
            setState((s) => ({ ...s, currentPoint: makePoint(raw) }));
          }
          return;
        }

        // ── First fix: START the run as soon as we have one we'll accept.
        // Outdoors a ≤150 m fix arrives within seconds; indoors / in cities
        // iOS's first fixes are coarser, so after a short grace we start on
        // whatever's available (marked provisional) rather than spinning
        // "Acquiring GPS" forever.
        if (pointsRef.current.length === 0) {
          /* Run25 call 2: a run waiting for its first good fix takes only
           one within GPS_START_ACCURACY_M as its first point, and the
           run's clock starts on it (Run.tsx). A rougher fix before it is
           not the run's, so it is not counted against the route either. */
          if (awaitingStartFixRef.current) {
            if (!isStartAccuracy(accuracy)) return;
            awaitingStartFixRef.current = false;
            const at = Math.max(fixAt, armedAtRef.current);
            const point: GPSPoint = {
              ...makePoint(
                filterRef.current.process(latitude, longitude, accuracy, at)
              ),
              timestamp: at,
            };
            pointsRef.current.push(point);
            setState((s) => ({
              ...s,
              points: pointsRef.current,
              pointsVersion: s.pointsVersion + 1,
              currentPoint: point,
              distance: distanceRef.current,
              isTracking: true,
              error: null,
            }));
            return;
          }
          const acquireMs = acquireStartRef.current
            ? Date.now() - acquireStartRef.current
            : Infinity;
          if (accuracy > GOOD_FIX_M && acquireMs < FIRST_FIX_RELAX_MS) {
            rejectedFixCountRef.current += 1;
            return; // hold out a little longer for a clean first fix
          }
          provisionalStartRef.current = accuracy > GOOD_FIX_M;
          // Diagnostic: which source broke the acquisition deadlock. Visible
          // in Safari Web Inspector → Console when debugging the device.
          logger.log(
            `[useGPS] first fix via ${
              watchHealthyRef.current ? "watch" : "poll"
            } (±${Math.round(accuracy)}m)`
          );
          const point = makePoint(smooth());
          pointsRef.current.push(point);
          setState((s) => ({
            ...s,
            points: pointsRef.current,
            pointsVersion: s.pointsVersion + 1,
            currentPoint: point,
            distance: distanceRef.current,
            isTracking: true,
            error: null,
          }));
          return;
        }

        // ── Started on a COARSE fix and not yet re-anchored.
        if (provisionalStartRef.current) {
          if (accuracy <= GOOD_FIX_M) {
            // First good fix — re-anchor the start here so the coarse lead-in
            // doesn't inject phantom distance. Drop the provisional point and
            // restart the track + distance from this fix.
            filterRef.current.reset();
            const point = makePoint(smooth());
            pointsRef.current = [point];
            distanceRef.current = 0;
            provisionalStartRef.current = false;
            setState((s) => ({
              ...s,
              points: pointsRef.current,
              pointsVersion: s.pointsVersion + 1,
              currentPoint: point,
              distance: 0,
              isTracking: true,
              error: null,
            }));
            return;
          }
          // Still coarse — let the map follow the position, but don't record
          // it (avoids phantom distance from jumping between coarse fixes).
          setState((s) => ({ ...s, currentPoint: makePoint(raw) }));
          return;
        }

        // ── Normal tracking (good lock).
        const verdict = readingVerdict(
          pos.coords,
          lastPoint,
          elapsedMs / 1000,
          fixAt
        );
        if (verdict !== "ok" && verdict !== "still") {
          rejectedFixCountRef.current += 1;
          return;
        }
        /* A fix that has not moved, or has not moved the smoothed position
         a step (`isTraceStep`), is not a bad one: route quality reads the
         rejected count, and a runner standing at a crossing has a signal.
         It still goes through the filter, which then knows the runner
         slowed, and still moves the dot: the route must not take in
         jitter, but auto-pause needs the current speed, not the speed of
         the last point that moved. */
        const smoothed = smooth();
        if (
          verdict === "still" ||
          (lastPoint && !isTraceStep(lastPoint, smoothed, accuracy))
        ) {
          setState((s) => ({ ...s, currentPoint: makePoint(smoothed) }));
          return;
        }
        const point = makePoint(smoothed);
        if (lastPoint) {
          // The splits' rule (gps.ts), so the run's distance and its splits
          // agree — including across a pause.
          distanceRef.current += segmentMetres(lastPoint, point);
        }
        pointsRef.current.push(point);
        setState((s) => ({
          ...s,
          points: pointsRef.current,
          pointsVersion: s.pointsVersion + 1,
          currentPoint: point,
          distance: distanceRef.current,
          isTracking: true,
          error: null,
        }));
      }
    };

    const handleError: PositionErrorCallback = (err) =>
      setState((s) => ({
        ...s,
        error: err.message,
        // err.code 1 = PERMISSION_DENIED. Set permissionState from it too —
        // iOS Safari often doesn't support navigator.permissions for
        // geolocation, so this is the reliable signal that the user blocked
        // location (lets the UI show a clear "turn it on" message).
        permissionState: err.code === 1 ? "denied" : s.permissionState,
        signalQuality: "searching",
      }));

    // iOS Safari / standalone PWA: watchPosition can silently never fire
    // (it ignores its own `timeout`) even when the device locates fine in
    // other apps — the run then spins on "Acquiring GPS" forever. Defend
    // with a getCurrentPosition fallback poll that runs until the watch
    // proves healthy (delivers a fix). If the watch never does, the poll
    // stays our continuous fix source for the rest of the run. getCurrent
    // is the reliable path on iOS web where watch is flaky.
    const sessionToken = ++sessionTokenRef.current;
    const activeFix: PositionCallback = (pos) => {
      if (sessionToken !== sessionTokenRef.current) return;
      handleFix(pos);
    };
    const activeError: PositionErrorCallback = (err) => {
      if (sessionToken !== sessionTokenRef.current) return;
      handleError(err);
    };

    watchHealthyRef.current = false;
    // Defensive: clear any existing watch before replacing it. Current callers
    // stop() first, but a start() without an intervening stop() (a future
    // foreground/resume path, or a visible→visible edge) would otherwise leak a
    // second live watchPosition — both subscriptions call handleFix, double-
    // counting distance into distanceRef and corrupting the saved track.
    if (watchRef.current) {
      watchRef.current.clear();
      watchRef.current = null;
    }
    watchRef.current = getLocationSource().watch(
      options,
      (pos) => {
        if (sessionToken !== sessionTokenRef.current) return;
        if (!watchHealthyRef.current) {
          watchHealthyRef.current = true;
          // Watch is alive — drop the fallback poll to save battery.
          if (pollRef.current) {
            clearInterval(pollRef.current);
            pollRef.current = null;
          }
        }
        activeFix(pos);
      },
      activeError
    );

    const pollOnce = () => {
      if (sessionToken !== sessionTokenRef.current || watchHealthyRef.current) {
        return;
      }
      getLocationSource().getCurrent(
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 1000 },
        activeFix,
        (err) => {
          // Only a definitive permission denial is worth surfacing from the
          // poll; transient timeouts are expected while acquiring, and the
          // watch's onError owns the generic error UI.
          if (err.code === 1) activeError(err);
        }
      );
    };
    if (pollRef.current) clearInterval(pollRef.current);
    pollOnce();
    pollRef.current = setInterval(pollOnce, 3000);

    setState((s) => ({ ...s, isTracking: true }));
    return startedOnFix;
  }, [cool]);

  /**
   * Begin a GPS run's watch and trace, waiting for the fix its clock starts
   * on (Run25 call 2, gpsStart.ts): a fix in hand from the warm watch is
   * the first point at once, stamped `at`, the tap of Start; otherwise only
   * a fix within GPS_START_ACCURACY_M becomes it, never stamped before
   * `at`. True when the trace began on a fix in hand.
   */
  const startAwaitingFix = useCallback(
    (at: number): boolean => {
      startArmRef.current = at;
      const onFix = start();
      startArmRef.current = null;
      return onFix;
    },
    [start]
  );

  /**
   * Start anyway (Run25 call 2): the run's clock is running without a good
   * fix, so its trace stops waiting for one and takes the first fix the
   * reading gate passes, as any trace does (`readingVerdict`).
   */
  const startAnyway = useCallback(() => {
    awaitingStartFixRef.current = false;
  }, []);

  const stop = useCallback(() => {
    sessionTokenRef.current += 1;
    if (watchRef.current) {
      watchRef.current.clear();
      watchRef.current = null;
    }
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
    setState((s) => ({ ...s, isTracking: false }));
  }, []);

  /**
   * Hold the trace: the run's clock has stopped (pause, auto-pause). Independent of `stop` — a manual pause on the web stops
   * the watch too, an auto-pause keeps it running to see the runner set
   * off again, and a backgrounded web page stops it WITHOUT a hold.
   *
   * `since` backdates the hold for a restored trail, whose recording
   * stopped before this call; it never reaches back past the last recorded
   * point, or the moving clock would run backwards. Holding while already
   * held keeps the earlier start.
   */
  const pause = useCallback((since?: number) => {
    if (heldSinceRef.current !== null) return;
    const now = Date.now();
    const last = pointsRef.current[pointsRef.current.length - 1];
    heldSinceRef.current = Math.min(
      now,
      Math.max(since ?? now, last ? last.timestamp : -Infinity)
    );
  }, []);

  /** Release a hold: the time held is banked into every later point's
   *  `pausedMs`. A no-op when nothing is held. */
  const resume = useCallback(() => {
    const since = heldSinceRef.current;
    if (since === null) return;
    const now = Date.now();
    pausedTotalMsRef.current += Math.max(0, now - since);
    heldSinceRef.current = null;
    resumedAtRef.current = now;
    // Nothing was recorded while held, and the runner may have stopped or
    // walked: the velocity from before the hold says nothing about now.
    filterRef.current.reset();
  }, []);

  // Clean up the active watch + fallback poll on unmount to prevent
  // memory/battery leak.
  useEffect(() => {
    return () => {
      if (warmRef.current) {
        warmRef.current.clear();
        warmRef.current = null;
      }
      if (watchRef.current) {
        watchRef.current.clear();
        watchRef.current = null;
      }
      if (pollRef.current) {
        clearInterval(pollRef.current);
        pollRef.current = null;
      }
    };
  }, []);

  const getPoints = useCallback(() => pointsRef.current, []);
  /** PR H (audit P1 #9): snapshot of rejected-fix count for the
   *  current tracking session. Read at save time alongside getPoints
   *  to populate the run doc's routeQuality metrics. */
  const getRejectedFixCount = useCallback(
    () => rejectedFixCountRef.current,
    []
  );

  /**
   * Phase B3: rehydrate the GPS point buffer from a persisted
   * snapshot. Appends rather than replaces so a partial resume
   * (e.g. user resumes a run, GPS arrives, the live points are
   * collected on top of the restored trail) works cleanly.
   *
   * Also seeds the cumulative distance from the restored trail so
   * the live distance display starts from where it left off.
   */
  const appendPoints = useCallback((restored: GPSPoint[]) => {
    if (!Array.isArray(restored) || restored.length === 0) return;
    // Rebuild cumulative distance from the restored trail, by the rule the
    // live distance counts with (and the resume prompt shows).
    const dist = totalDistance(restored);
    filterRef.current.reset();
    pointsRef.current = [...pointsRef.current, ...restored];
    distanceRef.current = distanceRef.current + dist;
    const lastRestored = restored[restored.length - 1];
    /* Carry on the trail's held-time count, so the next point continues it
       rather than restarting from 0 — which would read every hold before
       the interruption as moving time. The gap since the trail ended is
       the caller's to hold (`pause(since)`): only it knows when recording
       stopped. */
    pausedTotalMsRef.current = Math.max(
      pausedTotalMsRef.current,
      pausedMsOf(lastRestored)
    );
    setState((s) => ({
      ...s,
      points: pointsRef.current,
      pointsVersion: s.pointsVersion + 1,
      currentPoint: lastRestored ?? s.currentPoint,
      distance: distanceRef.current,
      // lastFixAt stays at the restored point's timestamp so the
      // GPS-gap detector sees the staleness; the consumer is
      // expected to call suppressGapBannerUntil() to mute the
      // banner during the cold-start window.
      lastFixAt: lastRestored?.timestamp ?? s.lastFixAt,
    }));
  }, []);

  return {
    ...state,
    warm,
    cool,
    start,
    startAwaitingFix,
    startAnyway,
    stop,
    pause,
    resume,
    getPoints,
    getRejectedFixCount,
    appendPoints,
  };
}

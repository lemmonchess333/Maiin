/**
 * Run25 call 2: a GPS run's clock waits for the first good fix. Through the
 * real Run page with the real GPS hook, run timer and session player, and
 * only the location source, the device and the screens around them faked:
 *
 *  1. Start with no fix: "Finding GPS", no clock, until a fix within 20 m
 *     arrives; the clock counts from that fix.
 *  2. Start with a good fix in hand from the run screen's watch: the clock
 *     starts at the tap, and no waiting screen shows.
 *  3. Start now: the clock starts at the tap, and distance counts from
 *     the first fix the reading gate passes.
 *  4. A 40 m fix does not start the clock; a later 18 m one does.
 *  5. The session player's first step, the saved run's start, Apple
 *     Health's start, the trace's first point (where the first
 *     kilometre's split starts) and the Watch's first snapshot are all
 *     the clock's start.
 *  6. A treadmill run never shows "Finding GPS".
 *  7. Location refused keeps the screen it had: its own words and Track
 *     without GPS, and no Start now.
 *  8. Auto-pause comes into play with the clock: the phone's motion
 *     sensors run from the tap (so Motion & Fitness is asked for while GPS
 *     is found), but a stop they saw then pauses nothing, and a walk to
 *     the start line then does not hold the clock running.
 *
 * Start counts 3-2-1 first (Run27 (1)), and the rows above skip it with a
 * tap at the instant of Start, as a runner can: the clock's start is Go.
 * The countdown's own rows are at the end.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { restoreRealTimers } from "@/test/fakeTimers";
import Run from "../Run";
import { readStoredRun } from "@/lib/runResumeStorage";
import { DEFAULT_CONFIG } from "@/components/run/runConfigDefaults";
import type { GPSPoint, Split } from "@/lib/gps";
import type { RunSessionIdentity } from "@/lib/runSessionIdentity";

const UID = "gps-start-test";
const T0 = Date.parse("2026-10-04T08:00:00Z");

interface FakeWatch {
  purpose: string | undefined;
  onFix: PositionCallback;
  onError: PositionErrorCallback;
  cleared: boolean;
}

const h = vi.hoisted(() => ({
  watches: [] as FakeWatch[],
  permission: "granted" as PermissionState,
  spoken: [] as string[],
  toasts: [] as string[],
  /** The Watch companion on, and what the phone sends it. */
  watchOn: false,
  published: [] as unknown[],
  /** The phone's motion sensors' reading, and each session they ran for. */
  motion: null as import("@/lib/runAutoPause").MotionReading | null,
  motionSessions: [] as (string | null)[],
  /** The map on screen, and who it tells that its basemap can't load. */
  map: null as { tell?: (unavailable: boolean) => void } | null,
}));

vi.mock("@/lib/locationSource", () => ({
  getLocationSource: () => ({
    getCurrent: () => {},
    watch: (
      _options: PositionOptions,
      onFix: PositionCallback,
      onError: PositionErrorCallback,
      purpose?: string
    ) => {
      const watch: FakeWatch = { purpose, onFix, onError, cleared: false };
      h.watches.push(watch);
      return {
        clear: () => {
          watch.cleared = true;
        },
      };
    },
  }),
}));
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    user: { uid: UID },
    profile: { uid: UID, runMode: "freeform", coachVoice: "phone" },
  }),
  useUidForStorageKey: () => UID,
  useUid: () => UID,
}));
vi.mock("@/lib/firebase", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/firebase")>()),
  auth: { currentUser: { uid: "gps-start-test" } },
}));
vi.mock("@/lib/toast", () => ({
  toast: Object.assign((line: string) => h.toasts.push(line), {
    success: () => {},
    error: () => {},
  }),
}));
vi.mock("@/lib/connectedTrainingRelease", () => ({
  CONNECTED_TRAINING_RELEASED: true,
}));
vi.mock("@/hooks/useConnectedTrainingPrefs", () => ({
  useConnectedTrainingPrefs: () => ({
    prefs: { useWatchForRuns: h.watchOn, saveWorkoutsToHealth: false },
    loading: false,
    failed: false,
    update: vi.fn(),
    retry: vi.fn(),
  }),
}));
vi.mock("@/hooks/useWatchRunSwitch", () => ({ useWatchRunSwitch: () => {} }));
vi.mock("@/lib/watchRunBridge", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/watchRunBridge")>()),
  publishWatchRunSnapshot: vi.fn(async (snapshot: unknown) => {
    h.published.push(snapshot);
    return true;
  }),
  acknowledgeWatchRunCommand: vi.fn(async () => true),
  subscribeWatchRunCommands: vi.fn(async () => () => {}),
  getWatchRunStatus: vi.fn(async () => ({
    available: true,
    paired: true,
    installed: true,
    reachable: true,
    enabled: true,
  })),
  clearWatchRunSession: vi.fn(async () => {}),
}));
vi.mock("@/features/program/useProgram", () => ({
  useProgram: () => ({ programState: null, loading: false }),
}));
vi.mock("@/hooks/useDistanceUnit", () => ({ useDistanceUnit: () => "km" }));
vi.mock("@/lib/weather", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/weather")>()),
  getCurrentWeather: vi.fn(async () => null),
}));
vi.mock("@/components/run/ShoeSelector", () => ({ default: () => null }));
vi.mock("@/components/run/RouteSetupSection", () => ({ default: () => null }));
vi.mock("@/hooks/useLastRunType", () => ({ useLastRunType: () => null }));
vi.mock("@/hooks/useRunMotion", () => ({
  useRunMotion: (sessionId: string | null) => {
    h.motionSessions.push(sessionId);
    return sessionId ? h.motion : null;
  },
}));
vi.mock("@/hooks/useWakeLock", () => ({
  useWakeLock: () => ({ request: vi.fn(), release: vi.fn() }),
}));
vi.mock("@/hooks/useHeartRate", () => ({
  useHeartRate: () => ({ bpm: null }),
}));
vi.mock("@/hooks/useAudioCues", () => ({
  useAudioCues: () => ({
    prime: () => {},
    speak: (line: string) => h.spoken.push(line),
    checkDistanceCue: () => {},
    checkTimeCue: () => {},
    checkPaceAlert: () => {},
    checkEasyCeiling: () => {},
    checkHalfway: () => {},
    checkFinal500: () => {},
  }),
}));
vi.mock("@/components/run/RunMapLazy", () => ({
  default: ({
    onTilesUnavailable,
  }: {
    onTilesUnavailable?: (unavailable: boolean) => void;
  }) => {
    h.map = { tell: onTilesUnavailable };
    return null;
  },
}));
vi.mock("@/components/run/RunTilePicker", () => ({
  default: ({
    onPickType,
    onMoreOptions,
    gpsSignal,
  }: {
    onPickType: (type: string) => void;
    onMoreOptions: () => void;
    gpsSignal?: import("react").ReactNode;
  }) => (
    <>
      {gpsSignal}
      <button onClick={() => onPickType("easy")}>Easy run</button>
      <button onClick={onMoreOptions}>More options</button>
    </>
  ),
}));
vi.mock("@/components/run/RunLaunchCard", () => ({
  default: ({
    onStart,
    gpsSignal,
  }: {
    onStart: () => void;
    gpsSignal?: import("react").ReactNode;
  }) => (
    <>
      {gpsSignal}
      <button onClick={onStart}>Start run</button>
    </>
  ),
}));
// The full setup, at its "On a treadmill" switch (Pgm8).
vi.mock("@/components/run/RunSetupModal", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/components/run/RunSetupModal")>()),
  default: ({ onStart }: { onStart: (config: unknown) => void }) => (
    <button onClick={() => onStart({ ...DEFAULT_CONFIG, place: "treadmill" })}>
      Start on the treadmill
    </button>
  ),
}));
vi.mock("@/components/run/IntervalStepShell", () => ({
  default: ({ player }: { player: { state: { index: number } } }) => (
    <p data-testid="step">{player.state.index}</p>
  ),
}));
vi.mock("@/components/run/RunBottomSheet", () => ({
  default: ({
    elapsed,
    formatTime,
    onStop,
    intervalDisplay,
  }: {
    elapsed: number;
    formatTime: (seconds: number) => string;
    onStop: () => void;
    intervalDisplay?: import("react").ReactNode;
  }) => (
    <>
      {intervalDisplay}
      <p data-testid="clock">{formatTime(elapsed)}</p>
      <button onClick={onStop}>Finish</button>
    </>
  ),
}));

/** Metres in one degree of latitude, by gps.ts's haversine. */
const M_PER_DEG = (6371000 * Math.PI) / 180;

/** A fix `metresNorth` along a meridian, taken at `takenAt`. */
function fix(
  metresNorth: number,
  accuracy: number,
  takenAt: number,
  speed: number | null = null
): GeolocationPosition {
  return {
    coords: {
      latitude: 51.5 + metresNorth / M_PER_DEG,
      longitude: -0.12,
      accuracy,
      altitude: null,
      altitudeAccuracy: null,
      heading: null,
      speed,
    },
    timestamp: takenAt,
  } as GeolocationPosition;
}

/** A fix reaching every watch still on, as the phone's GPS would. */
function deliver(position: GeolocationPosition) {
  act(() => {
    for (const w of h.watches) if (!w.cleared) w.onFix(position);
  });
}

/** Move the clock on, letting each second's timer tick land. */
function wait(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

interface Finish {
  identity: RunSessionIdentity;
  recordingStartedAt: number | null;
  points: GPSPoint[];
  splits: Split[];
  elapsed: number;
  distance: number;
}

/** Stands in for the finish screen: shows what the run handed it. */
function Summary() {
  return (
    <output data-testid="finish">{JSON.stringify(useLocation().state)}</output>
  );
}

function open(url = "/run") {
  render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/run" element={<Run />} />
        <Route path="/run-summary" element={<Summary />} />
      </Routes>
    </MemoryRouter>
  );
}

async function tap(name: string | RegExp) {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });
}

function finish(): Finish {
  fireEvent.click(screen.getByRole("button", { name: "Finish" }));
  return JSON.parse(screen.getByTestId("finish").textContent ?? "null");
}

const clock = () => screen.queryByTestId("clock")?.textContent ?? null;
const storedStart = () => readStoredRun(UID, Date.now())?.recordingStartedAt;

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({
    toFake: [
      "setTimeout",
      "clearTimeout",
      "setInterval",
      "clearInterval",
      "Date",
    ],
  });
  vi.setSystemTime(T0);
  h.watches.length = 0;
  h.permission = "granted";
  h.spoken.length = 0;
  h.toasts.length = 0;
  h.watchOn = false;
  h.map = null;
  h.published.length = 0;
  h.motion = null;
  h.motionSessions.length = 0;
  Object.defineProperty(navigator, "geolocation", {
    value: {},
    configurable: true,
  });
  Object.defineProperty(navigator, "permissions", {
    value: {
      query: async () => ({
        state: h.permission,
        addEventListener: () => {},
        removeEventListener: () => {},
      }),
    },
    configurable: true,
  });
});
afterEach(async () => {
  await restoreRealTimers();
  cleanup();
  localStorage.clear();
});

/* The run-walk case walks five minutes of the real page, a render for
   every second's tick and every fix: seconds of work on a loaded CI
   runner, past the default five. */
describe(
  "a GPS run's clock waits for the first good fix",
  { timeout: 30_000 },
  () => {
    it("(1) reads nothing until a 15 m fix arrives, then counts from that fix", async () => {
      open();
      // Let the permission read land, as the page's first render does.
      await act(async () => {});
      await tap("Easy run");
      await tap("Start now");
      expect(screen.getByText("Finding GPS")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Start now" })).toBeVisible();
      wait(8000);
      expect(clock()).toBeNull();
      expect(storedStart()).toBeUndefined();

      vi.setSystemTime(T0 + 8400);
      deliver(fix(0, 15, T0 + 8000));
      expect(screen.queryByText("Finding GPS")).toBeNull();
      expect(clock()).toBe("0:00");
      expect(h.spoken).toContain("Go.");
      // Ten of the screen's seconds on: ten seconds of running, counted from
      // the fix (Apple Health's start, below, is its time), not from the tap
      // of Start or the end of a 3-2-1.
      wait(10_000);
      expect(clock()).toBe("0:10");
      expect(storedStart()).toBe(T0 + 8000);
    });

    it("(2) starts at Go when a good fix is already in hand, with no waiting screen", async () => {
      open();
      await act(async () => {});
      // The run screen watches location before Start, never asking.
      expect(h.watches.map((w) => w.purpose)).toEqual(["warm"]);
      deliver(fix(0, 8, T0));
      expect(screen.getByRole("status")).toHaveTextContent("GPS ready");
      wait(3000);
      await tap("Easy run");
      await tap("Start now");
      expect(screen.queryByText("Finding GPS")).toBeNull();
      expect(clock()).toBe("0:00");
      // The run's own watch has taken over.
      expect(h.watches.map((w) => [w.purpose, w.cleared])).toEqual([
        ["warm", true],
        [undefined, false],
      ]);
      wait(5000);
      expect(clock()).toBe("0:05");
      expect(storedStart()).toBe(T0 + 3000);
    });

    it("(3) Start now starts the clock at the tap, and distance from the first fix the gate passes", async () => {
      open();
      await act(async () => {});
      await tap("Easy run");
      await tap("Start now");
      wait(5000);
      await tap("Start now");
      expect(screen.queryByText("Finding GPS")).toBeNull();
      expect(clock()).toBe("0:00");
      wait(2000);
      // Too rough for the trace to measure from: it moves no distance.
      deliver(fix(0, 200, T0 + 7000));
      wait(2000);
      // The first fix the reading gate passes (150 m with no point before).
      deliver(fix(30, 60, T0 + 9000, 4));
      for (let k = 1; k <= 20; k++) {
        wait(2000);
        deliver(fix(30 + 8 * k, 10, T0 + 9000 + 2000 * k, 4));
      }
      expect(clock()).toBe("0:44");
      const run = finish();
      expect(run.recordingStartedAt).toBe(T0 + 5000);
      expect(run.identity.startedAt).toBe(T0 + 5000);
      expect(run.points[0]).toMatchObject({
        timestamp: T0 + 9000,
        accuracy: 60,
      });
      // 160 m run after that fix, read through the smoothing; nothing from
      // the rough fix before it.
      expect(run.distance).toBeGreaterThan(120);
      expect(run.distance).toBeLessThan(200);
    });

    it("(4) a 40 m fix does not start the clock; a later 18 m one does", async () => {
      open();
      await act(async () => {});
      await tap("Easy run");
      await tap("Start now");
      wait(3000);
      deliver(fix(0, 40, T0 + 3000));
      wait(3000);
      expect(screen.getByText("Finding GPS")).toBeInTheDocument();
      expect(clock()).toBeNull();
      deliver(fix(2, 18, T0 + 6000));
      expect(clock()).toBe("0:00");
      expect(storedStart()).toBe(T0 + 6000);
    });

    it("says Precise Location looks off when 15 s bring only a fix kilometres wide, and what the finish lost", async () => {
      open();
      await act(async () => {});
      await tap("Easy run");
      await tap("Start now");
      deliver(fix(0, 5000, T0));
      wait(14_000);
      expect(screen.getByText("Finding GPS")).toBeInTheDocument();
      wait(1000);
      // The browser's words here: the phone's are FindingGps.test.tsx's.
      expect(screen.getByText("Only a rough location")).toBeInTheDocument();
      expect(screen.queryByText(/Stand in the open/)).toBeNull();
      await tap("Start now");
      wait(60_000);
      const run = finish();
      expect(run.points).toEqual([]);
      expect(run.elapsed).toBe(60);
      expect(h.toasts).toEqual([
        "Your phone gave only a rough location. Your time is saved, with no route or distance.",
      ]);
    });

    it("writes the backup as a fix arrives when the phone holds the page's timer back", async () => {
      open();
      await act(async () => {});
      deliver(fix(0, 8, T0));
      await tap("Easy run");
      await tap("Start now");
      for (let k = 1; k <= 3; k++) {
        wait(1000);
        deliver(fix(4 * k, 5, T0 + 1000 * k, 4));
      }
      wait(2000);
      const before = readStoredRun(UID, Date.now())!;
      // The phone is locked: the clock moves on and no timer fires, but the
      // fixes still come.
      vi.setSystemTime(T0 + 9000);
      deliver(fix(36, 5, T0 + 9000, 4));
      expect(readStoredRun(UID, Date.now())!.lastWriteAt).toBe(
        before.lastWriteAt
      );
      vi.setSystemTime(T0 + 20_000);
      deliver(fix(80, 5, T0 + 20_000, 4));
      const after = readStoredRun(UID, Date.now())!;
      expect(after.lastWriteAt).toBe(T0 + 20_000);
      expect(after.points.at(-1)!.timestamp).toBe(T0 + 20_000);
    });

    it("says GPS is lost once and found once, however long it is gone", async () => {
      open();
      await act(async () => {});
      deliver(fix(0, 8, T0));
      await tap("Easy run");
      await tap("Start now");
      const spoken: string[] = [];
      const listen = () => {
        const now = screen
          .getAllByRole("status")
          .map((region) => region.textContent)
          .filter((words) => words?.includes("GPS signal"))
          .join(" ");
        if (now !== (spoken.at(-1) ?? "")) spoken.push(now);
      };
      const run = (seconds: number, withFixes: boolean) => {
        for (let s = 0; s < seconds; s++) {
          wait(1000);
          if (withFixes)
            deliver(fix(((Date.now() - T0) / 1000) * 3, 8, Date.now()));
          listen();
        }
      };
      run(5, true);
      expect(spoken).toEqual([]);
      run(20, false);
      expect(screen.getByText(/GPS recovering/)).toHaveTextContent(
        "GPS recovering · last fix 20 s ago"
      );
      expect(spoken).toEqual(["GPS signal lost"]);
      run(3, true);
      expect(screen.queryByText(/GPS recovering/)).toBeNull();
      expect(spoken).toEqual(["GPS signal lost", "GPS signal found"]);
    });

    it("keeps the GPS chip, the banners and the missing map's note in one stack, so none covers another", async () => {
      open();
      await act(async () => {});
      await tap("Easy run");
      await tap("Start now");
      deliver(fix(0, 40, T0));
      // Nothing is over the map while GPS is found: its own note will do.
      expect(h.map).toEqual({ tell: undefined });
      deliver(fix(0, 8, T0));
      act(() => h.map?.tell?.(true));
      for (let s = 1; s <= 75; s++) {
        wait(1000);
        deliver(fix(s * 3, 8, Date.now()));
      }
      for (let s = 0; s < 10; s++) wait(1000);
      const lost = screen.getByText(/GPS recovering/);
      const note = screen.getByText("Map unavailable");
      const stack = note.parentElement!;
      const placeOf = (el: HTMLElement) =>
        [...stack.children].findIndex((child) => child.contains(el));
      const chip = screen.getByText("GPS");
      const back = screen.getByRole("img", { name: /to start/ });
      expect(stack).toHaveClass("flex-col");
      // The chip and the way back share a row that wraps.
      expect(placeOf(chip)).toBe(0);
      expect(placeOf(back)).toBe(0);
      expect(stack.children[0]).toHaveClass("flex-wrap");
      // The chip is as wide as its words, not as its share of the row.
      expect(stack.children[0].children[0]).toHaveClass("flex");
      expect(placeOf(lost)).toBeGreaterThan(0);
      expect(placeOf(note)).toBe(stack.children.length - 1);
      act(() => h.map?.tell?.(false));
      expect(screen.queryByText("Map unavailable")).toBeNull();
    });

    it("(5) the session's first step, the saved run's start and the first split all start with the clock", async () => {
      // Run-walk 1: a five-minute walk, then the first run.
      open("/run?template=run_walk_1");
      await act(async () => {});
      await tap("Start run");
      await tap("Start now");
      expect(screen.getByText("Finding GPS")).toBeInTheDocument();
      wait(4000);
      const fixAt = T0 + 4000;
      deliver(fix(0, 12, fixAt, 4));
      expect(screen.getByTestId("step")).toHaveTextContent("0");
      // 4 m/s, a fix every 2 s: past the first kilometre by 260 s.
      for (let k = 1; k <= 149; k++) {
        wait(2000);
        deliver(fix(8 * k, 5, fixAt + 2000 * k, 4));
      }
      // 298 s after the fix: still the walk.
      expect(clock()).toBe("4:58");
      expect(screen.getByTestId("step")).toHaveTextContent("0");
      wait(3000);
      // 301 s: the walk's 300 s are done, counted from the fix.
      expect(clock()).toBe("5:01");
      expect(screen.getByTestId("step")).toHaveTextContent("1");

      const run = finish();
      // One instant: the fix, the clock, Apple Health's start, the saved
      // run's start and its day, and the trace's first point.
      expect(run.points[0].timestamp).toBe(fixAt);
      expect(run.recordingStartedAt).toBe(fixAt);
      expect(run.identity.startedAt).toBe(fixAt);
      expect(run.elapsed).toBe(301);
      // The first kilometre, from that point: 1000 m at 4 m/s is 250 s,
      // read through the smoothing's first few fixes.
      expect(run.splits[0].time).toBeGreaterThan(245);
      expect(run.splits[0].time).toBeLessThan(256);
    });

    it("(5) the Watch's first snapshot and its first step start with the clock", async () => {
      h.watchOn = true;
      open("/run?template=run_walk_1");
      await act(async () => {});
      await tap("Start run");
      await tap("Start now");
      wait(4000);
      // Nothing goes to the wrist while GPS is being found.
      expect(h.published).toEqual([]);
      const fixAt = T0 + 4000;
      vi.setSystemTime(fixAt + 300);
      deliver(fix(0, 12, fixAt, 4));
      // In the instant the page saw the fix: the clock at 0, and the walk
      // with all of its 300 s to go (the step follows the phase by one
      // render, as at any start).
      expect(h.published.length).toBeGreaterThan(0);
      for (const sent of h.published)
        expect(sent).toMatchObject({
          phase: "running",
          elapsedSeconds: 0,
          recordedAtMs: fixAt + 300,
        });
      expect(h.published.at(-1)).toMatchObject({
        step: { index: 0, remainingSeconds: 300 },
      });
      for (let k = 1; k <= 5; k++) {
        wait(2000);
        deliver(fix(8 * k, 5, fixAt + 2000 * k, 4));
      }
      expect(clock()).toBe("0:10");
      // Every second's snapshot sends the run's clock and the walk's time
      // left from the one start: they add up to the walk's 300 s, and the
      // clock is the seconds since the fix (a beat sends the figures the
      // page last drew, at most a second or two behind under the test's
      // batched clock).
      const later = h.published.filter(
        (sent) => (sent as { elapsedSeconds: number }).elapsedSeconds > 0
      ) as {
        elapsedSeconds: number;
        recordedAtMs: number;
        step: { remainingSeconds: number };
      }[];
      expect(later.length).toBeGreaterThanOrEqual(5);
      for (const sent of later) {
        expect(sent.elapsedSeconds + sent.step.remainingSeconds).toBe(300);
        const sinceFix = (sent.recordedAtMs - fixAt) / 1000;
        expect(sinceFix - sent.elapsedSeconds).toBeGreaterThanOrEqual(0);
        expect(sinceFix - sent.elapsedSeconds).toBeLessThan(2.5);
      }
    });

    it("(6) a treadmill run never shows Finding GPS, and its clock starts at Go", async () => {
      open();
      await act(async () => {});
      await tap("More options");
      await tap("Start on the treadmill");
      await tap("Start now");
      expect(screen.queryByText("Finding GPS")).toBeNull();
      expect(screen.queryByRole("button", { name: "Start now" })).toBeNull();
      expect(screen.getByLabelText("Elapsed time")).toBeInTheDocument();
      expect(storedStart()).toBe(T0);
      wait(20_000);
      expect(screen.queryByText("Finding GPS")).toBeNull();
    });

    it("(7) location refused keeps its own words and Track without GPS, and offers no Start now", async () => {
      h.permission = "denied";
      open();
      await act(async () => {});
      // Never watched before Start: a warm-up is never the ask.
      expect(h.watches).toEqual([]);
      await tap("Easy run");
      await tap("Start now");
      act(() =>
        h.watches[0].onError({
          code: 1,
          message: "User denied Geolocation",
        } as GeolocationPositionError)
      );
      expect(
        screen.getByText("Location is off for Tropos")
      ).toBeInTheDocument();
      expect(screen.queryByText("Finding GPS")).toBeNull();
      expect(screen.queryByRole("button", { name: "Start now" })).toBeNull();
      expect(
        screen.getByRole("button", { name: /^Track without GPS/ })
      ).toBeInTheDocument();
      wait(30_000);
      expect(clock()).toBeNull();
      expect(storedStart()).toBeUndefined();
    });
    it("(8) auto-pause comes into play with the clock: a stop seen while finding GPS pauses nothing", async () => {
      // The phone at rest beside the runner while GPS is found: the
      // pedometer's pause and the classifier's stationary, at T0 + 0.5 s.
      h.motion = {
        available: true,
        steps: 0,
        stepAt: null,
        stepEvent: { at: T0 + 500, moving: false },
        risesSincePause: 0,
        activity: { at: T0 + 500, kind: "stationary" },
      };
      open();
      await act(async () => {});
      await tap("Easy run");
      // The sensors run from the tap, through the countdown, so Motion &
      // Fitness is asked for now (Run27 call 2).
      expect(h.motionSessions.at(-1)).toEqual(expect.any(String));
      await tap("Start now");
      wait(20_000);
      expect(clock()).toBeNull();
      const fixAt = T0 + 20_000;
      deliver(fix(0, 10, fixAt));
      expect(clock()).toBe("0:00");
      // Standing, no GPS speed: the only stop evidence is from before the
      // clock, which is not a stop. The clock runs.
      for (let k = 1; k <= 10; k++) {
        wait(1000);
        deliver(fix(0, 10, fixAt + 1000 * k));
      }
      expect(clock()).toBe("0:10");

      // The control: the same phone at rest after the clock started stops
      // it 2 s later (MOTION_STOP_WINDOW_MS).
      h.motion = {
        ...h.motion,
        stepEvent: { at: Date.now(), moving: false },
        activity: { at: Date.now(), kind: "stationary" },
      };
      for (let k = 11; k <= 16; k++) {
        wait(1000);
        deliver(fix(0, 10, fixAt + 1000 * k));
      }
      const held = clock();
      expect(held === "0:12" || held === "0:13").toBe(true);
      wait(5000);
      expect(clock()).toBe(held);
    });

    it("(8) a walk to the start line while finding GPS does not hold the clock running", async () => {
      // Walking while GPS is found: the pedometer's resume, steps up to a
      // second before the fix, and the classifier's walking.
      h.motion = {
        available: true,
        steps: 120,
        stepAt: T0 + 19_000,
        stepEvent: { at: T0 + 500, moving: true },
        risesSincePause: 0,
        activity: { at: T0 + 500, kind: "walking" },
      };
      open();
      await act(async () => {});
      await tap("Easy run");
      await tap("Start now");
      wait(20_000);
      const fixAt = T0 + 20_000;
      deliver(fix(0, 5, fixAt, 0));
      expect(clock()).toBe("0:00");
      // Then standing at the line, GPS reading 0 m/s and the sensors saying
      // nothing new: GPS alone stops the clock after its 5 s, as the walk
      // before the clock is not the run's evidence.
      for (let k = 1; k <= 10; k++) {
        wait(1000);
        deliver(fix(0, 5, fixAt + 1000 * k, 0));
      }
      const held = clock();
      expect(held === "0:05" || held === "0:06").toBe(true);
      wait(5000);
      expect(clock()).toBe(held);
    });
  }
);

/* Run27 (1): Start counts 3-2-1, and a tap skips it. At Go a GPS run's clock
   starts with a fix within 20 m in hand (gpsStart.ts), or "Finding GPS"
   carries on as above; a run with no GPS starts its clock. */
describe("the countdown before the clock (Run27 (1))", () => {
  const countdown = () =>
    // Not by its name: Finding GPS has a "Start now" of its own.
    screen.queryByText("Tap to start now")?.closest("button")?.textContent ??
    null;

  it("counts 3, 2, 1 with nothing running, and the clock starts at Go from 0:00", async () => {
    open();
    await act(async () => {});
    deliver(fix(0, 8, T0));
    wait(1000);
    await tap("Easy run");
    expect(countdown()).toContain("3");
    expect(clock()).toBeNull();
    expect(screen.queryByText("Finding GPS")).toBeNull();
    wait(1000);
    expect(countdown()).toContain("2");
    wait(1000);
    expect(countdown()).toContain("1");
    // Nothing has started: no clock, no start stored, nothing said.
    expect(clock()).toBeNull();
    expect(storedStart()).toBeUndefined();
    expect(h.spoken).toEqual([]);
    wait(1000);
    // Go, three seconds after the tap.
    expect(countdown()).toBeNull();
    expect(clock()).toBe("0:00");
    expect(storedStart()).toBe(T0 + 4000);
    // The cue engine has no countdown, so the voice says Go only.
    expect(h.spoken).toEqual(["Go."]);
    wait(5000);
    expect(clock()).toBe("0:05");
  });

  it("a tap on the countdown skips the rest of it", async () => {
    open();
    await act(async () => {});
    deliver(fix(0, 8, T0));
    await tap("Easy run");
    wait(1000);
    expect(countdown()).toContain("2");
    await tap("Start now");
    expect(countdown()).toBeNull();
    expect(clock()).toBe("0:00");
    expect(storedStart()).toBe(T0 + 1000);
    // The second it would have ended on starts nothing again.
    wait(3000);
    expect(clock()).toBe("0:03");
    expect(storedStart()).toBe(T0 + 1000);
    expect(h.spoken).toEqual(["Go."]);
  });

  it("starts at Go on a good fix the screen's watch found during the countdown", async () => {
    open();
    await act(async () => {});
    // No fix yet at Start: the watch goes on through the countdown.
    await tap("Easy run");
    expect(h.watches.map((w) => [w.purpose, w.cleared])).toEqual([
      ["warm", false],
    ]);
    wait(1500);
    deliver(fix(0, 12, T0 + 1500));
    wait(1500);
    // Go at T0 + 3 s with that fix in hand: no Finding GPS.
    expect(screen.queryByText("Finding GPS")).toBeNull();
    expect(clock()).toBe("0:00");
    expect(storedStart()).toBe(T0 + 3000);
    // The run's own watch takes over at Go.
    expect(h.watches.map((w) => [w.purpose, w.cleared])).toEqual([
      ["warm", true],
      [undefined, false],
    ]);
    const run = finish();
    expect(run.points[0]).toMatchObject({ timestamp: T0 + 3000, accuracy: 12 });
  });

  it("with no good fix by Go, Finding GPS carries on, and the clock waits for one", async () => {
    open();
    await act(async () => {});
    deliver(fix(0, 40, T0));
    await tap("Easy run");
    // A 40 m fix is not good enough, but the countdown runs first all the
    // same: "Finding GPS" comes after Go, not instead of the 3-2-1.
    wait(2900);
    expect(countdown()).toContain("1");
    expect(screen.queryByText("Finding GPS")).toBeNull();
    wait(100);
    expect(countdown()).toBeNull();
    expect(screen.getByText("Finding GPS")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Start now" })).toBeVisible();
    expect(clock()).toBeNull();
    expect(storedStart()).toBeUndefined();
    expect(h.spoken).toEqual([]);
    wait(2000);
    deliver(fix(0, 15, T0 + 5000));
    expect(clock()).toBe("0:00");
    expect(storedStart()).toBe(T0 + 5000);
    expect(h.spoken).toEqual(["Go."]);
  });

  it("a treadmill run counts down too, then starts", async () => {
    open();
    await act(async () => {});
    await tap("More options");
    await tap("Start on the treadmill");
    expect(countdown()).toContain("3");
    expect(screen.queryByLabelText("Elapsed time")).toBeNull();
    wait(2000);
    expect(screen.queryByLabelText("Elapsed time")).toBeNull();
    expect(storedStart()).toBeUndefined();
    wait(1000);
    expect(countdown()).toBeNull();
    expect(screen.queryByText("Finding GPS")).toBeNull();
    expect(screen.getByLabelText("Elapsed time")).toBeInTheDocument();
    expect(storedStart()).toBe(T0 + 3000);
    expect(h.spoken).toEqual(["Go."]);
  });
});

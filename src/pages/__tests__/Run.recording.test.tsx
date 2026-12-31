/**
 * The live run's two clocks — the timer and the GPS trace — stopping and
 * starting together, through the real Run page with device I/O stubbed.
 *
 * The trace is held (useGPS `pause`) whenever the timer is stopped, so a
 * pause records no drift and stamps the next point with the time held;
 * that is what lets splits and best efforts count moving time, as the
 * run's duration does. These pin the page's half of that: which phases
 * hold, what a restored run backdates its hold to, and that a manual pause
 * over an auto-pause does not stop the timer a second time.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { restoreRealTimers } from "@/test/fakeTimers";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { useState } from "react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import Run from "../Run";
import {
  writeStoredRun,
  readStoredRun,
  runResumeKey,
  RUN_RESUME_SCHEMA_VERSION,
  type StoredRun,
} from "@/lib/runResumeStorage";
import { freeformPlanMetadata } from "@/lib/runPlanMetadata";
import {
  segmentsFromRunWalk,
  segmentsFromIntervals,
  segmentsFromTimeTrial,
  type SessionSegment,
} from "@/lib/runSegments";
import { sessionPlayerSignature } from "@/lib/sessionPlayerCheckpoint";
import { requiresManualDistance } from "@/lib/runGuards";
import { coachedRunOf } from "@/lib/coachedRun";
import { RUN_TEMPLATES } from "@/lib/workoutTemplates";
import { totalDistance, type GPSPoint } from "@/lib/gps";

const h = vi.hoisted(() => ({
  gps: {
    points: [] as GPSPoint[],
    currentPoint: null as GPSPoint | null,
    distance: 0,
    error: null as string | null,
    permissionState: "granted" as PermissionState,
  },
  gpsCalls: [] as string[],
  warms: 0,
  cools: 0,
  pauseSince: [] as (number | undefined)[],
  /** `elapsed` is the second last drawn; `clock`, when set, is the clock
   *  as it stands, which a locked screen leaves ahead of it. */
  timer: { isRunning: false, elapsed: 600, clock: null as number | null },
  /** Draws the page again, as the real timer's own state does. */
  redraw: () => {},
  unit: "mi" as "km" | "mi",
  timerPause: vi.fn(),
  timerResume: vi.fn(),
  timerStart: vi.fn(),
  /** The phone's motion sensors' reading; null is the web's none. */
  motion: null as import("@/lib/runAutoPause").MotionReading | null,
  motionSessions: [] as (string | null)[],
  distanceCue: vi.fn(),
  timeCue: vi.fn(),
  coachedRun: vi.fn(),
  speak: vi.fn(),
  hr: { bpm: null as number | null, maxHr: 0, maxHrSource: "unknown" },
  /** The runner's benchmark, which gives a session its pace band. */
  runFitness: undefined as import("@/lib/runPaces").RunFitnessInput | undefined,
  easyHeartRate: vi.fn(),
  easyCeiling: vi.fn(),
}));

/* Stable across renders, as the real hook's useCallbacks are: the page's
   hold effect lists them as dependencies. */
const gpsControls = {
  warm: () => {
    h.warms += 1;
  },
  cool: () => {
    h.cools += 1;
  },
  startAnyway: () => h.gpsCalls.push("startAnyway"),
  start: () => h.gpsCalls.push("start"),
  // No fix in hand at Start, as the real hook says with none from the
  // warm watch: the run waits on "Finding GPS" (Run25 call 2).
  startAwaitingFix: () => {
    h.gpsCalls.push("start");
    return false;
  },
  stop: () => h.gpsCalls.push("stop"),
  pause: (since?: number) => {
    h.gpsCalls.push("pause");
    h.pauseSince.push(since);
  },
  resume: () => h.gpsCalls.push("resume"),
  getPoints: () => h.gps.points,
  getRejectedFixCount: () => 0,
  appendPoints: () => h.gpsCalls.push("appendPoints"),
};

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    profile: {
      uid: "recording-test",
      runMode: "freeform",
      coachVoice: "phone",
      ...(h.runFitness ? { runFitness: h.runFitness } : {}),
    },
  }),
  // The first-run hint's seen flags, and its run count (read only while
  // the hint is owed, which it never is here: no walk has been seen).
  useUidForStorageKey: () => "recording-test",
  useUid: () => "recording-test",
}));
vi.mock("@/features/program/useProgram", () => ({
  useProgram: () => ({ programState: null, loading: false }),
}));
vi.mock("@/hooks/useDistanceUnit", () => ({ useDistanceUnit: () => h.unit }));
vi.mock("@/lib/weather", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/weather")>()),
  getCurrentWeather: vi.fn(async () => null),
}));
vi.mock("@/components/run/ShoeSelector", () => ({ default: () => null }));
// Route storage/privacy I/O is unrelated to these setup and coaching flows.
vi.mock("@/components/run/RouteSetupSection", () => ({ default: () => null }));
vi.mock("@/hooks/useLastRunType", () => ({ useLastRunType: () => null }));
vi.mock("@/hooks/useGPS", () => ({
  useGPS: () => ({
    ...h.gps,
    isTracking: true,
    error: h.gps.error,
    gpsAccuracy: 5,
    permissionState: h.gps.permissionState,
    signalQuality: "strong",
    lastFixAt: null,
    ...gpsControls,
  }),
}));
vi.mock("@/hooks/useRunTimer", () => ({
  useRunTimer: () => {
    const [, draw] = useState(0);
    h.redraw = () => draw((n) => n + 1);
    return {
      elapsed: h.timer.elapsed,
      isRunning: h.timer.isRunning,
      start: h.timerStart,
      pause: h.timerPause,
      resume: h.timerResume,
      reset: () => {},
      rehydrate: ({ isRunning }: { isRunning: boolean }) => {
        h.timer.isRunning = isRunning;
      },
      recalcNow: () => {},
      formatTime: () => "10:00",
      getAccumulatedSeconds: () => h.timer.clock ?? h.timer.elapsed,
    };
  },
}));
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
  useHeartRate: () => h.hr,
}));
vi.mock("@/hooks/useAudioCues", () => ({
  useAudioCues: () => ({
    prime: () => {},
    speak: h.speak,
    checkDistanceCue: h.distanceCue,
    checkTimeCue: h.timeCue,
    checkCoachedRun: h.coachedRun,
    checkPaceAlert: () => {},
    checkEasyCeiling: h.easyCeiling,
    checkEasyHeartRate: h.easyHeartRate,
    checkHalfway: () => {},
    checkFinal500: () => {},
  }),
}));
vi.mock("@/components/run/RunMapLazy", () => ({ default: () => null }));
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
vi.mock("@/components/run/RunBottomSheet", () => ({
  default: ({
    onPause,
    onResume,
    onLock,
    onStop,
    onLap,
    onDiscard,
    onLoweredChange,
    intervalDisplay,
    isPaused,
  }: {
    onPause: () => void;
    onResume: () => void;
    onLock: () => void;
    onStop: () => void;
    onLap?: () => void;
    onDiscard: () => void;
    onLoweredChange?: (lowered: boolean) => void;
    intervalDisplay?: import("react").ReactNode;
    isPaused: boolean;
  }) => (
    <>
      {intervalDisplay}
      {isPaused ? (
        <button onClick={onResume}>Carry on</button>
      ) : (
        <button onClick={onPause}>Pause</button>
      )}
      <button onClick={onLock}>Lock</button>
      {onLap && <button onClick={onLap}>Lap</button>}
      <button onClick={onStop}>Finish</button>
      <button onClick={onDiscard}>Discard</button>
      <button onClick={() => onLoweredChange?.(true)}>Lower</button>
      <button onClick={() => onLoweredChange?.(false)}>Raise</button>
    </>
  ),
}));

const T0 = Date.parse("2026-10-04T08:00:00Z");

/** A figure and its unit are two faces in one line (the unit is the text
 *  face), so a line like "2.50 mi" is matched whole, not as one text node. */
const figureLine = (text: string) => (_: string, el: Element | null) =>
  el?.tagName === "P" && el.textContent === text;

function point(metresNorth: number, timestamp: number): GPSPoint {
  const lat = 51.5 + metresNorth / 111_195;
  return {
    lat,
    lon: -0.12,
    altitude: null,
    accuracy: 5,
    speed: 3,
    timestamp,
    rawLat: lat,
    rawLon: -0.12,
  };
}

/** An interrupted outdoor run with auto-pause on, saved 2 s after its
 *  last fix. */
function saveInterruptedRun(
  phase: "active" | "paused",
  config: Partial<StoredRun["config"]> = {}
) {
  const points = [point(0, T0 - 62_000), point(3, T0 - 61_000)];
  const snapshot: StoredRun = {
    v: RUN_RESUME_SCHEMA_VERSION,
    config: {
      activityType: "easy",
      autoPause: true,
      audioCues: true,
      audioCueFrequency: "every_km",
      paceAlerts: true,
      voiceRate: 0.9,
      displayStats: ["pace", "distance", "time"],
      target: { type: "none" },
      planMetadata: freeformPlanMetadata("freeform"),
      ...config,
    },
    startedAt: T0 - 700_000,
    lastWriteAt: T0 - 59_000,
    accumulatedSeconds: 600,
    isRunning: phase === "active",
    phase,
    points,
  };
  // These fixtures exercise the real player, not the legacy fallback.
  // Legacy/invalid coaching checkpoints have their own explicit cases below.
  const segments = snapshot.config.segments?.length
    ? snapshot.config.segments
    : snapshot.config.activityType === "intervals" && snapshot.config.intervals
      ? segmentsFromIntervals(snapshot.config.intervals, h.unit)
      : null;
  if (segments) {
    snapshot.playerCheckpoint = {
      version: 1,
      signature: sessionPlayerSignature(
        segments,
        requiresManualDistance(snapshot.config) ? "manual" : "gps"
      ),
      index: 0,
      segmentStarts: [{ elapsed: 0, distance: 0 }],
    };
  }
  expect(writeStoredRun("recording-test", snapshot)).toBe(true);
  return snapshot;
}

/** Stands in for the finish screen: shows what the run handed it. */
function Summary() {
  const state = useLocation().state as {
    routeQuality: { gapCount: number; confidence: string } | null;
    distance: number;
    points: GPSPoint[];
    workPortion: { seconds: number; meters: number } | null;
    runConfig: { activityType: string; segments?: unknown[] };
  } | null;
  return (
    <>
      <p>{`gaps ${state?.routeQuality?.gapCount} · ${state?.routeQuality?.confidence}`}</p>
      <output data-testid="finish-payload">{JSON.stringify(state)}</output>
    </>
  );
}

function tree() {
  return (
    <MemoryRouter initialEntries={["/run"]}>
      <Routes>
        <Route path="/run" element={<Run />} />
        <Route path="/run-summary" element={<Summary />} />
      </Routes>
    </MemoryRouter>
  );
}

/** Run27 (1): Start counts 3-2-1 first; the runner taps it away, so the
 *  run's clock starts at the instant of Start, as these rows expect. */
async function skipCountdown() {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Start now" }));
  });
}

async function resumeFromSnapshot(
  phase: "active" | "paused",
  config: Partial<StoredRun["config"]> = {}
) {
  const snapshot = saveInterruptedRun(phase, config);
  h.gps.points = snapshot.points;
  const view = render(tree());
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Resume run" }));
  });
  return { snapshot, view };
}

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
  h.gps.points = [];
  h.gps.currentPoint = null;
  h.gps.distance = 0;
  h.gps.error = null;
  h.gps.permissionState = "granted";
  h.gpsCalls.length = 0;
  h.warms = 0;
  h.cools = 0;
  h.pauseSince.length = 0;
  h.timer.isRunning = false;
  h.timer.elapsed = 600;
  h.timer.clock = null;
  h.motion = null;
  h.motionSessions.length = 0;
  h.unit = "mi";
  h.timerPause.mockReset().mockImplementation(() => {
    h.timer.isRunning = false;
  });
  h.timerResume.mockReset().mockImplementation(() => {
    h.timer.isRunning = true;
  });
  h.timerStart.mockReset().mockImplementation(() => {
    h.timer.isRunning = true;
  });
  h.distanceCue.mockReset();
  h.timeCue.mockReset();
  h.coachedRun.mockReset();
  h.speak.mockReset();
  h.hr = { bpm: null, maxHr: 0, maxHrSource: "unknown" };
  h.runFitness = undefined;
  h.easyHeartRate.mockReset();
  h.easyCeiling.mockReset();
});
afterEach(async () => {
  await restoreRealTimers();
  cleanup();
  localStorage.clear();
});

describe("recovering coaching and checkpoint durability", () => {
  const segments: SessionSegment[] = [
    {
      type: "warmup",
      label: "Warm-up",
      instruction: "Warm up",
      target: { kind: "duration", seconds: 60 },
    },
    {
      type: "hard",
      label: "Rep one",
      instruction: "Run",
      cue: "First rep",
      target: { kind: "distance", meters: 400 },
      rep: 1,
      totalReps: 3,
    },
    {
      type: "recovery",
      label: "Recovery one",
      instruction: "Recover",
      target: { kind: "duration", seconds: 30 },
    },
    {
      type: "hard",
      label: "Rep two",
      instruction: "Run",
      cue: "Second rep",
      target: { kind: "distance", meters: 400 },
      rep: 2,
      totalReps: 3,
    },
    {
      type: "recovery",
      label: "Recovery two",
      instruction: "Recover",
      cue: "Second recovery",
      target: { kind: "duration", seconds: 30 },
    },
    {
      type: "hard",
      label: "Rep three",
      instruction: "Run",
      cue: "Third rep",
      target: { kind: "distance", meters: 400 },
      rep: 3,
      totalReps: 3,
    },
    {
      type: "cooldown",
      label: "Cool-down",
      instruction: "Cool down",
      target: { kind: "duration", seconds: 60 },
    },
  ];

  it.each(["active", "paused"] as const)(
    "restores the second recovery, work accounting and cues after a real %s remount",
    async (savedPhase) => {
      const seed = saveInterruptedRun("active", {
        activityType: "intervals",
        autoPause: false,
        segments,
      });
      expect(
        writeStoredRun("recording-test", {
          ...seed,
          accumulatedSeconds: 0,
          points: [point(0, T0)],
          lastWriteAt: T0,
        })
      ).toBe(true);
      h.timer.elapsed = 0;
      h.gps.points = [point(0, T0)];
      const view = render(tree());
      await act(async () =>
        fireEvent.click(screen.getByRole("button", { name: "Resume run" }))
      );
      expect(
        screen.getByText("Warm-up", { selector: "p.text-h3.font-bold" })
      ).toBeInTheDocument();
      for (const [elapsed, metres] of [
        [60, 200],
        [180, 600],
        [210, 650],
        [330, 1050],
        [345, 1100],
      ]) {
        vi.setSystemTime(T0 + elapsed * 1000);
        h.timer.elapsed = elapsed;
        h.gps.distance = metres;
        h.gps.points = [point(0, T0), point(metres, T0 + elapsed * 1000)];
        view.rerender(tree());
      }
      // Advance the 5s periodic checkpoint after the final mid-segment tick.
      act(() => vi.advanceTimersByTime(5000));
      expect(
        screen.getByText("Recovery two", { selector: "p.text-h3.font-bold" })
      ).toBeInTheDocument();
      expect(screen.getByText("0:15")).toBeInTheDocument();
      if (savedPhase === "paused")
        fireEvent.click(screen.getByRole("button", { name: "Pause" }));
      const saved = readStoredRun("recording-test")!;
      expect(saved.playerCheckpoint?.index).toBe(4);
      expect(saved.accumulatedSeconds).toBe(345);
      const spokenBefore = h.speak.mock.calls.length;
      view.unmount();
      const restoredView = render(tree());
      await act(async () =>
        fireEvent.click(screen.getByRole("button", { name: "Resume run" }))
      );
      expect(
        screen.getByText("Recovery two", { selector: "p.text-h3.font-bold" })
      ).toBeInTheDocument();
      expect(screen.getByText("0:15")).toBeInTheDocument();
      expect(h.speak).toHaveBeenCalledTimes(spokenBefore);
      expect(h.timer.isRunning).toBe(savedPhase === "active");
      if (savedPhase === "paused")
        fireEvent.click(screen.getByRole("button", { name: "Carry on" }));
      h.timer.elapsed = 360;
      h.gps.distance = 1150;
      restoredView.rerender(tree());
      expect(
        screen.getByText("Rep three", { selector: "p.text-h3.font-bold" })
      ).toBeInTheDocument();
      expect(
        h.speak.mock.calls.filter(([cue]) => cue === "Third rep")
      ).toHaveLength(1);
      fireEvent.click(screen.getByRole("button", { name: "Finish" }));
      const payload = JSON.parse(
        screen.getByTestId("finish-payload").textContent!
      );
      expect(payload.workPortion).toEqual({ seconds: 240, meters: 800 });
      expect(payload.runConfig.activityType).toBe("intervals");
    }
  );

  it.each(["never saved", "invalid", "mismatched"] as const)(
    "carries on with the coaching when the session's own place is %s",
    async (kind) => {
      const template = RUN_TEMPLATES.find((t) => t.type === "tempo")!;
      const planMetadata = {
        ...freeformPlanMetadata("race_prep"),
        scheduledRunId: "original-planned-slot",
        plannedTemplateId: template.id,
        plannedTemplateType: "tempo" as const,
        actualTemplateId: template.id,
        matchedPlanExact: true,
        matchedPlanType: true,
      };
      const seed = saveInterruptedRun("active", {
        activityType: "tempo",
        autoPause: false,
        segments,
        target: { type: "pace", value: 300 },
        planMetadata,
      });
      const checkpoint =
        kind === "never saved"
          ? undefined
          : kind === "invalid"
            ? null
            : { ...seed.playerCheckpoint!, signature: "changed structure" };
      // 45 s in: the warm-up is a minute long.
      expect(
        writeStoredRun("recording-test", {
          ...seed,
          accumulatedSeconds: 45,
          playerCheckpoint: checkpoint,
        })
      ).toBe(true);
      h.timer.elapsed = 45;
      h.gps.points = seed.points;
      render(tree());
      expect(screen.queryByText(/without coaching/i)).toBeNull();
      await act(async () =>
        fireEvent.click(screen.getByRole("button", { name: "Resume run" }))
      );
      expect(
        screen.getByText(segments[0].label, {
          selector: "p.text-h3.font-bold",
        })
      ).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Finish" }));
      const payload = JSON.parse(
        screen.getByTestId("finish-payload").textContent!
      );
      expect(payload.points).toEqual(seed.points);
      expect(payload.runConfig.activityType).toBe("tempo");
      expect(payload.runConfig.segments).toEqual(segments);
      expect(payload.runConfig.planMetadata).toMatchObject(planMetadata);
    }
  );

  it("does not judge the session's pace by a place worked out from the clock", async () => {
    const seed = saveInterruptedRun("active", {
      activityType: "tempo",
      autoPause: false,
      segments,
    });
    // Ten minutes in, past the warm-up, with nothing to say which step.
    writeStoredRun("recording-test", { ...seed, playerCheckpoint: undefined });
    h.timer.elapsed = 600;
    h.gps.points = seed.points;
    render(tree());
    await act(async () =>
      fireEvent.click(screen.getByRole("button", { name: "Resume run" }))
    );
    fireEvent.click(screen.getByRole("button", { name: "Finish" }));
    const payload = JSON.parse(
      screen.getByTestId("finish-payload").textContent!
    );
    expect(payload.workPortion).toBeNull();
    expect(payload.runConfig.segments).toEqual(segments);
  });

  it.each([
    { activityType: "intervals" as const, place: "treadmill" as const },
    { activityType: "manual" as const },
  ])("keeps typed distance on a resumed run without GPS: %j", async (mode) => {
    const seed = saveInterruptedRun("active", {
      ...mode,
      segments,
      autoPause: false,
    });
    expect(
      writeStoredRun("recording-test", {
        ...seed,
        playerCheckpoint: undefined,
        points: [],
      })
    ).toBe(true);
    render(tree());
    await act(async () =>
      fireEvent.click(screen.getByRole("button", { name: "Resume run" }))
    );
    expect(
      screen.getByRole("textbox", {
        name:
          mode.activityType === "manual"
            ? "Distance covered"
            : "Distance from treadmill",
      })
    ).toBeInTheDocument();
    expect(h.gpsCalls).not.toContain("start");
    expect(
      screen.getByRole("button", { name: "Pause run" })
    ).toBeInTheDocument();
  });

  it.each([
    { activityType: "easy", locked: false },
    { activityType: "manual", locked: false },
    { activityType: "easy", locked: true },
  ] as const)(
    "reports refused checkpoint writes and clears after a real successful write: %j",
    async ({ activityType, locked }) => {
      const { view } = await resumeFromSnapshot("active", {
        activityType,
        autoPause: false,
      });
      if (locked) fireEvent.click(screen.getByRole("button", { name: "Lock" }));
      const before = readStoredRun("recording-test")!;
      const originalSet = Storage.prototype.setItem;
      const refused = vi
        .spyOn(Storage.prototype, "setItem")
        .mockImplementation(function (this: Storage, key, value) {
          if (key.startsWith(runResumeKey("recording-test")))
            throw new DOMException("quota", "QuotaExceededError");
          return originalSet.call(this, key, value);
        });
      try {
        h.timer.elapsed = 900;
        view.rerender(tree());
        // Steady-state 1s timer ticks stay on the 5s interval instead of
        // synchronously writing localStorage on every second.
        expect(refused).not.toHaveBeenCalled();
        act(() => vi.advanceTimersByTime(5000));
        const notice = screen.getByText(
          /Latest progress couldn’t be saved for recovery/
        );
        expect(notice.closest('[role="status"]')).not.toBeNull();
        if (locked)
          expect(
            screen.getByRole("button", {
              name: "Double-tap to unlock run controls",
            })
          ).toBeInTheDocument();
        expect(readStoredRun("recording-test")?.accumulatedSeconds).toBe(
          before.accumulatedSeconds
        );
        const attempts = refused.mock.calls.length;
        expect(attempts).toBeLessThan(10);
        refused.mockRestore();
        h.timer.elapsed = 901;
        view.rerender(tree());
        act(() => vi.advanceTimersByTime(5000));
        expect(
          screen.queryByText(/Latest progress couldn’t be saved for recovery/)
        ).toBeNull();
        expect(readStoredRun("recording-test")?.accumulatedSeconds).toBe(901);
        if (locked) {
          fireEvent.click(
            screen.getByRole("button", {
              name: "Double-tap to unlock run controls",
            }),
            { detail: 0 }
          );
          expect(
            screen.getByRole("button", { name: "Finish" })
          ).toBeInTheDocument();
        }
      } finally {
        refused.mockRestore();
      }
    }
  );
});

describe("a structured run's real player", () => {
  it("settles between timer ticks instead of repeatedly rendering", async () => {
    const originalError = console.error;
    const errors = vi.spyOn(console, "error").mockImplementation((...args) => {
      // Stop a regression safely instead of allowing an infinite effect loop.
      if (String(args[0]).includes("Maximum update depth exceeded")) {
        throw new Error("Structured run exceeded React's update depth");
      }
      originalError(...args);
    });
    try {
      await resumeFromSnapshot("active", {
        segments: [
          {
            type: "easy",
            label: "Easy",
            instruction: "Run at an easy pace",
            target: { kind: "duration", seconds: 1200 },
          },
        ],
      });
      expect(
        screen.getByRole("button", { name: "Finish" })
      ).toBeInTheDocument();
      expect(
        errors.mock.calls.some(([message]) =>
          String(message).includes("Maximum update depth exceeded")
        )
      ).toBe(false);
    } finally {
      errors.mockRestore();
    }
  });
});

/* Run24 (4): no pace on a time trial. The Run screen handed every
   interval-type run its interval band, so a VDOT 40 runner read "5 km time
   trial at 4:36–4:43 /km" (audit H7). A trial's step now says it carries no
   pace; this is one started before it did, resumed. */
describe("a time trial on the run screen", () => {
  it("shows no pace on a trial whose steps were saved before they said so", async () => {
    h.runFitness = {
      benchmark: { distanceM: 5000, timeS: 24 * 60 + 5 },
      vdot: 40,
    };
    const saved = segmentsFromTimeTrial({
      distanceKm: 5,
      warmupSec: 900,
      cooldownSec: 600,
    }).map(({ noPace: _noPace, ...segment }) =>
      segment.label === "5 km time trial"
        ? { ...segment, effort: "5 km time trial" }
        : segment
    );
    await resumeFromSnapshot("active", {
      activityType: "intervals",
      segments: saved,
      planMetadata: {
        ...freeformPlanMetadata("race_prep"),
        planSource: "today_plan",
        plannedTemplateId: "time_trial_5k",
        plannedTemplateType: "intervals",
        actualTemplateId: "time_trial_5k",
      },
    });
    expect(
      screen.getByText("Warm-up", { selector: "p.text-h3.font-bold" })
    ).toBeInTheDocument();
    expect(screen.getByText("5 km time trial")).toBeInTheDocument();
    expect(screen.queryByText(/time trial at/)).toBeNull();
  });
});

/* Mob2 finding 7 and Run25 call 2: the run screen watches location before
   Start and shows the signal, once location is allowed, and never asks for
   it, so Start usually finds the fix that starts the clock in hand. */
describe("the setup screen warms the GPS", () => {
  it("shows the signal and watches while location is allowed", () => {
    render(tree());
    expect(screen.getByRole("status")).toHaveTextContent("GPS ready");
    expect(h.warms).toBe(1);
    // One watch, not a fix asked for every so often.
    act(() => vi.advanceTimersByTime(15_000));
    expect(h.warms).toBe(1);
    expect(h.cools).toBe(0);
    // Warming is not the run: nothing is recording.
    expect(h.gpsCalls).toEqual([]);
  });

  it("shows nothing and asks nothing while location is undecided", () => {
    h.gps.permissionState = "prompt";
    render(tree());
    // POSITIVE anchor: the setup screen is the one showing.
    expect(screen.getByRole("button", { name: "Easy run" })).toBeVisible();
    expect(screen.queryByText("GPS ready")).toBeNull();
    act(() => vi.advanceTimersByTime(30_000));
    expect(h.warms).toBe(0);
  });

  it("stops warming once the run starts", async () => {
    render(tree());
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Easy run" }));
    });
    await skipCountdown();
    // The run's own watch takes over; the setup screen's stops.
    expect(h.gpsCalls).toEqual(["start"]);
    expect(h.cools).toBeGreaterThanOrEqual(1);
    const warmedBefore = h.warms;
    act(() => vi.advanceTimersByTime(45_000));
    expect(h.warms - warmedBefore).toBe(0);
  });
});

describe("GPS acquisition recovery", () => {
  it.each([
    ["Permission denied", "denied"],
    ["Position unavailable", "granted"],
    ["Geolocation not supported", "granted"],
  ] as const)(
    "keeps %s recoverable until the runner chooses manual tracking",
    async (error, permission) => {
      h.gps.error = error;
      h.gps.permissionState = permission;
      render(tree());
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Easy run" }));
      });
      await skipCountdown();
      expect(h.timerStart).not.toHaveBeenCalled();
      expect(screen.queryByRole("button", { name: "Finish" })).toBeNull();
      const manual = screen.getByRole("button", { name: /^Track without GPS/ });
      act(() => vi.advanceTimersByTime(3000));
      expect(h.timerStart).not.toHaveBeenCalled();
      fireEvent.click(manual);
      expect(h.timerStart).toHaveBeenCalledOnce();
      expect(
        screen.getByRole("textbox", { name: "Distance covered" })
      ).toBeInTheDocument();
    }
  );

  it("still offers manual tracking after a silent 15-second wait", async () => {
    render(tree());
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Easy run" }));
    });
    await skipCountdown();
    expect(
      screen.queryByRole("button", { name: /^Track without GPS/ })
    ).toBeNull();
    act(() => vi.advanceTimersByTime(15000));
    expect(
      screen.getByRole("button", { name: /^Track without GPS/ })
    ).toBeInTheDocument();
    expect(h.timerStart).not.toHaveBeenCalled();
  });

  it("can acquire a later fix and start normally after an error", async () => {
    h.gps.error = "Position unavailable";
    const view = render(tree());
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Easy run" }));
    });
    await skipCountdown();
    expect(h.timerStart).not.toHaveBeenCalled();
    expect(
      readStoredRun("recording-test", Date.now())?.recordingStartedAt
    ).toBeUndefined();
    act(() => vi.advanceTimersByTime(10_000));
    h.gps.error = null;
    h.gps.points = [point(0, Date.now())];
    view.rerender(tree());
    // Run25 call 2: the clock starts on the fix, at once, with no 3-2-1
    // after it; it was three seconds later.
    expect(h.timerStart).toHaveBeenCalledOnce();
    expect(
      readStoredRun("recording-test", Date.now())?.recordingStartedAt
    ).toBe(T0 + 10_000);
    expect(screen.getByRole("button", { name: "Finish" })).toBeInTheDocument();
    expect(
      screen.queryByRole("textbox", { name: "Distance covered" })
    ).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Finish" }));
    const finish = JSON.parse(
      screen.getByTestId("finish-payload").textContent ?? "null"
    );
    expect(finish.recordingStartedAt).toBe(T0 + 10_000);
  });
});

describe("a guided run", () => {
  it("is asked for its line on the clock's time, after the app's own cues", async () => {
    await resumeFromSnapshot("active", { coachedRun: "easy-half-hour" });
    expect(h.coachedRun).toHaveBeenLastCalledWith(
      coachedRunOf("easy-half-hour"),
      600,
      0
    );
    const [first] = h.coachedRun.mock.invocationCallOrder;
    expect(h.distanceCue.mock.invocationCallOrder[0]).toBeLessThan(first);
    expect(h.timeCue.mock.invocationCallOrder[0]).toBeLessThan(first);
  });

  it("says nothing on a paused run, or on one without it", async () => {
    await resumeFromSnapshot("paused", { coachedRun: "easy-half-hour" });
    expect(h.coachedRun).not.toHaveBeenCalled();
    cleanup();
    await resumeFromSnapshot("active");
    expect(h.coachedRun).not.toHaveBeenCalled();
  });
});

/* Run20 (5): a run-walk's pace is an average over its runs and its walks,
   which is no one's running pace, and each step speaks its own line. A
   split or a time cue read that pace out, and cut off the step's line. */
describe("a run-walk's announcements", () => {
  it("leave out the splits and the times", async () => {
    const runWalk = RUN_TEMPLATES.find((t) => t.id === "run_walk_1")!;
    await resumeFromSnapshot("active", {
      target: { type: "time", value: 29 * 60 },
      segments: segmentsFromRunWalk(runWalk.config.runWalk!),
      planMetadata: {
        ...freeformPlanMetadata("freeform"),
        planSource: "url_template",
        actualTemplateId: "run_walk_1",
      },
    });
    expect(h.distanceCue).not.toHaveBeenCalled();
    expect(h.timeCue).not.toHaveBeenCalled();
  });

  it("leave them out when the run type was changed and the steps still play", async () => {
    // Free run picked on a run-walk day: the run-walk's steps stay, the
    // started template is cleared, and the plan's is the run-walk (review
    // of #2655).
    const runWalk = RUN_TEMPLATES.find((t) => t.id === "run_walk_1")!;
    await resumeFromSnapshot("active", {
      activityType: "freerun",
      segments: segmentsFromRunWalk(runWalk.config.runWalk!),
      planMetadata: {
        ...freeformPlanMetadata("race_prep"),
        planSource: "today_plan",
        plannedTemplateId: "run_walk_1",
        plannedTemplateType: "easy",
        actualTemplateId: null,
      },
    });
    expect(h.distanceCue).not.toHaveBeenCalled();
    expect(h.timeCue).not.toHaveBeenCalled();
  });

  /* Repeats, for the same reason: a kilometre with a rest jog in it has a
     pace of neither. A time trial is typed as intervals and is one piece of
     running, so it keeps them. */
  it.each([
    ["5x1k", false],
    ["hills_8x60s", false],
    ["time_trial_5k", true],
  ])("on %s: spoken %s", async (id, spoken) => {
    const { config } = RUN_TEMPLATES.find((t) => t.id === id)!;
    await resumeFromSnapshot("active", {
      activityType: "intervals",
      segments: config.timeTrial
        ? segmentsFromTimeTrial(config.timeTrial)
        : segmentsFromIntervals(config.intervals!, "km", 0, config),
      planMetadata: {
        ...freeformPlanMetadata("freeform"),
        planSource: "url_template",
        actualTemplateId: id,
      },
    });
    expect(h.distanceCue.mock.calls.length > 0).toBe(spoken);
    expect(h.timeCue.mock.calls.length > 0).toBe(spoken);
  });

  it("are an easy run's as before", async () => {
    await resumeFromSnapshot("active");
    expect(h.distanceCue).toHaveBeenCalled();
    expect(h.timeCue).toHaveBeenCalled();
  });
});

describe("the pace gauge while the panel is lowered", () => {
  it("is in the stack with the run's messages, so it covers none of them", async () => {
    const { view } = await resumeFromSnapshot("active", {
      activityType: "tempo",
      target: { type: "pace", value: 300 },
    });
    h.gps.points = Array.from({ length: 41 }, (_, i) =>
      point(i * 4, Date.now() - (40 - i) * 1000)
    );
    view.rerender(tree());
    const gauge = () =>
      document.querySelector<HTMLElement>("[data-on-pace]")?.parentElement;
    // The panel has it while it is up.
    expect(gauge()).toBeUndefined();
    fireEvent.click(screen.getByRole("button", { name: "Lower" }));
    const stack = gauge()!.parentElement!;
    expect(stack).toHaveClass("flex-col");
    expect([...stack.children].indexOf(gauge()!)).toBe(1);
    expect(gauge()!.className).not.toMatch(/fixed|absolute/);
    fireEvent.click(screen.getByRole("button", { name: "Raise" }));
    expect(gauge()).toBeUndefined();
  });
});

/* Run24 (12) with live heart rate: an easy run is held to the top of easy
   running when there is a reading and a measured max to read it against
   (F1), and to pace otherwise. */
describe("the easy cue's source", () => {
  it("reads heart rate against 79% of a measured max when there is a live reading", async () => {
    h.hr = { bpm: 150, maxHr: 187, maxHrSource: "measured" };
    await resumeFromSnapshot("active");
    expect(h.easyHeartRate).toHaveBeenCalledWith(150, 148, 600);
    expect(h.easyCeiling).not.toHaveBeenCalled();
  });

  it("keeps to the confirmed paces when the max is only guessed from age (F1)", async () => {
    h.hr = { bpm: 165, maxHr: 187, maxHrSource: "estimate" };
    h.runFitness = {
      benchmark: { distanceM: 5000, timeS: 1500 },
      vdot: 38,
    };
    const { view } = await resumeFromSnapshot("active");
    // Forty seconds at 4 m/s, for the pace the check reads.
    h.gps.points = Array.from({ length: 41 }, (_, i) =>
      point(i * 4, Date.now() - (40 - i) * 1000)
    );
    h.gps.distance = 160;
    view.rerender(tree());
    expect(h.easyHeartRate).not.toHaveBeenCalled();
    expect(h.easyCeiling).toHaveBeenCalled();
  });

  it("is nobody's where the easy band could only be walked (F2)", async () => {
    // A 45:00 5K: easy is slower than 10:38 /km, so the run goes by feel.
    h.runFitness = { benchmark: { distanceM: 5000, timeS: 2700 }, vdot: null };
    const onTheMove = async () => {
      const { view } = await resumeFromSnapshot("active");
      h.gps.points = Array.from({ length: 41 }, (_, i) =>
        point(i * 2, Date.now() - (40 - i) * 1000)
      );
      h.gps.distance = 80;
      view.rerender(tree());
      return view;
    };
    h.hr = { bpm: null, maxHr: 187, maxHrSource: "measured" };
    (await onTheMove()).unmount();
    h.hr = { bpm: 165, maxHr: 187, maxHrSource: "measured" };
    await onTheMove();
    expect(h.easyCeiling).not.toHaveBeenCalled();
    expect(h.easyHeartRate).not.toHaveBeenCalled();
  });

  it("asks nothing of heart rate with no reading, or no max to read it against", async () => {
    h.hr = { bpm: null, maxHr: 187, maxHrSource: "measured" };
    const first = await resumeFromSnapshot("active");
    first.view.unmount();
    h.hr = { bpm: 150, maxHr: 0, maxHrSource: "unknown" };
    await resumeFromSnapshot("active");
    expect(h.easyHeartRate).not.toHaveBeenCalled();
  });

  it("is not a tempo's, nor a run-walk's", async () => {
    h.hr = { bpm: 150, maxHr: 187, maxHrSource: "measured" };
    const tempo = await resumeFromSnapshot("active", { activityType: "tempo" });
    tempo.view.unmount();
    const runWalk = RUN_TEMPLATES.find((t) => t.id === "run_walk_1")!;
    await resumeFromSnapshot("active", {
      target: { type: "time", value: 29 * 60 },
      segments: segmentsFromRunWalk(runWalk.config.runWalk!),
      planMetadata: {
        ...freeformPlanMetadata("freeform"),
        planSource: "url_template",
        actualTemplateId: "run_walk_1",
      },
    });
    expect(h.easyHeartRate).not.toHaveBeenCalled();
  });
});

describe("the trace's clock follows the run's", () => {
  it("requires fresh motion evidence when the auto-pause timer fires", async () => {
    const { view } = await resumeFromSnapshot("active");
    h.gps.currentPoint = { ...point(3, Date.now()), speed: 0 };
    view.rerender(tree());
    act(() => vi.advanceTimersByTime(5000));
    expect(h.timer.isRunning).toBe(true);
    expect(h.timerPause).not.toHaveBeenCalled();
  });

  it("requires accurate motion evidence before auto-pausing", async () => {
    const { view } = await resumeFromSnapshot("active");
    for (let s = 0; s < 6; s++) {
      h.gps.currentPoint = { ...point(3, Date.now()), speed: 0, accuracy: 150 };
      view.rerender(tree());
      act(() => vi.advanceTimersByTime(1000));
    }
    expect(h.timer.isRunning).toBe(true);
    expect(h.timerPause).not.toHaveBeenCalled();
  });
  it("holds a restored moving run's trace from its last write, then releases it", async () => {
    /* Nothing was recorded while the app was gone, and the timer leaves
       that time out. The trace must too, from the same moment — or the
       line to the first new fix is timed as a minute of slow running. */
    const { snapshot } = await resumeFromSnapshot("active");
    expect(h.gpsCalls).toEqual(["appendPoints", "pause", "start", "resume"]);
    expect(h.pauseSince).toEqual([snapshot.lastWriteAt]);
  });

  it("keeps a restored paused run held from its last point until Resume", async () => {
    const { snapshot } = await resumeFromSnapshot("paused");
    expect(h.pauseSince[0]).toBe(snapshot.points[1].timestamp);
    expect(h.gpsCalls).not.toContain("resume");
    fireEvent.click(screen.getByRole("button", { name: "Carry on" }));
    expect(h.gpsCalls.slice(-2)).toEqual(["start", "resume"]);
  });

  it("restores an actual auto-paused snapshot as paused until an explicit Resume", async () => {
    const { view } = await resumeFromSnapshot("active");
    for (let second = 0; second < 5; second++) {
      h.gps.currentPoint = { ...point(3, Date.now()), speed: 0 };
      view.rerender(tree());
      act(() => vi.advanceTimersByTime(1000));
    }
    expect(
      screen.getByText(/Auto-paused · start moving to resume/)
    ).toBeInTheDocument();
    expect(h.timer.isRunning).toBe(false);
    expect(readStoredRun("recording-test")).toMatchObject({
      phase: "active",
      isRunning: false,
    });

    view.unmount();
    h.gps.currentPoint = null;
    h.gpsCalls.length = 0;
    const restoredView = render(tree());
    await act(async () =>
      fireEvent.click(screen.getByRole("button", { name: "Resume run" }))
    );
    expect(h.timer.isRunning).toBe(false);
    expect(h.gpsCalls).not.toContain("start");
    expect(h.gpsCalls).not.toContain("resume");
    expect(
      screen.getByRole("button", { name: "Carry on" })
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Pause" })).toBeNull();
    expect(readStoredRun("recording-test")).toMatchObject({
      phase: "paused",
      isRunning: false,
    });

    // A new moving fix must not silently restart a run restored as paused.
    h.gps.currentPoint = { ...point(3, T0), speed: 3 };
    restoredView.rerender(tree());
    expect(h.timer.isRunning).toBe(false);
    expect(h.gpsCalls).not.toContain("resume");
    fireEvent.click(screen.getByRole("button", { name: "Carry on" }));
    expect(h.timerResume).toHaveBeenCalledOnce();
    expect(h.timer.isRunning).toBe(true);
    expect(h.gpsCalls.slice(-2)).toEqual(["start", "resume"]);
  });

  it("starts the clock on the first fix, with nothing held before it", async () => {
    /* Run25 call 2: the first good fix starts the clock at its own time,
       and there is no 3-2-1 after it, during which the trace was held: the
       trace and the clock start together, so km 1 is not three seconds
       slower. The release is the clock running, not a hold ending. */
    h.gps.points = [point(0, T0 - 400)];
    render(tree());
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Easy run" }));
    });
    await skipCountdown();
    expect(h.gpsCalls).toEqual(["start", "resume"]);
    expect(h.timerStart).toHaveBeenCalledExactlyOnceWith(T0 - 400);
    expect(h.speak).toHaveBeenCalledWith("Go.");
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(h.gpsCalls).toEqual(["start", "resume"]);
  });

  it("holds the trace for a pause and releases it on resume", async () => {
    await resumeFromSnapshot("active");
    h.gpsCalls.length = 0;
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    expect(h.gpsCalls).toEqual(["stop", "pause"]);
    fireEvent.click(screen.getByRole("button", { name: "Carry on" }));
    expect(h.gpsCalls).toEqual(["stop", "pause", "start", "resume"]);
  });

  it("holds the trace for an auto-pause, and does not stop the timer twice when Pause is pressed during one", async () => {
    const { view } = await resumeFromSnapshot("active");
    expect(h.timer.isRunning).toBe(true);
    h.gpsCalls.length = 0;

    // Standing at a crossing: auto-pause stops the timer after 5 s.
    for (let second = 0; second < 5; second++) {
      h.gps.currentPoint = { ...point(3, Date.now()), speed: 0 };
      view.rerender(tree());
      act(() => vi.advanceTimersByTime(1000));
    }
    expect(h.timerPause).toHaveBeenCalledTimes(1);
    expect(h.gpsCalls).toEqual(["pause"]);

    /* Pressing Pause now. `timer.pause()` banks the time since the last
       start and is not idempotent: a second call added all of it to the
       run's duration again. */
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    expect(h.timerPause).toHaveBeenCalledTimes(1);

    // Resuming by hand ends the auto-pause with it: the trace records again.
    fireEvent.click(screen.getByRole("button", { name: "Carry on" }));
    expect(h.timerResume).toHaveBeenCalledTimes(1);
    expect(h.gpsCalls.slice(-2)).toEqual(["start", "resume"]);
  });
});

describe("auto-pause with the phone's motion sensors", () => {
  const still = (at: number): import("@/lib/runAutoPause").MotionReading => ({
    available: true,
    steps: 400,
    stepAt: at - 10_000,
    stepEvent: { at, moving: false },
    risesSincePause: 0,
    activity: { at, kind: "stationary" },
  });

  it("runs the sensors for an outdoor run with auto-pause on, and not with it off", async () => {
    await resumeFromSnapshot("active");
    expect(h.motionSessions.at(-1)).toEqual(expect.any(String));
    cleanup();
    h.motionSessions.length = 0;
    await resumeFromSnapshot("active", { autoPause: false });
    expect(h.motionSessions.every((id) => id === null)).toBe(true);
  });

  it("stops the clock 2 s after a still phone at a crossing, through GPS drift, and starts it at the first step", async () => {
    const { view } = await resumeFromSnapshot("active");
    h.gpsCalls.length = 0;
    act(() => vi.advanceTimersByTime(1000));
    h.motion = still(Date.now());
    for (let second = 0; second < 3; second++) {
      // Drift: 1.4 m/s, which GPS alone reads as moving.
      h.gps.currentPoint = { ...point(3, Date.now()), speed: 1.4 };
      view.rerender(tree());
      act(() => vi.advanceTimersByTime(1000));
    }
    expect(h.timerPause).toHaveBeenCalledTimes(1);
    expect(h.gpsCalls).toEqual(["pause"]);
    expect(
      screen.getByText(/Auto-paused · start moving to resume/)
    ).toBeInTheDocument();

    // More drift restarts nothing.
    for (let second = 0; second < 5; second++) {
      h.gps.currentPoint = { ...point(3, Date.now()), speed: 1.8 };
      view.rerender(tree());
      act(() => vi.advanceTimersByTime(1000));
    }
    expect(h.timerResume).not.toHaveBeenCalled();

    // The pedometer's resume event, before GPS has caught up.
    h.motion = {
      ...h.motion!,
      stepEvent: { at: Date.now(), moving: true },
    };
    h.gps.currentPoint = { ...point(3, Date.now()), speed: 0.2 };
    view.rerender(tree());
    expect(h.timerResume).toHaveBeenCalledTimes(1);
    expect(h.gpsCalls.slice(-1)).toEqual(["resume"]);
    expect(screen.queryByText(/Auto-paused/)).toBeNull();
  });

  it("a Resume by hand while still standing is not undone by the stop it ended", async () => {
    const { view } = await resumeFromSnapshot("active");
    act(() => vi.advanceTimersByTime(1000));
    h.motion = still(Date.now());
    for (let second = 0; second < 3; second++) {
      h.gps.currentPoint = { ...point(3, Date.now()), speed: 1.4 };
      view.rerender(tree());
      act(() => vi.advanceTimersByTime(1000));
    }
    expect(h.timerPause).toHaveBeenCalledTimes(1);

    // The phone's Pause then Carry on; the Watch's Resume during an
    // auto-pause ends in the same handler.
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    fireEvent.click(screen.getByRole("button", { name: "Carry on" }));
    expect(h.timerResume).toHaveBeenCalledTimes(1);
    // The same still reading: from before the Resume, so not a new stop.
    for (let second = 0; second < 6; second++) {
      h.gps.currentPoint = { ...point(3, Date.now()), speed: 1.4 };
      view.rerender(tree());
      act(() => vi.advanceTimersByTime(1000));
    }
    expect(h.timerPause).toHaveBeenCalledTimes(1);
    // A new stop after it pauses again.
    h.motion = still(Date.now());
    for (let second = 0; second < 3; second++) {
      h.gps.currentPoint = { ...point(3, Date.now()), speed: 1.4 };
      view.rerender(tree());
      act(() => vi.advanceTimersByTime(1000));
    }
    expect(h.timerPause).toHaveBeenCalledTimes(2);
  });

  it("never stops the clock while the plan has the runner in a recovery", async () => {
    const { view } = await resumeFromSnapshot("active", {
      segments: [
        {
          type: "recovery",
          label: "Walk",
          instruction: "Brisk walk, let your breathing settle",
          target: { kind: "duration", seconds: 1200 },
        },
      ],
    });
    for (let second = 0; second < 8; second++) {
      h.gps.currentPoint = { ...point(3, Date.now()), speed: 0 };
      view.rerender(tree());
      act(() => vi.advanceTimersByTime(1000));
    }
    expect(h.timerPause).not.toHaveBeenCalled();
    expect(h.timer.isRunning).toBe(true);
  });

  it("stops it as before when the same standing is in a run segment", async () => {
    const { view } = await resumeFromSnapshot("active", {
      segments: [
        {
          type: "easy",
          label: "Run",
          instruction: "Easy, slow enough to talk",
          target: { kind: "duration", seconds: 1200 },
        },
      ],
    });
    for (let second = 0; second < 5; second++) {
      h.gps.currentPoint = { ...point(3, Date.now()), speed: 0 };
      view.rerender(tree());
      act(() => vi.advanceTimersByTime(1000));
    }
    expect(h.timerPause).toHaveBeenCalledTimes(1);
  });
});

describe("the figures a pause must not move", () => {
  it("offers a restored run at the distance the run will resume with", async () => {
    /* Paused, given a lift 2 km up the road, and the app died after the
       next fix. The prompt and the resumed run count by one rule
       (totalDistance): the lift is not distance in either. */
    const snapshot = saveInterruptedRun("active");
    writeStoredRun("recording-test", {
      ...snapshot,
      points: [
        point(0, T0 - 700_000),
        { ...point(2000, T0 - 98_000), pausedMs: 600_000 },
      ],
    });
    render(tree());
    // 2 s of running either side of the hold, at most 12 m/s: 24 m, 0.01 mi.
    expect(screen.getByText(figureLine("0.01 mi"))).toBeInTheDocument();
  });

  it("does not read the stops on a run as gaps in its GPS", async () => {
    /* Two one-minute stops at crossings: nothing was recorded during
       either. On the wall clock those were two 61 s gaps between fixes —
       "patchy" for a run whose reception never faltered. */
    await resumeFromSnapshot("active");
    const run: GPSPoint[] = [];
    let t = T0;
    let held = 0;
    for (let i = 0; i < 30; i++) {
      if (i === 10 || i === 20) {
        t += 60_000;
        held += 60_000;
      }
      run.push({ ...point(i * 3, t), ...(held ? { pausedMs: held } : {}) });
      t += 1000;
    }
    h.gps.points = run;
    h.gps.distance = 87;
    fireEvent.click(screen.getByRole("button", { name: "Finish" }));
    expect(screen.getByText("gaps 0 · good")).toBeInTheDocument();
  });
});

describe("a run with auto-pause off keeps its moving time (Run28 call 1)", () => {
  /** An outdoor run with auto-pause off whose clock started at T0, saved
   *  before its first point, so nothing restored holds it. */
  async function startOffRun() {
    const snapshot: StoredRun = {
      v: RUN_RESUME_SCHEMA_VERSION,
      config: {
        activityType: "easy",
        autoPause: false,
        audioCues: true,
        audioCueFrequency: "every_km",
        paceAlerts: false,
        voiceRate: 0.9,
        displayStats: ["pace", "distance", "time"],
        target: { type: "none" },
        planMetadata: freeformPlanMetadata("freeform"),
      },
      startedAt: T0,
      recordingStartedAt: T0,
      lastWriteAt: T0,
      accumulatedSeconds: 0,
      isRunning: true,
      phase: "active",
      points: [],
    };
    expect(writeStoredRun("recording-test", snapshot)).toBe(true);
    const view = render(tree());
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Resume run" }));
    });
    return view;
  }

  /** One fix a second: 60 s at 3 m/s, 40 s standing at a crossing, 60 s
   *  at 3 m/s. The trace keeps the running fixes, as useGPS keeps none
   *  that has not moved a step. */
  function runWithAStop(view: ReturnType<typeof render>) {
    const trace: GPSPoint[] = [];
    let metres = 0;
    for (let second = 0; second < 160; second++) {
      const standing = second >= 60 && second < 100;
      const fix = { ...point(metres, Date.now()), speed: standing ? 0.2 : 3 };
      h.gps.currentPoint = fix;
      if (!standing) {
        trace.push(fix);
        metres += 3;
      }
      view.rerender(tree());
      act(() => vi.advanceTimersByTime(1000));
    }
    h.gps.points = trace;
    h.gps.distance = totalDistance(trace);
    // The clock ran through the stop: auto-pause was off.
    h.timer.elapsed = 160;
    view.rerender(tree());
    return trace;
  }

  const payload = () =>
    JSON.parse(screen.getByTestId("finish-payload").textContent!) as {
      elapsed: number;
      distance: number;
      points: GPSPoint[];
      recordingStartedAt: number;
      finishedAt: number;
    };

  it("hands the summary the trace's moving time, the stop in its points, the distance unchanged", async () => {
    const view = await startOffRun();
    const trace = runWithAStop(view);
    fireEvent.click(screen.getByRole("button", { name: "Finish" }));
    const finish = payload();
    // The stop's 40 s, less the 5 s auto-pause waits before it stops.
    expect(finish.elapsed).toBe(160 - 35);
    expect(finish.distance).toBe(totalDistance(trace));
    expect(totalDistance(finish.points)).toBe(totalDistance(trace));
    const firstAfter = finish.points.find((p) => p.timestamp === T0 + 100_000)!;
    expect(firstAfter.pausedMs).toBe(35_000);
    // The elapsed time is there to be shown beside it: start to finish.
    expect((finish.finishedAt - finish.recordingStartedAt) / 1000).toBe(160);
    // A relaunch reopens the review on the same trace, to the 11 cm the
    // store keeps.
    expect(readStoredRun("recording-test")?.points).toEqual(
      finish.points.map((p) => ({
        ...p,
        lat: expect.closeTo(p.lat, 5),
        rawLat: expect.closeTo(p.rawLat, 5),
      }))
    );
  });

  it("keeps the timer for a run paused by hand", async () => {
    const view = await startOffRun();
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    fireEvent.click(screen.getByRole("button", { name: "Carry on" }));
    const trace = runWithAStop(view);
    fireEvent.click(screen.getByRole("button", { name: "Finish" }));
    const finish = payload();
    expect(finish.elapsed).toBe(160);
    expect(finish.points).toEqual(trace);
  });
});

/* The clock stopping draws the page once more before the move to Home takes
   it down, and the backup is written on that draw: the run came back as one
   to resume. */
describe("a run discarded while it is moving", () => {
  async function moving(minutes: number, metres: number) {
    const resumed = await resumeFromSnapshot("active");
    h.timer.elapsed = minutes * 60;
    h.gps.distance = metres;
    h.timerPause.mockImplementation(() => {
      h.timer.isRunning = false;
      h.redraw();
    });
    resumed.view.rerender(tree());
    expect(h.timer.isRunning).toBe(true);
    expect(readStoredRun("recording-test")).not.toBeNull();
  }

  function staysGone() {
    expect(h.timerPause).toHaveBeenCalled();
    expect(h.gpsCalls.at(-1)).toBe("stop");
    // Home: the page that was recording is gone, and nothing is kept.
    expect(screen.queryByRole("button", { name: "Discard" })).toBeNull();
    expect(readStoredRun("recording-test")).toBeNull();
    act(() => vi.advanceTimersByTime(5000));
    expect(readStoredRun("recording-test")).toBeNull();
  }

  it("does not come back, once the question is answered", async () => {
    await moving(25, 4000);
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    fireEvent.click(
      within(
        screen.getByRole("alertdialog", { name: "Discard this run?" })
      ).getByRole("button", { name: "Discard" })
    );
    staysGone();
  });

  it("does not come back when it was too short to ask about", async () => {
    await moving(0.1, 3);
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    expect(screen.queryByText("Discard this run?")).toBeNull();
    staysGone();
  });
});

/* Audit H1: with the screen locked the phone holds back the interval that
   draws the clock, while the background watcher's GPS points keep coming
   and auto-pause stops the clock on one. The second drawn is then minutes
   old: these read 15 s drawn on a run whose clock says 25 minutes. */
describe("a run's time is its clock's, not the second last drawn", () => {
  async function lockedFor25Minutes(config: Partial<StoredRun["config"]> = {}) {
    const resumed = await resumeFromSnapshot("active", config);
    h.timer.elapsed = 15;
    h.timer.clock = 1515;
    h.gps.distance = 4000;
    resumed.view.rerender(tree());
    return resumed;
  }

  const finishPayload = () =>
    JSON.parse(screen.getByTestId("finish-payload").textContent!) as {
      elapsed: number;
      lapSplits?: { durationSeconds: number }[];
    };

  it("saves the clock's time at the finish", async () => {
    await lockedFor25Minutes();
    fireEvent.click(screen.getByRole("button", { name: "Finish" }));
    expect(finishPayload().elapsed).toBe(1515);
  });

  it("asks before discarding a run the clock says is long enough", async () => {
    await lockedFor25Minutes();
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    expect(screen.getByText("Discard this run?")).toBeInTheDocument();
    expect(readStoredRun("recording-test")).not.toBeNull();
  });

  it("tells the cues the clock's time", async () => {
    await lockedFor25Minutes();
    expect(h.distanceCue).toHaveBeenLastCalledWith(4000, 1515);
    expect(h.timeCue).toHaveBeenLastCalledWith(1515, 4000);
  });

  it("marks a lap at the clock's time", async () => {
    const { view } = await lockedFor25Minutes();
    fireEvent.click(screen.getByRole("button", { name: "Lap" }));
    h.timer.clock = 1600;
    view.rerender(tree());
    fireEvent.click(screen.getByRole("button", { name: "Finish" }));
    expect(
      finishPayload().lapSplits?.map((lap) => lap.durationSeconds)
    ).toEqual([1515, 85]);
  });

  it("ends a timed step on the clock's time", async () => {
    const seed = saveInterruptedRun("active", {
      activityType: "intervals",
      segments: [
        {
          type: "warmup",
          label: "Warm-up",
          instruction: "Warm up",
          target: { kind: "duration", seconds: 60 },
        },
        {
          type: "hard",
          label: "Rep one",
          instruction: "Run",
          target: { kind: "distance", meters: 400 },
          rep: 1,
          totalReps: 1,
        },
      ],
    });
    expect(
      writeStoredRun("recording-test", {
        ...seed,
        accumulatedSeconds: 0,
        points: [point(0, T0)],
        lastWriteAt: T0,
      })
    ).toBe(true);
    h.timer.elapsed = 0;
    h.gps.points = [point(0, T0)];
    const view = render(tree());
    await act(async () =>
      fireEvent.click(screen.getByRole("button", { name: "Resume run" }))
    );
    expect(
      screen.getByText("Warm-up", { selector: "p.text-h3.font-bold" })
    ).toBeInTheDocument();
    h.timer.elapsed = 15;
    h.timer.clock = 75;
    h.gps.distance = 200;
    view.rerender(tree());
    expect(
      screen.getByText("Rep one", { selector: "p.text-h3.font-bold" })
    ).toBeInTheDocument();
  });
});

describe("the lock screen", () => {
  it("offers a focused keyboard unlock without accepting a single pointer tap", async () => {
    await resumeFromSnapshot("active");
    fireEvent.click(screen.getByRole("button", { name: "Lock" }));
    const unlock = screen.getByRole("button", {
      name: "Double-tap to unlock run controls",
    });
    expect(unlock).toHaveFocus();
    fireEvent.click(unlock, { detail: 1 });
    expect(screen.getByText("Double-tap to unlock")).toBeInTheDocument();
    // Keyboard and assistive-technology button activation have detail zero.
    fireEvent.click(unlock, { detail: 0 });
    expect(screen.getByRole("button", { name: "Pause" })).toBeInTheDocument();
  });

  it("keeps the existing double-tap unlock gesture", async () => {
    await resumeFromSnapshot("active");
    fireEvent.click(screen.getByRole("button", { name: "Lock" }));
    fireEvent.doubleClick(screen.getByText("Double-tap to unlock"));
    expect(screen.getByRole("button", { name: "Pause" })).toBeInTheDocument();
  });

  it("unlocks on two rapid touch clicks without needing a dblclick event (iOS WKWebView)", async () => {
    await resumeFromSnapshot("active");
    fireEvent.click(screen.getByRole("button", { name: "Lock" }));
    const hint = screen.getByText("Double-tap to unlock");
    fireEvent.click(hint, { detail: 1 });
    expect(screen.getByText("Double-tap to unlock")).toBeInTheDocument();
    fireEvent.click(hint, { detail: 1 });
    expect(screen.getByRole("button", { name: "Pause" })).toBeInTheDocument();
  });

  it("shows the distance in the runner's unit", async () => {
    // It said "km" over a kilometre figure to a runner who reads miles.
    h.gps.distance = 1609.344 * 2.5;
    await resumeFromSnapshot("active");
    fireEvent.click(screen.getByRole("button", { name: "Lock" }));
    expect(screen.getByText(figureLine("2.50 mi"))).toBeInTheDocument();
    expect(screen.queryByText(/km/)).toBeNull();
  });
});

describe("interrupted manual distance entry", () => {
  it.each([
    { mode: "treadmill", phase: "active" },
    { mode: "manual", phase: "paused" },
  ] as const)(
    "retains exact typed miles and their unit after a real remount: %j",
    async ({ mode, phase }) => {
      h.unit = "mi";
      const config =
        mode === "manual"
          ? { activityType: "manual" as const }
          : { activityType: "long" as const, place: "treadmill" as const };
      const seed = saveInterruptedRun(phase, config);
      expect(writeStoredRun("recording-test", { ...seed, points: [] })).toBe(
        true
      );
      const view = render(tree());
      await act(async () =>
        fireEvent.click(screen.getByRole("button", { name: "Resume run" }))
      );
      const label =
        mode === "manual" ? "Distance covered" : "Distance from treadmill";
      const input = screen.getByLabelText(label) as HTMLInputElement;
      act(() => {
        fireEvent.change(input, { target: { value: "3.10" } });
        // Before the outer act commits the render/effects, the keystroke is durable.
        expect(readStoredRun("recording-test")?.manualDistanceDraft).toEqual({
          version: 1,
          raw: "3.10",
          unit: "mi",
        });
      });
      expect(input.value).toBe("3.10");
      expect(readStoredRun("recording-test")?.manualDistanceDraft).toEqual({
        version: 1,
        raw: "3.10",
        unit: "mi",
      });
      expect(
        document.getElementById("treadmill-distance-unit")
      ).toHaveTextContent("mi");
      view.unmount();
      h.unit = "km";
      render(tree());
      await act(async () =>
        fireEvent.click(screen.getByRole("button", { name: "Resume run" }))
      );
      expect((screen.getByLabelText(label) as HTMLInputElement).value).toBe(
        "3.10"
      );
      expect(
        document.getElementById("treadmill-distance-unit")
      ).toHaveTextContent("mi");
      expect(h.timer.isRunning).toBe(phase === "active");
      expect(h.gpsCalls).not.toContain("start");
      fireEvent.click(
        screen.getByRole("button", {
          name: mode === "manual" ? "Save manual run" : "Save treadmill run",
        })
      );
      const payload = JSON.parse(
        screen.getByTestId("finish-payload").textContent!
      );
      expect(payload.distance).toBeCloseTo(4988.9664, 6);
      expect(payload.points).toEqual([]);
      expect(payload.workPortion).toBeNull();
      // The first Save only navigates; recovery survives until durable acceptance.
      expect(readStoredRun("recording-test")?.manualDistanceDraft?.raw).toBe(
        "3.10"
      );
    }
  );

  it.each(["3.", "-", "1e", "0.01", "100001", "0x10"])(
    "retains editable unsavable text %j after a paused remount",
    async (raw) => {
      const seed = saveInterruptedRun("paused", { activityType: "manual" });
      expect(writeStoredRun("recording-test", { ...seed, points: [] })).toBe(
        true
      );
      const view = render(tree());
      await act(async () =>
        fireEvent.click(screen.getByRole("button", { name: "Resume run" }))
      );
      const input = screen.getByRole("textbox", { name: "Distance covered" });
      fireEvent.change(input, { target: { value: raw } });
      expect(readStoredRun("recording-test")?.manualDistanceDraft?.raw).toBe(
        raw
      );
      view.unmount();
      render(tree());
      await act(async () =>
        fireEvent.click(screen.getByRole("button", { name: "Resume run" }))
      );
      expect(
        screen.getByRole("textbox", { name: "Distance covered" })
      ).toHaveValue(raw);
      expect(
        screen.getByRole("button", { name: "Save manual run" })
      ).toBeDisabled();
      expect(h.timer.isRunning).toBe(false);
      expect(h.gpsCalls).not.toContain("start");
    }
  );

  it("keeps the previous committed draft on refusal and immediately persists correction and clear", async () => {
    const seed = saveInterruptedRun("paused", { activityType: "manual" });
    expect(writeStoredRun("recording-test", { ...seed, points: [] })).toBe(
      true
    );
    const view = render(tree());
    await act(async () =>
      fireEvent.click(screen.getByRole("button", { name: "Resume run" }))
    );
    const input = screen.getByRole("textbox", { name: "Distance covered" });
    fireEvent.change(input, { target: { value: "1.25" } });
    const originalSet = Storage.prototype.setItem;
    const refused = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(function (this: Storage, key, value) {
        if (key.startsWith(runResumeKey("recording-test")))
          throw new DOMException("quota", "QuotaExceededError");
        return originalSet.call(this, key, value);
      });
    try {
      fireEvent.change(input, { target: { value: "2.50" } });
      expect(input).toHaveValue("2.50");
      expect(readStoredRun("recording-test")?.manualDistanceDraft?.raw).toBe(
        "1.25"
      );
      expect(
        screen.getByText(/Latest progress couldn’t be saved for recovery/)
      ).toBeInTheDocument();
      expect(refused.mock.calls.length).toBeLessThan(10);
      refused.mockRestore();
      fireEvent.change(input, { target: { value: "2.51" } });
      expect(readStoredRun("recording-test")?.manualDistanceDraft?.raw).toBe(
        "2.51"
      );
      expect(
        screen.queryByText(/Latest progress couldn’t be saved for recovery/)
      ).toBeNull();
      h.unit = "km";
      view.rerender(tree());
      fireEvent.change(input, { target: { value: "" } });
      expect(
        readStoredRun("recording-test")?.manualDistanceDraft
      ).toBeUndefined();
      expect(
        document.getElementById("treadmill-distance-unit")
      ).toHaveTextContent("km");
      view.unmount();
      render(tree());
      await act(async () =>
        fireEvent.click(screen.getByRole("button", { name: "Resume run" }))
      );
      expect(
        screen.getByRole("textbox", { name: "Distance covered" })
      ).toHaveValue("");
    } finally {
      refused.mockRestore();
    }
  });

  it("clears the recovery draft on confirmed discard", async () => {
    const seed = saveInterruptedRun("active", { activityType: "manual" });
    expect(writeStoredRun("recording-test", { ...seed, points: [] })).toBe(
      true
    );
    render(tree());
    await act(async () =>
      fireEvent.click(screen.getByRole("button", { name: "Resume run" }))
    );
    fireEvent.change(
      screen.getByRole("textbox", { name: "Distance covered" }),
      { target: { value: "3.10" } }
    );
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    const confirmation = screen.getByRole("alertdialog", {
      name: "Discard this run?",
    });
    fireEvent.click(
      within(confirmation).getByRole("button", { name: "Discard" })
    );
    expect(readStoredRun("recording-test")).toBeNull();
    act(() => vi.advanceTimersByTime(5000));
    expect(readStoredRun("recording-test")).toBeNull();
  });

  it("starts a new manual run with an empty draft after replacing the previous run", async () => {
    const seed = saveInterruptedRun("active", { activityType: "manual" });
    expect(
      writeStoredRun("recording-test", {
        ...seed,
        points: [],
        manualDistanceDraft: { version: 1, raw: "3.10", unit: "mi" },
      })
    ).toBe(true);
    const view = render(tree());
    fireEvent.click(screen.getByRole("button", { name: "Start new run" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Discard and start new" })
    );
    expect(readStoredRun("recording-test")).toBeNull();
    await act(async () =>
      fireEvent.click(screen.getByRole("button", { name: "Easy run" }))
    );
    await skipCountdown();
    h.gps.error = "Permission denied";
    view.rerender(tree());
    // The page's GPS failure action starts a fresh manual entry.
    fireEvent.click(screen.getByRole("button", { name: /^Track without GPS/ }));
    expect(
      screen.getByRole("textbox", { name: "Distance covered" })
    ).toHaveValue("");
  });
});

/* Pgm8: the treadmill is where a run is done, so a treadmill run keeps its
   session's type ("long") with `place: "treadmill"`. Everything that asks
   "is this run on the GPS" reads the place too: such a run never starts
   the GPS, runs on the treadmill screen, and hands the summary its type
   and its place. A run stored before Pgm8 as `activityType: "treadmill"`
   is one too. */
describe("a run on the treadmill", () => {
  /** Stands in for the finish screen: what the run handed it. */
  function PlaceSummary() {
    const state = useLocation().state as {
      distance: number;
      runConfig: { activityType: string; place?: string };
    };
    return (
      <p>
        {`${state.runConfig.activityType} · ${state.runConfig.place ?? "outdoors"} · ${state.distance} m`}
      </p>
    );
  }

  it.each([
    [
      "a planned long run, since Pgm8",
      { activityType: "long" as const, place: "treadmill" as const },
      "long · treadmill · 6000 m",
    ],
    [
      "a treadmill run stored before Pgm8",
      // The treadmill was a run type then; it is no ActivityType now.
      {
        activityType:
          "treadmill" as unknown as StoredRun["config"]["activityType"],
      },
      "treadmill · outdoors · 6000 m",
    ],
  ])(
    "%s resumes without the GPS, on the treadmill screen",
    async (_name, config, handed) => {
      h.unit = "km";
      const { points: _trace, ...snapshot } = saveInterruptedRun(
        "active",
        config
      );
      expect(
        writeStoredRun("recording-test", { ...snapshot, points: [] })
      ).toBe(true);
      render(
        <MemoryRouter initialEntries={["/run"]}>
          <Routes>
            <Route path="/run" element={<Run />} />
            <Route path="/run-summary" element={<PlaceSummary />} />
          </Routes>
        </MemoryRouter>
      );
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Resume run" }));
      });
      const distance = screen.getByRole("textbox", {
        name: "Distance from treadmill",
      });
      expect(h.gpsCalls).not.toContain("start");
      // The outdoor run's sheet, with its Finish, is not there.
      expect(screen.queryByRole("button", { name: "Finish" })).toBeNull();
      fireEvent.change(distance, { target: { value: "6" } });
      await act(async () => {
        fireEvent.click(
          screen.getByRole("button", { name: "Save treadmill run" })
        );
      });
      expect(screen.getByText(handed)).toBeInTheDocument();
      expect(h.gpsCalls).not.toContain("start");
    }
  );
});

describe("manual structured coaching through the real player", () => {
  async function startIntervals(treadmill: boolean) {
    h.timer.elapsed = 0;
    const view = render(tree());
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "More options" }));
    });
    if (treadmill) {
      fireEvent.click(screen.getByRole("switch", { name: /^On a treadmill/ }));
    }
    fireEvent.click(
      screen.getByRole("button", {
        name: "Selected run type: Easy run. Tap to change.",
      })
    );
    fireEvent.click(
      within(screen.getByRole("dialog", { name: "Choose run type" })).getByRole(
        "button",
        { name: /^Intervals/ }
      )
    );
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", {
          name: treadmill ? "Start on the treadmill" : "Start intervals",
          hidden: true,
        })
      );
    });
    await skipCountdown();
    return view;
  }

  it("runs the displayed treadmill repeats, holds distance steps for explicit completion, and times recovery", async () => {
    h.unit = "km";
    const view = await startIntervals(true);
    expect(screen.getByText("Hard · Rep 1 of 5")).toBeInTheDocument();
    expect(screen.getByText(figureLine("1.00 km target"))).toBeInTheDocument();
    expect(h.gpsCalls).not.toContain("start");
    // Time passing cannot invent metres on the machine.
    h.timer.elapsed = 240;
    view.rerender(tree());
    expect(screen.getByText("Hard · Rep 1 of 5")).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Mark distance step complete" })
    );
    expect(screen.getByText("1:30")).toBeInTheDocument();
    h.timer.elapsed = 329;
    view.rerender(tree());
    expect(screen.getByText("0:01")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Pause run" }));
    expect(h.timer.isRunning).toBe(false);
    // A paused timer is held, so its recovery does not burn off.
    view.rerender(tree());
    expect(screen.getByText("0:01")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Resume run" }));
    h.timer.elapsed = 330;
    view.rerender(tree());
    expect(screen.getByText("1K")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Mark distance step complete" })
    ).toBeInTheDocument();
    // A runner may skip a step without declaring that they covered it.
    fireEvent.click(
      screen.getByRole("button", { name: "Skip to the next step" })
    );
    expect(screen.getByText("1:30")).toBeInTheDocument();
    fireEvent.change(
      screen.getByRole("textbox", { name: "Distance from treadmill" }),
      {
        target: { value: "2.75" },
      }
    );
    fireEvent.click(screen.getByRole("button", { name: "Save treadmill run" }));
    const payload = JSON.parse(
      screen.getByTestId("finish-payload").textContent!
    );
    expect(payload).toMatchObject({
      distance: 2750,
      points: [],
      workPortion: null,
    });
    expect(h.gpsCalls).not.toContain("start");
  });

  it("retains an ad-hoc interval session after GPS fallback and saves miles as metres with unknown work distance", async () => {
    h.gps.error = "Permission denied";
    h.gps.permissionState = "denied";
    await startIntervals(false);
    fireEvent.click(screen.getByRole("button", { name: /^Track without GPS/ }));
    expect(screen.getByText("Hard · Rep 1 of 5")).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Mark distance step complete" })
    );
    fireEvent.change(
      screen.getByRole("textbox", { name: "Distance covered" }),
      {
        target: { value: "3.1" },
      }
    );
    expect(screen.getByText("mi")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save manual run" }));
    const payload = JSON.parse(
      screen.getByTestId("finish-payload").textContent!
    );
    expect(payload.distance).toBeCloseTo(4988.9664, 6);
    expect(payload).toMatchObject({
      points: [],
      workPortion: null,
      runConfig: { activityType: "manual" },
    });
    expect(payload.runConfig.segments).toHaveLength(9);
  });
});

/* Home's and Train's strip offers a run left unsaved. Finish persists the
   review with the same run identity, so a restart does not resume recording. */
describe("a run picked up from the In progress strip", () => {
  function openAt(url: string) {
    return render(
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path="/run" element={<Run />} />
          <Route path="/run-summary" element={<Summary />} />
        </Routes>
      </MemoryRouter>
    );
  }

  it("carries on with the stored run without asking again", async () => {
    const snapshot = saveInterruptedRun("paused");
    h.gps.points = snapshot.points;
    await act(async () => {
      openAt("/run?resume=1");
    });
    expect(screen.queryByRole("button", { name: "Resume run" })).toBeNull();
    expect(
      screen.getByRole("button", { name: "Carry on" })
    ).toBeInTheDocument();
    expect(h.gpsCalls).toContain("appendPoints");
  });

  it("without the flag, still asks", async () => {
    saveInterruptedRun("paused");
    await act(async () => {
      openAt("/run");
    });
    expect(
      screen.getByRole("button", { name: "Resume run" })
    ).toBeInTheDocument();
  });

  it.each(["/run", "/run?resume=1"])(
    "sends a run left over six hours to its review from %s, and keeps it",
    async (url) => {
      saveInterruptedRun("active");
      vi.setSystemTime(T0 + 7 * 3_600_000);
      await act(async () => {
        openAt(url);
      });
      // The page used to open as if nothing had been recorded, the run gone.
      expect(screen.getByTestId("finish-payload")).toBeInTheDocument();
      expect(h.gpsCalls).not.toContain("start");
      expect(readStoredRun("recording-test")?.points).toHaveLength(2);
    }
  );

  it("hands the review the run's mile rows, cut from its whole trace", async () => {
    await resumeFromSnapshot("active");
    // Four miles at 3 m/s, a fix every ten metres.
    const trace = Array.from({ length: 645 }, (_, i) =>
      point(i * 10, T0 + (i * 10_000) / 3)
    );
    h.gps.points = trace;
    h.gps.distance = totalDistance(trace);
    fireEvent.click(screen.getByRole("button", { name: "Finish" }));
    const finish = JSON.parse(
      screen.getByTestId("finish-payload").textContent!
    );
    expect(finish.mileSplits.map((s: { time: number }) => s.time)).toEqual(
      Array.from({ length: 4 }, () => expect.closeTo(1609.344 / 3, 0))
    );
    expect(readStoredRun("recording-test")?.finish?.mileSplits).toHaveLength(4);
  });

  it("keeps a finished run stopped with a recoverable review and run ID", async () => {
    await resumeFromSnapshot("active");
    expect(h.timer.isRunning).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Finish" }));
    expect(screen.getByTestId("finish-payload")).toBeInTheDocument();
    expect(readStoredRun("recording-test")).toMatchObject({
      phase: "finished",
      isRunning: false,
      accumulatedSeconds: 600,
      finish: { elapsed: 600, finishedAt: expect.any(Number) },
      identity: {
        uid: "recording-test",
        runId: expect.any(String),
        sessionId: expect.any(String),
      },
    });
  });
});

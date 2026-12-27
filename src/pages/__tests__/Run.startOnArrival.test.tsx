/**
 * Home's Start goes straight into the run (owner, 2026-10-16: "Should open
 * then go"). Through the real Run page with device I/O stubbed: opened with
 * `?start=1`, the page starts the run it names and takes the flag off its
 * address, or shows itself when there is something to see first
 * (startOnArrival). Train's way in, with no flag, still opens the run's own
 * card. The GPS screen it starts on takes the run to the treadmill, which
 * the setup's switch did before Home's Start stopped passing through it.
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
import Run from "../Run";
import { localDateString, localWeekKey } from "@/lib/dateHelpers";
import {
  writeStoredRun,
  RUN_RESUME_SCHEMA_VERSION,
  type StoredRun,
} from "@/lib/runResumeStorage";
import { freeformPlanMetadata } from "@/lib/runPlanMetadata";
import type { ProgramState } from "@/features/program/programTypes";
import { FIRST_RUN_CHECK_MS } from "@/features/run/startOnArrival";
import { RUN } from "@/test/journeyScreens";
import { COACHES, DEFAULT_COACH } from "@/lib/coachVoice";

const RACE_GOAL = { distance: "10k", targetDate: "2099-04-18" };
const HOME_START = "/run?template=easy_30&scheduledRunId=runday_today&start=1";

const h = vi.hoisted(() => ({
  runMode: "race_prep",
  programState: null as unknown,
  gpsCalls: [] as string[],
  hint: { owed: false, loading: false, runCount: 0 },
  launchCardRenders: 0,
  pickerRenders: 0,
  gpsPermission: "prompt" as string,
  gpsError: null as string | null,
  native: false,
  openedSettings: 0,
  // Whose voice was chosen; undefined is an account never asked.
  coachVoice: "phone" as string | undefined,
  audioCues: undefined as boolean | undefined,
  saved: [] as object[],
  cueVoices: [] as unknown[],
}));

const visibility = vi.hoisted(() => ({
  onVisible: null as null | ((e: { hiddenDuration: number }) => void),
}));
vi.mock("@/hooks/useRunVisibility", () => ({
  useRunVisibility: (opts: {
    onVisible: (e: { hiddenDuration: number }) => void;
  }) => {
    visibility.onVisible = opts.onVisible;
  },
}));
vi.mock("@/lib/platform", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/platform")>()),
  isNativePlatform: () => h.native,
}));
vi.mock("@/lib/nativeLocationSettings", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/nativeLocationSettings")>()),
  openLocationSettings: async () => {
    h.openedSettings += 1;
  },
}));

/* Stable across renders, as the real hook's useCallbacks are. */
const gpsControls = {
  warm: () => {},
  cool: () => {},
  startAnyway: () => {},
  start: () => h.gpsCalls.push("start"),
  // No fix in hand at Start, as the real hook says with none from the
  // warm watch: the run waits on "Finding GPS" (Run25 call 2).
  startAwaitingFix: () => {
    h.gpsCalls.push("start");
    return false;
  },
  stop: () => h.gpsCalls.push("stop"),
  pause: () => {},
  resume: () => {},
  getPoints: () => [],
  getRejectedFixCount: () => 0,
  appendPoints: () => {},
};

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    profile: {
      uid: "arrival-test",
      runMode: h.runMode,
      raceGoal: RACE_GOAL,
      coachVoice: h.coachVoice,
      audioCues: h.audioCues,
    },
    updateProfile: async (data: object) => {
      h.saved.push(data);
      return { ok: true };
    },
  }),
  useUidForStorageKey: () => "arrival-test",
  useUid: () => "arrival-test",
}));
vi.mock("@/features/program/useProgram", () => ({
  useProgram: () => ({ programState: h.programState, loading: false }),
}));
vi.mock("@/hooks/useDistanceUnit", () => ({ useDistanceUnit: () => "km" }));
vi.mock("@/hooks/useLastRunType", () => ({ useLastRunType: () => null }));
// The first-run hint: owed to an account that has met the guide, and due
// once the read of its runs finds none.
vi.mock("@/hooks/useGuideHint", () => ({
  useGuideHint: () => ({
    allowed: true,
    owed: h.hint.owed,
    markSeen: () => {},
  }),
}));
vi.mock("@/hooks/useLifetimeRunStats", () => ({
  useLifetimeRunStats: () => ({
    loading: h.hint.loading,
    failed: false,
    runCount: h.hint.runCount,
  }),
}));
vi.mock("@/components/guide/GuideHint", () => ({
  default: ({ when }: { when: boolean }) =>
    when ? <p>First-run hint</p> : null,
}));
vi.mock("@/lib/weather", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/weather")>()),
  getCurrentWeather: vi.fn(async () => null),
}));
vi.mock("@/hooks/useGPS", () => ({
  useGPS: () => ({
    points: [],
    currentPoint: null,
    distance: 0,
    isTracking: false,
    error: h.gpsError,
    gpsAccuracy: null,
    permissionState: h.gpsPermission,
    signalQuality: "searching",
    lastFixAt: null,
    ...gpsControls,
  }),
}));
vi.mock("@/hooks/useRunTimer", () => ({
  useRunTimer: () => ({
    elapsed: 1800,
    isRunning: false,
    start: () => {},
    pause: () => {},
    resume: () => {},
    reset: () => {},
    rehydrate: () => {},
    recalcNow: () => {},
    formatTime: () => "30:00",
    getAccumulatedSeconds: () => 1800,
  }),
}));
vi.mock("@/hooks/useWakeLock", () => ({
  useWakeLock: () => ({ request: async () => {}, release: async () => {} }),
}));
vi.mock("@/hooks/useHeartRate", () => ({
  useHeartRate: () => ({ bpm: null }),
}));
vi.mock("@/hooks/useAudioCues", () => ({
  useAudioCues: (_on: boolean, _every: string, config: { voice: unknown }) => {
    h.cueVoices.push(config.voice);
    return {
      prime: () => {},
      speak: () => {},
      checkDistanceCue: () => {},
      checkTimeCue: () => {},
      checkPaceAlert: () => {},
      checkEasyCeiling: () => {},
      checkHalfway: () => {},
      checkFinal500: () => {},
    };
  },
}));
vi.mock("@/components/run/RunMapLazy", () => ({ default: () => null }));
vi.mock("@/components/run/RouteSetupSection", () => ({ default: () => null }));
vi.mock("@/components/run/ShoeSelector", () => ({ default: () => null }));
vi.mock("@/components/run/RunLaunchCard", () => ({
  default: ({ onStart }: { onStart: () => void }) => {
    h.launchCardRenders += 1;
    return <button onClick={onStart}>The run's card</button>;
  },
}));
vi.mock("@/components/run/RunTilePicker", () => ({
  default: () => {
    h.pickerRenders += 1;
    return <p>Run picker</p>;
  },
}));

/** Stands in for the finish screen: what the run handed it. */
function Summary() {
  const state = useLocation().state as {
    distance: number;
    runConfig: {
      activityType: string;
      place?: string;
      planMetadata?: { scheduledRunId: string | null };
    };
  };
  const { activityType, place, planMetadata } = state.runConfig;
  return (
    <p>
      {`${activityType} · ${place ?? "outdoors"} · ${planMetadata?.scheduledRunId ?? "no plan"} · ${state.distance} m`}
    </p>
  );
}

function Address() {
  return <p data-testid="address">{useLocation().search}</p>;
}

async function open(url: string) {
  await act(async () => {
    render(
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route
            path="/run"
            element={
              <>
                <Run />
                <Address />
              </>
            }
          />
          <Route path="/run-summary" element={<Summary />} />
        </Routes>
      </MemoryRouter>
    );
  });
}

/** Run27 (1): Start counts 3-2-1 first; the runner taps it away. A start
 *  that waits on a read comes once it ends, so it may take `timeout`. */
async function skipCountdown(timeout?: number) {
  const countdown = await screen.findByRole(
    "button",
    { name: "Start now" },
    timeout ? { timeout } : undefined
  );
  await act(async () => {
    fireEvent.click(countdown);
  });
}

function planTodaysEasyRun() {
  const today = new Date();
  h.programState = {
    runDays: [
      {
        id: "runday_today",
        dayIndex: today.getDay(),
        date: localDateString(today),
        weekKey: localWeekKey(today),
        templateId: "easy_30",
        type: "easy",
        completed: false,
        status: "planned",
      },
    ],
    runPlan: {
      mode: "race_prep",
      raceGoal: RACE_GOAL,
      totalWeeks: 12,
      currentWeek: 6,
    },
  } as unknown as ProgramState;
}

function saveInterruptedRun() {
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
    },
    startedAt: Date.now() - 600000,
    lastWriteAt: Date.now(),
    accumulatedSeconds: 360,
    isRunning: false,
    phase: "paused",
    points: [],
  };
  expect(writeStoredRun("arrival-test", snapshot)).toBe(true);
}

async function saveOnTheTreadmill(km: string) {
  fireEvent.change(screen.getByRole("textbox", { name: RUN.distance }), {
    target: { value: km },
  });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: RUN.saveTreadmill }));
  });
}

beforeEach(() => {
  localStorage.clear();
  h.runMode = "race_prep";
  h.programState = null;
  h.gpsCalls = [];
  h.hint = { owed: false, loading: false, runCount: 0 };
  h.launchCardRenders = 0;
  h.pickerRenders = 0;
  h.gpsPermission = "prompt";
  h.gpsError = null;
  h.native = false;
  h.openedSettings = 0;
  h.coachVoice = "phone";
  h.audioCues = undefined;
  h.saved = [];
  h.cueVoices = [];
});
afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe("a run started from Home", () => {
  it("starts the planned run as the page opens, with no second Start", async () => {
    planTodaysEasyRun();
    await open(HOME_START);
    // Run27 (1): the 3-2-1, which runs out by itself.
    expect(
      screen.getByRole("button", { name: "Start now" })
    ).toBeInTheDocument();
    expect(
      await screen.findByText("Finding GPS", undefined, { timeout: 4000 })
    ).toBeInTheDocument();
    expect(h.gpsCalls).toContain("start");
    expect(h.launchCardRenders).toBe(0);
    // Off the address, so going Back here from the summary, or a reload,
    // starts no other run.
    expect(screen.getByTestId("address")).toHaveTextContent(
      /^\?template=easy_30&scheduledRunId=runday_today$/
    );
  });

  it("starts a free run for a free runner, not the picker", async () => {
    h.runMode = "freeform";
    await open("/run?start=1");
    await skipCountdown();
    expect(screen.getByText("Finding GPS")).toBeInTheDocument();
    expect(h.pickerRenders).toBe(0);
    fireEvent.click(screen.getByRole("button", { name: RUN.gpsTreadmill }));
    await saveOnTheTreadmill("5");
    expect(
      screen.getByText("freerun · treadmill · no plan · 5000 m")
    ).toBeInTheDocument();
  });

  it("moves to the treadmill from the GPS screen, keeping the run's type and its plan", async () => {
    planTodaysEasyRun();
    await open(HOME_START);
    await skipCountdown();
    fireEvent.click(screen.getByRole("button", { name: RUN.gpsTreadmill }));
    expect(h.gpsCalls).toEqual(["start", "stop"]);
    await saveOnTheTreadmill("5");
    expect(
      screen.getByText("easy · treadmill · runday_today · 5000 m")
    ).toBeInTheDocument();
  });

  it("swaps a planned hard run to an easy run when opened with ?easier=1, keeping the plan link", async () => {
    const today = new Date();
    h.programState = {
      runDays: [
        {
          id: "runday_tempo",
          dayIndex: today.getDay(),
          date: localDateString(today),
          weekKey: localWeekKey(today),
          templateId: "tempo_20",
          type: "tempo",
          completed: false,
          status: "planned",
        },
      ],
      runPlan: {
        mode: "race_prep",
        raceGoal: RACE_GOAL,
        totalWeeks: 12,
        currentWeek: 6,
      },
    } as unknown as ProgramState;
    await open(
      "/run?template=tempo_20&type=tempo&scheduledRunId=runday_tempo&start=1&easier=1"
    );
    await skipCountdown();
    expect(screen.getByTestId("address")).toHaveTextContent(
      /^\?template=tempo_20&type=tempo&scheduledRunId=runday_tempo$/
    );
    fireEvent.click(screen.getByRole("button", { name: RUN.gpsTreadmill }));
    await saveOnTheTreadmill("5");
    expect(
      screen.getByText("easy · treadmill · runday_tempo · 5000 m")
    ).toBeInTheDocument();
  });

  it("goes back to the run's own card from the GPS screen's Cancel", async () => {
    planTodaysEasyRun();
    await open(HOME_START);
    await skipCountdown();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(
      screen.getByRole("button", { name: "The run's card" })
    ).toBeInTheDocument();
  });

  it("asks about an interrupted run instead of starting another", async () => {
    planTodaysEasyRun();
    saveInterruptedRun();
    await open(HOME_START);
    expect(
      screen.getByRole("button", { name: "Resume run" })
    ).toBeInTheDocument();
    expect(h.gpsCalls).not.toContain("start");
    expect(screen.getByTestId("address").textContent).not.toMatch(/start=/);
  });

  it("opens a first run on the run's card, where its hint is", async () => {
    planTodaysEasyRun();
    h.hint = { owed: true, loading: false, runCount: 0 };
    await open(HOME_START);
    expect(
      screen.getByRole("button", { name: "The run's card" })
    ).toBeInTheDocument();
    expect(screen.getByText("First-run hint")).toBeInTheDocument();
    expect(h.gpsCalls).not.toContain("start");
  });

  it("starts the run of an account owed the hint that has run before", async () => {
    planTodaysEasyRun();
    h.hint = { owed: true, loading: false, runCount: 4 };
    await open(HOME_START);
    await skipCountdown();
    expect(screen.getByText("Finding GPS")).toBeInTheDocument();
  });

  it("waits for a slow read of the runs only so long", async () => {
    planTodaysEasyRun();
    h.hint = { owed: true, loading: true, runCount: 0 };
    await open(HOME_START);
    // Neither started nor showing the run's card while it reads.
    expect(h.gpsCalls).not.toContain("start");
    expect(h.launchCardRenders).toBe(0);
    await skipCountdown(FIRST_RUN_CHECK_MS + 2000);
    expect(screen.getByText("Finding GPS")).toBeInTheDocument();
    expect(h.launchCardRenders).toBe(0);
  });
});

describe("a run whose location is refused", () => {
  function refuse() {
    h.gpsPermission = "denied";
    h.gpsError = "User denied Geolocation";
  }

  it("says location is off rather than that it is still searching", async () => {
    refuse();
    await open("/run?start=1");
    await skipCountdown();
    expect(screen.getByText("Location is off for Tropos")).toBeInTheDocument();
    expect(screen.queryByText("Finding GPS")).toBeNull();
    expect(
      screen.queryByText("Move to an open area away from buildings")
    ).toBeNull();
    expect(
      screen.getByRole("button", { name: /^Track without GPS/ })
    ).toBeInTheDocument();
  });

  it("opens the phone's settings from the app", async () => {
    refuse();
    h.native = true;
    await open("/run?start=1");
    await skipCountdown();
    fireEvent.click(screen.getByRole("button", { name: "Open Settings" }));
    expect(h.openedSettings).toBe(1);
  });

  it("offers no Settings button on the web, where there is none to open", async () => {
    refuse();
    await open("/run?start=1");
    await skipCountdown();
    expect(screen.queryByRole("button", { name: "Open Settings" })).toBeNull();
    expect(screen.getByText(/browser’s settings/)).toBeInTheDocument();
  });
});

describe("the note about time in the background", () => {
  it("leaves no timer behind when the screen closes while it shows", async () => {
    const pending = new Set<unknown>();
    const realSet = globalThis.setTimeout;
    const realClear = globalThis.clearTimeout;
    const setSpy = vi.spyOn(globalThis, "setTimeout").mockImplementation(((
      fn: () => void,
      ms?: number
    ) => {
      const id = realSet(() => {
        pending.delete(id);
        fn();
      }, ms);
      if (ms === 6000) pending.add(id);
      return id;
    }) as typeof setTimeout);
    const clearSpy = vi.spyOn(globalThis, "clearTimeout").mockImplementation(((
      id: unknown
    ) => {
      pending.delete(id);
      realClear(id as ReturnType<typeof setTimeout>);
    }) as typeof clearTimeout);
    try {
      await open("/run?start=1");
      act(() => visibility.onVisible?.({ hiddenDuration: 30 }));
      expect(pending.size).toBe(1);
      cleanup();
      expect(pending.size).toBe(0);
    } finally {
      setSpy.mockRestore();
      clearSpy.mockRestore();
    }
  });
});

describe("a run opened from Train", () => {
  it("opens on the run's own card, which starts it", async () => {
    planTodaysEasyRun();
    await open("/run?template=easy_30&scheduledRunId=runday_today");
    expect(h.gpsCalls).not.toContain("start");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "The run's card" }));
    });
    await skipCountdown();
    expect(screen.getByText("Finding GPS")).toBeInTheDocument();
  });
});

describe("the first run asks who is coaching", () => {
  const question = () =>
    screen.queryByRole("dialog", { name: RUN.coachQuestion });
  // jsdom ends no animation, so a closed sheet stays, marked closed, and
  // keeps the page behind it from the queries by role.
  const closed = () =>
    expect(question()).toHaveAttribute("data-state", "closed");
  const goNow = () =>
    act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Start now", hidden: true })
      );
    });
  const startFromSheet = () =>
    act(async () => {
      fireEvent.click(screen.getByRole("button", { name: RUN.coachStart }));
    });

  beforeEach(() => {
    h.coachVoice = undefined;
    planTodaysEasyRun();
  });

  it("asks before the run starts, then starts it in the voice chosen", async () => {
    await open(HOME_START);
    expect(question()).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Start now", hidden: true })
    ).not.toBeInTheDocument();
    expect(h.gpsCalls).toEqual([]);

    const [first, second] = screen.getAllByRole("radio");
    expect(first).toBeChecked();
    fireEvent.click(second);
    expect(second).toBeChecked();
    await startFromSheet();

    closed();
    expect(h.saved).toEqual([{ coachVoice: COACHES[1].id }]);
    expect(h.cueVoices.at(-1)).toBe(COACHES[1].id);
    await goNow();
    expect(h.gpsCalls).toContain("start");
  });

  it("starts with the first coach when the person just taps Start run", async () => {
    await open(HOME_START);
    await startFromSheet();
    expect(h.saved).toEqual([{ coachVoice: DEFAULT_COACH }]);
    await goNow();
    expect(h.gpsCalls).toContain("start");
  });

  it("says they are AI voices, and where to change the choice", async () => {
    await open(HOME_START);
    expect(question()).toHaveTextContent(/are AI voices/);
    expect(question()).toHaveTextContent(/in Settings, under Coach voice/);
  });

  it("asks nothing of someone who has chosen", async () => {
    h.coachVoice = "warm";
    await open(HOME_START);
    expect(question()).not.toBeInTheDocument();
    await skipCountdown();
    expect(h.cueVoices.at(-1)).toBe("warm");
    expect(h.saved).toEqual([]);
  });

  it("asks nothing for a run with voice cues off", async () => {
    h.audioCues = false;
    await open(HOME_START);
    expect(question()).not.toBeInTheDocument();
    await skipCountdown();
    expect(h.gpsCalls).toContain("start");
  });

  it("closed without an answer, starts nothing, keeps nothing and shows the run's card", async () => {
    await open(HOME_START);
    await act(async () => {
      fireEvent.keyDown(question()!, { key: "Escape" });
    });
    closed();
    expect(h.saved).toEqual([]);
    expect(h.gpsCalls).toEqual([]);
    // Its Start asks again.
    await act(async () => {
      fireEvent.click(screen.getByText("The run's card"));
    });
    expect(question()).toHaveAttribute("data-state", "open");
  });
});

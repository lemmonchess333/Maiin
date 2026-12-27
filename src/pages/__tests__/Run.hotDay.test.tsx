/**
 * A hot day where a run is started (heatAdjustment.ts, the owner's heat
 * adjustment), through the real Run page with device I/O stubbed. Home's
 * Start of a planned run on a hot day with something to offer shows the
 * run's card instead of starting; Adjust for heat starts the session from
 * the eased paces with the adjustment on the run, Clear gives back the
 * plan's; a swap starts an easy run of the session's minutes; an extreme
 * day shows its advice and still starts on Start; a heart-rate ceiling,
 * from a live source and a measured max, speaks over the ceiling. Any run
 * started on a hot day carries `hotDay` to the summary. A mild day, a run
 * with nothing to adjust and a slow weather read start as before.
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
import type { ProgramState } from "@/features/program/programTypes";
import { HEAT_CHECK_MS } from "@/features/run/startOnArrival";
import { racePaceLongTemplateId } from "@/lib/workoutTemplates";
import { heatEasedPaceTable } from "@/lib/heatAdjustment";
import { paceTableFromFitness, resolveSessionPaces } from "@/lib/runPaces";
import { RUN } from "@/test/journeyScreens";
import { restoreRealTimers } from "@/test/fakeTimers";
import { setDeviceLanguage } from "@/test/deviceLanguage";

const RACE_GOAL = { distance: "10k", targetDate: "2099-04-18" };
const HOME_EASY = "/run?template=easy_30&scheduledRunId=runday_today&start=1";
const HOME_TEMPO = "/run?template=tempo_30&scheduledRunId=runday_today&start=1";

/** 32°C at 70% humidity: a T+DP sum of about 168°F, well into hot. */
const HOT = {
  temperature: 32,
  feelsLike: 36,
  humidity: 70,
  windSpeed: 10,
  weatherCode: 0,
  description: "Clear sky",
};
/** 15°C at 50%: about 100°F, mild. */
const MILD = { ...HOT, temperature: 15, feelsLike: 15, humidity: 50 };
/** 36°C at 80%: about 192°F, past the table: hard running not advised. */
const EXTREME = { ...HOT, temperature: 36, feelsLike: 45, humidity: 80 };
/** A 25-minute 5K, confirmed: the plan's paces come from it. */
const FITNESS = { benchmark: { distanceM: 5000, timeS: 1500 }, vdot: null };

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
  weather: null as null | (() => Promise<unknown>),
  runFitness: null as unknown,
  maxHeartRate: null as number | null,
  hrLive: false,
  bpm: null as number | null,
  /** The max `useHeartRate` reads beats against: measured, else the age
   *  estimate. */
  hrMax: 0,
  easyHeartRate: vi.fn(),
  /** The run's clock; 1800 ends an easy 30's one step. */
  elapsed: 1800,
  spoken: [] as string[],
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
      runFitness: h.runFitness,
      maxHeartRate: h.maxHeartRate,
      coachVoice: "phone",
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
  getCurrentWeather: vi.fn(() => (h.weather ? h.weather() : null)),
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
    elapsed: h.elapsed,
    isRunning: false,
    start: () => {},
    pause: () => {},
    resume: () => {},
    reset: () => {},
    rehydrate: () => {},
    recalcNow: () => {},
    formatTime: () => "30:00",
    // The clock the page reads its seconds from: the second drawn, here.
    getAccumulatedSeconds: () => h.elapsed,
  }),
}));
vi.mock("@/hooks/useWakeLock", () => ({
  useWakeLock: () => ({ request: async () => {}, release: async () => {} }),
}));
vi.mock("@/lib/heartRateSource", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/heartRateSource")>()),
  // A fake live source: available where the test says, never streaming
  // (the hook below hands the run its beats).
  getHeartRateSource: () => ({
    available: h.hrLive,
    subscribe: () => ({ stop() {} }),
  }),
}));
vi.mock("@/hooks/useHeartRate", () => ({
  useHeartRate: () => ({
    bpm: h.bpm,
    maxHr: h.hrMax,
    maxHrSource: h.maxHeartRate ? "measured" : "estimate",
  }),
}));
vi.mock("@/hooks/useAudioCues", () => ({
  useAudioCues: () => ({
    prime: () => {},
    speak: (line: string) => h.spoken.push(line),
    checkDistanceCue: () => {},
    checkTimeCue: () => {},
    checkPaceAlert: () => {},
    checkEasyCeiling: () => {},
    checkEasyHeartRate: h.easyHeartRate,
    checkHalfway: () => {},
    checkFinal500: () => {},
  }),
}));
vi.mock("@/components/run/RunMapLazy", () => ({ default: () => null }));
vi.mock("@/components/run/RouteSetupSection", () => ({ default: () => null }));
vi.mock("@/components/run/ShoeSelector", () => ({ default: () => null }));
vi.mock("@/components/run/RunLaunchCard", () => ({
  default: ({
    onStart,
    heat,
    paceRange,
  }: {
    onStart: () => void;
    paceRange?: string | null;
    heat?: {
      level: string;
      line: string;
      coolest?: string | null;
      adjust?: {
        accepted: boolean;
        adjustedLine: string;
        onAccept: () => void;
        onClear: () => void;
      } | null;
      swap?: { line: string; label: string; onSwap: () => void } | null;
    } | null;
  }) => {
    h.launchCardRenders += 1;
    return (
      <>
        <button onClick={onStart}>The run's card</button>
        {heat && <p>{heat.line}</p>}
        {heat?.coolest && <p>{heat.coolest}</p>}
        {paceRange && <p>{`Range ${paceRange}`}</p>}
        {heat?.adjust &&
          (heat.adjust.accepted ? (
            <>
              <p>{heat.adjust.adjustedLine}</p>
              <button onClick={heat.adjust.onClear}>Clear adjustment</button>
            </>
          ) : (
            <button onClick={heat.adjust.onAccept}>Adjust for heat</button>
          ))}
        {heat?.swap && (
          <button onClick={heat.swap.onSwap}>{heat.swap.label}</button>
        )}
      </>
    );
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
    runConfig: {
      activityType: string;
      target: { type: string; value?: number };
      hotDay?: boolean;
      startWeather?: { temperatureC: number; dewPointC: number };
      heatAdjustment?: {
        from: number;
        to: number;
        effortOnly?: boolean;
        hrCeiling?: number;
      };
      planMetadata?: { scheduledRunId: string | null };
    };
  };
  const {
    activityType,
    target,
    hotDay,
    startWeather,
    heatAdjustment,
    planMetadata,
  } = state.runConfig;
  const adjusted = heatAdjustment
    ? `adjusted ${heatAdjustment.from}–${heatAdjustment.to}${heatAdjustment.effortOnly ? " by feel" : ""}${heatAdjustment.hrCeiling ? ` under ${heatAdjustment.hrCeiling} bpm` : ""}`
    : "not adjusted";
  return (
    <>
      <p>
        {`${activityType} · ${target.type} ${target.value ?? "-"} · ${hotDay ? "hot day" : "no hot day"} · ${adjusted} · ${planMetadata?.scheduledRunId ?? "no plan"}`}
      </p>
      <p data-testid="start-weather">
        {startWeather
          ? `${startWeather.temperatureC} °C, dew point ${startWeather.dewPointC} °C`
          : "no weather kept"}
      </p>
    </>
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

function planToday(templateId: string) {
  const today = new Date();
  h.programState = {
    runDays: [
      {
        id: "runday_today",
        dayIndex: today.getDay(),
        date: localDateString(today),
        weekKey: localWeekKey(today),
        templateId,
        type: templateId.startsWith("easy")
          ? "easy"
          : templateId.startsWith("long")
            ? "long"
            : "tempo",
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
  h.weather = null;
  h.runFitness = null;
  h.maxHeartRate = null;
  h.hrLive = false;
  h.bpm = null;
  h.hrMax = 0;
  h.easyHeartRate.mockReset();
  h.elapsed = 1800;
  h.spoken = [];
});
afterEach(() => {
  cleanup();
  localStorage.clear();
});

/** The run, moved to the treadmill from the GPS screen and saved, as the
 *  summary is handed it. */
async function finishOnTheTreadmill() {
  fireEvent.click(screen.getByRole("button", { name: RUN.gpsTreadmill }));
  await saveOnTheTreadmill("5");
}

async function tap(name: string | RegExp) {
  await act(async () => {
    fireEvent.click(await screen.findByRole("button", { name }));
  });
}

/** Run27 (1): Start counts 3-2-1 first; the runner taps it away. A start
 *  from Home comes once the weather is read, so it may take `timeout`. */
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

/** The tempo's pace from the eased table: 6–8% slower on HOT. */
function easedTempoPace() {
  const table = paceTableFromFitness(FITNESS);
  return resolveSessionPaces(
    "tempo",
    heatEasedPaceTable(table, { from: 0.06, to: 0.08 })
  ).targetPace!;
}

describe("a hot day, started from Home", () => {
  beforeEach(() => {
    h.runFitness = FITNESS;
  });

  it("shows the tempo's card with the offer and the swap, and starts nothing", async () => {
    planToday("tempo_30");
    h.weather = async () => HOT;
    await open(HOME_TEMPO);
    expect(
      await screen.findByText(
        "By a common rule of thumb, this heat slows the same effort by 6–8%."
      )
    ).toBeInTheDocument();
    expect(h.gpsCalls).not.toContain("start");
    expect(
      screen.getByRole("button", { name: "Adjust for heat" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Run easy instead" })
    ).toBeInTheDocument();
    // The start flag is off the address: a reload shows the card again.
    expect(screen.getByTestId("address")).toHaveTextContent(
      /^\?template=tempo_30&scheduledRunId=runday_today$/
    );
  });

  it("starts the tempo as planned when the offer isn't taken", async () => {
    planToday("tempo_30");
    h.weather = async () => HOT;
    await open(HOME_TEMPO);
    await tap("The run's card");
    await skipCountdown();
    await finishOnTheTreadmill();
    expect(
      screen.getByText(
        "tempo · pace 319 · hot day · not adjusted · runday_today"
      )
    ).toBeInTheDocument();
    // Eng3 call 4: the weather it started in goes with it.
    expect(screen.getByTestId("start-weather")).toHaveTextContent(
      "32 °C, dew point 25.8 °C"
    );
  });

  it("adjusts the tempo for heat: the eased pace as a range, then the run carries it", async () => {
    planToday("tempo_30");
    h.weather = async () => HOT;
    await open(HOME_TEMPO);
    await tap("Adjust for heat");
    // 5:19 /km eased 6–8%: shown as a range, never one pace.
    expect(
      screen.getByText("Adjusted for heat: work at 5:38–5:45 /km.")
    ).toBeInTheDocument();
    expect(screen.getByText("Range 5:38–5:45 /km")).toBeInTheDocument();
    await tap("The run's card");
    await skipCountdown();
    await finishOnTheTreadmill();
    expect(
      screen.getByText(
        `tempo · pace ${easedTempoPace()} · hot day · adjusted 0.06–0.08 · runday_today`
      )
    ).toBeInTheDocument();
  });

  it("clears the adjustment back to the plan's tempo", async () => {
    planToday("tempo_30");
    h.weather = async () => HOT;
    await open(HOME_TEMPO);
    await tap("Adjust for heat");
    await tap("Clear adjustment");
    await tap("The run's card");
    await skipCountdown();
    await finishOnTheTreadmill();
    expect(
      screen.getByText(
        "tempo · pace 319 · hot day · not adjusted · runday_today"
      )
    ).toBeInTheDocument();
  });

  it("swaps the tempo for an easy run of its 45 minutes", async () => {
    planToday("tempo_30");
    h.weather = async () => HOT;
    await open(HOME_TEMPO);
    await tap("Run easy instead");
    await skipCountdown();
    expect(screen.getByText("Finding GPS")).toBeInTheDocument();
    await finishOnTheTreadmill();
    expect(
      screen.getByText(
        "easy · time 2700 · hot day · not adjusted · runday_today"
      )
    ).toBeInTheDocument();
  });

  it("offers a long run with race-pace blocks as easy running all the way", async () => {
    const id = racePaceLongTemplateId("long_16k", "half")!;
    planToday(id);
    h.weather = async () => HOT;
    await open(`/run?template=${id}&scheduledRunId=runday_today&start=1`);
    await tap("Run it all easy");
    await skipCountdown();
    await finishOnTheTreadmill();
    expect(
      screen.getByText(
        "long · distance 16000 · hot day · not adjusted · runday_today"
      )
    ).toBeInTheDocument();
  });

  it("offers an easy run a slower easy limit", async () => {
    planToday("easy_30");
    h.weather = async () => HOT;
    await open(HOME_EASY);
    await tap("Adjust for heat");
    expect(
      screen.getByText(
        /^Adjusted for heat: keep easy running slower than \d+:\d{2} \/km\.$/
      )
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /instead$/ })).toBeNull();
  });

  it("starts the tempo straight away on a mild day, with no hot day on it", async () => {
    planToday("tempo_30");
    h.weather = async () => MILD;
    await open(HOME_TEMPO);
    await skipCountdown();
    expect(screen.getByText("Finding GPS")).toBeInTheDocument();
    expect(h.launchCardRenders).toBe(0);
    await finishOnTheTreadmill();
    expect(
      screen.getByText(
        "tempo · pace 319 · no hot day · not adjusted · runday_today"
      )
    ).toBeInTheDocument();
  });

  it("starts the tempo when the weather can't be read", async () => {
    planToday("tempo_30");
    h.weather = async () => null;
    await open(HOME_TEMPO);
    await skipCountdown();
    expect(screen.getByText("Finding GPS")).toBeInTheDocument();
    expect(h.launchCardRenders).toBe(0);
    // Eng3 call 4: no weather read, none kept.
    await finishOnTheTreadmill();
    expect(screen.getByTestId("start-weather")).toHaveTextContent(
      "no weather kept"
    );
  });

  it("waits for a slow weather read only so long, then starts the tempo", async () => {
    planToday("tempo_30");
    h.weather = () => new Promise(() => {});
    await open(HOME_TEMPO);
    expect(h.gpsCalls).not.toContain("start");
    expect(h.launchCardRenders).toBe(0);
    await skipCountdown(HEAT_CHECK_MS + 2000);
    expect(screen.getByText("Finding GPS")).toBeInTheDocument();
    expect(h.launchCardRenders).toBe(0);
  });
});

describe("today's coolest hour on the run's card (Run26 (5))", () => {
  /** Today at the hour given, on the device's clock. */
  function today(hour: number): Date {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), d.getDate(), hour);
  }
  let restoreLanguage: () => void = () => {};
  beforeEach(() => {
    h.runFitness = FITNESS;
    // 13:00 today, so the evening's hours are today's in every time zone.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(today(13));
    // A UK device: °C (jsdom reports en-US).
    restoreLanguage = setDeviceLanguage("en-GB");
  });
  afterEach(async () => {
    restoreLanguage();
    await restoreRealTimers();
  });

  it("names the coolest hour still ahead today beside the heat line", async () => {
    planToday("tempo_30");
    h.weather = async () => ({
      ...HOT,
      hours: [14, 16, 18, 20, 21, 22].map((hour) => ({
        at: today(hour).getTime(),
        temperature: hour === 21 ? 24 : 33,
        dewPoint: hour === 21 ? 20 : 24,
      })),
    });
    await open(HOME_TEMPO);
    expect(
      await screen.findByText("Coolest at 21:00, 24 °C against 32 °C now.")
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "By a common rule of thumb, this heat slows the same effort by 6–8%."
      )
    ).toBeInTheDocument();
  });

  it("names none where the weather has no hours, as a server that predates them answers", async () => {
    planToday("tempo_30");
    h.weather = async () => HOT;
    await open(HOME_TEMPO);
    expect(
      await screen.findByText(
        "By a common rule of thumb, this heat slows the same effort by 6–8%."
      )
    ).toBeInTheDocument();
    expect(screen.queryByText(/Coolest/)).toBeNull();
  });
});

describe("a hot day with nothing to adjust", () => {
  it("starts an easy run with no confirmed paces straight away, carrying the hot day", async () => {
    planToday("easy_30");
    h.weather = async () => HOT;
    await open(HOME_EASY);
    await skipCountdown();
    expect(screen.getByText("Finding GPS")).toBeInTheDocument();
    expect(h.launchCardRenders).toBe(0);
    await finishOnTheTreadmill();
    expect(
      screen.getByText(
        "easy · time 1800 · hot day · not adjusted · runday_today"
      )
    ).toBeInTheDocument();
  });
});

describe("an extreme day", () => {
  it("shows the run's card, advising against running outside, and Start still runs it", async () => {
    planToday("easy_30");
    h.weather = async () => EXTREME;
    await open(HOME_EASY);
    expect(
      await screen.findByText(
        "Running outside isn’t advised in this heat. If you go, run by feel."
      )
    ).toBeInTheDocument();
    expect(h.gpsCalls).not.toContain("start");
    await tap("The run's card");
    await skipCountdown();
    expect(screen.getByText("Finding GPS")).toBeInTheDocument();
  });

  it("adjusts a tempo to effort only: no pace target", async () => {
    h.runFitness = FITNESS;
    planToday("tempo_30");
    h.weather = async () => EXTREME;
    await open(HOME_TEMPO);
    await tap("Adjust for heat");
    expect(
      screen.getByText("Adjusted for heat: no pace targets, so run by feel.")
    ).toBeInTheDocument();
    await tap("The run's card");
    await skipCountdown();
    await finishOnTheTreadmill();
    expect(
      screen.getByText(
        "tempo · none - · hot day · adjusted 0.08–0.1 by feel · runday_today"
      )
    ).toBeInTheDocument();
  });
});

describe("a heart-rate ceiling, from a live source and a measured max", () => {
  beforeEach(() => {
    h.runFitness = FITNESS;
    h.hrLive = true;
    h.maxHeartRate = 190;
  });

  it("offers the tempo's ceiling in place of its paces, and speaks over it", async () => {
    planToday("tempo_30");
    h.weather = async () => HOT;
    await open(HOME_TEMPO);
    await tap("Adjust for heat");
    // The top of the tempo's zone, Z4, at a measured 190.
    expect(
      screen.getByText("Adjusted for heat: keep your heart rate under 171 bpm.")
    ).toBeInTheDocument();
    h.bpm = 178;
    await tap("The run's card");
    await skipCountdown();
    fireEvent.click(screen.getByRole("button", { name: RUN.gpsTreadmill }));
    await vi.waitFor(() =>
      expect(h.spoken).toContain("Heart rate over 171. Ease off.")
    );
    await saveOnTheTreadmill("5");
    expect(
      screen.getByText(
        `tempo · pace ${easedTempoPace()} · hot day · adjusted 0.06–0.08 under 171 bpm · runday_today`
      )
    ).toBeInTheDocument();
  });

  it("says nothing while no beats arrive, and offers no ceiling without a live source", async () => {
    planToday("tempo_30");
    h.weather = async () => HOT;
    await open(HOME_TEMPO);
    await tap("Adjust for heat");
    await tap("The run's card");
    await skipCountdown();
    fireEvent.click(screen.getByRole("button", { name: RUN.gpsTreadmill }));
    await saveOnTheTreadmill("5");
    expect(h.spoken.filter((line) => /Heart rate/.test(line))).toEqual([]);
    cleanup();

    h.hrLive = false;
    await open(HOME_TEMPO);
    await tap("Adjust for heat");
    expect(
      screen.getByText("Adjusted for heat: work at 5:38–5:45 /km.")
    ).toBeInTheDocument();
  });
});

/* Run24 (12): an easy run's heart-rate cue and heat's ceiling never both
   speak on one run. A run adjusted for heat is heat's to judge. */
describe("an easy run on heart rate, on a hot day", () => {
  beforeEach(() => {
    h.runFitness = FITNESS;
    h.bpm = 165;
    h.hrMax = 190;
    // Ten minutes into the easy 30, in its easy running.
    h.elapsed = 600;
  });

  it("speaks heat's line, not the easy cue, under heat's ceiling", async () => {
    h.hrLive = true;
    h.maxHeartRate = 190;
    planToday("easy_30");
    h.weather = async () => HOT;
    await open(HOME_EASY);
    await tap("Adjust for heat");
    // The top of easy running, 79% of a measured 190.
    expect(
      screen.getByText("Adjusted for heat: keep your heart rate under 150 bpm.")
    ).toBeInTheDocument();
    await tap("The run's card");
    await skipCountdown();
    fireEvent.click(screen.getByRole("button", { name: RUN.gpsTreadmill }));
    await vi.waitFor(() =>
      expect(h.spoken).toContain("Heart rate over 150. Ease off.")
    );
    expect(h.easyHeartRate).not.toHaveBeenCalled();
  });

  it("leaves a run adjusted with no ceiling to heat's eased pace", async () => {
    planToday("easy_30");
    h.weather = async () => HOT;
    await open(HOME_EASY);
    await tap("Adjust for heat");
    await tap("The run's card");
    await skipCountdown();
    await finishOnTheTreadmill();
    expect(screen.getByText(/hot day · adjusted/)).toBeInTheDocument();
    expect(h.easyHeartRate).not.toHaveBeenCalled();
  });

  it("holds an easy run not adjusted for heat to the same ceiling", async () => {
    h.maxHeartRate = 190;
    planToday("easy_30");
    h.weather = async () => HOT;
    await open(HOME_EASY);
    await tap("The run's card");
    await skipCountdown();
    fireEvent.click(screen.getByRole("button", { name: RUN.gpsTreadmill }));
    await vi.waitFor(() => expect(h.easyHeartRate).toHaveBeenCalled());
    expect(h.easyHeartRate.mock.calls[0].slice(0, 2)).toEqual([165, 150]);
  });
});

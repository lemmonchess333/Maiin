/**
 * The run page left open overnight. iOS keeps the app in memory, so the
 * page is still there in the morning, and it offered yesterday's run:
 * starting it recorded yesterday's session and left today's undone.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { restoreRealTimers } from "@/test/fakeTimers";
import Run from "../Run";
import type { ProgramState } from "@/features/program/programTypes";

const RACE_GOAL = { distance: "10k", targetDate: "2099-04-18" };
const profile = {
  uid: "launch-test",
  runMode: "race_prep",
  raceGoal: RACE_GOAL,
};
const day = (date: string, dayIndex: number, templateId: string) => ({
  id: `runday_${date}`,
  dayIndex,
  date,
  weekKey: "2026-09-21",
  templateId,
  completed: false,
  status: "planned" as const,
});
const MONDAY = day("2026-09-21", 1, "easy_40");
const TUESDAY = day("2026-09-22", 2, "easy_30");
const WEDNESDAY = day("2026-09-23", 3, "tempo_20");

const h = vi.hoisted(() => ({ programState: null as unknown }));

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ profile }),
  useUidForStorageKey: () => "launch-test",
  useUid: () => "launch-test",
}));
vi.mock("@/features/program/useProgram", () => ({
  useProgram: () => ({ programState: h.programState, loading: false }),
}));
vi.mock("@/hooks/useDistanceUnit", () => ({ useDistanceUnit: () => "km" }));
vi.mock("@/hooks/useLastRunType", () => ({ useLastRunType: () => null }));
vi.mock("@/hooks/useGPS", () => ({
  useGPS: () => ({
    points: [],
    distance: 0,
    stop: vi.fn(),
    currentPoint: null,
  }),
}));
vi.mock("@/hooks/useRunTimer", () => ({
  useRunTimer: () => ({
    elapsed: 0,
    isRunning: false,
    formatTime: () => "0:00",
  }),
}));
vi.mock("@/hooks/useWakeLock", () => ({
  useWakeLock: () => ({ request: vi.fn(), release: vi.fn() }),
}));
vi.mock("@/hooks/useHeartRate", () => ({
  useHeartRate: () => ({ bpm: null }),
}));
vi.mock("@/hooks/useAudioCues", () => ({ useAudioCues: () => ({}) }));
vi.mock("@/hooks/useSessionPlayer", () => ({
  useSessionPlayer: () => ({ state: { index: 0 }, segments: [] }),
}));
vi.mock("@/components/run/RunMapLazy", () => ({ default: () => null }));
vi.mock("@/components/run/RouteSetupSection", () => ({ default: () => null }));
vi.mock("@/components/run/RunLaunchCard", () => ({
  default: ({ workout }: { workout: { id: string } }) => (
    <p data-testid="offered">{workout.id}</p>
  ),
}));

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 8, 22, 21, 0) });
  h.programState = {
    runDays: [MONDAY, TUESDAY, WEDNESDAY],
    runPlan: {
      mode: "race_prep",
      raceGoal: RACE_GOAL,
      totalWeeks: 12,
      currentWeek: 6,
    },
  } as unknown as ProgramState;
});
afterEach(async () => {
  cleanup();
  localStorage.clear();
  await restoreRealTimers();
});

function open(search: string) {
  render(
    <MemoryRouter initialEntries={[`/run${search}`]}>
      <Routes>
        <Route path="/run" element={<Run />} />
      </Routes>
    </MemoryRouter>
  );
}
const offered = () => screen.getByTestId("offered").textContent;
/** The phone picked up the next morning, the app still in memory. */
const nextMorning = () =>
  act(() => {
    vi.setSystemTime(new Date(2026, 8, 23, 7, 0));
    window.dispatchEvent(new Event("focus"));
  });

describe("the run page left open overnight", () => {
  it("offers the new day's planned run", () => {
    open("");
    expect(offered()).toBe("easy_30");
    nextMorning();
    expect(offered()).toBe("tempo_20");
  });

  it("offers it too when a card had pinned the day before's", () => {
    open("?template=easy_30&scheduledRunId=runday_2026-09-22");
    expect(offered()).toBe("easy_30");
    nextMorning();
    expect(offered()).toBe("tempo_20");
  });

  it("keeps a missed day's run picked up from the plan", () => {
    open("?template=easy_40&scheduledRunId=runday_2026-09-21");
    expect(offered()).toBe("easy_40");
    nextMorning();
    expect(offered()).toBe("easy_40");
  });
});

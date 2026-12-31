/**
 * The Run screen's launch card names a long run's race-pace finish
 * (Run21 (2)), by the gate that gave the run its race-pace block, on the
 * same inputs, and gives it its reason.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import Run from "../Run";
import { localDateString, localWeekKey } from "@/lib/dateHelpers";
import type { ProgramState } from "@/features/program/programTypes";

let profile: Record<string, unknown> = {};
let programState: ProgramState | null = null;

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ profile }),
  useUidForStorageKey: () => "launch-test",
  useUid: () => "launch-test",
}));
vi.mock("@/features/program/useProgram", () => ({
  useProgram: () => ({ programState, loading: false }),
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
  default: ({
    purpose,
    racePace,
    prefill,
  }: {
    purpose?: string | null;
    prefill: unknown;
    racePace?: { kind: string } | null;
  }) => (
    <div>
      <p data-testid="finish">{racePace?.kind ?? "none"}</p>
      <p data-testid="purpose">{purpose}</p>
      <p data-testid="prefill">{JSON.stringify(prefill)}</p>
    </div>
  ),
}));

afterEach(() => {
  cleanup();
  programState = null;
  localStorage.clear();
});

/** Today's run, in week 6 of a 10-week half plan: the build. */
function launchLong(
  targetTimeS?: number,
  templateId = "long_15k",
  type = "long",
  tier: "pro" | "free" = "pro",
  more: { profile?: object; runPlan?: object } = {}
) {
  const today = new Date();
  const raceGoal = { distance: "half", targetDate: "2099-04-18" };
  profile = {
    // A half marathon plan in its sixth week is Pro (whole-app grill Q85);
    // a free account's planned runs open as free runs.
    subscriptionTier: tier,
    uid: "launch-test",
    runMode: "race_prep",
    raceGoal: { ...raceGoal, ...(targetTimeS ? { targetTimeS } : {}) },
    ...more.profile,
  };
  programState = {
    runDays: [
      {
        id: "runday_today",
        dayIndex: today.getDay(),
        date: localDateString(today),
        weekKey: localWeekKey(today),
        templateId,
        type,
        completed: false,
        status: "planned",
      },
    ],
    runPlan: {
      mode: "race_prep",
      raceGoal,
      totalWeeks: 10,
      currentWeek: 5,
      ...more.runPlan,
    },
  } as unknown as ProgramState;
  render(
    <MemoryRouter
      initialEntries={[
        `/run?template=${templateId}&scheduledRunId=runday_today`,
      ]}
    >
      <Routes>
        <Route path="/run" element={<Run />} />
      </Routes>
    </MemoryRouter>
  );
  // A free account past the plan's first week gets no planned-run launch
  // card at all (Q85): its run opens as a free run.
  if (tier === "free") {
    return {
      finish: screen.queryByTestId("finish")?.textContent ?? null,
      purpose: "",
    };
  }
  return {
    prefill: screen.getByTestId("prefill").textContent ?? "",
    finish: screen.getByTestId("finish").textContent,
    purpose: screen.getByTestId("purpose").textContent ?? "",
  };
}

describe("Run launch card — race pace in a long run is the plan's alone (Eng1 call 12)", () => {
  it("launches a plain build long run with no race-pace finish, with a goal time too", () => {
    // It played the last 5 of its 15 km at the goal pace.
    const { finish, purpose } = launchLong(6330);
    expect(finish).toBe("none");
    expect(purpose).toMatch(/^The week’s anchor run/);
  });

  it("launches the plan's race-pace long run with its blocks at the goal pace", () => {
    const { finish, purpose } = launchLong(6330, "long_16k_hmp", "long");
    expect(finish).toBe("blocks");
    expect(purpose).toMatch(/rehearses race pace/);
  });

  it("names a tempo at the goal pace, and why it's in the week", () => {
    const { finish, purpose } = launchLong(6330, "tempo_20", "tempo");
    expect(finish).toBe("tempo");
    expect(purpose).toMatch(/what race pace feels like/);
  });

  it("a free account past the plan's first week runs it as a free run (Q85)", () => {
    const { finish } = launchLong(6330, "long_15k", "long", "free");
    expect(finish).toBeNull();
  });

  it("names none without a goal time", () => {
    const { finish, purpose } = launchLong();
    expect(finish).toBe("none");
    expect(purpose).toMatch(/^The week’s anchor run/);
  });
});

describe("Run launch card — the first hard session back from three weeks off (F3)", () => {
  const paced = {
    profile: {
      runFitness: {
        benchmark: { distanceM: 5000, timeS: 1500 },
        vdot: 38.3,
        source: "race",
        updatedAt: "2026-09-01T00:00:00.000Z",
        pendingConfirmation: false,
      },
    },
  };
  const back = {
    ...paced,
    runPlan: {
      comingBack: {
        lastRun: "2020-01-01",
        back: localDateString(new Date(Date.now() - 8 * 86_400_000)),
        daysOff: 60,
        before: {
          longestKm: 14,
          longestMinutes: 80,
          otherMinutes: 90,
          ranHard: true,
          backToBack: false,
        },
      },
    },
  };

  it("sets no pace and says to go by feel", () => {
    const plain = launchLong(undefined, "tempo_20", "tempo", "pro", paced);
    expect(plain.prefill).toMatch(/"paceTarget"|"type":"pace"/);
    expect(plain.prefill).not.toContain("byFeel");
    cleanup();
    const first = launchLong(undefined, "tempo_20", "tempo", "pro", back);
    expect(first.prefill).toContain('"byFeel":true');
    expect(first.prefill).not.toMatch(/"paceTarget"|"type":"pace"/);
    expect(first.purpose).toMatch(/^Your first harder run since your break/);
  });

  // Train and Home said by feel here, and the run set the pace of repeats
  // that name their own.
  it("sets no pace on repeats at 5K pace either", () => {
    const plain = launchLong(
      undefined,
      "5k_pace_4x800",
      "intervals",
      "pro",
      paced
    );
    expect(plain.prefill).toMatch(/"pacePinned":true/);
    cleanup();
    const first = launchLong(
      undefined,
      "5k_pace_4x800",
      "intervals",
      "pro",
      back
    );
    expect(first.prefill).toContain('"byFeel":true');
    expect(first.prefill).not.toMatch(/"paceTarget"|"pacePinned"|"workPace"/);
    expect(first.purpose).toMatch(/^Your first harder run since your break/);
  });

  it("keeps the runner's own goal pace on a tempo at it", () => {
    // 1:55:00, near what a 25:00 5K gives for a half.
    const goal = launchLong(6900, "tempo_20", "tempo", "pro", back);
    expect(goal.finish).toBe("tempo");
    expect(goal.prefill).not.toContain("byFeel");
  });
});

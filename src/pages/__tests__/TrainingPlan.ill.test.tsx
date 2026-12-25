// @vitest-environment jsdom
/**
 * Your plan while the person is ill (D2): the lifts wait with the runs. The
 * page names the next lift and offers no Start, as Train does. It offered
 * one, over the notice to rest, and the button started the workout.
 */
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { UserProfile } from "@/lib/auth";
import type { ProgramState } from "@/features/program/programTypes";
import { localDateString, localWeekKey } from "@/lib/dateHelpers";
import TrainingPlan from "../TrainingPlan";

const h = vi.hoisted(() => ({
  profile: null as unknown,
  programState: null as unknown,
}));

vi.mock("@/lib/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth")>()),
  useAuth: () => ({
    profile: h.profile,
    user: { uid: "u1" },
    updateProfile: vi.fn(),
  }),
}));

vi.mock("@/features/program/useProgram", () => ({
  useProgram: () => ({
    programState: h.programState,
    loading: false,
    readiness: "ready",
    refreshProgram: vi.fn(async () => {}),
    moveRunDay: vi.fn(),
    refreshRunSchedule: vi.fn(),
    regenerateProgram: vi.fn(),
    recentLayoff: null,
    recentRuns: [],
  }),
}));

vi.mock("@/hooks/useSavedSessions", () => ({
  useSavedSessions: () => ({
    items: [],
    loading: false,
    failed: false,
    refresh: vi.fn(),
  }),
}));

vi.mock("@/hooks/useClaimMapForProgram", () => ({
  useClaimMapForProgram: () => ({
    claimMap: new Map(),
    longRunOffer: null,
    unclaimedByDate: new Map(),
    runs: [],
    loading: false,
    failed: false,
    evidenceReady: true,
    refresh: vi.fn(),
  }),
}));

vi.mock("@/hooks/useSessionsInFlight", () => ({
  useSessionsInFlight: () => ({
    drafts: [],
    run: null,
    routines: [],
    refresh: vi.fn(),
  }),
}));

vi.mock("@/features/program/usePlanShape", () => ({
  usePlanShape: () => ({ outline: null, shape: null }),
}));

vi.mock("@/components/program/ProgramOfflineBanner", () => ({
  default: () => null,
}));

vi.mock("@/features/program/useMondayLiftLine", () => ({
  useMondayLiftLine: () => null,
}));

afterEach(cleanup);

function open(kind: "ill" | "stopped" | null) {
  const today = new Date();
  const [date, weekKey] = [localDateString(today), localWeekKey(today)];
  h.profile = {
    uid: "u1",
    runMode: "race_prep",
    weeklyRunDaysTarget: 1,
    weeklyWorkoutsTarget: 1,
    weekSchedule: [0, 1, 2, 3, 4, 5, 6].map((day) => ({
      day,
      type: day === today.getDay() ? "lift" : "rest",
    })),
  } as unknown as UserProfile;
  h.programState = {
    goal: "recomp",
    currentPhase: "base",
    weekNumber: 3,
    liftWeekKey: weekKey,
    splitType: "full_body",
    workouts: [
      {
        dayName: "Full Body A",
        dayType: "lift",
        completed: false,
        exercises: [],
      },
    ],
    runDays: [],
    runPlan: kind
      ? { pause: { kind, since: date, askedWeek: weekKey } }
      : undefined,
    updatedAt: 0,
    settings: { autoProgression: true, smallPlates: false },
    weekHistory: [],
  } as unknown as ProgramState;
  render(
    <MemoryRouter initialEntries={["/program/plan"]}>
      <TrainingPlan />
    </MemoryRouter>
  );
}

const startButton = () =>
  screen.queryByRole("button", { name: "Start workout" });

it("names the next lift and offers no Start while the lifts wait", () => {
  open("ill");
  expect(screen.getByText("Next lift")).toBeInTheDocument();
  expect(screen.getByText("Rest until you’re better")).toBeInTheDocument();
  expect(startButton()).toBeNull();
});

it("offers Start when only the runs are off, or nothing is said", () => {
  open("stopped");
  expect(screen.getByText("Your runs are off")).toBeInTheDocument();
  expect(startButton()).toBeEnabled();
  cleanup();
  open(null);
  expect(startButton()).toBeEnabled();
});

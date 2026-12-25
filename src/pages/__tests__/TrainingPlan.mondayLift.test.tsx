// @vitest-environment jsdom
/**
 * Your plan's "Move a run" says what Monday's lift does beside a long run
 * put on it (`useMondayLiftLine`): the page hands the line to the sheet.
 */
import { expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { UserProfile } from "@/lib/auth";
import type { ProgramState } from "@/features/program/programTypes";
import { addLocalDays, localDateString, localWeekKey } from "@/lib/dateHelpers";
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

const LINE = "Monday’s lift becomes Upper, and Lower moves later in the week.";
vi.mock("@/features/program/useMondayLiftLine", () => ({
  useMondayLiftLine: () => LINE,
}));

vi.mock("@/components/program/plan/MoveRunSheet", () => ({
  default: ({ mondayLift }: { mondayLift?: string | null }) => (
    <p data-testid="move-sheet">{mondayLift}</p>
  ),
}));

it("hands the move sheet what Monday's lift does", () => {
  const today = new Date();
  const [date, weekKey] = [localDateString(today), localWeekKey(today)];
  // A day of this week other than today, so the run can go on one.
  const other = addLocalDays(today, today.getDay() === 0 ? -1 : 1).getDay();
  h.profile = {
    uid: "u1",
    runMode: "race_prep",
    raceGoal: {
      distance: "10k",
      targetDate: localDateString(addLocalDays(today, 60)),
    },
    weeklyRunDaysTarget: 1,
    weeklyWorkoutsTarget: 1,
    weekSchedule: [0, 1, 2, 3, 4, 5, 6].map((day) => ({
      day,
      type: day === today.getDay() ? "run" : day === other ? "lift" : "rest",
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
    runDays: [
      {
        id: "easy",
        date,
        weekKey,
        dayIndex: today.getDay(),
        templateId: "easy_30",
        type: "easy",
        status: "planned",
        completed: false,
      },
    ],
    updatedAt: 0,
    settings: { autoProgression: true, smallPlates: false },
    weekHistory: [],
  } as unknown as ProgramState;
  render(
    <MemoryRouter initialEntries={["/program/plan"]}>
      <TrainingPlan />
    </MemoryRouter>
  );
  fireEvent.click(screen.getByRole("button", { name: "Move a run" }));
  expect(screen.getByTestId("move-sheet")).toHaveTextContent(LINE);
});

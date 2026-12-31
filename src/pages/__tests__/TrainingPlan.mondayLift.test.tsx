// @vitest-environment jsdom
/**
 * What Your plan hands its parts about the lifts: its "Move a run" sheet,
 * what Monday's lift does beside a long run put on it (`useMondayLiftLine`),
 * and its chart, the rule for the plan's lighter weeks.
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
  outline: null as unknown,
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
  usePlanShape: () => ({ outline: h.outline, shape: null }),
}));

vi.mock("@/components/program/PlanShapeChart", () => ({
  default: ({ rule }: { rule: string | null }) => (
    <p data-testid="chart-rule">{rule}</p>
  ),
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

/** A race plan with an easy run today and `liftDays` full-body days. */
function plan(liftDays: number) {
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
    workouts: Array.from({ length: liftDays }, (_, i) => ({
      dayName: `Full Body ${"ABC"[i]}`,
      dayType: "lift",
      completed: false,
      exercises: [],
    })),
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
    runPlan: { mode: "race_prep" },
  } as unknown as ProgramState;
}

const openPlan = () =>
  render(
    <MemoryRouter initialEntries={["/program/plan"]}>
      <TrainingPlan />
    </MemoryRouter>
  );

it("hands the move sheet what Monday's lift does", () => {
  plan(1);
  openPlan();
  fireEvent.click(screen.getByRole("button", { name: "Move a run" }));
  expect(screen.getByTestId("move-sheet")).toHaveTextContent(LINE);
});

it("says when the lighter weeks fall only where the plan has some", () => {
  h.outline = {
    kind: "race",
    distance: "10k",
    totalWeeks: 1,
    now: 0,
    slots: [
      {
        weekKey: localWeekKey(new Date()),
        number: 1,
        when: "now",
        phase: "build",
        raceWeek: false,
        runStepBack: false,
      },
    ],
  };
  const ruleFor = (liftDays: number, experience: string) => {
    plan(liftDays);
    h.profile = { ...(h.profile as UserProfile), experience };
    const { unmount } = openPlan();
    const rule = screen.getByTestId("chart-rule").textContent;
    unmount();
    return rule;
  };
  expect(ruleFor(3, "intermediate")).toBe(
    "Your lighter weeks fall on your run plan’s easier weeks, with fewer sets at the same weights."
  );
  // "Your plan schedules none on two lift days a week" named nothing here.
  expect(ruleFor(2, "intermediate")).toBe("");
  expect(ruleFor(3, "beginner")).toBe("");
});

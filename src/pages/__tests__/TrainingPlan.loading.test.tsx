// @vitest-environment jsdom
/**
 * Your plan holds its layout while it loads.
 *
 * The page paints from the phone's copy of the plan, then checks the plan
 * with the server and reads the week's saved sessions. Each answer used to
 * move the page: the "Checking the latest plan…" row above it closed up
 * (36 px), the next lift's Start button turned up (56 px), every day said
 * "Loading activities" over a second line whatever the day held, and
 * today's rest day grew its Add activity line. The page now draws every
 * block it will have from the first paint, so the claim here is that the
 * page still loading and the page loaded have the same blocks.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { UserProfile } from "@/lib/auth";
import type { ProgramState, WorkoutDay } from "@/features/program/programTypes";
import TrainingPlan from "../TrainingPlan";

const h = vi.hoisted(() => ({
  readiness: "pending" as "pending" | "ready" | "failed",
  evidenceLoading: true,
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
    readiness: h.readiness,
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
    loading: h.evidenceLoading,
    failed: false,
    refresh: vi.fn(),
  }),
}));

vi.mock("@/hooks/useClaimMapForProgram", () => ({
  useClaimMapForProgram: () => ({
    claimMap: new Map(),
    unclaimedByDate: new Map(),
    runs: [],
    loading: h.evidenceLoading,
    failed: false,
    evidenceReady: !h.evidenceLoading,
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

const lift = (dayName: string): WorkoutDay => ({
  dayName,
  dayType: "lift",
  completed: false,
  exercises: [],
});

/** Lifts on four days and rest on three, today among the rest days: the
 *  week has a row with a session, a rest row and today's rest row. */
function week(): { profile: UserProfile; programState: ProgramState } {
  const today = new Date().getDay();
  const rest = new Set([today, (today + 2) % 7, (today + 4) % 7]);
  return {
    profile: {
      uid: "u1",
      displayName: "Example",
      weeklyWorkoutsTarget: 4,
      weekSchedule: [1, 2, 3, 4, 5, 6, 0].map((day) => ({
        day,
        type: rest.has(day) ? "rest" : "lift",
      })),
    } as unknown as UserProfile,
    programState: {
      goal: "recomp",
      currentPhase: "base",
      weekNumber: 3,
      splitType: "upper_lower",
      workouts: [
        lift("Upper A"),
        lift("Lower A"),
        lift("Upper B"),
        lift("Lower B"),
      ],
      updatedAt: 0,
      settings: { autoProgression: true, smallPlates: false },
      weekHistory: [],
    } as unknown as ProgramState,
  };
}

function open() {
  return render(
    <MemoryRouter initialEntries={["/program/plan"]}>
      <TrainingPlan />
    </MemoryRouter>
  );
}

/** Each day's blocks: its session rows, its rest line, its Add activity
 *  line. What a day is made of, whatever the words say. */
function dayBlocks(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll("ol > li")).map((li) =>
    [
      `rows:${li.querySelectorAll(".flex-1.min-h-\\[44px\\]").length}`,
      `rest:${li.querySelectorAll("p.text-base.font-bold").length}`,
      `add:${li.querySelectorAll("p.mt-1.flex").length}`,
    ].join(" ")
  );
}

beforeEach(() => {
  localStorage.clear();
  const { profile, programState } = week();
  h.profile = profile;
  h.programState = programState;
  h.readiness = "pending";
  h.evidenceLoading = true;
});

describe("Your plan, while it loads", () => {
  it("draws the blocks the loaded page has", () => {
    const loading = open();
    const whileLoading = dayBlocks(loading.container);
    const startWhileLoading = screen.getByRole("button", {
      name: "Start workout",
    });
    loading.unmount();

    h.readiness = "ready";
    h.evidenceLoading = false;
    const loaded = open();
    expect(whileLoading).toEqual(dayBlocks(loaded.container));
    // The week this fixture gives: session days, rest days, and today.
    expect(whileLoading).toContain("rows:1 rest:0 add:0");
    expect(whileLoading).toContain("rows:0 rest:1 add:0");
    expect(whileLoading).toContain("rows:0 rest:1 add:1");
    expect(startWhileLoading).toBeDisabled();
    expect(screen.getByRole("button", { name: "Start workout" })).toBeEnabled();
  });

  it("says the plan is being checked in the header's line, not in a row of its own", () => {
    const { container } = open();
    const header = container.querySelector("header")!;
    expect(
      within(header).getByText("Checking the latest plan…")
    ).toHaveAttribute("role", "status");
    // The week's line keeps its place under it, unseen, so the header is
    // one height when the two swap.
    expect(within(header).getByText(/Lift week 3/)).toHaveClass("invisible");
  });

  it("says the week once the plan is checked", () => {
    h.readiness = "ready";
    const { container } = open();
    const header = container.querySelector("header")!;
    expect(within(header).getByText(/Lift week 3/)).not.toHaveClass(
      "invisible"
    );
    expect(within(header).getByText("Checking the latest plan…")).toHaveClass(
      "invisible"
    );
    expect(screen.queryByRole("status", { name: /Checking/ })).toBeNull();
  });

  it("keeps a held row's words unseen and out of reach", () => {
    const { container } = open();
    // No day says it is loading: the line above the list does, once.
    expect(screen.queryByText("Loading activities")).toBeNull();
    expect(screen.getByText("Loading saved activities…")).toBeInTheDocument();
    const list = container.querySelector("ol")!;
    // Nothing in the list opens anything until the sessions are read: a
    // held row may not be the session the day turns out to have.
    expect(within(list).queryAllByRole("link")).toHaveLength(0);
    for (const row of list.querySelectorAll(".flex-1.min-h-\\[44px\\]")) {
      expect(row).toHaveAttribute("aria-hidden", "true");
    }
    const rest = within(list).getAllByText("Rest day");
    expect(rest).toHaveLength(3);
    for (const words of rest) expect(words).toHaveClass("invisible");
  });

  it("opens the rows once the sessions are read", () => {
    h.readiness = "ready";
    h.evidenceLoading = false;
    const { container } = open();
    const list = container.querySelector("ol")!;
    expect(within(list).getAllByRole("link").length).toBeGreaterThan(0);
    expect(list.querySelector(".ds-skeleton")).toBeNull();
    for (const words of within(list).getAllByText("Rest day")) {
      expect(words.closest(".invisible")).toBeNull();
    }
    expect(
      within(list).getByText("Add activity:").closest(".invisible")
    ).toBeNull();
  });
});

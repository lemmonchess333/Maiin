/**
 * The weekly review's ending (App1 Q36): the week ahead as the plan holds
 * it, and any change offered elsewhere, each taken in one tap through the
 * command its own surface uses, with an undo where Q5 calls it small.
 *
 * The plan reader, the score's weeks and the pace insight are stood in for
 * here; what they decide is pinned in `weekAhead.test.ts` and
 * `reviewWeekOffers.test.ts`. These tests hold the wiring: which command a
 * tap sends, what the card then says, and what closing does to an offer
 * still open.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  render,
  screen,
  cleanup,
  fireEvent,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { UserProfile } from "@/lib/auth";
import type {
  ProgramState,
  ScheduledRunDay,
  WorkoutDay,
} from "@/features/program/programTypes";
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "@/lib/dateHelpers";

const state = vi.hoisted(() => ({
  profile: null as Partial<UserProfile> | null,
  programState: null as ProgramState | null,
  loading: false,
  workouts: [] as unknown[],
  recentLayoff: "none" as string,
  perfWeek: null as unknown,
  insight: null as unknown,
  dismissed: new Set<string>(),
  rebuildChanges: true,
}));

/* The engine's answer; what it works out is rebuildPreview.test.ts's. */
vi.mock("@/features/program/rebuildPreview", () => ({
  rebuildChangesWeek: () => state.rebuildChanges,
}));

const program = vi.hoisted(() => ({
  realignRacePlan: vi.fn(),
  dismissFellBehindPrompt: vi.fn(),
  applyDeloadWeek: vi.fn(),
  revertDeloadWeek: vi.fn(),
}));
const pace = vi.hoisted(() => ({ accept: vi.fn(), dismiss: vi.fn() }));
const dismissals = vi.hoisted(() => ({ calls: [] as string[] }));

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ user: { uid: "u1" }, profile: state.profile }),
  useUid: () => "u1",
}));
vi.mock("@/features/program/useHomeProgram", () => ({
  useHomeProgram: () => ({
    programState: state.programState,
    loading: state.loading,
    recentLayoff: state.recentLayoff,
    recentRuns: null,
    controller: null,
    ...program,
  }),
}));
vi.mock("@/hooks/usePerformance", () => ({
  usePerformanceWeeks: () => ({
    weeks: state.perfWeek ? [state.perfWeek] : [],
    currentWeek: state.perfWeek,
    previousWeek: null,
  }),
}));
vi.mock("@/hooks/useSavedRuns", () => ({
  useSavedRuns: () => ({ runs: [], loading: false }),
}));
vi.mock("@/hooks/useClaimMapForProgram", () => ({
  useClaimMapForProgram: () => ({
    claimMap: new Map(),
    runs: [],
    loading: false,
  }),
}));
vi.mock("@/hooks/useSavedSessions", () => ({
  useSavedSessions: () => ({ items: state.workouts, loading: false }),
}));
vi.mock("@/hooks/usePaceInsight", () => ({
  usePaceInsightFromRuns: () => ({
    insight: state.insight,
    ...pace,
  }),
}));
vi.mock("@/hooks/useDismissOnce", () => ({
  useDismissOnce: (key: string) => ({
    dismissed: state.dismissed.has(key),
    dismiss: () => dismissals.calls.push(key),
  }),
}));
vi.mock("../MomentumCheckinCard", () => ({ default: () => null }));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/lib/toast", () => ({
  toast: { error: vi.fn(), success: vi.fn() },
}));

import WeekAheadEnding from "../WeekAheadEnding";
import { toast } from "@/lib/toast";

/* The week under way, from the clock, so no window has to contain a date
   written here. */
const WEEK = localWeekKey(new Date());
const dayOf = (i: number) =>
  localDateString(addLocalDays(parseLocalDate(WEEK), i));

const lift = (dayName: string): WorkoutDay => ({
  dayName,
  dayType: "lift",
  completed: false,
  exercises: [],
});

const runDay = (i: number, templateId: string, type: string) =>
  ({
    id: `run-${i}`,
    date: dayOf(i),
    weekKey: WEEK,
    dayIndex: parseLocalDate(dayOf(i)).getDay(),
    templateId,
    type,
    status: "planned",
  }) as ScheduledRunDay;

/** Lifts Monday, Wednesday and Friday; runs Tuesday and Sunday. */
const HYBRID: Partial<UserProfile> = {
  weeklyWorkoutsTarget: 3,
  weeklyRunDaysTarget: 2,
  weekSchedule: [
    { day: 1, type: "lift" },
    { day: 2, type: "run" },
    { day: 3, type: "lift" },
    { day: 4, type: "rest" },
    { day: 5, type: "lift" },
    { day: 6, type: "rest" },
    { day: 0, type: "run" },
  ],
};

const programme = (overrides: Partial<ProgramState> = {}): ProgramState =>
  ({
    goal: "recomp",
    currentPhase: "base",
    weekNumber: 4,
    splitType: "ppl",
    workouts: [lift("Push"), lift("Pull"), lift("Legs")],
    weekHistory: [],
    runDays: [runDay(1, "easy_30", "easy"), runDay(6, "long_10k", "long")],
    ...overrides,
  }) as ProgramState;

/** The score's last week, its three lifts done, recommending a lighter
 *  week. */
const LIFTING_HARD = {
  deloadRecommended: true,
  aggregates: { runSessions: 0, liftSessions: 3 },
};

const onClose = vi.fn();

function renderEnding(preview = false) {
  return render(
    <MemoryRouter initialEntries={["/review"]}>
      <Routes>
        <Route
          path="/review"
          element={
            <WeekAheadEnding
              reviewedWeekKey="2026-07-06"
              trainingWhy={undefined}
              uid="u1"
              onClose={onClose}
              preview={preview}
            />
          }
        />
        <Route path="/settings/run-plan" element={<p>Run plan page</p>} />
      </Routes>
    </MemoryRouter>
  );
}

/** All seven days sit under one link on the review's last page. */
const showDays = () =>
  fireEvent.click(screen.getByRole("button", { name: "See all seven days" }));

beforeEach(() => {
  state.profile = HYBRID;
  state.programState = programme();
  state.loading = false;
  state.workouts = [];
  state.recentLayoff = "none";
  state.rebuildChanges = true;
  state.perfWeek = null;
  state.insight = null;
  state.dismissed = new Set();
  dismissals.calls = [];
  vi.clearAllMocks();
});

afterEach(cleanup);

describe("WeekAheadEnding — the week", () => {
  it("lists the seven days: a lift, a named run with its dose, or rest", () => {
    renderEnding();
    showDays();
    const rows = within(
      screen.getByRole("list", { name: "Your week" })
    ).getAllByRole("listitem");
    expect(rows).toHaveLength(7);
    expect(rows[0]).toHaveTextContent("Lift");
    expect(rows[1]).toHaveTextContent("Easy 30 · 30 min");
    expect(rows[3]).toHaveTextContent("Rest");
    expect(rows[6]).toHaveTextContent("Long 10K · 10.0 km");
  });

  it("says what the week plans, and the lifts' order, not a weekday's lift", () => {
    renderEnding();
    expect(document.body).toHaveTextContent("3 lifts and 2 runs this week");
    // The seven days are a tap away, and go back the same way.
    expect(screen.queryByRole("list", { name: "Your week" })).toBeNull();
    showDays();
    expect(screen.getByText("Lifts in order: Push · Pull · Legs")).toBeTruthy();
    const days = screen.getByRole("list", { name: "Your week" });
    expect(within(days).queryByText("Push")).toBeNull();
    expect(
      screen.getByRole("button", { name: "Hide the seven days" })
    ).toHaveAttribute("aria-expanded", "true");
  });

  it("counts the runs it draws, for a runner with no run plan", () => {
    state.programState = programme({ runDays: undefined });
    renderEnding();
    expect(document.body).toHaveTextContent("3 lifts and 2 runs this week");
    showDays();
    const drawn = within(
      screen.getByRole("list", { name: "Your week" })
    ).getAllByText("Run");
    expect(drawn).toHaveLength(2);
  });

  it("before a first review, gives the week's figure over its days", () => {
    renderEnding(true);
    expect(
      document.querySelector("[data-recap-hero]")?.textContent?.trim()
    ).toBe("5 sessions");
    expect(screen.getByText("3 lifts and 2 runs")).toBeTruthy();
  });

  it("marks a run a crowded week leaves out, in its dose's place (D1)", () => {
    state.programState = programme({
      runDays: [
        {
          ...runDay(1, "easy_30", "easy"),
          status: "skipped",
          skipReason: "crowded",
        },
        runDay(6, "long_10k", "long"),
      ],
    });
    renderEnding();
    expect(document.body).toHaveTextContent("3 lifts and 1 run this week");
    showDays();
    const rows = within(
      screen.getByRole("list", { name: "Your week" })
    ).getAllByRole("listitem");
    expect(rows[1]).toHaveTextContent("Easy 30 · Not this week");
    expect(rows[6]).toHaveTextContent("Long 10K · 10.0 km");
  });

  it("says the plan rests for an illness, not to train when it suits (D2)", () => {
    state.programState = programme({
      runDays: [],
      runPlan: { pause: { kind: "ill", since: WEEK, askedWeek: WEEK } },
    } as unknown as Partial<ProgramState>);
    renderEnding();
    expect(screen.getByText("Rest until you’re better")).toBeTruthy();
    expect(
      screen.getByText(/your lifts are kept for when you’re back/)
    ).toBeVisible();
    expect(screen.queryByText(/Train when it suits you/)).toBeNull();
    expect(screen.queryByRole("list", { name: "Up next" })).toBeNull();
    expect(screen.queryByText("Up next")).toBeNull();
    showDays();
    const list = screen.getByRole("list", { name: "Your week" });
    expect(within(list).queryByText("Lift")).toBeNull();
    expect(within(list).getAllByText("Rest")).toHaveLength(7);
  });

  it("says why there are no runs beside the lifts that stay (D2)", () => {
    state.programState = programme({
      runDays: [],
      runPlan: { pause: { kind: "stopped", since: WEEK, askedWeek: WEEK } },
    } as unknown as Partial<ProgramState>);
    renderEnding();
    expect(document.body).toHaveTextContent("3 lifts this week");
    expect(screen.getByText("Your runs are off")).toBeTruthy();
    expect(
      screen.getByText("Running comes back when you say so.")
    ).toBeVisible();
    showDays();
    const days = within(screen.getByRole("list", { name: "Your week" }));
    expect(days.getAllByText("Lift")).toHaveLength(3);
    expect(days.getAllByText("Rest")).toHaveLength(4);
  });

  it("keeps a pause visible on the first review preview", () => {
    state.programState = programme({
      runDays: [],
      runPlan: { pause: { kind: "ill", since: WEEK, askedWeek: WEEK } },
    } as unknown as Partial<ProgramState>);
    renderEnding(true);
    expect(screen.getByText("Rest until you’re better")).toBeVisible();
    expect(screen.queryByText(/Train when it suits you/)).toBeNull();
    expect(screen.getAllByText("Rest")).toHaveLength(7);
  });

  it("waits for the plan rather than show a week without its runs", () => {
    state.loading = true;
    renderEnding();
    expect(
      screen.getByRole("status", { name: "Loading the week ahead" })
    ).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Your week" })).toBeNull();
  });
});

describe("WeekAheadEnding — nothing offered", () => {
  it("ends on Looks good, which closes the review", () => {
    renderEnding();
    expect(screen.queryByRole("region")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Looks good" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("before a first review it is the plan alone, with no button of its own", () => {
    state.perfWeek = LIFTING_HARD;
    renderEnding(true);
    expect(screen.getByRole("list", { name: "Your week" })).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("WeekAheadEnding — a lighter week", () => {
  beforeEach(() => {
    state.perfWeek = LIFTING_HARD;
    // No runs, so what it changes does not hang on which runs are past.
    state.programState = programme({ runDays: [] });
  });

  it("is offered as Train offers it, and closing keeps the plan", () => {
    renderEnding();
    const offer = screen.getByRole("region", { name: "A lighter week" });
    expect(offer).toHaveTextContent(
      "Fewer sets, at the same weights. The full plan is back next week."
    );
    fireEvent.click(screen.getByRole("button", { name: "Keep my plan" }));
    // Set aside under Train's own key, so Train does not ask again.
    return waitFor(() => {
      expect(dismissals.calls).toEqual(["tropos-pgm-deload-dismissed:w4"]);
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  it("is taken in one tap through Train's command, then can be undone", async () => {
    program.applyDeloadWeek.mockResolvedValue(true);
    program.revertDeloadWeek.mockResolvedValue(true);
    renderEnding();
    fireEvent.click(
      screen.getByRole("button", { name: "Take a lighter week" })
    );
    await screen.findByText(
      "This week is a lighter one. The full plan is back next week."
    );
    expect(program.applyDeloadWeek).toHaveBeenCalledTimes(1);
    // Taken, so nothing is left open: the button agrees the week.
    expect(screen.getByRole("button", { name: "Looks good" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await screen.findByRole("button", { name: "Take a lighter week" });
    expect(program.revertDeloadWeek).toHaveBeenCalledTimes(1);
  });

  it("stays open, and says so, when the command fails", async () => {
    program.applyDeloadWeek.mockResolvedValue(false);
    renderEnding();
    fireEvent.click(
      screen.getByRole("button", { name: "Take a lighter week" })
    );
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
    expect(
      screen.getByRole("button", { name: "Take a lighter week" })
    ).toBeEnabled();
  });

  it("is not offered after a week that missed most of the plan", () => {
    state.perfWeek = {
      ...LIFTING_HARD,
      aggregates: { runSessions: 2, liftSessions: 1 },
    };
    renderEnding();
    expect(screen.queryByRole("region", { name: "A lighter week" })).toBeNull();
  });

  it("is not offered to someone ill, whose lifts wait (D2)", () => {
    state.programState = programme({
      runDays: [],
      runPlan: { pause: { kind: "ill", since: WEEK, askedWeek: WEEK } },
    } as unknown as Partial<ProgramState>);
    renderEnding();
    expect(screen.getByText("Rest until you’re better")).toBeTruthy();
    expect(screen.queryByRole("region", { name: "A lighter week" })).toBeNull();
  });

  it("is not offered in a week it was set aside in", () => {
    state.dismissed = new Set(["tropos-pgm-deload-dismissed:w4"]);
    renderEnding();
    expect(screen.queryByRole("region", { name: "A lighter week" })).toBeNull();
  });
});

describe("WeekAheadEnding — a race plan behind", () => {
  const RACE: Partial<UserProfile> = {
    ...HYBRID,
    runMode: "race_prep",
    raceGoal: {
      distance: "half",
      targetDate: localDateString(addLocalDays(new Date(), 70)),
    },
  } as Partial<UserProfile>;

  beforeEach(() => {
    state.profile = RACE;
    state.programState = programme({
      pendingFellBehindPrompt: {
        // The week the check graded: the one just ended (D3).
        weekKey: localWeekKey(addLocalDays(new Date(), -7)),
        completedRatio: 0.25,
        realRunCount: 1,
        weeklyTarget: 4,
      },
    } as Partial<ProgramState>);
  });

  it("realigns in one tap and says what it built", async () => {
    program.realignRacePlan.mockResolvedValue({
      status: "applied",
      timing: "healthy",
      totalWeeks: 16,
      weeksLeft: 10,
    });
    renderEnding();
    // The offer waits for the engine to say a realign changes something.
    expect(
      await screen.findByRole("region", { name: "Last week didn’t go to plan" })
    ).toHaveTextContent("You ran 1 of 4 planned runs.");
    fireEvent.click(screen.getByRole("button", { name: "Realign my plan" }));
    await screen.findByRole("status");
    expect(screen.getByRole("status")).toHaveTextContent(/10 weeks/);
    expect(program.realignRacePlan).toHaveBeenCalledTimes(1);
    // A big change: offered, not undone (Q5).
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  });

  it("leaves the plan as it was when the realign is refused", async () => {
    program.realignRacePlan.mockResolvedValue({
      status: "declined",
      reason: "x",
    });
    renderEnding();
    fireEvent.click(
      await screen.findByRole("button", { name: "Realign my plan" })
    );
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Realign my plan" })
      ).toBeEnabled()
    );
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("My race moved answers the prompt and opens the race's date", async () => {
    program.dismissFellBehindPrompt.mockResolvedValue({ status: "applied" });
    renderEnding();
    fireEvent.click(
      await screen.findByRole("button", { name: "My race moved" })
    );
    await screen.findByText("Run plan page");
    expect(program.dismissFellBehindPrompt).toHaveBeenCalledTimes(1);
  });

  it("Keep my plan answers the prompt as its Not now does, then closes", async () => {
    program.dismissFellBehindPrompt.mockResolvedValue({ status: "applied" });
    renderEnding();
    fireEvent.click(
      await screen.findByRole("button", { name: "Keep my plan" })
    );
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(program.dismissFellBehindPrompt).toHaveBeenCalledTimes(1);
  });

  it("D3: offers no realign that would give the same week back", async () => {
    state.rebuildChanges = false;
    renderEnding();
    expect(
      await screen.findByRole("region", { name: "Last week didn’t go to plan" })
    ).toHaveTextContent(
      "This week’s runs stay as planned. If that’s too much, you can make the week easier."
    );
    expect(
      screen.queryByRole("button", { name: "Realign my plan" })
    ).toBeNull();
    expect(
      screen.getByRole("button", { name: "My race moved" })
    ).toBeInTheDocument();
  });

  it("is not offered to a plan with no race", () => {
    state.profile = HYBRID;
    renderEnding();
    expect(screen.queryByRole("region")).toBeNull();
  });
});

describe("WeekAheadEnding — new paces", () => {
  beforeEach(() => {
    state.profile = {
      ...HYBRID,
      runFitness: { benchmark: null, vdot: 40 },
    } as Partial<UserProfile>;
    state.insight = {
      direction: "faster",
      currentVdot: 40,
      suggestedVdot: 44,
      suggested: {},
    };
  });

  it("updates every pace in one tap", async () => {
    pace.accept.mockResolvedValue("success");
    renderEnding();
    fireEvent.click(screen.getByRole("button", { name: "Update paces" }));
    await screen.findByText("Training paces updated.");
    expect(pace.accept).toHaveBeenCalledTimes(1);
  });

  it("Keep my plan sets the paces aside", async () => {
    renderEnding();
    fireEvent.click(screen.getByRole("button", { name: "Keep my plan" }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(pace.dismiss).toHaveBeenCalledTimes(1);
  });
});

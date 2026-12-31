/**
 * Train lands on the session up next when a new day comes round with the
 * page open (TrainWk1 step 6's journey, "a runner adds lifting mid-week").
 *
 * The runner added lifting on a Wednesday and finished its first lift on
 * Train. Done closes the workout onto the day just finished, which shows
 * Completed: what was done, kept in view. The next day the app comes back
 * with Train still open, and Train's selection was moved only on a new
 * week, so Thursday opened on Wednesday's finished lift with no Start, and
 * the tab bar's Train, already the page, changed nothing. A fresh open
 * lands on the session up next; a new day now does the same.
 *
 * The real Train page over a stubbed `useProgram` holding the plan the
 * add-lifting save builds (`sportChange`, `buildPlan`); Firestore is the
 * one fake (ADR-0009) for what the page's other hooks read.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { LIFT_DAY_STATUS_LABEL } from "@/features/program/liftDayStatus";
import { buildPlan } from "@/features/program/planBuilder";
import type { ProgramState } from "@/features/program/programTypes";
import { sportChange } from "@/lib/sportChange";
import type { UserProfile } from "@/lib/auth";
import {
  delayListeners,
  flushSnapshots,
  resetFirestore,
  seedFirestore,
} from "@/test/firestoreHarness";
import { FIRST_LIFT_STEP, FIRST_WEIGHT_NOTE } from "@/lib/homeHero";
import { rememberedTrainCard } from "@/lib/trainCardMemory";
import { WORKOUT } from "@/test/journeyScreens";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({
  db: {},
  functions: {},
  storage: {},
  auth: { currentUser: { uid: "u1" } },
}));

const h = vi.hoisted(() => {
  let state: unknown = null;
  const listeners = new Set<() => void>();
  return {
    profile: null as unknown,
    viewingHistoryIndex: null as number | null,
    readiness: "ready" as "ready" | "pending",
    refreshProfile: vi.fn(async () => undefined),
    refreshPerformance: vi.fn(),
    refreshRunSchedule: vi.fn(async () => true),
    get: () => state,
    set(next: unknown) {
      state = next;
      listeners.forEach((notify) => notify());
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
});

vi.mock("@/lib/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth")>()),
  useAuth: () => ({
    user: { uid: "u1" },
    profile: h.profile,
    updateProfile: vi.fn(async () => ({ ok: true })),
    refreshProfile: h.refreshProfile,
  }),
  useUid: () => "u1",
  useUidForStorageKey: () => "u1",
}));

vi.mock("@/features/program/useProgram", async () => {
  const { useSyncExternalStore } = await import("react");
  const { generateWeekPrescription: prescriptionFor } =
    await import("@/features/program/weekPrescription");
  return {
    useProgram: () => {
      const programState = useSyncExternalStore(h.subscribe, h.get) as {
        weekNumber: number;
        weekHistory?: Array<{
          weekNumber: number;
          workouts: ProgramState["workouts"];
        }>;
      } | null;
      const action = vi.fn(async () => true);
      const historyEntry =
        h.viewingHistoryIndex !== null
          ? programState?.weekHistory?.[h.viewingHistoryIndex]
          : undefined;
      return {
        programState,
        prescription: programState
          ? prescriptionFor(programState.weekNumber)
          : null,
        loading: false,
        readiness: h.readiness,
        recentLayoff: "none",
        recentRuns: null,
        viewingHistoryIndex: h.viewingHistoryIndex,
        viewedWorkouts: historyEntry?.workouts,
        viewedWeekNumber: historyEntry?.weekNumber ?? null,
        viewWeek: vi.fn(),
        completeWorkoutDay: action,
        skipWorkoutDay: action,
        setNextWorkout: action,
        advanceToNextWeek: action,
        regenerateProgram: action,
        reorderDayExercises: action,
        removeExerciseFromDay: action,
        addExercisesToDayCmd: action,
        replaceExerciseInDay: action,
        restoreRemovedExercise: action,
        overrideRunDay: action,
        applyEaseWeek: action,
        revertEaseWeek: action,
        markManualComplete: action,
        skipRunDay: action,
        restoreRunDay: action,
        restoreWorkoutDay: action,
        moveRunDay: action,
        refreshRunSchedule: h.refreshRunSchedule,
        skipRecoveryEarly: action,
        realignRacePlan: action,
        dismissFellBehindPrompt: action,
        applyDeloadWeek: action,
        revertDeloadWeek: action,
        startTrainingBlock: action,
        adoptLegacyTrainingBlock: action,
        releaseTrainingBlock: action,
        keepTrainingBlockFocus: action,
      };
    },
  };
});

// The workout screen is not under test here: only whether it opened.
vi.mock("@/components/WorkoutSession", () => ({
  default: () => <p>Workout under way</p>,
}));

// Which lifts earn the level suggestion is its own suite's
// (`experienceDetection.test.ts`): here, only whether Train holds it back.
vi.mock("@/components/program/ExperienceSuggestionCard", () => ({
  default: ({ suppressed }: { suppressed?: boolean }) =>
    suppressed ? null : <p>Level suggestion</p>,
}));

/** The week's performance read, which a test holds unanswered or answers. */
type PerfRead = { loading: boolean; failed: boolean; weeks: unknown[] };
const perf = vi.hoisted(() => {
  let read: PerfRead = { loading: false, failed: false, weeks: [] };
  const listeners = new Set<() => void>();
  return {
    get: () => read,
    set(next: PerfRead) {
      read = next;
      listeners.forEach((notify) => notify());
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
});

vi.mock("@/hooks/usePerformance", async (importOriginal) => {
  const { useSyncExternalStore } = await import("react");
  return {
    ...(await importOriginal<typeof import("@/hooks/usePerformance")>()),
    usePerformanceWeeks: () => {
      const read = useSyncExternalStore(perf.subscribe, perf.get);
      return {
        weeks: read.weeks,
        currentWeek: read.weeks.at(-1) ?? null,
        previousWeek: null,
        docsAvailable: read.weeks.length,
        loading: read.loading,
        failed: read.failed,
        refresh: h.refreshPerformance,
      };
    },
  };
});

import Program from "../Program";
import ProgramEngineRoute from "@/features/program/ProgramEngineRoute";

/** The journey's days: a Wednesday, and the Thursday after it. */
const WEDNESDAY = "2026-11-25";
const THURSDAY = "2026-11-26";
const noonOf = (day: string) => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d, 12);
};

/** A runner new to running, set up today, who then adds three lift days,
 *  as the journey's runner does: the plan and the profile the save leaves. */
function runnerWithLifting(): { profile: UserProfile; plan: ProgramState } {
  const setup = buildPlan({
    primaryGoal: "running",
    nutritionPhase: "recomp",
    experience: "beginner",
    liftDays: 0,
    preferredSplit: "full_body",
    runMode: "starter",
    weeklyRunDays: 3,
    equipment: "full_gym",
    injuries: [],
    currentDate: WEDNESDAY,
    preserveHistory: false,
  });
  const runner = {
    uid: "u1",
    athleteType: "Runner",
    weightKg: 70,
    sex: "female",
    runFrequency: "new",
    starterGoal: { startedOn: WEDNESDAY },
    ...setup.profileUpdates,
  } as unknown as UserProfile;
  const change = sportChange(
    {
      profile: runner,
      programState: setup.programState,
      today: WEDNESDAY,
      recentLayoff: "none",
      recentRuns: [],
    },
    {
      kind: "add_lifting",
      answers: {
        liftDays: 3,
        sessionMinutes: 60,
        equipment: "full_gym",
        barbellAtHome: false,
        pullUpBar: true,
        smallPlates: false,
        experience: "intermediate",
        injuries: ["none"],
      },
    }
  );
  if (!change.ok) throw new Error(change.sentence);
  const added = buildPlan(change.input);
  return {
    profile: JSON.parse(
      JSON.stringify({ ...runner, ...added.profileUpdates, ...change.patch })
    ) as UserProfile,
    plan: JSON.parse(JSON.stringify(added.programState)) as ProgramState,
  };
}

function renderTrain(at = "/program") {
  return render(
    <MemoryRouter initialEntries={[at]}>
      <Routes>
        {/* As App.tsx nests it: Train reads the engine from the route. */}
        <Route path="/program" element={<ProgramEngineRoute />}>
          <Route index element={<Program />} />
        </Route>
      </Routes>
    </MemoryRouter>
  );
}

const start = () => screen.queryByRole("button", { name: WORKOUT.start });
/** The day card's state word ("Up next", "Completed"), in its eyebrow. */
const dayCardSays = (state: "today" | "completed") =>
  screen.getByText(new RegExp(LIFT_DAY_STATUS_LABEL[state]));

beforeEach(() => {
  resetFirestore();
  sessionStorage.clear();
  localStorage.clear();
  h.viewingHistoryIndex = null;
  h.refreshProfile.mockClear();
  h.refreshPerformance.mockClear();
  h.refreshRunSchedule.mockClear();
  Object.defineProperty(window, "scrollY", {
    value: 0,
    writable: true,
    configurable: true,
  });
  perf.set({ loading: false, failed: false, weeks: [] });
  // Train scrolls to the top when the day shown changes; jsdom has no
  // scrolling.
  vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(noonOf(WEDNESDAY));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("Train while it opens", () => {
  const placeholder = () => screen.queryByRole("status", { name: "Loading" });

  /* The plan is on the phone and answers first. Drawn from it alone, a
     session already done was offered with a Start for a moment. */
  it("offers no session until it knows what has been done", async () => {
    const { profile, plan } = runnerWithLifting();
    h.profile = profile;
    h.set(plan);
    delayListeners(50);
    renderTrain("/program?day=0");
    expect(placeholder()).toBeInTheDocument();
    expect(start()).toBeNull();
    expect(
      await screen.findByRole("button", { name: WORKOUT.start })
    ).toBeInTheDocument();
    expect(placeholder()).toBeNull();
  });

  it("draws the plan anyway when no answer comes", async () => {
    const { profile, plan } = runnerWithLifting();
    h.profile = profile;
    h.set(plan);
    delayListeners(60_000);
    renderTrain("/program?day=0");
    expect(
      await screen.findByRole(
        "button",
        { name: WORKOUT.start },
        { timeout: 4000 }
      )
    ).toBeInTheDocument();
  });
});

describe("Train on a new day", () => {
  it("lands on the session up next once the day after a finished lift comes round", async () => {
    const { profile, plan } = runnerWithLifting();
    expect(plan.workouts).toHaveLength(3);
    h.profile = profile;
    h.set(plan);
    renderTrain("/program?day=0");

    // Wednesday: Lift 0 is up next when opened via ?day=0.
    await screen.findByRole("button", { name: WORKOUT.start });
    expect(dayCardSays("today")).toBeInTheDocument();

    // Its session saved: Done comes back to the day just finished.
    act(() => {
      h.set({
        ...plan,
        workouts: plan.workouts.map((day, i) =>
          i === 0 ? { ...day, completed: true } : day
        ),
      });
    });
    expect(start()).toBeNull();
    expect(dayCardSays("completed")).toBeInTheDocument();

    // Thursday, with Train still open: the app comes back on the new day
    // and Train shows the next lift, ready to start.
    act(() => {
      vi.setSystemTime(noonOf(THURSDAY));
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(start()).not.toBeNull();
    expect(dayCardSays("today")).toBeInTheDocument();
  });

  it("keeps the finished lift in view for the rest of its day", async () => {
    const { profile, plan } = runnerWithLifting();
    h.profile = profile;
    h.set(plan);
    renderTrain("/program?day=0");
    await screen.findByRole("button", { name: WORKOUT.start });
    act(() => {
      h.set({
        ...plan,
        workouts: plan.workouts.map((day, i) =>
          i === 0 ? { ...day, completed: true } : day
        ),
      });
    });
    // The app back the same day: nothing moves.
    act(() => {
      vi.setSystemTime(new Date(noonOf(WEDNESDAY).getTime() + 3_600_000));
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(start()).toBeNull();
    expect(dayCardSays("completed")).toBeInTheDocument();
  });
});

describe("Train's Start next week", () => {
  /** The first lift done and the rest skipped, as the app skips them from
   *  two days before a race. */
  const allSettled = (plan: ProgramState): ProgramState => ({
    ...plan,
    workouts: plan.workouts.map((day, i) =>
      i === 0 ? { ...day, completed: true } : { ...day, skipped: true }
    ),
  });
  const nextWeek = () =>
    screen.queryByRole("button", { name: "Start next week" });

  it("is offered once every lift is done or skipped, but never in race week", async () => {
    const { profile, plan } = runnerWithLifting();
    h.profile = profile;
    h.set(allSettled(plan));
    renderTrain("/program?day=0");
    expect(
      await screen.findByRole("button", { name: "Start next week" })
    ).toBeInTheDocument();

    act(() => h.set({ ...allSettled(plan), raceWeek: "race" }));
    expect(dayCardSays("completed")).toBeInTheDocument();
    expect(nextWeek()).toBeNull();

    // The week after the race is an ordinary one to start from.
    act(() => h.set({ ...allSettled(plan), raceWeek: "after" }));
    expect(nextWeek()).not.toBeNull();
  });
});

describe("Train's photograph card", () => {
  it("says a first session's step, and not the weight the list's first row has", async () => {
    const { profile, plan } = runnerWithLifting();
    h.profile = profile;
    h.set(plan);
    renderTrain("/program?day=0");
    await screen.findByRole("button", { name: WORKOUT.start });
    const card = document.querySelector<HTMLElement>("[data-session-photo]")!;
    const [first] = plan.workouts[0].exercises;
    expect(card).toHaveTextContent(
      first.weight > 0 ? FIRST_WEIGHT_NOTE : FIRST_LIFT_STEP
    );
    expect(card).not.toHaveTextContent(first.name);
    // The duration preview also names each exercise, even at full length.
    // The ordinary exercise list still has its own row outside that preview.
    const listNames = screen
      .getAllByText(first.name)
      .filter((item) => !item.closest('[aria-label="Workout length"]'));
    expect(listNames).toHaveLength(1);
  });

  it("is remembered as the card this weekday opens on, for the placeholder next time", async () => {
    const { profile, plan } = runnerWithLifting();
    h.profile = profile;
    h.set(plan);
    // A linked day is not the day Train opens on.
    renderTrain("/program?day=0");
    await screen.findByRole("button", { name: WORKOUT.start });
    expect(rememberedTrainCard({ uid: "u1" }, 3)).toBe("short");
    expect(localStorage.getItem("tropos.train.card.3:u1")).toBeNull();
    cleanup();

    // Wednesday (3) is a run day of this plan.
    renderTrain();
    await waitFor(() =>
      expect(
        document.querySelector('[data-session-photo="run"]')
      ).not.toBeNull()
    );
    expect(rememberedTrainCard({ uid: "u1" }, 3)).toBe("tall");
  });
});

/* The owner's recording, 1 December 2026: the day's card and its rows were
   two siblings keyed by the day both, and React never took the first away,
   so each day picked left the last day's card above the new one. */
describe("Train's days", () => {
  it("shows one day's card at a time as the days are picked", async () => {
    const { profile, plan } = runnerWithLifting();
    h.profile = profile;
    h.set(plan);
    renderTrain("/program?day=0");
    await screen.findByRole("button", { name: WORKOUT.start });
    const days = within(screen.getByRole("tablist", { name: "Training week" }));
    const liftTabs = days
      .getAllByRole("tab")
      .filter((tab) => /Full Body/i.test(tab.getAttribute("aria-label") ?? ""));
    expect(liftTabs.length).toBeGreaterThanOrEqual(2);
    const cards = (state: "today" | "upcoming") =>
      screen.queryAllByText(new RegExp(LIFT_DAY_STATUS_LABEL[state]));

    fireEvent.click(liftTabs[1]);
    expect(cards("today")).toHaveLength(0);
    expect(cards("upcoming")).toHaveLength(1);

    fireEvent.click(liftTabs[0]);
    expect(cards("today")).toHaveLength(1);
    expect(cards("upcoming")).toHaveLength(0);
  });
});

/* The lighter-week offer waits on the week's performance figures, which
   answer after the day's list is drawn, so its banner opened above the
   list on every visit and pushed it down. Once drawn, the phone keeps it
   for the week (`lighterWeekOfferMemory`), and a later visit draws it in
   place before the figures are read. */
describe("Train's lighter-week offer on a later visit", () => {
  const KEPT = "u1:tropos.train.lighterWeekOffer";
  const DISMISSED = "u1:tropos-pgm-deload-dismissed:w1";
  const REMEMBERED = "Remembered from the last visit.";
  const UNREAD = { loading: true, failed: false, weeks: [] };
  /** A week the engine flagged: a high reading with low recovery. */
  const FLAGGED = {
    weekKey: "2026-W48",
    performanceIndex: 82,
    deloadIndex: 82,
    deloadRecommended: true,
    breakdown: {
      liftLoadScore: 80,
      runLoadScore: 80,
      recoveryScore: 40,
      adherenceScore: 80,
    },
    aggregates: {
      liftSessions: 3,
      liftTonnage: 10000,
      runSessions: 3,
      runKm: 20,
    },
    baseline: { liftTonnage: 10000, runKm: 20, weeksUsed: 4 },
  };
  const answered = (weeks: unknown[]) => ({
    loading: false,
    failed: false,
    weeks,
  });
  const remember = (week = "w1") =>
    localStorage.setItem(KEPT, JSON.stringify({ week, reason: REMEMBERED }));
  const kept = () => {
    const record = localStorage.getItem(KEPT);
    return record === null
      ? null
      : (JSON.parse(record) as { week: string; reason: string });
  };
  const offer = () =>
    screen.queryByRole("button", { name: "Consider a lighter week" });

  /** Train open on the plan's first week, the read as the test left it. */
  async function openTrain(at = "/program?day=0") {
    const { profile, plan } = runnerWithLifting();
    expect(plan.weekNumber).toBe(1);
    h.profile = profile;
    h.set(plan);
    renderTrain(at);
    await screen.findByRole("tablist", { name: "Training week" });
  }

  it("draws the offer it drew earlier in the week before the figures are read", async () => {
    remember();
    perf.set(UNREAD);
    await openTrain();
    expect(offer()).not.toBeNull();
    fireEvent.click(offer()!);
    expect(await screen.findByText(REMEMBERED)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Take a lighter week" })
    ).toBeInTheDocument();
  });

  it("draws it on the Run tab too", async () => {
    remember();
    perf.set(UNREAD);
    await openTrain("/program?tab=run");
    expect(
      await screen.findByRole("button", { name: "Consider a lighter week" })
    ).toBeInTheDocument();
    fireEvent.click(offer()!);
    expect(await screen.findByText(REMEMBERED)).toBeInTheDocument();
  });

  it("keeps it in place when the read agrees, with the sentence the read gives", async () => {
    remember();
    perf.set(UNREAD);
    await openTrain();
    const drawn = offer();
    act(() => perf.set(answered([FLAGGED])));
    // The same banner, not one taken away and put back.
    expect(offer()).toBe(drawn);
    fireEvent.click(drawn!);
    const now = kept();
    expect(now?.week).toBe("w1");
    expect(now?.reason).not.toBe(REMEMBERED);
    expect(await screen.findByText(now!.reason)).toBeInTheDocument();
    expect(screen.queryByText(REMEMBERED)).toBeNull();
  });

  it("closes it and forgets it when the read withdraws it", async () => {
    remember();
    perf.set(UNREAD);
    await openTrain();
    expect(offer()).not.toBeNull();
    act(() => perf.set(answered([])));
    await waitFor(() => expect(offer()).toBeNull());
    expect(kept()).toBeNull();
  });

  it("leaves it drawn and kept when the read fails, which says neither", async () => {
    remember();
    perf.set(UNREAD);
    await openTrain();
    act(() => perf.set({ loading: false, failed: true, weeks: [] }));
    expect(offer()).not.toBeNull();
    expect(kept()?.reason).toBe(REMEMBERED);
  });

  it("draws nothing for a week whose offer was dismissed, and forgets it", async () => {
    remember();
    localStorage.setItem(DISMISSED, "1");
    perf.set(UNREAD);
    await openTrain();
    expect(offer()).toBeNull();
    expect(kept()).toBeNull();
  });

  it("forgets it when it is dismissed before the read answers", async () => {
    remember();
    perf.set(UNREAD);
    await openTrain();
    fireEvent.click(offer()!);
    fireEvent.click(
      await screen.findByRole("button", { name: "Not this week" })
    );
    await waitFor(() => expect(offer()).toBeNull());
    expect(kept()).toBeNull();
    // And the read, when it answers with the offer, does not bring it back.
    act(() => perf.set(answered([FLAGGED])));
    expect(offer()).toBeNull();
    expect(kept()).toBeNull();
  });

  it("draws nothing from another week's", async () => {
    remember("w9");
    perf.set(UNREAD);
    await openTrain();
    expect(offer()).toBeNull();
  });

  it("draws nothing when the plan cannot take a lighter week", async () => {
    remember();
    perf.set(UNREAD);
    const { profile, plan } = runnerWithLifting();
    h.profile = profile;
    // The week last trained was a lighter one: never two in a row.
    h.set({
      ...plan,
      weekHistory: [...(plan.weekHistory ?? []), { lighter: true }],
    });
    renderTrain("/program?day=0");
    await screen.findByRole("button", { name: WORKOUT.start });
    expect(offer()).toBeNull();
  });

  it("draws the week's first offer when the read answers, and keeps it", async () => {
    perf.set(UNREAD);
    await openTrain();
    expect(offer()).toBeNull();
    expect(kept()).toBeNull();
    act(() => perf.set(answered([FLAGGED])));
    expect(offer()).not.toBeNull();
    expect(kept()?.week).toBe("w1");
  });
});

describe("Train — pull to refresh", () => {
  function pullDown(el: Element) {
    const startTouch = [{ clientX: 180, clientY: 100 }];
    const moveTouch = [{ clientX: 180, clientY: 280 }];
    fireEvent.touchStart(el, {
      touches: startTouch,
      changedTouches: startTouch,
    });
    fireEvent.touchMove(el, {
      touches: moveTouch,
      changedTouches: moveTouch,
    });
    fireEvent.touchEnd(el, { changedTouches: moveTouch });
  }

  it("refreshes read-only Train data without mutating the run schedule", async () => {
    const { profile, plan } = runnerWithLifting();
    h.profile = profile;
    h.set(plan);
    const { container } = renderTrain("/program?day=0");
    await screen.findByRole("button", { name: WORKOUT.start });

    const indicator = container.querySelector("[data-pull-indicator]");
    expect(indicator).not.toBeNull();
    const shell = indicator!.parentElement!;

    pullDown(shell);

    await waitFor(() => {
      expect(h.refreshPerformance).toHaveBeenCalledTimes(1);
      expect(h.refreshProfile).toHaveBeenCalledTimes(1);
    });
    expect(h.refreshRunSchedule).not.toHaveBeenCalled();
  });

  it("suppresses pull-to-refresh while exercise reorder mode is active", async () => {
    const { profile, plan } = runnerWithLifting();
    h.profile = profile;
    h.set(plan);
    const { container } = renderTrain("/program?day=0");
    await screen.findByRole("button", { name: WORKOUT.start });

    // The session's own menu is the one place its order is changed.
    fireEvent.click(screen.getByRole("button", { name: "Manage session" }));
    fireEvent.click(await screen.findByRole("button", { name: /Reorder/i }));
    await screen.findByRole("button", { name: "Done", hidden: true });

    const shell = container.querySelector(
      "[data-pull-indicator]"
    )!.parentElement!;
    pullDown(shell);

    expect(h.refreshPerformance).not.toHaveBeenCalled();
    expect(h.refreshProfile).not.toHaveBeenCalled();
  });
});

describe("Train — historical week read-only guard", () => {
  it("hides Reorder exercises and per-exercise edit menus when viewing a past week", async () => {
    const { profile, plan } = runnerWithLifting();
    h.profile = profile;
    h.viewingHistoryIndex = 0;
    h.set({
      ...plan,
      weekNumber: 2,
      weekHistory: [
        {
          weekNumber: 1,
          workouts: plan.workouts,
        },
      ],
    });
    renderTrain();

    const firstExName = plan.workouts[0].exercises[0].name;
    await screen.findByText(firstExName);

    // Individual exercise edit menus must not be rendered on past weeks
    expect(
      screen.queryByRole("button", {
        name: new RegExp(`options for ${firstExName}`, "i"),
      })
    ).toBeNull();
    expect(screen.queryByRole("button", { name: /Add exercise/i })).toBeNull();

    // Nor the session's own menu, which holds Reorder
    expect(screen.queryByRole("button", { name: "Manage session" })).toBeNull();
    expect(
      screen.queryByRole("button", { name: /Reorder exercises/i })
    ).toBeNull();
  });
});

describe("Train — race-prep phase subtitle and post-race recovery banner", () => {
  function hybridRacePlan(opts: {
    currentWeek: number;
    totalWeeks: number;
    phase?: "recovery";
    raceWeek?: "taper" | "race" | "after";
    recoveryEndDate?: string;
    clearRuns?: boolean;
  }): { profile: UserProfile; plan: ProgramState } {
    const setup = buildPlan({
      primaryGoal: "running",
      nutritionPhase: "recomp",
      experience: "intermediate",
      liftDays: 3,
      preferredSplit: "full_body",
      runMode: "race_prep",
      raceGoal: {
        distance: "marathon",
        targetDate: "2027-04-18",
        eventName: "Spring Marathon",
      },
      weeklyRunDays: 4,
      equipment: "full_gym",
      injuries: [],
      currentDate: WEDNESDAY,
      preserveHistory: false,
    });
    const plan = JSON.parse(JSON.stringify(setup.programState)) as ProgramState;
    plan.weekNumber = opts.currentWeek + 1;
    plan.raceWeek = opts.raceWeek;
    if (plan.runPlan) {
      plan.runPlan.currentWeek = opts.currentWeek;
      plan.runPlan.totalWeeks = opts.totalWeeks;
      plan.runPlan.phase = opts.phase;
      if (opts.recoveryEndDate) {
        plan.runPlan.recoveryEndDate = opts.recoveryEndDate;
      }
    }
    if (opts.clearRuns) {
      plan.runDays = [];
    }
    const profile = JSON.parse(
      JSON.stringify({
        uid: "u1",
        athleteType: "Hybrid",
        weightKg: 70,
        sex: "female",
        ...setup.profileUpdates,
      })
    ) as UserProfile;
    return { profile, plan };
  }

  it("keeps canonical Base, Build, and Race phases in the Train header during hybrid race prep", async () => {
    const base = hybridRacePlan({
      currentWeek: 5,
      totalWeeks: 18,
    });
    h.profile = base.profile;
    h.set(base.plan);
    renderTrain();

    await screen.findByText(/Week 6 of 18 · Base · Spring Marathon/);

    cleanup();
    const build = hybridRacePlan({
      currentWeek: 9,
      totalWeeks: 18,
    });
    h.profile = build.profile;
    h.set(build.plan);
    renderTrain();

    await screen.findByText(/Week 10 of 18 · Build · Spring Marathon/);

    cleanup();
    const race = hybridRacePlan({
      currentWeek: 17,
      totalWeeks: 18,
      raceWeek: "race",
    });
    h.profile = race.profile;
    h.set(race.plan);
    renderTrain();

    await screen.findByText(/Week 18 of 18 · Race · Spring Marathon/);
  });

  it("mounts the post-race recovery banner on a lift-only day when the recovery week has no scheduled runs", async () => {
    const { profile, plan } = hybridRacePlan({
      currentWeek: 18,
      totalWeeks: 18,
      phase: "recovery",
      raceWeek: "after",
      recoveryEndDate: "2026-12-09",
      clearRuns: true,
    });
    h.profile = profile;
    h.set(plan);
    renderTrain("/program?day=0");

    await screen.findByText(/Recovering · \d+ days? left/i);
  });

  it("takes race week's card away once the race is run", async () => {
    const { profile, plan } = hybridRacePlan({
      currentWeek: 17,
      totalWeeks: 18,
      raceWeek: "race",
    });
    const race = {
      id: `runday_${WEDNESDAY}_marathon_race`,
      dayIndex: 3,
      date: WEDNESDAY,
      weekKey: "2026-11-23",
      templateId: "marathon_race",
      type: "race" as const,
      status: "planned" as const,
      completed: false,
    };
    const raceWeekCard = () =>
      screen.queryByText(/One short session this week, with nothing heavy/);
    h.profile = profile;
    // Race week's lifting is a lighter week's.
    h.set({ ...plan, currentPhase: "deload", runDays: [race] });
    renderTrain();
    await waitFor(() => expect(raceWeekCard()).not.toBeNull());

    cleanup();
    seedFirestore({
      "users/u1/runs/race": {
        date: WEDNESDAY,
        completedAt: noonOf(WEDNESDAY),
        createdAt: noonOf(WEDNESDAY),
        distance: 42_300,
        duration: 14_400,
        avgPace: 340,
        activityType: "race",
        scheduledRunId: race.id,
      },
    });
    renderTrain();
    await screen.findByRole("button", { name: "View this run" });
    expect(raceWeekCard()).toBeNull();
    // Nothing on the day asks for more running either.
    expect(
      screen.getByText("Rest now and let your legs recover.")
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Start free run" })).toBeNull();
  });

  it("holds the level suggestion back from the taper to the end of recovery", async () => {
    const suggested = async (
      opts: Partial<Parameters<typeof hybridRacePlan>[0]>
    ) => {
      const { profile, plan } = hybridRacePlan({
        currentWeek: 9,
        totalWeeks: 18,
        ...opts,
      });
      h.profile = profile;
      h.set(plan);
      renderTrain("/program?day=0");
      // Named in the list and in the length preview over it.
      await screen.findAllByText(plan.workouts[0].exercises[0].name);
      const shown = screen.queryByText("Level suggestion") !== null;
      cleanup();
      return shown;
    };
    expect(await suggested({})).toBe(true);
    for (const raceWeek of ["taper", "race", "after"] as const)
      expect(await suggested({ raceWeek }), raceWeek).toBe(false);
    expect(
      await suggested({ phase: "recovery", recoveryEndDate: "2026-12-09" })
    ).toBe(false);
  });
});

/* D2: with an illness that reaches the whole body the lifts wait with the
   runs. Train says it once, over the lift it keeps, and nothing on the page
   or in a link starts that lift. */
describe("Train — ill on a lifting day", () => {
  /** A runner's plan with lifts, `kind` said today, and the runs off. */
  async function openIll(at: string, kind: "ill" | null = "ill") {
    const { profile, plan } = runnerWithLifting();
    // Today, the Wednesday, is a lifting day of the usual week.
    h.profile = {
      ...profile,
      weekSchedule: [0, 1, 2, 3, 4, 5, 6].map((day) => ({
        day,
        type: [1, 3, 5].includes(day) ? "lift" : day ? "run" : "rest",
      })),
    };
    h.set({
      ...plan,
      runDays: kind ? [] : plan.runDays,
      runPlan: {
        ...plan.runPlan,
        ...(kind && {
          pause: { kind, since: WEDNESDAY, askedWeek: "2026-11-23" },
        }),
      },
    });
    renderTrain(at);
    await screen.findAllByRole("heading", { level: 1 });
    await act(() => flushSnapshots());
  }

  it("says it once and calls the day no lift day, on the Run link too", async () => {
    for (const at of ["/program?day=0", "/program?tab=run"]) {
      await openIll(at);
      expect(screen.getAllByText("Rest until you’re better")).toHaveLength(1);
      expect(
        screen.getAllByRole("button", { name: "How is it?" })
      ).toHaveLength(1);
      expect(screen.queryByText("Lift day")).toBeNull();
      cleanup();
    }
  });

  it("offers no way to start the lift: not the card, not its options", async () => {
    await openIll("/program?day=0");
    expect(start()).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Manage session" }));
    await screen.findByText("Skip session");
    expect(screen.queryByText("Short on time?")).toBeNull();
    expect(screen.queryByText("Switch gym")).toBeNull();
  });

  it("nor its Time today, which starts a shorter one", async () => {
    const lengths = () =>
      screen.queryByRole("region", { name: "Workout length" });
    await openIll("/program?day=0", null);
    expect(lengths()).toBeInTheDocument();
    cleanup();
    await openIll("/program?day=0");
    expect(lengths()).toBeNull();
  });

  it("offers no lighter week of the training it holds off", async () => {
    const lighter = async (kind: "ill" | null) => {
      await openIll("/program?day=0", kind);
      fireEvent.click(screen.getByRole("button", { name: "More options" }));
      // The menu is open: its other row is there.
      await screen.findByRole("dialog", { name: "This week" });
      return screen.queryByText("Take a lighter week");
    };
    expect(await lighter(null)).toBeInTheDocument();
    cleanup();
    expect(await lighter("ill")).toBeNull();
  });

  it("a link that starts the lift only opens its day", async () => {
    await openIll("/program?day=0&start=1");
    expect(screen.queryByText("Workout under way")).toBeNull();
    expect(screen.getByText("Rest until you’re better")).toBeInTheDocument();
    cleanup();
    await openIll("/program?day=0&express=1");
    expect(screen.queryByRole("dialog")).toBeNull();
    cleanup();
    // The same link with nothing said starts it.
    await openIll("/program?day=0&start=1", null);
    expect(await screen.findByText("Workout under way")).toBeInTheDocument();
  });
});

/* The ease-week nudge waits only while the lighter-week offer is on the
   page. Train hands the run section the banner on every day without a lift,
   drawn or not, and the section read the banner's being there as an offer:
   from 15 December 2026 the nudge showed on no such day. */
describe("Train — an easier week offered to a runner", () => {
  const TEMPO = {
    id: `runday_${WEDNESDAY}_tempo_30`,
    dayIndex: 3,
    date: WEDNESDAY,
    weekKey: "2026-11-23",
    templateId: "tempo_30",
    type: "tempo",
    status: "planned",
    completed: false,
  };
  const HARDER = (day: string) => ({
    date: day,
    completedAt: noonOf(day),
    createdAt: noonOf(day),
    distance: 6000,
    duration: 2100,
    avgPace: 350,
    activityType: "easy",
    relativeEffort: "harder",
  });
  const nudge = () => screen.queryByText("Take this week easier?");

  /** Two runs harder than expected, a tempo today and no lift. */
  async function openRunDay() {
    const setup = buildPlan({
      primaryGoal: "running",
      nutritionPhase: "recomp",
      experience: "intermediate",
      liftDays: 0,
      preferredSplit: "full_body",
      runMode: "race_prep",
      raceGoal: { distance: "marathon", targetDate: "2027-04-18" },
      weeklyRunDays: 4,
      equipment: "full_gym",
      injuries: [],
      currentDate: WEDNESDAY,
      preserveHistory: false,
    });
    h.profile = {
      uid: "u1",
      athleteType: "Runner",
      weightKg: 70,
      sex: "female",
      ...setup.profileUpdates,
    };
    h.set({
      ...(JSON.parse(JSON.stringify(setup.programState)) as ProgramState),
      runDays: [TEMPO],
    });
    seedFirestore({
      "users/u1/runs/a": HARDER("2026-11-24"),
      "users/u1/runs/b": HARDER("2026-11-22"),
    });
    renderTrain();
    await screen.findByRole("heading", { name: "30 Min Tempo" });
  }

  it("shows on a day with no lift when no lighter week is offered", async () => {
    await openRunDay();
    await waitFor(() => expect(nudge()).not.toBeNull());
    expect(
      screen.queryByRole("button", { name: "Consider a lighter week" })
    ).toBeNull();
  });

  it("waits while a lighter week is offered", async () => {
    localStorage.setItem(
      "u1:tropos.train.lighterWeekOffer",
      JSON.stringify({ week: "w1", reason: "Kept from the last visit." })
    );
    perf.set({ loading: true, failed: false, weeks: [] });
    await openRunDay();
    await screen.findByRole("button", { name: "Consider a lighter week" });
    await act(() => flushSnapshots());
    expect(nudge()).toBeNull();
    // The read takes the offer back, and the nudge has its turn.
    act(() => perf.set({ loading: false, failed: false, weeks: [] }));
    await waitFor(() => expect(nudge()).not.toBeNull());
  });
});

/* The plan is read again each time Train comes back, and "Time today" waited
   for that answer: it dropped in after the page and pushed the exercises
   down on every visit. */
it("draws Time today with the plan, not after the server has answered", async () => {
  const { profile, plan } = runnerWithLifting();
  h.profile = profile;
  h.readiness = "pending";
  h.set(plan);
  try {
    renderTrain("/program?day=0");
    await screen.findByRole("button", { name: WORKOUT.start });
    expect(
      screen.getByRole("region", { name: "Workout length" })
    ).toBeInTheDocument();
  } finally {
    h.readiness = "ready";
  }
});

/* "3 lift · 3 run" read as a mistake to someone meeting the page. */
it("counts the week in lifts and runs under Train's title", async () => {
  const { profile, plan } = runnerWithLifting();
  h.profile = profile;
  h.set(plan);
  await act(async () => {
    renderTrain();
  });
  expect(await screen.findByText(/ · 3 lifts · 3 runs$/)).toBeInTheDocument();
  await act(async () => {
    h.set({ ...plan, workouts: plan.workouts.slice(0, 1) });
  });
  expect(await screen.findByText(/ · 1 lift · 3 runs$/)).toBeInTheDocument();
});

/**
 * A run's own page (`/program/run/:date`, TrainWk1 call 2): the run on its
 * photograph with its one button, the session in its parts, and what can be
 * done to it. Every action Home's day sheet offers is here, and one that
 * lands goes back to Train. What each action does is
 * `DayActionSheet.test.tsx`'s, which draws the same rows (`RunDayRows`) from
 * the same day (`useRunDay`).
 */
import { afterEach, describe, expect, it, vi, beforeEach } from "vitest";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import type { UserProfile } from "@/lib/auth";
import type {
  ProgramState,
  ScheduledRunDay,
} from "@/features/program/programTypes";
import { APPLIED } from "@/features/program/programOutcome";
import { addLocalDays, localDateString, localWeekKey } from "@/lib/dateHelpers";
import type { SavedRunDoc } from "@/lib/runClaims";
import type { ClaimState } from "@/lib/scheduledRunCompletion";
import { RACE_PLAN_UPGRADE_PATH } from "@/lib/racePlanAccess";
import { formatShortWeekdayDayMonth } from "@/utils/formatters";

const h = vi.hoisted(() => ({
  engine: null as Record<string, unknown> | null,
  unit: "km" as "km" | "mi",
  claims: new Map<string, unknown>(),
  extras: new Map<string, unknown[]>(),
  locked: false,
  underWay: null as unknown,
  profile: {} as Record<string, unknown>,
}));

vi.mock("@/features/program/useProgramEngine", () => ({
  useProgramEngine: () => h.engine,
}));
vi.mock("@/components/program/ProgramOfflineBanner", () => ({
  default: () => null,
}));
vi.mock("@/hooks/useDistanceUnit", () => ({
  useDistanceUnit: () => h.unit,
}));
vi.mock("@/hooks/useClaimMapForProgram", () => ({
  useClaimMapForProgram: () => ({
    claimMap: h.claims,
    unclaimedByDate: h.extras,
  }),
}));
vi.mock("@/features/program/useRollingSessionContexts", () => ({
  useRollingSessionContexts: () => null,
}));
vi.mock("@/hooks/useRacePlanLock", () => ({
  useRacePlanLocked: () => h.locked,
}));
vi.mock("@/hooks/useProCtaLabel", () => ({
  useProCtaLabel: () => "Go Pro",
}));
vi.mock("@/hooks/useSessionsInFlight", () => ({
  useSessionsInFlight: () => ({
    drafts: [],
    run: h.underWay,
    routines: new Map(),
  }),
}));
vi.mock("@/lib/speechUnlock", () => ({ unlockSpeech: vi.fn() }));
const baseProfile = {
  uid: "u1",
  displayName: "Alex",
  weekSchedule: Array.from({ length: 7 }, (_, day) => ({
    day,
    type: day === new Date().getDay() ? "run" : "rest",
  })),
} as UserProfile;
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    user: { uid: "u1" },
    profile: { ...baseProfile, ...h.profile },
  }),
}));
vi.mock("@/lib/firebase", () => ({
  db: {},
  auth: { currentUser: { uid: "u1" } },
}));

import RunSession from "../RunSession";

const today = localDateString(new Date());

function runDay(over: Partial<ScheduledRunDay> = {}): ScheduledRunDay {
  return {
    id: "runday_today",
    dayIndex: new Date().getDay(),
    date: today,
    weekKey: localWeekKey(new Date()),
    templateId: "easy_30",
    type: "easy",
    completed: false,
    status: "planned",
    ...over,
  };
}

function engine(runDays: ScheduledRunDay[]) {
  return {
    programState: {
      goal: "recomp",
      currentPhase: "base",
      weekNumber: 1,
      splitType: "ppl",
      workouts: [],
      settings: { autoProgression: true, smallPlates: false },
      weekHistory: [],
      programSchemaVersion: 2,
      runDays,
    } as unknown as ProgramState,
    loading: false,
    recentLayoff: "none",
    recentRuns: [],
    overrideRunDay: vi.fn(),
    markManualComplete: vi.fn(async () => APPLIED),
    skipRunDay: vi.fn(async () => APPLIED),
    skipWorkoutDay: vi.fn(async () => APPLIED),
    restoreRunDay: vi.fn(async () => APPLIED),
    restoreWorkoutDay: vi.fn(async () => APPLIED),
    moveRunDay: vi.fn(async () => APPLIED),
  };
}

/** The address the page is at, as the test can read it. */
function Address() {
  const location = useLocation();
  return (
    <p data-testid="address">{`${location.pathname}${location.search}`}</p>
  );
}

function open(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route
          path="/program/run/:date"
          element={
            <>
              <RunSession />
              <Address />
            </>
          }
        />
        <Route path="*" element={<Address />} />
      </Routes>
    </MemoryRouter>
  );
}

beforeEach(() => {
  h.engine = engine([runDay()]);
  h.unit = "km";
  h.claims = new Map();
  h.extras = new Map();
  h.locked = false;
  h.underWay = null;
  h.profile = {};
});

const claimed = (state: Partial<ClaimState>) =>
  new Map([
    [
      "runday_today",
      { manualCompleted: false, legacyCompleted: false, ...state },
    ],
  ]);
const address = () => screen.getByTestId("address");
/** The line over the run's name: "Today · 30 min". */
const facts = () =>
  document
    .querySelector("[data-session-photo] p")!
    .textContent!.replace(/\s+/g, " ");

describe("a run's own page", () => {
  it("draws the run, its session and what can be done, with no close button", () => {
    open(`/program/run/${today}`);
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: `Run on ${formatShortWeekdayDayMonth(new Date())}`,
      })
    ).toBeInTheDocument();
    expect(
      screen.getAllByRole("heading", { level: 2 }).map((el) => el.textContent)
    ).toEqual(["Easy 30", "Session plan", "This run"]);
    for (const name of ["Mark as done", "Skip this run", "Move to another day"])
      expect(screen.getByRole("button", { name })).toBeInTheDocument();
    expect(
      screen.getByRole("combobox", { name: "Swap for another run" })
    ).toBeEnabled();
    // The page's way back is its header's; the sheet's close is not drawn.
    expect(
      screen.queryByRole("button", { name: "Close" })
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Back to Train" })
    ).toBeInTheDocument();
  });

  it("marks the run done, then goes back to Train on its day", async () => {
    open(`/program/run/${today}`);
    fireEvent.click(screen.getByRole("button", { name: "Mark as done" }));
    await waitFor(() =>
      expect(screen.getByTestId("address")).toHaveTextContent(
        `/program?tab=run&rday=${today}`
      )
    );
    expect(h.engine?.markManualComplete).toHaveBeenCalledWith("runday_today");
  });

  it("skips the run, then goes back to Train", async () => {
    open(`/program/run/${today}`);
    fireEvent.click(screen.getByRole("button", { name: "Skip this run" }));
    await waitFor(() =>
      expect(screen.getByTestId("address")).toHaveTextContent(
        `/program?tab=run&rday=${today}`
      )
    );
    expect(h.engine?.skipRunDay).toHaveBeenCalledWith("runday_today");
  });

  it("shows only the run on a day with both, never the day's lift", () => {
    h.profile = {
      weekSchedule: Array.from({ length: 7 }, (_, day) => ({
        day,
        type: day === new Date().getDay() ? "both" : "rest",
      })),
    };
    h.engine = engine([runDay()]);
    (h.engine.programState as ProgramState).workouts = [
      { dayName: "Push", dayType: "lift", exercises: [], completed: false },
    ];
    open(`/program/run/${today}`);
    expect(
      screen.getByRole("button", { name: "Skip this run" })
    ).toBeInTheDocument();
    expect(screen.queryByText(/Skip this lift/)).not.toBeInTheDocument();
    expect(screen.queryByText("Push")).not.toBeInTheDocument();
    expect(screen.queryByText("Manage day")).not.toBeInTheDocument();
  });

  it("sends a day with no run to Train's Run tab on that day", () => {
    h.engine = engine([]);
    open(`/program/run/${today}`);
    expect(screen.getByTestId("address")).toHaveTextContent(
      `/program?tab=run&rday=${today}`
    );
  });

  it("sends an address that names no real day to Train's Run tab", () => {
    // The shape of a date, but no day: it would read as one in February.
    for (const date of ["next-tuesday", "2026-13-45", "2026-02-30"]) {
      const { unmount } = open(`/program/run/${date}`);
      expect(screen.getByTestId("address"), date).toHaveTextContent(
        /^\/program\?tab=run$/
      );
      unmount();
    }
  });

  it("opens at its top", () => {
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    open(`/program/run/${today}`);
    expect(scrollTo).toHaveBeenCalledWith(0, 0);
    scrollTo.mockRestore();
  });
});

/** A 5K in 25:00, confirmed, and an age. */
const RUNNER = {
  runFitness: {
    benchmark: { distanceM: 5000, timeS: 1500 },
    vdot: 38.3,
    source: "manual",
    updatedAt: "2026-09-01T00:00:00.000Z",
    pendingConfirmation: false,
  },
  maxHeartRate: 185,
};
const INTERVALS = { templateId: "6x1k", type: "intervals" } as const;

describe("the session, in its parts", () => {
  it("names an interval run by its kind and draws its repeats as they are run", () => {
    h.profile = RUNNER;
    h.engine = engine([runDay(INTERVALS)]);
    open(`/program/run/${today}`);
    // Its facts: the day, the minutes and the pace.
    expect(facts()).toMatch(/^Today · about \d+ min · \d:\d\d–\d:\d\d \/km$/);
    expect(
      screen.getByRole("heading", { name: "Intervals" })
    ).toBeInTheDocument();
    expect(document.querySelector('[data-run-shape="6"]')).not.toBeNull();
    const steps = screen
      .getAllByRole("listitem")
      .map((el) => el.textContent ?? "");
    expect(steps[0]).toBe("Warm-upEasy jogging10 min");
    expect(steps[1]).toMatch(
      /^Repeat 6 timesHard1 km\d:\d\d–\d:\d\d \/kmZ5 \d+–\d+ bpmEasy jog3 min 30 sGet your breath back$/
    );
    expect(steps[2]).toBe("Cool-downEasy jogging5 min");
    const bars = document.querySelectorAll("[data-session-bars] > span");
    expect(bars).toHaveLength(11);
    expect((bars[0] as HTMLElement).style.flexGrow).not.toBe(
      (bars[1] as HTMLElement).style.flexGrow
    );
  });

  it("gives an easy run its minutes and pace, and no steps", () => {
    h.profile = RUNNER;
    h.engine = engine([runDay({ templateId: "easy_40" })]);
    open(`/program/run/${today}`);
    const whole = document.querySelector("[data-session-whole]")!;
    expect(whole.textContent).toMatch(
      /^Time40 minPace\d:\d\d–\d:\d\d \/kmHeart rate\d+–\d+ bpm$/
    );
    expect(screen.queryByText("Warm-up")).toBeNull();
    // How it should feel, outside "Why this run", and why it is in the week.
    expect(
      screen
        .getAllByText("Easy: you can talk in full sentences. Slower is fine.")
        .filter((el) => !el.closest("details"))
    ).toHaveLength(1);
    expect(screen.getByText("Why this run")).toBeInTheDocument();
  });

  it("follows the person's miles, and fuels a long run", () => {
    h.profile = RUNNER;
    h.unit = "mi";
    h.engine = engine([runDay({ templateId: "long_16k", type: "long" })]);
    open(`/program/run/${today}`);
    expect(
      screen.getByRole("heading", { name: /^Long 9\.9.mi$/ })
    ).toBeInTheDocument();
    const whole = document.querySelector("[data-session-whole]")!.textContent!;
    expect(whole).toMatch(/^Distance9\.9 miTimeAbout \d+ min/);
    expect(whole).toMatch(/\/mi/);
    expect(document.body.textContent).not.toMatch(/\d km|\/km/);
    expect(screen.getByText(/carb/i)).toBeInTheDocument();
  });

  it("asks for no pace with no benchmark", () => {
    h.engine = engine([runDay(INTERVALS)]);
    open(`/program/run/${today}`);
    expect(document.body).toHaveTextContent("Repeat 6 times");
    expect(document.body.textContent).not.toMatch(/\/km/);
  });
});

describe("the page's one button", () => {
  const dayAway = (n: number) => {
    const date = addLocalDays(new Date(), n);
    return {
      key: localDateString(date),
      run: runDay({
        dayIndex: date.getDay(),
        date: localDateString(date),
        weekKey: localWeekKey(date),
      }),
    };
  };

  it("starts today's run, straight into it", () => {
    open(`/program/run/${today}`);
    fireEvent.click(screen.getByRole("button", { name: "Start run" }));
    expect(address()).toHaveTextContent(
      "/run?template=easy_30&scheduledRunId=runday_today&start=1"
    );
  });

  it("sets up another day's run and names the day", () => {
    for (const [away, said] of [
      [1, "Tomorrow"],
      [-1, null],
      [3, null],
    ] as const) {
      const { key, run } = dayAway(away);
      h.engine = engine([run]);
      const { unmount } = open(`/program/run/${key}`);
      expect(facts().split(" · ")[0]).toBe(
        said ?? formatShortWeekdayDayMonth(addLocalDays(new Date(), away))
      );
      expect(screen.queryByRole("button", { name: "Start run" })).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Set up run" }));
      expect(address().textContent).toBe(
        "/run?template=easy_30&scheduledRunId=runday_today"
      );
      unmount();
    }
  });

  it("offers a free run and Pro where the race plan waits on Pro", () => {
    h.locked = true;
    open(`/program/run/${today}`);
    expect(
      screen.getByText(/^Your race plan is part of Pro\./)
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Start run" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Free run" }));
    expect(address().textContent).toBe("/run?type=freerun&start=1");
  });

  it("goes to Pro, or to a plan that is free, from there", () => {
    h.locked = true;
    for (const [name, to] of [
      ["Go Pro", RACE_PLAN_UPGRADE_PATH],
      ["Change to a free plan", "/settings/run-plan"],
    ]) {
      const { unmount } = open(`/program/run/${today}`);
      fireEvent.click(screen.getByRole("button", { name }));
      expect(address().textContent).toBe(to);
      unmount();
    }
  });

  it("still opens another day's run on a plan that waits on Pro", () => {
    h.locked = true;
    const { key, run } = dayAway(2);
    h.engine = engine([run]);
    open(`/program/run/${key}`);
    expect(
      screen.getByRole("button", { name: "Set up run" })
    ).toBeInTheDocument();
    expect(screen.queryByText(/^Your race plan is part of Pro/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Go Pro" })).toBeNull();
  });

  it("always starts the race itself", () => {
    h.locked = true;
    h.engine = engine([runDay({ templateId: "10k_race", type: "race" })]);
    open(`/program/run/${today}`);
    fireEvent.click(screen.getByRole("button", { name: "Start race" }));
    expect(address()).toHaveTextContent(/template=10k_race.*start=1$/);
  });

  it("offers Resume in Start's place while a run is under way", () => {
    h.underWay = {
      config: { activityType: "easy", planMetadata: {} },
      phase: "paused",
      isRunning: false,
      accumulatedSeconds: 305,
      lastWriteAt: 0,
    };
    open(`/program/run/${today}`);
    expect(screen.queryByRole("button", { name: "Start run" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Resume Easy run" }));
    expect(address()).toHaveTextContent(/^\/run\?resume=1$/);
  });

  it("opens a finished run as it was saved, with nothing left to change", () => {
    h.claims = claimed({ claimedSavedRunId: "saved-1" });
    open(`/program/run/${today}`);
    expect(facts()).toBe("Completed · Today · 30 min");
    // The session it was is still there to read.
    expect(screen.getByText("Session plan")).toBeInTheDocument();
    expect(screen.queryByText("This run")).toBeNull();
    expect(screen.queryByRole("combobox")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "View this run" }));
    expect(address().textContent).toBe("/run/saved-1");
  });

  it("says a run marked by hand, or done on another day, for what it is", () => {
    h.claims = claimed({ manualCompleted: true });
    const { unmount } = open(`/program/run/${today}`);
    expect(facts()).toMatch(/^Marked complete · /);
    expect(screen.queryByRole("button", { name: "View this run" })).toBeNull();
    unmount();
    // Monday 7 September 2026.
    h.claims = claimed({
      manualCompleted: true,
      claimedSavedRunId: "run-monday",
      claimedRunDate: "2026-09-07",
    });
    open(`/program/run/${today}`);
    expect(facts()).toMatch(/^Done Mon · /);
  });

  it("puts a skipped run back on the plan, and says so once", async () => {
    h.engine = engine([runDay({ status: "skipped" })]);
    open(`/program/run/${today}`);
    expect(facts()).toMatch(/^Skipped · /);
    expect(screen.queryByText("This run")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Restore to plan" }));
    await waitFor(() =>
      expect(address()).toHaveTextContent(`/program?tab=run&rday=${today}`)
    );
    expect(h.engine?.restoreRunDay).toHaveBeenCalledWith("runday_today");
    expect(h.engine?.markManualComplete).not.toHaveBeenCalled();
  });

  it("keeps Mark as done for a skipped run that was run after all", () => {
    h.engine = engine([runDay({ status: "skipped" })]);
    h.extras = new Map([
      [today, [{ id: "extra", date: today, distance: 2000 } as SavedRunDoc]],
    ]);
    open(`/program/run/${today}`);
    expect(
      screen.getByRole("button", {
        name: /^Mark as done.*Mark this skipped slot as done\?/,
      })
    ).toBeInTheDocument();
    expect(
      screen.getAllByRole("button", { name: "Restore to plan" })
    ).toHaveLength(1);
  });
});

describe("a race", () => {
  it("has its two ways not to be run, and no swap, move or mark", () => {
    h.engine = engine([runDay({ templateId: "10k_race", type: "race" })]);
    open(`/program/run/${today}`);
    const rows = screen.getByText("This run").closest("section")!;
    expect(
      within(rows)
        .getAllByRole("button")
        .map((el) => el.textContent)
    ).toEqual(["DNF: started but didn’t finish", "DNS: didn’t start"]);
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.getByText(/keeps its template\.$/)).toBeInTheDocument();
    expect(document.querySelector("[data-session-whole]")!.textContent).toMatch(
      /^Distance10 km/
    );
  });

  it("that passed without a run says so, with the way back", () => {
    h.engine = engine([
      runDay({ templateId: "10k_race", type: "race", status: "race_no_show" }),
    ]);
    open(`/program/run/${today}`);
    expect(facts()).toMatch(/^[^·]+ passed · /);
    expect(
      screen.getByRole("button", { name: "Restore to plan" })
    ).toBeInTheDocument();
  });
});

/** A command held until the test lets it land. */
function held() {
  let land: (value: typeof APPLIED) => void = () => {};
  const command = vi.fn(
    () =>
      new Promise<typeof APPLIED>((resolve) => {
        land = resolve;
      })
  );
  return { command, land: () => land(APPLIED) };
}

describe("going back from a run's page opened from Train", () => {
  /* Home, then Train's Run tab, then the run's page, as the app's own
     history holds them: Back goes one step, to Train. */
  const train = `/program?tab=run&rday=${today}`;
  function openFromTrain() {
    return render(
      <MemoryRouter
        initialEntries={["/", train, `/program/run/${today}`]}
        initialIndex={2}
      >
        <Routes>
          <Route path="/" element={<Address />} />
          <Route path="/program" element={<Address />} />
          <Route
            path="/program/run/:date"
            element={
              <>
                <RunSession />
                <Address />
              </>
            }
          />
        </Routes>
      </MemoryRouter>
    );
  }
  beforeEach(() => {
    // `cameFromInApp`: the router keeps each entry's place on it.
    window.history.replaceState({ idx: 2 }, "");
  });
  afterEach(() => {
    window.history.replaceState(null, "");
  });

  it("runs a skip tapped twice once, and lands on Train, not past it", async () => {
    const skip = held();
    h.engine = { ...engine([runDay()]), skipRunDay: skip.command };
    openFromTrain();
    const button = screen.getByRole("button", { name: "Skip this run" });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(button).toBeDisabled();
    skip.land();
    await waitFor(() =>
      expect(screen.getByTestId("address")).toHaveTextContent(train)
    );
    // Settled there: nothing goes back a second time.
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.getByTestId("address")).toHaveTextContent(train);
    expect(skip.command).toHaveBeenCalledTimes(1);
  });

  it("goes back once when Back comes before the skip lands", async () => {
    const skip = held();
    h.engine = { ...engine([runDay()]), skipRunDay: skip.command };
    openFromTrain();
    fireEvent.click(screen.getByRole("button", { name: "Skip this run" }));
    fireEvent.click(screen.getByRole("link", { name: "Back to Train" }));
    await waitFor(() =>
      expect(screen.getByTestId("address")).toHaveTextContent(train)
    );
    skip.land();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.getByTestId("address")).toHaveTextContent(train);
    expect(skip.command).toHaveBeenCalledTimes(1);
  });

  it("goes back once for a second tap on Train", async () => {
    openFromTrain();
    const link = screen.getByRole("link", { name: "Back to Train" });
    fireEvent.click(link);
    fireEvent.click(link);
    await waitFor(() =>
      expect(screen.getByTestId("address")).toHaveTextContent(train)
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.getByTestId("address")).toHaveTextContent(train);
  });
});

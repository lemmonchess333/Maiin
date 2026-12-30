import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  render,
  screen,
  fireEvent,
  waitFor,
  act,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import RunPlanSettings from "../RunPlanSettings";
import { upcomingRaceSpaceDefs } from "@/features/spaces/spaceDefs";
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "@/lib/dateHelpers";
import { generateSchedule } from "@/lib/scheduleUtils";
import type { UserProfile } from "@/lib/auth";
import type { RunSummaryItem } from "@/hooks/useRunningStats";
import type { ProgramState } from "@/features/program/programTypes";
import type { ProgramReadiness } from "@/features/program/useProgram";
import { SETUP_OPTIONS, SPORT_CHANGE } from "@/test/journeyScreens";
import { EXERCISE_WARNING } from "@/lib/exerciseWarning";
import { formatDayMonthYear } from "@/utils/formatters";

/**
 * Run-Split contract, rebuilt for RUN-EV-02 (owner decision, P0): the
 * dedicated run-plan editor saves through ONE current-draft buildPlan
 * computation and ONE atomic configurePlan commit. These tests read the
 * callable payload — profileUpdates + programState + weekSchedule land
 * together or not at all — so they pin the coherence the old two-write
 * path could not: targets, schedule slots, plan rows and the goal all
 * derive from the same draft.
 *
 * Races plan PR3's two doors (deep-link + catalogue picker) still write
 * the same raceGoal + eventSpaceId — now inside profileUpdates.
 */

// jsdom implements no layout, so scrollIntoView is absent. The reveal
// behaviour asserts FOCUS, which jsdom does implement; the scroll is the
// half only a real browser can show.
Element.prototype.scrollIntoView = vi.fn();

const configureSpy = vi.fn(async (..._args: unknown[]) => ({ data: {} }));
vi.mock("firebase/functions", () => ({
  httpsCallable: () => configureSpy,
}));
/** Whose account is signed in: the profile the page is drawn for. */
const auth = vi.hoisted(() => ({
  currentUser: null as { uid: string } | null,
}));
vi.mock("@/lib/firebase", () => ({
  functions: {},
  db: {},
  auth,
  storage: {},
}));

/** The runs recorded in the last four weeks, as the page reads them. */
const recorded: {
  runs: RunSummaryItem[];
  /** How the read of them stands. */
  read: "loading" | "failed" | "done";
} = { runs: [], read: "done" };
vi.mock("@/hooks/useRunningStats", () => ({
  useRunningStats: () => ({
    runs: recorded.runs,
    loading: recorded.read === "loading",
    failed: recorded.read === "failed",
    refresh: vi.fn(),
  }),
}));

/**
 * The race date every test here types in. It must stay in the FUTURE:
 * a race-prep plan is built from the weeks BETWEEN today and the target,
 * so once the clock passes it there is no block to build and the first
 * week materializes fewer rows than the target asks for.
 *
 * This was the literal RACE_TARGET_DATE until 2026-09-18, and that is exactly
 * the fixture-expiry class `unit-future` exists to catch: pinned to a
 * clock of 2026-12-31 or later, two tests in this file fail with
 * `expected 3 to be 4`. The +90-day job would have gone red on
 * 2026-10-02 — a fortnight of notice, working as designed, but the
 * literal is still the defect.
 *
 * 105 days keeps the same ~15-week block the literal gave, and moves
 * with the clock instead of expiring against it.
 *
 * It also has to MISS every catalogue race date. "A deep link outranks a
 * stored draft" asserts the deep-linked race's date differs from the
 * draft's, and a bare today+105 lands on Brighton/Paris (2027-04-04)
 * when the clock reads 2026-12-20 — the derived date collides with real
 * data the literal happened to dodge. Stepping past any taken date keeps
 * the two provably distinct on every clock.
 */
/**
 * The MARATHON target, separate because a marathon block needs more
 * runway than the 10K one. Pinned to a literal 170 days out when it was
 * written, the time-limits test goes red from a clock of ~2027-02-15 —
 * three weeks from the race, too short for the planner to build a
 * marathon block, so the preview copy never renders. Keep the ~24 weeks
 * the literal bought.
 */
const MARATHON_TARGET_DATE = localDateString(addLocalDays(new Date(), 170));

const RACE_TARGET_DATE = (() => {
  const taken = new Set(
    upcomingRaceSpaceDefs(localDateString()).map((d) => d.event!.dateKey)
  );
  let d = addLocalDays(new Date(), 105);
  while (taken.has(localDateString(d))) d = addLocalDays(d, 1);
  return localDateString(d);
})();

/** Someone who lifts and runs freely (setup's Both, free running): the
 *  person whose run plan this suite edits. Someone with no running on
 *  their plan meets Add running first (the "Add running" block below). */
const baseProfile = {
  runMode: "freeform",
  runFrequency: "occasional",
  weeklyWorkoutsTarget: 4,
  primaryGoal: "hypertrophy",
  experience: "intermediate",
  equipment: "full_gym",
  injuries: [],
  weekSchedule: [],
  program: { goal: "recomp" },
} as unknown as UserProfile;

/** What `useProgram` hands the page. By default the programme has loaded
 *  and there is none: `null` once "ready" is an account with no programme
 *  document, which the save creates. */
type Programme = {
  readiness?: ProgramReadiness;
  programState?: ProgramState | null;
};

/** Race prep as a person picks it now: the mode, then whether it is a
 *  race they have entered, which the plan asks before it saves (Run9
 *  STATUS 2026-11-01). */
function pickRacePrep(entry: string = "A race I’ve entered") {
  fireEvent.click(screen.getByRole("radio", { name: /Training for a race/i }));
  fireEvent.click(screen.getByRole("radio", { name: entry }));
}

function renderPage(
  profile: UserProfile,
  path = "/settings/run-plan",
  programme: Programme = {}
) {
  const refreshProfile = vi.fn().mockResolvedValue(undefined);
  auth.currentUser = { uid: profile.uid };
  const page = ({ readiness = "ready", programState = null }: Programme) => (
    <MemoryRouter initialEntries={[path]}>
      <RunPlanSettings
        profile={profile}
        programState={programState}
        readiness={readiness}
        refreshProfile={refreshProfile}
      />
    </MemoryRouter>
  );
  const { unmount, rerender } = render(page(programme));
  return {
    refreshProfile,
    unmount,
    /** The programme arrives, as `useProgram` re-renders the page with it. */
    load: (next: Programme) => rerender(page(next)),
  };
}

type ConfigurePayload = {
  baseProgramState?: unknown;
  profileUpdates: Record<string, unknown> & {
    raceGoal?: Record<string, unknown> | null;
  };
  programState: {
    runDays?: { date: string }[];
    runPlan?: unknown;
    weekNumber?: number;
  };
  weekSchedule: { day: number; type: string }[];
};

function sentPayload(): ConfigurePayload {
  expect(configureSpy).toHaveBeenCalledTimes(1);
  return configureSpy.mock.calls[0][0] as ConfigurePayload;
}

/** First upcoming catalogue race — read from config so the test never
 *  goes stale as dateKeys are pasted forward each edition. */
function firstUpcomingRace() {
  // A distance the plan builds for: an ultra next in the catalogue (as
  // the calendar moves on) has no Distance choice to pick it by.
  const races = upcomingRaceSpaceDefs(localDateString()).filter((d) =>
    ["5k", "10k", "half", "marathon"].includes(d.event!.distance)
  );
  expect(races.length).toBeGreaterThan(0);
  return races[0];
}

/** Open the race picker on `race`'s distance, every country shown. The
 *  picker has no Distance filter of its own: the goal's Distance, chosen
 *  first, narrows it. */
function openPickerFor(race: ReturnType<typeof firstUpcomingRace>) {
  const goalDistance = {
    "5k": "5K",
    "10k": "10K",
    half: "Half",
    marathon: "Marathon",
  }[race.event!.distance as "5k" | "10k" | "half" | "marathon"];
  fireEvent.click(
    within(screen.getByRole("radiogroup", { name: "Race distance" })).getByRole(
      "radio",
      { name: goalDistance }
    )
  );
  fireEvent.click(
    screen.getByRole("button", { name: /Choose an upcoming race/i })
  );
  fireEvent.change(screen.getByLabelText("Country"), {
    target: { value: "all" },
  });
}

/** Pick `race` on its own date. A race run on several nights has a row
 *  for each, named alike but for the date (Supernova Kelpies 5K, 12 and
 *  13 March 2027), so its name alone finds more than one once the
 *  calendar makes it the first race ahead. */
function pickRace(race: ReturnType<typeof firstUpcomingRace>) {
  const night = `${race.name} ${formatDayMonthYear(parseLocalDate(race.event!.dateKey))} `;
  fireEvent.click(
    screen.getByRole("option", { name: (name) => name.startsWith(night) })
  );
}

describe("RunPlanSettings", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    configureSpy.mockClear();
    // The draft is uid-scoped localStorage; without this a draft written
    // by one test seeds the next one's editor.
    localStorage.clear();
  });

  /* Pgm7 A7: a race plan needs at least two run days a week; one already
     on fewer keeps them (Pgm5). */
  it("starts a new race plan at two run days and goes no lower (A7)", () => {
    renderPage({
      ...baseProfile,
      uid: "new-race-two-days",
      weeklyRunDaysTarget: 1,
      weeklyRunsTarget: 1,
    } as unknown as UserProfile);
    pickRacePrep();
    const less = screen.getByRole("button", { name: /Decrease run days/i });
    expect(less).toBeDisabled();
    expect(less.parentElement).toHaveTextContent("2");
  });

  it("keeps an existing race plan's one run day, and says what it needs (A7)", () => {
    renderPage({
      ...baseProfile,
      uid: "one-day-race-plan",
      runMode: "race_prep",
      raceGoal: { distance: "10k", targetDate: RACE_TARGET_DATE },
      weeklyRunDaysTarget: 1,
      weeklyRunsTarget: 1,
    } as unknown as UserProfile);
    const less = screen.getByRole("button", { name: /Decrease run days/i });
    expect(less.parentElement).toHaveTextContent("1");
    expect(less).toBeDisabled();
    expect(
      screen.getByText(/A race plan needs at least two runs a week/)
    ).toBeInTheDocument();
  });

  it("recommends three run days for a marathon (A7)", () => {
    renderPage({
      ...baseProfile,
      uid: "two-day-marathon",
      runMode: "race_prep",
      raceGoal: { distance: "marathon", targetDate: MARATHON_TARGET_DATE },
      weeklyRunDaysTarget: 2,
      weeklyRunsTarget: 2,
    } as unknown as UserProfile);
    expect(
      screen.getByText(/A marathon plan works best on three runs a week/)
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Increase run days/i }));
    expect(
      screen.queryByText(/A marathon plan works best on three runs a week/)
    ).not.toBeInTheDocument();
  });

  /* Pgm8 (R14c): someone new to running who ran freely first and adds a
     race here is told what setup would have told them when the plan can't
     build to it. Their first weeks count from the day setup finished. */
  const addHalfTenWeeksOut = (runFrequency: string) => {
    const setUp = addLocalDays(new Date(), -21);
    renderPage({
      ...baseProfile,
      uid: `${runFrequency}-runner-adds-a-race`,
      runFrequency,
      onboardingCompletedAt: { toMillis: () => setUp.getTime() },
    } as unknown as UserProfile);
    pickRacePrep();
    fireEvent.click(screen.getByRole("radio", { name: "Half" }));
    fireEvent.change(screen.getByLabelText(/Target date/i), {
      target: { value: localDateString(addLocalDays(new Date(), 70)) },
    });
  };

  it("says when a new runner's plan can't build to the race (R14c)", () => {
    addHalfTenWeeksOut("new");
    expect(
      screen.getByText(/Walk breaks are fine in a race\./)
    ).toHaveTextContent(
      /^Your plan builds to about \d+ min of running by then, and a half marathon takes about 2 h 30 min to 3 h\./
    );
  });

  it("says nothing of it to someone who runs already (R14c)", () => {
    addHalfTenWeeksOut("occasional");
    expect(screen.getByText("Good runway")).toBeInTheDocument();
    expect(screen.queryByText(/Walk breaks are fine/)).not.toBeInTheDocument();
  });

  it("saves a weekly goal without a race, scheduled rows or an adherence target", async () => {
    renderPage({ ...baseProfile, uid: "goal-owner" });
    fireEvent.change(
      screen.getByRole("combobox", { name: "Weekly running goal" }),
      { target: { value: "minutes" } }
    );
    fireEvent.change(screen.getByLabelText("Minutes per week"), {
      target: { value: "120" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save run plan" }));
    await waitFor(() => expect(configureSpy).toHaveBeenCalledTimes(1));
    const payload = sentPayload();
    expect(payload.profileUpdates.nonRaceGoal).toEqual({
      kind: "minutes",
      target: 120,
    });
    expect(payload.profileUpdates.weeklyRunDaysTarget).toBe(0);
    expect(payload.profileUpdates.raceGoal).toBeNull();
    expect(payload.programState.runDays).toEqual([]);
  });

  it("clears the saved freeform goal without creating scheduled runs", async () => {
    renderPage({
      ...baseProfile,
      uid: "clear-freeform-goal",
      nonRaceGoal: { kind: "runs", target: 3 },
    });
    fireEvent.change(
      screen.getByRole("combobox", { name: "Weekly running goal" }),
      { target: { value: "" } }
    );
    fireEvent.click(screen.getByRole("button", { name: "Save run plan" }));
    await waitFor(() => expect(configureSpy).toHaveBeenCalledTimes(1));
    expect(sentPayload().profileUpdates.nonRaceGoal).toBeNull();
    expect(sentPayload().programState.runDays).toEqual([]);
  });

  it("blocks an incomplete starting point, retains it as a draft and saves the confirmed plan", async () => {
    const profile = {
      ...baseProfile,
      uid: "baseline-owner",
      runMode: "race_prep",
      raceGoal: { distance: "10k", targetDate: RACE_TARGET_DATE },
    } as UserProfile;
    const first = renderPage(profile);
    fireEvent.click(screen.getByRole("button", { name: "Add starting point" }));
    fireEvent.change(screen.getByLabelText("Minutes a week"), {
      target: { value: "90" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Check running details" })
    );
    expect(configureSpy).not.toHaveBeenCalled();
    first.unmount();
    renderPage(profile);
    expect(screen.getByLabelText("Minutes a week")).toHaveValue(90);
    fireEvent.change(screen.getByLabelText("Longest run, minutes"), {
      target: { value: "30" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Save .*plan/ }));
    await waitFor(() => expect(configureSpy).toHaveBeenCalledTimes(1));
    expect(sentPayload().profileUpdates.runningBaseline).toMatchObject({
      experience: "building",
      weeklyMinutes: 90,
      longestRunMinutes: 30,
      confirmedAt: localDateString(),
    });
  });

  /* R5 (owner, 1 November 2026): a race set up with no starting point
     starts from the runs recorded in the last four weeks. The owner set a
     marathon after a 25-minute run and was given a 12 km long run that
     day. */
  describe("a race set up with no starting point", () => {
    afterEach(() => {
      recorded.runs = [];
    });
    const raceDay = async () => {
      fireEvent.click(
        screen.getByRole("radio", { name: "Training for a race" })
      );
      fireEvent.change(screen.getByLabelText("Target date"), {
        target: { value: RACE_TARGET_DATE },
      });
      fireEvent.click(
        screen.getByRole("radio", { name: "A race I’ve entered" })
      );
    };

    it("starts from the runs recorded in the last four weeks, and saves what it showed", async () => {
      recorded.runs = [
        {
          id: "afternoon",
          distance: 2850,
          duration: 1516,
          completedAt: new Date(),
          avgPace: 532,
          elevationGain: 0,
          calories: 0,
          activityType: "run",
          relativeEffort: null,
        },
      ];
      renderPage({ ...baseProfile, uid: "recorded-owner" } as UserProfile);
      await raceDay();
      expect(
        screen.getByText(
          (_, node) =>
            node?.tagName === "P" &&
            node.textContent ===
              "Starting from your recent running: about 25 min a week, longest run 25 min, 2.9 km."
        )
      ).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: "Change" })
      ).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: /Save .*plan/ }));
      await waitFor(() => expect(configureSpy).toHaveBeenCalledTimes(1));
      expect(sentPayload().profileUpdates.runningBaseline).toEqual({
        version: 1,
        experience: "building",
        weeklyMinutes: 25,
        longestRunMinutes: 25,
        longestRunKm: 2.9,
        confirmedAt: localDateString(),
        source: "recorded",
      });
    });

    it("asks for the two numbers with no runs recorded, and saves what was given", async () => {
      renderPage({ ...baseProfile, uid: "unrecorded-owner" } as UserProfile);
      await raceDay();
      expect(screen.getByLabelText("Minutes a week")).toHaveValue(null);
      expect(screen.getByLabelText("Longest run, minutes")).toHaveValue(null);
      // A new runner starts from setup's "New to running", not from here.
      expect(
        screen.queryByRole("button", { name: /^I['’]m new to running$/ })
      ).toBeNull();
      fireEvent.change(screen.getByLabelText("Minutes a week"), {
        target: { value: "60" },
      });
      fireEvent.change(screen.getByLabelText("Longest run, minutes"), {
        target: { value: "30" },
      });
      fireEvent.click(screen.getByRole("button", { name: /Save .*plan/ }));
      await waitFor(() => expect(configureSpy).toHaveBeenCalledTimes(1));
      expect(sentPayload().profileUpdates.runningBaseline).toMatchObject({
        weeklyMinutes: 60,
        longestRunMinutes: 30,
        source: "self_reported",
      });
    });

    it("leaves a race plan the person only opens as it is", () => {
      recorded.runs = [];
      renderPage({
        ...baseProfile,
        uid: "opened-owner",
        runMode: "race_prep",
        raceGoal: { distance: "10k", targetDate: RACE_TARGET_DATE },
      } as UserProfile);
      expect(
        screen.getByRole("button", { name: "Add starting point" })
      ).toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: /Save .*plan/ })
      ).not.toBeInTheDocument();
    });
  });

  /* C2: the numbers given at setup, months old, were what a new race or one
     moved past four weeks started from. */
  describe("a race moved past four weeks", () => {
    const back = (days: number) => addLocalDays(new Date(), -days);
    const baseline = {
      version: 1,
      experience: "regular",
      weeklyMinutes: 120,
      longestRunMinutes: 45,
      confirmedAt: localDateString(back(70)),
      source: "self_reported",
    } as const;
    const goal = { distance: "10k" as const, targetDate: RACE_TARGET_DATE };
    const profile = (uid: string) =>
      ({
        ...baseProfile,
        uid,
        runFrequency: "regular",
        runMode: "race_prep",
        weeklyRunDaysTarget: 4,
        raceGoal: goal,
        runningBaseline: baseline,
      }) as UserProfile;
    const block = () =>
      ({
        workouts: [],
        runDays: [],
        runPlan: {
          mode: "race_prep",
          currentWeek: 8,
          totalWeeks: 12,
          raceGoal: goal,
        },
      }) as unknown as ProgramState;
    const move = (days: number) =>
      fireEvent.change(screen.getByLabelText("Target date"), {
        target: {
          value: localDateString(
            addLocalDays(parseLocalDate(RACE_TARGET_DATE), days)
          ),
        },
      });
    const line = (text: string) => (_: string, node: Element | null) =>
      node?.tagName === "P" && node.textContent === text;

    beforeEach(() => {
      recorded.runs = [0, 7, 14, 21].flatMap((week) =>
        [
          { days: 1, minutes: 50, km: 9 },
          { days: 3, minutes: 40, km: 7 },
          { days: 5, minutes: 90, km: 15 },
        ].map(({ days, minutes, km }) => ({
          id: `run-${week}-${days}`,
          distance: km * 1000,
          duration: minutes * 60,
          completedAt: back(week + days),
          avgPace: (minutes * 60) / km,
          elevationGain: 0,
          calories: 0,
          activityType: "run",
          relativeEffort: null,
        }))
      );
    });
    afterEach(() => {
      recorded.runs = [];
    });

    it("starts from the block they leave, says so and saves it", async () => {
      renderPage(profile("moved-owner"), undefined, { programState: block() });
      expect(
        screen.getByText(
          line(
            "Starting from your running: about 120 min a week, longest run 45 min."
          )
        )
      ).toBeInTheDocument();
      move(35);
      expect(
        screen.getByText(
          (_, node) =>
            node?.tagName === "P" &&
            /^Starts from your last block: first long run 1\d km, about 1[5-9]\d min in the first week\.$/.test(
              node.textContent ?? ""
            )
        )
      ).toBeInTheDocument();
      // They ran 15 km; a 10K's plan builds to 12.
      expect(
        screen.getByText(
          /Shorter than your last block’s long runs, because this plan needs less\./
        )
      ).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: /Save .*plan/ }));
      await waitFor(() => expect(configureSpy).toHaveBeenCalledTimes(1));
      expect(sentPayload().profileUpdates.runningBaseline).toEqual({
        ...baseline,
        weeklyMinutes: 180,
        longestRunMinutes: 72,
        longestRunKm: 12,
        confirmedAt: localDateString(),
        source: "recorded",
      });
    });

    it("keeps the block, and its start, within four weeks", () => {
      renderPage(profile("nudged-owner"), undefined, {
        programState: block(),
      });
      move(28);
      expect(screen.queryByText(/Starts from your last block/)).toBeNull();
    });

    it("keeps a start the person changes here", () => {
      renderPage(profile("changed-owner"), undefined, {
        programState: block(),
      });
      move(35);
      fireEvent.click(screen.getByRole("button", { name: "Change" }));
      fireEvent.change(screen.getByLabelText("Minutes a week"), {
        target: { value: "150" },
      });
      expect(screen.getByLabelText("Minutes a week")).toHaveValue(150);
      expect(screen.getByLabelText("Longest run, minutes")).toHaveValue(72);
      expect(screen.queryByText(/Starts from your last block/)).toBeNull();
    });
  });

  it("clears the stored starting point through the atomic plan save", async () => {
    renderPage({
      ...baseProfile,
      uid: "clear-owner",
      runMode: "race_prep",
      raceGoal: { distance: "10k", targetDate: RACE_TARGET_DATE },
      runningBaseline: {
        version: 1,
        experience: "building",
        weeklyMinutes: 90,
        longestRunMinutes: 30,
        confirmedAt: localDateString(),
        source: "self_reported",
      },
    } as UserProfile);
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Remove starting point" })
    );
    fireEvent.click(screen.getByRole("button", { name: /Save .*plan/ }));
    await waitFor(() => expect(configureSpy).toHaveBeenCalledTimes(1));
    expect(sentPayload().profileUpdates.runningBaseline).toBeNull();
  });

  /* Run9a retired the mode the person manages: the page asks whether there
     is a race, on the same coral segmented control as Distance, where two
     cards named the stored modes ("Freeform", "Race prep") and the chosen
     one wore a hand-mixed coral wash. */
  /* Calm 2-deep Settings rows for Running goal: keeps the app's one picked edge
     and accessible description without generic stock-photo clutter, while
     preserving the real bound race's editorial place thumbnail. */
  it("asks whether there is a race in a calm grouped radio list", () => {
    renderPage(baseProfile);
    const group = screen.getByRole("radiogroup", { name: "Running goal" });
    const noRace = screen.getByRole("radio", { name: "Just log runs" });
    expect(group).toContainElement(noRace);
    expect(noRace).toHaveAttribute("aria-checked", "true");
    // Picked looks as every picked option does (`optionTile`): the ink ring
    // and tick, never a coral one: coral says running, and each row here is
    // about it. A ring, since the global :focus rule takes an outline off a
    // tapped card.
    expect(noRace.className).toMatch(/(^| )ring-primary( |$)/);
    expect(noRace.className).not.toMatch(/running/);
    expect(noRace.querySelector(".bg-primary svg")).not.toBeNull();
    // The fact is the row's description, not part of its name.
    expect(noRace).toHaveAccessibleDescription("Run when you like");
    // No generic stock photos inside 2-deep Settings when unbound.
    for (const card of within(group).getAllByRole("radio"))
      expect(card.querySelector("img")).toBeNull();
    expect(screen.queryByText("Freeform")).not.toBeInTheDocument();
    expect(screen.queryByText("Race prep")).not.toBeInTheDocument();
  });

  it("names the race on its row with the race's own place thumbnail", () => {
    renderPage({
      ...baseProfile,
      runMode: "race_prep",
      raceGoal: {
        distance: "marathon",
        targetDate: localDateString(addLocalDays(new Date(), 140)),
        eventName: "London Marathon",
        eventSpaceId: "london-marathon",
        entry: "race",
      },
    } as UserProfile);
    const race = screen.getByRole("radio", { name: "Training for a race" });
    expect(race).toHaveAccessibleDescription("London Marathon");
    expect(race.querySelector("img")).toHaveAttribute("alt", "");
    expect(race.querySelector("img")?.getAttribute("src")).toMatch(
      /space-london-marathon/
    );
    const distance = screen.getByRole("radio", { name: "Marathon" });
    expect(distance).toHaveAttribute("aria-checked", "true");
    expect(distance).toHaveAccessibleDescription(/^42\.2 km · \d+\+ weeks$/);
  });

  it("draws the plan's two knobs in the one neutral selected state (DS10)", () => {
    renderPage(baseProfile);
    pickRacePrep();
    for (const name of ["Long-run volume", "Plan intensity"]) {
      const group = screen.getByRole("radiogroup", { name });
      const selected = Array.from(
        group.querySelectorAll('[aria-checked="true"]')
      );
      expect(selected).toHaveLength(1);
      expect(
        selected[0].className.includes("bg-segment-thumb") ||
          selected[0].querySelector(".bg-segment-thumb") !== null,
        name
      ).toBe(true);
    }
  });

  /* One heading tier for the page. Its groups opened three ways: a 16px
     bold heading, a 14px medium label ("Goal time", "Run days per week",
     "Long-run volume") and a 12px caption ("Distance"), and two of them
     sat in cards of their own while the rest sat bare. Every group now
     opens with the compact SectionHeading and none is boxed. */
  it("gives every distance to choose from in miles to someone who reads them", () => {
    renderPage({ ...baseProfile, preferredDistanceUnit: "mi" });
    pickRacePrep();
    const roads = screen.getByRole("radiogroup", { name: "Race distance" });
    expect(roads).toHaveTextContent("3.1 mi · 8+ weeks");
    expect(roads).toHaveTextContent("26.2 mi · ");
    expect(roads).not.toHaveTextContent(/\bkm\b/);
    fireEvent.click(
      within(
        screen.getByRole("radiogroup", { name: "Ultra distance" })
      ).getByRole("radio", { name: "50K" })
    );
    expect(
      screen.getByText("31.1 mi · 16+ weeks. No 100-mile plan yet.")
    ).toBeInTheDocument();
  });

  it("says how far each ongoing plan's long run goes in the reader's miles", () => {
    renderPage({ ...baseProfile, preferredDistanceUnit: "mi" });
    fireEvent.click(screen.getByRole("radio", { name: "Ongoing plan" }));
    expect(
      screen.getByRole("button", { name: /Build to 5K/ })
    ).toHaveTextContent("Up to a long run of 5.0 mi, with");
    expect(
      screen.getByRole("button", { name: /Build to 10K/ })
    ).toHaveTextContent("Up to a long run of 7.5 mi, with");
  });

  /* Run26 (2): an ultra or a trail race runs by effort, so it asks for no
     goal time and saves none; trail is the race's climb, saved in whole
     metres with the goal. */
  it("Run26 (2): an ultra asks for no goal time, and saves its climb", async () => {
    renderPage(baseProfile);
    pickRacePrep();
    fireEvent.change(screen.getByLabelText(/Target date/i), {
      target: { value: RACE_TARGET_DATE },
    });
    // A goal time typed for a marathon goes with the switch to an ultra.
    fireEvent.click(screen.getByRole("radio", { name: "Marathon" }));
    fireEvent.change(screen.getByLabelText(/Goal time \(optional\)/i), {
      target: { value: "3:59:00" },
    });
    fireEvent.click(
      within(
        screen.getByRole("radiogroup", { name: "Ultra distance" })
      ).getByRole("radio", { name: "50K" })
    );
    expect(screen.queryByLabelText(/Goal time/i)).not.toBeInTheDocument();
    expect(
      screen.getByText("50 km · 16+ weeks. No 100-mile plan yet.")
    ).toBeInTheDocument();
    // No road card is chosen while the race is an ultra.
    expect(
      within(
        screen.getByRole("radiogroup", { name: "Race distance" })
      ).queryByRole("radio", { checked: true })
    ).toBeNull();
    fireEvent.change(screen.getByLabelText("Total climb (optional)"), {
      target: { value: "1500" },
    });
    expect(
      screen.getByText(
        "A trail plan: long runs in time, hill work, run by effort."
      )
    ).toBeInTheDocument();
    fireEvent.click(
      await screen.findByRole("button", { name: /Save .*plan/i })
    );
    await waitFor(() => expect(configureSpy).toHaveBeenCalledTimes(1));
    const goal = sentPayload().profileUpdates.raceGoal!;
    expect(goal).toMatchObject({ distance: "50k", climbM: 1500 });
    expect("targetTimeS" in goal).toBe(false);
  });

  it("Run26 (2): a climb that isn't a whole number holds the save, and says so", async () => {
    renderPage(baseProfile);
    pickRacePrep();
    fireEvent.change(screen.getByLabelText(/Target date/i), {
      target: { value: RACE_TARGET_DATE },
    });
    const climb = screen.getByLabelText("Total climb (optional)");
    fireEvent.change(climb, { target: { value: "12a" } });
    expect(climb).toHaveAttribute("aria-invalid", "true");
    const save = screen.getByRole("button", { name: "Fix total climb" });
    fireEvent.click(save);
    expect(configureSpy).not.toHaveBeenCalled();
    // A road race with no climb saves no climb key.
    fireEvent.change(climb, { target: { value: "" } });
    fireEvent.click(
      await screen.findByRole("button", { name: /Save .*plan/i })
    );
    await waitFor(() => expect(configureSpy).toHaveBeenCalledTimes(1));
    expect("climbM" in sentPayload().profileUpdates.raceGoal!).toBe(false);
  });

  it("asks the goal, the race, the week and how hard it is, each over its own fields", () => {
    renderPage({ ...baseProfile, weeklyWorkoutsTarget: 3 } as UserProfile);
    pickRacePrep();
    const groups = ["Running goal", "Your race", "Your week", "How hard it is"];
    for (const name of groups) {
      const heading = screen.getByRole("heading", { name });
      expect(heading.className, name).toContain("text-h3 font-bold");
    }
    const order = screen
      .getAllByRole("heading")
      .map((heading) => heading.textContent);
    expect(order.filter((name) => groups.includes(name ?? ""))).toEqual(groups);
    expect(order.indexOf("Goal time (optional)")).toBeLessThan(
      order.indexOf("Your week")
    );
    for (const name of [
      "Distance",
      "Race name (optional)",
      "Target date",
      "Total climb (optional)",
      "Goal time (optional)",
      "Run days per week",
      "Time for running",
      "Your running starting point",
      "Long-run volume",
      "Intensity",
      "Lighten leg sessions while your runs build",
    ]) {
      const heading = screen.getByRole("heading", { name });
      expect(heading.className, name).toContain("text-base font-semibold");
      expect(heading.closest(".bg-card"), name).toBeNull();
    }
  });

  it("keeps each helper line short", () => {
    renderPage({ ...baseProfile, weeklyWorkoutsTarget: 3 } as UserProfile);
    pickRacePrep();
    for (const line of [
      "The longest your runs can be. Race day stays as planned.",
      "Your recent running. The plan climbs from it each week.",
      "How long your longest runs get.",
      "How much faster running each week has.",
    ]) {
      expect(screen.getByText(line)).toBeInTheDocument();
      expect(line.length).toBeLessThanOrEqual(60);
    }
    // The leg trim says the sets it takes, which the plan decides.
    const trim = screen.getByText(
      /^\d+ fewer leg sets? a week, at the same weights\.$/
    );
    expect(trim.textContent!.length).toBeLessThanOrEqual(60);
  });

  /** A week whose one leg lift has `sets` sets, and an upper lift. */
  const legWeek = (sets: number) =>
    ({
      goal: "recomp",
      currentPhase: "progression",
      weekNumber: 2,
      splitType: "full_body",
      updatedAt: 1,
      settings: { autoProgression: true, smallPlates: false },
      weekHistory: [],
      workouts: [
        {
          dayName: "Full Body A",
          dayType: "full_body",
          completed: false,
          exercises: [
            {
              name: "Barbell Squat",
              exerciseId: "squat",
              movementCategory: "knee_dominant",
              sets,
              reps: 8,
              weight: 80,
            },
            {
              name: "Bench Press",
              exerciseId: "bench-press",
              movementCategory: "horizontal_push",
              sets: 3,
              reps: 8,
              weight: 60,
            },
          ],
        },
      ],
    }) as unknown as ProgramState;

  it("training deep dive: offers the leg trim only where it takes a set, and says how many", () => {
    renderPage(baseProfile, "/settings/run-plan", {
      programState: legWeek(4),
    });
    pickRacePrep();
    expect(
      screen.getByRole("switch", {
        name: "Lighten leg sessions while your runs build",
      })
    ).toBeInTheDocument();
    expect(
      screen.getByText("1 fewer leg set a week, at the same weights.")
    ).toBeInTheDocument();
  });

  it("training deep dive: does not offer the leg trim to a plan it would not change", () => {
    // A lift keeps two sets, so two-set leg lifts lose none.
    renderPage(baseProfile, "/settings/run-plan", {
      programState: legWeek(2),
    });
    pickRacePrep();
    expect(
      screen.queryByRole("switch", {
        name: "Lighten leg sessions while your runs build",
      })
    ).toBeNull();
  });

  it("shows only run controls — no lift/nutrition/equipment fields", () => {
    renderPage(baseProfile);
    expect(screen.getByText("Running goal")).toBeInTheDocument();
    expect(screen.queryByText(/Nutrition phase/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Equipment access/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Lift days/i)).not.toBeInTheDocument();
  });

  it("reveals the race goal planner only in race prep", () => {
    renderPage(baseProfile);
    expect(screen.queryByText(/Target date/i)).not.toBeInTheDocument();
    pickRacePrep();
    expect(screen.getByText(/Target date/i)).toBeInTheDocument();
    expect(screen.getByText(/Run days per week/i)).toBeInTheDocument();
  });

  it("saving a race goal commits ONE atomic payload with mode, goal and plan together", async () => {
    // Saved on Monday, the first week holds runs to send.
    await onThisWeeksMonday(saveRaceGoal);
  });

  async function saveRaceGoal() {
    const { refreshProfile } = renderPage(baseProfile);
    pickRacePrep();
    const date = screen.getByLabelText(/Target date/i) as HTMLInputElement;
    fireEvent.change(date, { target: { value: RACE_TARGET_DATE } });

    const save = await screen.findByRole("button", { name: /Save .*plan/i });
    fireEvent.click(save);

    await waitFor(() => expect(configureSpy).toHaveBeenCalledTimes(1));
    const payload = sentPayload();
    expect(payload.profileUpdates.runMode).toBe("race_prep");
    expect(payload.profileUpdates.raceGoal).toMatchObject({
      targetDate: RACE_TARGET_DATE,
    });
    // Blank event name → the key is OMITTED (never undefined/empty string).
    expect("eventName" in payload.profileUpdates.raceGoal!).toBe(false);
    // The plan itself travels in the same call — no second write to lose.
    expect(payload.programState.runDays?.length ?? 0).toBeGreaterThan(0);
    expect(payload.weekSchedule).toHaveLength(7);
    await waitFor(() => expect(refreshProfile).toHaveBeenCalledTimes(1));
  }

  /** Runs `body` with the clock at noon on this week's Monday, so the whole
   *  week is ahead. A plan made later in the week plans no run before that
   *  day (Run19): its first week holds fewer runs, and one made on a Sunday
   *  after its run days holds none. */
  async function onThisWeeksMonday(body: () => Promise<void>) {
    const monday = parseLocalDate(localWeekKey(new Date()));
    monday.setHours(12);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(monday);
    try {
      await body();
    } finally {
      vi.useRealTimers();
    }
  }

  it("RUN-EV-02: a 2→4 run-day change moves slots, rows and targets TOGETHER", async () => {
    // The first week holds all four rows only if it is all ahead.
    await onThisWeeksMonday(saveTwoToFour);
  });

  async function saveTwoToFour() {
    // Saved baseline says 2 run days; the draft raises it to 4.
    const profile = {
      ...baseProfile,
      weeklyRunDaysTarget: 2,
      weeklyRunsTarget: 2,
    } as unknown as UserProfile;
    renderPage(profile);
    pickRacePrep();
    const date = screen.getByLabelText(/Target date/i) as HTMLInputElement;
    fireEvent.change(date, { target: { value: RACE_TARGET_DATE } });
    // 2 → 4 via the stepper.
    const plus = screen.getByRole("button", { name: /Increase run days/i });
    fireEvent.click(plus);
    fireEvent.click(plus);

    fireEvent.click(
      await screen.findByRole("button", { name: /Save .*plan/i })
    );
    await waitFor(() => expect(configureSpy).toHaveBeenCalledTimes(1));
    const payload = sentPayload();

    // The adherence denominator…
    expect(payload.profileUpdates.weeklyRunDaysTarget).toBe(4);
    expect(payload.profileUpdates.weeklyRunsTarget).toBe(4);
    // …the actual schedule slots…
    const runSlots = payload.weekSchedule.filter(
      (d) => d.type === "run" || d.type === "both"
    ).length;
    expect(runSlots).toBe(4);
    // …and the materialized first week's rows — four distinct dates, from
    // the same derivation. Pre-fix the schedule kept the profile's stale
    // slots and the plan emitted 2 rows against a target of 4.
    const firstWeekDates = new Set(
      (payload.programState.runDays ?? []).slice(0, 4).map((r) => r.date)
    );
    expect(firstWeekDates.size).toBe(4);
  }

  it("RUN-EV-02: preview ≡ commit — the committed weekSchedule IS the planner's derivation", async () => {
    renderPage(baseProfile);
    pickRacePrep();
    const date = screen.getByLabelText(/Target date/i) as HTMLInputElement;
    fireEvent.change(date, { target: { value: RACE_TARGET_DATE } });
    fireEvent.click(
      await screen.findByRole("button", { name: /Save .*plan/i })
    );
    await waitFor(() => expect(configureSpy).toHaveBeenCalledTimes(1));
    // raceGoalPlanner previews from generateSchedule(liftDays, runDays);
    // the commit must be byte-equal to that same derivation — not the
    // stored profile.weekSchedule the old path passed (draft default: 3
    // run days, saved liftDays 4).
    expect(sentPayload().weekSchedule).toEqual(generateSchedule(4, 3));
  });

  it("previews, commits and restores recurring time limits", async () => {
    // Saved on Monday, the first week holds runs to shorten.
    await onThisWeeksMonday(saveTimeLimits);
  });

  async function saveTimeLimits() {
    const profile = {
      ...baseProfile,
      uid: "run-limit-user",
      runMode: "race_prep",
      raceGoal: { distance: "marathon", targetDate: MARATHON_TARGET_DATE },
    } as UserProfile;
    const first = renderPage(profile);
    fireEvent.change(screen.getByLabelText("Other runs"), {
      target: { value: "30" },
    });
    fireEvent.change(screen.getByLabelText("Long run"), {
      target: { value: "45" },
    });
    expect(
      screen.getByText(/Some sessions in this plan will be shorter/)
    ).toBeInTheDocument();
    first.unmount();
    renderPage(profile);
    expect(screen.getByLabelText("Other runs")).toHaveValue("30");
    expect(screen.getByLabelText("Long run")).toHaveValue("45");
    fireEvent.click(
      await screen.findByRole("button", { name: /Save .*plan/i })
    );
    await waitFor(() => expect(configureSpy).toHaveBeenCalledTimes(1));
    const payload = sentPayload();
    expect(payload.profileUpdates.runTimeLimits).toEqual({
      sessionMinutes: 30,
      longRunMinutes: 45,
    });
    const rows = payload.programState
      .runDays as import("@/features/program/programTypes").ScheduledRunDay[];
    const { RUN_TEMPLATES } = await import("@/lib/workoutTemplates");
    const total = rows.reduce(
      (sum, row) =>
        sum +
        RUN_TEMPLATES.find((template) => template.id === row.templateId)!
          .estimatedDuration,
      0
    );
    expect(
      screen.getByText(String(Math.round(total)), { selector: "span" })
    ).toBeInTheDocument();
    expect(rows.some((row) => row.timeLimit)).toBe(true);
  }

  it("RACE-EVENT-IDENTITY-01: saving with an event name includes it in the raceGoal", async () => {
    renderPage(baseProfile);
    pickRacePrep();

    const date = screen.getByLabelText(/Target date/i) as HTMLInputElement;
    fireEvent.change(date, { target: { value: RACE_TARGET_DATE } });
    const name = screen.getByLabelText(
      /Race name \(optional\)/i
    ) as HTMLInputElement;
    // Trailing whitespace pins the .trim() on save.
    fireEvent.change(name, { target: { value: "  London Marathon 2027  " } });

    fireEvent.click(
      await screen.findByRole("button", { name: /Save .*plan/i })
    );
    await waitFor(() => expect(configureSpy).toHaveBeenCalledTimes(1));
    expect(sentPayload().profileUpdates.raceGoal).toEqual({
      distance: "10k",
      targetDate: RACE_TARGET_DATE,
      eventName: "London Marathon 2027",
      entry: "race",
    });
  });

  it("D14: shows the Pgm6 tuning knobs in race prep and persists them on save", async () => {
    renderPage(baseProfile);
    pickRacePrep();

    expect(screen.getByText("Long-run volume")).toBeInTheDocument();
    expect(screen.getByText("Intensity")).toBeInTheDocument();
    // Pgm6's knob scales the race's own peak (runScheduler's
    // LIGHTER_PEAK_FACTOR, 0.75): Lighter no longer means 10K. The helper
    // is one short line now, saying what the knob moves and no amount; the
    // segment's own words carry the direction.
    expect(screen.queryByText(/caps them at 10K/)).not.toBeInTheDocument();
    expect(
      screen.getByText("How long your longest runs get.")
    ).toBeInTheDocument();

    const date = screen.getByLabelText(/Target date/i) as HTMLInputElement;
    fireEvent.change(date, { target: { value: RACE_TARGET_DATE } });
    fireEvent.click(screen.getByRole("radio", { name: "Lighter" }));
    fireEvent.click(screen.getByRole("radio", { name: "Gentler" }));

    fireEvent.click(
      await screen.findByRole("button", { name: /Save .*plan/i })
    );
    await waitFor(() => expect(configureSpy).toHaveBeenCalledTimes(1));
    const payload = sentPayload();
    // Knobs persist in the SAME payload the plan derives from — the
    // profile copy and the generated plan cannot disagree.
    expect(payload.profileUpdates.runVolume).toBe("lighter");
    expect(payload.profileUpdates.runDifficulty).toBe("gentler");
  });

  it("Eng1 call 4: a race set up here starts with the legs lightened, and the switch turns it off", async () => {
    renderPage(baseProfile);
    pickRacePrep();
    const legTrim = screen.getByRole("switch", {
      name: "Lighten leg sessions while your runs build",
    });
    // On for everyone with a race, as setup's is.
    expect(legTrim).toHaveAttribute("aria-checked", "true");
    fireEvent.change(screen.getByLabelText(/Target date/i), {
      target: { value: RACE_TARGET_DATE },
    });
    fireEvent.click(
      await screen.findByRole("button", { name: /Save .*plan/i })
    );
    await waitFor(() => expect(configureSpy).toHaveBeenCalledTimes(1));
    expect(sentPayload().profileUpdates.raceLegTrim).toBe(true);
  });

  it("Eng1 call 4: turning it off at race setup is saved", async () => {
    renderPage(baseProfile);
    pickRacePrep();
    const legTrim = screen.getByRole("switch", {
      name: "Lighten leg sessions while your runs build",
    });
    fireEvent.click(legTrim);
    expect(legTrim).toHaveAttribute("aria-checked", "false");
    fireEvent.change(screen.getByLabelText(/Target date/i), {
      target: { value: RACE_TARGET_DATE },
    });
    fireEvent.click(
      await screen.findByRole("button", { name: /Save .*plan/i })
    );
    await waitFor(() => expect(configureSpy).toHaveBeenCalledTimes(1));
    expect(sentPayload().profileUpdates.raceLegTrim).toBe(false);
  });

  it("Lift4 (10): the answer alone is a change to save", async () => {
    renderPage({
      ...baseProfile,
      runMode: "race_prep",
      raceGoal: { distance: "10k", targetDate: RACE_TARGET_DATE },
      raceLegTrim: true,
    } as UserProfile);
    expect(screen.queryByRole("button", { name: /Save .*plan/i })).toBeNull();
    fireEvent.click(
      screen.getByRole("switch", {
        name: "Lighten leg sessions while your runs build",
      })
    );
    fireEvent.click(
      await screen.findByRole("button", { name: /Save .*plan/i })
    );
    await waitFor(() => expect(configureSpy).toHaveBeenCalledTimes(1));
    expect(sentPayload().profileUpdates.raceLegTrim).toBe(false);
  });

  it("Eng1 call 4: a race set up before the question existed keeps its no", () => {
    // Never asked: the trim was never agreed for this race (Lift4 STATUS
    // 2026-10-06), so its plan does not change under it.
    renderPage({
      ...baseProfile,
      runMode: "race_prep",
      raceGoal: { distance: "10k", targetDate: RACE_TARGET_DATE },
    } as UserProfile);
    expect(
      screen.getByRole("switch", {
        name: "Lighten leg sessions while your runs build",
      })
    ).toHaveAttribute("aria-checked", "false");
  });

  it("Lift4 (10): not asked of someone who doesn't lift", () => {
    renderPage({ ...baseProfile, weeklyWorkoutsTarget: 0 } as UserProfile);
    pickRacePrep();
    expect(
      screen.queryByRole("switch", {
        name: "Lighten leg sessions while your runs build",
      })
    ).toBeNull();
  });

  it("B8: says what the choice taken gives, and turns off one that changes nothing, with the reason", async () => {
    renderPage({
      ...baseProfile,
      weeklyRunDaysTarget: 3,
      weeklyRunsTarget: 3,
    } as UserProfile);
    pickRacePrep();
    const date = screen.getByLabelText(/Target date/i) as HTMLInputElement;
    fireEvent.change(date, { target: { value: RACE_TARGET_DATE } });
    const knob = within(
      screen.getByRole("radiogroup", { name: "Plan intensity" })
    );
    expect(
      await screen.findByText(
        "Harder is off. Three run days have room for one faster run. Four have room for two."
      )
    ).toBeInTheDocument();
    expect(knob.getByRole("radio", { name: "Harder" })).toBeDisabled();
    expect(screen.getByText("1 faster run a week.")).toBeInTheDocument();
    expect(screen.getByText(/^Longest run \d+ km\.$/)).toBeInTheDocument();

    fireEvent.click(knob.getByRole("radio", { name: "Gentler" }));
    expect(
      await screen.findByText(/^1 faster run every other week/)
    ).toBeInTheDocument();
  });

  it("B8: keeps a saved choice selected when it no longer changes the plan", async () => {
    renderPage({ ...baseProfile, runDifficulty: "harder" } as UserProfile);
    fireEvent.click(screen.getByRole("radio", { name: "Ongoing plan" }));
    fireEvent.click(screen.getByRole("button", { name: /Build to 10K/ }));
    expect(
      await screen.findByText(
        "Harder makes no difference here. With no race date, a week holds one faster run at most."
      )
    ).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Harder" })).toBeChecked();
  });

  it("D14: knobs hidden in freeform (nothing scheduled to tune)", () => {
    renderPage(baseProfile);
    expect(screen.queryByText("Long-run volume")).not.toBeInTheDocument();
    expect(screen.queryByText("Intensity")).not.toBeInTheDocument();
  });

  it("switching to freeform clears the goal AND zeroes the run targets atomically", async () => {
    const raceProfile = {
      ...baseProfile,
      runMode: "race_prep",
      weeklyRunDaysTarget: 3,
      weeklyRunsTarget: 3,
      raceGoal: { distance: "marathon", targetDate: RACE_TARGET_DATE },
    } as unknown as UserProfile;
    renderPage(raceProfile);
    fireEvent.click(screen.getByRole("radio", { name: "Just log runs" }));
    fireEvent.click(await screen.findByRole("button", { name: /Save/i }));
    await waitFor(() => expect(configureSpy).toHaveBeenCalledTimes(1));
    const payload = sentPayload();
    expect(payload.profileUpdates.runMode).toBe("freeform");
    // Explicit null — the CF sanitizer preserves it; the old path cleared
    // the goal but left targets and the stale plan untouched.
    expect(payload.profileUpdates.raceGoal).toBeNull();
    expect(payload.profileUpdates.weeklyRunDaysTarget).toBe(0);
    expect(payload.profileUpdates.weeklyRunsTarget).toBe(0);
    // The stale runDays clear in the SAME commit.
    expect(payload.programState.runDays ?? []).toHaveLength(0);
  });

  it("Run24 (3): a plan with no race date saves as free running, with its goal on the programme", async () => {
    renderPage(baseProfile);
    fireEvent.click(screen.getByRole("radio", { name: "Ongoing plan" }));
    fireEvent.click(screen.getByRole("button", { name: /Build to 10K/ }));
    // Free on every account: no Pro note, and its knobs are shown.
    expect(screen.getByText("Long-run volume")).toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: /Save/i }));
    await waitFor(() => expect(configureSpy).toHaveBeenCalledTimes(1));
    const payload = sentPayload();
    expect(payload.profileUpdates.runMode).toBe("freeform");
    expect(payload.profileUpdates.raceGoal).toBeNull();
    expect(payload.profileUpdates.weeklyRunDaysTarget).toBeGreaterThanOrEqual(
      2
    );
    expect(payload.programState.runPlan).toMatchObject({
      mode: "rolling",
      rollingGoal: "build_10k",
      currentWeek: 0,
    });
    expect((payload.programState.runDays ?? []).length).toBeGreaterThan(0);
  });

  it("Run24 (3): ?goal=keep_fit opens on a plan with no race date, Keep fit chosen", () => {
    renderPage(baseProfile, "/settings/run-plan?goal=keep_fit");
    expect(screen.getByRole("radio", { name: "Ongoing plan" })).toHaveAttribute(
      "aria-checked",
      "true"
    );
    expect(screen.getByRole("button", { name: /Keep fit/ })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
  });

  it("D3: ?runDays=3 opens on three run days, and saves nothing by itself", () => {
    const five = {
      ...baseProfile,
      runMode: "race_prep",
      raceGoal: {
        distance: "half",
        targetDate: localDateString(addLocalDays(new Date(), 90)),
      },
      weeklyRunDaysTarget: 5,
      weeklyRunsTarget: 5,
    } as typeof baseProfile;
    const { unmount } = renderPage(five, "/settings/run-plan");
    const days = () =>
      screen.getByRole("button", { name: "Decrease run days" })
        .nextElementSibling?.textContent;
    expect(days()).toBe("5");
    unmount();
    renderPage(five, "/settings/run-plan?runDays=3");
    expect(days()).toBe("3");
    // What the offer changed, said beside it, until it is changed again.
    const note = () =>
      screen.queryByText(
        (_, node) =>
          node?.tagName === "P" &&
          node.textContent === "Changed from 5 to 3. Save to use it."
      );
    expect(note()).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Increase run days" }));
    expect(note()).toBeNull();
  });

  it("A2: a goal time rides the raceGoal and shows the feasibility register", async () => {
    // Confirmed benchmark → the verdict line renders as the user types.
    const profile = {
      ...baseProfile,
      runFitness: {
        benchmark: { distanceM: 5000, timeS: 1200 },
        vdot: 49.8,
        source: "manual",
        updatedAt: "2026-08-01T00:00:00.000Z",
      },
    } as unknown as UserProfile;
    renderPage(profile);
    pickRacePrep();
    const date = screen.getByLabelText(/Target date/i) as HTMLInputElement;
    fireEvent.change(date, { target: { value: RACE_TARGET_DATE } });
    const time = screen.getByLabelText(/Goal time \(optional\)/i);
    fireEvent.change(time, { target: { value: "19:30" } });

    // Honest register, on screen.
    expect(
      await screen.findByText(/Tropos estimate, not a promise/i)
    ).toBeInTheDocument();

    fireEvent.click(
      await screen.findByRole("button", { name: /Save .*plan/i })
    );
    await waitFor(() => expect(configureSpy).toHaveBeenCalledTimes(1));
    expect(sentPayload().profileUpdates.raceGoal).toMatchObject({
      targetTimeS: 19 * 60 + 30,
    });
  });

  it("A2: a malformed goal time blocks the save with a hint; empty stays absent", async () => {
    renderPage(baseProfile);
    pickRacePrep();
    const date = screen.getByLabelText(/Target date/i) as HTMLInputElement;
    fireEvent.change(date, { target: { value: RACE_TARGET_DATE } });
    const time = screen.getByLabelText(/Goal time \(optional\)/i);
    fireEvent.change(time, { target: { value: "abc" } });
    expect(screen.getByText(/Enter a time like/i)).toBeInTheDocument();
    // Clear it — save proceeds and the key is OMITTED.
    fireEvent.change(time, { target: { value: "" } });
    fireEvent.click(
      await screen.findByRole("button", { name: /Save .*plan/i })
    );
    await waitFor(() => expect(configureSpy).toHaveBeenCalledTimes(1));
    expect("targetTimeS" in sentPayload().profileUpdates.raceGoal!).toBe(false);
  });

  it("gives each distance a goal-time example of its own", () => {
    /* A 10K showed a 5K time ("e.g. 24:30") and a half a marathon one
       ("e.g. 3:59:00"). */
    renderPage(baseProfile);
    pickRacePrep();
    const time = screen.getByLabelText(/Goal time \(optional\)/i);
    for (const [distance, example] of [
      ["5K", "24:30"],
      ["10K", "50:00"],
      ["Half", "1:50:00"],
      ["Marathon", "3:59:00"],
    ]) {
      fireEvent.click(screen.getByRole("radio", { name: distance }));
      expect(time).toHaveAttribute("placeholder", `e.g. ${example}`);
    }
    fireEvent.change(time, { target: { value: "abc" } });
    expect(screen.getByText("Enter a time like 3:59:00.")).toBeInTheDocument();
  });

  it("an invalid goal time makes Save say so and refuse the tap", async () => {
    /* The test above is titled "blocks the save" but CLEARS the field
       before tapping, so nothing exercised the block. It did not hold:
       `handleSave` refused an invalid time, while the button's `disabled`
       covered only the DATE — leaving a filled, enabled "Save run plan"
       that silently did nothing. */
    renderPage(baseProfile);
    pickRacePrep();
    fireEvent.change(screen.getByLabelText(/Target date/i), {
      target: { value: RACE_TARGET_DATE },
    });
    fireEvent.change(screen.getByLabelText(/Goal time \(optional\)/i), {
      target: { value: "abc" },
    });

    const save = await screen.findByRole("button", { name: /Fix goal time/i });
    expect(save).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(save);
    expect(configureSpy).not.toHaveBeenCalled();
  });

  it("tapping the unavailable Save moves to the field that needs fixing", async () => {
    /* Why the button stays operable rather than `disabled`: a disabled
       control cannot be tapped, focused or announced, so it can say THAT
       something is wrong but never WHERE — and on a phone the offending
       field is usually scrolled off screen. */
    renderPage(baseProfile);
    pickRacePrep();
    fireEvent.change(screen.getByLabelText(/Target date/i), {
      target: { value: RACE_TARGET_DATE },
    });
    const time = screen.getByLabelText(/Goal time \(optional\)/i);
    fireEvent.change(time, { target: { value: "abc" } });

    fireEvent.click(
      await screen.findByRole("button", { name: /Fix goal time/i })
    );
    expect(document.activeElement).toBe(time);
  });

  it("a valid draft still saves — the counterweight", async () => {
    // A button wired to refuse everything would pass both tests above.
    renderPage(baseProfile);
    pickRacePrep();
    fireEvent.change(screen.getByLabelText(/Target date/i), {
      target: { value: RACE_TARGET_DATE },
    });
    fireEvent.change(screen.getByLabelText(/Goal time \(optional\)/i), {
      target: { value: "24:30" },
    });

    const save = await screen.findByRole("button", {
      name: /Save .*plan|Start .*plan/i,
    });
    expect(save).not.toHaveAttribute("aria-disabled");
    fireEvent.click(save);
    await waitFor(() => expect(configureSpy).toHaveBeenCalledTimes(1));
  });

  describe("Save waits for the programme it is built on", () => {
    /* `useProgram` paints before the server has answered: `programState`
       is null (or the cached copy) and `readiness` is "pending". Save was
       live then, so a tap built a plan from no programme at all and sent
       `baseProgramState: null`, which the server refuses as a conflict
       whenever a programme exists ("Your programme changed. Reopen
       settings…"). A capture spec that tapped Save as the page opened
       found it. */
    const LOADED = {
      goal: "recomp",
      currentPhase: "build",
      weekNumber: 5,
      splitType: "upper_lower",
      workouts: [],
      updatedAt: 1,
      settings: { autoProgression: true, smallPlates: false },
      weekHistory: [],
    } as unknown as ProgramState;

    function setWeeklyGoal() {
      fireEvent.change(
        screen.getByRole("combobox", { name: "Weekly running goal" }),
        { target: { value: "minutes" } }
      );
      fireEvent.change(screen.getByLabelText("Minutes per week"), {
        target: { value: "120" },
      });
    }

    it("a tap while it loads sends nothing; the same tap once it has loaded saves on it", async () => {
      const page = renderPage(
        { ...baseProfile, uid: "slow-programme" },
        "/settings/run-plan",
        { readiness: "pending" }
      );
      setWeeklyGoal();

      // The anchor: the Save under test is on screen, named, and loading.
      const waiting = screen.getByRole("button", { name: "Save run plan" });
      expect(waiting).toHaveAttribute("aria-busy", "true");
      expect(waiting).toBeDisabled();
      fireEvent.click(waiting);
      // Whatever the tap started has had its chance to land.
      await act(async () => {});
      expect(configureSpy).not.toHaveBeenCalled();

      page.load({ readiness: "ready", programState: LOADED });
      const save = screen.getByRole("button", { name: "Save run plan" });
      expect(save).not.toHaveAttribute("aria-busy");
      fireEvent.click(save);
      await waitFor(() => expect(configureSpy).toHaveBeenCalled());
      // One save, built on the programme that loaded and committed against
      // it: its week carries over, where a plan from nothing starts at 1.
      const payload = sentPayload();
      expect(payload.baseProgramState).toEqual(LOADED);
      expect(payload).not.toHaveProperty("supportsTrainingPause");
      expect(payload.programState.weekNumber).toBe(5);
    });

    it("a failed load says so in one line, and Save sends nothing", async () => {
      renderPage(
        { ...baseProfile, uid: "failed-programme" },
        "/settings/run-plan",
        { readiness: "failed" }
      );
      setWeeklyGoal();

      const line = screen.getByText(
        "Couldn’t load your programme. Reopen this page to try again."
      );
      const save = screen.getByRole("button", { name: "Save run plan" });
      expect(save).toHaveAccessibleDescription(line.textContent ?? "");
      expect(save).toBeDisabled();
      fireEvent.click(save);
      await act(async () => {});
      expect(configureSpy).not.toHaveBeenCalled();
    });

    /* A plan with no race date lives on the programme alone (the profile
       says free running), so until the programme arrives the editor cannot
       tell it from No race. It used to choose its card once, on that first
       paint, and opened every such plan on No race, also from Train's Edit
       run plan; the choice then read as an unsaved change and was kept as
       a draft, so the next visit opened on No race too. */
    const ROLLING = {
      ...LOADED,
      runPlan: {
        mode: "rolling",
        rollingGoal: "build_10k",
        currentWeek: 2,
        rollingWeekKey: localWeekKey(),
      },
    } as unknown as ProgramState;

    /* A save lays the week again around what is done in it, which the
       recent runs say. Before they were read it dropped today's finished
       run and asked for the long run a second time. */
    describe("over a week with runs in it, and for the recent runs", () => {
      const today = localDateString();
      const WITH_RUNS = {
        ...ROLLING,
        runDays: [
          {
            id: "long-today",
            dayIndex: new Date().getDay(),
            date: today,
            weekKey: localWeekKey(),
            templateId: "long_10k",
            type: "long_run",
            status: "planned",
            completed: false,
          },
        ],
      } as unknown as ProgramState;
      const ran = {
        id: "ran-today",
        day: today,
        distance: 10_000,
        duration: 3600,
        completedAt: new Date(),
        avgPace: 360,
        elevationGain: 0,
        calories: 0,
        activityType: "long_run",
        relativeEffort: null,
      } as unknown as RunSummaryItem;
      const open = (uid: string) => {
        const page = renderPage({ ...baseProfile, uid }, "/settings/run-plan", {
          programState: WITH_RUNS,
        });
        fireEvent.click(screen.getByRole("radio", { name: "Gentler" }));
        return page;
      };
      const saveButton = () => screen.getByRole("button", { name: /^Save/ });
      afterEach(() => {
        recorded.runs = [];
        recorded.read = "done";
      });

      it("a tap while they load sends nothing; loaded, it keeps the run done", async () => {
        recorded.read = "loading";
        const page = open("slow-runs");
        expect(saveButton()).toHaveAttribute("aria-busy", "true");
        expect(saveButton()).toBeDisabled();
        fireEvent.click(saveButton());
        await act(async () => {});
        expect(configureSpy).not.toHaveBeenCalled();

        recorded.read = "done";
        recorded.runs = [ran];
        page.load({ programState: WITH_RUNS });
        expect(saveButton()).not.toHaveAttribute("aria-busy");
        fireEvent.click(saveButton());
        await waitFor(() => expect(configureSpy).toHaveBeenCalledTimes(1));
        const week = sentPayload().programState.runDays!.filter(
          (run) => run.date <= localDateString(addLocalDays(new Date(), 6))
        ) as unknown as { id: string; type: string }[];
        expect(week.filter((run) => run.type === "long_run")).toEqual([
          expect.objectContaining({ id: "long-today" }),
        ]);
      });

      it("not read, it says so in one line and Save sends nothing", async () => {
        recorded.read = "failed";
        open("failed-runs");
        const line = screen.getByText(
          "Couldn’t load your recent runs. Reopen this page to try again."
        );
        expect(saveButton()).toHaveAccessibleDescription(
          line.textContent ?? ""
        );
        expect(saveButton()).toBeDisabled();
        fireEvent.click(saveButton());
        await act(async () => {});
        expect(configureSpy).not.toHaveBeenCalled();
      });

      it("just logging runs lays no week, so it waits for none", async () => {
        recorded.read = "failed";
        open("log-runs");
        fireEvent.click(screen.getByRole("radio", { name: "Just log runs" }));
        setWeeklyGoal();
        fireEvent.click(saveButton());
        await waitFor(() => expect(configureSpy).toHaveBeenCalledTimes(1));
      });
    });

    it("signals an understood pause even when moving to just logging runs", async () => {
      const paused: ProgramState = {
        ...ROLLING,
        runPlan: {
          ...ROLLING.runPlan!,
          pause: {
            kind: "ill",
            since: localDateString(),
            askedWeek: localWeekKey(),
          },
        },
      };
      renderPage(baseProfile, "/settings/run-plan", { programState: paused });
      fireEvent.click(screen.getByRole("radio", { name: "Just log runs" }));
      setWeeklyGoal();
      fireEvent.click(screen.getByRole("button", { name: "Save run plan" }));
      await waitFor(() => expect(configureSpy).toHaveBeenCalledTimes(1));
      const payload = sentPayload();
      expect(payload.baseProgramState).toEqual(paused);
      expect(payload).toHaveProperty("supportsTrainingPause", true);
      expect(payload.programState.runPlan).toBeFalsy();
      expect(payload.programState).not.toHaveProperty("supportsTrainingPause");
    });

    it("a plan with no race date opens on it once the programme arrives", () => {
      const page = renderPage(
        { ...baseProfile, uid: "rolling-slow" },
        "/settings/run-plan",
        { readiness: "pending" }
      );
      page.load({ readiness: "ready", programState: ROLLING });
      expect(
        screen.getByRole("radio", { name: "Ongoing plan" })
      ).toHaveAttribute("aria-checked", "true");
      expect(
        screen.getByRole("button", { name: /Build to 10K/ })
      ).toHaveAttribute("aria-pressed", "true");
      // Nothing was changed, so nothing waits to be saved or restored.
      expect(localStorage.length).toBe(0);
    });

    it("a card chosen while the programme loads is kept when it arrives", () => {
      const page = renderPage(
        { ...baseProfile, uid: "rolling-chosen" },
        "/settings/run-plan",
        { readiness: "pending" }
      );
      pickRacePrep();
      page.load({ readiness: "ready", programState: ROLLING });
      expect(
        screen.getByRole("radio", { name: /Training for a race/i })
      ).toHaveAttribute("aria-checked", "true");
    });

    it("a weekly goal asked for by link stays on No race when a plan arrives", () => {
      const page = renderPage(
        { ...baseProfile, uid: "rolling-weekly-link" },
        "/settings/run-plan?goal=weekly",
        { readiness: "pending" }
      );
      page.load({ readiness: "ready", programState: ROLLING });
      expect(
        screen.getByRole("radio", { name: "Just log runs" })
      ).toHaveAttribute("aria-checked", "true");
    });

    it("an invalid field still points the way while it loads", () => {
      /* The tap that reveals the field sends nothing, so it needs no
         programme. Its label and focus move are the behaviour the long
         comment above `invalid` keeps. */
      renderPage(baseProfile, "/settings/run-plan", { readiness: "pending" });
      pickRacePrep();
      fireEvent.change(screen.getByLabelText(/Target date/i), {
        target: { value: RACE_TARGET_DATE },
      });
      const time = screen.getByLabelText(/Goal time \(optional\)/i);
      fireEvent.change(time, { target: { value: "abc" } });

      const fix = screen.getByRole("button", { name: /Fix goal time/i });
      expect(fix).toHaveAttribute("aria-disabled", "true");
      expect(fix).not.toHaveAttribute("aria-busy");
      fireEvent.click(fix);
      expect(document.activeElement).toBe(time);
      expect(configureSpy).not.toHaveBeenCalled();
    });
  });

  it("an unfinished race edit survives leaving the page", async () => {
    /* The editor's own "open full settings" link navigates away, which
       unmounted the component and took the draft with it. Unmounting and
       re-rendering IS that journey — the draft lives in component state,
       so nothing else distinguishes a remount from a return. */
    const { unmount } = renderPage(baseProfile);
    pickRacePrep();
    fireEvent.change(screen.getByLabelText(/Target date/i), {
      target: { value: RACE_TARGET_DATE },
    });
    fireEvent.change(screen.getByLabelText(/Race name/i), {
      target: { value: "Brighton" },
    });
    unmount();

    renderPage(baseProfile);
    expect(screen.getByLabelText(/Target date/i)).toHaveValue(RACE_TARGET_DATE);
    expect(screen.getByLabelText(/Race name/i)).toHaveValue("Brighton");
  });

  it("a half-typed goal time survives too", async () => {
    // The invalid draft is exactly the one worth keeping: it is the edit
    // the user has not finished.
    const { unmount } = renderPage(baseProfile);
    pickRacePrep();
    fireEvent.change(screen.getByLabelText(/Target date/i), {
      target: { value: RACE_TARGET_DATE },
    });
    fireEvent.change(screen.getByLabelText(/Goal time \(optional\)/i), {
      target: { value: "3:5" },
    });
    unmount();

    renderPage(baseProfile);
    expect(screen.getByLabelText(/Goal time \(optional\)/i)).toHaveValue("3:5");
  });

  it("undoing every edit by hand leaves nothing to restore", async () => {
    /* The counterweight, and the case a naive "write on change" gets
       wrong: a draft equal to the saved plan is not an unsaved edit, and
       restoring one would reinstate a change the user had already backed
       out of. */
    const { unmount } = renderPage(baseProfile);
    pickRacePrep();
    fireEvent.click(screen.getByRole("radio", { name: "Just log runs" }));
    unmount();

    renderPage(baseProfile);
    // Back to the saved mode, with no race planner showing.
    expect(screen.queryByLabelText(/Target date/i)).toBeNull();
  });

  it("a saved plan clears the draft", async () => {
    const { unmount } = renderPage(baseProfile);
    pickRacePrep();
    fireEvent.change(screen.getByLabelText(/Target date/i), {
      target: { value: RACE_TARGET_DATE },
    });
    fireEvent.click(
      await screen.findByRole("button", { name: /Save .*plan|Start .*plan/i })
    );
    await waitFor(() => expect(configureSpy).toHaveBeenCalledTimes(1));
    unmount();

    // Re-rendered against the UNCHANGED baseProfile (the test double never
    // refreshes it), so anything showing here came from a stale draft.
    renderPage(baseProfile);
    expect(screen.queryByLabelText(/Target date/i)).toBeNull();
  });

  it("a deep link outranks a stored draft", async () => {
    /* Arriving via "Train for this race" is a fresh explicit intent about
       a specific event. Restoring an older half-finished goal over it
       would answer a question the user did not ask. */
    const { unmount } = renderPage(baseProfile);
    pickRacePrep();
    fireEvent.change(screen.getByLabelText(/Target date/i), {
      target: { value: RACE_TARGET_DATE },
    });
    unmount();

    const race = firstUpcomingRace();
    renderPage(
      baseProfile,
      `/settings/run-plan?distance=${race.event!.distance}&date=${
        race.event!.dateKey
      }&spaceId=${race.id}`
    );
    // The deep link's date, NOT the draft's target date.
    expect(screen.getByLabelText(/Target date/i)).toHaveValue(
      race.event!.dateKey
    );
    expect(race.event!.dateKey).not.toBe(RACE_TARGET_DATE);
  });

  it("Door 1: a valid deep-link seeds race prep and saves the eventSpaceId binding", async () => {
    const race = firstUpcomingRace();
    renderPage(
      baseProfile,
      `/settings/run-plan?distance=${race.event!.distance}&date=${
        race.event!.dateKey
      }&eventName=${encodeURIComponent(race.name)}&spaceId=${race.id}`
    );

    expect(
      screen.getByRole("radio", { name: /Training for a race/i })
    ).toHaveAttribute("aria-checked", "true");
    expect(
      (screen.getByLabelText(/Target date/i) as HTMLInputElement).value
    ).toBe(race.event!.dateKey);
    expect(
      (screen.getByLabelText(/Race name/i) as HTMLInputElement).value
    ).toBe(race.name);

    fireEvent.click(
      await screen.findByRole("button", { name: /Save .*plan/i })
    );
    await waitFor(() => expect(configureSpy).toHaveBeenCalledTimes(1));
    expect(sentPayload().profileUpdates.raceGoal).toEqual({
      distance: race.event!.distance,
      targetDate: race.event!.dateKey,
      eventName: race.name,
      eventSpaceId: race.id,
      // Arrived at from a race's Space: a race entered.
      entry: "race",
    });
  });

  /* Run9 STATUS 2026-11-01: a distance goal is a race entered or run on
     your own, asked once, with nothing chosen for a new goal. */
  describe("a race entered, or on your own", () => {
    it("asks a new goal, chooses neither, and holds the save until answered", () => {
      renderPage(baseProfile);
      fireEvent.click(
        screen.getByRole("radio", { name: /Training for a race/i })
      );
      for (const name of ["A race I’ve entered", "On my own"])
        expect(screen.getByRole("radio", { name })).toHaveAttribute(
          "aria-checked",
          "false"
        );
      expect(
        screen.getByText("Choose one to save your plan.")
      ).toBeInTheDocument();
      fireEvent.change(screen.getByLabelText(/Target date/i), {
        target: { value: RACE_TARGET_DATE },
      });
      fireEvent.click(screen.getByRole("button", { name: /Save .*plan/i }));
      expect(configureSpy).not.toHaveBeenCalled();
    });

    it("saves a goal on your own with no race name or race link", async () => {
      renderPage(baseProfile);
      pickRacePrep("On my own");
      expect(screen.queryByLabelText(/Race name/i)).not.toBeInTheDocument();
      fireEvent.change(screen.getByLabelText(/Target date/i), {
        target: { value: RACE_TARGET_DATE },
      });
      fireEvent.click(
        await screen.findByRole("button", { name: /Save .*plan/i })
      );
      await waitFor(() => expect(configureSpy).toHaveBeenCalledTimes(1));
      expect(sentPayload().profileUpdates.raceGoal).toEqual({
        distance: "10k",
        targetDate: RACE_TARGET_DATE,
        entry: "own",
      });
    });

    it("reads a goal set before the question as a race entered", () => {
      renderPage({
        ...baseProfile,
        runMode: "race_prep",
        raceGoal: { distance: "10k", targetDate: RACE_TARGET_DATE },
      });
      expect(
        screen.getByRole("radio", { name: "A race I’ve entered" })
      ).toHaveAttribute("aria-checked", "true");
    });
  });

  it("Door 1: a past-dated deep-link is ignored wholesale", () => {
    renderPage(
      baseProfile,
      "/settings/run-plan?distance=half&date=2020-01-01&spaceId=the-big-half"
    );
    expect(
      screen.getByRole("radio", { name: "Just log runs" })
    ).toHaveAttribute("aria-checked", "true");
  });

  it("Door 2: picking a catalogue race prefills the draft and saves the binding", async () => {
    const race = firstUpcomingRace();
    renderPage(baseProfile);
    pickRacePrep();

    openPickerFor(race);
    pickRace(race);

    expect(
      (screen.getByLabelText(/Target date/i) as HTMLInputElement).value
    ).toBe(race.event!.dateKey);
    expect(
      (screen.getByLabelText(/Race name/i) as HTMLInputElement).value
    ).toBe(race.name);

    fireEvent.click(
      await screen.findByRole("button", { name: /Save .*plan/i })
    );
    await waitFor(() => expect(configureSpy).toHaveBeenCalledTimes(1));
    const goal = sentPayload().profileUpdates.raceGoal!;
    expect(goal.eventSpaceId).toBe(race.id);
    expect(goal.targetDate).toBe(race.event!.dateKey);
  });

  it("a manual date edit after picking clears the eventSpaceId binding", async () => {
    const race = firstUpcomingRace();
    renderPage(baseProfile);
    pickRacePrep();
    openPickerFor(race);
    pickRace(race);

    const date = screen.getByLabelText(/Target date/i) as HTMLInputElement;
    fireEvent.change(date, { target: { value: "2028-01-01" } });

    fireEvent.click(
      await screen.findByRole("button", { name: /Save .*plan/i })
    );
    await waitFor(() => expect(configureSpy).toHaveBeenCalledTimes(1));
    const goal = sentPayload().profileUpdates.raceGoal!;
    expect("eventSpaceId" in goal).toBe(false);
    expect(goal.targetDate).toBe("2028-01-01");
  });
});

/* Run9's starter goal in Settings → Run plan: offered to anyone adding
   running, to someone who runs only, to anyone new to running and to anyone
   on it (`starterOfferedTo`); chosen, it begins
   today and clears a race goal; left for a race, it ends, kept with the
   stage reached. Every change goes through configurePlan, which writes the
   goal whole (functions/lib/raceGoalWrite.js). */
describe("RunPlanSettings — the 30-minute goal", () => {
  const today = () => localDateString(new Date());
  const newRunner = {
    ...baseProfile,
    runFrequency: "new",
  } as unknown as UserProfile;
  const option = () =>
    screen.queryByRole("radio", { name: "30 minutes without stopping" });

  beforeEach(() => {
    configureSpy.mockClear();
    localStorage.clear();
  });

  it("is offered to someone new to running or who runs only, and no one else", () => {
    const { unmount } = renderPage(baseProfile);
    expect(option()).not.toBeInTheDocument();
    unmount();
    // Runs only: the plan has no lift days.
    const runnerOnly = renderPage({
      ...baseProfile,
      weeklyWorkoutsTarget: 0,
    } as unknown as UserProfile);
    expect(option()).toBeInTheDocument();
    runnerOnly.unmount();
    renderPage(newRunner);
    expect(option()).toBeInTheDocument();
  });

  it("asks the plan who runs only, not setup's answer (App1 Q23)", () => {
    // Set up as a runner, lift days added since: a hybrid who is not new
    // to running keeps free running and race prep (Run9a).
    const addedLifts = renderPage({
      ...baseProfile,
      athleteType: "Runner",
      runFrequency: "regular",
    } as unknown as UserProfile);
    expect(option()).not.toBeInTheDocument();
    addedLifts.unmount();
    // Setup said lifting, and the plan holds no lift days now.
    renderPage({
      ...baseProfile,
      athleteType: "Lifter",
      weeklyWorkoutsTarget: 0,
    } as unknown as UserProfile);
    expect(option()).toBeInTheDocument();
  });

  it("begins today when chosen, clearing a race goal, at the first stage", async () => {
    renderPage(newRunner);
    fireEvent.click(option()!);
    expect(screen.getByText(/in about nine weeks/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "2" }));
    fireEvent.click(
      await screen.findByRole("button", { name: "Save run plan" })
    );
    await waitFor(() => expect(configureSpy).toHaveBeenCalledTimes(1));
    const payload = sentPayload();
    expect(payload.profileUpdates.runMode).toBe("starter");
    expect(payload.profileUpdates.starterGoal).toEqual({ startedOn: today() });
    expect(payload.profileUpdates.raceGoal).toBeNull();
    expect(payload.profileUpdates.weeklyRunDaysTarget).toBe(2);
    expect(payload.programState.runPlan).toMatchObject({
      mode: "starter",
      stage: 1,
    });
  });

  it("opens on the goal from Train's offer", () => {
    renderPage(baseProfile, "/settings/run-plan?goal=starter");
    expect(option()).toBeChecked();
  });

  it("opens on a 5K from the Done card's offer, its date still to choose", () => {
    renderPage(baseProfile, "/settings/run-plan?goal=5k");
    expect(
      screen.getByRole("radio", { name: /Training for a race/i })
    ).toBeChecked();
    expect(screen.getByRole("radio", { name: "5K" })).toBeChecked();
  });

  it("ends a running goal kept with its stage when a race takes its place", async () => {
    const onStarter = {
      ...newRunner,
      runMode: "starter",
      starterGoal: { startedOn: "2026-09-07" },
      weeklyRunDaysTarget: 3,
    } as unknown as UserProfile;
    const programState = {
      runDays: [],
      runPlan: { mode: "starter", stage: 4, stageWeekKey: "2026-10-26" },
      workouts: [],
      weekNumber: 1,
    } as unknown as ProgramState;
    renderPage(onStarter, "/settings/run-plan", { programState });
    expect(option()).toBeChecked();
    pickRacePrep("On my own");
    fireEvent.change(screen.getByLabelText(/Target date/i), {
      target: { value: RACE_TARGET_DATE },
    });
    fireEvent.click(
      await screen.findByRole("button", { name: /Save .*plan/i })
    );
    await waitFor(() => expect(configureSpy).toHaveBeenCalledTimes(1));
    const payload = sentPayload();
    expect(payload.profileUpdates.runMode).toBe("race_prep");
    expect(payload.profileUpdates.starterGoal).toEqual({
      startedOn: "2026-09-07",
      endedOn: today(),
      stage: 4,
    });
  });
  it("Run24 (3): opens on Build to 5K from the Done card, and saves it in the goal's place", async () => {
    const reached = {
      ...newRunner,
      runMode: "starter",
      starterGoal: { startedOn: "2026-09-07" },
      weeklyRunDaysTarget: 3,
    } as unknown as UserProfile;
    const programState = {
      runDays: [],
      runPlan: { mode: "starter", stage: 9, stageWeekKey: "2026-11-02" },
      workouts: [],
      weekNumber: 1,
    } as unknown as ProgramState;
    renderPage(reached, "/settings/run-plan?goal=build_5k", { programState });
    expect(screen.getByRole("radio", { name: "Ongoing plan" })).toHaveAttribute(
      "aria-checked",
      "true"
    );
    expect(screen.getByRole("button", { name: /Build to 5K/ })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    fireEvent.click(
      await screen.findByRole("button", { name: /Save .*plan/i })
    );
    await waitFor(() => expect(configureSpy).toHaveBeenCalledTimes(1));
    const payload = sentPayload();
    // Free running, with the plan on the programme, as any plan with no
    // race date is; the goal is kept with where it got to.
    expect(payload.profileUpdates.runMode).toBe("freeform");
    expect(payload.programState.runPlan).toMatchObject({
      mode: "rolling",
      rollingGoal: "build_5k",
      currentWeek: 0,
    });
    expect(payload.profileUpdates.starterGoal).toMatchObject({
      startedOn: "2026-09-07",
      stage: 9,
    });
  });
});

/* TrainWk1 step 6: running added after setup, and taken off. Someone with no
   running on their plan answers setup's running question, then chooses on
   the same cards, the starter goal among them; the save writes the plan and
   the running level, never the athlete type. Stop running takes the run
   days off and nothing logged, refused while a race goal is set or when
   running is the plan's one sport. */
describe("RunPlanSettings — adding and stopping running", () => {
  const today = () => localDateString(new Date());
  /** Lifts Monday, Wednesday and Friday; no running on the plan. */
  const liftsOnly = [
    "rest",
    "lift",
    "rest",
    "lift",
    "rest",
    "lift",
    "rest",
  ].map((type, day) => ({ day, type }));
  const lifter = {
    ...baseProfile,
    athleteType: "Lifter",
    runFrequency: "none",
    weeklyWorkoutsTarget: 3,
    weeklyRunDaysTarget: 0,
    weekSchedule: liftsOnly,
  } as unknown as UserProfile;

  beforeEach(() => {
    configureSpy.mockClear();
    localStorage.clear();
  });

  it("asks how much the person runs before anything else, with nothing to save", () => {
    renderPage(lifter);
    expect(
      screen.getByRole("heading", { name: SPORT_CHANGE.addRunningQuestion })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("radiogroup", { name: "Running goal" })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: SPORT_CHANGE.addRunning })
    ).not.toBeInTheDocument();
    // Nothing to stop: running isn't on the plan.
    expect(
      screen.queryByRole("button", { name: "Stop running" })
    ).not.toBeInTheDocument();
  });

  it("shows the exercise warning under the running question, as setup does", () => {
    renderPage(lifter);
    const warning = screen.getByText(EXERCISE_WARNING);
    expect(
      screen
        .getByRole("button", { name: /^Regular runner/ })
        .compareDocumentPosition(warning) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it("shows no exercise warning to someone whose plan already runs", () => {
    renderPage(baseProfile);
    expect(screen.queryByText(EXERCISE_WARNING)).not.toBeInTheDocument();
  });

  it("New to running opens on the 30-minute goal and adds it, with the level", async () => {
    renderPage(lifter);
    fireEvent.click(
      screen.getByRole("button", {
        name: new RegExp(`^${SETUP_OPTIONS.runners[0]}`),
      })
    );
    expect(
      screen.getByRole("radio", { name: "30 minutes without stopping" })
    ).toBeChecked();
    fireEvent.click(
      await screen.findByRole("button", { name: SPORT_CHANGE.addRunning })
    );
    await waitFor(() => expect(configureSpy).toHaveBeenCalledTimes(1));
    const payload = sentPayload();
    expect(payload.profileUpdates).toMatchObject({
      runFrequency: "new",
      runMode: "starter",
      starterGoal: { startedOn: today() },
    });
    expect(payload.profileUpdates).not.toHaveProperty("athleteType");
    expect(payload.programState.runPlan).toMatchObject({ mode: "starter" });
    // The lift days keep their days; the runs go round them.
    liftsOnly.forEach((day, i) => {
      if (day.type === "lift")
        expect(["lift", "both"]).toContain(payload.weekSchedule[i].type);
    });
    expect(
      payload.weekSchedule.filter((d) => d.type === "run" || d.type === "both")
    ).toHaveLength(2);
  });

  it("another level opens on the ongoing plan, as at setup, and adds its runs round the lifts", async () => {
    renderPage(lifter);
    fireEvent.click(screen.getByRole("button", { name: /^Regular runner/ }));
    expect(screen.getByRole("radio", { name: "Ongoing plan" })).toBeChecked();
    fireEvent.click(
      await screen.findByRole("button", { name: SPORT_CHANGE.addRunning })
    );
    await waitFor(() => expect(configureSpy).toHaveBeenCalledTimes(1));
    const payload = sentPayload();
    expect(payload.profileUpdates).toMatchObject({ runFrequency: "regular" });
    expect(payload.programState.runPlan).toMatchObject({
      mode: "rolling",
      rollingGoal: "keep_fit",
    });
    // Monday, Wednesday and Friday lift; Tuesday, Thursday and Sunday run.
    expect(payload.weekSchedule.map((d) => d.type)).toEqual([
      "run",
      "lift",
      "run",
      "lift",
      "run",
      "lift",
      "rest",
    ]);
  });

  it("follows the level until the person picks a card, and then keeps the card", () => {
    renderPage(lifter);
    const level = (name: string) =>
      fireEvent.click(
        screen.getByRole("button", { name: new RegExp(`^${name}`) })
      );
    const chosen = () =>
      screen
        .getAllByRole("radio", { checked: true })
        .map((r) => r.getAttribute("aria-label") ?? r.textContent)
        .join();
    level(SETUP_OPTIONS.runners[0]);
    expect(chosen()).toMatch(/30 minutes/);
    level(SETUP_OPTIONS.runners[2]);
    expect(chosen()).toMatch(/Ongoing plan/);
    fireEvent.click(screen.getByRole("radio", { name: /^Just log runs/ }));
    level(SETUP_OPTIONS.runners[1]);
    expect(chosen()).toMatch(/Just log runs/);
  });

  it("keeps what a link asked for when the level is answered", () => {
    const { unmount } = renderPage(lifter, "/settings/run-plan?goal=weekly");
    fireEvent.click(screen.getByRole("button", { name: /^Regular runner/ }));
    expect(screen.getByRole("radio", { name: /^Just log runs/ })).toBeChecked();
    unmount();
    localStorage.clear();
    renderPage(lifter, "/settings/run-plan?goal=5k");
    fireEvent.click(screen.getByRole("button", { name: /^Regular runner/ }));
    expect(
      screen.getByRole("radio", { name: /^Training for a race/ })
    ).toBeChecked();
  });

  it("Just log runs adds running with no run days", async () => {
    renderPage(lifter);
    fireEvent.click(screen.getByRole("button", { name: /^Regular runner/ }));
    fireEvent.click(screen.getByRole("radio", { name: /^Just log runs/ }));
    // The starter goal is there to choose: adding running is who it is for.
    expect(
      screen.getByRole("radio", { name: "30 minutes without stopping" })
    ).toBeInTheDocument();
    fireEvent.click(
      await screen.findByRole("button", { name: SPORT_CHANGE.addRunning })
    );
    await waitFor(() => expect(configureSpy).toHaveBeenCalledTimes(1));
    const payload = sentPayload();
    expect(payload.profileUpdates).toMatchObject({
      runFrequency: "regular",
      runMode: "freeform",
    });
    expect(payload.programState.runDays).toEqual([]);
    expect(payload.weekSchedule.map((d) => d.type)).toEqual(
      liftsOnly.map((d) => d.type)
    );
  });

  it("stops running after one confirmation that says what stays", async () => {
    const refresh = renderPage({
      ...baseProfile,
      nonRaceGoal: { kind: "runs", target: 3 },
    } as unknown as UserProfile).refreshProfile;
    fireEvent.click(
      screen.getByRole("button", { name: SPORT_CHANGE.stopRunning })
    );
    const dialog = screen.getByRole("alertdialog", {
      name: SPORT_CHANGE.stopRunningAsked,
    });
    expect(
      within(dialog).getByText(
        "Your saved runs, routes and bests stay in Progress."
      )
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText(/Your weekly running goal ends\./)
    ).toBeInTheDocument();
    expect(configureSpy).not.toHaveBeenCalled();
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Stop running" })
    );
    await waitFor(() => expect(configureSpy).toHaveBeenCalledTimes(1));
    const payload = sentPayload();
    expect(payload.profileUpdates).toMatchObject({
      runFrequency: "none",
      nonRaceGoal: null,
      runMode: "freeform",
      weeklyRunDaysTarget: 0,
    });
    expect(payload.profileUpdates).not.toHaveProperty("athleteType");
    expect(payload.programState.runDays).toEqual([]);
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it("holds Stop running while a race goal is set, and says why", () => {
    renderPage({
      ...baseProfile,
      runMode: "race_prep",
      raceGoal: { distance: "10k", targetDate: RACE_TARGET_DATE },
    } as unknown as UserProfile);
    expect(
      screen.getByText(
        "You’re training for a race. To stop running, choose Just log runs first."
      )
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Stop running" })
    ).not.toBeInTheDocument();
  });

  it("says why running stays when it is the plan's one sport, once Stop running is tried", () => {
    renderPage({
      ...baseProfile,
      weeklyWorkoutsTarget: 0,
    } as unknown as UserProfile);
    const sentence =
      "Your plan is running only. To stop running, add lifting first.";
    // Not said before it is asked.
    expect(screen.queryByText(sentence)).not.toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: SPORT_CHANGE.stopRunning })
    );
    expect(screen.getByText(sentence)).toBeInTheDocument();
    expect(screen.getByText(sentence).closest("[role=status]")).not.toBeNull();
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(configureSpy).not.toHaveBeenCalled();
  });

  it("?goal=weekly opens on No race with a weekly goal counting runs", () => {
    renderPage(baseProfile, "/settings/run-plan?goal=weekly");
    expect(screen.getByRole("radio", { name: /^Just log runs/ })).toBeChecked();
    expect(
      screen.getByRole("combobox", { name: "Weekly running goal" })
    ).toHaveValue("runs");
    expect(
      screen.getByRole("spinbutton", { name: "Runs per week" })
    ).toHaveValue(3);
  });
});

/* The owner's recording of Run plan (23 November 2026): a 50K plan kept a
   half marathon's name, the line under the goals said the opposite of the
   goal chosen, and the save named a race plan with no race chosen. */
describe("RunPlanSettings — what the page says follows the goal chosen", () => {
  const race = () => firstUpcomingRace();
  const racePlan = () =>
    ({
      ...baseProfile,
      runMode: "race_prep",
      raceGoal: {
        distance: race().event!.distance,
        targetDate: race().event!.dateKey,
        eventName: race().name,
        eventSpaceId: race().id,
        entry: "race",
      },
    }) as unknown as UserProfile;
  const ultra = (name: string) =>
    within(
      screen.getByRole("radiogroup", { name: "Ultra distance" })
    ).getByRole("radio", { name });
  const roadName = {
    "5k": "5K",
    "10k": "10K",
    half: "Half",
    marathon: "Marathon",
  } as const;

  beforeEach(() => {
    configureSpy.mockClear();
    localStorage.clear();
  });

  it("takes the race off a plan whose distance is no longer the race's, and says so", async () => {
    renderPage(racePlan());
    expect(screen.getByLabelText(/Race name/i)).toHaveValue(race().name);
    fireEvent.click(ultra("50K"));
    expect(screen.getByLabelText(/Race name/i)).toHaveValue("");
    const notice = screen.getByText(/no longer this plan’s race/);
    expect(notice).toHaveAttribute("role", "status");
    expect(notice).toHaveTextContent(
      new RegExp(
        `^${race().name} is a .+, so it’s no longer this plan’s race\\. Check the date below\\.$`
      )
    );
    // The date stays, as the plan's target date.
    expect(screen.getByLabelText(/Target date/i)).toHaveValue(
      race().event!.dateKey
    );
    fireEvent.click(
      await screen.findByRole("button", { name: /Save .*plan/i })
    );
    await waitFor(() => expect(configureSpy).toHaveBeenCalledTimes(1));
    const goal = sentPayload().profileUpdates.raceGoal!;
    expect(goal.distance).toBe("50k");
    expect(goal.targetDate).toBe(race().event!.dateKey);
    expect("eventName" in goal).toBe(false);
    expect("eventSpaceId" in goal).toBe(false);
  });

  it("puts the race back on a return to its distance", async () => {
    renderPage(racePlan());
    fireEvent.click(ultra("50K"));
    fireEvent.click(
      within(
        screen.getByRole("radiogroup", { name: "Race distance" })
      ).getByRole("radio", {
        name: roadName[race().event!.distance as keyof typeof roadName],
      })
    );
    expect(screen.getByLabelText(/Race name/i)).toHaveValue(race().name);
    expect(
      screen.queryByText(/no longer this plan’s race/)
    ).not.toBeInTheDocument();
  });

  /* The owner's tester (16 December 2026): one tap on 50K while scrolling
     took Bournemouth off the plan, and the grey line was the only sign. */
  it("keeps the race with one tap after a distance took it off", () => {
    renderPage(racePlan());
    fireEvent.click(ultra("50K"));
    fireEvent.click(
      screen.getByRole("button", { name: `Keep ${race().name}` })
    );
    expect(screen.getByLabelText(/Race name/i)).toHaveValue(race().name);
    expect(
      screen.queryByText(/no longer this plan’s race/)
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /^Keep / })
    ).not.toBeInTheDocument();
  });

  it("names a new race over the notice", () => {
    renderPage(racePlan());
    fireEvent.click(ultra("50K"));
    fireEvent.change(screen.getByLabelText(/Race name/i), {
      target: { value: "Ox Ultra" },
    });
    expect(
      screen.queryByText(/no longer this plan’s race/)
    ).not.toBeInTheDocument();
  });

  it("says saving ends the race plan once No race is chosen, not to choose it", () => {
    renderPage(racePlan());
    const refusal =
      "You’re training for a race. To stop running, choose Just log runs first.";
    expect(screen.getByText(refusal)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: /^Just log runs/ }));
    expect(screen.queryByText(refusal)).not.toBeInTheDocument();
    expect(
      screen.getByText("Save to end your race plan. Then you can stop running.")
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: /^Ongoing plan/ }));
    expect(screen.queryByText(refusal)).not.toBeInTheDocument();
    // Stop running stays held until the race plan is saved away.
    expect(
      screen.queryByRole("button", { name: "Stop running" })
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: /Training for a race/ }));
    expect(screen.getByText(refusal)).toBeInTheDocument();
  });

  it("names the save from the goal chosen, on a new button each time", () => {
    renderPage(racePlan());
    fireEvent.click(screen.getByRole("radio", { name: /^Just log runs/ }));
    const noRace = screen.getByRole("button", { name: "Save run plan" });
    expect(screen.queryByText("Save race plan")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: /^Ongoing plan/ }));
    const rolling = screen.getByRole("button", { name: "Save run plan" });
    expect(screen.queryByText("Save race plan")).not.toBeInTheDocument();
    // A new element: WebKit left the old label painted in the frosted bar.
    expect(rolling).not.toBe(noRace);
    fireEvent.click(screen.getByRole("radio", { name: /Training for a race/ }));
    fireEvent.click(screen.getByRole("button", { name: "Increase run days" }));
    expect(
      screen.getByRole("button", { name: /^Save .*plan$/ })
    ).not.toHaveTextContent("Save run plan");
  });

  it("takes no more characters in the climb than the largest climb it keeps", () => {
    renderPage(racePlan());
    expect(screen.getByLabelText("Total climb (optional)")).toHaveAttribute(
      "maxlength",
      String("20,000".length)
    );
  });
});

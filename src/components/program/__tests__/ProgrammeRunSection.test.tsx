/**
 * PR-0b-iii + PR-0d + PR-4: ProgrammeRunSection behaviour.
 *
 * Pinned here:
 *
 *  PR-0b-iii (rows):
 *   - race_completed_unlinked rows show passive copy
 *     ("Race completed separately. Review this in History.")
 *     with no template-swap select, no Skip, no Start.
 *   - planned rows show the editable template <select> as before.
 *   - terminal rows (skipped / completed_*) show a disabled
 *     select — the user can read the row but can't change it.
 *
 *  PR-0d (mode-change safety):
 *   - Mode changes never call updateProfile({ runMode }) directly.
 *     All paths route through onOpenConfigurePlan(CONFIGURE_PLAN_RUNNING_STEP).
 *
 *  PR-4 (hero inversion):
 *   - Mode-picker chip row is gone. Mode changes happen via the
 *     footer "Change plan ›" affordance.
 *   - Freeform users see a "Start a run" hero + recent-run summary
 *     (or empty-state copy when no runs).
 *   - Structured / race_prep users with planned runs see a
 *     "Next · {day}" Start card promoted above the per-day list.
 *   - The "Race prep not set up yet" stub remains the hero for
 *     race_prep + no goal.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  act,
  render,
  screen,
  fireEvent,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import ProgrammeRunSection from "../ProgrammeRunSection";
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "@/lib/dateHelpers";
import type { LongRunOffer } from "@/features/program/carriedRun";
import type { UserProfile } from "@/lib/auth";
import { DistanceUnitContext } from "@/hooks/useDistanceUnit";
import { generateSchedule } from "@/lib/scheduleUtils";
import { formatDayMonth } from "@/utils/formatters";
import { withStartOnArrival } from "@/features/run/startOnArrival";
import {
  APPLIED,
  type RealignOutcome,
} from "@/features/program/programOutcome";
import type {
  ProgramState,
  ScheduledRunDay,
} from "@/features/program/programTypes";
import type { LayoffClass } from "@/features/program/layoffDetection";

// The Run-week selector is date-pinned and its selected-day command card
// defaults to TODAY, so a planned run only surfaces in the default card when
// its date IS today. These tests target today so the card resolves them
// regardless of the real clock.
const TODAY_KEY = localDateString(new Date());
const TODAY_DOW = new Date().getDay();
/** A starter plan this week: a plan with run days and no race. */
const STARTER_PLAN = {
  mode: "starter" as const,
  stage: 1,
  stageWeekKey: localWeekKey(parseLocalDate(TODAY_KEY)),
};

// A1c cleanup — the "Change plan" link now deeplinks to
// /settings/training instead of opening the legacy ConfigurePlanModal.
// Mock useNavigate so tests can assert the route.
const navigateMock = vi.fn();
vi.mock("react-router-dom", async () => {
  const actual =
    await vi.importActual<typeof import("react-router-dom")>(
      "react-router-dom"
    );
  return {
    ...actual,
    useNavigate: () => navigateMock,
  };
});

beforeEach(() => {
  navigateMock.mockClear();
});

// PR-B: ProgrammeRunSection now consumes useAuth() directly (to
// call updateProfile from the inline mode-change handler). Mock
// it so the component renders standalone.
const mockUpdateProfile = vi.fn(async () => ({ ok: true }) as { ok: true });
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    user: { uid: "u-1" },
    profile: { uid: "u-1" },
    updateProfile: mockUpdateProfile,
  }),
  useUid: () =>
    ({
      user: { uid: "u-1" },
      profile: { uid: "u-1" },
      updateProfile: mockUpdateProfile,
    }).user?.uid ?? null,
  // The three race-prompt dismissals are uid-scoped — localStorage is
  // per-device, and the "set a race goal" key was a literal constant, so a
  // second account on a shared phone never saw that prompt.
  useUidForStorageKey: () => "u-1",
}));

// PR-J chunk B3b — ProgrammeRunSection derives its claims with
// useClaimMapForProgram, which subscribes to Firestore. Tests render the
// component without a Firestore environment, so we mock it to return an
// empty claim map. The hook surface is already covered
// by src/hooks/__tests__/useClaimMapForProgram.test.ts.
// Mutable so a test can seed a claim against a planned runDay (Run9 ENG e:
// startability must consult the claim-map, not just stored status).
let mockClaimMap = new Map<
  string,
  {
    claimedSavedRunId?: string;
    manualCompleted: boolean;
    legacyCompleted: boolean;
  }
>();
let mockMondayLift: string | null = null;
vi.mock("@/features/program/useMondayLiftLine", () => ({
  useMondayLiftLine: () => mockMondayLift,
}));
let mockLongRunOffer: LongRunOffer | null = null;
vi.mock("@/hooks/useClaimMapForProgram", () => ({
  useClaimMapForProgram: () => ({
    claimMap: mockClaimMap,
    longRunOffer: mockLongRunOffer,
    unclaimedByDate: new Map(),
    today: "2026-05-12",
    loading: false,
  }),
}));

// PR-4: ProgrammeRunSection now consumes useRunningStats. Mock it
// so tests don't try to hit Firestore. Per-test override via
// `mockRecentRuns` / `mockWeeklyData` for the freeform-hero cases.
let mockRecentRuns: Array<{
  id: string;
  distance: number;
  duration: number;
  avgPace: number;
  elevationGain: number;
  calories: number;
  activityType: string;
  completedAt: Date;
}> = [];
let mockWeeklyData: Array<{
  week: string;
  totalDistance: number;
  runCount: number;
  avgPace: number;
}> = [];
let mockRunsLoading = false;
vi.mock("@/hooks/useRunningStats", () => ({
  useRunningStats: () => ({
    runs: mockRecentRuns,
    weeklyData: mockWeeklyData,
    loading: mockRunsLoading,
  }),
}));

// Every test starts with no claims and no recent runs. These are module
// state, and only two describes reset them (`beforeEachReset`), so a test
// that seeded a claim leaked it into whichever test ran next: under
// `--sequence.shuffle --sequence.seed=23` the "Run9 ENG e" claim test ran
// just before "marks a skipped run", whose run (the same default id) then
// read as done.
beforeEach(() => {
  mockClaimMap = new Map();
  mockLongRunOffer = null;
  mockMondayLift = null;
  mockRecentRuns = [];
  mockWeeklyData = [];
  mockRunsLoading = false;
});

// Run9 (l): the race-recent hero's "I didn't race" tap fires a sonner toast.
// Mock it so the dismissal test runs without a mounted <Toaster>.
const toastMock = vi.fn();
const toastSuccessMock = vi.fn();
// The adjust sheet as it is, with the props Train hands it kept.
const adjustSheet = vi.hoisted(() => ({
  props: [] as { open?: boolean; newRunnerUntil?: string | null }[],
}));
vi.mock("../AdjustWeekSheet", async (importOriginal) => {
  const real = await importOriginal<typeof import("../AdjustWeekSheet")>();
  return {
    default: (props: Parameters<typeof real.default>[0]) => {
      adjustSheet.props.push(props);
      return real.default(props);
    },
  };
});

vi.mock("sonner", () => ({
  toast: Object.assign((...args: unknown[]) => toastMock(...args), {
    success: (...args: unknown[]) => toastSuccessMock(...args),
  }),
}));

function makeProfile(overrides: Partial<UserProfile> = {}): UserProfile {
  return {
    uid: "u-1",
    displayName: "Test",
    email: "t@example.com",
    runMode: "race_prep",
    raceGoal: { distance: "10k", targetDate: "2099-04-18" },
    ...overrides,
  } as UserProfile;
}

function makeProgramState(
  runDays: ScheduledRunDay[],
  overrides: Partial<ProgramState> = {}
): ProgramState {
  return {
    goal: "recomp",
    currentPhase: "base",
    weekNumber: 1,
    splitType: "ppl",
    workouts: [],
    updatedAt: Date.now(),
    settings: { autoProgression: true, smallPlates: false },
    weekHistory: [],
    programSchemaVersion: 2,
    runDays,
    runPlan: {
      mode: "race_prep",
      raceGoal: { distance: "10k", targetDate: "2099-04-18" },
      totalWeeks: 12,
      currentWeek: 0,
    },
    ...overrides,
  } as ProgramState;
}

function makeRunDay(overrides: Partial<ScheduledRunDay> = {}): ScheduledRunDay {
  return {
    id: "runday_2026-05-10_2_easy_30",
    dayIndex: 2,
    templateId: "easy_30",
    type: "easy",
    completed: false,
    status: "planned",
    date: "2026-05-12",
    weekKey: "2026-05-10",
    ...overrides,
  };
}

function commonProps() {
  return {
    profile: makeProfile(),
    runsTarget: 2,
    overrideRunDay: vi.fn(),
    // RUN-EASE-01: the easier week is one command now, not N per-day
    // overrides. Resolves to how many runs the server actually changed.
    applyCrowdedWeek: vi.fn(async () => ({ status: "applied" as const })),
    revertCrowdedWeek: vi.fn(async () => ({ status: "applied" as const })),
    carryRunToMonday: vi.fn(async () => APPLIED),
    undoCarriedRun: vi.fn(async () => APPLIED),
    changeRunPause: vi.fn(async () => ({
      status: "applied" as const,
      saved: "eased" as const,
    })),
    repeatRunWeek: vi.fn(async () => ({ status: "applied" as const })),
    applyEaseWeek: vi.fn(async () => 0),
    revertEaseWeek: vi.fn(async () => ({ ok: true })),
    // PR-J Q2 chunk B2: completeRunDay deleted; replaced by
    // markManualComplete which writes to manualCompletions.
    markManualComplete: vi.fn(async () => APPLIED),
    skipRunDay: vi.fn(async () => APPLIED),
    skipWorkoutDay: vi.fn(async () => APPLIED),
    // SESSION-RESTORE-01
    restoreRunDay: vi.fn(async () => APPLIED),
    restoreWorkoutDay: vi.fn(async () => APPLIED),
    // RUN-RESCHEDULE-01
    moveRunDay: vi.fn(async () => APPLIED),
    // PR-B: refreshRunSchedule is the composing handler's second
    // half. Tests pass an async no-op since the assertions are on
    // the chip + form behaviour, not the regenerator output.
    refreshRunSchedule: vi.fn(async () => {}),
    skipRecoveryEarly: vi.fn(async () => APPLIED),
    realignRacePlan: vi.fn(async (): Promise<RealignOutcome> => ({
      status: "applied",
      timing: "compressible",
      weeksLeft: 4,
    })),
    dismissFellBehindPrompt: vi.fn(async () => APPLIED),
    setRaceEasy: vi.fn(async () => APPLIED),
    // R23: the race plan's weeks ahead are built with today's layoff
    // reading, as the rollover builds next week.
    recentLayoff: "none" as LayoffClass,
  };
}

/**
 * Props for "the user's race is <distance> on <date>", with the goal in BOTH
 * stores — which is what production looks like outside the brief window
 * between the profile write and the plan regeneration.
 *
 * Needed because the section now reads the goal through `resolveRunPlan`,
 * where `profile.raceGoal` is canonical and the `programState.runPlan`
 * mirror only backfills. Several fixtures below used to set the MIRROR
 * alone and leave the profile on `makeProfile`'s default 18 Apr 2099 — a
 * disagreement no real user has, which passed only because the section read
 * the mirror. Setting one store and asserting on it proved the component
 * read that store, not that it read the right one.
 */
function raceProps(distance: string, targetDate: string) {
  return {
    ...commonProps(),
    profile: makeProfile({
      raceGoal: { distance, targetDate },
    } as Partial<UserProfile>),
  };
}

function renderSection(
  props: ReturnType<typeof commonProps>,
  programState: ProgramState
) {
  return render(
    <MemoryRouter>
      <ProgrammeRunSection {...props} programState={programState} />
    </MemoryRouter>
  );
}

function renderWith(node: React.ReactElement) {
  return render(<MemoryRouter>{node}</MemoryRouter>);
}

describe("ProgrammeRunSection — runDay rendering", () => {
  // Run7 Q3 + Q8: the legacy 7-row dropdown stack was replaced by a
  // compact 7-column week strip (RunWeekStrip). The inline template-
  // swap <select> was a duplicate of DayActionSheet's same picker
  // and is gone. Edit path is now tap-through → DayActionSheet.

  it("renders the run-week selector (no inline template <select>)", () => {
    const programState = makeProgramState([makeRunDay({ status: "planned" })]);
    const { container } = renderSection(commonProps(), programState);
    expect(container.querySelectorAll("select").length).toBe(0);
    // The single date-pinned Run selector (replaces the old "This week" rail).
    expect(
      screen.getByRole("tablist", { name: /Run week/i })
    ).toBeInTheDocument();
  });

  it("marks a skipped run in the selector — no passive copy", () => {
    // Date it today so it lands in the selector's calendar week.
    const programState = makeProgramState([
      makeRunDay({ status: "skipped", date: TODAY_KEY, dayIndex: TODAY_DOW }),
    ]);
    renderSection(commonProps(), programState);
    // The selector cell (role="tab") announces the skipped state via aria-label.
    expect(
      screen.getAllByRole("tab", { name: /skipped/i }).length
    ).toBeGreaterThan(0);
    expect(
      screen.queryByText(/Race completed separately/i)
    ).not.toBeInTheDocument();
  });
});

describe("ProgrammeRunSection — why this run names only what the week holds", () => {
  // An easy day in a race plan's build: a returning runner's week holds no
  // tempo or intervals (Run15), so they can't be its reason (Run21 (3)).
  function why(otherTemplateId: string) {
    const today = new Date();
    const weekKey = localWeekKey(today);
    const later = new Date(today);
    later.setDate(later.getDate() + 2);
    const programState = makeProgramState(
      [
        makeRunDay({
          id: "runday_today",
          dayIndex: today.getDay(),
          date: localDateString(today),
          weekKey,
          templateId: "easy_30",
        }),
        makeRunDay({
          id: "runday_other",
          dayIndex: later.getDay(),
          date: localDateString(later),
          weekKey,
          templateId: otherTemplateId,
          type: otherTemplateId.startsWith("tempo") ? "tempo" : "easy",
        }),
      ],
      {
        runPlan: {
          mode: "race_prep",
          raceGoal: { distance: "10k", targetDate: "2099-04-18" },
          totalWeeks: 12,
          currentWeek: 6,
        },
      } as Partial<ProgramState>
    );
    const { unmount } = renderWith(
      <ProgrammeRunSection {...commonProps()} programState={programState} />
    );
    const text = document.body.textContent ?? "";
    unmount();
    return text;
  }

  it("names the quality sessions in a week that holds one", () => {
    expect(why("tempo_20")).toMatch(/it makes the quality sessions work/);
  });

  it("gives a reason true of any week when it holds none", () => {
    const text = why("easy_40");
    expect(text).toMatch(/most of your running is easy/);
    expect(text).not.toMatch(/quality sessions/);
  });
});

describe("ProgrammeRunSection — the no-run card names the day it is on", () => {
  // Run-scope card, but the day has a type: Home's strip calls a lift-only
  // day a lift day, and this card said "Rest day" beside it. The type comes
  // from the same resolver Home reads (`scheduleType`), so the two agree.
  const scheduleWithTodayAs = (type: "lift" | "rest") =>
    Array.from({ length: 7 }, (_, day) => ({
      day,
      type: day === TODAY_DOW ? type : ("rest" as const),
    }));

  /* The day is the card's title, on the same SessionCommandCard as a
     planned run: its photograph and the full-width Start. It was a
     hand-built small card, a 14px bold "No run scheduled" over a 12px
     line, beside the Lift tab's full-size card. */
  it("says lift day on a lift-only day, not rest day", () => {
    renderSection(
      {
        ...commonProps(),
        profile: makeProfile({
          weekSchedule: scheduleWithTodayAs("lift"),
        } as Partial<UserProfile>),
      },
      makeProgramState([])
    );
    const title = screen.getByRole("heading", { name: "Lift day" });
    // Home's face and size for a session's name.
    expect(title).toHaveClass("photo-hero__title");
    expect(
      screen.getByText("Head out for a free run if you like.")
    ).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Rest day" })).toBeNull();
    expect(screen.queryByText("No run scheduled")).toBeNull();
    const start = screen.getByRole("button", { name: "Start free run" });
    // Home's Start height, 44 (§14m rule 21: about 45 pt).
    expect(start.className).toContain("min-h-[44px]");
  });

  it("still says rest day on a day with nothing on it", () => {
    renderSection(
      {
        ...commonProps(),
        profile: makeProfile({
          weekSchedule: scheduleWithTodayAs("rest"),
        } as Partial<UserProfile>),
      },
      makeProgramState([])
    );
    expect(
      screen.getByRole("heading", { name: "Rest day" })
    ).toBeInTheDocument();
    expect(screen.getByText("Head out whenever you like.")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Lift day" })).toBeNull();
  });

  it("shows a rest photograph on a rest day and a run's on a lift day", () => {
    const photo = (type: "lift" | "rest") => {
      const { container, unmount } = renderSection(
        {
          ...commonProps(),
          profile: makeProfile({
            weekSchedule: scheduleWithTodayAs(type),
          } as Partial<UserProfile>),
        },
        makeProgramState([])
      );
      const src = container
        .querySelector(".photo-hero--card img")
        ?.getAttribute("src");
      unmount();
      return src;
    };
    expect(photo("rest")).toMatch(/home-rest-/);
    expect(photo("lift")).toMatch(/home-run-/);
  });
});

describe("ProgrammeRunSection — A1c 'Manage Run Plan' deeplink", () => {
  beforeEach(() => {
    navigateMock.mockClear();
  });

  it("clicking 'Manage Run Plan' deeplinks to /settings/run-plan (freeform)", () => {
    const props = commonProps();
    const profile = makeProfile({ runMode: "freeform", raceGoal: undefined });
    renderWith(
      <ProgrammeRunSection
        {...props}
        profile={profile}
        programState={makeProgramState([], { runPlan: undefined })}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: /Edit run plan/i }));
    expect(navigateMock).toHaveBeenCalledTimes(1);
    expect(navigateMock).toHaveBeenCalledWith("/settings/run-plan", {
      state: { backTo: "/program", backLabel: "Train" },
    });
  });

  it("clicking 'Manage Run Plan' deeplinks to /settings/run-plan (starter)", () => {
    const props = commonProps();
    const profile = makeProfile({ runMode: "starter", raceGoal: undefined });
    renderWith(
      <ProgrammeRunSection
        {...props}
        profile={profile}
        programState={makeProgramState([makeRunDay()], {
          runPlan: STARTER_PLAN,
        })}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: /Edit run plan/i }));
    expect(navigateMock).toHaveBeenCalledWith("/settings/run-plan", {
      state: { backTo: "/program", backLabel: "Train" },
    });
  });

  it("clicking 'Manage Run Plan' deeplinks to /settings/run-plan (race_prep with goal)", () => {
    const props = commonProps();
    renderSection(props, makeProgramState([makeRunDay()]));
    fireEvent.click(screen.getByRole("button", { name: /Edit run plan/i }));
    expect(navigateMock).toHaveBeenCalledWith("/settings/run-plan", {
      state: { backTo: "/program", backLabel: "Train" },
    });
  });

  // The way into the editor is one muted text link with no "Running
  // mode:" status prefix.
  it("has a single Edit run plan link with no 'Running mode:' status prefix", () => {
    renderSection(commonProps(), makeProgramState([makeRunDay()]));
    expect(screen.queryByText(/Running mode:/i)).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Edit run plan/i })
    ).toBeInTheDocument();
  });

  /* Owner: "edit plan also appears as I edit plan and adjust". With a
     race card on screen, its "Edit run plan" and its "Adjust this week"
     row are the tab's only ways into each, where the tab's footer had a
     second Edit run plan and a floating "Adjust this week ›" link. */
  it("race prep: one Edit run plan and one Adjust this week, both on the race card", () => {
    renderSection(commonProps(), makeProgramState([makeRunDay()]));
    const card = screen.getByRole("region", { name: "Race plan" });
    const edits = screen.getAllByRole("button", { name: /Edit run plan/i });
    expect(edits).toHaveLength(1);
    expect(card).toContainElement(edits[0]);
    const adjusts = screen.getAllByRole("button", {
      name: /Adjust this week/i,
    });
    expect(adjusts).toHaveLength(1);
    expect(card).toContainElement(adjusts[0]);
    expect(screen.queryByText(/Adjust this week ›/)).not.toBeInTheDocument();
  });

  /* The week was said four ways: the page header, the race card's tiles,
     its rail and the run card's meta ("Base · week 1 of 10"). The run
     card keeps the session; the race card's date line keeps the week. */
  it("race prep: the run card's meta carries no plan position", () => {
    renderSection(
      commonProps(),
      makeProgramState(
        [
          makeRunDay({
            id: "runday_today",
            templateId: "easy_30",
            status: "planned",
            date: TODAY_KEY,
            dayIndex: TODAY_DOW,
          }),
        ],
        {
          runPlan: {
            mode: "race_prep",
            raceGoal: { distance: "10k", targetDate: "2099-04-18" },
            totalWeeks: 12,
            currentWeek: 0,
          },
        }
      )
    );
    const runCard = screen
      .getAllByRole("region")
      .find((r) => /^Due today/.test(r.getAttribute("aria-label") ?? ""))!;
    expect(runCard).toBeDefined();
    expect(runCard).not.toHaveTextContent(/week \d+ of/i);
    expect(screen.getByRole("region", { name: "Race plan" })).toHaveTextContent(
      /week 1 of 12/
    );
  });

  it("freeform: the footer link is the way in, and there is no Adjust this week", () => {
    const profile = makeProfile({ runMode: "freeform", raceGoal: undefined });
    renderWith(
      <ProgrammeRunSection
        {...commonProps()}
        profile={profile}
        programState={makeProgramState([], { runPlan: undefined })}
      />
    );
    expect(
      screen.getAllByRole("button", { name: /Edit run plan/i })
    ).toHaveLength(1);
    expect(
      screen.queryByRole("button", { name: /Adjust this week/i })
    ).not.toBeInTheDocument();
  });

  // Run7 Q5 — race goal form collapses to a one-line summary when a
  // goal is already saved. Pre-Q5 the row was "Race" + "10K — 2026-04-18"
  // + coral Edit button (two-piece header). New shape: a single text
  // run "Race goal: 10K · 16 Jul 2099" plus a muted-gray Edit chevron.
  it("renders the RaceCockpitCard with readable distance heading + human date + days-out", () => {
    const programState = makeProgramState([makeRunDay()], {
      runPlan: {
        mode: "race_prep",
        raceGoal: { distance: "10k", targetDate: "2099-07-16" },
        totalWeeks: 12,
        currentWeek: 0,
      },
    });
    renderSection(raceProps("10k", "2099-07-16"), programState);
    // Cockpit identity: distance as a readable heading (not "MARATHON"
    // machine text), human-readable target date, and the countdown.
    expect(screen.getByRole("heading", { name: "10K" })).toBeInTheDocument();
    expect(screen.getByText(/16 Jul 2099/)).toBeInTheDocument();
    expect(screen.getByText(/days? to go/i)).toBeInTheDocument();
    // Edit affordance is the muted-gray text-link (navigation discipline),
    // not a coral fill.
    const editBtn = screen.getByRole("button", { name: /Edit run plan/i });
    expect(editBtn.className).toContain("text-muted-foreground");
    expect(editBtn.style.color).toBe("");
  });

  // R4 — the store-disagreement window. `profile.raceGoal` is CANONICAL and
  // `programState.runPlan.raceGoal` is a mirror written by a later
  // regeneration, so between the two writes the mirror is empty while the
  // user unambiguously has a race. Reading the mirror alone drops the whole
  // race surface for that window. `runPlanResolver.reconcileRaceGoal` exists
  // to settle this (profile wins, mirror backfills) — this pins that the
  // section actually goes through it.
  //
  // Every other fixture here sets the goal in BOTH stores, which is exactly
  // why the drift stayed invisible.
  it("keeps the race surface when only the profile has the goal (mirror not yet written)", () => {
    const programState = makeProgramState([makeRunDay()], {
      runPlan: {
        mode: "race_prep",
        totalWeeks: 12,
        currentWeek: 0,
      },
    } as Partial<ProgramState>);
    renderSection(commonProps(), programState);
    expect(screen.getByRole("heading", { name: "10K" })).toBeInTheDocument();
    expect(screen.getByText(/18 Apr 2099/)).toBeInTheDocument();
  });
});

describe("ProgrammeRunSection — PR-4 freeform hero", () => {
  beforeEachReset();

  it("renders a 'Start a run' CTA for freeform users", () => {
    mockRecentRuns = [];
    mockWeeklyData = [];
    const props = commonProps();
    const profile = makeProfile({ runMode: "freeform", raceGoal: undefined });
    renderWith(
      <ProgrammeRunSection
        {...props}
        profile={profile}
        runsTarget={0}
        programState={makeProgramState([], { runPlan: undefined })}
      />
    );
    expect(screen.getByText(/Start a run/i)).toBeInTheDocument();
  });

  it("renders the empty-state copy when freeform user has no runs", () => {
    mockRecentRuns = [];
    mockWeeklyData = [];
    const props = commonProps();
    const profile = makeProfile({ runMode: "freeform", raceGoal: undefined });
    renderWith(
      <ProgrammeRunSection
        {...props}
        profile={profile}
        runsTarget={0}
        programState={makeProgramState([], { runPlan: undefined })}
      />
    );
    expect(
      screen.getByText(
        /Track your first run to see weekly distance and pace trends here\./i
      )
    ).toBeInTheDocument();
  });

  it("renders last-run + this-week stats when freeform user has runs", () => {
    mockRecentRuns = [
      {
        id: "r1",
        distance: 5200,
        duration: 1722,
        avgPace: 331,
        elevationGain: 12,
        calories: 320,
        activityType: "run",
        completedAt: new Date(Date.now() - 2 * 24 * 3600 * 1000),
      },
    ];
    // PR-F: "This week" filter now uses `localWeekKey(new Date())`
    // so the fixture must reflect the current calendar week, not
    // a hardcoded historical week. Derived here by hand rather than
    // through the helper, so the fixture cannot agree with the
    // component just by sharing its bug.
    //
    // Monday-anchored (`WEEK_STARTS_ON = 1`). `getDay()` numbers from
    // Sunday, so the step back to the week's first day is
    // `(getDay() + 6) % 7` — 0 on a Monday, 6 on a Sunday.
    const todayWeekKey = (() => {
      const d = new Date();
      const monday = new Date(
        d.getFullYear(),
        d.getMonth(),
        d.getDate() - ((d.getDay() + 6) % 7)
      );
      const y = monday.getFullYear();
      const m = String(monday.getMonth() + 1).padStart(2, "0");
      const day = String(monday.getDate()).padStart(2, "0");
      return `${y}-${m}-${day}`;
    })();
    mockWeeklyData = [
      { week: todayWeekKey, totalDistance: 12.3, runCount: 2, avgPace: 330 },
    ];
    const props = commonProps();
    const profile = makeProfile({ runMode: "freeform", raceGoal: undefined });
    renderWith(
      <ProgrammeRunSection
        {...props}
        profile={profile}
        runsTarget={0}
        programState={makeProgramState([], { runPlan: undefined })}
      />
    );
    expect(screen.getByText(/Last run/i)).toBeInTheDocument();
    expect(screen.getByText(/This week/i)).toBeInTheDocument();
    // "Track your first run" empty state should not render.
    expect(screen.queryByText(/Track your first run/i)).not.toBeInTheDocument();
    // Run9 R2-1: a descriptive cadence headline leads (1 run in the window).
    expect(
      screen.getByText(/You’ve run 1× in the last 4 weeks/i)
    ).toBeInTheDocument();
  });

  it("Run9 R2-1: lapsed freeform user (no run in the window) sees a re-invite, never '0×'", () => {
    mockRecentRuns = [
      {
        id: "r-old",
        distance: 5000,
        duration: 1700,
        avgPace: 330,
        elevationGain: 0,
        calories: 300,
        activityType: "run",
        // 30 days ago — inside the hook's 30d window but OUTSIDE the 4-week
        // (28d) cadence window → "lapsed".
        completedAt: new Date(Date.now() - 30 * 24 * 3600 * 1000),
      },
    ];
    mockWeeklyData = [];
    const props = commonProps();
    const profile = makeProfile({ runMode: "freeform", raceGoal: undefined });
    renderWith(
      <ProgrammeRunSection
        {...props}
        profile={profile}
        runsTarget={0}
        programState={makeProgramState([], { runPlan: undefined })}
      />
    );
    expect(screen.getByText(/pick it back up/i)).toBeInTheDocument();
    // Never a judgmental "0×" count, and not the cold-start copy.
    expect(screen.queryByText(/0×/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Track your first run/i)).not.toBeInTheDocument();
  });

  it("section is visible for freeform users even with runsTarget === 0 (no early return)", () => {
    mockRecentRuns = [];
    mockWeeklyData = [];
    const props = commonProps();
    const profile = makeProfile({ runMode: "freeform", raceGoal: undefined });
    const { container } = renderWith(
      <ProgrammeRunSection
        {...props}
        profile={profile}
        runsTarget={0}
        programState={makeProgramState([], { runPlan: undefined })}
      />
    );
    expect(container.querySelector("section")).not.toBeNull();
    // "Run training" is now the section's accessible landmark name
    // (aria-label) rather than a visible coral label — the visible label was
    // removed to align the Run tab's vertical rhythm with the Lift tab.
    expect(
      screen.getByRole("region", { name: /Run training/i })
    ).toBeInTheDocument();
  });
});

/* Run27 (18): an ultra plan is Pro after its first week, exactly as the
   half and the marathon are (Q85); a 10K is free throughout. Today's
   planned session on a free account offers Pro in place of Start from the
   plan's second week (`currentWeek` 1). */
describe("ProgrammeRunSection — the race plan's free week (Q85, Run27 (18))", () => {
  beforeEachReset();

  function renderPlan(distance: string, currentWeek: number) {
    const props = raceProps(distance, "2099-04-18");
    return renderWith(
      <ProgrammeRunSection
        {...props}
        programState={makeProgramState(
          [
            makeRunDay({
              status: "planned",
              date: TODAY_KEY,
              dayIndex: TODAY_DOW,
            }),
          ],
          {
            runPlan: {
              mode: "race_prep",
              raceGoal: { distance, targetDate: "2099-04-18" },
              totalWeeks: 20,
              currentWeek,
            },
          } as Partial<ProgramState>
        )}
      />
    );
  }

  it("offers Sunday's long run on Monday, but not on a plan waiting on Pro (D4)", () => {
    mockLongRunOffer = {
      run: makeRunDay({ id: "long", templateId: "long_12k", type: "long" }),
      when: "today",
      comesOut: makeRunDay(),
      lighter: [],
      alreadyRun: false,
    };
    // What the day's lift does beside it, where the plan lifts that day.
    mockMondayLift = "Monday’s lift stays: Full Body A, which works your legs.";
    const name = "Do Sunday’s long run today";
    const open = renderPlan("10k", 1);
    expect(screen.getByRole("button", { name })).toBeInTheDocument();
    expect(
      screen.getByText(new RegExp(mockMondayLift.replace(".", "\\.")))
    ).toBeInTheDocument();
    expect(
      screen.getByText(/still to do\. Monday’s easy run comes out\./)
    ).toBeInTheDocument();
    open.unmount();
    renderPlan("marathon", 1);
    expect(screen.queryByRole("button", { name })).toBeNull();
  });

  it("an ultra plan offers Pro at week 2 exactly as a marathon does, and a 10K doesn't", () => {
    for (const distance of ["marathon", "50k", "50mi", "100k"]) {
      const week1 = renderPlan(distance, 0);
      expect(
        screen.getByRole("button", { name: "Start run" })
      ).toBeInTheDocument();
      week1.unmount();

      const week2 = renderPlan(distance, 1);
      expect(screen.queryByRole("button", { name: "Start run" })).toBeNull();
      expect(
        screen.getByText(
          "Your race plan is part of Pro. Race day and the runs you record stay free."
        )
      ).toBeInTheDocument();
      /* It opens Pro, so it carries Pro's lock, not the play mark that
         says start (owner's recording, 29 November 2026). */
      const pro = screen.getByRole("button", { name: "Try Pro free" });
      expect(pro.querySelector("svg.lucide-lock")).not.toBeNull();
      expect(pro.querySelector("svg.lucide-play")).toBeNull();
      fireEvent.click(pro);
      expect(navigateMock).toHaveBeenLastCalledWith("/upgrade?from=race_plan");
      // What the person can do without Pro is the filled button, as on Home.
      const free = screen.getByRole("button", { name: "Free run" });
      expect(
        free.compareDocumentPosition(pro) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
      fireEvent.click(free);
      expect(navigateMock).toHaveBeenLastCalledWith(
        withStartOnArrival("/run?type=freerun")
      );
      expect(
        screen.queryByRole("button", { name: "Start free run instead" })
      ).toBeNull();
      fireEvent.click(
        screen.getByRole("button", { name: "Change to a free plan" })
      );
      expect(navigateMock).toHaveBeenLastCalledWith("/settings/run-plan");
      week2.unmount();
    }

    renderPlan("10k", 1);
    expect(
      screen.getByRole("button", { name: "Start run" })
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Try Pro free" })).toBeNull();
  });
});

describe("ProgrammeRunSection — PR-4 structured / race_prep hero", () => {
  beforeEachReset();

  it("drives the selected-day command card (Start run) for a race-prep user with a planned run today", () => {
    const props = commonProps();
    // Race-prep with a goal is the only non-freeform state (Run9a). A run
    // planned for the selected day (default: today) surfaces as the
    // SessionCommandCard with a Start run primary action — no "Next ·" copy.
    renderWith(
      <ProgrammeRunSection
        {...props}
        programState={makeProgramState([
          makeRunDay({
            status: "planned",
            date: TODAY_KEY,
            dayIndex: TODAY_DOW,
          }),
        ])}
      />
    );
    expect(
      screen.getByRole("button", { name: "Start run" })
    ).toBeInTheDocument();
    expect(screen.queryByText(/^Next ·/i)).not.toBeInTheDocument();
  });

  /* Today's run starts from Train, straight into the run, as the Lift
     tab's Start begins its workout. It said "View run" and opened a launch
     screen that repeated the card with a Start of its own. Another day's
     run still opens its card to look over. */
  it("starts today's run straight away, and views another day's", () => {
    renderWith(
      <ProgrammeRunSection
        {...commonProps()}
        programState={makeProgramState([
          makeRunDay({
            id: "runday_today",
            status: "planned",
            date: TODAY_KEY,
            dayIndex: TODAY_DOW,
          }),
        ])}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Start run" }));
    expect(navigateMock).toHaveBeenLastCalledWith(
      expect.stringMatching(/^\/run\?.*scheduledRunId=runday_today.*&start=1$/)
    );
  });

  /* TrainWk1 call 2: a session opens its own page. The card's ⋯ opened
     the day's sheet; it opens the run's page, which holds the same
     actions, and nothing of the sheet is left on the tab. */
  it("opens the run's own page from the card's ⋯", () => {
    renderWith(
      <ProgrammeRunSection
        {...commonProps()}
        programState={makeProgramState([
          makeRunDay({
            id: "runday_today",
            status: "planned",
            date: TODAY_KEY,
            dayIndex: TODAY_DOW,
          }),
        ])}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Manage session" }));
    expect(navigateMock).toHaveBeenLastCalledWith(`/program/run/${TODAY_KEY}`);
    expect(screen.queryByText("Manage run")).not.toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  /* One picture a card: the photograph on the day's card, the runner on
     the small one, a day's second session. */
  it("shows the run's photograph by its kind, and the runner on the small card", () => {
    const today = (
      templateId: string,
      type: "easy" | "tempo",
      secondarySession = false
    ) => {
      const { container, unmount } = renderWith(
        <ProgrammeRunSection
          {...commonProps()}
          secondarySession={secondarySession}
          programState={makeProgramState([
            makeRunDay({
              id: `runday_${templateId}`,
              templateId,
              type,
              status: "planned",
              date: TODAY_KEY,
              dayIndex: TODAY_DOW,
            }),
          ])}
        />
      );
      const card = within(container).getByRole("region", {
        name: /^Due today: /,
      });
      const pictures = [...card.querySelectorAll("img")].map((img) =>
        img.getAttribute("src")
      );
      unmount();
      return pictures;
    };
    expect(today("easy_30", "easy")).toEqual([
      expect.stringMatching(/home-run-(city|stone|street|night)/),
    ]);
    expect(today("tempo_20", "tempo")).toEqual([
      expect.stringMatching(/home-run-tempo/),
    ]);
    expect(today("easy_30", "easy", true)).toEqual([
      expect.stringMatching(/\/form-art\/run-easy\.webp$/),
    ]);
    expect(today("tempo_20", "tempo", true)).toEqual([
      expect.stringMatching(/\/form-art\/run-fast\.webp$/),
    ]);
  });

  /* The runner on the card opened it; a photograph of someone else does
     not say it would, so it has its own words under the card. */
  it("opens the running form guide from under the day's run", async () => {
    renderWith(
      <ProgrammeRunSection
        {...commonProps()}
        unifiedMode
        controlledDateKey={TODAY_KEY}
        programState={makeProgramState([
          makeRunDay({
            id: "runday_today",
            status: "planned",
            date: TODAY_KEY,
            dayIndex: TODAY_DOW,
          }),
        ])}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Running form" }));
    expect(
      await screen.findByRole("region", { name: "Running form guide" })
    ).toBeInTheDocument();
    expect(
      screen.getByText("Land under your hips, not out front.")
    ).toBeInTheDocument();
  });

  it("says a recovery week is easy runs, in words", () => {
    // It named a template ("easy_30"), and a new runner's recovery week is
    // run-walk or the build's easy runs (review of #2655).
    const ends = new Date();
    ends.setDate(ends.getDate() + 5);
    renderWith(
      <ProgrammeRunSection
        {...commonProps()}
        profile={makeProfile()}
        programState={makeProgramState([], {
          runPlan: {
            mode: "race_prep",
            raceGoal: { distance: "10k", targetDate: "2099-04-18" },
            phase: "recovery",
            recoveryEndDate: localDateString(ends),
          },
        } as Partial<ProgramState>)}
      />
    );
    expect(
      screen.getByText(
        "Easy runs only until then, while your legs recover from the race."
      )
    ).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/easy_30/);
  });

  it("Run20 (5): hands the adjust sheet a new runner's six weeks, for easing", () => {
    // Easing in the weeks after run-walk takes the build's minutes
    // (`planEasierWeek`), so the sheet needs the day they end.
    adjustSheet.props.length = 0;
    const began = new Date(2026, 8, 7, 9).getTime();
    renderWith(
      <ProgrammeRunSection
        {...commonProps()}
        profile={makeProfile({
          runFrequency: "new",
          onboardingCompletedAt: { toMillis: () => began },
        } as Partial<UserProfile>)}
        programState={makeProgramState([])}
      />
    );
    expect(adjustSheet.props.at(-1)?.newRunnerUntil).toBe("2026-10-19");
  });

  it("Run20 (5): today's run-walk card shows its time and no pace, where an easy run shows its pace", () => {
    const props = commonProps();
    const profile = makeProfile({
      runFitness: {
        benchmark: { distanceM: 5000, timeS: 25 * 60 },
        vdot: 38.3,
        source: "manual",
        updatedAt: "2026-09-01T00:00:00.000Z",
        pendingConfirmation: false,
      },
    } as Partial<UserProfile>);
    // The facts line sets each token in its own span; read it whole. It
    // opens with the day's status, then the dose: the plan position is not
    // on the card.
    const metaLine = () =>
      Array.from(document.querySelectorAll("p"))
        .map((el) => el.textContent ?? "")
        .find((text) => /^Due today · \d+ min\b/.test(text))
        ?.replace("Due today · ", "");
    const renderToday = (templateId: string) =>
      renderWith(
        <ProgrammeRunSection
          {...props}
          profile={profile}
          programState={makeProgramState([
            makeRunDay({
              id: `runday_${templateId}`,
              templateId,
              status: "planned",
              date: TODAY_KEY,
              dayIndex: TODAY_DOW,
            }),
          ])}
        />
      );
    const easy = renderToday("easy_30");
    expect(metaLine()).toMatch(/^30 min · .*\/km/);
    easy.unmount();
    renderToday("run_walk_1");
    // The type word went from the line (the title names the session), so
    // a run-walk with no zone reads its time alone.
    expect(metaLine()).toMatch(/^29 min\b/);
    expect(metaLine()).not.toMatch(/\/km/);
  });

  it("F3: the first hard session back from three weeks off shows no pace, and says why", () => {
    const profile = makeProfile({
      runFitness: {
        benchmark: { distanceM: 5000, timeS: 25 * 60 },
        vdot: 38.3,
        source: "manual",
        updatedAt: "2026-09-01T00:00:00.000Z",
        pendingConfirmation: false,
      },
    } as Partial<UserProfile>);
    const tempo = makeRunDay({
      id: "runday_tempo",
      templateId: "tempo_20",
      type: "tempo",
      status: "planned",
      date: TODAY_KEY,
      dayIndex: TODAY_DOW,
    });
    const card = (daysOff: number | null) => {
      const state = makeProgramState([tempo]);
      if (daysOff)
        state.runPlan!.comingBack = {
          lastRun: "2020-01-01",
          back: "2020-02-01",
          daysOff,
          before: {
            longestKm: 14,
            longestMinutes: 80,
            otherMinutes: 90,
            ranHard: true,
            backToBack: false,
          },
        };
      return (
        <ProgrammeRunSection
          {...commonProps()}
          profile={profile}
          programState={state}
        />
      );
    };
    const steady = renderWith(card(null));
    expect(document.body.textContent).toMatch(/\d:\d\d.*\/km/);
    steady.unmount();
    renderWith(card(31));
    const metaLine = Array.from(document.querySelectorAll("p"))
      .map((el) => el.textContent ?? "")
      .find((text) => /^Due today · /.test(text));
    expect(metaLine).toBeDefined();
    expect(metaLine).not.toMatch(/\/km/);
    expect(document.body.textContent).toContain(
      "Your first harder run since your break."
    );
  });

  // Run24 (4): no pace on a time trial; the run is how it is found.
  it.each(["time_trial_3k", "time_trial_5k"])(
    "Run24 (4): today's %s card shows no pace",
    (templateId) => {
      const profile = makeProfile({
        runFitness: {
          benchmark: { distanceM: 5000, timeS: 25 * 60 },
          vdot: 38.3,
          source: "manual",
          updatedAt: "2026-09-01T00:00:00.000Z",
          pendingConfirmation: false,
        },
      } as Partial<UserProfile>);
      renderWith(
        <ProgrammeRunSection
          {...commonProps()}
          profile={profile}
          programState={makeProgramState([
            makeRunDay({
              id: `runday_${templateId}`,
              templateId,
              status: "planned",
              date: TODAY_KEY,
              dayIndex: TODAY_DOW,
            }),
          ])}
        />
      );
      const metaLine = Array.from(document.querySelectorAll("p"))
        .map((el) => el.textContent ?? "")
        .find((text) => /^Due today · about \d+ min\b/.test(text));
      // On main: "about 40 min · 4:45–4:53 /km", the interval band.
      expect(metaLine).toBeDefined();
      expect(metaLine).not.toMatch(/\/km/);
    }
  );

  it("Run21 (2): today's long run names its race-pace finish, and says why", () => {
    // Half, 10 weeks: week 6 is the build, where a goal time gives a long
    // run of 12 km or more a race-pace finish (the launch's gate).
    const renderLong = (targetTimeS?: number) =>
      renderWith(
        <ProgrammeRunSection
          {...commonProps()}
          profile={makeProfile({
            raceGoal: {
              distance: "half",
              targetDate: "2099-04-18",
              ...(targetTimeS ? { targetTimeS } : {}),
            },
          } as Partial<UserProfile>)}
          programState={makeProgramState(
            [
              makeRunDay({
                templateId: "long_15k",
                type: "long",
                status: "planned",
                date: TODAY_KEY,
                dayIndex: TODAY_DOW,
              }),
            ],
            {
              runPlan: {
                mode: "race_prep",
                raceGoal: { distance: "half", targetDate: "2099-04-18" },
                totalWeeks: 10,
                currentWeek: 5,
              },
            } as Partial<ProgramState>
          )}
        />
      );
    // Eng1 call 12 (owner, 28 November 2026): race pace in a long run is
    // the plan's alone, so a plain long run stays easy, with a goal time
    // too. It was "Long 15K with race pace", finishing at the goal pace.
    const withTime = renderLong(6330);
    expect(screen.getByText("Long 15K")).toBeInTheDocument();
    expect(screen.queryByText(/with race pace/)).toBeNull();
    const why = screen.getByText("Why this run").closest("details")!;
    expect(why).not.toHaveTextContent(/finishing at your goal race pace/);
    expect(why).not.toHaveTextContent(/rehearses race day/);
    withTime.unmount();
    renderLong();
    expect(screen.getByText("Long 15K")).toBeInTheDocument();
    expect(screen.queryByText(/with race pace/)).toBeNull();
  });

  it("Run21 (3): today's tempo at the goal race pace says so, with that pace", () => {
    // Half, 10 weeks: week 6 is the build, where a goal time puts a tempo
    // at the goal pace (A2), not the pace fitness would set.
    const renderTempo = (targetTimeS?: number) =>
      renderWith(
        <ProgrammeRunSection
          {...commonProps()}
          profile={makeProfile({
            raceGoal: {
              distance: "half",
              targetDate: "2099-04-18",
              ...(targetTimeS ? { targetTimeS } : {}),
            },
          } as Partial<UserProfile>)}
          programState={makeProgramState(
            [
              makeRunDay({
                templateId: "tempo_20",
                type: "tempo",
                status: "planned",
                date: TODAY_KEY,
                dayIndex: TODAY_DOW,
              }),
            ],
            {
              runPlan: {
                mode: "race_prep",
                raceGoal: { distance: "half", targetDate: "2099-04-18" },
                totalWeeks: 10,
                currentWeek: 5,
              },
            } as Partial<ProgramState>
          )}
        />
      );
    const withTime = renderTempo(6330);
    expect(screen.getByText("20 Min Tempo at race pace")).toBeInTheDocument();
    expect(document.body.textContent).toContain("5:00 /km");
    const why = screen.getByText("Why this run").closest("details")!;
    expect(why).toHaveTextContent(
      /Why it’s in your week.*what race pace feels like/
    );
    expect(why).not.toHaveTextContent(/comes from your fitness/);
    withTime.unmount();
    renderTempo();
    expect(screen.getByText("20 Min Tempo")).toBeInTheDocument();
    expect(screen.queryByText(/at race pace/)).toBeNull();
  });

  it("Run21 (5): today's long run states its minutes at the runner's confirmed pace", () => {
    const props = commonProps();
    const metaLine = () =>
      Array.from(document.querySelectorAll("p"))
        .map((el) => el.textContent ?? "")
        .find((text) => /^Due today · 15 km\b/.test(text))
        ?.replace("Due today · ", "");
    const renderToday = (extra: Partial<UserProfile>) =>
      renderWith(
        <ProgrammeRunSection
          {...props}
          profile={makeProfile(extra)}
          programState={makeProgramState([
            makeRunDay({
              id: "runday_long",
              templateId: "long_15k",
              status: "planned",
              date: TODAY_KEY,
              dayIndex: TODAY_DOW,
            }),
          ])}
        />
      );
    const confirmed = renderToday({
      runFitness: {
        benchmark: { distanceM: 5000, timeS: 25 * 60 },
        vdot: 38.3,
        source: "manual",
        updatedAt: "2026-09-01T00:00:00.000Z",
        pendingConfirmation: false,
      },
    } as Partial<UserProfile>);
    expect(metaLine()).toMatch(/^15 km · about 100 min\b/);
    // Two facts, so the line breaks between them: as one unbreaking fact the
    // minutes ran out of the card at twice the text size on a small phone.
    const whole = Array.from(document.querySelectorAll(".whitespace-nowrap"));
    const facts = whole.map((el) => el.textContent);
    expect(facts).toContain("15 km");
    expect(facts).toContain("about 100 min");
    confirmed.unmount();
    renderToday({});
    expect(metaLine()).toMatch(/^15 km\b/);
    expect(metaLine()).not.toMatch(/about \d+ min/);
  });

  it("gives today's long run in miles to a runner on miles", () => {
    renderWith(
      <DistanceUnitContext value="mi">
        <ProgrammeRunSection
          {...commonProps()}
          profile={makeProfile({})}
          programState={makeProgramState([
            makeRunDay({
              id: "runday_long",
              templateId: "long_15k",
              status: "planned",
              date: TODAY_KEY,
              dayIndex: TODAY_DOW,
            }),
          ])}
        />
      </DistanceUnitContext>
    );
    const line = Array.from(document.querySelectorAll("p"))
      .map((el) => el.textContent ?? "")
      .find((text) => text.startsWith("Due today"));
    expect(line).toContain("9.3 mi");
    expect(line).not.toContain("15 km");
  });

  it("Run21 (3): today's run card says what it is, how it should feel, why and what to do", () => {
    renderWith(
      <ProgrammeRunSection
        {...commonProps()}
        programState={makeProgramState([
          makeRunDay({
            templateId: "tempo_20",
            type: "tempo",
            status: "planned",
            date: TODAY_KEY,
            dayIndex: TODAY_DOW,
          }),
        ])}
      />
    );
    const why = screen.getByText("Why this run").closest("details")!;
    expect(why).toHaveTextContent(
      /What it is.*How it should feel.*Comfortably hard.*Why it’s in your week.*If it feels wrong/
    );
  });

  it("Run21 (2): today's run card gives one feel line, outside 'Why this run'", () => {
    renderWith(
      <ProgrammeRunSection
        {...commonProps()}
        programState={makeProgramState([
          makeRunDay({
            templateId: "easy_30",
            status: "planned",
            date: TODAY_KEY,
            dayIndex: TODAY_DOW,
          }),
        ])}
      />
    );
    const feel = screen
      .getAllByText("Easy: you can talk in full sentences. Slower is fine.")
      .filter((el) => el.closest("details") === null);
    expect(feel).toHaveLength(1);
    // It takes the template's description's place.
    expect(screen.queryByText(/Conversational pace/)).toBeNull();
    // The physiology name shows only under "Coaches also call this".
    const zone = screen.getAllByText(/Zone 2/);
    expect(zone).toHaveLength(1);
    expect(zone[0].closest("details")).toHaveTextContent(
      /Coaches also call this.*Zone 2 to low Zone 3, or aerobic running\./
    );
  });

  it("renders 'All runs done this week' badge when every runDay is terminal", () => {
    const props = commonProps();
    const profile = makeProfile({ runMode: "starter", raceGoal: undefined });
    renderWith(
      <ProgrammeRunSection
        {...props}
        profile={profile}
        programState={makeProgramState(
          [
            makeRunDay({
              status: "completed_exact",
              completed: true,
              date: TODAY_KEY,
              dayIndex: TODAY_DOW,
            }),
          ],
          { runPlan: STARTER_PLAN }
        )}
      />
    );
    expect(screen.getByText(/All runs done this week/i)).toBeInTheDocument();
    expect(screen.queryByText(/^Next ·/i)).not.toBeInTheDocument();
  });

  it("past race week, race week's days kept for the race's ending aren't this week's runs done", () => {
    // F6: once race week is over the plan keeps its days for the server's
    // no-show and return to free running. The no-show banner reads the race
    // day among them; "All runs done this week" doesn't count them, since
    // nothing is planned this week.
    const monday = localWeekKey(parseLocalDate(TODAY_KEY));
    const raceDate = localDateString(addLocalDays(parseLocalDate(monday), -7));
    renderWith(
      <ProgrammeRunSection
        {...raceProps("10k", raceDate)}
        programState={makeProgramState(
          [
            makeRunDay({
              id: `runday_${raceDate}_1_10k_race`,
              date: raceDate,
              weekKey: raceDate,
              dayIndex: 1,
              templateId: "10k_race",
              type: "race",
              status: "race_no_show",
            }),
          ],
          {
            runPlan: {
              mode: "race_prep",
              raceGoal: { distance: "10k", targetDate: raceDate },
              totalWeeks: 12,
              currentWeek: 11,
            },
          }
        )}
      />
    );
    expect(screen.getByText(/We marked this as no-show/i)).toBeInTheDocument();
    expect(
      screen.queryByText(/All runs done this week/i)
    ).not.toBeInTheDocument();
  });

  it("Run9 ENG e: a claim-completed runDay still on 'planned' status is NOT promoted as Next", () => {
    // The slot's stored status is "planned" (the claim-map reframe never flips
    // it), but a saved run claimed it. Pre-fix this promoted an already-run slot
    // as "Next ·" and "all runs done" never fired. The claim-aware nextStartable
    // must treat it as complete.
    const props = commonProps();
    const profile = makeProfile({ runMode: "starter", raceGoal: undefined });
    const claimedDay = makeRunDay({
      status: "planned",
      date: TODAY_KEY,
      dayIndex: TODAY_DOW,
    });
    mockClaimMap = new Map([
      [
        claimedDay.id!,
        {
          claimedSavedRunId: "saved-run-1",
          manualCompleted: false,
          legacyCompleted: false,
        },
      ],
    ]);
    renderWith(
      <ProgrammeRunSection
        {...props}
        profile={profile}
        programState={makeProgramState([claimedDay], {
          runPlan: STARTER_PLAN,
        })}
      />
    );
    expect(screen.queryByText(/^Next ·/i)).not.toBeInTheDocument();
    expect(screen.getByText(/All runs done this week/i)).toBeInTheDocument();
  });

  it("opens the exact saved run from a claim-completed selected day", () => {
    const claimedDay = makeRunDay({
      date: TODAY_KEY,
      dayIndex: TODAY_DOW,
      status: "planned",
    });
    mockClaimMap.set(claimedDay.id!, {
      claimedSavedRunId: "saved-run-exact",
      manualCompleted: false,
      legacyCompleted: false,
    });
    renderWith(
      <ProgrammeRunSection
        {...commonProps()}
        profile={makeProfile({ runMode: "starter", raceGoal: undefined })}
        programState={makeProgramState([claimedDay], {
          runPlan: STARTER_PLAN,
        })}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "View this run" }));
    expect(navigateMock).toHaveBeenCalledWith("/run/saved-run-exact");
    expect(screen.queryByRole("button", { name: "Start this run" })).toBeNull();
  });

  it("renders 'Configure your runs' CTA for non-freeform users with runsTarget=0 and no race goal", () => {
    const props = commonProps();
    const profile = makeProfile({ runMode: "starter", raceGoal: undefined });
    renderWith(
      <ProgrammeRunSection
        {...props}
        profile={profile}
        runsTarget={0}
        programState={makeProgramState([], { runPlan: STARTER_PLAN })}
      />
    );
    expect(screen.getByText(/Configure your runs/i)).toBeInTheDocument();
  });
});

// Run7 Q6 + Q10 — banners hoisted ABOVE the section label, severity-
// ordered, with the shared <Banner> primitive. State-derived banners
// (raceCompressed, inRecovery) are non-dismissible; action-prompting
// raceElapsed is dismissible per-week via localStorage.
describe("ProgrammeRunSection — Q10 banner system", () => {
  beforeEach(() => {
    if (typeof window !== "undefined") {
      window.localStorage.clear();
    }
  });

  it("Run9 (k): compressed shows as a calm RaceHeader note, NOT an amber alert banner", () => {
    const props = commonProps();
    const profile = makeProfile({
      runMode: "race_prep",
      raceGoal: { distance: "10k", targetDate: "2099-01-01" },
    } as Partial<UserProfile>);
    const programState = makeProgramState([], {
      runPlan: {
        mode: "race_prep",
        raceGoal: { distance: "10k", targetDate: "2099-01-01" },
        totalWeeks: 12,
        currentWeek: 0,
        compressed: true,
      },
    });
    renderWith(
      <ProgrammeRunSection
        {...props}
        profile={profile}
        programState={programState}
      />
    );
    // The compressed note lives in the persistent header now — a plain note,
    // not an alert/Banner, and not dismissible.
    expect(screen.getByText(/Compressed plan/i)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /dismiss/i })
    ).not.toBeInTheDocument();
  });

  it("race-elapsed banner is dismissible and persists via localStorage for the week", () => {
    const props = commonProps();
    const profile = makeProfile({
      runMode: "race_prep",
      raceGoal: { distance: "5k", targetDate: "2020-01-01" },
    } as Partial<UserProfile>);
    // Past race date with no recovery / no-show state → triggers
    // the legacy elapsed fallback.
    const programState = makeProgramState([], {
      runPlan: {
        mode: "race_prep",
        raceGoal: { distance: "5k", targetDate: "2020-01-01" },
        totalWeeks: 12,
        currentWeek: 12,
      },
    });
    const { unmount } = renderWith(
      <ProgrammeRunSection
        {...props}
        profile={profile}
        programState={programState}
      />
    );
    const dismissBtn = screen.getByRole("button", {
      name: /Dismiss race elapsed banner/i,
    });
    expect(screen.getByText("Your race has passed")).toBeInTheDocument();
    fireEvent.click(dismissBtn);
    // Hidden after dismiss.
    expect(screen.queryByText("Your race has passed")).not.toBeInTheDocument();
    // Remount → still hidden (localStorage persisted).
    unmount();
    renderWith(
      <ProgrammeRunSection
        {...props}
        profile={profile}
        programState={programState}
      />
    );
    expect(screen.queryByText("Your race has passed")).not.toBeInTheDocument();
  });

  /* Owner, 1 Nov 2026: the banner read "MARATHON on 2026-10-17. Set a new
     race goal or switch modes in Manage Run Plan.": the stored distance,
     the stored date key, and a screen that doesn't exist. */
  it("race-elapsed banner names the race in words and opens Edit run plan", () => {
    navigateMock.mockClear();
    const profile = makeProfile({
      runMode: "race_prep",
      raceGoal: { distance: "marathon", targetDate: "2020-10-17" },
    } as Partial<UserProfile>);
    const programState = makeProgramState([], {
      runPlan: {
        mode: "race_prep",
        raceGoal: { distance: "marathon", targetDate: "2020-10-17" },
        totalWeeks: 15,
        currentWeek: 14,
      },
    });
    renderWith(
      <ProgrammeRunSection
        {...commonProps()}
        profile={profile}
        programState={programState}
      />
    );
    const banner = screen
      .getByText("Your race has passed")
      .closest("[role]") as HTMLElement;
    expect(banner).toHaveTextContent(
      "Your marathon was on 17 Oct 2020. Set your next race, or change how you run."
    );
    expect(banner).not.toHaveTextContent(/MARATHON|2020-10-17|Manage/);
    // The banner's button is the one way into the editor while it shows.
    const edits = screen.getAllByRole("button", { name: /Edit run plan/i });
    expect(edits).toHaveLength(1);
    expect(banner).toContainElement(edits[0]);
    fireEvent.click(edits[0]);
    expect(navigateMock).toHaveBeenCalledWith("/settings/run-plan", {
      state: { backTo: "/program", backLabel: "Train" },
    });
    // Dismissed, the footer link takes its place.
    fireEvent.click(
      screen.getByRole("button", { name: /Dismiss race elapsed banner/i })
    );
    const footer = screen.getAllByRole("button", { name: /Edit run plan/i });
    expect(footer).toHaveLength(1);
    expect(banner).not.toContainElement(footer[0]);
  });

  it("malformed-plan warning hosts the Configure plan CTA inside the banner action slot", () => {
    const props = commonProps();
    const profile = makeProfile({
      runMode: "starter",
      raceGoal: undefined,
      weeklyRunDaysTarget: 0,
    });
    renderWith(
      <ProgrammeRunSection
        {...props}
        profile={profile}
        runsTarget={0}
        programState={makeProgramState([], { runPlan: undefined })}
      />
    );
    expect(screen.getByText(/Configure your runs/i)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /^Configure plan$/i })
    ).toBeInTheDocument();
  });

  it("no-show prompt renders when the race-day runDay is race_no_show", () => {
    const props = commonProps();
    const profile = makeProfile({ runMode: "race_prep" });
    const programState = makeProgramState(
      [
        makeRunDay({
          date: "2099-04-18",
          templateId: "race",
          type: "race",
          status: "race_no_show",
        }),
      ],
      {
        runPlan: {
          mode: "race_prep",
          raceGoal: { distance: "10k", targetDate: "2099-04-18" },
          totalWeeks: 12,
          currentWeek: 12,
        },
      }
    );
    renderWith(
      <ProgrammeRunSection
        {...props}
        profile={profile}
        programState={programState}
      />
    );
    expect(screen.getByText(/We marked this as no-show/i)).toBeInTheDocument();
    // The race in words, not its stored distance and date key.
    expect(screen.getByText("10K · 18 Apr 2099")).toBeInTheDocument();
    expect(screen.queryByText(/2099-04-18/)).not.toBeInTheDocument();
  });

  /* The banner said "Templates auto-set to easy_30 until recovery ends.":
     an internal template id, on Train, the week after a marathon. The E2E
     marathon journey read it there. */
  it("the recovery banner says what the weeks hold, in words", () => {
    const props = commonProps();
    const profile = makeProfile({ runMode: "race_prep" });
    const programState = makeProgramState([], {
      runPlan: {
        mode: "race_prep",
        raceGoal: {
          distance: "marathon",
          targetDate: localDateString(addLocalDays(new Date(), -1)),
        },
        phase: "recovery",
        recoveryEndDate: localDateString(addLocalDays(new Date(), 27)),
        totalWeeks: 17,
        currentWeek: 16,
      },
    });
    renderWith(
      <ProgrammeRunSection
        {...props}
        profile={profile}
        programState={programState}
      />
    );
    const banner = screen
      .getByText("Recovering · 27 days left")
      .closest("[role='status']")!;
    expect(banner).toHaveTextContent(
      "Easy runs only until then, while your legs recover from the race."
    );
    expect(banner).not.toHaveTextContent(/easy_30|Templates/);
  });

  // Booking the next race ends the recovery's own banner, and the two weeks
  // after a marathon stay easy all the same.
  it("says the weeks after a marathon stay easy once the next race is booked", () => {
    const today = localDateString(new Date());
    renderWith(
      <ProgrammeRunSection
        {...commonProps()}
        profile={makeProfile({ runMode: "race_prep" })}
        programState={makeProgramState([], {
          runPlan: {
            mode: "race_prep",
            raceGoal: {
              distance: "10k",
              targetDate: localDateString(addLocalDays(new Date(), 70)),
            },
            recoveryRace: { distance: "marathon", targetDate: today },
            totalWeeks: 11,
            currentWeek: 0,
          },
        })}
      />
    );
    expect(
      screen
        .getByText("Recovering from your marathon")
        .closest("[role='status']")
    ).toHaveTextContent(
      /Easy runs only until Monday \d+ \w+, while your legs recover, and longer ones from Monday \d+ \w+\. The plan for your next race carries on from there\./
    );
    // The card is a week of recovery, not a week of the next race's build.
    expect(screen.getByText(/^Recovery week/)).toBeInTheDocument();
  });

  // The day after a 50K the hero offered a free run "whenever you like".
  // A lift day asked for rest in the banner and offered a free run above it.
  it.each(["rest", "lift"] as const)(
    "asks for rest, not a free run, on a %s day in the week off after a marathon",
    (type) => {
      const yesterday = localDateString(addLocalDays(new Date(), -1));
      renderWith(
        <ProgrammeRunSection
          {...commonProps()}
          profile={makeProfile({
            runMode: "race_prep",
            weekSchedule: Array.from({ length: 7 }, (_, day) => ({
              day,
              type,
            })),
          } as Partial<UserProfile>)}
          programState={makeProgramState([], {
            runPlan: {
              mode: "race_prep",
              raceGoal: {
                distance: "marathon",
                targetDate: localDateString(addLocalDays(new Date(), 90)),
              },
              recoveryRace: { distance: "50k", targetDate: yesterday },
              totalWeeks: 13,
              currentWeek: 0,
            },
          })}
        />
      );
      expect(
        screen.getByText("Your legs are recovering from the ultra.")
      ).toBeInTheDocument();
      expect(screen.queryByText(/^Head out/)).toBeNull();
    }
  );

  /* Owner, 1 Nov 2026: the plan's counter waits on race week through the
     recovery, so a recovery run's "Why this run" read "A short,
     conversational shakeout for race week." */
  it("explains a recovery run as the recovery's", () => {
    const profile = makeProfile({ runMode: "race_prep" });
    const programState = makeProgramState(
      [
        makeRunDay({
          id: "runday_recovery",
          templateId: "easy_30",
          type: "easy",
          status: "planned",
          date: TODAY_KEY,
          dayIndex: TODAY_DOW,
        }),
      ],
      {
        runPlan: {
          mode: "race_prep",
          raceGoal: {
            distance: "marathon",
            targetDate: localDateString(addLocalDays(new Date(), -3)),
          },
          phase: "recovery",
          recoveryEndDate: localDateString(addLocalDays(new Date(), 25)),
          totalWeeks: 17,
          currentWeek: 16,
        },
      }
    );
    renderWith(
      <ProgrammeRunSection
        {...commonProps()}
        profile={profile}
        programState={programState}
      />
    );
    const why = screen.getByText("Why this run").closest("details")!;
    expect(why).toHaveTextContent(
      "Easy runs only for now, while your legs recover from the race."
    );
    expect(why).not.toHaveTextContent(/race week/);
  });

  it("recovery-complete prompt renders when the recovery window has elapsed", () => {
    const props = commonProps();
    const profile = makeProfile({ runMode: "race_prep" });
    const programState = makeProgramState([], {
      runPlan: {
        mode: "race_prep",
        raceGoal: { distance: "10k", targetDate: "2099-04-18" },
        phase: "recovery",
        recoveryEndDate: "2020-01-01", // long past → recoveryEnded
        totalWeeks: 12,
        currentWeek: 12,
      },
    });
    renderWith(
      <ProgrammeRunSection
        {...props}
        profile={profile}
        programState={programState}
      />
    );
    expect(screen.getByText(/Recovery complete/i)).toBeInTheDocument();
    // RUN-L1: the exit action is labelled for what skipRecoveryEarly actually
    // does post-Run9 (resolveRecoveryExit → freeform) — the old "Switch to
    // structured" label promised a mode the locked two-state model dropped.
    expect(
      screen.queryByRole("button", { name: /Switch to structured/i })
    ).not.toBeInTheDocument();
    // Run24 (3), D7: what comes next is offered, not a stop: a plan with
    // no race date, the next race, or no plan for now (the exit to free
    // running, labelled in the person's words).
    fireEvent.click(screen.getByRole("button", { name: "Choose a plan" }));
    expect(navigateMock).toHaveBeenLastCalledWith(
      "/settings/run-plan?goal=keep_fit"
    );
    fireEvent.click(screen.getByRole("button", { name: "Set next race" }));
    expect(navigateMock).toHaveBeenLastCalledWith("/settings/run-plan", {
      state: { backTo: "/program", backLabel: "Train" },
    });
    fireEvent.click(screen.getByRole("button", { name: "No plan for now" }));
    expect(props.skipRecoveryEarly).toHaveBeenCalledTimes(1);
  });

  it("Run9 (f): contextual slot shows ONLY no-show when no-show + recovery-complete both qualify", () => {
    // Both conditions true at once — the single slot must surface no-show
    // (higher precedence) and suppress recovery-complete. Pre-collapse both
    // banners rendered independently and stacked.
    const props = commonProps();
    const profile = makeProfile({ runMode: "race_prep" });
    const programState = makeProgramState(
      [
        makeRunDay({
          date: "2099-04-18",
          templateId: "race",
          type: "race",
          status: "race_no_show",
        }),
      ],
      {
        runPlan: {
          mode: "race_prep",
          raceGoal: { distance: "10k", targetDate: "2099-04-18" },
          phase: "recovery",
          recoveryEndDate: "2020-01-01",
          totalWeeks: 12,
          currentWeek: 12,
        },
      }
    );
    renderWith(
      <ProgrammeRunSection
        {...props}
        profile={profile}
        programState={programState}
      />
    );
    expect(screen.getByText(/We marked this as no-show/i)).toBeInTheDocument();
    expect(screen.queryByText(/Recovery complete/i)).not.toBeInTheDocument();
  });
});

describe("ProgrammeRunSection — recovery counts local calendar days", () => {
  beforeEach(() => {
    vi.stubEnv("TZ", "Europe/London");
    vi.useFakeTimers({ toFake: ["Date"] });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  function recoveringUntil(recoveryEndDate: string) {
    const raceGoal = {
      distance: "marathon" as const,
      targetDate: localDateString(addLocalDays(new Date(), -1)),
    };
    renderWith(
      <ProgrammeRunSection
        {...commonProps()}
        profile={makeProfile({ runMode: "race_prep", raceGoal })}
        programState={makeProgramState([], {
          runPlan: {
            mode: "race_prep",
            raceGoal,
            phase: "recovery",
            recoveryEndDate,
            totalWeeks: 17,
            currentWeek: 16,
          },
        })}
      />
    );
  }

  it.each([
    ["2026-10-15T00:30:00+01:00", "2026-11-11"], // BST → GMT adds an hour.
    ["2026-10-15T02:00:00+01:00", "2026-11-11"],
    ["2026-03-15T23:30:00+00:00", "2026-04-11"], // GMT → BST removes an hour.
    ["2026-01-15T00:30:00+00:00", "2026-02-11"], // No clock change.
  ])("shows 27 calendar days from %s until %s", (now, end) => {
    vi.setSystemTime(new Date(now));
    recoveringUntil(end);
    expect(screen.getByText("Recovering · 27 days left")).toBeInTheDocument();
  });

  it("updates the count on the next local date while recovery remains active", () => {
    vi.setSystemTime(new Date("2026-10-14T23:59:00+01:00"));
    recoveringUntil("2026-11-10");
    expect(screen.getByText("Recovering · 27 days left")).toBeInTheDocument();
    act(() => {
      vi.setSystemTime(new Date("2026-10-15T00:01:00+01:00"));
      window.dispatchEvent(new Event("focus"));
    });
    expect(screen.getByText("Recovering · 26 days left")).toBeInTheDocument();
  });
});

describe("ProgrammeRunSection — Run9 (l) race-recent did-you-race hero", () => {
  // Pin "now" so a race date 2 days ago resolves to the race-recent window
  // (T+1..T+3). Local midday avoids any timezone date-boundary flips.
  beforeEach(() => {
    navigateMock.mockClear();
    toastMock.mockClear();
    mockClaimMap = new Map();
    try {
      window.localStorage.clear();
    } catch {
      /* jsdom localStorage always present; guard for safety */
    }
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 4, 29, 12, 0, 0)); // 2026-05-29 local midday
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  // race 2 days ago, race-day slot still "planned" (not yet logged, server
  // hasn't flipped no-show). raceGoal is read from programState.runPlan.
  function raceRecentState(entry?: "race" | "own") {
    const profile = makeProfile({
      runMode: "race_prep",
      raceGoal: {
        distance: "10k",
        targetDate: "2026-05-27",
        ...(entry ? { entry } : {}),
      },
    } as Partial<UserProfile>);
    const programState = makeProgramState(
      [
        makeRunDay({
          id: "runday_race",
          date: "2026-05-27",
          templateId: "race",
          type: "race",
          status: "planned",
        }),
      ],
      {
        runPlan: {
          mode: "race_prep",
          raceGoal: { distance: "10k", targetDate: "2026-05-27" },
          totalWeeks: 12,
          currentWeek: 12,
        },
      }
    );
    return { profile, programState };
  }

  it("renders the did-you-race hero and SUPPRESSES the catch-up Start card", () => {
    const { profile, programState } = raceRecentState();
    renderWith(
      <ProgrammeRunSection
        {...commonProps()}
        profile={profile}
        programState={programState}
      />
    );
    expect(screen.getByText(/Did you race\?/i)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /^Log it$/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /I didn’t race/i })
    ).toBeInTheDocument();
    // The elapsed race slot must NOT surface as a "Next · Pending" nag, and
    // the race-elapsed banner is suppressed for this state.
    expect(screen.queryByText(/^Next ·/)).not.toBeInTheDocument();
    expect(screen.queryByText("Your race has passed")).not.toBeInTheDocument();
    // The race in words, and two calendar days after it, at midday, is
    // two days ago (24-hour periods from race day's midnight rounded it
    // to three).
    expect(screen.getByText("10K · 2 days ago")).toBeInTheDocument();
  });

  it("asks after a goal run on your own without calling it a race", () => {
    const { profile, programState } = raceRecentState("own");
    renderWith(
      <ProgrammeRunSection
        {...commonProps()}
        profile={profile}
        programState={programState}
      />
    );
    expect(screen.getByText("Ran your 10K?")).toBeInTheDocument();
    expect(screen.queryByText(/Did you race\?/i)).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "I didn’t run it" })
    ).toBeInTheDocument();
  });

  it("Log it navigates to /run with the race-day scheduledRunId", () => {
    const { profile, programState } = raceRecentState();
    renderWith(
      <ProgrammeRunSection
        {...commonProps()}
        profile={profile}
        programState={programState}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: /^Log it$/i }));
    expect(navigateMock).toHaveBeenCalledWith(
      "/run?scheduledRunId=runday_race"
    );
  });

  it("I didn’t race dismisses the prompt + persists via localStorage (no status write)", () => {
    const { profile, programState } = raceRecentState();
    const props = commonProps();
    const { unmount } = renderWith(
      <ProgrammeRunSection
        {...props}
        profile={profile}
        programState={programState}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: /I didn’t race/i }));
    // Hidden after dismiss; a calm toast confirms; NO skip/complete writer fired
    // (PR-L — the client never writes race_no_show; the server owns the flip).
    expect(screen.queryByText(/Did you race\?/i)).not.toBeInTheDocument();
    expect(toastMock).toHaveBeenCalledTimes(1);
    expect(props.skipRunDay).not.toHaveBeenCalled();
    expect(props.markManualComplete).not.toHaveBeenCalled();
    // Remount → still hidden (localStorage persisted, keyed by race date).
    unmount();
    renderWith(
      <ProgrammeRunSection
        {...props}
        profile={profile}
        programState={programState}
      />
    );
    expect(screen.queryByText(/Did you race\?/i)).not.toBeInTheDocument();
  });

  // ── race-today (T+0) hero body ──────────────────────────────────
  // System time is 2026-05-29 (this describe's beforeEach). Race ON today.
  function raceTodayState(entry?: "race" | "own") {
    const profile = makeProfile({
      runMode: "race_prep",
      raceGoal: {
        distance: "half",
        targetDate: "2026-05-29",
        ...(entry ? { entry } : {}),
      },
    } as Partial<UserProfile>);
    const programState = makeProgramState(
      [
        makeRunDay({
          id: "runday_race_today",
          date: "2026-05-29",
          templateId: "half_race",
          type: "race",
          status: "planned",
        }),
      ],
      {
        runPlan: {
          mode: "race_prep",
          raceGoal: { distance: "half", targetDate: "2026-05-29" },
          totalWeeks: 12,
          currentWeek: 12,
        },
      }
    );
    return { profile, programState };
  }

  it("renders the celebratory race-day hero and SUPPRESSES the generic Next card", () => {
    const { profile, programState } = raceTodayState();
    renderWith(
      <ProgrammeRunSection
        {...commonProps()}
        profile={profile}
        programState={programState}
      />
    );
    expect(screen.getByText(/Race day/i)).toBeInTheDocument();
    expect(screen.getByText("Half Marathon · Today")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Start race/i })
    ).toBeInTheDocument();
    // The race is NOT framed as a generic "Next ·" run.
    expect(screen.queryByText(/^Next ·/)).not.toBeInTheDocument();
  });

  it("names the day for the distance when the goal is run on your own", () => {
    // Run9 STATUS 2026-11-01: no race was entered, so no "Race day".
    const { profile, programState } = raceTodayState("own");
    renderWith(
      <ProgrammeRunSection
        {...commonProps()}
        profile={profile}
        programState={programState}
      />
    );
    expect(screen.getByText("Your half marathon")).toBeInTheDocument();
    expect(screen.queryByText("Race day")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Start your half marathon" })
    ).toBeInTheDocument();
  });

  it("says to rest once the race is recorded, and starts no other run", () => {
    const { profile, programState } = raceTodayState();
    mockClaimMap.set("runday_race_today", {
      claimedSavedRunId: "saved-race",
      manualCompleted: false,
      legacyCompleted: false,
    });
    renderWith(
      <ProgrammeRunSection
        {...commonProps()}
        profile={profile}
        programState={programState}
      />
    );
    expect(
      screen.getByText("Rest now and let your legs recover.")
    ).toBeInTheDocument();
    expect(
      screen.queryByText("Add another whenever you like.")
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Start free run/ })
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "View this run" }));
    expect(navigateMock).toHaveBeenCalledWith("/run/saved-race");
  });

  it("offers no run on a race marked done by hand, which has none to open", () => {
    const { profile, programState } = raceTodayState();
    mockClaimMap.set("runday_race_today", {
      manualCompleted: true,
      legacyCompleted: false,
    });
    renderWith(
      <ProgrammeRunSection
        {...commonProps()}
        profile={profile}
        programState={programState}
      />
    );
    expect(
      screen.getByText("Rest now and let your legs recover.")
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Start free run|View this run/ })
    ).not.toBeInTheDocument();
  });

  it("Start race navigates to /run with the race-day scheduledRunId", () => {
    const { profile, programState } = raceTodayState();
    renderWith(
      <ProgrammeRunSection
        {...commonProps()}
        profile={profile}
        programState={programState}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: /Start race/i }));
    expect(navigateMock).toHaveBeenCalledWith(
      "/run?scheduledRunId=runday_race_today"
    );
  });
});

// Reset the useRunningStats mock between tests so the freeform-hero
// cases see fresh fixture data each time.
function beforeEachReset() {
  beforeEach(() => {
    mockRecentRuns = [];
    mockWeeklyData = [];
    mockRunsLoading = false;
    mockClaimMap = new Map();
  });
}

// beforeEach is imported at the top of the file (used by both
// the PR-B chip suite and the freeform-hero reset helper).

describe("ProgrammeRunSection — Run9 phase-3 fell-behind realign slot", () => {
  function fellBehindState() {
    return makeProgramState([makeRunDay()], {
      pendingFellBehindPrompt: {
        // The week the check graded: the one just ended (D3).
        weekKey: localWeekKey(addLocalDays(new Date(), -7)),
        completedRatio: 0.25,
        realRunCount: 1,
        weeklyTarget: 4,
      },
    });
  }

  it("renders the Realign banner when pendingFellBehindPrompt is set", () => {
    renderSection(commonProps(), fellBehindState());
    expect(
      screen.getByRole("button", { name: /Realign my plan/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /My race moved/i })
    ).toBeInTheDocument();
  });

  it("D3: draws nothing for a flag three weeks old", () => {
    const old = fellBehindState();
    old.pendingFellBehindPrompt!.weekKey = localWeekKey(
      addLocalDays(new Date(), -21)
    );
    renderSection(commonProps(), old);
    expect(
      screen.queryByText("Last week didn’t go to plan")
    ).not.toBeInTheDocument();
  });

  it("clicking Realign calls realignRacePlan", async () => {
    const props = commonProps();
    renderSection(props, fellBehindState());
    fireEvent.click(screen.getByRole("button", { name: /Realign my plan/i }));
    await waitFor(() => expect(props.realignRacePlan).toHaveBeenCalled());
  });

  /** Taps Realign and waits until the section has acted on the answer. */
  async function realignWith(outcome: RealignOutcome) {
    toastSuccessMock.mockClear();
    let answer: Promise<RealignOutcome> | undefined;
    const props = {
      ...commonProps(),
      realignRacePlan: vi.fn(() => (answer = Promise.resolve(outcome))),
    };
    renderSection(props, fellBehindState());
    fireEvent.click(screen.getByRole("button", { name: /Realign my plan/i }));
    await waitFor(() => expect(props.realignRacePlan).toHaveBeenCalled());
    await act(async () => {
      await answer;
    });
  }

  it("a realign that lands says what it built", async () => {
    await realignWith({
      status: "applied",
      timing: "compressible",
      weeksLeft: 4,
    });
    expect(toastSuccessMock).toHaveBeenCalledTimes(1);
  });

  it("a refused realign is not announced as a realigned plan", async () => {
    // It used to come back as "healthy, 0 weeks" and toast a realigned
    // plan. The writer says why it refused; the section says nothing more.
    await realignWith({
      status: "declined",
      reason: "Your race date has passed.",
    });
    expect(toastSuccessMock).not.toHaveBeenCalled();
  });

  it("does NOT render the Realign banner without the flag", () => {
    renderSection(commonProps(), makeProgramState([makeRunDay()]));
    expect(
      screen.queryByRole("button", { name: /Realign my plan/i })
    ).not.toBeInTheDocument();
  });
});

// #975: the one-time "Set a race goal" entry for freeform runners (the
// onboarding skip path lands here on the freeform substrate). Routes to the
// Race Goal Planner on /settings/training; dismissible via localStorage.
describe("ProgrammeRunSection — #975 Set a race goal entry", () => {
  beforeEach(() => {
    mockRecentRuns = [];
    mockWeeklyData = [];
    mockRunsLoading = false;
    mockClaimMap = new Map();
    if (typeof window !== "undefined") window.localStorage.clear();
  });

  function freeformProps() {
    const props = commonProps();
    const profile = makeProfile({ runMode: "freeform", raceGoal: undefined });
    return { props, profile };
  }

  it("renders the entry for a freeform user and deep-links to /settings/run-plan", () => {
    const { props, profile } = freeformProps();
    renderWith(
      <ProgrammeRunSection
        {...props}
        profile={profile}
        runsTarget={0}
        programState={makeProgramState([], { runPlan: undefined })}
      />
    );
    fireEvent.click(screen.getByText(/Set a race goal/i));
    expect(navigateMock).toHaveBeenCalledWith("/settings/run-plan", {
      state: { backTo: "/program", backLabel: "Train" },
    });
  });

  it("is dismissible and stays hidden after remount (localStorage persisted)", () => {
    const { props, profile } = freeformProps();
    const { unmount } = renderWith(
      <ProgrammeRunSection
        {...props}
        profile={profile}
        runsTarget={0}
        programState={makeProgramState([], { runPlan: undefined })}
      />
    );
    expect(screen.getByText(/Set a race goal/i)).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: /Dismiss set a race goal/i })
    );
    expect(screen.queryByText(/Set a race goal/i)).not.toBeInTheDocument();
    unmount();
    renderWith(
      <ProgrammeRunSection
        {...props}
        profile={profile}
        runsTarget={0}
        programState={makeProgramState([], { runPlan: undefined })}
      />
    );
    expect(screen.queryByText(/Set a race goal/i)).not.toBeInTheDocument();
  });

  it("offers a plan with no race date once the race goal is dismissed (Run24 (3)), one at a time", () => {
    const { props, profile } = freeformProps();
    renderWith(
      <ProgrammeRunSection
        {...props}
        profile={profile}
        runsTarget={0}
        programState={makeProgramState([], { runPlan: undefined })}
      />
    );
    // The race goal leads for someone with no race; the other waits.
    expect(screen.getByText(/Set a race goal/i)).toBeInTheDocument();
    expect(
      screen.queryByText("Keep your running going")
    ).not.toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: /Dismiss set a race goal/i })
    );
    fireEvent.click(screen.getByText("Keep your running going"));
    expect(navigateMock).toHaveBeenCalledWith(
      "/settings/run-plan?goal=keep_fit"
    );
    fireEvent.click(
      screen.getByRole("button", {
        name: "Dismiss the plan with no race date",
      })
    );
    expect(
      screen.queryByText("Keep your running going")
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/Set a race goal/i)).not.toBeInTheDocument();
  });

  it("leads with the plan with no race date for a runner with a weekly goal of their own", () => {
    const props = commonProps();
    const profile = makeProfile({
      runMode: "freeform",
      raceGoal: undefined,
      nonRaceGoal: { kind: "runs", target: 3 },
    });
    renderWith(
      <ProgrammeRunSection
        {...props}
        profile={profile}
        runsTarget={0}
        programState={makeProgramState([], { runPlan: undefined })}
      />
    );
    expect(screen.getByText("Keep your running going")).toBeInTheDocument();
    expect(screen.queryByText(/Set a race goal/i)).not.toBeInTheDocument();
  });

  it("draws a plan with no race date as a plan: its week, not the free running offers", () => {
    const props = commonProps();
    const profile = makeProfile({ runMode: "freeform", raceGoal: undefined });
    renderWith(
      <ProgrammeRunSection
        {...props}
        profile={profile}
        runsTarget={4}
        programState={makeProgramState([makeRunDay()], {
          runPlan: {
            mode: "rolling",
            rollingGoal: "keep_fit",
            currentWeek: 2,
          },
        })}
      />
    );
    expect(screen.queryByText(/Set a race goal/i)).not.toBeInTheDocument();
    expect(
      screen.queryByText("Keep your running going")
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("tablist", { name: "Run week" })
    ).toBeInTheDocument();
    // Its card, where a race plan has its own, with the weeks ahead.
    const card = screen.getByRole("region", { name: "Run plan" });
    expect(card).toHaveTextContent("Ongoing plan");
    expect(
      within(card).getByRole("heading", { name: "Keep fit" })
    ).toBeInTheDocument();
    expect(within(card).getByText("The weeks ahead")).toBeInTheDocument();
    // No race plan's card, and the footer's Edit run plan stays the way in.
    expect(
      screen.queryByRole("region", { name: "Race plan" })
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Edit run plan/ })
    ).toBeInTheDocument();
  });

  it("does NOT render for a race_prep user (freeform block hidden)", () => {
    const props = commonProps();
    const profile = makeProfile({ runMode: "race_prep" });
    renderWith(
      <ProgrammeRunSection
        {...props}
        profile={profile}
        programState={makeProgramState([makeRunDay()], {
          runPlan: {
            mode: "race_prep",
            raceGoal: { distance: "10k", targetDate: "2099-01-01" },
            totalWeeks: 12,
            currentWeek: 0,
          },
        })}
      />
    );
    expect(screen.queryByText(/Set a race goal/i)).not.toBeInTheDocument();
  });
});

describe("ProgrammeRunSection — below-floor race plans describe themselves honestly", () => {
  /* `belowFloor` is computed by planBuilder, carried through
     runProgrammeViewModel, and handled by RaceCockpitCard with its own copy.
     Only the last hop was missing — the section never passed the prop — so
     the card fell through to the `compressed` branch, which promises
     "interval work trimmed and the long-run progression shortened". A
     below-floor plan has neither: it is easy running in every non-race week.
     The view model's own comment describes this failure, in the past tense,
     while it was still live.

     RaceCockpitCard.test.tsx covers the copy thoroughly — by passing
     `belowFloor` directly. That is the same shape as the route planner's
     `initialCenter`: a component verified in a configuration production
     never produced. So this asserts through the SECTION, where the wiring
     is, rather than through the card. */

  /** A marathon three weeks out cannot fit a taper-safe build — the
   *  below-floor case the view model cites from measurement. The flag is
   *  PERSISTED on runPlan by the planner rather than re-derived here, so the
   *  fixture sets it the way a real below-floor plan is stored. */
  function threeWeeksOut(): string {
    const d = new Date();
    d.setDate(d.getDate() + 21);
    return localDateString(d);
  }

  it("says mostly-easy, not 'long-run progression shortened'", () => {
    const targetDate = threeWeeksOut();
    const programState = makeProgramState([makeRunDay()], {
      runPlan: {
        mode: "race_prep",
        raceGoal: { distance: "marathon", targetDate },
        totalWeeks: 3,
        currentWeek: 0,
        compressed: true,
        belowFloor: true,
      },
    });
    renderSection(raceProps("marathon", targetDate), programState);

    const body = document.body.textContent ?? "";
    expect(body).toMatch(/mostly-easy plan/i);
    // The compressed copy must NOT also appear. It says "interval work is
    // trimmed and the long-run build is packed into fewer weeks" — a
    // below-floor plan has no intervals to trim and no long-run build, so
    // that sentence describes training this plan does not contain.
    expect(body).not.toMatch(/compressed plan/i);
  });

  it("still uses the compressed copy for a compressed-but-above-floor plan", () => {
    /* The control. Passing `belowFloor` as a constant `true` would satisfy
       the assertion above while breaking every other race plan's copy. A
       10K twelve weeks out is a full build: neither branch should fire. */
    const programState = makeProgramState([makeRunDay()], {
      runPlan: {
        mode: "race_prep",
        raceGoal: { distance: "10k", targetDate: "2099-07-16" },
        totalWeeks: 12,
        currentWeek: 0,
        compressed: true,
      },
    });
    renderSection(raceProps("10k", "2099-07-16"), programState);

    const body = document.body.textContent ?? "";
    expect(body).not.toMatch(/mostly-easy plan/i);
    // And the compressed plan still gets ITS explanation — passing
    // `belowFloor` as a constant true would silence this one.
    expect(body).toMatch(/compressed plan/i);
  });
});

describe("ProgrammeRunSection — the selector is a CALENDAR week", () => {
  /* It windowed today + 6 days while Home's near-identical strip showed the
     calendar week, so the same control had two meanings with nothing on
     screen to separate them. A race block is also structured in weeks
     ("Week 1/26"), and a window that does not begin on the week's first day
     spans two of them by construction.

     Nothing pinned the old shape — the whole suite passed unchanged after
     the switch — so these are the first assertions about the window itself.
     The clock is pinned to a FRIDAY: on the week's FIRST day the two windows
     agree, and a test that cannot tell them apart proves nothing. That day
     is now Monday (`WEEK_STARTS_ON = 1`), and Friday is neither. */
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 8, 11, 12, 0, 0)); // Fri 2026-09-11
  });
  afterEach(() => vi.useRealTimers());

  /** The date each cell announces, in render order. */
  const cellDates = () =>
    screen
      .getAllByRole("tab")
      .map((el) => (el.getAttribute("aria-label") ?? "").split(",")[0].trim());

  it("runs Monday to Sunday, with today in its own weekday slot", () => {
    renderSection(commonProps(), makeProgramState([]));
    // Mon 7 → Sun 13. Today is the 11th: present, and at index 4 rather
    // than index 0, which is exactly what a rolling window cannot do.
    expect(cellDates()).toEqual(["7", "8", "9", "10", "11", "12", "13"]);
    expect(
      screen.getByRole("tab", { name: /^11, today$/ })
    ).toBeInTheDocument();
  });

  it("shows the days already behind you this week", () => {
    /* The reason the calendar week is worth the change: banked days are
       visible. A today-first window shows only what is still owed. */
    renderSection(commonProps(), makeProgramState([]));
    for (const past of ["7", "8", "9", "10"]) {
      expect(screen.getByRole("tab", { name: past })).toBeInTheDocument();
    }
  });

  it("selects TODAY by default, not the start of the week", () => {
    renderSection(commonProps(), makeProgramState([]));
    expect(screen.getByRole("tab", { name: /^11, today$/ })).toHaveAttribute(
      "aria-selected",
      "true"
    );
    // The 7th is the week's first cell — Monday — and must NOT be selected.
    expect(screen.getByRole("tab", { name: "7" })).toHaveAttribute(
      "aria-selected",
      "false"
    );
  });

  /* A lift day or a rest day opened on today's empty card while the week's
     next run sat a tap away. The tab opens on that run, as the Lift tab
     opens on its next session, and the strip still rings today. */
  it("opens on the week's next run when today has none, today still marked", () => {
    renderSection(
      commonProps(),
      makeProgramState([
        makeRunDay({
          id: "runday_sat",
          date: "2026-09-12",
          weekKey: "2026-09-07",
          dayIndex: 6,
          status: "planned",
        }),
      ])
    );
    // The circle shows the 12th, so the name leads with it (WCAG 2.5.3).
    expect(screen.getByRole("tab", { name: "12, Easy 30" })).toHaveAttribute(
      "aria-selected",
      "true"
    );
    expect(screen.getByRole("tab", { name: /^11, today$/ })).toHaveAttribute(
      "aria-selected",
      "false"
    );
    expect(
      screen.getByRole("region", { name: "Up next: Easy 30" })
    ).toBeInTheDocument();
    const viewBtn = screen.getByRole("button", { name: "View run" });
    expect(viewBtn).toBeInTheDocument();
    expect(viewBtn.querySelector("svg.lucide-arrow-right")).not.toBeNull();
    expect(viewBtn.querySelector("svg.lucide-play")).toBeNull();
  });

  it("falls back to today when ?rday points outside the week", () => {
    /* The fallback was `runWindow[0]`, which meant "today" only while the
       window began on today. On a calendar week index 0 is MONDAY, so a
       stale link would have quietly answered with the start of the week. */
    render(
      <MemoryRouter initialEntries={["/program?tab=run&rday=2026-01-01"]}>
        <ProgrammeRunSection
          {...commonProps()}
          programState={makeProgramState([])}
        />
      </MemoryRouter>
    );
    expect(screen.getByRole("tab", { name: /^11, today$/ })).toHaveAttribute(
      "aria-selected",
      "true"
    );
  });
});

describe("ProgrammeRunSection — the run card's one short meta line", () => {
  /* The card's meta read "Base · week 1 of 10 · 30 min" over "Z2 · Easy ·
     112–130 bpm", clipped at 320 px. It is the dose, the pace when there
     is one, and the heart rate: "30 min · 120–158 bpm". The
     effort's name ("Easy", Run21 (1)) is the feel line's first word just
     above it, and the day's sheet keeps "Easy · 120–158 bpm". */
  it("gives the heart rate, without the effort's name or the type", () => {
    const today = new Date();
    renderWith(
      <ProgrammeRunSection
        {...commonProps()}
        profile={makeProfile({ maxHeartRate: 200 })}
        programState={makeProgramState([
          makeRunDay({
            id: "runday_today",
            dayIndex: today.getDay(),
            date: localDateString(today),
            weekKey: localWeekKey(today),
            templateId: "easy_30",
          }),
        ])}
      />
    );
    const meta = Array.from(document.querySelectorAll("p"))
      .map((el) => el.textContent ?? "")
      .find((text) => /^Due today · 30 min\b/.test(text));
    expect(meta).toBe("Due today · 30 min · 120–158 bpm");
  });
});

describe("ProgrammeRunSection — the week strip names each run (Run21 (2))", () => {
  it("says which session a day holds, strides included, not its minutes", () => {
    const today = new Date();
    renderWith(
      <ProgrammeRunSection
        {...commonProps()}
        programState={makeProgramState([
          makeRunDay({
            id: "runday_today",
            dayIndex: today.getDay(),
            date: localDateString(today),
            weekKey: localWeekKey(today),
            templateId: "easy_30_strides",
          }),
        ])}
      />
    );
    const strip = screen.getByRole("tablist", { name: "Run week" });
    expect(
      within(strip).getByRole("tab", {
        name: `${today.getDate()}, Easy 30 + strides, today`,
      })
    ).toBeInTheDocument();
    expect(within(strip).queryByText("30m")).not.toBeInTheDocument();
  });
});

describe("ProgrammeRunSection — a race plan's weeks ahead (R23)", () => {
  /* The outline sits on the race plan's card, which a free runner never
     has (Run9). Asserted through the SECTION, where the wiring is: the
     card's `belowFloor` once stopped a hop short of it (above). */
  const monday = localWeekKey(new Date());
  const raceDate = localDateString(
    addLocalDays(parseLocalDate(monday), 6 * 7 + 6)
  );

  function raceSection(recentLayoff: "none" | "detrained" = "none") {
    const profile = makeProfile({
      raceGoal: { distance: "10k", targetDate: raceDate },
      weekSchedule: generateSchedule(3, 4),
    } as Partial<UserProfile>);
    const programState = makeProgramState(
      [makeRunDay({ date: monday, weekKey: monday, dayIndex: 1 })],
      {
        runPlan: {
          mode: "race_prep",
          raceGoal: { distance: "10k", targetDate: raceDate },
          totalWeeks: 7,
          currentWeek: 0,
        },
      }
    );
    renderSection({ ...commonProps(), profile, recentLayoff }, programState);
    return screen.getByRole("region", { name: "Race plan" });
  }

  async function openWeeksAhead(card: HTMLElement) {
    fireEvent.click(within(card).getByText("The weeks ahead"));
    return within(
      await within(card).findByRole("list", {
        name: "The weeks ahead",
      })
    ).getAllByRole("listitem");
  }

  it("offers them on the race plan's card, a row a week to the race", async () => {
    const rows = await openWeeksAhead(raceSection());
    expect(rows).toHaveLength(6);
    expect(rows[0]).toHaveTextContent(
      `Week of ${formatDayMonth(addLocalDays(parseLocalDate(monday), 7))}`
    );
    expect(rows.at(-1)).toHaveTextContent("10K Race");
    expect(
      rows.some((row) => /Tempo|Intervals/.test(row.textContent ?? ""))
    ).toBe(true);
  });

  it("builds them with today's layoff reading, as the rollover would", async () => {
    // A returning runner's plan holds no quality sessions (Run15), and the
    // outline says so rather than promising the ones it holds back.
    const rows = await openWeeksAhead(raceSection("detrained"));
    expect(rows).toHaveLength(6);
    expect(
      rows.some((row) => /Tempo|Intervals|Speed/.test(row.textContent ?? ""))
    ).toBe(false);
  });

  it("are not there for a free runner", () => {
    renderWith(
      <ProgrammeRunSection
        {...commonProps()}
        profile={makeProfile({ runMode: "freeform", raceGoal: undefined })}
        runsTarget={0}
        programState={makeProgramState([], { runPlan: undefined })}
      />
    );
    expect(screen.getByText(/Start a run/i)).toBeInTheDocument();
    expect(screen.queryByText("The weeks ahead")).not.toBeInTheDocument();
  });
});

describe("ProgrammeRunSection — one run is up next", () => {
  /* Monday 19 October, with runs on Tuesday, Wednesday and Saturday. Every
     run after tomorrow said "Up next", so Wednesday's and Saturday's both
     claimed it while Tuesday's came first. */
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 9, 19, 12, 0, 0));
  });
  afterEach(() => vi.useRealTimers());

  const week = (tuesday: ScheduledRunDay["status"] = "planned") =>
    makeProgramState([
      makeRunDay({
        id: "runday_tue",
        date: "2026-10-20",
        weekKey: "2026-10-19",
        dayIndex: 2,
        templateId: "easy_30",
        status: tuesday,
      }),
      makeRunDay({
        id: "runday_wed",
        date: "2026-10-21",
        weekKey: "2026-10-19",
        dayIndex: 3,
        templateId: "easy_30_strides",
      }),
      makeRunDay({
        id: "runday_sat",
        date: "2026-10-24",
        weekKey: "2026-10-19",
        dayIndex: 6,
        templateId: "long_15k",
        type: "long",
      }),
    ]);

  /* A day's tab is named by the date its circle shows, then its run
     (WCAG 2.5.3), so the run is found after the number. */
  const open = (run: string) =>
    fireEvent.click(
      within(screen.getByRole("tablist", { name: "Run week" })).getByRole(
        "tab",
        {
          name: new RegExp(
            `^\\d+, ${run.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(, |$)`
          ),
        }
      )
    );

  /* Monday holds no run, so Tuesday's is the one up next, and the tab
     opens on it: tomorrow's run says "Up next" as the Lift tab's next
     session does, where it said "Tomorrow". */
  it("calls the runs after the next one upcoming", () => {
    renderSection(commonProps(), week());
    expect(
      screen.getByRole("region", { name: "Up next: Easy 30" })
    ).toBeVisible();
    open("Easy 30");
    expect(screen.getByRole("region", { name: /^Up next: / })).toBeVisible();
    open("Easy 30 + strides");
    expect(screen.getByRole("region", { name: /^Upcoming: / })).toBeVisible();
    open("Long 15K");
    expect(screen.getByRole("region", { name: /^Upcoming: / })).toBeVisible();
  });

  it("moves Up next on when the run before is skipped", () => {
    renderSection(commonProps(), week("skipped"));
    open("Easy 30 + strides");
    expect(screen.getByRole("region", { name: /^Up next: / })).toBeVisible();
    open("Long 15K");
    expect(screen.getByRole("region", { name: /^Upcoming: / })).toBeVisible();
  });
});

/* Run9's starter goal on Train: its own card where a race plan has one,
   the week in weeks of nine, and the Done with the next goal offered once.
   The week is the clock's, as the rollover keeps it. */
describe("ProgrammeRunSection — the starter goal (Run9)", () => {
  const thisWeek = localWeekKey(new Date());
  const dayOfThisWeek = (n: number) =>
    localDateString(addLocalDays(parseLocalDate(thisWeek), n));
  const starterProfile = (overrides: Partial<UserProfile> = {}) =>
    makeProfile({
      runMode: "starter",
      raceGoal: null,
      starterGoal: { startedOn: "2026-01-05" },
      ...overrides,
    } as Partial<UserProfile>);
  const starterState = (stage: number) =>
    makeProgramState(
      [
        makeRunDay({
          id: `runday_${thisWeek}_2_run_walk_${stage}`,
          templateId: `run_walk_${Math.min(stage, 6)}`,
          date: dayOfThisWeek(1),
          weekKey: thisWeek,
        }),
      ],
      { runPlan: { mode: "starter", stage, stageWeekKey: thisWeek } }
    );
  const runOn = (day: string) => ({
    id: `run-${day}`,
    distance: 3000,
    duration: 1800,
    avgPace: 600,
    elevationGain: 0,
    calories: 200,
    activityType: "easy",
    completedAt: new Date(parseLocalDate(day).getTime() + 12 * 3600 * 1000),
    day,
    templateId: "run_nonstop_30",
    ranAll: "all",
  });

  beforeEach(() => {
    localStorage.clear();
  });

  it("shows the goal's week, with none of a race plan's card", () => {
    renderSection(
      { ...commonProps(), profile: starterProfile() },
      starterState(2)
    );
    expect(
      screen.getByText("Stage 2 of 9 · 8 stages to go")
    ).toBeInTheDocument();
    // Adjust this week is on every plan's card since D2: something can hurt
    // on a first run plan too.
    expect(
      screen.getByRole("button", { name: "Adjust this week" })
    ).toBeInTheDocument();
    expect(screen.queryByText(/Race day/i)).not.toBeInTheDocument();
    expect(screen.queryByText("Done")).not.toBeInTheDocument();
  });

  it("says Done, with a 5K offered, once the last week's runs are saved", () => {
    mockRecentRuns = [runOn(dayOfThisWeek(0)), runOn(dayOfThisWeek(2))];
    renderSection(
      { ...commonProps(), profile: starterProfile() },
      starterState(9)
    );
    expect(screen.getByText("Done")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Train for a 5K" })
    ).toBeInTheDocument();
    expect(screen.getByText("You’ve done it.")).toBeInTheDocument();
  });

  it("offers the week again after two hard runs or one stopped early (E2)", async () => {
    vi.useFakeTimers({ toFake: ["Date"], shouldAdvanceTime: true });
    vi.setSystemTime(
      parseLocalDate(dayOfThisWeek(4)).getTime() + 12 * 3600 * 1000
    );
    const hard = (n: number) => ({
      ...runOn(dayOfThisWeek(n)),
      templateId: "run_walk_2",
      relativeEffort: "harder",
    });
    const props = { ...commonProps(), profile: starterProfile() };
    mockRecentRuns = [hard(0), hard(2)] as never;
    const { unmount } = renderSection(props, starterState(2));
    const offer = { name: /Repeat this week\?/ };
    fireEvent.click(screen.getByRole("button", offer));
    fireEvent.click(
      await screen.findByRole("button", { name: "Repeat this week" })
    );
    await waitFor(() => expect(props.repeatRunWeek).toHaveBeenCalledWith(true));
    unmount();
    // Closed, the goal's own card keeps it.
    const closed = renderSection(props, starterState(2));
    fireEvent.click(screen.getByRole("button", offer));
    fireEvent.click(
      await screen.findByRole("button", { name: "Not this week" })
    );
    await waitFor(() =>
      expect(screen.queryByText("Repeat this week?")).toBeNull()
    );
    expect(
      await screen.findByRole("button", { name: "Repeat this week" })
    ).toBeInTheDocument();
    closed.unmount();
    // Asked for: said, with the way back, and not offered again.
    const asked = starterState(2);
    asked.runPlan!.repeatWeek = thisWeek;
    localStorage.clear();
    const said = renderSection(props, asked);
    expect(
      screen.getByText("Next week is this stage again.")
    ).toBeInTheDocument();
    expect(screen.queryByText("Repeat this week?")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Move on instead" }));
    await waitFor(() =>
      expect(props.repeatRunWeek).toHaveBeenLastCalledWith(false)
    );
    said.unmount();
    mockRecentRuns = [{ ...runOn(dayOfThisWeek(1)), ranAll: "short" }] as never;
    renderSection(props, starterState(2));
    fireEvent.click(screen.getByRole("button", offer));
    expect(
      await screen.findByText(/You stopped a run early this week/)
    ).toBeInTheDocument();
    vi.useRealTimers();
  });

  it("still says Done once the rollover has finished the goal", () => {
    renderSection(
      {
        ...commonProps(),
        profile: starterProfile({
          runMode: "freeform",
          starterGoal: { startedOn: "2026-01-05", finishedOn: "2026-03-12" },
        }),
      },
      makeProgramState([], { runPlan: undefined })
    );
    expect(screen.getByText("Done")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    expect(screen.queryByText("Done")).not.toBeInTheDocument();
  });

  it("holds back the race prompt while Done offers the next goal", () => {
    renderSection(
      {
        ...commonProps(),
        profile: starterProfile({
          runMode: "freeform",
          starterGoal: { startedOn: "2026-01-05", finishedOn: "2026-03-12" },
        }),
      },
      makeProgramState([], { runPlan: undefined })
    );
    expect(screen.getByText("Done")).toBeInTheDocument();
    expect(screen.queryByText(/Set a race goal/i)).not.toBeInTheDocument();
    // Answered, the race prompt is back, the free runner's way to a race.
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    expect(screen.getByText(/Set a race goal/i)).toBeInTheDocument();
  });
});

/* Run9: Train offers the 30-minute goal to a free runner who said they are
   new to running and has not had it; dismissed once. */
describe("ProgrammeRunSection — the 30-minute goal offered", () => {
  const freeNewRunner = (overrides: Partial<UserProfile> = {}) =>
    makeProfile({
      runMode: "freeform",
      raceGoal: null,
      runFrequency: "new",
      ...overrides,
    } as Partial<UserProfile>);
  const offer = () =>
    screen.queryByRole("button", { name: /Run 30 minutes without stopping/ });

  beforeEach(() => {
    localStorage.clear();
    navigateMock.mockClear();
  });

  it("opens Run plan on the goal", () => {
    renderSection(
      { ...commonProps(), profile: freeNewRunner() },
      makeProgramState([], { runPlan: undefined })
    );
    fireEvent.click(offer()!);
    expect(navigateMock).toHaveBeenCalledWith(
      "/settings/run-plan?goal=starter"
    );
  });

  it("goes once dismissed, and is not made to someone who has had the goal", () => {
    const { unmount } = renderSection(
      { ...commonProps(), profile: freeNewRunner() },
      makeProgramState([], { runPlan: undefined })
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Dismiss the 30-minute goal" })
    );
    expect(offer()).not.toBeInTheDocument();
    unmount();
    localStorage.clear();
    renderSection(
      {
        ...commonProps(),
        profile: freeNewRunner({
          starterGoal: {
            startedOn: "2026-01-05",
            endedOn: "2026-02-02",
            stage: 3,
          },
        }),
      },
      makeProgramState([], { runPlan: undefined })
    );
    expect(offer()).not.toBeInTheDocument();
  });

  it("is not made to someone who already runs", () => {
    renderSection(
      { ...commonProps(), profile: freeNewRunner({ runFrequency: "regular" }) },
      makeProgramState([], { runPlan: undefined })
    );
    expect(offer()).not.toBeInTheDocument();
  });

  it("shows alone, and a plan with no race date follows it once dismissed", () => {
    renderSection(
      { ...commonProps(), profile: freeNewRunner() },
      makeProgramState([], { runPlan: undefined })
    );
    expect(offer()).toBeInTheDocument();
    expect(screen.queryByText(/Set a race goal/i)).not.toBeInTheDocument();
    expect(
      screen.queryByText("Keep your running going")
    ).not.toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Dismiss the 30-minute goal" })
    );
    // New to running: building up comes before a race date.
    expect(screen.getByText("Keep your running going")).toBeInTheDocument();
    expect(screen.queryByText(/Set a race goal/i)).not.toBeInTheDocument();
  });
});

describe("ProgrammeRunSection — the lighter-week offer (Q11)", () => {
  /* One lighter-week decision for both sports: Train hands the Run tab
     the same offer the Lift tab draws, so a runner meets it where they
     plan their runs. It leads the week's notices, before the race's own. */
  beforeEach(() => {
    window.localStorage.clear();
  });

  const OFFER = (
    <section aria-label="Lighter week suggested">
      You ran 30% more than your usual week.
    </section>
  );

  it("draws the offer it is handed, ahead of the race's banners", () => {
    const profile = makeProfile({
      runMode: "race_prep",
      raceGoal: { distance: "5k", targetDate: "2020-01-01" },
    } as Partial<UserProfile>);
    const programState = makeProgramState([], {
      runPlan: {
        mode: "race_prep",
        raceGoal: { distance: "5k", targetDate: "2020-01-01" },
        totalWeeks: 12,
        currentWeek: 12,
      },
    });
    renderWith(
      <ProgrammeRunSection
        {...commonProps()}
        profile={profile}
        programState={programState}
        lighterWeekNotice={OFFER}
      />
    );
    const offer = screen.getByRole("region", {
      name: "Lighter week suggested",
    });
    const elapsed = screen.getByText("Your race has passed");
    expect(
      offer.compareDocumentPosition(elapsed) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it("draws it for a freeform runner too", () => {
    renderSection(
      { ...commonProps(), lighterWeekNotice: OFFER } as ReturnType<
        typeof commonProps
      >,
      makeProgramState([makeRunDay({ status: "planned" })])
    );
    expect(
      screen.getByRole("region", { name: "Lighter week suggested" })
    ).toBeInTheDocument();
  });

  it("draws nothing in its place without one", () => {
    renderSection(
      commonProps(),
      makeProgramState([makeRunDay({ status: "planned" })])
    );
    expect(
      screen.queryByRole("region", { name: "Lighter week suggested" })
    ).toBeNull();
  });
});

/* Eng1 call 17 (owner, 28 November 2026): the ease-week nudge shows on
   every plan with runs. It showed only on race plans, from before plans
   without a race date existed, so a rolling plan's runner who rated two
   runs harder than expected was offered nothing. */
describe("the ease-week nudge on every plan with runs (Eng1 call 17)", () => {
  const today = localDateString();
  const weekKey = localWeekKey(parseLocalDate(today));
  const harder = (id: string, daysAgo: number) => ({
    id,
    distance: 6000,
    duration: 2100,
    avgPace: 350,
    elevationGain: 0,
    calories: 0,
    activityType: "easy",
    relativeEffort: "harder",
    completedAt: addLocalDays(parseLocalDate(today), -daysAgo),
  });
  const weekOf = (templateId: string, type: ScheduledRunDay["type"]) =>
    makeRunDay({
      id: `runday_${today}_x_${templateId}`,
      templateId,
      type,
      date: today,
      weekKey,
    });

  it("offers a plan with no race date an easier week, the long run kept", async () => {
    window.localStorage.clear();
    mockRecentRuns = [harder("a", 1), harder("b", 3)] as never;
    const props = commonProps();
    const profile = makeProfile({ runMode: "freeform", raceGoal: undefined });
    renderWith(
      <ProgrammeRunSection
        {...props}
        profile={profile}
        runsTarget={3}
        programState={makeProgramState([weekOf("long_12k", "long")], {
          runPlan: {
            mode: "rolling",
            rollingGoal: "build_10k",
            currentWeek: 4,
            blockInputs: {
              startingPoint: null,
              runsPaceSPerKm: null,
              heldLongKm: 12,
            },
          },
        })}
      />
    );
    expect(screen.getByText("Take this week easier?")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Take this week easier?"));
    fireEvent.click(
      await screen.findByRole("button", { name: "Review easier week" })
    );
    expect(await screen.findByText("Long 10K")).toBeInTheDocument();
    expect(screen.queryByText(/Your race date stays put/)).toBeNull();
  });

  it("stays quiet for free running, which has no plan to ease", () => {
    window.localStorage.clear();
    mockRecentRuns = [harder("a", 1), harder("b", 3)] as never;
    const props = commonProps();
    renderWith(
      <ProgrammeRunSection
        {...props}
        profile={makeProfile({ runMode: "freeform", raceGoal: undefined })}
        runsTarget={0}
        programState={makeProgramState([], { runPlan: undefined })}
      />
    );
    expect(screen.queryByText("Take this week easier?")).toBeNull();
  });

  it("renders today's planned run compact with a secondary Start button when secondarySession is true", () => {
    const props = commonProps();
    const today = localDateString(new Date());
    const runDay = makeRunDay({
      id: `runday_${today}_easy_30`,
      date: today,
      templateId: "easy_30",
      type: "easy",
    });
    renderWith(
      <ProgrammeRunSection
        {...props}
        profile={makeProfile()}
        runsTarget={3}
        controlledDateKey={today}
        unifiedMode
        secondarySession
        programState={makeProgramState([runDay])}
      />
    );
    const startBtn = screen.getByRole("button", { name: "Start run" });
    const card = startBtn.closest("section");
    expect(card).toHaveClass("rounded-xl");
    expect(card).not.toHaveClass("rounded-2xl");
    // Secondary button rather than a second competing neutral filled primary CTA
    expect(startBtn.className).toMatch(/--quiet-fill|border/);
  });
});

describe("ProgrammeRunSection — something hurts, or ill (D2)", () => {
  beforeEachReset();
  const paused = (kind: "sore" | "stopped") =>
    makeProgramState(kind === "sore" ? [makeRunDay()] : [], {
      runPlan: {
        mode: "race_prep",
        raceGoal: { distance: "10k", targetDate: "2099-04-18" },
        totalWeeks: 12,
        currentWeek: 0,
        // Said this week: three weeks in, the sheet asks more than how it is.
        pause: {
          kind,
          since: localWeekKey(new Date()),
          askedWeek: localWeekKey(new Date()),
        },
      },
      pendingFellBehindPrompt: {
        weekKey: localWeekKey(addLocalDays(new Date(), -7)),
        completedRatio: 0.25,
        realRunCount: 1,
        weeklyTarget: 4,
      },
    });

  it("says what the plan is doing, asks for no missed run back, and opens the question", () => {
    const props = commonProps();
    renderSection(props, paused("stopped"));
    expect(screen.getByText("Your runs are off")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Realign my plan/i })
    ).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "How is it?" }));
    fireEvent.click(screen.getByRole("button", { name: "Better" }));
    expect(props.changeRunPause).toHaveBeenCalledWith({ kind: "better" });
  });

  it("shows no race-day plan and no taper while the runs are off", () => {
    const near = (kind: "sore" | "stopped") => {
      const state = paused(kind);
      const raceGoal = {
        distance: "10k" as const,
        targetDate: localDateString(addLocalDays(new Date(), 4)),
        targetTimeS: 3000,
      };
      state.runPlan!.raceGoal = raceGoal;
      state.runPlan!.currentWeek = 11;
      const props = commonProps();
      const { container, unmount } = renderSection(
        {
          ...props,
          profile: { ...props.profile, runMode: "race_prep", raceGoal },
        },
        state
      );
      const text = container.textContent ?? "";
      unmount();
      return text;
    };
    expect(near("sore")).toMatch(/Race-day plan.*Splits/);
    const off = near("stopped");
    expect(off).not.toMatch(/Taper week|First week back/);
    expect(off).not.toMatch(/Race-day plan|Splits/);
  });

  it("opens the question from Home's link, and drops it from the address once closed", async () => {
    const props = commonProps();
    let search = "";
    const Where = () => {
      search = useLocation().search;
      return null;
    };
    render(
      <MemoryRouter initialEntries={["/program?tab=run&adjust=1"]}>
        <ProgrammeRunSection {...props} programState={paused("sore")} />
        <Where />
      </MemoryRouter>
    );
    fireEvent.click(screen.getByRole("button", { name: "Better" }));
    await waitFor(() => expect(search).toBe("?tab=run"));
    expect(adjustSheet.props.at(-1)?.open).toBe(false);
  });
});

/** D3: the run plan's own places for the race's questions, which Home's
 *  sheet asks too. Who is asked is nearRace.test.ts and
 *  plannedDaysOffer.test.ts's. */
describe("ProgrammeRunSection — a race near, and Plan for three? (D3)", () => {
  beforeEachReset();
  const TODAY = new Date();
  const day = (n: number) => localDateString(addLocalDays(TODAY, n));
  const lastMonday = parseLocalDate(localWeekKey(TODAY));
  const wday = (n: number) => localDateString(addLocalDays(lastMonday, n));

  function racing(inDays: number, over: Partial<ProgramState> = {}) {
    const raceGoal = { distance: "half" as const, targetDate: day(inDays) };
    return {
      props: {
        ...commonProps(),
        profile: makeProfile({
          runMode: "race_prep",
          raceGoal,
          weeklyRunDaysTarget: 5,
        } as Partial<UserProfile>),
      },
      state: makeProgramState([], {
        runPlan: {
          mode: "race_prep",
          raceGoal,
          totalWeeks: 12,
          currentWeek: 10,
        },
        ...over,
      }),
    };
  }

  it("asks about the race of someone back from two weeks off, and saves it easy", async () => {
    const { props, state } = racing(12);
    renderSection(
      {
        ...props,
        recentRuns: [16, 18, 20].map((n) => ({
          date: day(-n),
          distance: 8000,
          duration: 2880,
        })),
      } as unknown as ReturnType<typeof commonProps>,
      state
    );
    expect(screen.getByText("Your race is in 12 days")).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Decide about the race" })
    );
    fireEvent.click(await screen.findByRole("button", { name: "No" }));
    fireEvent.click(await screen.findByRole("button", { name: "Run it easy" }));
    await waitFor(() => expect(props.setRaceEasy).toHaveBeenCalledWith(true));
  });

  it("shows an easy race in place of the race-day plan, with the way back", async () => {
    const { props, state } = racing(12, { easyRaceOn: day(12) });
    renderSection(props, state);
    expect(screen.queryByText(/Goal A|A goal/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Race it/ }));
    await waitFor(() => expect(props.setRaceEasy).toHaveBeenCalledWith(false));
  });

  it("offers fewer run days once, and opens the plan on them", () => {
    window.localStorage.clear();
    const done = [3, 2, 2, 2];
    const { props, state } = racing(70, {
      runWeekHistory: done.map((_, i) => ({
        weekKey: wday(-28 + 7 * i),
        runDays: [0, 1, 2, 3, 4].map((d) =>
          makeRunDay({ id: `${i}-${d}`, date: wday(-28 + 7 * i + d) })
        ),
        manualCompletions: {},
      })),
    } as Partial<ProgramState>);
    renderSection(
      {
        ...props,
        recentRuns: done.flatMap((count, i) =>
          Array.from({ length: count }, (_, r) => ({
            date: wday(-28 + 7 * i + r),
            distance: 6000,
            duration: 2100,
          }))
        ),
      } as unknown as ReturnType<typeof commonProps>,
      state
    );
    expect(
      screen.getByText("You’ve been running two or three times a week")
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Plan for three" }));
    expect(navigateMock).toHaveBeenCalledWith(
      "/settings/run-plan?runDays=3",
      expect.anything()
    );
    expect(
      screen.queryByRole("button", { name: "Plan for three" })
    ).not.toBeInTheDocument();
  });
});

/**
 * PR-1: DayActionSheet status-aware contract.
 *
 * The sheet is the unified surface for per-day actions (template
 * swap, mark complete, skip run, skip lift). It replaces what was
 * Week-tab-only pre-PR-1 and mounts from Home + Programme Run rows.
 *
 * Pinned here:
 *   - Planned run renders the template select (enabled), "Mark
 *     complete (manual)", and "Skip this run".
 *   - Terminal runs (completed_* / skipped / race_no_show) render
 *     a locked status badge and a disabled select; no Skip/Complete
 *     buttons.
 *   - race_completed_unlinked renders passive copy with no
 *     interactive controls (template select hidden, no buttons).
 *   - Planned lift renders the "Skip this lift" button; completed/
 *     skipped lifts render a status badge with no action.
 *   - Action callbacks fire with the id-preferring overload
 *     (runDay.id when present, dayIndex fallback).
 *   - Empty day (no lift, no run match) renders the empty-state
 *     copy.
 *
 * Notes:
 * vaul's Drawer renders to a portal under document.body, NOT
 * inside the test container. All queries use `screen` (which
 * queries the entire document) or `document.querySelector` for
 * raw element access.
 */
import { STARTER } from "@/test/journeyScreens";
import {
  describe,
  it,
  expect,
  vi,
  beforeEach,
  afterEach,
  onTestFinished,
} from "vitest";
import {
  act,
  render,
  screen,
  fireEvent,
  cleanup,
  within,
} from "@testing-library/react";
import DayActionSheet, { type DayActionSheetProps } from "../DayActionSheet";
import type { UserProfile } from "@/lib/auth";
import type {
  ProgramState,
  ScheduledRunDay,
  WorkoutDay,
} from "@/features/program/programTypes";
import type { ClaimState } from "@/lib/scheduledRunCompletion";
import type { ResolvedLift } from "@/lib/trainingResolver";
import type { SavedRunDoc } from "@/lib/runClaims";
import { APPLIED } from "@/features/program/programOutcome";

/* These components read the display unit, which resolves from the auth
   profile — and `useAuth` throws outside an AuthProvider, which none of
   these render inside. Mocking the one-export hook rather than `@/lib/auth`
   keeps the blast radius at one symbol: a bare factory mock of `auth` would
   leave its other exports undefined and fail at some unrelated call site.
   Metric is the app default, so the existing assertions are unaffected. */
const readersUnit = vi.hoisted(() => ({ value: "km" as "km" | "mi" }));
vi.mock("@/hooks/useDistanceUnit", () => ({
  useDistanceUnit: () => readersUnit.value,
}));

const emptyClaimMap: Map<string, ClaimState> = new Map();
const emptyUnclaimed: Map<string, SavedRunDoc[]> = new Map();

function savedRun(overrides: Partial<SavedRunDoc> = {}): SavedRunDoc {
  return {
    id: "saved-1",
    date: "2026-05-12",
    distance: 5000,
    avgPace: 330,
    templateId: "easy_30",
    type: "easy",
    ...overrides,
  };
}

function claimMapWith(
  entries: Array<[string, Partial<ClaimState>]>
): Map<string, ClaimState> {
  const m = new Map<string, ClaimState>();
  for (const [id, partial] of entries) {
    m.set(id, {
      claimedSavedRunId: undefined,
      manualCompleted: false,
      legacyCompleted: false,
      ...partial,
    });
  }
  return m;
}

function makeProfile(
  weekSchedule: { day: number; type: "lift" | "run" | "both" | "rest" }[]
): UserProfile {
  return {
    uid: "u-1",
    displayName: "Test",
    weekSchedule,
  } as UserProfile;
}

function makeRunDay(overrides: Partial<ScheduledRunDay> = {}): ScheduledRunDay {
  return {
    id: "runday_2026-05-17_1_easy_30",
    dayIndex: 1,
    date: "2026-05-18",
    weekKey: "2026-05-17",
    templateId: "easy_30",
    type: "easy",
    completed: false,
    status: "planned",
    ...overrides,
  };
}

function makeWorkout(overrides: Partial<WorkoutDay> = {}): WorkoutDay {
  return {
    dayName: "Push",
    dayType: "lift",
    exercises: [],
    completed: false,
    ...overrides,
  };
}

function makeProgramState(
  runDays: ScheduledRunDay[],
  workouts: WorkoutDay[] = []
): ProgramState {
  return {
    goal: "recomp",
    currentPhase: "base",
    weekNumber: 1,
    splitType: "ppl",
    workouts,
    updatedAt: Date.now(),
    settings: { autoProgression: true, smallPlates: false },
    weekHistory: [],
    programSchemaVersion: 2,
    runDays,
  } as ProgramState;
}

// Anchor fixtures on the live "today" so the resolver's
// currentWeekKey (computed from new Date() inside the sheet)
// matches the fixture weekKey.
function todayKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function todayWeekKey() {
  const d = new Date();
  const sunday = new Date(
    d.getFullYear(),
    d.getMonth(),
    d.getDate() - d.getDay()
  );
  return `${sunday.getFullYear()}-${String(sunday.getMonth() + 1).padStart(2, "0")}-${String(sunday.getDate()).padStart(2, "0")}`;
}
function todayDow() {
  return new Date().getDay();
}

beforeEach(() => {
  cleanup();
});

function commonCallbacks() {
  return {
    overrideRunDay: vi.fn(),
    // PR-J Q2 chunk B2: markManualComplete replaces completeRunDay.
    markManualComplete: vi.fn(async () => APPLIED),
    skipRunDay: vi.fn(async () => APPLIED),
    skipWorkoutDay: vi.fn(async () => APPLIED),
    // SESSION-RESTORE-01
    restoreRunDay: vi.fn(async () => APPLIED),
    restoreWorkoutDay: vi.fn(async () => APPLIED),
    // RUN-RESCHEDULE-01
    moveRunDay: vi.fn(async () => APPLIED),
    // D4
    carryRunToMonday: vi.fn(async () => APPLIED),
    undoCarriedRun: vi.fn(async () => APPLIED),
    longRunOffer: null as DayActionSheetProps["longRunOffer"],
  };
}

describe("DayActionSheet — empty / null state", () => {
  it("renders nothing when open=false", () => {
    render(
      <DayActionSheet
        open={false}
        onClose={() => {}}
        dateKey={todayKey()}
        profile={makeProfile([])}
        programState={null}
        claimMap={emptyClaimMap}
        unclaimedByDate={emptyUnclaimed}
        {...commonCallbacks()}
      />
    );
    // Sheet returns null when closed — no body, no portal content.
    expect(screen.queryByText(/Manage day/i)).not.toBeInTheDocument();
  });

  it("renders 'Nothing scheduled' when no lift and no run match", () => {
    render(
      <DayActionSheet
        open={true}
        onClose={() => {}}
        dateKey={todayKey()}
        profile={makeProfile([
          { day: 0, type: "rest" },
          { day: 1, type: "rest" },
          { day: 2, type: "rest" },
          { day: 3, type: "rest" },
          { day: 4, type: "rest" },
          { day: 5, type: "rest" },
          { day: 6, type: "rest" },
        ])}
        programState={makeProgramState([])}
        claimMap={emptyClaimMap}
        unclaimedByDate={emptyUnclaimed}
        {...commonCallbacks()}
      />
    );
    expect(
      screen.getByText(/Nothing scheduled for this day\./i)
    ).toBeInTheDocument();
  });
});

describe("DayActionSheet — planned run", () => {
  function setup() {
    const profile = makeProfile(
      Array.from({ length: 7 }, (_, i) => ({
        day: i,
        type: i === todayDow() ? ("run" as const) : ("rest" as const),
      }))
    );
    const runDay = makeRunDay({
      id: "runday_target",
      dayIndex: todayDow(),
      date: todayKey(),
      weekKey: todayWeekKey(),
      status: "planned",
    });
    const programState = makeProgramState([runDay]);
    const callbacks = commonCallbacks();
    return { profile, programState, callbacks, runDay };
  }

  it("Run20 (5): a run-walk shows its time and no pace, where an easy run shows its pace", () => {
    const renderRun = (templateId: string) => {
      const { profile, callbacks } = setup();
      const runDay = makeRunDay({
        id: `runday_${templateId}`,
        dayIndex: todayDow(),
        date: todayKey(),
        weekKey: todayWeekKey(),
        templateId,
        status: "planned",
      });
      return render(
        <DayActionSheet
          open={true}
          onClose={() => {}}
          dateKey={todayKey()}
          profile={{
            ...profile,
            runFitness: {
              benchmark: { distanceM: 5000, timeS: 25 * 60 },
              vdot: 38.3,
              source: "manual",
              updatedAt: "2026-09-01T00:00:00.000Z",
              pendingConfirmation: false,
            },
          }}
          programState={makeProgramState([runDay])}
          claimMap={emptyClaimMap}
          unclaimedByDate={emptyUnclaimed}
          {...callbacks}
        />
      );
    };
    // The meta line sets each token in its own span; read it whole.
    const metaLine = () =>
      Array.from(document.querySelectorAll("p"))
        .map((el) => el.textContent ?? "")
        .find((text) => /^\d+ min\b/.test(text));
    const easy = renderRun("easy_30");
    expect(metaLine()).toMatch(/^30 min · .*\/km/);
    easy.unmount();
    renderRun("run_walk_1");
    expect(metaLine()).toMatch(/^29 min\b/);
    expect(metaLine()).not.toMatch(/\/km/);
  });

  it("F3: the first hard session back from three weeks off shows no pace", () => {
    const weekKey = todayWeekKey();
    const renderTempo = (back: boolean) => {
      const { profile, callbacks } = setup();
      const state = makeProgramState([
        makeRunDay({
          id: "runday_tempo",
          dayIndex: todayDow(),
          date: todayKey(),
          weekKey,
          templateId: "tempo_20",
          type: "tempo",
          status: "planned",
        }),
      ]);
      if (back)
        state.runPlan = {
          mode: "race_prep",
          raceGoal: { distance: "10k", targetDate: "2099-04-18" },
          totalWeeks: 12,
          currentWeek: 5,
          comingBack: {
            lastRun: "2020-01-01",
            back: "2020-02-01",
            daysOff: 31,
            before: {
              longestKm: 14,
              longestMinutes: 80,
              otherMinutes: 90,
              ranHard: true,
              backToBack: false,
            },
          },
        } as ProgramState["runPlan"];
      return render(
        <DayActionSheet
          open={true}
          onClose={() => {}}
          dateKey={todayKey()}
          profile={{
            ...profile,
            runMode: "race_prep",
            runFitness: {
              benchmark: { distanceM: 5000, timeS: 25 * 60 },
              vdot: 38.3,
              source: "manual",
              updatedAt: "2026-09-01T00:00:00.000Z",
              pendingConfirmation: false,
            },
          }}
          programState={state}
          claimMap={emptyClaimMap}
          unclaimedByDate={emptyUnclaimed}
          {...callbacks}
        />
      );
    };
    const steady = renderTempo(false);
    expect(document.body.textContent).toMatch(/\d:\d\d.*\/km/);
    steady.unmount();
    renderTempo(true);
    expect(document.body.textContent).toContain(
      "Your first harder run since your break. Go by feel, with no pace to hit."
    );
    expect(document.body.textContent).not.toMatch(/\d:\d\d \/km/);
    // The line under its name says it too, as Train's card does.
    expect(
      screen.getByText("First harder run back. Go by feel.")
    ).toBeInTheDocument();
  });

  it("E2: offers the last session first, its own back, and the ladder's sessions before the rest", () => {
    const weekKey = todayWeekKey();
    const renderStage = (templateId: string) => {
      const { profile, callbacks } = setup();
      const runDay = makeRunDay({
        id: "runday_ladder",
        dayIndex: todayDow(),
        date: todayKey(),
        weekKey,
        templateId,
        status: "planned",
      });
      const view = render(
        <DayActionSheet
          open={true}
          onClose={() => {}}
          dateKey={todayKey()}
          profile={{ ...profile, runMode: "starter" }}
          programState={{
            ...makeProgramState([runDay]),
            runPlan: { mode: "starter", stage: 5, stageWeekKey: weekKey },
          }}
          claimMap={emptyClaimMap}
          unclaimedByDate={emptyUnclaimed}
          {...callbacks}
        />
      );
      return { ...view, callbacks };
    };
    const own = renderStage("run_walk_5");
    fireEvent.click(
      screen.getByRole("button", { name: "Repeat last session" })
    );
    expect(own.callbacks.overrideRunDay).toHaveBeenCalledWith(
      "runday_ladder",
      "run_walk_4"
    );
    expect(document.body).toHaveTextContent(
      "Run-walk 4 in place of Run-walk 5. It doesn’t count towards moving on."
    );
    const options = Array.from(document.querySelectorAll("option")).map(
      (o) => o.value
    );
    expect(options.slice(0, 2)).toEqual(["run_walk_1", "run_walk_2"]);
    expect(new Set(options).size).toBe(options.length);
    own.unmount();
    const swapped = renderStage("run_walk_4");
    fireEvent.click(screen.getByRole("button", { name: "Back to Run-walk 5" }));
    expect(swapped.callbacks.overrideRunDay).toHaveBeenCalledWith(
      "runday_ladder",
      "run_walk_5"
    );
    swapped.unmount();
    // The first has nothing before it, and another run isn't the ladder's.
    renderStage("easy_30");
    expect(
      screen.queryByRole("button", { name: "Repeat last session" })
    ).toBeNull();
  });

  // Run24 (4): no pace on a time trial; the run is how it is found.
  it.each(["time_trial_3k", "time_trial_5k"])(
    "Run24 (4): %s shows its time and no pace",
    (templateId) => {
      const { profile, callbacks } = setup();
      const runDay = makeRunDay({
        id: `runday_${templateId}`,
        dayIndex: todayDow(),
        date: todayKey(),
        weekKey: todayWeekKey(),
        templateId,
        status: "planned",
      });
      render(
        <DayActionSheet
          open={true}
          onClose={() => {}}
          dateKey={todayKey()}
          profile={{
            ...profile,
            runFitness: {
              benchmark: { distanceM: 5000, timeS: 25 * 60 },
              vdot: 38.3,
              source: "manual",
              updatedAt: "2026-09-01T00:00:00.000Z",
              pendingConfirmation: false,
            },
          }}
          programState={makeProgramState([runDay])}
          claimMap={emptyClaimMap}
          unclaimedByDate={emptyUnclaimed}
          {...callbacks}
        />
      );
      const metaLine = Array.from(document.querySelectorAll("p"))
        .map((el) => el.textContent ?? "")
        .find((text) => /^about \d+ min\b/.test(text));
      // On main: "about 40 min · 4:45–4:53 /km", the interval band.
      expect(metaLine).toBeDefined();
      expect(metaLine).not.toMatch(/\/km/);
    }
  );

  it("Run21 (2): names a long run that finishes at race pace, and says why", () => {
    // Half, 10 weeks: week 6 is the build, where a goal time gives a long
    // run of 12 km or more a race-pace finish (the launch's gate).
    const renderLong = (targetTimeS?: number) => {
      const profile = {
        ...makeProfile([{ day: todayDow(), type: "run" }]),
        runMode: "race_prep",
        raceGoal: {
          distance: "half",
          targetDate: "2099-01-01",
          ...(targetTimeS ? { targetTimeS } : {}),
        },
      } as UserProfile;
      const programState = {
        ...makeProgramState([
          makeRunDay({
            id: "runday_long",
            dayIndex: todayDow(),
            date: todayKey(),
            weekKey: todayWeekKey(),
            templateId: "long_15k",
            type: "long",
          }),
        ]),
        runPlan: {
          mode: "race_prep",
          currentWeek: 5,
          totalWeeks: 10,
          raceGoal: { distance: "half", targetDate: "2099-01-01" },
        },
      } as ProgramState;
      return render(
        <DayActionSheet
          open={true}
          onClose={() => {}}
          dateKey={todayKey()}
          profile={profile}
          programState={programState}
          claimMap={emptyClaimMap}
          unclaimedByDate={emptyUnclaimed}
          {...commonCallbacks()}
        />
      );
    };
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

  it("Run21 (3): names a tempo at the goal race pace, gives that pace and says why", () => {
    // Half, 10 weeks: week 6 is the build, where a goal time puts a tempo
    // at the goal pace (A2), not the pace fitness would set.
    const renderTempo = (targetTimeS?: number) => {
      const profile = {
        ...makeProfile([{ day: todayDow(), type: "run" }]),
        runMode: "race_prep",
        raceGoal: {
          distance: "half",
          targetDate: "2099-01-01",
          ...(targetTimeS ? { targetTimeS } : {}),
        },
      } as UserProfile;
      const programState = {
        ...makeProgramState([
          makeRunDay({
            id: "runday_tempo",
            dayIndex: todayDow(),
            date: todayKey(),
            weekKey: todayWeekKey(),
            templateId: "tempo_20",
            type: "tempo",
          }),
        ]),
        runPlan: {
          mode: "race_prep",
          currentWeek: 5,
          totalWeeks: 10,
          raceGoal: { distance: "half", targetDate: "2099-01-01" },
        },
      } as ProgramState;
      return render(
        <DayActionSheet
          open={true}
          onClose={() => {}}
          dateKey={todayKey()}
          profile={profile}
          programState={programState}
          claimMap={emptyClaimMap}
          unclaimedByDate={emptyUnclaimed}
          {...commonCallbacks()}
        />
      );
    };
    const withTime = renderTempo(6330);
    expect(screen.getByText("20 Min Tempo at race pace")).toBeInTheDocument();
    // The goal pace, 1:45:30 over a half, though there's no benchmark.
    expect(document.body.textContent).toContain("5:00 /km");
    const why = screen.getByText("Why this run").closest("details")!;
    expect(why).toHaveTextContent(
      /What it is.*20 minutes at your goal race pace/
    );
    expect(why).toHaveTextContent(
      /Why it’s in your week.*what race pace feels like/
    );
    expect(why).not.toHaveTextContent(/comes from your fitness/);
    withTime.unmount();
    renderTempo();
    expect(screen.getByText("20 Min Tempo")).toBeInTheDocument();
    expect(screen.queryByText(/at race pace/)).toBeNull();
  });

  it("Run21 (5): a long run's minutes come from the runner's confirmed pace", () => {
    const { profile, callbacks } = setup();
    const runDay = makeRunDay({
      id: "runday_long",
      dayIndex: todayDow(),
      date: todayKey(),
      weekKey: todayWeekKey(),
      templateId: "long_15k",
      status: "planned",
    });
    const sheet = (runFitness?: UserProfile["runFitness"]) =>
      render(
        <DayActionSheet
          open={true}
          onClose={() => {}}
          dateKey={todayKey()}
          profile={{ ...profile, runFitness }}
          programState={makeProgramState([runDay])}
          claimMap={emptyClaimMap}
          unclaimedByDate={emptyUnclaimed}
          {...callbacks}
        />
      );
    const metaLine = () =>
      Array.from(document.querySelectorAll("p"))
        .map((el) => el.textContent ?? "")
        .find((text) => /^15 km\b/.test(text));
    // A 25-minute 5K, confirmed: an easy pace of about 6:32 /km.
    const confirmed = sheet({
      benchmark: { distanceM: 5000, timeS: 25 * 60 },
      vdot: 38.3,
      source: "manual",
      updatedAt: "2026-09-01T00:00:00.000Z",
      pendingConfirmation: false,
    });
    expect(metaLine()).toMatch(/^15 km · about 100 min\b/);
    confirmed.unmount();
    sheet(undefined);
    expect(metaLine()).not.toMatch(/min/);
  });

  it("gives a long run's distance in miles to a runner on miles", () => {
    const { profile, callbacks } = setup();
    const runDay = makeRunDay({
      id: "runday_long",
      dayIndex: todayDow(),
      date: todayKey(),
      weekKey: todayWeekKey(),
      templateId: "long_15k",
      status: "planned",
    });
    readersUnit.value = "mi";
    onTestFinished(() => {
      readersUnit.value = "km";
    });
    render(
      <DayActionSheet
        open={true}
        onClose={() => {}}
        dateKey={todayKey()}
        profile={profile}
        programState={makeProgramState([runDay])}
        claimMap={emptyClaimMap}
        unclaimedByDate={emptyUnclaimed}
        {...callbacks}
      />
    );
    const lines = Array.from(document.querySelectorAll("p"), (el) =>
      (el.textContent ?? "").trim()
    );
    expect(lines.some((text) => /^9\.3 mi\b/.test(text))).toBe(true);
    expect(lines.some((text) => /^15 km\b/.test(text))).toBe(false);
  });

  it("Run21 (3): says what the run is with no plan to give a reason", () => {
    const { profile, programState, callbacks } = setup();
    render(
      <DayActionSheet
        open={true}
        onClose={() => {}}
        dateKey={todayKey()}
        profile={profile}
        programState={programState}
        claimMap={emptyClaimMap}
        unclaimedByDate={emptyUnclaimed}
        {...callbacks}
      />
    );
    const why = screen.getByText("Why this run").closest("details")!;
    expect(why).toHaveTextContent(/What it is.*Relaxed running/);
    expect(why).not.toHaveTextContent(/Why it’s in your week/);
  });

  it("explains a recovery run as the recovery's, not race week's", () => {
    // The plan's counter still points at race week while it recovers.
    const daysFromToday = (days: number) => {
      const d = new Date();
      d.setDate(d.getDate() + days);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    };
    const programState = {
      ...makeProgramState([
        makeRunDay({
          id: "runday_recovery",
          dayIndex: todayDow(),
          date: todayKey(),
          weekKey: todayWeekKey(),
          templateId: "easy_30",
          type: "easy",
        }),
      ]),
      runPlan: {
        mode: "race_prep",
        currentWeek: 15,
        totalWeeks: 16,
        raceGoal: { distance: "marathon", targetDate: daysFromToday(-3) },
        phase: "recovery",
        recoveryEndDate: daysFromToday(25),
      },
    } as ProgramState;
    render(
      <DayActionSheet
        open={true}
        onClose={() => {}}
        dateKey={todayKey()}
        profile={
          {
            ...makeProfile([{ day: todayDow(), type: "run" }]),
            runMode: "race_prep",
          } as UserProfile
        }
        programState={programState}
        claimMap={emptyClaimMap}
        unclaimedByDate={emptyUnclaimed}
        {...commonCallbacks()}
      />
    );
    const why = screen.getByText("Why this run").closest("details")!;
    expect(why).toHaveTextContent(
      "Easy runs only for now, while your legs recover from the race."
    );
    expect(why).not.toHaveTextContent(/race week/);
  });

  it("Run24 (3): says why a run is in a plan with no race date's week", () => {
    const profile = {
      ...makeProfile([{ day: todayDow(), type: "run" }]),
      runMode: "freeform",
    } as UserProfile;
    const programState = {
      ...makeProgramState([
        makeRunDay({
          id: "runday_long",
          dayIndex: todayDow(),
          date: todayKey(),
          weekKey: todayWeekKey(),
          templateId: "long_8k",
          type: "long",
        }),
      ]),
      runPlan: {
        mode: "rolling",
        rollingGoal: "keep_fit",
        currentWeek: 7,
        rollingWeekKey: todayWeekKey(),
      },
    } as ProgramState;
    render(
      <DayActionSheet
        open={true}
        onClose={() => {}}
        dateKey={todayKey()}
        profile={profile}
        programState={programState}
        claimMap={emptyClaimMap}
        unclaimedByDate={emptyUnclaimed}
        rollingContexts={
          new Map([
            [
              todayWeekKey(),
              {
                goal: "keep_fit",
                unit: "km",
                opening: false,
                lighter: true,
                longRun: { topKm: 10, holding: true },
              },
            ],
          ])
        }
        {...commonCallbacks()}
      />
    );
    const why = screen.getByText("Why this run").closest("details")!;
    expect(why).toHaveTextContent(
      /Why it’s in your week.*A lighter week, one in every four: the long run steps back/
    );
  });

  it("Run21 (2): gives the run one feel line, outside 'Why this run'", () => {
    const { profile, programState, callbacks } = setup();
    render(
      <DayActionSheet
        open={true}
        onClose={() => {}}
        dateKey={todayKey()}
        profile={profile}
        programState={programState}
        claimMap={emptyClaimMap}
        unclaimedByDate={emptyUnclaimed}
        {...callbacks}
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

  it("renders template select (enabled), Mark complete, and Skip this run", () => {
    const { profile, programState, callbacks } = setup();
    render(
      <DayActionSheet
        open={true}
        onClose={() => {}}
        dateKey={todayKey()}
        profile={profile}
        programState={programState}
        claimMap={emptyClaimMap}
        unclaimedByDate={emptyUnclaimed}
        {...callbacks}
      />
    );
    const select = screen.getByRole("combobox") as HTMLSelectElement;
    expect(select.disabled).toBe(false);
    expect(screen.getByText(/Mark as done/i)).toBeInTheDocument();
    expect(screen.getByText(/Skip this run/i)).toBeInTheDocument();
  });

  it("names the heart-rate zone, and a race's follows its distance (Run21 (1))", () => {
    const { profile, runDay } = setup();
    const zoneLine = (templateId: string) => {
      const { unmount } = render(
        <DayActionSheet
          open={true}
          onClose={() => {}}
          dateKey={todayKey()}
          profile={{ ...profile, maxHeartRate: 200 }}
          programState={makeProgramState([
            {
              ...runDay,
              templateId,
              type: templateId.endsWith("race") ? "race" : "easy",
            },
          ])}
          claimMap={emptyClaimMap}
          unclaimedByDate={emptyUnclaimed}
          {...commonCallbacks()}
        />
      );
      const text = document.body.textContent ?? "";
      unmount();
      return text;
    };
    expect(zoneLine("easy_30")).toContain("Easy · 120–158 bpm");
    expect(zoneLine("5k_race")).toContain("Z5 · Hard · 180–200 bpm");
    expect(zoneLine("marathon_race")).toContain(
      "Z4 · Comfortably hard · 160–180 bpm"
    );
  });

  it("names the quality sessions in the reason only when the run's week holds one (Run21 (3))", () => {
    // An easy day in a race plan's build: a returning runner's week holds no
    // tempo or intervals (Run15), so they can't be its reason.
    const { profile, runDay } = setup();
    const later = new Date();
    later.setDate(later.getDate() + 2);
    const why = (otherTemplateId: string) => {
      const programState = makeProgramState([
        runDay,
        makeRunDay({
          id: "runday_other",
          dayIndex: later.getDay(),
          date: `${later.getFullYear()}-${String(later.getMonth() + 1).padStart(2, "0")}-${String(later.getDate()).padStart(2, "0")}`,
          weekKey: todayWeekKey(),
          templateId: otherTemplateId,
        }),
      ]);
      programState.runPlan = {
        currentWeek: 9,
        totalWeeks: 16,
        raceGoal: { distance: "marathon", targetDate: "2027-01-01" },
      } as ProgramState["runPlan"];
      const { unmount } = render(
        <DayActionSheet
          open={true}
          onClose={() => {}}
          dateKey={todayKey()}
          profile={{ ...profile, runMode: "race_prep" }}
          programState={programState}
          claimMap={emptyClaimMap}
          unclaimedByDate={emptyUnclaimed}
          {...commonCallbacks()}
        />
      );
      const text = document.body.textContent ?? "";
      unmount();
      return text;
    };
    expect(why("tempo_20")).toMatch(/it makes the quality sessions work/);
    const easyWeek = why("easy_40");
    expect(easyWeek).toMatch(/most of your running is easy/);
    expect(easyWeek).not.toMatch(/quality sessions/);
  });

  it("Mark complete calls markManualComplete with the runDay's id (PR-J Q2)", () => {
    const { profile, programState, callbacks, runDay } = setup();
    render(
      <DayActionSheet
        open={true}
        onClose={() => {}}
        dateKey={todayKey()}
        profile={profile}
        programState={programState}
        claimMap={emptyClaimMap}
        unclaimedByDate={emptyUnclaimed}
        {...callbacks}
      />
    );
    fireEvent.click(screen.getByText(/Mark as done/i));
    expect(callbacks.markManualComplete).toHaveBeenCalledWith(runDay.id);
  });

  it("asks whether all of a run-walk session was run, and marks it with the answer (E1)", () => {
    for (const [label, ranAll] of [
      ["Yes", "all"],
      ["Walked some", "some"],
      ["Stopped early", "short"],
    ]) {
      const { profile, callbacks, runDay } = setup();
      const programState = makeProgramState([
        { ...runDay, templateId: "run_walk_3" },
      ]);
      render(
        <DayActionSheet
          open={true}
          onClose={() => {}}
          dateKey={todayKey()}
          profile={profile}
          programState={programState}
          claimMap={emptyClaimMap}
          unclaimedByDate={emptyUnclaimed}
          {...callbacks}
        />
      );
      fireEvent.click(screen.getByText(STARTER.markDone));
      expect(callbacks.markManualComplete).not.toHaveBeenCalled();
      expect(screen.getByText(STARTER.ranAll)).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: label }));
      expect(callbacks.markManualComplete).toHaveBeenCalledWith(runDay.id, {
        ranAll,
      });
      cleanup();
    }
  });

  it("offers an unplanned run from earlier in the week in place of Mark as done (Eng2 call 2)", () => {
    // Thursday 10 September 2026, with a run on Monday that filled no plan.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 8, 10, 12, 0, 0));
    try {
      const { profile, programState, callbacks, runDay } = setup();
      const monday: SavedRunDoc = {
        id: "run-monday",
        date: "2026-09-07",
        distance: 5000,
        createdAt: { seconds: 1 },
      };
      render(
        <DayActionSheet
          open={true}
          onClose={() => {}}
          dateKey={todayKey()}
          profile={profile}
          programState={programState}
          claimMap={emptyClaimMap}
          unclaimedByDate={new Map([["2026-09-07", [monday]]])}
          {...callbacks}
        />
      );
      expect(screen.queryByText(/Mark as done/i)).not.toBeInTheDocument();
      fireEvent.click(screen.getByText("Count Monday’s run for this"));
      expect(callbacks.markManualComplete).toHaveBeenCalledWith(runDay.id, {
        savedRunId: "run-monday",
      });
      cleanup();
      // Paired, the day says which day the run was done.
      render(
        <DayActionSheet
          open={true}
          onClose={() => {}}
          dateKey={todayKey()}
          profile={profile}
          programState={programState}
          claimMap={
            new Map([
              [
                runDay.id!,
                {
                  claimedSavedRunId: "run-monday",
                  claimedRunDate: "2026-09-07",
                  manualCompleted: true,
                  legacyCompleted: false,
                },
              ],
            ])
          }
          unclaimedByDate={emptyUnclaimed}
          {...callbacks}
        />
      );
      expect(screen.getByText("Done Mon")).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("RUN-RESCHEDULE-01: a planned run offers Move to another day → 7-day picker; picking a day calls moveRunDay(id, dayIndex)", () => {
    // A Wednesday: on a Sunday no day of the week is left to move to.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 4, 20, 12));
    const { profile, programState, callbacks } = setup();
    render(
      <DayActionSheet
        open={true}
        onClose={() => {}}
        dateKey={todayKey()}
        profile={profile}
        programState={programState}
        claimMap={emptyClaimMap}
        unclaimedByDate={emptyUnclaimed}
        {...callbacks}
      />
    );
    const moveBtn = screen.getByText(/Move to another day/i);
    fireEvent.click(moveBtn);
    const picker = screen.getByRole("group", { name: /Move to which day/i });
    const dayButtons = within(picker).getAllByRole("button");
    expect(dayButtons).toHaveLength(7);
    // At least the run's own day + past days are disabled.
    const disabled = dayButtons.filter(
      (b) => (b as HTMLButtonElement).disabled
    );
    expect(disabled.length).toBeGreaterThan(0);
    // Picking an available day dispatches the move with a numeric dayIndex.
    const enabled = dayButtons.filter(
      (b) => !(b as HTMLButtonElement).disabled
    );
    if (enabled.length > 0) {
      fireEvent.click(enabled[0]);
      expect(callbacks.moveRunDay).toHaveBeenCalled();
      const [, targetIdx] = (
        callbacks.moveRunDay as unknown as {
          mock: { calls: unknown[][] };
        }
      ).mock.calls[0];
      expect(typeof targetIdx).toBe("number");
    }
    vi.useRealTimers();
  });

  describe("swaps and Sunday's long run (D4)", () => {
    // Mon 18 to Sun 24 May 2026.
    const day = (date: number) => `2026-05-${String(date)}`;
    const planned = (
      id: string,
      date: number,
      over: Partial<ScheduledRunDay> = {}
    ): ScheduledRunDay =>
      makeRunDay({
        id,
        date: day(date),
        weekKey: date < 25 ? day(18) : day(25),
        dayIndex: new Date(2026, 4, date).getDay(),
        ...over,
      });
    const long = planned("long", 24, { templateId: "long_12k", type: "long" });
    const open = (
      date: number,
      runDays: ScheduledRunDay[],
      over: Partial<ReturnType<typeof commonCallbacks>> &
        Partial<Pick<DayActionSheetProps, "longRunOffer">> = {},
      /** The plan's lifts, Monday one of their days. */
      workouts: ProgramState["workouts"] = []
    ) => {
      vi.setSystemTime(new Date(2026, 4, date, 12));
      const callbacks = { ...commonCallbacks(), ...over };
      render(
        <DayActionSheet
          open
          onClose={() => {}}
          dateKey={day(date)}
          profile={
            {
              ...setup().profile,
              weekSchedule: [
                { day: 1, type: workouts.length > 0 ? "both" : "run" },
                { day: 4, type: workouts.length > 0 ? "lift" : "rest" },
              ],
            } as UserProfile
          }
          programState={{ ...makeProgramState(runDays), workouts }}
          claimMap={emptyClaimMap}
          unclaimedByDate={emptyUnclaimed}
          {...callbacks}
        />
      );
      return callbacks;
    };
    const press = (name: string | RegExp) =>
      act(async () => {
        fireEvent.click(screen.getByRole("button", { name }));
      });

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"] });
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it("offers a taken day as a swap, in words, with its trade-off", async () => {
      const callbacks = open(20, [
        planned("wed", 20),
        planned("thu", 21, { templateId: "tempo_20", type: "tempo" }),
        planned("sat", 23, { templateId: "long_12k", type: "long" }),
      ]);
      await press("Move to another day");
      expect(
        within(
          screen.getByRole("group", { name: /Move to which day/ })
        ).getByRole("button", { name: "Thursday, unavailable" })
      ).toBeDisabled();
      await press("Swap with Thursday’s tempo");
      expect(callbacks.moveRunDay).toHaveBeenCalledWith("wed", 4);
      expect(
        screen.getByRole("button", { name: "Swap with Saturday’s long run" })
      ).toBeInTheDocument();
    });

    it("on Sunday, offers the long run tomorrow and no dead days", async () => {
      const callbacks = open(24, [long], {
        longRunOffer: {
          run: long,
          when: "tomorrow",
          comesOut: null,
          lighter: [],
          alreadyRun: false,
        },
      });
      await press("Move to another day");
      expect(screen.queryByRole("group", { name: /Move to/ })).toBeNull();
      expect(
        screen.getByText(/^Monday’s own run comes out/)
      ).toBeInTheDocument();
      await press("Tomorrow");
      expect(callbacks.carryRunToMonday).toHaveBeenCalledWith("long");
    });

    const lift = (dayName: string, movementCategory: string) =>
      ({
        dayName,
        dayType: "",
        completed: false,
        exercises: [{ movementCategory }],
      }) as unknown as ProgramState["workouts"][number];
    const fullBody = [
      lift("Full Body — Squat Focus", "knee_dominant"),
      lift("Full Body — Deadlift Focus", "hip_dominant"),
    ];
    const split = [
      lift("Lower — Squat Focus", "knee_dominant"),
      lift("Upper — Chest & Back", "horizontal_push"),
    ];

    it("names Monday's lift where it works the legs, before the person agrees", async () => {
      const offer = {
        longRunOffer: {
          run: long,
          when: "tomorrow" as const,
          comesOut: null,
          lighter: [],
          alreadyRun: false,
        },
      };
      open(24, [long], offer, fullBody);
      await press("Move to another day");
      expect(
        screen.getByText(
          "Monday’s own run comes out, and next week’s other runs are lighter."
        )
      ).toBeInTheDocument();
      expect(
        screen.getByText(
          "Monday’s lift stays: Full Body A, which works your legs."
        )
      ).toBeInTheDocument();
      cleanup();
      open(24, [long], offer, split);
      await press("Move to another day");
      expect(
        screen.getByText(
          "Monday’s lift becomes Upper, and Lower moves later in the week."
        )
      ).toBeInTheDocument();
    });

    it("says once it is on Monday that the run takes a run's place, not the lift's", () => {
      open(
        24,
        [{ ...long, date: day(25), dayIndex: 1, carried: { from: day(24) } }],
        {},
        fullBody
      );
      expect(
        screen.getByText(
          "Long 12K takes the place of any run planned for Monday, and next week’s other runs are lighter for it. Monday’s lift stays: Full Body A, which works your legs."
        )
      ).toBeInTheDocument();
    });

    it("on Monday, names the lift beside the offer", () => {
      const mon = planned("mon", 25);
      open(
        25,
        [mon],
        {
          longRunOffer: {
            run: long,
            when: "today",
            comesOut: mon,
            lighter: [],
            alreadyRun: false,
          },
        },
        fullBody
      );
      expect(
        screen.getByText(
          "Long 12K is still to do. Monday’s easy run comes out. Monday’s lift stays: Full Body A, which works your legs."
        )
      ).toBeInTheDocument();
    });

    it("says on Sunday's page that it is tomorrow, with the way back", async () => {
      const callbacks = open(24, [
        { ...long, date: day(25), dayIndex: 1, carried: { from: day(24) } },
      ]);
      expect(screen.getByText("Your long run is tomorrow")).toBeInTheDocument();
      expect(screen.queryByText(/scheduled for this day/)).toBeNull();
      await press("Move it back to today");
      expect(callbacks.undoCarriedRun).toHaveBeenCalledWith("long");
    });

    it("on Monday, offers it over Monday's run", async () => {
      const mon = planned("mon", 25);
      const callbacks = open(25, [mon], {
        longRunOffer: {
          run: long,
          when: "today",
          comesOut: mon,
          lighter: [],
          alreadyRun: false,
        },
      });
      expect(
        screen.getByText(/Monday’s easy run comes out\./)
      ).toBeInTheDocument();
      await press("Do Sunday’s long run today");
      expect(callbacks.carryRunToMonday).toHaveBeenCalledWith("long");
    });

    it("once there, goes back or stays", async () => {
      const callbacks = open(25, [
        {
          ...long,
          date: day(25),
          dayIndex: 1,
          weekKey: day(25),
          carried: { from: day(24), inPlaceOf: planned("mon", 25) },
        },
      ]);
      expect(
        screen.queryByRole("button", { name: "Move to another day" })
      ).toBeNull();
      await press("Put Monday’s easy run back");
      expect(callbacks.undoCarriedRun).toHaveBeenCalledWith("long");
    });
  });

  it("Skip this run calls skipRunDay with the runDay's id", () => {
    const { profile, programState, callbacks, runDay } = setup();
    render(
      <DayActionSheet
        open={true}
        onClose={() => {}}
        dateKey={todayKey()}
        profile={profile}
        programState={programState}
        claimMap={emptyClaimMap}
        unclaimedByDate={emptyUnclaimed}
        {...callbacks}
      />
    );
    fireEvent.click(screen.getByText(/Skip this run/i));
    expect(callbacks.skipRunDay).toHaveBeenCalledWith(runDay.id);
  });

  it("template select calls overrideRunDay with the runDay's id", () => {
    const { profile, programState, callbacks, runDay } = setup();
    render(
      <DayActionSheet
        open={true}
        onClose={() => {}}
        dateKey={todayKey()}
        profile={profile}
        programState={programState}
        claimMap={emptyClaimMap}
        unclaimedByDate={emptyUnclaimed}
        {...callbacks}
      />
    );
    const select = screen.getByRole("combobox") as HTMLSelectElement;
    fireEvent.change(select, { target: { value: "tempo_20" } });
    expect(callbacks.overrideRunDay).toHaveBeenCalledWith(
      runDay.id,
      "tempo_20"
    );
  });
});

describe("DayActionSheet — terminal run states locked", () => {
  function setupWithStatus(
    status: ScheduledRunDay["status"],
    completed = false
  ) {
    const profile = makeProfile(
      Array.from({ length: 7 }, (_, i) => ({
        day: i,
        type: i === todayDow() ? ("run" as const) : ("rest" as const),
      }))
    );
    const runDay = makeRunDay({
      id: "runday_terminal",
      dayIndex: todayDow(),
      date: todayKey(),
      weekKey: todayWeekKey(),
      status,
      completed,
    });
    return {
      profile,
      runDay,
      programState: makeProgramState([runDay]),
      callbacks: commonCallbacks(),
    };
  }

  it("completed_exact (legacy doc): select disabled, no Skip / Complete buttons, 'Completed' badge", () => {
    // PR-J chunk B3d — the resolver now derives `run.isCompleted`
    // from the claim map. For legacy completed_* docs the claim
    // map carries `legacyCompleted: true` (which `computeClaims`
    // sets from `isLegacyStatus(rd.status)`); the badge surfaces
    // through that path. The status-driven select-disabled +
    // isStartable gating still keys off `getScheduledRunStatus`
    // — completed_* status means !isStartable means no buttons.
    const { profile, programState, callbacks, runDay } = setupWithStatus(
      "completed_exact",
      true
    );
    render(
      <DayActionSheet
        open={true}
        onClose={() => {}}
        dateKey={todayKey()}
        profile={profile}
        programState={programState}
        claimMap={claimMapWith([[runDay.id!, { legacyCompleted: true }]])}
        unclaimedByDate={emptyUnclaimed}
        {...callbacks}
      />
    );
    const select = screen.getByRole("combobox") as HTMLSelectElement;
    expect(select.disabled).toBe(true);
    expect(screen.queryByText(/Mark as done/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Skip this run/i)).not.toBeInTheDocument();
    expect(screen.getByText(/Completed/i)).toBeInTheDocument();
  });

  it("manual completion on planned runDay surfaces 'Marked complete' badge AND hides Mark/Skip buttons (PR-J chunks B3d + B3k)", () => {
    // The B2 writer leaves runDay.status="planned" but writes
    // manualCompletions[id]. Pre-B3d the resolver wasn't claim-map-
    // aware, so isCompleted=false → no badge AND isStartable=true →
    // Mark/Skip buttons stayed visible.
    //
    // Post-B3d:
    //   - resolver derives isCompleted via the claim map → badge shows
    //   - DayActionSheet gates buttons on `!isCompleted && isStartable`
    //     so the buttons hide once any completion source flips on.
    //
    // Post-B3k (Q2 P24):
    //   - manual completion specifically renders "Marked complete"
    //     (vs "Completed" for real / legacy) so the user can tell
    //     which source flipped the slot.
    const { profile, programState, callbacks, runDay } = setupWithStatus(
      "planned",
      false
    );
    render(
      <DayActionSheet
        open={true}
        onClose={() => {}}
        dateKey={todayKey()}
        profile={profile}
        programState={programState}
        claimMap={claimMapWith([[runDay.id!, { manualCompleted: true }]])}
        unclaimedByDate={emptyUnclaimed}
        {...callbacks}
      />
    );
    expect(screen.getByText("Marked complete")).toBeInTheDocument();
    // Sanity — the bare "Completed" label is the real-source copy
    // and should NOT appear for a manual completion.
    expect(screen.queryByText(/^Completed$/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Mark as done/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Skip this run/i)).not.toBeInTheDocument();
  });

  it("saved-run claim on planned runDay also hides Mark/Skip + shows 'Completed' (PR-J chunk B3d)", () => {
    // Same shape as the manual-completion case but driven by an
    // organic saved-run match. Both completion sources share the
    // same `isRunDayComplete` derivation, so the UI treatment is
    // uniform.
    const { profile, programState, callbacks, runDay } = setupWithStatus(
      "planned",
      false
    );
    render(
      <DayActionSheet
        open={true}
        onClose={() => {}}
        dateKey={todayKey()}
        profile={profile}
        programState={programState}
        claimMap={claimMapWith([
          [runDay.id!, { claimedSavedRunId: "saved-1" }],
        ])}
        unclaimedByDate={emptyUnclaimed}
        {...callbacks}
      />
    );
    expect(screen.getByText(/Completed/i)).toBeInTheDocument();
    expect(screen.queryByText(/Mark as done/i)).not.toBeInTheDocument();
  });

  it("skipped: select disabled, no Skip / Complete, 'Skipped' badge, but a Restore action (SESSION-RESTORE-01)", () => {
    const { profile, programState, callbacks } = setupWithStatus("skipped");
    render(
      <DayActionSheet
        open={true}
        onClose={() => {}}
        dateKey={todayKey()}
        profile={profile}
        programState={programState}
        claimMap={emptyClaimMap}
        unclaimedByDate={emptyUnclaimed}
        {...callbacks}
      />
    );
    const select = screen.getByRole("combobox") as HTMLSelectElement;
    expect(select.disabled).toBe(true);
    expect(screen.queryByText(/Mark as done/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Skip this run/i)).not.toBeInTheDocument();
    // The "Skipped" badge is the run-section status indicator.
    expect(screen.getAllByText(/Skipped/i).length).toBeGreaterThan(0);
    // SESSION-RESTORE-01: a skip is reversible — Restore is offered.
    expect(screen.getByText(/Restore to plan/i)).toBeInTheDocument();
  });

  it("SESSION-RESTORE-01: Restore on a skipped run calls restoreRunDay with the id, not a completion", () => {
    const { profile, programState, callbacks } = setupWithStatus("skipped");
    render(
      <DayActionSheet
        open={true}
        onClose={() => {}}
        dateKey={todayKey()}
        profile={profile}
        programState={programState}
        claimMap={emptyClaimMap}
        unclaimedByDate={emptyUnclaimed}
        {...callbacks}
      />
    );
    fireEvent.click(screen.getByText(/Restore to plan/i));
    expect(callbacks.restoreRunDay).toHaveBeenCalledWith("runday_terminal");
    // Restore is a status reversal only — never a mark-complete.
    expect(callbacks.markManualComplete).not.toHaveBeenCalled();
  });

  it("SESSION-RESTORE-01: a race_no_show run also offers Restore → restoreRunDay", () => {
    const { profile, programState, callbacks } =
      setupWithStatus("race_no_show");
    render(
      <DayActionSheet
        open={true}
        onClose={() => {}}
        dateKey={todayKey()}
        profile={profile}
        programState={programState}
        claimMap={emptyClaimMap}
        unclaimedByDate={emptyUnclaimed}
        {...callbacks}
      />
    );
    fireEvent.click(screen.getByText(/Restore to plan/i));
    expect(callbacks.restoreRunDay).toHaveBeenCalledWith("runday_terminal");
  });
});

// PR-D: the `race_completed_unlinked` describe block was removed
// alongside the status itself. The reconciliation pattern in
// RunSummary now writes completed_exact directly via
// completeRunDay; no intermediate state is needed.

describe("DayActionSheet — Q5 P74 same-date paradox hint (chunk B3f)", () => {
  function setupPlanned(templateId = "easy_30") {
    const profile = makeProfile(
      Array.from({ length: 7 }, (_, i) => ({
        day: i,
        type: i === todayDow() ? ("run" as const) : ("rest" as const),
      }))
    );
    const runDay = makeRunDay({
      id: "runday_paradox",
      dayIndex: todayDow(),
      date: todayKey(),
      weekKey: todayWeekKey(),
      status: "planned",
      templateId,
    });
    return {
      profile,
      programState: makeProgramState([runDay]),
      callbacks: commonCallbacks(),
      runDay,
    };
  }

  it("renders the hint when a planned slot is unclaimed AND a same-date extra exists", () => {
    // Scenario: user logged a 2km run (sub-70% threshold per Q1 P2)
    // on a day where a 5km easy run was planned. Saved run lands in
    // unclaimedByDate because the distance gate fails. Q5 P74 says
    // the sheet should surface the hint so the user can resolve it
    // with a one-tap manual completion.
    const { profile, programState, callbacks } = setupPlanned();
    const extras = new Map<string, SavedRunDoc[]>([
      [todayKey(), [savedRun({ id: "extra-undersized", distance: 2000 })]],
    ]);
    render(
      <DayActionSheet
        open={true}
        onClose={() => {}}
        dateKey={todayKey()}
        profile={profile}
        programState={programState}
        claimMap={emptyClaimMap}
        unclaimedByDate={extras}
        {...callbacks}
      />
    );
    expect(
      screen.getByText(/An extra run is logged for this date/i)
    ).toBeInTheDocument();
    // Mark complete button is still there alongside the hint.
    expect(screen.getByText(/Mark as done/i)).toBeInTheDocument();
  });

  it("does NOT render the hint when no extras exist for this date", () => {
    const { profile, programState, callbacks } = setupPlanned();
    render(
      <DayActionSheet
        open={true}
        onClose={() => {}}
        dateKey={todayKey()}
        profile={profile}
        programState={programState}
        claimMap={emptyClaimMap}
        unclaimedByDate={emptyUnclaimed}
        {...callbacks}
      />
    );
    expect(
      screen.queryByText(/An extra run is logged for this date/i)
    ).not.toBeInTheDocument();
  });

  it("does NOT render the hint on race-day slots even when an extra exists (Q1 P4 / Q2 P21 inheritance)", () => {
    // Race day is strictly real-saved-run-only. If the user runs an
    // 18km half-marathon DNF (sub-95% per Q1 P4), the slot stays
    // planned and the saved run sits as an extra. The hint must
    // suppress so we don't offer a "mark complete" path that would
    // bypass the race-day strict rule.
    const { profile, programState, callbacks } = setupPlanned("marathon_race");
    const extras = new Map<string, SavedRunDoc[]>([
      [todayKey(), [savedRun({ id: "race-dnf", distance: 18000 })]],
    ]);
    render(
      <DayActionSheet
        open={true}
        onClose={() => {}}
        dateKey={todayKey()}
        profile={profile}
        programState={programState}
        claimMap={emptyClaimMap}
        unclaimedByDate={extras}
        {...callbacks}
      />
    );
    expect(
      screen.queryByText(/An extra run is logged for this date/i)
    ).not.toBeInTheDocument();
  });

  it("hint disappears once the user taps Mark complete (claim flips, gate hides the section)", () => {
    // Sanity-check the interaction: after Mark complete the entire
    // button block hides (B3d gate `!isCompleted`); the hint hides
    // alongside it because it lives inside the same conditional.
    const { profile, programState, callbacks, runDay } = setupPlanned();
    const extras = new Map<string, SavedRunDoc[]>([
      [todayKey(), [savedRun({ id: "extra-undersized", distance: 2000 })]],
    ]);
    const { rerender } = render(
      <DayActionSheet
        open={true}
        onClose={() => {}}
        dateKey={todayKey()}
        profile={profile}
        programState={programState}
        claimMap={emptyClaimMap}
        unclaimedByDate={extras}
        {...callbacks}
      />
    );
    expect(
      screen.getByText(/An extra run is logged for this date/i)
    ).toBeInTheDocument();
    rerender(
      <DayActionSheet
        open={true}
        onClose={() => {}}
        dateKey={todayKey()}
        profile={profile}
        programState={programState}
        claimMap={claimMapWith([[runDay.id!, { manualCompleted: true }]])}
        unclaimedByDate={extras}
        {...callbacks}
      />
    );
    expect(
      screen.queryByText(/An extra run is logged for this date/i)
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/Mark as done/i)).not.toBeInTheDocument();
  });
});

describe("DayActionSheet — Q5 P86 skipped+extra reconciliation (chunk B3h)", () => {
  function setupSkipped(templateId = "easy_30") {
    const profile = makeProfile(
      Array.from({ length: 7 }, (_, i) => ({
        day: i,
        type: i === todayDow() ? ("run" as const) : ("rest" as const),
      }))
    );
    const runDay = makeRunDay({
      id: "runday_skipped_b3h",
      dayIndex: todayDow(),
      date: todayKey(),
      weekKey: todayWeekKey(),
      status: "skipped",
      templateId,
    });
    return {
      profile,
      programState: makeProgramState([runDay]),
      callbacks: commonCallbacks(),
      runDay,
    };
  }

  it("skipped slot with same-date extra surfaces hint + Mark complete (no Skip button)", () => {
    // User skipped the slot earlier in the day, then went out and
    // ran something that didn't claim the slot (e.g. sub-threshold).
    // P86 reconciliation: the sheet should let them recover by
    // marking the slot done — markManualComplete handles the two-
    // step `skipped → planned → manualCompletions` internally per
    // Q2 P20.
    const { profile, programState, callbacks } = setupSkipped();
    const extras = new Map<string, SavedRunDoc[]>([
      [todayKey(), [savedRun({ id: "extra-after-skip", distance: 2000 })]],
    ]);
    render(
      <DayActionSheet
        open={true}
        onClose={() => {}}
        dateKey={todayKey()}
        profile={profile}
        programState={programState}
        claimMap={emptyClaimMap}
        unclaimedByDate={extras}
        {...callbacks}
      />
    );
    expect(
      screen.getByText(/An extra run is logged for this date/i)
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Mark this skipped slot as done/i)
    ).toBeInTheDocument();
    expect(screen.getByText(/Mark as done/i)).toBeInTheDocument();
    // Skip button is gone — slot is already skipped.
    expect(screen.queryByText(/Skip this run/i)).not.toBeInTheDocument();
  });

  it("Mark complete on a skipped+extra slot calls markManualComplete (writer handles the two-step)", () => {
    const { profile, programState, callbacks, runDay } = setupSkipped();
    const extras = new Map<string, SavedRunDoc[]>([
      [todayKey(), [savedRun({ id: "extra-after-skip" })]],
    ]);
    render(
      <DayActionSheet
        open={true}
        onClose={() => {}}
        dateKey={todayKey()}
        profile={profile}
        programState={programState}
        claimMap={emptyClaimMap}
        unclaimedByDate={extras}
        {...callbacks}
      />
    );
    fireEvent.click(screen.getByText(/Mark as done/i));
    // markManualComplete is the same writer used for planned slots;
    // it transitions `skipped → planned` first then writes the
    // manualCompletions map (Q2 P20 / useProgram L887-895).
    expect(callbacks.markManualComplete).toHaveBeenCalledWith(runDay.id);
  });

  it("skipped slot WITHOUT a same-date extra stays locked (no actions surface)", () => {
    // Sanity check the gate — the P86 hint only surfaces when both
    // conditions hold. A plain skipped slot keeps its terminal-state
    // treatment: locked badge, no actions.
    const { profile, programState, callbacks } = setupSkipped();
    render(
      <DayActionSheet
        open={true}
        onClose={() => {}}
        dateKey={todayKey()}
        profile={profile}
        programState={programState}
        claimMap={emptyClaimMap}
        unclaimedByDate={emptyUnclaimed}
        {...callbacks}
      />
    );
    expect(
      screen.queryByText(/An extra run is logged for this date/i)
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/Mark as done/i)).not.toBeInTheDocument();
  });

  it("race-day skipped slot with extra still suppresses the P86 path (Q1 P4 / Q2 P21)", () => {
    // Race-day completion is strictly real-saved-run-only. Even when
    // a saved race-day run exists but failed strict-95% (so it sits
    // as an extra), the user cannot manually mark the race-day slot
    // as done. Gate is in the visibility condition itself — both
    // hint and Mark complete suppress.
    const { profile, programState, callbacks } = setupSkipped("marathon_race");
    const extras = new Map<string, SavedRunDoc[]>([
      [todayKey(), [savedRun({ id: "race-dnf", distance: 18000 })]],
    ]);
    render(
      <DayActionSheet
        open={true}
        onClose={() => {}}
        dateKey={todayKey()}
        profile={profile}
        programState={programState}
        claimMap={emptyClaimMap}
        unclaimedByDate={extras}
        {...callbacks}
      />
    );
    expect(
      screen.queryByText(/An extra run is logged for this date/i)
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/Mark as done/i)).not.toBeInTheDocument();
  });
});

describe("DayActionSheet — Q2 P21 race-day Mark complete suppression (chunk B3j)", () => {
  function setupPlannedRace() {
    const profile = makeProfile(
      Array.from({ length: 7 }, (_, i) => ({
        day: i,
        type: i === todayDow() ? ("run" as const) : ("rest" as const),
      }))
    );
    const runDay = makeRunDay({
      id: "runday_race_b3j",
      dayIndex: todayDow(),
      date: todayKey(),
      weekKey: todayWeekKey(),
      status: "planned",
      templateId: "marathon_race",
    });
    return {
      profile,
      programState: makeProgramState([runDay]),
      callbacks: commonCallbacks(),
      runDay,
    };
  }

  it("race-day planned slot hides Mark complete (manual) — DNF + DNS stay visible", () => {
    // Q1 P4 / Q2 P21: race-day completion is strictly real-saved-
    // run-only (≥95% planned distance). Manual override would
    // bypass the strict rule AND incorrectly trigger recovery
    // entry. Pre-B3j the button was visible; B3j hides it.
    // Skip stays available — Q1 P7 (skip is reversible).
    //
    // Run8 PR1d: the generic "Skip this run" button is replaced by
    // race-aware DNF / DNS variants for templateId === "race". Both
    // call skipRunDay (the state machine doesn't distinguish), the
    // split is UX-only.
    const { profile, programState, callbacks } = setupPlannedRace();
    render(
      <DayActionSheet
        open={true}
        onClose={() => {}}
        dateKey={todayKey()}
        profile={profile}
        programState={programState}
        claimMap={emptyClaimMap}
        unclaimedByDate={emptyUnclaimed}
        {...callbacks}
      />
    );
    expect(screen.queryByText(/Mark as done/i)).not.toBeInTheDocument();
    // Race-day skip — the generic "Skip this run" no longer renders;
    // the two race-aware variants do.
    expect(screen.queryByText(/Skip this run/i)).not.toBeInTheDocument();
    expect(
      screen.getByText(/DNF: started but didn’t finish/i)
    ).toBeInTheDocument();
    expect(screen.getByText(/DNS: didn’t start/i)).toBeInTheDocument();
  });

  it("race-day DNF + DNS buttons both call skipRunDay with the runDay id", () => {
    // Race-day variant is UX-only; both buttons fire the same
    // skipRunDay transition. The test pins that contract so a future
    // refactor doesn't silently wire DNS into a different action.
    const { profile, programState, callbacks, runDay } = setupPlannedRace();
    render(
      <DayActionSheet
        open={true}
        onClose={() => {}}
        dateKey={todayKey()}
        profile={profile}
        programState={programState}
        claimMap={emptyClaimMap}
        unclaimedByDate={emptyUnclaimed}
        {...callbacks}
      />
    );
    fireEvent.click(screen.getByText(/DNF: started but didn’t finish/i));
    expect(callbacks.skipRunDay).toHaveBeenCalledWith(runDay.id);

    cleanup();
    render(
      <DayActionSheet
        open={true}
        onClose={() => {}}
        dateKey={todayKey()}
        profile={profile}
        programState={programState}
        claimMap={emptyClaimMap}
        unclaimedByDate={emptyUnclaimed}
        {...callbacks}
      />
    );
    fireEvent.click(screen.getByText(/DNS: didn’t start/i));
    expect(callbacks.skipRunDay).toHaveBeenCalledTimes(2);
    expect(callbacks.skipRunDay).toHaveBeenLastCalledWith(runDay.id);
  });

  it("race-day planned slot suppresses Mark complete even when a same-date extra exists", () => {
    // Real edge: user runs a sub-95% race-day distance (DNF). The
    // saved run lands as an extra (didn't clear Q1 P4 strict gate).
    // The hint suppression we landed in B3f keeps the hint hidden;
    // B3j extends the suppression to the Mark complete button so
    // the user can't bypass via the planned race-day surface either.
    const { profile, programState, callbacks } = setupPlannedRace();
    const extras = new Map<string, SavedRunDoc[]>([
      [todayKey(), [savedRun({ id: "race-dnf", distance: 18000 })]],
    ]);
    render(
      <DayActionSheet
        open={true}
        onClose={() => {}}
        dateKey={todayKey()}
        profile={profile}
        programState={programState}
        claimMap={emptyClaimMap}
        unclaimedByDate={extras}
        {...callbacks}
      />
    );
    expect(screen.queryByText(/Mark as done/i)).not.toBeInTheDocument();
    expect(
      screen.queryByText(/An extra run is logged for this date/i)
    ).not.toBeInTheDocument();
  });

  it("non-race templates keep Mark complete visible (sanity — gate is specific to template type === 'race')", () => {
    // The B3j gate must not over-fire. A planned easy_30 / tempo /
    // long slot continues to show Mark complete as before.
    const profile = makeProfile(
      Array.from({ length: 7 }, (_, i) => ({
        day: i,
        type: i === todayDow() ? ("run" as const) : ("rest" as const),
      }))
    );
    const runDay = makeRunDay({
      id: "runday_easy_control",
      dayIndex: todayDow(),
      date: todayKey(),
      weekKey: todayWeekKey(),
      status: "planned",
      templateId: "easy_30",
    });
    render(
      <DayActionSheet
        open={true}
        onClose={() => {}}
        dateKey={todayKey()}
        profile={profile}
        programState={makeProgramState([runDay])}
        claimMap={emptyClaimMap}
        unclaimedByDate={emptyUnclaimed}
        {...commonCallbacks()}
      />
    );
    expect(screen.getByText(/Mark as done/i)).toBeInTheDocument();
  });
});

/** The day's lift as Home hands it to the sheet: the plan's first, by
 *  its marks (done, skipped, or to do). */
function sheetLift(programState: ProgramState): ResolvedLift {
  const workout = programState.workouts[0];
  const status = workout.completed
    ? "completed"
    : workout.skipped
      ? "skipped"
      : "planned";
  return {
    index: 0,
    workout,
    status,
    isTerminal: status !== "planned",
    isStartable: status === "planned",
  };
}

describe("DayActionSheet — lift section", () => {
  /* The sheet acts on the lift Home's week lays on the day
     (`manageLiftOn`), which Home hands it; these give it that lift. */
  function setup(workoutOverrides: Partial<WorkoutDay> = {}) {
    const profile = makeProfile(
      Array.from({ length: 7 }, (_, i) => ({
        day: i,
        type: i === todayDow() ? ("lift" as const) : ("rest" as const),
      }))
    );
    const programState = makeProgramState([], [makeWorkout(workoutOverrides)]);
    return {
      profile,
      programState,
      callbacks: commonCallbacks(),
      lift: sheetLift(programState),
    };
  }

  it("planned lift: renders 'Skip this lift' button", () => {
    const { profile, programState, callbacks, lift } = setup();
    render(
      <DayActionSheet
        open={true}
        onClose={() => {}}
        dateKey={todayKey()}
        profile={profile}
        programState={programState}
        lift={lift}
        claimMap={emptyClaimMap}
        unclaimedByDate={emptyUnclaimed}
        {...callbacks}
      />
    );
    expect(screen.getByText(/Skip this lift/i)).toBeInTheDocument();
  });

  it("Skip this lift calls skipWorkoutDay with the lift index", () => {
    const { profile, programState, callbacks, lift } = setup();
    render(
      <DayActionSheet
        open={true}
        onClose={() => {}}
        dateKey={todayKey()}
        profile={profile}
        programState={programState}
        lift={lift}
        claimMap={emptyClaimMap}
        unclaimedByDate={emptyUnclaimed}
        {...callbacks}
      />
    );
    fireEvent.click(screen.getByText(/Skip this lift/i));
    expect(callbacks.skipWorkoutDay).toHaveBeenCalledWith(0);
  });

  it("completed lift: 'Completed' badge, no Skip button", () => {
    const { profile, programState, callbacks, lift } = setup({
      completed: true,
    });
    render(
      <DayActionSheet
        open={true}
        onClose={() => {}}
        dateKey={todayKey()}
        profile={profile}
        programState={programState}
        lift={lift}
        claimMap={emptyClaimMap}
        unclaimedByDate={emptyUnclaimed}
        {...callbacks}
      />
    );
    expect(screen.queryByText(/Skip this lift/i)).not.toBeInTheDocument();
    expect(screen.getByText(/Completed/i)).toBeInTheDocument();
  });

  it("gives the lift its reason behind 'Why this session', with the plan's rules", async () => {
    const { profile, programState, callbacks, lift } = setup();
    programState.weekNumber = 3;
    programState.currentPhase = "progression";
    programState.primaryGoal = "strength";
    // Three days and an intermediate's level: a lighter week comes next.
    const [first] = programState.workouts;
    programState.workouts = [
      first,
      { ...first, dayName: "B" },
      { ...first, dayName: "C" },
    ];
    render(
      <DayActionSheet
        open={true}
        onClose={() => {}}
        dateKey={todayKey()}
        profile={{ ...profile!, experience: "intermediate" }}
        programState={programState}
        lift={lift}
        claimMap={emptyClaimMap}
        unclaimedByDate={emptyUnclaimed}
        {...callbacks}
      />
    );
    const actions = screen.getByRole("region", { name: "Lift actions" });
    // Closed until asked for.
    expect(screen.queryByText(/built for strength/)).toBeNull();
    fireEvent.click(
      within(actions).getByRole("button", { name: "Why this session" })
    );
    const why = await screen.findByRole(
      "dialog",
      { name: "Why this session" },
      { timeout: 5000 }
    );
    expect(why).toHaveTextContent(
      "This session is built for strength: heavier main lifts for lower reps."
    );
    expect(why).toHaveTextContent(
      "This is the last full week before a lighter one, planned for next week."
    );
    expect(why).toHaveTextContent("How your plan works");
  });

  it("offers no reason it cannot place in the programme", () => {
    const { profile, programState, callbacks, lift } = setup();
    programState.weekNumber = 0;
    render(
      <DayActionSheet
        open={true}
        onClose={() => {}}
        dateKey={todayKey()}
        profile={profile}
        programState={programState}
        lift={lift}
        claimMap={emptyClaimMap}
        unclaimedByDate={emptyUnclaimed}
        {...callbacks}
      />
    );
    expect(screen.getByText(/Skip this lift/i)).toBeInTheDocument();
    expect(screen.queryByText("Why this session")).not.toBeInTheDocument();
  });

  it("skipped lift: 'Skipped' badge, no Skip button", () => {
    const { profile, programState, callbacks, lift } = setup({ skipped: true });
    render(
      <DayActionSheet
        open={true}
        onClose={() => {}}
        dateKey={todayKey()}
        profile={profile}
        programState={programState}
        lift={lift}
        claimMap={emptyClaimMap}
        unclaimedByDate={emptyUnclaimed}
        {...callbacks}
      />
    );
    expect(screen.queryByText(/Skip this lift/i)).not.toBeInTheDocument();
    expect(screen.getAllByText(/Skipped/i).length).toBeGreaterThan(0);
  });
});

describe("DayActionSheet — scope (Run tab shows run only)", () => {
  // A hybrid day: today has BOTH a planned run and a planned lift.
  function setupHybrid() {
    const profile = makeProfile(
      Array.from({ length: 7 }, (_, i) => ({
        day: i,
        type: i === todayDow() ? ("both" as const) : ("rest" as const),
      }))
    );
    const runDay = makeRunDay({
      id: "runday_target",
      dayIndex: todayDow(),
      date: todayKey(),
      weekKey: todayWeekKey(),
      status: "planned",
    });
    const programState = makeProgramState([runDay], [makeWorkout()]);
    return {
      profile,
      programState,
      callbacks: commonCallbacks(),
      lift: sheetLift(programState),
    };
  }

  it("default (day) scope on a hybrid day shows BOTH run and lift", () => {
    const { profile, programState, callbacks, lift } = setupHybrid();
    render(
      <DayActionSheet
        open={true}
        onClose={() => {}}
        dateKey={todayKey()}
        profile={profile}
        programState={programState}
        lift={lift}
        claimMap={emptyClaimMap}
        unclaimedByDate={emptyUnclaimed}
        {...callbacks}
      />
    );
    expect(screen.getByText("Manage day")).toBeInTheDocument();
    expect(screen.getByText(/Skip this run/i)).toBeInTheDocument();
    expect(screen.getByText(/Skip this lift/i)).toBeInTheDocument();
  });

  it('scope="run" on the same hybrid day shows ONLY the run block', () => {
    const { profile, programState, callbacks, lift } = setupHybrid();
    render(
      <DayActionSheet
        open={true}
        onClose={() => {}}
        dateKey={todayKey()}
        scope="run"
        profile={profile}
        programState={programState}
        lift={lift}
        claimMap={emptyClaimMap}
        unclaimedByDate={emptyUnclaimed}
        {...callbacks}
      />
    );
    // Run-scoped header + run actions present…
    expect(screen.getByText("Manage run")).toBeInTheDocument();
    expect(screen.getByText(/Skip this run/i)).toBeInTheDocument();
    // …and the lift block is fully suppressed (no "Skip this lift", no
    // workout name) so the Run tab stays sport-consistent.
    expect(screen.queryByText(/Skip this lift/i)).not.toBeInTheDocument();
    expect(screen.queryByText("Push")).not.toBeInTheDocument();
  });
});

describe("DayActionSheet — RUN-RACE-GUARD-01 (race identity immutable)", () => {
  function renderSheet(runDay: ScheduledRunDay) {
    const profile = makeProfile(
      Array.from({ length: 7 }, (_, i) => ({
        day: i,
        type: i === todayDow() ? ("run" as const) : ("rest" as const),
      }))
    );
    const callbacks = commonCallbacks();
    render(
      <DayActionSheet
        open={true}
        onClose={() => {}}
        dateKey={todayKey()}
        profile={profile}
        programState={makeProgramState([runDay])}
        claimMap={emptyClaimMap}
        unclaimedByDate={emptyUnclaimed}
        {...callbacks}
      />
    );
    return callbacks;
  }

  it("a planned race locks the template select and hides Mark as done", () => {
    renderSheet(
      makeRunDay({
        id: "runday_race",
        dayIndex: todayDow(),
        date: todayKey(),
        weekKey: todayWeekKey(),
        status: "planned",
        templateId: "marathon_race",
        type: "race",
      })
    );
    const select = screen.getByRole("combobox") as HTMLSelectElement;
    expect(select.disabled).toBe(true);
    expect(select.getAttribute("aria-label")).toMatch(/template locked/i);
    expect(screen.getByText(/keeps its template/i)).toBeInTheDocument();
    expect(screen.queryByText(/Mark as done/i)).not.toBeInTheDocument();
  });

  it("a race overridden to an easy template STILL locks (bypass closed)", () => {
    // The exact bypass: templateId was swapped to easy_30, but `type`
    // stays "race" — the immutable identity keeps it locked.
    renderSheet(
      makeRunDay({
        id: "runday_race_overridden",
        dayIndex: todayDow(),
        date: todayKey(),
        weekKey: todayWeekKey(),
        status: "planned",
        templateId: "easy_30",
        userOverride: "easy_30",
        type: "race",
      })
    );
    const select = screen.getByRole("combobox") as HTMLSelectElement;
    expect(select.disabled).toBe(true);
    expect(screen.queryByText(/Mark as done/i)).not.toBeInTheDocument();
  });

  it("an ordinary planned run omits race templates from its swap picker and uses flat DS cards", () => {
    renderSheet(
      makeRunDay({
        id: "runday_easy_swap",
        dayIndex: todayDow(),
        date: todayKey(),
        weekKey: todayWeekKey(),
        status: "planned",
        templateId: "easy_30",
        type: "easy",
      })
    );
    const select = screen.getByRole("combobox") as HTMLSelectElement;
    const optionValues = Array.from(select.options).map((o) => o.value);
    expect(optionValues).toContain("easy_30");
    expect(optionValues).not.toContain("5k_race");
    expect(optionValues).not.toContain("marathon_race");

    const runCard = screen.getByRole("region", { name: "Run actions" });
    expect(runCard.getAttribute("style") ?? "").not.toContain(
      "linear-gradient"
    );
  });
});

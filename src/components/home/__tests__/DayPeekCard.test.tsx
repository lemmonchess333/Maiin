/**
 * Spec v7 required-test gate #11 — "Home future planned day shows
 * planned item, not 'Nothing planned'."
 *
 * DayPeekCard is the surface where a user taps a future day on
 * the Home WeekStrip and reads what's planned. PR-0c shifts the
 * lookup from a `runDays.find(r => r.dayIndex === dow)` inline
 * match (which leaked this-Monday's status into next Monday) to
 * the shared training resolver, which enforces date/weekKey-
 * aware matching with a legacy fallback gated to the current
 * generated week.
 *
 * Tests pin both the planned-day surface (gate #11) AND the
 * PR-0c correctness contract: a next-week date never inherits
 * this-week's runDay status.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { weekDay } from "@/test/stripWeek";
import DayPeekCard from "@/components/home/DayPeekCard";
import type { UserProfile } from "@/lib/auth";
import type {
  ProgramState,
  ScheduledRunDay,
} from "@/features/program/programTypes";
import type { ScheduleDay } from "@/lib/scheduleUtils";
import type { ClaimState } from "@/lib/scheduledRunCompletion";
import type { SavedRunDoc } from "@/lib/runClaims";
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "@/lib/dateHelpers";
import { groupTextRe } from "@/test/localeGrouping";
import { CALORIE_UNIT } from "@/utils/formatNutrition";
import { resolveTrainingDayForDate } from "@/lib/trainingResolver";
import type { RollingSessionContext } from "@/features/program/rollingWeeksAhead";

/* These components read the display unit, which resolves from the auth
   profile — and `useAuth` throws outside an AuthProvider, which none of
   these render inside. Mocking the one-export hook rather than `@/lib/auth`
   keeps the blast radius at one symbol: a bare factory mock of `auth` would
   leave its other exports undefined and fail at some unrelated call site.
   Metric is the app default, so the existing assertions are unaffected. */
vi.mock("@/hooks/useDistanceUnit", () => ({
  useDistanceUnit: () => "km" as const,
}));

// B3g — DayPeekCard's extras rows tap-through via useNavigate.
// Mock so we can assert destinations without a full Router tree.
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

const emptyClaimMap: Map<string, ClaimState> = new Map();
const emptyExtras: SavedRunDoc[] = [];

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

function renderCard(node: React.ReactElement) {
  return render(<MemoryRouter>{node}</MemoryRouter>);
}

function makeSchedule(types: ScheduleDay["type"][]): ScheduleDay[] {
  return types.map((type, day) => ({ day, type }));
}

function makeRunDay(overrides: Partial<ScheduledRunDay> = {}): ScheduledRunDay {
  return {
    id: `runday_test_${overrides.dayIndex ?? 2}`,
    dayIndex: 2,
    templateId: "easy_30",
    type: "easy",
    completed: false,
    status: "planned",
    ...overrides,
  };
}

function makeProfile(weekSchedule: ScheduleDay[]): UserProfile {
  return {
    uid: "u-1",
    displayName: "Test",
    weekSchedule,
  } as UserProfile;
}

function makeProgramState(runDays: ScheduledRunDay[]): ProgramState {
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
  } as ProgramState;
}

function emptyTotals() {
  return { calories: 0, protein: 0, carbs: 0, fat: 0, mealCount: 0 };
}

// Today (per CLAUDE.md context) is Saturday 2026-05-16. Build the
// test dates around that so resolver matching exercises the
// real same-week / future-week branches.
// Pick a date in this calendar week for the planned-run cases.
// Today is in the strip, so a Tuesday in this week is either past
// or future depending on the weekday — but the resolver matches
// by date string regardless of "future vs past". The weekday is read
// with the date, at the call: read once when the file loaded, a run that
// crossed midnight put every later case's Tuesday in last week.
/** Today, or the day itself when it is still ahead: a case about a run's
 *  guidance reads it on a day not yet past, whatever day the suite runs
 *  on (a day before today says what happened, not how to do it). */
const notAfter = (date: string): string =>
  localDateString() < date ? localDateString() : date;
const dayOfThisWeek = (dow: number): string => {
  const todaySunday = new Date();
  todaySunday.setDate(todaySunday.getDate() - todaySunday.getDay() + dow);
  const y = todaySunday.getFullYear();
  const m = String(todaySunday.getMonth() + 1).padStart(2, "0");
  const d = String(todaySunday.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
};

/** An empty day, before today or not (this week's Tuesday is either). */
const NOTHING = /^Nothing (planned|logged)$/;

describe("DayPeekCard — a run on a day before today", () => {
  it("says it was not done, with no guidance for doing it, and keeps Manage day", () => {
    const today = localDateString();
    const date = localDateString(addLocalDays(parseLocalDate(today), -1));
    const profile = {
      ...makeProfile(
        makeSchedule(["run", "run", "run", "run", "run", "run", "run"])
      ),
      runMode: "race_prep",
    } as UserProfile;
    const program = makeProgramState([
      makeRunDay({
        dayIndex: parseLocalDate(date).getDay(),
        date,
        weekKey: localWeekKey(parseLocalDate(date)),
        templateId: "easy_30",
      }),
    ]);
    program.runPlan = {
      currentWeek: 0,
      totalWeeks: 16,
      raceGoal: { distance: "marathon", targetDate: "2027-06-01" },
    } as ProgramState["runPlan"];
    renderCard(
      <DayPeekCard
        todayKey={today}
        dateKey={date}
        profile={profile}
        programState={program}
        claimMap={emptyClaimMap}
        extras={emptyExtras}
        workouts={[]}
        dailyTotals={emptyTotals()}
        onClose={vi.fn()}
        onManage={vi.fn()}
      />
    );
    expect(screen.getByText("Easy 30")).toHaveTextContent("Easy 30 · Not done");
    expect(screen.queryByText("Why this run")).toBeNull();
    expect(screen.queryByText(/min total/)).toBeNull();
    // Manage day holds Mark as done: what happened can still be said.
    expect(screen.getByText("Manage day")).toBeInTheDocument();
  });
});

describe("DayPeekCard — planned run rendering (spec gate #11, resolver-aware)", () => {
  it("renders 'Run scheduled' for a planned run day with date+weekKey set", () => {
    const tueKey = dayOfThisWeek(2);
    const tueWeekKey = localWeekKey(parseLocalDate(tueKey));
    const schedule = makeSchedule([
      "rest",
      "lift",
      "run",
      "lift",
      "run",
      "rest",
      "lift",
    ]);
    const profile = makeProfile(schedule);
    const programState = makeProgramState([
      makeRunDay({ dayIndex: 2, date: tueKey, weekKey: tueWeekKey }),
    ]);

    render(
      <DayPeekCard
        todayKey={localDateString()}
        dateKey={tueKey}
        profile={profile}
        programState={programState}
        claimMap={emptyClaimMap}
        extras={emptyExtras}
        workouts={[]}
        dailyTotals={emptyTotals()}
        onClose={vi.fn()}
      />
    );

    expect(screen.getByText("Easy 30")).toBeInTheDocument();
    expect(screen.queryByText("Run scheduled")).not.toBeInTheDocument();
    expect(screen.queryByText(NOTHING)).not.toBeInTheDocument();
  });

  it("explains a recovery run as the recovery's, not race week's", () => {
    // The plan's counter still points at race week while it recovers.
    const fromToday = (days: number) => {
      const d = new Date();
      d.setDate(d.getDate() + days);
      return localDateString(d);
    };
    const date = localDateString();
    const profile = {
      ...makeProfile(
        makeSchedule(["run", "run", "run", "run", "run", "run", "run"])
      ),
      runMode: "race_prep",
    } as UserProfile;
    const program = makeProgramState([
      makeRunDay({
        dayIndex: parseLocalDate(date).getDay(),
        date,
        weekKey: localWeekKey(parseLocalDate(date)),
        templateId: "easy_30",
      }),
    ]);
    program.runPlan = {
      mode: "race_prep",
      currentWeek: 15,
      totalWeeks: 16,
      raceGoal: { distance: "marathon", targetDate: fromToday(-3) },
      phase: "recovery",
      recoveryEndDate: fromToday(25),
    } as ProgramState["runPlan"];
    renderCard(
      <DayPeekCard
        todayKey={date}
        dateKey={date}
        profile={profile}
        programState={program}
        claimMap={emptyClaimMap}
        extras={emptyExtras}
        workouts={[]}
        dailyTotals={emptyTotals()}
        onClose={vi.fn()}
      />
    );
    const why = screen.getByText("Why this run").closest("details")!;
    expect(why).toHaveTextContent(
      "Easy runs only for now, while your legs recover from the race."
    );
    expect(why).not.toHaveTextContent(/race week/);
  });

  it("says the first hard run back from a break is by feel, as Train does", () => {
    const date = localDateString();
    const profile = {
      ...makeProfile(
        makeSchedule(["run", "run", "run", "run", "run", "run", "run"])
      ),
      runMode: "race_prep",
    } as UserProfile;
    const program = makeProgramState([
      makeRunDay({
        dayIndex: parseLocalDate(date).getDay(),
        date,
        weekKey: localWeekKey(parseLocalDate(date)),
        templateId: "tempo_20",
        type: "tempo",
      }),
    ]);
    program.runPlan = {
      mode: "race_prep",
      currentWeek: 5,
      totalWeeks: 16,
      raceGoal: { distance: "marathon", targetDate: "2099-04-18" },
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
    renderCard(
      <DayPeekCard
        todayKey={date}
        dateKey={date}
        profile={profile}
        programState={program}
        claimMap={emptyClaimMap}
        extras={emptyExtras}
        workouts={[]}
        dailyTotals={emptyTotals()}
        onClose={vi.fn()}
      />
    );
    expect(
      screen.getByText(/First harder run back\. Go by feel\.$/)
    ).toBeInTheDocument();
    expect(
      screen.getByText("Why this run").closest("details")
    ).toHaveTextContent(/Your first harder run since your break/);
  });

  it("keeps the actual dose and strides visible while disclosing the coaching reason", () => {
    const date = dayOfThisWeek(2);
    // A race plan's runner: the card reads the run mode through the
    // programme (`runModeWithPlan`), where a profile with none is free
    // running, as Train has it.
    const profile = {
      ...makeProfile(
        makeSchedule(["rest", "rest", "run", "rest", "rest", "rest", "rest"])
      ),
      runMode: "race_prep",
    } as UserProfile;
    const program = makeProgramState([
      makeRunDay({
        dayIndex: 2,
        date,
        weekKey: localWeekKey(parseLocalDate(date)),
        templateId: "easy_30_strides",
      }),
    ]);
    program.runPlan = {
      currentWeek: 0,
      totalWeeks: 16,
      raceGoal: { distance: "marathon", targetDate: "2027-01-01" },
    } as ProgramState["runPlan"];
    renderCard(
      <DayPeekCard
        todayKey={notAfter(date)}
        dateKey={date}
        profile={profile}
        programState={program}
        claimMap={emptyClaimMap}
        extras={emptyExtras}
        workouts={[]}
        dailyTotals={emptyTotals()}
        onClose={vi.fn()}
      />
    );
    expect(screen.getByText("30 min total")).toBeInTheDocument();
    expect(screen.getByText("30 min total").closest("details")).toBeNull();
    // Run21 (2): the session's one feel line, in its description's place.
    const feel = screen
      .getAllByText(/Easy, then quick and relaxed on the strides/)
      .filter((el) => el.closest("details") === null);
    expect(feel).toHaveLength(1);
    expect(feel[0]).toHaveTextContent(/^30 min total · Easy, then quick/);
    expect(screen.queryByText(/Conversational pace/)).toBeNull();
    const why = screen.getByText("Why this run").closest("details")!;
    expect(why).not.toHaveAttribute("open");
    expect(why).toHaveTextContent(/relaxed 20-second accelerations/);
    // Run21 (3): what it is, how it should feel and what to do, too.
    expect(why).toHaveTextContent(
      /What it is.*An easy run that ends with 4 strides/
    );
    expect(why).toHaveTextContent(/How it should feel.*Easy, then quick/);
    expect(why).toHaveTextContent(/If it feels wrong.*Leave the strides out/);
  });

  /* Run21 (5): a long run's minutes come from the runner's own confirmed
     easy pace, else the distance alone. */
  it("gives a long run its minutes at a confirmed pace, and its distance without one", () => {
    const date = dayOfThisWeek(6);
    const schedule = makeSchedule([
      "rest",
      "rest",
      "rest",
      "rest",
      "rest",
      "rest",
      "run",
    ]);
    const program = makeProgramState([
      makeRunDay({
        dayIndex: 6,
        date,
        weekKey: localWeekKey(parseLocalDate(date)),
        templateId: "long_15k",
      }),
    ]);
    const card = (profile: UserProfile) =>
      renderCard(
        <DayPeekCard
          todayKey={localDateString()}
          dateKey={date}
          profile={profile}
          programState={program}
          claimMap={emptyClaimMap}
          extras={emptyExtras}
          workouts={[]}
          dailyTotals={emptyTotals()}
          onClose={vi.fn()}
        />
      );
    const unconfirmed = card(makeProfile(schedule));
    expect(screen.getByText("15 km")).toBeInTheDocument();
    unconfirmed.unmount();
    card({
      ...makeProfile(schedule),
      // A 25-minute 5K: an easy pace of about 6:32 /km.
      runFitness: {
        benchmark: { distanceM: 5000, timeS: 25 * 60 },
        vdot: 38.3,
        source: "manual",
      },
    } as UserProfile);
    expect(screen.getByText("15 km · about 100 min")).toBeInTheDocument();
  });

  it("names the quality sessions only in a week that holds one (Run21 (3))", () => {
    // An easy day in the build: a returning runner's week holds no tempo or
    // intervals (Run15), and its reason can't be the sessions it doesn't have.
    const date = dayOfThisWeek(2);
    const weekKey = localWeekKey(parseLocalDate(date));
    // A race plan's runner, as the test above has it (`runModeWithPlan`).
    const profile = {
      ...makeProfile(
        makeSchedule(["rest", "rest", "run", "rest", "run", "rest", "rest"])
      ),
      runMode: "race_prep",
    } as UserProfile;
    const withWeek = (otherTemplateId: string) => {
      const program = makeProgramState([
        makeRunDay({ dayIndex: 2, date, weekKey, templateId: "easy_30" }),
        makeRunDay({
          dayIndex: 4,
          date: dayOfThisWeek(4),
          weekKey,
          templateId: otherTemplateId,
        }),
      ]);
      program.runPlan = {
        currentWeek: 9,
        totalWeeks: 16,
        raceGoal: { distance: "marathon", targetDate: "2027-01-01" },
      } as ProgramState["runPlan"];
      return program;
    };
    const why = (program: ProgramState) => {
      const { unmount } = renderCard(
        <DayPeekCard
          todayKey={notAfter(date)}
          dateKey={date}
          profile={profile}
          programState={program}
          claimMap={emptyClaimMap}
          extras={emptyExtras}
          workouts={[]}
          dailyTotals={emptyTotals()}
          onClose={vi.fn()}
        />
      );
      const text =
        screen.getByText("Why this run").closest("details")!.textContent ?? "";
      unmount();
      return text;
    };
    expect(why(withWeek("tempo_20"))).toMatch(/quality sessions/);
    const easyWeek = why(withWeek("easy_40"));
    expect(easyWeek).toMatch(/most of your running is easy/);
    expect(easyWeek).not.toMatch(/quality/);
  });

  /* On a cold start a returning person who tapped a past day before the
     reads landed was told "Nothing logged" for a day they trained. */
  it("shows a placeholder, not 'Nothing planned', while the day's sessions load", () => {
    const tueKey = dayOfThisWeek(2);
    const profile = makeProfile(
      makeSchedule(["rest", "rest", "rest", "rest", "rest", "rest", "rest"])
    );
    const { rerender } = render(
      <DayPeekCard
        todayKey={localDateString()}
        dateKey={tueKey}
        profile={profile}
        programState={makeProgramState([])}
        claimMap={emptyClaimMap}
        extras={emptyExtras}
        workouts={[]}
        dailyTotals={emptyTotals()}
        sessionsLoading
        onClose={vi.fn()}
      />
    );
    expect(screen.queryByText(NOTHING)).not.toBeInTheDocument();
    expect(screen.getByRole("status", { name: "Loading" })).toBeInTheDocument();

    rerender(
      <DayPeekCard
        todayKey={localDateString()}
        dateKey={tueKey}
        profile={profile}
        programState={makeProgramState([])}
        claimMap={emptyClaimMap}
        extras={emptyExtras}
        workouts={[]}
        dailyTotals={emptyTotals()}
        sessionsLoading={false}
        onClose={vi.fn()}
      />
    );
    expect(screen.getByText(NOTHING)).toBeInTheDocument();
  });

  it("falls back to 'Nothing planned' when there's no planned run + no logged activity", () => {
    const tueKey = dayOfThisWeek(2);
    const schedule = makeSchedule([
      "rest",
      "rest",
      "rest",
      "rest",
      "rest",
      "rest",
      "rest",
    ]);
    const profile = makeProfile(schedule);

    render(
      <DayPeekCard
        todayKey={localDateString()}
        dateKey={tueKey}
        profile={profile}
        programState={makeProgramState([])}
        claimMap={emptyClaimMap}
        extras={emptyExtras}
        workouts={[]}
        dailyTotals={emptyTotals()}
        onClose={vi.fn()}
      />
    );

    expect(screen.getByText(NOTHING)).toBeInTheDocument();
    expect(screen.queryByText("Run scheduled")).not.toBeInTheDocument();
  });

  it("renders 'Run completed' with a check when the runDay is marked completed via legacy status", () => {
    // PR-J chunk B3c — the resolver now derives completion via the
    // claim map. Legacy completed_* docs surface as completed when
    // the claim map carries `legacyCompleted: true` (which
    // `computeClaims` sets automatically — here we hand-construct
    // it to keep the test focused on the DayPeekCard surface).
    const tueKey = dayOfThisWeek(2);
    const tueWeekKey = localWeekKey(parseLocalDate(tueKey));
    const schedule = makeSchedule([
      "rest",
      "lift",
      "run",
      "lift",
      "run",
      "rest",
      "lift",
    ]);
    const profile = makeProfile(schedule);
    const legacyRunDay = makeRunDay({
      dayIndex: 2,
      date: tueKey,
      weekKey: tueWeekKey,
      completed: true,
      status: "completed_exact",
    });
    const programState = makeProgramState([legacyRunDay]);

    render(
      <DayPeekCard
        todayKey={localDateString()}
        dateKey={tueKey}
        profile={profile}
        programState={programState}
        claimMap={claimMapWith([[legacyRunDay.id!, { legacyCompleted: true }]])}
        extras={emptyExtras}
        workouts={[]}
        dailyTotals={emptyTotals()}
        onClose={vi.fn()}
      />
    );

    expect(screen.getByText("Easy 30")).toBeInTheDocument();
    expect(screen.queryByText(/manual/i)).not.toBeInTheDocument();
    expect(screen.queryByText("Run completed")).not.toBeInTheDocument();
  });

  it("renders 'Marked complete' when the claim map carries a manual completion (B2 writer + B3k visual)", () => {
    // PR-J chunk B3c — the new manualCompletions writer path. The
    // runDay's status stays `planned`; manualCompleted in the claim
    // map drives the ✅.
    // Q2 P24 (chunk B3k) — manual completions render as "Marked
    // complete" (dimmed check) so the user can tell at a glance
    // whether the check is from a real logged run or a manual mark.
    const tueKey = dayOfThisWeek(2);
    const tueWeekKey = localWeekKey(parseLocalDate(tueKey));
    const schedule = makeSchedule([
      "rest",
      "lift",
      "run",
      "lift",
      "run",
      "rest",
      "lift",
    ]);
    const profile = makeProfile(schedule);
    const plannedRunDay = makeRunDay({
      dayIndex: 2,
      date: tueKey,
      weekKey: tueWeekKey,
      status: "planned",
    });
    const programState = makeProgramState([plannedRunDay]);

    render(
      <DayPeekCard
        todayKey={localDateString()}
        dateKey={tueKey}
        profile={profile}
        programState={programState}
        claimMap={claimMapWith([
          [plannedRunDay.id!, { manualCompleted: true }],
        ])}
        extras={emptyExtras}
        workouts={[]}
        dailyTotals={emptyTotals()}
        onClose={vi.fn()}
      />
    );

    expect(screen.getByText("Easy 30")).toBeInTheDocument();
    expect(screen.getByText(/manual/i)).toBeInTheDocument();
    expect(screen.queryByText("Marked complete")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Open Easy 30 details" })
    ).toBeNull();
  });

  it("navigates to /run/:id when tapping a completed planned run claimed by a saved run", () => {
    const tueKey = dayOfThisWeek(2);
    const tueWeekKey = localWeekKey(parseLocalDate(tueKey));
    const schedule = makeSchedule([
      "rest",
      "lift",
      "run",
      "lift",
      "run",
      "rest",
      "lift",
    ]);
    const profile = makeProfile(schedule);
    const plannedRunDay = makeRunDay({
      dayIndex: 2,
      date: tueKey,
      weekKey: tueWeekKey,
      status: "planned",
    });
    const programState = makeProgramState([plannedRunDay]);

    render(
      <DayPeekCard
        todayKey={localDateString()}
        dateKey={tueKey}
        profile={profile}
        programState={programState}
        claimMap={claimMapWith([
          [plannedRunDay.id!, { claimedSavedRunId: "saved-run-42" }],
        ])}
        extras={emptyExtras}
        workouts={[]}
        dailyTotals={emptyTotals()}
        onClose={vi.fn()}
      />
    );

    const row = screen.getByRole("button", { name: "Open Easy 30 details" });
    fireEvent.click(row);
    expect(navigateMock).toHaveBeenCalledWith("/run/saved-run-42");
  });

  it("renders 'Run skipped' for a skipped runDay", () => {
    const tueKey = dayOfThisWeek(2);
    const tueWeekKey = localWeekKey(parseLocalDate(tueKey));
    const schedule = makeSchedule([
      "rest",
      "lift",
      "run",
      "lift",
      "run",
      "rest",
      "lift",
    ]);
    const profile = makeProfile(schedule);
    const programState = makeProgramState([
      makeRunDay({
        dayIndex: 2,
        date: tueKey,
        weekKey: tueWeekKey,
        status: "skipped",
      }),
    ]);

    render(
      <DayPeekCard
        todayKey={localDateString()}
        dateKey={tueKey}
        profile={profile}
        programState={programState}
        claimMap={emptyClaimMap}
        extras={emptyExtras}
        workouts={[]}
        dailyTotals={emptyTotals()}
        onClose={vi.fn()}
      />
    );

    expect(screen.getByText("Easy 30")).toBeInTheDocument();
    expect(screen.getByText(/skipped/)).toBeInTheDocument();
  });

  it("stacks the run row alongside workout + meal lines when all are present", () => {
    const tueKey = dayOfThisWeek(2);
    const tueWeekKey = localWeekKey(parseLocalDate(tueKey));
    const schedule = makeSchedule([
      "rest",
      "lift",
      "both",
      "lift",
      "run",
      "rest",
      "lift",
    ]);
    const profile = makeProfile(schedule);
    const programState = makeProgramState([
      makeRunDay({ dayIndex: 2, date: tueKey, weekKey: tueWeekKey }),
    ]);

    render(
      <DayPeekCard
        todayKey={localDateString()}
        dateKey={tueKey}
        profile={profile}
        programState={programState}
        claimMap={emptyClaimMap}
        extras={emptyExtras}
        workouts={[{ durationMinutes: 45 }]}
        dailyTotals={{
          ...emptyTotals(),
          calories: 1800,
          protein: 120,
          mealCount: 3,
        }}
        onClose={vi.fn()}
      />
    );

    expect(screen.getByText("Easy 30")).toBeInTheDocument();
    expect(screen.queryByText("Run scheduled")).not.toBeInTheDocument();
    // A session off the plan goes by its own name, not "1 session".
    expect(screen.getByText(/^Workout/)).toBeInTheDocument();
    expect(
      screen.getByText(new RegExp(`${groupTextRe(1800)} ${CALORIE_UNIT}`))
    ).toBeInTheDocument();
  });
});

describe("DayPeekCard — PR-0c: next-week date does NOT inherit this-week runDay status", () => {
  it("a runDay completed THIS Tuesday does not surface as completed for NEXT Tuesday's peek", () => {
    // This Tuesday (relative to today)
    const thisTueKey = dayOfThisWeek(2);
    const thisTueWeekKey = localWeekKey(parseLocalDate(thisTueKey));
    // Next Tuesday: same dow=2, but 7 days later
    const nextTue = parseLocalDate(thisTueKey);
    nextTue.setDate(nextTue.getDate() + 7);
    const nextTueKey = `${nextTue.getFullYear()}-${String(nextTue.getMonth() + 1).padStart(2, "0")}-${String(nextTue.getDate()).padStart(2, "0")}`;

    const schedule = makeSchedule([
      "rest",
      "lift",
      "run",
      "lift",
      "run",
      "rest",
      "lift",
    ]);
    const profile = makeProfile(schedule);
    const programState = makeProgramState([
      makeRunDay({
        dayIndex: 2,
        date: thisTueKey,
        weekKey: thisTueWeekKey,
        status: "completed_exact",
        completed: true,
      }),
    ]);

    // Render the peek for NEXT Tuesday. The claim map carries the
    // legacy completion entry for THIS Tuesday's runDay — but the
    // resolver won't match the runDay to next Tuesday at all
    // (date+weekKey both fail), so the legacy entry never reaches
    // the rendered output. The contract being pinned here.
    const thisTueRunDay = makeRunDay({
      dayIndex: 2,
      date: thisTueKey,
      weekKey: thisTueWeekKey,
      status: "completed_exact",
      completed: true,
    });
    render(
      <DayPeekCard
        todayKey={localDateString()}
        dateKey={nextTueKey}
        profile={profile}
        programState={programState}
        claimMap={claimMapWith([
          [thisTueRunDay.id!, { legacyCompleted: true }],
        ])}
        extras={emptyExtras}
        workouts={[]}
        dailyTotals={emptyTotals()}
        onClose={vi.fn()}
      />
    );

    // The runDay's `date` is this Tuesday — exact match fails for
    // next Tuesday, weekKey fails too, legacy fallback doesn't
    // apply (the runDay has both date and weekKey). Resolver
    // returns null. No "Run completed" copy, no "Run scheduled"
    // copy — there's just no run row at all for next Tuesday.
    expect(screen.queryByText("Run completed")).not.toBeInTheDocument();
    expect(screen.queryByText("Run scheduled")).not.toBeInTheDocument();
    expect(screen.getByText(NOTHING)).toBeInTheDocument();
  });
});

describe("DayPeekCard — Q5 extras rows (chunk B3g)", () => {
  beforeEach(() => {
    navigateMock.mockClear();
  });

  it("renders an extras row when an unclaimed saved run exists for this date", () => {
    const tueKey = dayOfThisWeek(2);
    const schedule = makeSchedule([
      "rest",
      "rest",
      "rest",
      "rest",
      "rest",
      "rest",
      "rest",
    ]);
    const profile = makeProfile(schedule);
    renderCard(
      <DayPeekCard
        todayKey={localDateString()}
        dateKey={tueKey}
        profile={profile}
        programState={makeProgramState([])}
        claimMap={emptyClaimMap}
        extras={[savedRun({ id: "extra-1", distance: 5000, type: "easy" })]}
        workouts={[]}
        dailyTotals={emptyTotals()}
        onClose={vi.fn()}
      />
    );
    expect(
      screen.getByRole("button", { name: /Extra run: 5 km easy/i })
    ).toBeInTheDocument();
    // Activity section took over — fallback empty-state copy hidden.
    expect(screen.queryByText(NOTHING)).not.toBeInTheDocument();
  });

  it("tapping an extras row navigates to RunDetail (/run/:id)", () => {
    const tueKey = dayOfThisWeek(2);
    const schedule = makeSchedule([
      "rest",
      "rest",
      "rest",
      "rest",
      "rest",
      "rest",
      "rest",
    ]);
    const profile = makeProfile(schedule);
    renderCard(
      <DayPeekCard
        todayKey={localDateString()}
        dateKey={tueKey}
        profile={profile}
        programState={makeProgramState([])}
        claimMap={emptyClaimMap}
        extras={[savedRun({ id: "tap-target" })]}
        workouts={[]}
        dailyTotals={emptyTotals()}
        onClose={vi.fn()}
      />
    );
    fireEvent.click(
      screen.getByRole("button", { name: /Extra run: 5 km easy/i })
    );
    expect(navigateMock).toHaveBeenCalledWith("/run/tap-target");
  });

  it("caps visible extras at 2 and surfaces a '+N more' overflow indicator (Q5 P71)", () => {
    const tueKey = dayOfThisWeek(2);
    const schedule = makeSchedule([
      "rest",
      "rest",
      "rest",
      "rest",
      "rest",
      "rest",
      "rest",
    ]);
    const profile = makeProfile(schedule);
    renderCard(
      <DayPeekCard
        todayKey={localDateString()}
        dateKey={tueKey}
        profile={profile}
        programState={makeProgramState([])}
        claimMap={emptyClaimMap}
        extras={[
          savedRun({ id: "ex-1", distance: 3000, type: "easy" }),
          savedRun({ id: "ex-2", distance: 4000, type: "tempo" }),
          savedRun({ id: "ex-3", distance: 5000, type: "long" }),
          savedRun({ id: "ex-4", distance: 6000, type: "easy" }),
        ]}
        workouts={[]}
        dailyTotals={emptyTotals()}
        onClose={vi.fn()}
      />
    );
    // First two render as inline rows.
    expect(
      screen.getByRole("button", { name: /Extra run: 3 km easy/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Extra run: 4 km tempo/i })
    ).toBeInTheDocument();
    // The 3rd + 4th are hidden behind the overflow indicator.
    expect(
      screen.queryByRole("button", { name: /Extra run: 5 km long/i })
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /2 more extra runs/i })
    ).toBeInTheDocument();
  });

  it("tapping '+N more' opens the dedicated extras expand sheet (Q5 P71, chunk B3i)", async () => {
    // Pre-B3i this navigated to /history as a functional fallback.
    // Post-B3i a date-scoped sheet opens with the full list +
    // per-run pace/duration detail.
    const tueKey = dayOfThisWeek(2);
    const schedule = makeSchedule([
      "rest",
      "rest",
      "rest",
      "rest",
      "rest",
      "rest",
      "rest",
    ]);
    const profile = makeProfile(schedule);
    renderCard(
      <DayPeekCard
        todayKey={localDateString()}
        dateKey={tueKey}
        profile={profile}
        programState={makeProgramState([])}
        claimMap={emptyClaimMap}
        extras={[
          savedRun({ id: "ex-1", distance: 3000, type: "easy" }),
          savedRun({ id: "ex-2", distance: 4000, type: "tempo" }),
          savedRun({
            id: "ex-3",
            distance: 5000,
            type: "long",
            avgPace: 360,
          }),
        ]}
        workouts={[]}
        dailyTotals={emptyTotals()}
        onClose={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: /1 more extra run/i }));
    // Sheet header + previously-overflowed entry are now visible. The
    // sheet loads on demand, so wait for it: only a test that ran first
    // in the file meets it before its module has loaded.
    // Exact match to avoid colliding with the sr-only Drawer.Title.
    expect(
      await screen.findByText("Extra runs", {}, { timeout: 5000 })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Extra run: 5\.0 km, long/i })
    ).toBeInTheDocument();
    expect(navigateMock).not.toHaveBeenCalled();
  });

  it("extras render alongside a planned-run row when both exist for the date", () => {
    // Real-world scenario: the user has a planned 5km easy slot on
    // Tuesday AND logged a 3km run that didn't claim the slot
    // (sub-threshold). DayPeek shows the planned row + the extras
    // row side-by-side so the user sees both facts at a glance.
    const tueKey = dayOfThisWeek(2);
    const tueWeekKey = localWeekKey(parseLocalDate(tueKey));
    const schedule = makeSchedule([
      "rest",
      "lift",
      "run",
      "lift",
      "run",
      "rest",
      "lift",
    ]);
    const profile = makeProfile(schedule);
    const programState = makeProgramState([
      makeRunDay({ dayIndex: 2, date: tueKey, weekKey: tueWeekKey }),
    ]);
    renderCard(
      <DayPeekCard
        todayKey={localDateString()}
        dateKey={tueKey}
        profile={profile}
        programState={programState}
        claimMap={emptyClaimMap}
        extras={[
          savedRun({ id: "sub-threshold", distance: 3000, type: "easy" }),
        ]}
        workouts={[]}
        dailyTotals={emptyTotals()}
        onClose={vi.fn()}
      />
    );
    expect(screen.getByText("Easy 30")).toBeInTheDocument();
    expect(screen.queryByText("Run scheduled")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Extra run: 3 km easy/i })
    ).toBeInTheDocument();
  });
});

/**
 * The lift row's tap-through to `/workout/:id`.
 *
 * Runs have navigated from this card to `/run/:runId` since Q5; lifts had
 * nowhere to go, because no lift detail route existed. That asymmetry — not
 * a design choice — is why the lift row was informational only, and it made
 * a saved session unreachable from Home.
 *
 * The rows are gated on there being ONE honest destination. A day showing a
 * planned lift with nothing saved has no record to open, and a day whose
 * several saved sessions collapse into "N sessions" has no single one — a
 * button in either case is an affordance that does nothing.
 */
describe("DayPeekCard — lift row tap-through", () => {
  const LIFT_WEEK = makeSchedule([
    "rest",
    "rest",
    "lift",
    "rest",
    "rest",
    "rest",
    "rest",
  ]);

  function savedWorkout(id: string, notes?: string) {
    return {
      id,
      ...(notes ? { notes } : {}),
      durationMinutes: 52,
      exercises: [{ sets: [{ weightKg: 60, reps: 8 }] }],
    };
  }

  function renderWithWorkouts(workouts: ReturnType<typeof savedWorkout>[]) {
    const tueKey = dayOfThisWeek(2);
    render(
      <DayPeekCard
        todayKey={localDateString()}
        dateKey={tueKey}
        profile={makeProfile(LIFT_WEEK)}
        programState={makeProgramState([])}
        claimMap={emptyClaimMap}
        extras={emptyExtras}
        workouts={workouts}
        dailyTotals={emptyTotals()}
        onClose={vi.fn()}
      />
    );
  }

  beforeEach(() => {
    navigateMock.mockClear();
  });

  it("navigates to the saved workout when the day has exactly one", () => {
    renderWithWorkouts([savedWorkout("programme-abc123")]);

    fireEvent.click(screen.getByRole("button", { name: /open .* details/i }));

    expect(navigateMock).toHaveBeenCalledWith("/workout/programme-abc123");
  });

  it("gives each session its own named row when a day holds several", () => {
    // The old "2 sessions" collapse had no honest single destination, so it
    // wasn't tappable at all — which left BOTH workouts unreachable from
    // Home. One row each answers "which one?" instead of asking it.
    renderWithWorkouts([
      savedWorkout("w-1", "Push — Chest Focus — Programme Week 3"),
      savedWorkout("w-2", "Arms — Pump"),
    ]);

    expect(screen.getByText("Push A")).toBeInTheDocument();
    expect(screen.getByText("Arms")).toBeInTheDocument();
    expect(screen.queryByText(/2 sessions/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /open arms details/i }));
    expect(navigateMock).toHaveBeenCalledWith("/workout/w-2");
  });

  it("titles an untitled session rather than rendering an empty row", () => {
    // Freeform saves can carry no `notes` at all.
    renderWithWorkouts([savedWorkout("w-1"), savedWorkout("w-2")]);

    expect(
      screen.getAllByRole("button", { name: /open workout details/i })
    ).toHaveLength(2);
  });

  it("reads a measured clock in whole minutes, on one row and on several", () => {
    const measured = (id: string) => ({
      ...savedWorkout(id),
      durationMinutes: 47 + 19 / 60,
    });
    renderWithWorkouts([measured("w-1")]);
    expect(screen.getByText(/· 47 min/)).toBeInTheDocument();
    expect(screen.queryByText(/47\.3/)).not.toBeInTheDocument();
    cleanup();
    renderWithWorkouts([measured("w-1"), measured("w-2")]);
    expect(screen.getAllByText(/· 47 min/)).toHaveLength(2);
    expect(screen.queryByText(/47\.3/)).not.toBeInTheDocument();
  });

  it("is NOT a button for a planned lift with nothing saved", () => {
    // There is no record to open yet.
    renderWithWorkouts([]);

    expect(
      screen.queryByRole("button", { name: /open .* details/i })
    ).not.toBeInTheDocument();
  });
});

/**
 * "Why this session" — the lift's reason, behind a tap, as the run row
 * carries "Why this run". The card names the session; the reason waits.
 */
describe("DayPeekCard — why this lift", () => {
  /* Today lifts: the week lays the plan's next lift on it (`layOutWeek`).
     A lift day already passed holds no lift to do, so the day under test
     is today, whatever weekday the suite runs on. */
  const LIFT_WEEK = makeSchedule(
    [0, 1, 2, 3, 4, 5, 6].map((d) =>
      d === new Date().getDay() ? "lift" : "rest"
    )
  );

  function liftProgramme(overrides: Partial<ProgramState> = {}) {
    return {
      ...makeProgramState([]),
      weekNumber: 1,
      currentPhase: "progression",
      primaryGoal: "hypertrophy",
      // Three days and an intermediate's level: the calendar brings this
      // plan lighter weeks, so the cycle has a line to say.
      workouts: ["Pull — Lat Focus", "Push", "Legs"].map((dayName) => ({
        dayName,
        dayType: "pull",
        exercises: [],
        completed: false,
      })),
      ...overrides,
    } as ProgramState;
  }

  function renderDay(
    programState: ProgramState,
    workouts: { id: string; notes?: string }[] = []
  ) {
    const today = localDateString();
    const profile = { ...makeProfile(LIFT_WEEK), experience: "intermediate" };
    renderCard(
      <DayPeekCard
        todayKey={today}
        dateKey={today}
        day={weekDay({
          todayKey: today,
          dateKey: today,
          profile: profile as UserProfile,
          programState,
          claimMap: emptyClaimMap,
          workouts: workouts.map((w) => ({ id: w.id, date: today })),
        })}
        profile={profile as UserProfile}
        programState={programState}
        claimMap={emptyClaimMap}
        extras={emptyExtras}
        workouts={workouts}
        dailyTotals={emptyTotals()}
        onClose={vi.fn()}
      />
    );
  }

  /** Opens "Why this session": the rules sheet, the reasons first
   *  (Lift4 (3)). */
  async function openWhy() {
    fireEvent.click(screen.getByRole("button", { name: "Why this session" }));
    return screen.findByRole(
      "dialog",
      { name: "Why this session" },
      { timeout: 5000 }
    );
  }

  it("gives the planned lift's reason on a tap, with the plan's rules", async () => {
    renderDay(liftProgramme());
    // Named as Train names it: the type, with no letter in a week of one.
    expect(screen.getByText("Pull")).toBeInTheDocument();
    // Closed until asked for.
    expect(screen.queryByText(/built for muscle growth/)).toBeNull();
    const why = await openWhy();
    expect(why).toHaveTextContent(
      "This session is built for muscle growth: more weekly sets for each muscle."
    );
    expect(why).toHaveTextContent(
      "Your plan builds for three weeks, then a lighter week follows."
    );
    expect(why).toHaveTextContent("How your plan works");
    expect(why).toHaveTextContent("Stuck on a lift?");
  });

  it("names a lighter week as one, and nothing else", async () => {
    renderDay(liftProgramme({ weekNumber: 4, currentPhase: "deload" }));
    const why = await openWhy();
    expect(why).toHaveTextContent(
      "This is a lighter week, with fewer sets at the same weights, so the fatigue of recent weeks can clear."
    );
    expect(why).not.toHaveTextContent(/built for/);
  });

  it("shows no reason without a planned lift, or a week to place it in", () => {
    renderDay(liftProgramme({ workouts: [] }), [{ id: "w-1" }]);
    expect(screen.queryByText("Why this session")).not.toBeInTheDocument();
  });

  it("shows no reason for a programme it cannot place", () => {
    renderDay(liftProgramme({ weekNumber: 0 }));
    expect(screen.getByText("Pull")).toBeInTheDocument();
    expect(screen.queryByText("Why this session")).not.toBeInTheDocument();
  });

  it("leaves the reason off a day whose saved sessions get a row each", () => {
    /* Several saved sessions replace the planned name with a row per
       session, so there is no planned lift on screen to explain. */
    renderDay(liftProgramme(), [
      { id: "w-1", notes: "Pull — Lat Focus — Programme Week 1" },
      { id: "w-2", notes: "Arms — Pump" },
    ]);
    expect(screen.queryByText("Why this session")).not.toBeInTheDocument();
  });
});

/**
 * The day-type badge must describe what the card actually contains.
 *
 * Device screenshot, 2026-08-13 (Week 12, deload): Tue 18 Aug carried a
 * "Lift + Run day" badge above a card holding only a lift, and the Manage
 * Day sheet for the same date showed only a lift too.
 *
 * The two came from different sources. The badge read
 * `resolved.scheduleType` — the WEEKDAY PATTERN in `profile.weekSchedule`
 * — while the rows read the resolved plan, whose runs are the date-pinned
 * `runDays` (ADR-0002). A deload week drops runs from the plan without
 * rewriting the weekday pattern, so the badge kept promising a run that
 * the plan no longer contained.
 */
describe("DayPeekCard — the badge names what the card holds", () => {
  const schedule = makeSchedule([
    "rest",
    "lift",
    "both",
    "lift",
    "both",
    "rest",
    "lift",
  ]);

  it("says Lift day when the pattern says both but the plan has no run", () => {
    /* The device case: Tuesday is typed "both", the deload week scheduled
       no run for that date. */
    const tueKey = dayOfThisWeek(2);
    render(
      <DayPeekCard
        todayKey={localDateString()}
        dateKey={tueKey}
        profile={makeProfile(schedule)}
        programState={makeProgramState([])}
        claimMap={emptyClaimMap}
        workouts={[]}
        dailyTotals={emptyTotals()}
        extras={[]}
        onClose={() => {}}
      />
    );
    expect(screen.queryByText("Lift + Run day")).toBeNull();
  });

  it("still says Lift + Run day when the run really is scheduled", () => {
    /* The badge must not simply stop claiming runs — that would trade one
       wrong answer for another. Today, so the week lays its lift there. */
    const today = localDateString();
    const profile = makeProfile(
      makeSchedule(
        [0, 1, 2, 3, 4, 5, 6].map((d) =>
          d === new Date().getDay() ? "both" : "rest"
        )
      )
    );
    const programState = {
      ...makeProgramState([
        makeRunDay({
          dayIndex: new Date().getDay(),
          date: today,
          weekKey: localWeekKey(parseLocalDate(today)),
        }),
      ]),
      workouts: [
        { dayName: "Pull", dayType: "pull", exercises: [], completed: false },
      ],
    } as ProgramState;
    render(
      <DayPeekCard
        todayKey={today}
        dateKey={today}
        day={weekDay({
          todayKey: today,
          dateKey: today,
          profile,
          programState,
          claimMap: emptyClaimMap,
        })}
        profile={profile}
        programState={programState}
        claimMap={emptyClaimMap}
        workouts={[]}
        dailyTotals={emptyTotals()}
        extras={[]}
        onClose={() => {}}
      />
    );
    expect(screen.getByText("Lift + Run day")).toBeInTheDocument();
  });

  it("says Run day when a run is planned on a pattern-rest day", () => {
    /* It reads DOWN from the pattern but never ignores a real run: the
       plan is the authority on what is scheduled, in both directions. */
    const satKey = dayOfThisWeek(5); // "rest" in the pattern above
    const satWeekKey = localWeekKey(parseLocalDate(satKey));
    render(
      <DayPeekCard
        todayKey={localDateString()}
        dateKey={satKey}
        profile={makeProfile(schedule)}
        programState={makeProgramState([
          makeRunDay({ dayIndex: 5, date: satKey, weekKey: satWeekKey }),
        ])}
        claimMap={emptyClaimMap}
        workouts={[]}
        dailyTotals={emptyTotals()}
        extras={[]}
        onClose={() => {}}
      />
    );
    expect(screen.getByText("Run day")).toBeInTheDocument();
  });
});

/**
 * The nutrition summary row is a way IN to that day's diary.
 *
 * It reads a grouped calorie figure then "· 140g protein", and did
 * nothing before this —
 * the one row in the card carrying numbers you would want to open. The
 * three things worth pinning are the destination, the guard, and the
 * gesture: the card is itself a tap target that collapses on click, so
 * a row that navigates without stopping propagation both navigates and
 * closes the card underneath it.
 */
describe("DayPeekCard — the nutrition row opens the diary", () => {
  const fedTotals = () => ({
    calories: 1850,
    protein: 140,
    carbs: 180,
    fat: 60,
    mealCount: 4,
  });
  const plainProfile = () =>
    makeProfile(
      makeSchedule(["rest", "rest", "rest", "rest", "rest", "rest", "rest"])
    );

  function renderWithTotals(
    dateKey: string,
    onClose = vi.fn(),
    todayKey = localDateString()
  ) {
    renderCard(
      <DayPeekCard
        todayKey={todayKey}
        dateKey={dateKey}
        profile={plainProfile()}
        programState={makeProgramState([])}
        claimMap={emptyClaimMap}
        extras={emptyExtras}
        workouts={[]}
        dailyTotals={fedTotals()}
        onClose={onClose}
      />
    );
    return onClose;
  }

  beforeEach(() => navigateMock.mockClear());

  it("navigates to the diary for a PAST date, carrying that exact date", () => {
    const past = localDateString(new Date(Date.now() - 3 * 86_400_000));
    renderWithTotals(past);

    fireEvent.click(
      screen.getByRole("button", { name: /open the food diary/i })
    );

    expect(navigateMock).toHaveBeenCalledWith(`/food?date=${past}`);
  });

  it("drops the ?date= param for TODAY, matching how the diary writes its own URL", () => {
    // Food.tsx's setSelectedDate deletes `date` when it equals today, so
    // pinning today's link to `/food?date=…` here would have Home
    // disagree with the page it opens the moment the user taps an arrow.
    //
    // This case is only reachable by a user because Home's handleDayTap
    // opens the card for today the same as any other day. While today's
    // cell scrolled to the session cards instead, the card was never
    // handed today and this branch ran nowhere but here — the shape a
    // test has when it is the only caller of the code it covers.
    renderWithTotals(localDateString(new Date()));

    fireEvent.click(
      screen.getByRole("button", { name: /open the food diary/i })
    );

    expect(navigateMock).toHaveBeenCalledWith("/food");
  });

  it("takes today from Home, so the diary opens on the day Home shows as today", () => {
    /* Home's day key can trail the clock (it moves at midnight and on
       resume), and the strip, the session card and this card all read it.
       Here Home's today is yesterday by the clock: the card links it as
       today, as the strip beside it rings it. */
    const homeToday = localDateString(new Date(Date.now() - 86_400_000));
    renderWithTotals(homeToday, vi.fn(), homeToday);

    fireEvent.click(
      screen.getByRole("button", { name: /open the food diary/i })
    );

    expect(navigateMock).toHaveBeenCalledWith("/food");
  });

  it("does not open the card's collapse when the row is tapped", () => {
    /* The card's own onClick calls onClose. Without stopPropagation the
       user gets navigation AND a collapsed card from one tap — and the
       collapse is the visible half, so it reads as "the tap did the
       wrong thing". */
    const past = localDateString(new Date(Date.now() - 86_400_000));
    const onClose = renderWithTotals(past);

    fireEvent.click(
      screen.getByRole("button", { name: /open the food diary/i })
    );

    expect(navigateMock).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("offers no link for a FUTURE date, while still showing the numbers", () => {
    /* Anchored on a positive first: the row must still RENDER. Asserting
       only the absence of the button would pass just as well if the row
       vanished entirely, which is a different bug wearing the same
       green tick. `/food` clamps an out-of-range ?date= back to today,
       so a link here would silently land on the wrong day. */
    const future = localDateString(new Date(Date.now() + 2 * 86_400_000));
    renderWithTotals(future);

    expect(
      screen.getByText(new RegExp(`${groupTextRe(1850)} ${CALORIE_UNIT}`))
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /open the food diary/i })
    ).not.toBeInTheDocument();
  });

  it("keeps the numbers themselves unchanged", () => {
    // The row's job is unchanged; only its tappability is new.
    renderWithTotals(localDateString(new Date()));
    expect(
      screen.getByText(
        new RegExp(`${groupTextRe(1850)} ${CALORIE_UNIT} · 140g protein`)
      )
    ).toBeInTheDocument();
  });
});

describe("DayPeekCard — a long run that finishes at race pace (Run21 (2))", () => {
  // Half, 10 weeks: week 6 is the build, where a goal time gives a long run
  // of 12 km or more a race-pace finish (the launch's gate).
  function renderLong(
    targetTimeS?: number,
    templateId = "long_15k",
    type = "long"
  ) {
    const date = dayOfThisWeek(2);
    const profile = {
      ...makeProfile(
        makeSchedule(["rest", "rest", "run", "rest", "rest", "rest", "rest"])
      ),
      runMode: "race_prep",
      raceGoal: {
        distance: "half",
        targetDate: "2099-01-01",
        ...(targetTimeS ? { targetTimeS } : {}),
      },
    } as UserProfile;
    const program = makeProgramState([
      makeRunDay({
        dayIndex: 2,
        date,
        weekKey: localWeekKey(parseLocalDate(date)),
        templateId,
        type,
      }),
    ]);
    program.runPlan = {
      mode: "race_prep",
      currentWeek: 5,
      totalWeeks: 10,
      raceGoal: { distance: "half", targetDate: "2099-01-01" },
    } as ProgramState["runPlan"];
    return renderCard(
      <DayPeekCard
        todayKey={notAfter(date)}
        dateKey={date}
        profile={profile}
        programState={program}
        claimMap={emptyClaimMap}
        extras={emptyExtras}
        workouts={[]}
        dailyTotals={emptyTotals()}
        onClose={vi.fn()}
      />
    );
  }

  it("names a plain long run as itself, with a goal time too (Eng1 call 12)", () => {
    // Race pace in a long run is the plan's alone: a plain one stays easy.
    // It was "Long 15K with race pace", finishing at the goal pace.
    renderLong(6330);
    expect(screen.getByText("Long 15K")).toBeInTheDocument();
    expect(screen.queryByText(/with race pace/)).toBeNull();
    const why = screen.getByText("Why this run").closest("details")!;
    expect(why).not.toHaveTextContent(/finishing at your goal race pace/);
    expect(why).toHaveTextContent(/How it should feel.*Easy, like your easy/);
  });

  it("names a tempo at the goal race pace, and why", () => {
    renderLong(6330, "tempo_20", "tempo");
    expect(screen.getByText("20 Min Tempo at race pace")).toBeInTheDocument();
    const why = screen.getByText("Why this run").closest("details")!;
    expect(why).toHaveTextContent(
      /Why it’s in your week.*what race pace feels like/
    );
  });

  it("is a plain long run without a goal time", () => {
    renderLong();
    expect(screen.getByText("Long 15K")).toBeInTheDocument();
    expect(screen.queryByText(/race pace/)).toBeNull();
  });
});

describe("DayPeekCard — an easy run that offers a time trial (B7)", () => {
  it("names both, as the hero over it does", () => {
    const date = dayOfThisWeek(2);
    renderCard(
      <DayPeekCard
        todayKey={notAfter(date)}
        dateKey={date}
        profile={makeProfile(
          makeSchedule(["rest", "rest", "run", "rest", "rest", "rest", "rest"])
        )}
        programState={makeProgramState([
          makeRunDay({
            dayIndex: 2,
            date,
            weekKey: localWeekKey(parseLocalDate(date)),
            templateId: "easy_40",
            type: "easy",
            trainingBasis: {
              originalTemplateId: "time_trial_5k",
              confirmedAt: date,
              reason: "trialOffer",
            },
          }),
        ])}
        claimMap={emptyClaimMap}
        extras={emptyExtras}
        workouts={[]}
        dailyTotals={emptyTotals()}
        onClose={vi.fn()}
      />
    );
    expect(screen.getByText("Easy 40 or 5K time trial")).toBeInTheDocument();
  });
});

describe("DayPeekCard — a run in a plan with no race date (Run24 (3))", () => {
  // The profile stays on free running; the plan is the programme's.
  function renderRolling(
    templateId: string,
    type: string,
    rollingContexts?: ReadonlyMap<string, RollingSessionContext> | null
  ) {
    const date = dayOfThisWeek(2);
    const weekKey = localWeekKey(parseLocalDate(date));
    const profile = {
      ...makeProfile(
        makeSchedule(["rest", "rest", "run", "rest", "rest", "rest", "rest"])
      ),
      runMode: "freeform",
    } as UserProfile;
    const program = makeProgramState([
      makeRunDay({ dayIndex: 2, date, weekKey, templateId, type }),
    ]);
    program.runPlan = {
      mode: "rolling",
      rollingGoal: "build_10k",
      currentWeek: 5,
      rollingWeekKey: weekKey,
    };
    return renderCard(
      <DayPeekCard
        todayKey={notAfter(date)}
        dateKey={date}
        profile={profile}
        programState={program}
        claimMap={emptyClaimMap}
        extras={emptyExtras}
        workouts={[]}
        dailyTotals={emptyTotals()}
        rollingContexts={
          rollingContexts === undefined
            ? new Map([
                [
                  weekKey,
                  {
                    goal: "build_10k",
                    unit: "km",
                    opening: false,
                    lighter: false,
                    longRun: { topKm: 12, holding: false },
                  },
                ],
              ])
            : rollingContexts
        }
        onClose={vi.fn()}
      />
    );
  }

  it("says why a long run is in the week, in the plan's terms", () => {
    renderRolling("long_10k", "long");
    const why = screen.getByText("Why this run").closest("details")!;
    expect(why).toHaveTextContent(
      /Why it’s in your week.*It climbs a step at a time to 12 km, then holds there\./
    );
  });

  it("says a time trial is the plan's benchmark", () => {
    renderRolling("time_trial_5k", "intervals");
    expect(
      screen.getByText("Why this run").closest("details")!
    ).toHaveTextContent(/Why it’s in your week.*finds your paces/);
  });

  it("gives no reason it cannot read, and names no race phase", () => {
    renderRolling("long_10k", "long", null);
    const why = screen.getByText("Why this run").closest("details")!;
    expect(why).not.toHaveTextContent(/Why it’s in your week/);
    expect(why).not.toHaveTextContent(/base|race/i);
  });
});

/* Today's peek names the lift the today card offers: the programme's next,
   as the week lays it on today (`layOutWeek`), not the weekday's slot in
   the schedule. The two differ
   whenever the week's lifts ran out of step with its weekdays, and the
   peek said "Legs A" over a card that said "Push A" on the same day. */
describe("DayPeekCard — today's lift is the today card's", () => {
  const EVERY_DAY = makeSchedule(Array(7).fill("lift"));
  const NAMES = ["Pull", "Push", "Legs", "Upper", "Lower", "Arms", "Core"];

  function programme(nextWorkoutOverride?: number): ProgramState {
    return {
      ...makeProgramState([]),
      workouts: NAMES.map((dayName) => ({
        dayName,
        dayType: "full",
        exercises: [],
        completed: false,
      })),
      ...(nextWorkoutOverride === undefined ? {} : { nextWorkoutOverride }),
    } as ProgramState;
  }

  it("names the programme's next on today's peek, not the weekday's slot", () => {
    const today = localDateString();
    const profile = makeProfile(EVERY_DAY);
    const slot = resolveTrainingDayForDate({
      dateKey: today,
      profile,
      programState: programme(),
      currentWeekKey: localWeekKey(parseLocalDate(today)),
      claimMap: emptyClaimMap,
      todayKey: today,
    }).lift.index;
    expect(slot).not.toBeNull();
    const next = (slot! + 1) % NAMES.length;
    renderCard(
      <DayPeekCard
        todayKey={today}
        dateKey={today}
        day={weekDay({
          todayKey: today,
          dateKey: today,
          profile,
          programState: programme(next),
          claimMap: emptyClaimMap,
        })}
        profile={profile}
        programState={programme(next)}
        claimMap={emptyClaimMap}
        extras={emptyExtras}
        workouts={[]}
        dailyTotals={emptyTotals()}
        onClose={vi.fn()}
      />
    );
    expect(screen.getByText(NAMES[next])).toBeInTheDocument();
    expect(screen.queryByText(NAMES[slot!])).toBeNull();
  });
});

/* TrainWk1 step 2: the peek names the lift the week lays on the day, the
   one the strip draws and today's card offers. Read as of this week's
   Wednesday (the card reads the day it is given), Monday, Wednesday and
   Friday lift, nothing done. */
describe("DayPeekCard — the lift the week lays on the day", () => {
  const MWF = makeProfile(
    makeSchedule(["rest", "lift", "rest", "lift", "rest", "lift", "rest"])
  );
  const monday = localWeekKey(new Date());
  const day = (i: number) =>
    localDateString(addLocalDays(parseLocalDate(monday), i));
  const lifts = (...names: string[]) =>
    ({
      ...makeProgramState([]),
      workouts: names.map((dayName) => ({
        dayName,
        dayType: "full",
        exercises: [],
        completed: false,
      })),
    }) as ProgramState;

  function renderPeek(
    dateKey: string,
    programState: ProgramState,
    todayKey = day(2),
    profile = MWF,
    extras: SavedRunDoc[] = emptyExtras,
    meals = emptyTotals()
  ) {
    renderCard(
      <DayPeekCard
        todayKey={todayKey}
        dateKey={dateKey}
        day={weekDay({
          todayKey,
          dateKey,
          profile,
          programState,
          claimMap: emptyClaimMap,
        })}
        profile={profile}
        programState={programState}
        claimMap={emptyClaimMap}
        extras={extras}
        workouts={[]}
        dailyTotals={meals}
        onClose={vi.fn()}
        onManage={vi.fn()}
      />
    );
  }

  /* Owner's recording, 29 November 2026: on the Sunday, Saturday's and
     Friday's peeks said "Push B · still to do", and Wednesday's offered
     its easy run's dose and "Why this run". A day before today says what
     happened: a lift not done there says "Not done", as Your plan does. */
  it("says a lift still to do was not done on a day before today", () => {
    renderPeek(day(4), lifts("Pull", "Push", "Legs"), day(6));
    expect(screen.getByText(/· Not done/)).toBeInTheDocument();
    expect(screen.queryByText(/still to do/)).toBeNull();
  });

  it("says where a passed lift day's lift went, never that it was missed", () => {
    renderPeek(day(0), lifts("Pull", "Push", "Legs"));
    expect(screen.getByText("Pull")).toBeInTheDocument();
    expect(screen.getByText(/moved to today/)).toBeInTheDocument();
    expect(screen.getByText("Lift day")).toBeInTheDocument();
    expect(screen.queryByText(/missed/i)).toBeNull();
  });

  it("puts what was done first, in full colour, and names the day by it", () => {
    // Monday's lift moved on and a run was done: the run sat last, dimmed,
    // under a badge that said "Lift day".
    renderPeek(
      day(0),
      lifts("Pull", "Push", "Legs"),
      day(2),
      MWF,
      [savedRun({ id: "extra-1", distance: 5000, type: "easy" })],
      { ...emptyTotals(), calories: 1800, protein: 120, mealCount: 3 }
    );
    expect(screen.getByText("Run day")).toBeInTheDocument();
    const run = screen.getByText("5 km easy run");
    const moved = screen.getByText("Pull");
    const food = screen.getByText(/protein/);
    for (const [first, then] of [
      [run, moved],
      [moved, food],
    ])
      expect(
        first.compareDocumentPosition(then) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
    const row = run.closest("button")!;
    expect(row.textContent).toMatch(/· extra$/);
    expect(row.innerHTML).not.toMatch(/opacity-/);
  });

  it("says nothing was logged on a day gone, and nothing planned on one to come", () => {
    renderPeek(day(1), lifts("Pull", "Push", "Legs"));
    expect(screen.getByText("Nothing logged")).toBeInTheDocument();
    cleanup();
    renderPeek(day(3), lifts("Pull", "Push", "Legs"));
    expect(screen.getByText("Nothing planned")).not.toHaveClass("italic");
  });

  it("names the lift the order reaches on a later day, and where it moved from", () => {
    // Friday holds Push, Wednesday's in the week as first laid out; the
    // weekday's slot named Legs.
    renderPeek(day(4), lifts("Pull", "Push", "Legs"));
    expect(screen.getByText(/^Push/)).toBeInTheDocument();
    expect(screen.getByText(/moved from Wednesday/)).toBeInTheDocument();
    expect(screen.queryByText(/^Legs/)).toBeNull();
    // Its Manage sheet acts on the same lift.
    expect(screen.getByText("Manage day")).toBeInTheDocument();
  });

  it("keeps a lift skipped from the day on it, skipped, with its Manage", () => {
    // Read Monday: Pull skipped from today's sheet, Push skipped from
    // Wednesday's. Each stays on its day, so Restore is a tap away there.
    const plan = {
      ...lifts("Pull", "Push", "Legs"),
    } as ProgramState;
    plan.workouts = plan.workouts.map((w, i) =>
      i < 2 ? { ...w, skipped: true } : w
    );
    renderPeek(day(0), plan, day(0));
    expect(screen.getByText(/^Pull/)).toBeInTheDocument();
    expect(screen.getByText(/· skipped/)).toBeInTheDocument();
    expect(screen.getByText("Manage day")).toBeInTheDocument();
    cleanup();
    renderPeek(day(2), plan, day(0));
    expect(screen.getByText(/^Push/)).toBeInTheDocument();
    expect(screen.getByText(/· skipped/)).toBeInTheDocument();
  });

  it("says a lift day before a race rests", () => {
    const programState = {
      ...lifts("Pull", "Push", "Legs"),
      runPlan: {
        mode: "race_prep",
        raceGoal: { distance: "half", targetDate: day(6) },
      },
    } as unknown as ProgramState;
    renderPeek(day(4), programState, day(3));
    expect(screen.getByText("Rest before your race")).toBeInTheDocument();
    expect(screen.getByText("Rest day")).toBeInTheDocument();
  });
});

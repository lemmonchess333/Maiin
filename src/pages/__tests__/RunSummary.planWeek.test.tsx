/**
 * A planned run says its session and its week (owner, 29 November 2026,
 * on the moments' mockups).
 *
 * 1. A run that counted for a planned day is named for that day's
 *    session ("Easy 30 done"), however it was started: before, only a
 *    run that matched its template was.
 * 2. Saved, a run that finished its race plan's week says the lift's
 *    sentence, "You finished week 3 of 12.", its figure in the run's
 *    coral; and the week goes on the run's post as a lift's does.
 *
 * Firestore runs on the one fake (ADR-0009); the page's heavy children are
 * stubbed. Dates are today's, so the suite reads the same on any day.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({
  db: {},
  auth: { currentUser: { uid: "runner" } },
}));

const h = vi.hoisted(() => ({
  auth: {
    user: { uid: "runner" },
    profile: { displayName: "Runner", runMode: "race_prep" },
  },
  programState: {} as Record<string, unknown>,
}));
vi.mock("@/lib/auth", () => ({
  useAuth: () => h.auth,
  useUid: () => h.auth.user.uid,
  useUidForStorageKey: () => h.auth.user.uid,
}));
vi.mock("@/features/program/useProgram", () => ({
  useProgram: () => ({
    markManualComplete: vi.fn(),
    skipRunDay: vi.fn(),
    programState: h.programState,
  }),
}));
vi.mock("@/hooks/usePaceInsight", () => ({
  usePaceInsightFromRuns: () => ({
    insight: null,
    accept: vi.fn(),
    dismiss: vi.fn(),
  }),
}));
vi.mock("@/hooks/useDistanceUnit", () => ({
  useDistanceUnit: () => "km" as const,
}));
vi.mock("@/hooks/usePrivacyZones", () => ({
  usePrivacyZones: () => ({
    zones: [],
    loading: false,
    error: null,
    confirmZones: async () => [],
  }),
}));
vi.mock("@/features/league/LeagueRiseLine", () => ({ default: () => null }));
vi.mock("@/hooks/useOnlineStatus", () => ({
  useOnlineStatus: () => ({ isOnline: false }),
}));
vi.mock("@/hooks/useShoes", () => ({
  useShoes: () => ({ updateMileage: vi.fn(), defaultShoe: null }),
}));
vi.mock("@/hooks/useWeekPulse", () => ({ useWeekPulse: () => null }));
vi.mock("@/features/streaks/useStreaks", () => ({
  useStreaks: () => ({ streakWithDay: () => null }),
}));
vi.mock("@/lib/lifecycleAnalytics", () => ({ track: vi.fn() }));
vi.mock("@/components/run/RunMapLazy", () => ({ default: () => null }));
vi.mock("@/components/analytics/ElevationProfile", () => ({
  default: () => null,
}));
vi.mock("@/components/share/ShareCardSheet", () => ({
  default: () => null,
  ShareCardSheet: () => null,
}));
vi.mock("@/components/social/CircleShareSheet", () => ({
  default: () => null,
}));
vi.mock("@/components/workout/CompletionExtras", () => ({
  default: () => null,
}));
vi.mock("@/components/run/PaceInsightCard", () => ({ default: () => null }));
vi.mock("canvas-confetti", () => ({
  default: Object.assign(vi.fn(), { reset: vi.fn() }),
}));
vi.mock("@/components/WeekPulseView", () => ({ default: () => null }));
vi.mock("@/components/social/SavedSessionKudos", () => ({
  default: () => null,
}));

import RunSummary from "../RunSummary";
import { addLocalDays, localDateString } from "@/lib/dateHelpers";
import { pendingDocumentWrites } from "@/lib/offlineQueue";
import {
  releaseAllReads,
  resetFirestore,
  resumeReads,
  seedFirestore,
} from "@/test/firestoreHarness";
import { Timestamp } from "firebase/firestore";

const TODAY = localDateString();
const RACE_DAY = localDateString(addLocalDays(new Date(), 150));

/** A free run of 5 km, finished and not yet saved: started from no
 *  session, on a day the plan has an Easy 30. */
function renderFinished() {
  return render(
    <MemoryRouter
      initialEntries={[
        {
          pathname: "/run-summary",
          state: {
            points: [],
            distance: 5000,
            elapsed: 1650,
            splits: [],
            elevationGain: 0,
            runConfig: {
              activityType: "freerun",
              planMetadata: {
                planMode: "race_prep",
                planSource: "manual",
                plannedRunDayIndex: null,
                plannedTemplateId: null,
                plannedTemplateType: null,
                actualTemplateId: null,
                matchedPlanExact: null,
                matchedPlanType: null,
                offPlan: false,
                planWeekIndex: null,
                planTotalWeeks: null,
                scheduledRunId: null,
              },
            },
          },
        },
      ]}
    >
      <Routes>
        <Route path="/run-summary" element={<RunSummary />} />
      </Routes>
    </MemoryRouter>
  );
}

function racePlan(runDays: unknown[]) {
  h.programState = {
    runDays,
    runPlan: {
      mode: "race_prep",
      currentWeek: 2,
      totalWeeks: 12,
      raceGoal: { distance: "10k", targetDate: RACE_DAY },
    },
  };
}

const todaysEasy = {
  id: "rd-today",
  date: TODAY,
  dayIndex: new Date().getDay(),
  templateId: "easy_30",
  type: "easy",
  status: "planned",
};

const net = { online: true };
let online: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  resetFirestore();
  // A runner with a 5 km run and a lift from last month: this run is no
  // first of anything, so the finish is the summary.
  const lastMonth = addLocalDays(new Date(), -40);
  seedFirestore({
    "users/runner/runs/last-month": {
      date: localDateString(lastMonth),
      completedAt: Timestamp.fromMillis(lastMonth.getTime()),
      distance: 5000,
      duration: 1800,
      avgPace: 360,
      activityType: "freerun",
    },
    "users/runner/workouts/last-month": {
      date: localDateString(lastMonth),
      completedAt: Timestamp.fromMillis(lastMonth.getTime()),
      exercises: [],
    },
  });
  localStorage.clear();
  net.online = true;
  online = vi
    .spyOn(navigator, "onLine", "get")
    .mockImplementation(() => net.online);
});
afterEach(() => {
  online.mockRestore();
  resumeReads();
  releaseAllReads();
  cleanup();
});

describe("RunSummary — a run that counted for a planned day", () => {
  it("is named for the day's session, though it was started as a free run", async () => {
    racePlan([todaysEasy]);
    renderFinished();
    expect(
      await screen.findByRole("heading", { name: "Easy 30 done", level: 1 })
    ).toBeInTheDocument();
  });

  it("is named so offline too, from the runs the phone holds", async () => {
    net.online = false;
    racePlan([todaysEasy]);
    renderFinished();
    expect(
      await screen.findByRole("heading", { name: "Easy 30 done", level: 1 })
    ).toBeInTheDocument();
  });

  it("is a run done when the plan had nothing that day", async () => {
    racePlan([{ ...todaysEasy, date: RACE_DAY }]);
    renderFinished();
    // Saved, the history has long been read: the name could have changed.
    fireEvent.click(await screen.findByRole("button", { name: "Save run" }));
    await screen.findByRole("button", { name: "Done" });
    expect(
      screen.getByRole("heading", { name: "Run done", level: 1 })
    ).toBeInTheDocument();
  });
});

describe("RunSummary — a run that finished its plan's week", () => {
  it("says the lift's sentence once saved, its figure in coral", async () => {
    racePlan([todaysEasy]);
    renderFinished();
    await screen.findByRole("heading", { name: "Easy 30 done", level: 1 });
    // Before the save the line says nothing of it.
    expect(screen.queryByText(/You finished/)).toBeNull();
    // The whole history was read online; the save then waits in the queue.
    net.online = false;
    fireEvent.click(await screen.findByRole("button", { name: "Save run" }));
    const line = await screen.findByText(/You finished/);
    expect(line.closest("[data-finish-line]")).toHaveTextContent(
      "You finished week 3 of 12."
    );
    const figure = line
      .closest("[data-finish-line]")
      ?.querySelector(".text-running-strong");
    expect(figure).toHaveTextContent("week 3 of 12");
    // Not a reward: the screen stays the calm summary.
    expect(
      document.querySelector('[data-finish-register="summary"]')
    ).not.toBeNull();
  });

  it("claims no week against a history read offline, which may not be whole", async () => {
    net.online = false;
    racePlan([todaysEasy]);
    renderFinished();
    await screen.findByRole("heading", { name: "Easy 30 done", level: 1 });
    fireEvent.click(await screen.findByRole("button", { name: "Save run" }));
    await screen.findByRole("button", { name: "Done" });
    // The run waits in the queue, saved.
    expect(pendingDocumentWrites("runner", "users/runner/runs")).toHaveLength(
      1
    );
    expect(screen.queryByText(/You finished/)).toBeNull();
  });

  it("says nothing of the week while a planned run is still to do", async () => {
    racePlan([
      todaysEasy,
      { ...todaysEasy, id: "rd-later", date: RACE_DAY, dayIndex: 1 },
      // Later this week, whatever today is: Sunday's run, or Saturday's
      // when today is Sunday.
      {
        ...todaysEasy,
        id: "rd-this-week",
        date: localDateString(
          addLocalDays(
            new Date(),
            new Date().getDay() === 0 ? -1 : 7 - new Date().getDay()
          )
        ),
      },
    ]);
    renderFinished();
    await screen.findByRole("heading", { name: "Easy 30 done", level: 1 });
    net.online = false;
    fireEvent.click(await screen.findByRole("button", { name: "Save run" }));
    await screen.findByRole("button", { name: "Done" });
    expect(screen.queryByText(/You finished/)).toBeNull();
  });
});

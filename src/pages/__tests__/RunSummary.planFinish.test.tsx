/**
 * Finishing a run plan is a reward (owner, 29 November 2026, on the
 * moments' mockups; §14m rules 29-32). The run that reaches the starter
 * goal, and the goal race, give the run's moments the plan complete: the
 * finish opens as the full reward in coral, on the drawn runner, with the
 * lift's sentence ("You finished the last week of your plan."), every
 * week of the plan drawn filled, and, for the starter goal, what comes
 * next on the spot, the 5K carrying today's predicted time.
 *
 * Firestore runs on the one fake (ADR-0009); the page's heavy children are
 * stubbed. Dates are today's, so the suite reads the same on any day.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({
  db: {},
  auth: { currentUser: { uid: "runner" } },
}));

const h = vi.hoisted(() => ({
  auth: {
    user: { uid: "runner" },
    profile: { displayName: "Runner" } as Record<string, unknown>,
  },
  programState: {} as Record<string, unknown>,
  maps: 0,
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
vi.mock("@/components/run/RunMapLazy", () => ({
  default: () => {
    h.maps += 1;
    return null;
  },
}));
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
import { freeformPlanMetadata } from "@/lib/runPlanMetadata";
import { pendingDocumentWrites } from "@/lib/offlineQueue";
import { addLocalDays, localDateString, localWeekKey } from "@/lib/dateHelpers";
import {
  releaseAllReads,
  resetFirestore,
  resumeReads,
  seedFirestore,
} from "@/test/firestoreHarness";
import { Timestamp } from "firebase/firestore";

const TODAY = localDateString();
const MONDAY = localWeekKey(new Date());
const LAST_MONDAY = localDateString(
  addLocalDays(new Date(`${MONDAY}T12:00:00`), -7)
);

/** A run, finished and not yet saved: 5 km on a short track, or as given. */
function renderFinished(run: Record<string, unknown> = {}) {
  const start = Date.now() - 3_600_000;
  const points = Array.from({ length: 6 }, (_, i) => ({
    lat: 51.5 + i * 0.0001,
    lon: -0.12,
    rawLat: 51.5 + i * 0.0001,
    rawLon: -0.12,
    altitude: null,
    accuracy: 5,
    speed: null,
    timestamp: start + i * 1000,
  }));
  return render(
    <MemoryRouter
      initialEntries={[
        {
          pathname: "/run-summary",
          state: {
            points,
            distance: 5000,
            elapsed: 1650,
            splits: [],
            elevationGain: 0,
            identity: {
              uid: "runner",
              sessionId: "s-1",
              runId: "run-today",
              scheduledRunId: null,
              startedAt: start,
              startLocalDate: TODAY,
              originTimeZone: "UTC",
            },
            runConfig: { activityType: "freerun" },
            ...run,
          },
        },
      ]}
    >
      <Routes>
        <Route path="/run-summary" element={<RunSummary />} />
        <Route
          path="/settings/run-plan"
          element={<p data-testid="run-plan">Run plan</p>}
        />
      </Routes>
    </MemoryRouter>
  );
}

const net = { online: true };
let online: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  resetFirestore();
  // A run three days ago, and a lift last month: this run is no first.
  const earlier = addLocalDays(new Date(), -3);
  const lastMonth = addLocalDays(new Date(), -40);
  seedFirestore({
    "users/runner/runs/earlier": {
      date: localDateString(earlier),
      completedAt: Timestamp.fromMillis(earlier.getTime()),
      distance: 5000,
      duration: 2400,
      avgPace: 480,
      activityType: "freerun",
    },
    "users/runner/workouts/last-month": {
      date: localDateString(lastMonth),
      completedAt: Timestamp.fromMillis(lastMonth.getTime()),
      exercises: [],
    },
  });
  localStorage.clear();
  h.maps = 0;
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

/** The starter's last session, 30 minutes without stopping, answered. */
function renderLastSession(answer?: string) {
  renderFinished({
    elapsed: 40 * 60,
    runConfig: {
      activityType: "easy",
      planMetadata: {
        ...freeformPlanMetadata("starter"),
        actualTemplateId: "run_nonstop_30",
      },
    },
  });
  if (answer) fireEvent.click(screen.getByRole("radio", { name: answer }));
}

/** Save, once the whole history has been read online; the run then
 *  waits in the queue. */
async function save() {
  await screen.findByRole("heading", { level: 1 });
  await new Promise((r) => setTimeout(r, 0));
  net.online = false;
  fireEvent.click(await screen.findByRole("button", { name: "Save run" }));
  await screen.findByRole("button", { name: "Done" });
}

describe("RunSummary — the run that reaches the starter goal", () => {
  beforeEach(() => {
    h.auth.profile = {
      displayName: "Runner",
      runMode: "starter",
      starterGoal: {
        startedOn: localDateString(addLocalDays(new Date(), -60)),
      },
      runFitness: {
        benchmark: { distanceM: 5000, timeS: 1540 },
        vdot: null,
        source: "manual",
      },
    };
    // The last stage, begun last week: the run three days ago is one of
    // its two days by its length, and this run the other.
    h.programState = {
      runDays: [],
      runPlan: {
        mode: "starter",
        stage: 9,
        stageWeekKey: MONDAY,
        stageStartedWeek: LAST_MONDAY,
      },
    };
  });

  it("opens on the full reward in coral: the photo, the sentence, every stage filled", async () => {
    renderLastSession("Yes");
    expect(document.querySelector("[data-finish-band]")).not.toBeNull();
    await save();
    const reward = document.querySelector('[data-finish-register="reward"]');
    expect(reward).not.toBeNull();
    const line = reward!.querySelector("[data-finish-line]") as HTMLElement;
    expect(line).toHaveTextContent("You finished the last week of your plan.");
    expect(line.querySelector(".text-running-strong")).toHaveTextContent(
      "the last week"
    );
    // On the last session the reward leads and the route stays below.
    expect(
      reward!.querySelector('[data-finish-photo="run"] img')
    ).toHaveAttribute("alt", "");
    expect(reward!.querySelector("[data-finish-photo] h1")).toBeInTheDocument();
    expect(document.querySelector("[data-finish-band]")).toBeNull();
    expect(reward!.querySelector("[data-finish-object]")).not.toBeNull();
    const weeks = (await waitFor(() => {
      const bar = document.querySelector("[data-plan-weeks]");
      expect(bar).not.toBeNull();
      return bar;
    })) as HTMLElement;
    expect(weeks.querySelectorAll("[data-plan-week]")).toHaveLength(9);
    expect(weeks).toHaveTextContent("Stage 1Stage 9");
  });

  it("offers what comes next on the spot, the 5K with today's predicted time", async () => {
    renderLastSession("Yes");
    await save();
    const next = await screen.findByRole("group", { name: "What’s next" });
    expect(
      screen.getByRole("heading", { name: "What’s next" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Train for a 5K" })
    ).toHaveAccessibleDescription(
      "About 25:40 today. At a race or on your own, on a date you pick."
    );
    // Taking one answers Home's Done card too, and opens Run plan.
    fireEvent.click(next.querySelectorAll("button")[1] as HTMLButtonElement);
    expect(await screen.findByTestId("run-plan")).toBeInTheDocument();
    const startedOn = (h.auth.profile.starterGoal as { startedOn: string })
      .startedOn;
    expect(
      Object.keys(localStorage).some((key) =>
        key.endsWith(`tropos-starter-done-${startedOn}`)
      )
    ).toBe(true);
  });

  it("leaves Home's Done card asking when the runner only taps Done", async () => {
    renderLastSession("Yes");
    await save();
    expect(
      Object.keys(localStorage).some((key) =>
        key.includes("tropos-starter-done-")
      )
    ).toBe(false);
  });

  it("is the calm summary until the runner says they ran all of it (E1)", async () => {
    renderLastSession();
    expect(screen.getByText("Did you run all of it?")).toBeInTheDocument();
    await save();
    expect(
      document.querySelector('[data-finish-register="summary"]')
    ).not.toBeNull();
    // The question stays, and the answer is saved as a change.
    fireEvent.click(screen.getByRole("radio", { name: "Walked some" }));
    fireEvent.click(
      await screen.findByRole("button", { name: /Save changes/ })
    );
    await waitFor(() =>
      expect(
        pendingDocumentWrites("runner", "users/runner/runs").at(-1)?.data
      ).toMatchObject({ ranAll: "some" })
    );
  });

  it("is the calm summary for a run before the last stage is done", async () => {
    h.programState = {
      runDays: [],
      runPlan: { mode: "starter", stage: 8, stageWeekKey: MONDAY },
    };
    renderFinished();
    await save();
    expect(
      document.querySelector('[data-finish-register="summary"]')
    ).not.toBeNull();
    expect(document.querySelector("[data-plan-weeks]")).toBeNull();
    expect(screen.queryByRole("group", { name: "What’s next" })).toBeNull();
  });
});

describe("RunSummary — the goal race", () => {
  it("is the plan's reward, every week of the plan filled, with no next goals", async () => {
    h.auth.profile = { displayName: "Runner", runMode: "race_prep" };
    h.programState = {
      runDays: [],
      runPlan: {
        mode: "race_prep",
        currentWeek: 11,
        totalWeeks: 12,
        raceGoal: { distance: "10k", targetDate: TODAY },
      },
    };
    renderFinished({
      distance: 10000,
      elapsed: 3000,
      runConfig: { activityType: "race" },
    });
    await save();
    const reward = document.querySelector('[data-finish-register="reward"]');
    expect(reward?.querySelector("[data-finish-line]")).toHaveTextContent(
      "You finished the last week of your plan."
    );
    const weeks = (await waitFor(() => {
      const bar = document.querySelector("[data-plan-weeks]");
      expect(bar).not.toBeNull();
      return bar;
    })) as HTMLElement;
    expect(weeks.querySelectorAll("[data-plan-week]")).toHaveLength(12);
    expect(weeks).toHaveTextContent("Week 1Week 12");
    expect(screen.queryByRole("group", { name: "What’s next" })).toBeNull();
  });
});

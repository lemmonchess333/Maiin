/**
 * RunSummary state that belongs to one saved run, opened on its receipt.
 *
 * 1. The off-plan prompt's dismissal is stored per saved run. It is read
 *    while rendering, once per run id, so a run already decided never
 *    paints the prompt; the read used to be an effect, which let the
 *    first commit show the prompt and then hid it.
 * 2. The pace insight's loading flag is derived from the inputs the
 *    history was read for (account, run, corrected distance). When they
 *    change, the insight reads as loading from that render until the new
 *    read settles; the flag used to go up one commit late.
 *
 * 3. Save queues the run under one id before any server write, and a
 *    Retry after a later step failed resumes against that id, so the run
 *    is saved once (`completeRun`).
 *
 * 4. The goal race (`racePrediction.ts`): set against the last prediction
 *    Tropos made before it, and saved with the predictions on the run; a
 *    shorter run on race day is neither.
 *
 * The mocked `useProgram` runs at the top of every render, so it records
 * what the previous commit left in the DOM — that is how a commit that
 * showed something for one frame is caught. Firestore runs on the one
 * fake (ADR-0009); the page's heavy children are stubbed.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { RUN } from "@/test/journeyScreens";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { Link, MemoryRouter, Route, Routes } from "react-router-dom";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({
  db: {},
  auth: { currentUser: { uid: "runner" } },
}));

const h = vi.hoisted(() => ({
  auth: { user: { uid: "runner" }, profile: { displayName: "Runner" } },
  domAtRender: [] as string[],
  paceLoading: [] as boolean[],
  paceEnabled: [] as boolean[],
  paceRuns: [] as { id?: string }[],
  markManualComplete: vi.fn(),
  skipRunDay: vi.fn(),
  track: vi.fn(),
  mapProps: [] as Record<string, unknown>[],
  runDays: undefined as
    | undefined
    | {
        id: string;
        date: string;
        dayIndex?: number;
        templateId: string;
        type?: string;
        status: string;
      }[],
  runPlan: undefined as
    | {
        currentWeek: number;
        totalWeeks: number;
        raceGoal?: { distance: string; targetDate: string };
        phase?: "recovery";
        recoveryEndDate?: string;
      }
    | undefined,
  failedOptional: null as "kudos" | "week" | null,
  optionalAttempts: [] as string[],
  /** What the share sheet was last given: the card's data and its extra
   *  actions (Export GPX among them). */
  shareSheet: null as null | { data: { date?: string }; extras?: unknown },
  gpx: [] as string[],
}));
vi.mock("@/lib/auth", () => ({
  useAuth: () => h.auth,
  useUid: () => h.auth.user.uid,
  useUidForStorageKey: () => h.auth.user.uid,
}));
vi.mock("@/features/program/useProgram", () => ({
  useProgram: () => {
    h.domAtRender.push(document.body.textContent ?? "");
    return {
      markManualComplete: h.markManualComplete,
      skipRunDay: h.skipRunDay,
      programState: {
        runDays: h.runDays ?? [{ id: "rd-1", status: "planned" }],
        runPlan: h.runPlan,
      },
    };
  },
}));
vi.mock("@/hooks/usePaceInsight", () => ({
  usePaceInsightFromRuns: (
    runs: { id?: string }[],
    opts: { loading?: boolean; enabled?: boolean }
  ) => {
    h.paceLoading.push(opts.loading ?? false);
    h.paceEnabled.push(opts.enabled ?? true);
    h.paceRuns = runs;
    return { insight: null, accept: vi.fn(), dismiss: vi.fn() };
  },
}));
vi.mock("@/hooks/useDistanceUnit", () => ({
  useDistanceUnit: () => "km" as const,
}));
vi.mock("@/hooks/usePrivacyZones", () => ({
  usePrivacyZones: () => ({
    zones: [],
    loading: false,
    error: null,
    // The save confirms the zones before it cuts a trace (none here).
    confirmZones: async () => [],
  }),
}));
const net = vi.hoisted(() => ({ online: true }));
vi.mock("@/hooks/useOnlineStatus", () => ({
  useOnlineStatus: () => ({ isOnline: net.online }),
}));
/* The run finish's wait for segment efforts (Run30 call 1), shortened so
   a test can watch it close. */
vi.mock("@/lib/segments", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/segments")>()),
  FINISH_SEGMENT_WAIT_MS: 1000,
}));
vi.mock("@/hooks/useShoes", () => ({
  useShoes: () => ({ updateMileage: vi.fn(), defaultShoe: null }),
}));
const week = vi.hoisted(() => ({
  pulse: null as null | {
    lifts: null;
    runs: { count: number; km: number; planned: number | null };
    streak: null;
  },
}));
vi.mock("@/hooks/useWeekPulse", () => ({ useWeekPulse: () => week.pulse }));
// The streak a run's post measures against (Soc15); none here.
vi.mock("@/features/streaks/useStreaks", () => ({
  useStreaks: () => ({ streakWithDay: () => null }),
}));
vi.mock("@/lib/lifecycleAnalytics", () => ({ track: h.track }));
vi.mock("@/components/run/RunMapLazy", () => ({
  default: (props: Record<string, unknown>) => {
    h.mapProps.push(props);
    return null;
  },
}));
vi.mock("@/components/analytics/ElevationProfile", () => ({
  default: () => null,
}));
vi.mock("@/components/share/ShareCardSheet", () => ({
  default: (props: { data: { date?: string }; extras?: unknown }) => {
    h.shareSheet = props;
    return null;
  },
  ShareCardSheet: () => null,
}));
vi.mock("@/lib/shareRoute", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/shareRoute")>()),
  shareGpx: async (gpx: string) => {
    h.gpx.push(gpx);
    return "shared" as const;
  },
}));
vi.mock("@/components/social/CircleShareSheet", () => ({
  default: () => null,
}));
vi.mock("@/components/workout/CompletionExtras", () => ({
  default: () => null,
}));
vi.mock("@/components/run/PaceInsightCard", () => ({ default: () => null }));
// A reward's confetti draws on a canvas jsdom does not have. Its reset is
// called when the hero unmounts after the library has loaded.
vi.mock("canvas-confetti", () => ({
  default: Object.assign(vi.fn(), { reset: vi.fn() }),
}));
vi.mock("@/components/WeekPulseView", () => ({ default: () => null }));
// Saved, the week is the first screen's, with what comes next under it.
vi.mock("@/components/run/RunFinishWeek", () => ({
  default: ({ next }: { next: string | null }) => {
    h.optionalAttempts.push("week");
    if (h.failedOptional === "week")
      throw new TypeError("Importing a module script failed.");
    return next;
  },
}));
vi.mock("@/components/social/SavedSessionKudos", () => ({
  default: () => {
    h.optionalAttempts.push("kudos");
    if (h.failedOptional === "kudos")
      throw new TypeError("Importing a module script failed.");
    return null;
  },
}));

import RunSummary from "../RunSummary";
import { runPhoto } from "@/lib/homePhotos";
import { benchmarkEffortOf, type EffortRun } from "@/lib/benchmarkEfforts";
import { pendingDocumentWrites, queueDurableWrite } from "@/lib/offlineQueue";
import {
  readStoredRun,
  writeStoredRun,
  RUN_RESUME_SCHEMA_VERSION,
} from "@/lib/runResumeStorage";
import { DEFAULT_CONFIG } from "@/components/run/runConfigDefaults";
import { localDateString } from "@/lib/dateHelpers";
import { formatTimeOfDay } from "@/utils/formatters";
import {
  appendHeartRateSample,
  beginMoving,
  clearHeartRateSessionsForUser,
  pauseMoving,
} from "@/lib/heartRateSession";
import * as firestoreWrite from "@/lib/firestoreWrite";
import {
  allPaths,
  deferReads,
  flushSnapshots,
  readDoc,
  readsAt,
  releaseAllReads,
  resetFirestore,
  resumeReads,
  seedFirestore,
} from "@/test/firestoreHarness";

const RUNS_PATH = "users/runner/runs";
import { Timestamp } from "firebase/firestore";

/** The question waits for the finish to be seen (`RunCountQuestion`). */
const ASKED = { timeout: 4000 };

/** A valid outdoor run, already saved (the receipt), that didn't match
 *  today's planned tempo — the shape that raises the off-plan prompt. */
function savedRun(notes = "") {
  return {
    savedRun: {
      uid: "runner",
      id: "run-1",
      notes,
      relativeEffort: null,
    },
    points: [],
    distance: 5000,
    elapsed: 1500,
    splits: [],
    mileSplits: [],
    elevationGain: 0,
    runConfig: {
      activityType: "freerun",
      planMetadata: {
        planMode: "starter",
        planSource: "today_plan",
        plannedRunDayIndex: 2,
        plannedTemplateId: "tempo_run",
        plannedTemplateType: "tempo",
        actualTemplateId: null,
        matchedPlanExact: false,
        matchedPlanType: false,
        offPlan: true,
        planWeekIndex: null,
        planTotalWeeks: null,
        scheduledRunId: "rd-1",
      },
    },
  };
}

function renderSummary(extra: Record<string, unknown> = {}) {
  return render(
    <MemoryRouter
      initialEntries={[
        { pathname: "/run-summary", state: { ...savedRun(), ...extra } },
      ]}
    >
      <Routes>
        <Route path="/run-summary" element={<RunSummary />} />
      </Routes>
      {/* A same-run receipt with edited notes — what RunSummary's own
          notes update replaces the location state with. */}
      <Link to="/run-summary" state={savedRun("Felt strong")}>
        Replace receipt
      </Link>
    </MemoryRouter>
  );
}

beforeEach(() => {
  resetFirestore();
  localStorage.clear();
  week.pulse = null;
  h.domAtRender.length = 0;
  h.paceLoading.length = 0;
  h.markManualComplete.mockReset();
  h.markManualComplete.mockResolvedValue({ status: "applied" });
  h.skipRunDay.mockReset();
  h.skipRunDay.mockResolvedValue({ status: "applied" });
  h.failedOptional = null;
  h.optionalAttempts.length = 0;
  h.shareSheet = null;
  h.gpx.length = 0;
  h.runDays = undefined;
});
afterEach(() => {
  resumeReads();
  releaseAllReads();
  cleanup();
});

const ASKS = "Count it as today’s tempo run?";
/** Vaul keeps a closing sheet drawn until its way out has played, which
 *  jsdom never does. */
const expectClosed = () =>
  expect(screen.getByText(ASKS).closest("[role=dialog]")).toHaveAttribute(
    "data-state",
    "closed"
  );
/** Today's planned run, as the plan stores it. */
const plannedToday = (templateId: string, type: string) => [
  {
    id: "rd-1",
    date: localDateString(),
    dayIndex: new Date().getDay(),
    templateId,
    type,
    status: "planned",
  },
];

describe("RunSummary — whether a run counts, once decided later", () => {
  beforeEach(() => {
    h.runDays = plannedToday("tempo_20", "tempo");
  });

  it("an undecided run is asked about (the fixture reaches it)", async () => {
    renderSummary();
    expect(await screen.findByText(ASKS, {}, ASKED)).toBeInTheDocument();
    expect(screen.getByText("Your run is saved either way")).toBeVisible();
    // What was planned beside what was run.
    expect(screen.getByText("Planned")).toBeInTheDocument();
    expect(screen.getByText("Free run")).toBeInTheDocument();
  });

  it("closing it is Decide later: the plan is left alone and it is not asked again", async () => {
    const first = renderSummary();
    await screen.findByText(ASKS, {}, ASKED);
    fireEvent.click(screen.getByRole("button", { name: "Close sheet" }));
    await waitFor(expectClosed);
    expect(h.markManualComplete).not.toHaveBeenCalled();
    expect(h.skipRunDay).not.toHaveBeenCalled();
    first.unmount();

    renderSummary();
    // POSITIVE anchor: the saved summary is on screen, past the wait.
    expect(await screen.findByText("Saved")).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 1600));
    expect(screen.queryByText(ASKS)).toBeNull();
  });

  it("asks nothing about a day this run has done by itself", async () => {
    // A free run on an easy day is that day's run.
    h.runDays = plannedToday("easy_30", "easy");
    renderSummary();
    expect(
      await screen.findByRole("heading", { name: "Easy 30 done" })
    ).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 1600));
    expect(screen.queryByText(/^Count it as/)).toBeNull();
  });
});

describe("RunSummary — optional panels cannot lose a saved receipt", () => {
  it.each(["kudos", "week"] as const)(
    "keeps Done and the durable same-ID run when %s fails",
    async (panel) => {
      const online = vi
        .spyOn(navigator, "onLine", "get")
        .mockReturnValue(false);
      const errors = vi.spyOn(console, "error").mockImplementation(() => {});
      try {
        queueDurableWrite("runner", "users/runner/runs", "run-1", {
          distance: 4988.9664,
          duration: 1500,
        });
        const before = pendingDocumentWrites("runner", "users/runner/runs");
        const completedBefore = h.track.mock.calls.length;
        h.failedOptional = panel;
        renderSummary();
        await waitFor(() => expect(h.optionalAttempts).toContain(panel));
        expect(
          await screen.findByRole("button", { name: RUN.done })
        ).toBeInTheDocument();
        expect(
          screen.getByText("Saved on this phone · waiting to sync")
        ).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: RUN.save })).toBeNull();
        expect(pendingDocumentWrites("runner", "users/runner/runs")).toEqual(
          before
        );
        expect(before).toHaveLength(1);
        expect(before[0]).toMatchObject({
          id: "run-1",
          data: { distance: 4988.9664 },
        });
        expect(h.track).toHaveBeenCalledTimes(completedBefore);
      } finally {
        errors.mockRestore();
        online.mockRestore();
      }
    }
  );
});

describe("RunSummary — the page says only what the plan took", () => {
  beforeEach(() => {
    h.runDays = plannedToday("tempo_20", "tempo");
  });

  it("ticks the planned run off when the writer did", async () => {
    renderSummary();
    // The E2E journeys answer by this (src/test/journeyScreens.ts).
    fireEvent.click(
      await screen.findByRole("button", { name: RUN.markPlannedDone }, ASKED)
    );
    expect(await screen.findByText("Tempo run ticked off")).toBeInTheDocument();
    expect(h.markManualComplete).toHaveBeenCalledWith("rd-1");
    expectClosed();
  });

  it("says a skipped run was skipped", async () => {
    renderSummary();
    fireEvent.click(
      await screen.findByRole(
        "button",
        { name: "No, skip the tempo run" },
        ASKED
      )
    );
    expect(await screen.findByText("Tempo run skipped")).toBeInTheDocument();
    expect(h.skipRunDay).toHaveBeenCalledWith("rd-1");
  });

  it.each([
    [RUN.markPlannedDone, h.markManualComplete, "Tempo run ticked off"],
    ["No, skip the tempo run", h.skipRunDay, "Tempo run skipped"],
  ])(
    "a refused %s keeps the question and claims nothing",
    async (name, writer, claim) => {
      writer.mockResolvedValue({ status: "declined", reason: null });
      renderSummary();
      fireEvent.click(await screen.findByRole("button", { name }, ASKED));
      await waitFor(() => expect(writer).toHaveBeenCalledTimes(1));
      // POSITIVE anchor: the question is still there and can be answered.
      await waitFor(() =>
        expect(screen.getByRole("button", { name })).not.toHaveAttribute(
          "aria-busy"
        )
      );
      expect(screen.getByText(ASKS)).toBeInTheDocument();
      expect(screen.queryByText(claim)).toBeNull();
      fireEvent.click(screen.getByRole("button", { name }));
      await waitFor(() => expect(writer).toHaveBeenCalledTimes(2));
    }
  );
});

describe("RunSummary — past runs are read once", () => {
  /* The history (every saved run, routes and all) feeds the pace badge
     and the Pro insight. The run on the screen is handed to both on its
     own, so the read need not follow it: it used to restart on every
     corrected distance and every replaced receipt, such as a notes edit,
     reading the whole history again each time. */
  it("does not read the history again when the receipt is replaced", async () => {
    renderSummary();
    // POSITIVE anchor: the first history read settled.
    await waitFor(() => expect(h.paceLoading.at(-1)).toBe(false));
    const runReads = () => readsAt(RUNS_PATH).length;
    const before = runReads();
    expect(before).toBeGreaterThan(0);

    const from = h.paceLoading.length;
    fireEvent.click(screen.getByRole("link", { name: "Replace receipt" }));
    await waitFor(() => expect(h.paceLoading.length).toBeGreaterThan(from));

    expect(runReads()).toBe(before);
    expect(h.paceLoading.slice(from).every((loading) => !loading)).toBe(true);
  });
});

describe("RunSummary — the week's runs are counted once", () => {
  afterEach(() => {
    h.runPlan = undefined;
    h.runDays = undefined;
    delete (h.auth.profile as Record<string, unknown>).runMode;
  });

  it("leaves the week's runs to the card, with no second count", async () => {
    week.pulse = {
      lifts: null,
      runs: { count: 2, km: 9.5, planned: 3 },
      streak: null,
    };
    renderSummary();
    expect(await screen.findByText("Saved")).toBeInTheDocument();
    expect(screen.queryByText("runs this week")).toBeNull();
    expect(screen.queryByText(/2\s*of\s*3/)).toBeNull();
  });

  it("names a race plan's week", async () => {
    (h.auth.profile as Record<string, unknown>).runMode = "race_prep";
    h.runPlan = {
      currentWeek: 2,
      totalWeeks: 12,
      raceGoal: { distance: "10k", targetDate: "2099-04-18" },
    };
    week.pulse = {
      lifts: null,
      runs: { count: 2, km: 9.5, planned: 3 },
      streak: null,
    };
    renderSummary();
    expect(await screen.findByText("Week 3 of 12")).toBeInTheDocument();
    expect(screen.queryByText("runs this week")).toBeNull();
  });

  /* Owner, 1 Nov 2026: "Week 15 of 15" under a run two weeks after the
     marathon. The plan's counter stays on race week once the race is
     past, so read alone it never moves on. */
  const daysFromToday = (days: number) => {
    const d = new Date();
    d.setDate(d.getDate() + days);
    return localDateString(d);
  };

  it("names race week for a race run begun on race day and reviewed after midnight", async () => {
    // The run is dated by its start; read on today, the day after the
    // race, the kicker named no week under the race itself.
    (h.auth.profile as Record<string, unknown>).runMode = "race_prep";
    const raceDay = daysFromToday(-1);
    h.runPlan = {
      currentWeek: 11,
      totalWeeks: 12,
      raceGoal: { distance: "10k", targetDate: raceDay },
    };
    const startedAt = new Date(`${raceDay}T22:30:00`).getTime();
    renderSummary({
      identity: {
        uid: "runner",
        sessionId: "race-run",
        runId: "race-run",
        scheduledRunId: null,
        startedAt,
        startLocalDate: raceDay,
        originTimeZone: "UTC",
      },
    });
    expect(await screen.findByText("Week 12 of 12")).toBeInTheDocument();
  });

  it("names the run after the run's own day as next, for a run saved after midnight", async () => {
    // Read from today, a Sunday-night run saved after midnight skipped
    // Monday's run and named Tuesday's.
    const yesterday = daysFromToday(-1);
    const today = daysFromToday(0);
    h.runDays = [
      { id: "today", date: today, templateId: "easy_30", status: "planned" },
      {
        id: "tomorrow",
        date: daysFromToday(1),
        templateId: "tempo_run",
        status: "planned",
      },
    ];
    renderSummary({
      identity: {
        uid: "runner",
        sessionId: "late-run",
        runId: "late-run",
        scheduledRunId: null,
        startedAt: new Date(`${yesterday}T23:30:00`).getTime(),
        startLocalDate: yesterday,
        originTimeZone: "UTC",
      },
    });
    const weekday = new Date(`${today}T12:00:00`).toLocaleDateString("en-GB", {
      weekday: "long",
    });
    expect(
      await screen.findByText(new RegExp(`^Next: .* · ${weekday}$`))
    ).toBeInTheDocument();
  });

  it("shares and exports a run under its own day, for a run shared after midnight", async () => {
    // Dated by the moment of sharing, a Sunday-night run shared after
    // midnight went out as Monday's: the saved run's page says Sunday.
    const yesterday = daysFromToday(-1);
    const startedAt = new Date(`${yesterday}T23:30:00`).getTime();
    renderSummary({
      identity: {
        uid: "runner",
        sessionId: "late-run",
        runId: "late-run",
        scheduledRunId: null,
        startedAt,
        startLocalDate: yesterday,
        originTimeZone: "UTC",
      },
    });
    const runDay = new Date(startedAt).toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
    fireEvent.click(await screen.findByRole("button", { name: "Share" }));
    await waitFor(() => expect(h.shareSheet?.data.date).toBe(runDay));
    // The sheet's Export GPX names the track by the same day.
    cleanup();
    render(<>{h.shareSheet?.extras as React.ReactNode}</>);
    fireEvent.click(screen.getByRole("button", { name: "Export GPX" }));
    await waitFor(() => expect(h.gpx).toHaveLength(1));
    expect(h.gpx[0]).toContain(`Tropos Run ${runDay}`);
  });

  it("counts no plan week once race day has passed", async () => {
    (h.auth.profile as Record<string, unknown>).runMode = "race_prep";
    h.runPlan = {
      currentWeek: 14,
      totalWeeks: 15,
      raceGoal: { distance: "marathon", targetDate: daysFromToday(-15) },
    };
    renderSummary();
    expect(await screen.findByText("Saved")).toBeInTheDocument();
    expect(screen.queryByText(/Week \d+ of \d+/)).toBeNull();
  });

  it("counts the recovery's week while the runner recovers", async () => {
    (h.auth.profile as Record<string, unknown>).runMode = "race_prep";
    h.runPlan = {
      currentWeek: 14,
      totalWeeks: 15,
      raceGoal: { distance: "marathon", targetDate: daysFromToday(-10) },
      phase: "recovery",
      recoveryEndDate: daysFromToday(18),
    };
    renderSummary();
    expect(await screen.findByText("Recovery week 2 of 4")).toBeInTheDocument();
    expect(screen.queryByText("Week 15 of 15")).toBeNull();
  });
});

describe("RunSummary — grade-adjusted pace", () => {
  // Under the average pace, in the words the split's average uses. It was
  // a sentence of its own, centred under a card set left.
  it("stands under the average pace as what it would be on the flat", async () => {
    render(
      <MemoryRouter
        initialEntries={[
          {
            pathname: "/run-summary",
            state: { ...savedRun(), elevationGain: 100 },
          },
        ]}
      >
        <Routes>
          <Route path="/run-summary" element={<RunSummary />} />
        </Routes>
      </MemoryRouter>
    );
    const tile = (await screen.findByText("Average pace")).parentElement!;
    expect(tile.textContent).toMatch(/On the flat \d+:\d{2}$/);
  });
});

describe("RunSummary — Save", () => {
  /** The same run, finished and not yet saved: no receipt. */
  function renderUnsaved(extra: Record<string, unknown> = {}) {
    const { savedRun: _receipt, ...run } = savedRun();
    return render(
      <MemoryRouter
        initialEntries={[
          { pathname: "/run-summary", state: { ...run, ...extra } },
        ]}
      >
        <Routes>
          <Route path="/run-summary" element={<RunSummary />} />
        </Routes>
      </MemoryRouter>
    );
  }
  const queued = () => pendingDocumentWrites("runner", "users/runner/runs");

  let online: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    h.track.mockReset();
    // Offline, the run waits in the queue, where the test can read it.
    online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  });
  afterEach(() => online.mockRestore());

  it("keeps a route-free run’s photograph, title and result through Save", async () => {
    renderUnsaved({
      runConfig: {
        ...DEFAULT_CONFIG,
        activityType: "tempo",
        place: "treadmill",
      },
    });
    const save = await screen.findByRole("button", { name: RUN.save });
    const expectCard = () => {
      const card = document.querySelector('[data-finish-photo="run"]')!;
      expect(card.querySelector("img")).toHaveAttribute(
        "src",
        runPhoto("tempo", localDateString())
      );
      expect(card.querySelector("img")).toHaveAttribute("alt", "");
      expect(card.querySelector("h1")).toHaveTextContent(/.+/);
      expect(document.querySelectorAll("h1")).toHaveLength(1);
      expect(document.querySelector("[data-finish-figure]")).toHaveTextContent(
        "5.00"
      );
      expect(document.querySelector("[data-finish-caption]")).toHaveTextContent(
        "km in 25:00"
      );
      expect(document.querySelector("[data-finish-band]")).toBeNull();
    };
    await waitFor(expectCard);
    fireEvent.click(save);
    await screen.findByRole("button", { name: RUN.done });
    await waitFor(expectCard);
    expect(queued()).toHaveLength(1);
  });

  it("says it was the first run when the history answers after Save", async () => {
    online.mockReturnValue(true);
    deferReads();
    renderUnsaved();
    fireEvent.click(await screen.findByRole("button", { name: RUN.save }));
    await screen.findByRole("button", { name: RUN.done });
    expect(screen.queryByText(/first run/i)).toBeNull();
    await act(async () => {
      resumeReads();
      releaseAllReads();
    });
    expect((await screen.findAllByText(/first run/i)).length).toBeGreaterThan(
      0
    );
  });

  it("leaves on Done at once with a note still to send", async () => {
    online.mockReturnValue(true);
    render(
      <MemoryRouter
        initialEntries={[{ pathname: "/run-summary", state: savedRun() }]}
      >
        <Routes>
          <Route path="/run-summary" element={<RunSummary />} />
          <Route path="/program" element={<p>Train</p>} />
        </Routes>
      </MemoryRouter>
    );
    fireEvent.change(await screen.findByLabelText("Run notes"), {
      target: { value: "Felt strong" },
    });
    // The server's answer never comes: a slow connection.
    const write = vi
      .spyOn(firestoreWrite, "updateDocGuarded")
      .mockReturnValue(new Promise(() => {}));
    try {
      fireEvent.click(screen.getByRole("button", { name: RUN.done }));
      expect(await screen.findByText("Train")).toBeInTheDocument();
      expect(
        queued().at(-1) ?? readDoc("users/runner/runs/run-1")
      ).toMatchObject(
        queued().length
          ? { id: "run-1", merge: true, data: { notes: "Felt strong" } }
          : { notes: "Felt strong" }
      );
    } finally {
      write.mockRestore();
    }
  });

  it("queues the run, then shows it saved", async () => {
    renderUnsaved();
    expect(
      await screen.findByRole("heading", { name: "Run done", level: 1 })
    ).toBeInTheDocument();
    // The E2E journeys save and leave by these (src/test/journeyScreens.ts).
    fireEvent.click(await screen.findByRole("button", { name: RUN.save }));
    expect(
      await screen.findByRole("button", { name: RUN.done })
    ).toBeInTheDocument();
    expect(queued()).toHaveLength(1);
    expect(queued()[0].data).toMatchObject({
      distance: 5000,
      duration: 1500,
      isInvalid: false,
      scheduledRunId: "rd-1",
    });
    expect(h.track).toHaveBeenCalledWith("run_completed");
    expect(
      screen.getByText("Saved on this phone · waiting to sync")
    ).toBeInTheDocument();
  });

  it("saves without a weekly league line", async () => {
    renderUnsaved();
    await screen.findByRole("heading", { name: "Run done", level: 1 });
    expect(screen.queryByText(/league/i)).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: RUN.save }));
    await screen.findByRole("button", { name: RUN.done });
    expect(queued()).toHaveLength(1);
    expect(screen.queryByText(/league/i)).toBeNull();
  });

  it("counts a Watch run as one, with how much of it the heart rate covered", async () => {
    // The connected-training proposal's measurement of paired runs and
    // coverage: a band, never a reading, and no run or session id.
    const startedAt = Date.now() - 1_600_000;
    renderUnsaved({
      watchCompanionUsed: true,
      finishedAt: Date.now() - 10_000,
      identity: {
        uid: "runner",
        sessionId: "watch-run",
        runId: "watch-run",
        scheduledRunId: "rd-1",
        startedAt,
        startLocalDate: localDateString(new Date(startedAt)),
        originTimeZone: "UTC",
      },
    });
    fireEvent.click(await screen.findByRole("button", { name: RUN.save }));
    expect(
      await screen.findByRole("button", { name: RUN.done })
    ).toBeInTheDocument();
    expect(h.track).toHaveBeenCalledWith("run_completed", {
      watchCompanion: true,
      // No Watch readings reached this phone.
      heartRateCoverage: "none",
    });
  });

  it.each(["save", "discard"])(
    "an older review cannot clear the next run on %s",
    async (action) => {
      const now = Date.now();
      const identity = (id: string, startedAt: number) => ({
        uid: "runner",
        sessionId: id,
        runId: id,
        scheduledRunId: null,
        startedAt,
        startLocalDate: localDateString(new Date(startedAt)),
        originTimeZone: "UTC",
      });
      renderUnsaved({
        identity: identity("older-run", now - 1_800_000),
        finishedAt: now - 300_000,
      });
      const save = await screen.findByRole("button", { name: RUN.save });
      // Another tab starts a run on this account while review stays open.
      const newer = identity("next-run", now - 20_000);
      expect(
        writeStoredRun("runner", {
          v: RUN_RESUME_SCHEMA_VERSION,
          identity: newer,
          config: DEFAULT_CONFIG,
          startedAt: newer.startedAt,
          accumulatedSeconds: 20,
          isRunning: true,
          phase: "active",
          points: [],
          lastWriteAt: now,
        })
      ).toBe(true);
      if (action === "save") {
        fireEvent.click(save);
        await screen.findByRole("button", { name: RUN.done });
        expect(queued().map((entry) => entry.id)).toEqual(["older-run"]);
      } else {
        fireEvent.click(screen.getByRole("button", { name: "Discard" }));
        const dialog = await screen.findByRole("alertdialog");
        fireEvent.click(
          within(dialog).getByRole("button", { name: "Discard" })
        );
        expect(queued()).toHaveLength(0);
      }
      expect(readStoredRun("runner")?.identity).toEqual(newer);
    }
  );

  it("recovers a finished review after reload and saves under the start-time ID", async () => {
    const now = Date.now();
    const startedAt = now - 1_500_000;
    const finishedAt = now - 10_000;
    const startLocalDate = localDateString(new Date(startedAt));
    expect(
      writeStoredRun("runner", {
        v: RUN_RESUME_SCHEMA_VERSION,
        config: { ...DEFAULT_CONFIG, activityType: "freerun" },
        identity: {
          uid: "runner",
          sessionId: "recovered-run",
          runId: "recovered-run",
          scheduledRunId: null,
          startedAt,
          startLocalDate,
          originTimeZone: "UTC",
        },
        startedAt,
        accumulatedSeconds: 1500,
        isRunning: false,
        phase: "finished",
        finish: {
          finishedAt,
          distance: 5000,
          elapsed: 1500,
          splits: [],
          mileSplits: [],
          elevationGain: 0,
          routeQuality: null,
          workPortion: null,
        },
        points: [],
        lastWriteAt: now,
      })
    ).toBe(true);
    render(
      <MemoryRouter initialEntries={["/run-summary"]}>
        <Routes>
          <Route path="/run-summary" element={<RunSummary />} />
        </Routes>
      </MemoryRouter>
    );
    fireEvent.click(await screen.findByRole("button", { name: RUN.save }));
    expect(
      await screen.findByRole("button", { name: RUN.done })
    ).toBeInTheDocument();
    expect(queued()).toHaveLength(1);
    expect(queued()[0].id).toBe("recovered-run");
    expect(queued()[0].data).toMatchObject({ date: startLocalDate });
    expect(readStoredRun("runner")).toBeNull();
  });

  it("offers a run the app closed during, and saves it with what the phone kept", async () => {
    // Nobody opened Tropos for eight hours after the phone died.
    const lastWriteAt = Date.now() - 8 * 3_600_000;
    const startedAt = lastWriteAt - 3_000_000;
    const startLocalDate = localDateString(new Date(startedAt));
    // A little over 9 km at 3 m/s.
    const points = Array.from({ length: 3001 }, (_, i) => ({
      lat: 51.5 + (i * 3.01) / 111_195,
      lon: -0.12,
      rawLat: 51.5 + (i * 3.01) / 111_195,
      rawLon: -0.12,
      altitude: 10,
      accuracy: 5,
      speed: 3,
      timestamp: startedAt + i * 1000,
    }));
    writeStoredRun("runner", {
      v: RUN_RESUME_SCHEMA_VERSION,
      config: { ...DEFAULT_CONFIG, activityType: "freerun" },
      identity: {
        uid: "runner",
        sessionId: "cut-off-run",
        runId: "cut-off-run",
        scheduledRunId: null,
        startedAt,
        startLocalDate,
        originTimeZone: "UTC",
      },
      startedAt,
      recordingStartedAt: startedAt,
      accumulatedSeconds: 3000,
      isRunning: true,
      phase: "active",
      points,
      lastWriteAt,
    });
    render(
      <MemoryRouter initialEntries={["/run-summary"]}>
        <Routes>
          <Route path="/run-summary" element={<RunSummary />} />
        </Routes>
      </MemoryRouter>
    );
    expect(
      await screen.findByText("Tropos closed during this run")
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        `It ends at ${formatTimeOfDay(new Date(lastWriteAt))}, the last moment kept on this phone.`
      )
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: RUN.save }));
    expect(
      await screen.findByRole("button", { name: RUN.done })
    ).toBeInTheDocument();
    expect(queued()).toHaveLength(1);
    expect(queued()[0].id).toBe("cut-off-run");
    const saved = queued()[0].data as {
      date: string;
      duration: number;
      distance: number;
      splits: unknown[];
      mileSplits: unknown[];
    };
    expect(saved.date).toBe(startLocalDate);
    expect(saved.duration).toBe(3000);
    expect(Math.round(saved.distance / 100)).toBe(90);
    expect(saved.splits).toHaveLength(9);
    // Kept beside the kilometres, for a reader who runs in miles.
    expect(saved.mileSplits).toHaveLength(5);
    expect(readStoredRun("runner")).toBeNull();
    expect(screen.queryByText("Tropos closed during this run")).toBeNull();
  });

  it("pins Save run to the bottom of the screen, where Done takes its place", async () => {
    renderUnsaved();
    const save = await screen.findByRole("button", { name: RUN.save });
    const footer = save.closest("[data-testid='summary-footer']");
    // The one action in reach: pinned, alone, and after the notes it saves.
    expect(footer).not.toBeNull();
    expect(within(footer as HTMLElement).getAllByRole("button")).toEqual([
      save,
    ]);
    expect(screen.getAllByRole("button", { name: RUN.save })).toHaveLength(1);
    expect(
      screen.getByLabelText("Run notes").compareDocumentPosition(save) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    fireEvent.click(save);
    const done = await screen.findByRole("button", { name: RUN.done });
    const pinned = done.closest("[data-testid='summary-footer']");
    expect(pinned).not.toBeNull();
    // Share beside Done, its outline; Done the one filled button (DS4).
    expect(within(pinned as HTMLElement).getAllByRole("button")).toEqual([
      screen.getByRole("button", { name: "Share" }),
      done,
    ]);
    expect(screen.getAllByRole("button", { name: "Share" })).toHaveLength(1);
    expect(screen.queryByRole("button", { name: RUN.save })).toBeNull();
  });

  it.each(["[", "[]"])(
    "keeps the last run copy if the phone refuses all writes with queue %s",
    async (queue) => {
      const now = Date.now();
      const startedAt = now - 1_500_000;
      const identity = {
        uid: "runner",
        sessionId: "still-here",
        runId: "still-here",
        scheduledRunId: null,
        startedAt,
        startLocalDate: localDateString(new Date(startedAt)),
        originTimeZone: "UTC",
      };
      expect(
        writeStoredRun("runner", {
          v: RUN_RESUME_SCHEMA_VERSION,
          identity,
          config: DEFAULT_CONFIG,
          startedAt,
          accumulatedSeconds: 1500,
          isRunning: false,
          phase: "paused",
          points: [],
          lastWriteAt: now,
        })
      ).toBe(true);
      localStorage.setItem("tropos_offline_queue", queue);
      renderUnsaved({ identity, finishedAt: now });
      const save = await screen.findByRole("button", { name: RUN.save });
      const full = vi
        .spyOn(Storage.prototype, "setItem")
        .mockImplementation(() => {
          throw new DOMException("full", "QuotaExceededError");
        });
      try {
        fireEvent.click(save);
        await screen.findByRole("button", { name: "Retry" });
      } finally {
        full.mockRestore();
      }
      expect(readStoredRun("runner")?.identity).toEqual(identity);
      expect(localStorage.getItem("tropos_offline_queue")).toBe(queue);
    }
  );

  it("retains the distance draft until durable acceptance, including a refused queue write", async () => {
    const now = Date.now();
    expect(
      writeStoredRun("runner", {
        v: RUN_RESUME_SCHEMA_VERSION,
        config: { ...DEFAULT_CONFIG, activityType: "manual" },
        startedAt: now - 1_500_000,
        accumulatedSeconds: 1500,
        isRunning: false,
        phase: "paused",
        points: [],
        lastWriteAt: now,
        manualDistanceDraft: { version: 1, raw: "3.10", unit: "mi" },
      })
    ).toBe(true);
    renderUnsaved();
    expect(readStoredRun("runner")?.manualDistanceDraft?.raw).toBe("3.10");
    const originalSet = Storage.prototype.setItem;
    const refused = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(function (this: Storage, key, value) {
        if (key === "tropos_offline_queue")
          throw new DOMException("quota", "QuotaExceededError");
        return originalSet.call(this, key, value);
      });
    try {
      fireEvent.click(await screen.findByRole("button", { name: RUN.save }));
      const retry = await screen.findByRole("button", { name: "Retry" });
      // The failure answers where Save run was, not somewhere up the page.
      expect(retry.closest("[data-testid='summary-footer']")).not.toBeNull();
      expect(queued()).toHaveLength(0);
      expect(readStoredRun("runner")?.manualDistanceDraft?.raw).toBe("3.10");
      refused.mockRestore();
      fireEvent.click(screen.getByRole("button", { name: "Retry" }));
      expect(
        await screen.findByRole("button", { name: RUN.done })
      ).toBeInTheDocument();
      expect(queued()).toHaveLength(1);
      expect(readStoredRun("runner")).toBeNull();
    } finally {
      refused.mockRestore();
    }
  });

  it("saves the run once when a Retry follows a later step's failure", async () => {
    // The run is queued, then the step after it throws.
    h.track.mockImplementationOnce(() => {
      throw new Error("analytics down");
    });
    renderUnsaved();
    fireEvent.click(await screen.findByRole("button", { name: "Save run" }));
    fireEvent.click(await screen.findByRole("button", { name: "Retry" }));
    expect(
      await screen.findByRole("button", { name: "Done" })
    ).toBeInTheDocument();
    expect(queued()).toHaveLength(1);
    // The first run's event fired with the first save, and only then.
    expect(h.track).toHaveBeenCalledTimes(1);
    // The page holds the queued run's id, so it knows the run is waiting.
    expect(
      screen.getByText("Saved on this phone · waiting to sync")
    ).toBeInTheDocument();
  });
});

describe("RunSummary — the run's name", () => {
  /** Today's planned 20-minute tempo, run as planned and not yet saved. */
  function renderPlannedTempo() {
    const { savedRun: _receipt, ...run } = savedRun();
    const state = {
      ...run,
      runConfig: {
        ...DEFAULT_CONFIG,
        activityType: "tempo",
        planMetadata: {
          ...run.runConfig.planMetadata,
          plannedTemplateId: "tempo_20",
          plannedTemplateType: "tempo",
          actualTemplateId: "tempo_20",
          matchedPlanExact: true,
          matchedPlanType: true,
          offPlan: false,
        },
      },
    };
    return render(
      <MemoryRouter initialEntries={[{ pathname: "/run-summary", state }]}>
        <Routes>
          <Route path="/run-summary" element={<RunSummary />} />
        </Routes>
      </MemoryRouter>
    );
  }
  const queued = () => pendingDocumentWrites("runner", "users/runner/runs");

  let online: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  });
  afterEach(() => online.mockRestore());

  it("offers the planned session's name, in a field, before saving", async () => {
    renderPlannedTempo();
    const field = await screen.findByRole("textbox", { name: "Run name" });
    expect(field).toHaveValue("20 Min Tempo");
  });

  it("saves the name typed in its place, and shows it once saved", async () => {
    renderPlannedTempo();
    fireEvent.change(await screen.findByRole("textbox", { name: "Run name" }), {
      target: { value: "  Bridges loop " },
    });
    fireEvent.click(screen.getByRole("button", { name: RUN.save }));
    await screen.findByRole("button", { name: RUN.done });
    expect(queued()[0].data).toMatchObject({ name: "Bridges loop" });
    // The post has gone out under it, so the name is no longer a field.
    expect(screen.queryByRole("textbox", { name: "Run name" })).toBeNull();
    expect(screen.getByText("Bridges loop")).toBeInTheDocument();
  });

  it("saves the name it was given when the field is left empty", async () => {
    renderPlannedTempo();
    const field = await screen.findByRole("textbox", { name: "Run name" });
    fireEvent.change(field, { target: { value: "   " } });
    fireEvent.blur(field);
    // Left empty, the field gives the name back rather than saving none.
    expect(field).toHaveValue("20 Min Tempo");
    fireEvent.click(screen.getByRole("button", { name: RUN.save }));
    await screen.findByRole("button", { name: RUN.done });
    expect(queued()[0].data).toMatchObject({ name: "20 Min Tempo" });
  });

  it("caps a name at a line's length", async () => {
    renderPlannedTempo();
    const field = await screen.findByRole("textbox", { name: "Run name" });
    expect(field).toHaveAttribute("maxLength", "80");
  });
});

describe("RunSummary — splits, best efforts and the route key", () => {
  /** `n` fixes stepping ~111 m north every `dtSec` seconds. */
  function track(n: number, dtSec: number) {
    return Array.from({ length: n }, (_, i) => ({
      lat: 51.5 + i * 0.001,
      lon: 0,
      rawLat: 51.5 + i * 0.001,
      rawLon: 0,
      altitude: null,
      accuracy: 5,
      speed: null,
      timestamp: 1_700_000_000_000 + i * dtSec * 1000,
    }));
  }
  function lap(km: number, paceSeconds: number) {
    return {
      km,
      time: paceSeconds,
      pace: "",
      paceSeconds,
      elevationGain: 0,
      elevationLoss: 0,
    };
  }
  /** A finished run, not yet saved, with the laps it recorded. */
  function renderFinished(run: Record<string, unknown>) {
    return render(
      <MemoryRouter
        initialEntries={[
          {
            pathname: "/run-summary",
            state: {
              elevationGain: 0,
              runConfig: { activityType: "freerun" },
              ...run,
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
  beforeEach(() => {
    h.mapProps.length = 0;
  });

  it("shows the splits once, as one table, with the unit spaced", async () => {
    renderFinished({
      points: [],
      distance: 3200,
      elapsed: 1150,
      splits: [lap(1, 372), lap(2, 364), lap(3, 352)],
    });
    const table = await screen.findByRole("table", { name: "Splits" });
    expect(screen.getAllByRole("table")).toHaveLength(1);
    const [, body] = within(table).getAllByRole("rowgroup");
    const rows = within(body)
      .getAllByRole("row")
      .map((row) =>
        Array.from(row.children)
          .map((cell) => (cell.textContent ?? "").replace(/\s+/g, " ").trim())
          .join(" ")
      );
    expect(rows).toEqual(["1 6:12 /km", "2 6:04 /km", "3, fastest 5:52 /km"]);
    // Each bar is shaded as the route over it is: by its lap's pace
    // against the run's average (1150 s over 3.2 km, 5:59 /km).
    for (const bar of within(table).getAllByTestId("split-bar"))
      expect(bar).not.toHaveClass("bg-running");
    // The second, loose list of the same laps is gone: its "km 1" rows
    // and its "Average" footer.
    expect(screen.queryByText(/^km 1$/)).toBeNull();
    expect(screen.queryByText("Average")).toBeNull();
  });

  it("counts the distance up to the run's, as a lift's finish counts its figures", async () => {
    renderFinished({
      points: [],
      distance: 3200,
      elapsed: 1150,
      splits: [lap(1, 372), lap(2, 364), lap(3, 352)],
    });
    // Every figure it shows from the first paint, however fast the machine.
    const figure = document.querySelector(
      "[data-finish-figure]"
    ) as HTMLElement;
    expect(figure).not.toBeNull();
    const shown = [figure.textContent ?? ""];
    const observer = new MutationObserver(() =>
      shown.push(figure.textContent ?? "")
    );
    observer.observe(figure, {
      characterData: true,
      childList: true,
      subtree: true,
    });
    await waitFor(() => expect(figure.textContent).toBe("3.20"));
    expect(document.querySelector("[data-finish-caption]")).toHaveTextContent(
      "km in 19:10"
    );
    observer.disconnect();
    const values = shown.map((text) => Number.parseFloat(text));
    expect(Math.min(...values)).toBeLessThan(3.2);
  });

  it("lists best efforts from the track, and opens on the route shaded within the run's coral", async () => {
    const points = track(13, 30);
    renderFinished({
      points,
      distance: 1334,
      elapsed: 360,
      splits: [lap(1, 270)],
    });
    const efforts = await screen.findByRole("region", { name: "Best efforts" });
    expect(
      within(efforts).getByText("1K").nextElementSibling?.textContent
    ).toBe("4:30");
    /* DS4 (§14m rules 11 and 23): the finish opens on the map as a
       full-bleed band, its route the run's one colour: since 29 November
       2026 (owner) shaded within the coral by pace against the run's
       average, and drawing itself in as the screen opens, with the same
       key under it as the saved run's map. */
    expect(h.mapProps.at(-1)).toMatchObject({
      paceColored: true,
      avgPaceSecPerKm: 360 / 1.334,
      drawIn: true,
    });
    expect(screen.getByRole("img", { name: /^Route pace/ })).toBeVisible();
    expect(document.querySelector("[data-finish-band]")).not.toBeNull();
    expect(document.querySelector("[data-finish-photo]")).toBeNull();
  });
});

/* Run20 (5): a run-walk is run by feel. Its average mixes runs and walks,
   so no pace can judge it; an easy run that ran hot still hears so. */
describe("RunSummary — the pace verdict leaves a run-walk alone", () => {
  const auth = h.auth as { profile: Record<string, unknown> };
  const profile = auth.profile;
  afterEach(() => {
    auth.profile = profile;
  });

  function renderPlanned(
    templateId: string,
    run: {
      activityType?: string;
      segments?: Record<string, unknown>[];
      workPortion?: { seconds: number; meters: number };
      workHills?: { climbPerKm: number; dropPerKm: number };
      hotDay?: boolean;
    } = {}
  ) {
    const activityType = run.activityType ?? "easy";
    const state = {
      ...savedRun(),
      ...(run.workPortion ? { workPortion: run.workPortion } : {}),
      ...(run.workHills ? { workHills: run.workHills } : {}),
      runConfig: {
        activityType,
        ...(run.segments ? { segments: run.segments } : {}),
        ...(run.hotDay ? { hotDay: true } : {}),
        planMetadata: {
          planMode: "race_prep",
          planSource: "today_plan",
          plannedRunDayIndex: 2,
          plannedTemplateId: templateId,
          plannedTemplateType: activityType,
          actualTemplateId: templateId,
          matchedPlanExact: true,
          matchedPlanType: true,
          offPlan: false,
          planWeekIndex: 0,
          planTotalWeeks: 10,
          scheduledRunId: "rd-1",
        },
      },
    };
    return render(
      <MemoryRouter initialEntries={[{ pathname: "/run-summary", state }]}>
        <Routes>
          <Route path="/run-summary" element={<RunSummary />} />
        </Routes>
      </MemoryRouter>
    );
  }

  it("judges a planned easy run on pace, and a run-walk on nothing", async () => {
    auth.profile = {
      displayName: "Runner",
      runFitness: {
        benchmark: { distanceM: 5000, timeS: 25 * 60 },
        vdot: 38.3,
      },
    };
    // 5 km in 25 minutes: 5:00 /km, quicker than a 25-minute 5K's easy.
    const easy = renderPlanned("easy_30");
    // The E2E journeys read a planned run's summary by its heading
    // (src/test/journeyScreens.ts).
    expect(
      await screen.findByRole("heading", {
        name: RUN.summary("Easy 30"),
        level: 1,
      })
    ).toBeInTheDocument();
    expect(
      screen.getByText(/^Faster than easy today: 5:00 \/km/)
    ).toBeInTheDocument();
    easy.unmount();

    renderPlanned("run_walk_1");
    expect(
      await screen.findByRole("heading", { name: "Run-walk 1 done" })
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/on target|Faster than|Slower than|Quicker than/)
    ).toBeNull();
  });

  /* Heat (heatAdjustment.ts): a run started on a hot day is never judged
     slow. The same tempo on a cooler day reads "Easier than a tempo". */
  it("never calls a hot day's tempo slow: slower in the heat is expected", async () => {
    auth.profile = {
      displayName: "Runner",
      runFitness: {
        benchmark: { distanceM: 5000, timeS: 25 * 60 },
        vdot: 38.3,
      },
    };
    // The tempo blocks at 6:00 /km, well past a 25-minute 5K's threshold
    // window of 5:16–5:22 /km.
    const slowBlocks = { seconds: 1440, meters: 4000 };
    const cool = renderPlanned("tempo_20", {
      activityType: "tempo",
      workPortion: slowBlocks,
    });
    expect(
      await screen.findByText(/^Easier than a tempo today: 6:00 \/km/)
    ).toBeInTheDocument();
    cool.unmount();

    renderPlanned("tempo_20", {
      activityType: "tempo",
      workPortion: slowBlocks,
      hotDay: true,
    });
    expect(
      await screen.findByText(
        "Slower in the heat today: 6:00 /km. That’s expected, and it still counts."
      )
    ).toBeInTheDocument();
    expect(screen.queryByText(/^Easier than a tempo/)).toBeNull();
  });

  it("says a tempo whose work was over hills is expected to be slower (F3)", async () => {
    auth.profile = {
      displayName: "Runner",
      runFitness: {
        benchmark: { distanceM: 5000, timeS: 25 * 60 },
        vdot: 38.3,
      },
    };
    renderPlanned("tempo_20", {
      activityType: "tempo",
      workPortion: { seconds: 1440, meters: 4000 },
      workHills: { climbPerKm: 32, dropPerKm: 0 },
    });
    expect(
      await screen.findByText(
        "Hilly route. Slower is expected at the same effort."
      )
    ).toBeInTheDocument();
    expect(screen.queryByText(/^Easier than a tempo/)).toBeNull();
  });

  /* Pgm8 R1: Pace Insight reads efforts only. The summary hands over the
     run it just saved with what decides that: its type, and a tempo's
     work, the part a benchmark comes from. */
  it("hands Pace Insight a run-walk as the easy run it is, so it sets no benchmark", async () => {
    renderPlanned("run_walk_1");
    expect(
      await screen.findByRole("heading", { name: "Run-walk 1 done" })
    ).toBeInTheDocument();
    const handed = h.paceRuns.find((r) => r.id === "run-1") as EffortRun;
    expect(handed).toMatchObject({ activityType: "easy" });
    expect(benchmarkEffortOf(handed)).toBeNull();
  });

  it("does not judge manually entered distance against a planned run's pace", async () => {
    auth.profile = {
      displayName: "Runner",
      runFitness: {
        benchmark: { distanceM: 5000, timeS: 25 * 60 },
        vdot: 38.3,
      },
    };
    renderPlanned("easy_30", { activityType: "manual" });
    expect(
      await screen.findByRole("heading", { name: "Easy 30 done" })
    ).toBeVisible();
    expect(
      screen.queryByText(/on target|Faster than|Slower than|Quicker than/)
    ).toBeNull();
    expect(
      benchmarkEffortOf(h.paceRuns.find((r) => r.id === "run-1") as EffortRun)
    ).toBeNull();
  });

  it("hands Pace Insight a tempo with its work, which a benchmark comes from", async () => {
    const block = (pinned: boolean) => [
      { type: "warmup", target: { kind: "duration", seconds: 300 } },
      {
        type: "moderate",
        target: { kind: "duration", seconds: 1200 },
        ...(pinned ? { paceTarget: 300, pacePinned: true } : {}),
      },
      { type: "cooldown", target: { kind: "duration", seconds: 300 } },
    ];
    const workPortion = { seconds: 1200, meters: 4000 };
    const tempo = renderPlanned("tempo_20", {
      activityType: "tempo",
      segments: block(false),
      workPortion,
    });
    expect(
      await screen.findByRole("heading", { name: "20 Min Tempo done" })
    ).toBeVisible();
    const handed = h.paceRuns.find((r) => r.id === "run-1") as EffortRun;
    expect(handed).toMatchObject({ workPortion, workPacePinned: false });
    expect(benchmarkEffortOf(handed)).toMatchObject({
      kind: "tempo",
      distanceM: 4000,
      timeS: 1200,
    });
    tempo.unmount();

    // A goal-pace tempo's blocks were run at the race goal, not the
    // runner's threshold.
    renderPlanned("tempo_20", {
      activityType: "tempo",
      segments: block(true),
      workPortion,
    });
    expect(
      await screen.findByRole("heading", { name: "20 Min Tempo done" })
    ).toBeVisible();
    const pinned = h.paceRuns.find((r) => r.id === "run-1") as EffortRun;
    expect(pinned.workPacePinned).toBe(true);
    expect(benchmarkEffortOf(pinned)).toBeNull();
  });

  /* Run27 (14): a run started on a hot day is handed over as one, so it
     may raise the benchmark and never lowers it (`heatHoldsBenchmark`). */
  it("hands Pace Insight a hot day's tempo marked hot, and a mild day's not", async () => {
    const workPortion = { seconds: 1200, meters: 4000 };
    const hot = renderPlanned("tempo_20", {
      activityType: "tempo",
      workPortion,
      hotDay: true,
    });
    expect(
      await screen.findByRole("heading", { name: "20 Min Tempo done" })
    ).toBeVisible();
    const handed = h.paceRuns.find((r) => r.id === "run-1") as EffortRun;
    expect(handed.hotDay).toBe(true);
    expect(benchmarkEffortOf(handed)).toMatchObject({
      kind: "tempo",
      hotDay: true,
    });
    hot.unmount();

    renderPlanned("tempo_20", { activityType: "tempo", workPortion });
    expect(
      await screen.findByRole("heading", { name: "20 Min Tempo done" })
    ).toBeVisible();
    const mild = h.paceRuns.find((r) => r.id === "run-1") as EffortRun;
    expect(mild.hotDay).toBeUndefined();
    expect(benchmarkEffortOf(mild)?.hotDay).toBeUndefined();
  });

  it("gives a run-walk no pace trend against runs", async () => {
    // Eight 5 km runs at 5:30 /km: this 5:00 /km is a PR for a run, and
    // nothing for a run-walk, whose pace includes its walks.
    seedFirestore(
      Object.fromEntries(
        Array.from({ length: 8 }, (_, i) => [
          `users/runner/runs/past-${i}`,
          {
            completedAt: Timestamp.fromMillis(
              Date.now() - (i + 2) * 86_400_000
            ),
            distance: 5000,
            duration: 1650,
            avgPace: 330,
            activityType: "freerun",
          },
        ])
      )
    );
    const easy = renderPlanned("easy_30");
    expect(await screen.findByText("New best")).toBeInTheDocument();
    easy.unmount();

    renderPlanned("run_walk_1");
    expect(
      await screen.findByRole("heading", { name: "Run-walk 1 done" })
    ).toBeInTheDocument();
    // The history has been read and judged by the time the insight settles.
    await waitFor(() => expect(h.paceLoading.at(-1)).toBe(false));
    expect(screen.queryByText("New best")).toBeNull();
  });
});

/* Run21 (6): the summary speaks only when a run didn't match its type.
   An easy run inside its window gets no line; one run hard gets one. */
describe("RunSummary — the pace line speaks only when the run didn't match", () => {
  const auth = h.auth as { profile: Record<string, unknown> };
  const profile = auth.profile;
  afterEach(() => {
    auth.profile = profile;
  });

  function renderPlannedEasy(elapsed: number) {
    const state = {
      ...savedRun(),
      elapsed,
      runConfig: {
        activityType: "easy",
        planMetadata: {
          planMode: "race_prep",
          planSource: "today_plan",
          plannedRunDayIndex: 2,
          plannedTemplateId: "easy_30",
          plannedTemplateType: "easy",
          actualTemplateId: "easy_30",
          matchedPlanExact: true,
          matchedPlanType: true,
          offPlan: false,
          planWeekIndex: 0,
          planTotalWeeks: 10,
          scheduledRunId: "rd-1",
        },
      },
    };
    return render(
      <MemoryRouter initialEntries={[{ pathname: "/run-summary", state }]}>
        <Routes>
          <Route path="/run-summary" element={<RunSummary />} />
        </Routes>
      </MemoryRouter>
    );
  }

  it("says nothing for an easy run at easy pace, and one line for one run hard", async () => {
    // A 25-minute 5K: an easy window of about 6:13–6:52 /km.
    auth.profile = {
      displayName: "Runner",
      runFitness: {
        benchmark: { distanceM: 5000, timeS: 25 * 60 },
        vdot: 38.3,
      },
    };
    // 5 km in 32 minutes: 6:24 /km, inside the window.
    const easy = renderPlannedEasy(32 * 60);
    expect(
      await screen.findByRole("heading", { name: "Easy 30 done" })
    ).toBeInTheDocument();
    expect(screen.queryByText(/on target|Faster than easy/)).toBeNull();
    easy.unmount();

    // 5 km in 25 minutes: 5:00 /km, an easy run run hard.
    renderPlannedEasy(25 * 60);
    expect(
      await screen.findByRole("heading", { name: "Easy 30 done" })
    ).toBeInTheDocument();
    expect(
      screen.getByText(/^Faster than easy today: 5:00 \/km/)
    ).toBeInTheDocument();
  });
});

/* Pgm8: the treadmill is where a run is done, not a run type. A planned
   run done on one is the planned run: the summary names it complete and
   asks nothing about the planned run, its pace (typed in, not measured)
   is not judged, its typed distance can still be corrected, and it is
   saved as the plan's type, on the treadmill. */
describe("RunSummary — a planned run on the treadmill (Pgm8)", () => {
  const auth = h.auth as { profile: Record<string, unknown> };
  const profile = auth.profile;
  const queued = () => pendingDocumentWrites("runner", "users/runner/runs");
  let online: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    // Offline, the run waits in the queue, where the test can read it.
    online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    // A 25-minute 5K: an easy window of about 6:13–6:52 /km.
    auth.profile = {
      displayName: "Runner",
      runFitness: {
        benchmark: { distanceM: 5000, timeS: 25 * 60 },
        vdot: 38.3,
      },
    };
  });
  afterEach(() => {
    online.mockRestore();
    auth.profile = profile;
  });

  /** Today's planned easy run, finished on the treadmill (or, with
   *  `outdoors`, out on the GPS) and not yet saved: 5 km after 25
   *  minutes, 5:00 /km. */
  function renderTreadmillRun(outdoors = false) {
    const state = {
      points: [],
      distance: 5000,
      elapsed: 25 * 60,
      splits: [],
      mileSplits: [],
      elevationGain: 0,
      runConfig: {
        activityType: "easy",
        ...(outdoors ? {} : { place: "treadmill" }),
        planMetadata: {
          planMode: "race_prep",
          planSource: "today_plan",
          plannedRunDayIndex: 2,
          plannedTemplateId: "easy_30",
          plannedTemplateType: "easy",
          actualTemplateId: "easy_30",
          matchedPlanExact: true,
          matchedPlanType: true,
          offPlan: false,
          planWeekIndex: 0,
          planTotalWeeks: 10,
          scheduledRunId: "rd-1",
        },
      },
    };
    return render(
      <MemoryRouter initialEntries={[{ pathname: "/run-summary", state }]}>
        <Routes>
          <Route path="/run-summary" element={<RunSummary />} />
        </Routes>
      </MemoryRouter>
    );
  }

  it("is the planned run, complete, with nothing to ask about it", async () => {
    renderTreadmillRun();
    expect(
      await screen.findByRole("heading", {
        name: RUN.summary("Easy 30"),
        level: 1,
      })
    ).toBeInTheDocument();
    // The distance was typed in, so it can be corrected before Save.
    expect(
      screen.getByRole("button", { name: "Edit distance" })
    ).toBeInTheDocument();
    // Its pace is not judged: outdoors, 5:00 /km on this easy day hears
    // "Faster than easy today" (the run-walk describe above).
    expect(
      screen.queryByText(/on target|Faster than|Slower than|Quicker than/)
    ).toBeNull();
    // No trace, no climb: "0 m" would say it was flat.
    expect(screen.queryByText("Elevation gain")).toBeNull();
    expect(screen.getByText("Calories")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: RUN.save }));
    // POSITIVE anchor: the run is saved, which is when the summary would
    // ask about the planned run.
    expect(
      await screen.findByRole("button", { name: RUN.done })
    ).toBeInTheDocument();
    expect(queued()).toHaveLength(1);
    expect(queued()[0].data).toMatchObject({
      activityType: "easy",
      place: "treadmill",
      matchedPlanType: true,
      offPlan: false,
      scheduledRunId: "rd-1",
      paceVerdictTone: null,
    });
    await new Promise((resolve) => setTimeout(resolve, 1600));
    expect(screen.queryByText(/^Count it as/)).toBeNull();
    expect(
      screen.queryByRole("button", { name: RUN.markPlannedDone })
    ).toBeNull();
    expect(h.markManualComplete).not.toHaveBeenCalled();
  });

  it("gives a typed pace no trend against outdoor runs", async () => {
    // Eight outdoor 5 km runs at 5:30 /km: this 5:00 /km is faster than
    // all of them outdoors, and nothing on the treadmill, whatever the
    // run's type. Offline, as this block is, the whole history is not
    // known, so the chip claims no New best (App1 Q15) and says Faster.
    seedFirestore(
      Object.fromEntries(
        Array.from({ length: 8 }, (_, i) => [
          `users/runner/runs/past-${i}`,
          {
            completedAt: Timestamp.fromMillis(
              Date.now() - (i + 2) * 86_400_000
            ),
            distance: 5000,
            duration: 1650,
            avgPace: 330,
            activityType: "easy",
          },
        ])
      )
    );
    const outdoors = renderTreadmillRun(true);
    expect(await screen.findByText("Faster")).toBeInTheDocument();
    expect(screen.queryByText("New best")).toBeNull();
    outdoors.unmount();

    renderTreadmillRun();
    expect(
      await screen.findByRole("heading", {
        name: RUN.summary("Easy 30"),
        level: 1,
      })
    ).toBeInTheDocument();
    // The history has been read and judged by the time the insight settles.
    await waitFor(() => expect(h.paceLoading.at(-1)).toBe(false));
    expect(screen.queryByText("Faster")).toBeNull();
    expect(screen.queryByText("New best")).toBeNull();
  });

  it("suggests no new benchmark from a typed pace, as an outdoor run's can", async () => {
    renderTreadmillRun();
    fireEvent.click(await screen.findByRole("button", { name: RUN.save }));
    expect(
      await screen.findByRole("button", { name: RUN.done })
    ).toBeInTheDocument();
    expect(h.paceEnabled.at(-1)).toBe(false);
    cleanup();

    // The same run outdoors, saved, is one the Pro insight reads.
    resetFirestore();
    renderTreadmillRun(true);
    fireEvent.click(await screen.findByRole("button", { name: RUN.save }));
    expect(
      await screen.findByRole("button", { name: RUN.done })
    ).toBeInTheDocument();
    expect(h.paceEnabled.at(-1)).toBe(true);
  });
});

/* Run24 (12): a paired Bluetooth sensor reads any run, so the summary reads
   heart rate for a treadmill run too, where the Watch never ran. */
describe("RunSummary — heart rate from a sensor on a treadmill run", () => {
  const profile = h.auth.profile;
  beforeEach(() => {
    h.auth.profile = { ...profile, maxHeartRate: 190 } as typeof profile;
  });
  afterEach(() => {
    h.auth.profile = profile;
    clearHeartRateSessionsForUser("runner");
  });

  it("shows time in zone from the readings the run kept", async () => {
    const startedAt = Date.now() - 1_600_000;
    beginMoving("runner", "s-tread", startedAt);
    for (let i = 0; i < 300; i += 1)
      appendHeartRateSample("runner", "s-tread", {
        id: `ble:${i}`,
        at: startedAt + i * 5_000,
        bpm: 140,
        source: "bluetooth",
      });
    pauseMoving("runner", "s-tread", startedAt + 1_500_000);
    renderSummary({
      identity: {
        sessionId: "s-tread",
        runId: "run-1",
        uid: "runner",
        scheduledRunId: null,
        startedAt,
        startLocalDate: localDateString(),
        originTimeZone: "UTC",
      },
      runConfig: { ...savedRun().runConfig, place: "treadmill" },
    });
    expect(
      await screen.findByText(/Sensor covered 100% of moving time/)
    ).toBeVisible();
    // 140 of 190 is Zone 3, for the 25 moving minutes.
    const zone3 = screen.getByText("Z3 · Steady");
    expect(zone3).toBeVisible();
    expect(zone3.parentElement).toHaveTextContent("25:00");
  });
});

describe("RunSummary — elapsed time beside moving time (Run28 call 2)", () => {
  /** The saved receipt (25:00 moving), stamped `wall` seconds apart. */
  const stamps = (wall: number) => {
    const startedAt = Date.now() - 3600_000;
    return {
      recordingStartedAt: startedAt,
      finishedAt: startedAt + wall * 1000,
    };
  };

  it("shows the elapsed time a minute or more over the moving time", async () => {
    renderSummary(stamps(1500 + 60));
    expect(
      (await screen.findByText("Moving time")).nextElementSibling
    ).toHaveTextContent("25:00");
    expect(screen.getByText(/Elapsed time/)).toHaveTextContent(
      "Elapsed time 26:00"
    );
  });

  /* The headline says "km in 25:00", so the stats do not say it again. */
  it("says the time once, in the headline, under a minute apart", async () => {
    renderSummary(stamps(1500 + 59));
    await screen.findByText("Average pace");
    expect(document.querySelector("[data-finish-caption]")).toHaveTextContent(
      "km in 25:00"
    );
    expect(screen.queryByText("Time")).toBeNull();
    expect(screen.queryByText(/Elapsed time/)).toBeNull();
    expect(screen.queryByText("Moving time")).toBeNull();
  });

  it("times a Race effort that is not the goal race on its elapsed time too (Run28 call 4, its STATUS)", async () => {
    // A parkrun started as "Race effort": 25:00 moving, 26:00 wall clock.
    renderSummary({
      ...stamps(1500 + 60),
      runConfig: { ...savedRun().runConfig, activityType: "race" },
    });
    expect(
      (await screen.findByText(/^Race ·/)).previousElementSibling
    ).toHaveTextContent("26:00");
    expect(
      screen.getByText("Moving time").nextElementSibling
    ).toHaveTextContent("25:00");
    expect(screen.queryByText(/Tropos predicted/)).toBeNull();
  });

  it("says the time once for a run saved without both stamps", async () => {
    renderSummary({ recordingStartedAt: null });
    await screen.findByText("Average pace");
    expect(document.querySelector("[data-finish-caption]")).toHaveTextContent(
      "km in 25:00"
    );
    expect(screen.queryByText("Time")).toBeNull();
    expect(screen.queryByText(/Elapsed time/)).toBeNull();
  });
});

describe("RunSummary — the goal race against what Tropos predicted", () => {
  /* Race day is today: a run with no trace is today's. */
  const today = localDateString();
  const LOG = "users/runner/programState/racePrediction";
  const prediction = (predictedS: number, weeksDone: number) => ({
    at: new Date(Date.now() - (12 - weeksDone) * 7 * 86_400_000).toISOString(),
    reason: weeksDone === 0 ? "first" : "changed",
    predictedS,
    vdot: 38.3,
    source: "race",
    weeksDone,
    planWeeks: 12,
    daysToRace: (12 - weeksDone) * 7,
  });
  const profile = h.auth.profile as Record<string, unknown>;
  const queued = () => pendingDocumentWrites("runner", "users/runner/runs");

  let online: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    profile.runMode = "race_prep";
    profile.raceGoal = { distance: "10k", targetDate: today };
    seedFirestore({
      [LOG]: {
        v: 1,
        distance: "10k",
        targetDate: today,
        snapshots: [prediction(3127, 0), prediction(3002, 4)],
      },
    });
    online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  });
  afterEach(() => {
    online.mockRestore();
    delete profile.runMode;
    delete profile.raceGoal;
  });

  /** A finished run, not yet saved, started as a race; `wall` seconds
   *  from its clock's start to the finish, when stamped. */
  function renderRun(distance: number, elapsed: number, wall?: number) {
    const { savedRun: _receipt, ...run } = savedRun();
    const startedAt = Date.now() - 4 * 3600_000;
    return render(
      <MemoryRouter
        initialEntries={[
          {
            pathname: "/run-summary",
            state: {
              ...run,
              distance,
              elapsed,
              ...(wall !== undefined
                ? {
                    recordingStartedAt: startedAt,
                    finishedAt: startedAt + wall * 1000,
                  }
                : {}),
              runConfig: { ...run.runConfig, activityType: "race" },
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

  it("sets the race against the last prediction and keeps the predictions on the saved run", async () => {
    renderRun(10_050, 2950);
    expect(await screen.findByText(/Tropos predicted/)).toHaveTextContent(
      "Tropos predicted 50:02. You ran 49:10, 0:52 faster."
    );
    expect(screen.getByText(/First predicted/)).toHaveTextContent(
      "First predicted 52:07 in week 1 of 12."
    );
    fireEvent.click(screen.getByRole("button", { name: RUN.save }));
    expect(
      await screen.findByRole("button", { name: RUN.done })
    ).toBeInTheDocument();
    expect(queued()).toHaveLength(1);
    expect(queued()[0].data).toMatchObject({
      racePrediction: {
        v: 1,
        distance: "10k",
        targetDate: today,
        entry: "race",
        goalTimeS: null,
        predictions: [
          expect.objectContaining({ predictedS: 3127, weeksDone: 0 }),
          expect.objectContaining({ predictedS: 3002, weeksDone: 4 }),
        ],
      },
    });
  });

  it("times the race on its elapsed time, and its pace on the moving time (Run28 call 4)", async () => {
    // 49:10 moving, 50:40 from the clock's start to the finish.
    renderRun(10_050, 2950, 3040);
    expect(await screen.findByText(/Tropos predicted/)).toHaveTextContent(
      "Tropos predicted 50:02. You ran 50:40, 0:38 slower."
    );
    // The race's own figure is its elapsed time…
    expect(
      screen.getByText(/^Race ·/).previousElementSibling
    ).toHaveTextContent("50:40");
    // …and the stats keep the moving time, the elapsed time beside it.
    expect(
      screen.getByText("Moving time").nextElementSibling
    ).toHaveTextContent("49:10");
    expect(screen.getByText(/Elapsed time/)).toHaveTextContent(
      "Elapsed time 50:40"
    );
  });

  it("says nothing and keeps nothing for a run on race day that was not the race", async () => {
    // The warm-up jog before the start.
    renderRun(2400, 840);
    fireEvent.click(await screen.findByRole("button", { name: RUN.save }));
    // POSITIVE anchor: the run was saved.
    expect(
      await screen.findByRole("button", { name: RUN.done })
    ).toBeInTheDocument();
    expect(queued()).toHaveLength(1);
    expect(queued()[0].data).not.toHaveProperty("racePrediction");
    expect(screen.queryByText(/Tropos predicted/)).toBeNull();
    expect(readsAt(LOG)).toHaveLength(0);
  });
});

/* Run29: your top three on the finish, under the reward, from the runs
   saved before this one; and Run30 call 1: the run's segments that placed,
   in the same Results block. Only a run that placed shows it. */
describe("RunSummary — results", () => {
  /** A trace begun an hour ago: runs are ranked by when they started, so
   *  the earlier runs below are before it. */
  function trace(n: number, dtSec: number) {
    const start = Date.now() - 3_600_000;
    return Array.from({ length: n }, (_, i) => ({
      lat: 51.5 + i * 0.001,
      lon: 0,
      rawLat: 51.5 + i * 0.001,
      rawLon: 0,
      altitude: null,
      accuracy: 5,
      speed: null,
      timestamp: start + i * dtSec * 1000,
    }));
  }
  /** Earlier outdoor runs, each with a 1K effort of the seconds given. */
  function seedOneKs(times: number[], distance = 3000) {
    seedFirestore(
      Object.fromEntries(
        times.map((time, i) => [
          `${RUNS_PATH}/past-${i}`,
          {
            completedAt: Timestamp.fromMillis(
              Date.now() - (i + 2) * 86_400_000
            ),
            distance,
            duration: distance * 0.3,
            avgPace: 300,
            activityType: "freerun",
            isInvalid: false,
            bestEfforts: [{ distance: 1000, time }],
          },
        ])
      )
    );
  }
  function renderAndSave() {
    // A 1.3 km run at 4:30 /km: its 1K is 4:30.
    const points = trace(13, 30);
    render(
      <MemoryRouter
        initialEntries={[
          {
            pathname: "/run-summary",
            state: {
              points,
              distance: 1334,
              elapsed: 360,
              splits: [],
              mileSplits: [],
              elevationGain: 0,
              runConfig: { activityType: "freerun" },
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

  it("lists a 3rd fastest with its sentence and your best", async () => {
    seedOneKs([250, 260, 300]);
    renderAndSave();
    fireEvent.click(await screen.findByRole("button", { name: RUN.save }));
    const list = await screen.findByRole("region", { name: "Results" });
    expect(list.textContent).toContain("Ran 1K in 4:30, your 3rd fastest.");
    const row = within(list).getByRole("listitem");
    expect(row.textContent).toContain("3rd fastest");
    expect(row.textContent).toContain("1K");
    expect(row.textContent).toContain("4:30");
    expect(row.textContent).toContain("best 4:10");
  });

  it("says one sentence under a reward: the hero's, with the card's rows", async () => {
    // Three shorter runs before it: this one is the longest yet, the
    // hero's reward, and its 1K is the 3rd fastest.
    seedOneKs([250, 260, 300], 1000);
    renderAndSave();
    fireEvent.click(await screen.findByRole("button", { name: RUN.save }));
    const list = await screen.findByRole("region", { name: "Results" });
    expect(screen.getByText(/your longest run yet/)).toBeInTheDocument();
    expect(list.textContent).not.toContain("your 3rd fastest.");
    expect(list.querySelector("p")).toBeNull();
    const row = within(list).getByRole("listitem");
    expect(row.textContent).toContain("3rd fastest");
    expect(row.textContent).toContain("best 4:10");
  });

  it("shows nothing for a distance run for the first time", async () => {
    // No earlier 1K: as Strava marks no first effort on the run.
    seedOneKs([]);
    renderAndSave();
    fireEvent.click(await screen.findByRole("button", { name: RUN.save }));
    expect(
      await screen.findByRole("button", { name: RUN.done })
    ).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Results" })).toBeNull();
  });

  it("shows nothing for a run that placed nowhere", async () => {
    seedOneKs([200, 210, 220]);
    renderAndSave();
    fireEvent.click(await screen.findByRole("button", { name: RUN.save }));
    expect(
      await screen.findByRole("button", { name: RUN.done })
    ).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Results" })).toBeNull();
  });

  describe("segments", () => {
    const line = [
      { lat: 51.4433, lon: -0.1517 },
      { lat: 51.4433, lon: -0.1373 },
    ];
    /** The fields the server writes (functions/lib/segments.js). */
    const effortDoc = (
      runId: string,
      elapsedSeconds: number,
      startedAtMs: number
    ) => ({
      uid: "runner",
      segmentId: "hill",
      runId,
      lap: 1,
      elapsedSeconds,
      startedAtMs,
      day: "2026-11-10",
      start: line[0],
      end: line[1],
      createdAtMs: 1,
    });
    const effortPath = (runId: string) =>
      `users/runner/segmentEfforts/${runId}_hill_1`;
    /** The run this screen saved. */
    const savedId = () =>
      allPaths()
        .filter((p) => p.startsWith(`${RUNS_PATH}/`) && !p.includes("past-"))
        .map((p) => p.slice(RUNS_PATH.length + 1))[0];
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

    beforeEach(() => {
      net.online = true;
      seedFirestore({
        "segments/hill": {
          name: "Hill Road",
          lengthMeters: 1200,
          points: line,
          start: line[0],
          end: line[1],
          startCell: "gcpuc",
          createdAtMs: 1,
        },
        // Two earlier efforts on the hill: 3:29 and 3:50.
        [effortPath("past-a")]: effortDoc("past-a", 209, 1000),
        [effortPath("past-b")]: effortDoc("past-b", 230, 2000),
      });
    });
    afterEach(() => {
      net.online = true;
    });

    /** The server times the saved run: its effort on the hill. */
    async function timeTheRun(seconds: number) {
      const id = savedId();
      expect(id).toBeTruthy();
      seedFirestore({ [effortPath(id)]: effortDoc(id, seconds, Date.now()) });
      await flushSnapshots();
    }

    it("lists a segment's place when the server times the run inside the wait", async () => {
      seedOneKs([200, 210, 220]);
      renderAndSave();
      fireEvent.click(await screen.findByRole("button", { name: RUN.save }));
      await screen.findByRole("button", { name: RUN.done });
      // Nothing until the efforts arrive.
      expect(screen.queryByRole("region", { name: "Results" })).toBeNull();
      await timeTheRun(217);
      const block = await screen.findByRole("region", { name: "Results" });
      const row = within(block).getByRole("listitem");
      expect(row.textContent).toContain("2nd fastest");
      expect(row.textContent).toContain("Hill Road");
      expect(row.textContent).toContain("3:37");
      expect(row.textContent).toContain("best 3:29");
      // No distance placed and no reward above: the segment's sentence.
      expect(block.textContent).toContain(
        "Ran Hill Road in 3:37, your 2nd fastest."
      );
    });

    it("joins the top three in one block, after the distances", async () => {
      seedOneKs([250, 260, 300]);
      renderAndSave();
      fireEvent.click(await screen.findByRole("button", { name: RUN.save }));
      await screen.findByRole("region", { name: "Results" });
      await timeTheRun(200);
      await waitFor(() =>
        expect(
          within(screen.getByRole("region", { name: "Results" })).getAllByRole(
            "listitem"
          )
        ).toHaveLength(2)
      );
      const block = screen.getByRole("region", { name: "Results" });
      const rows = within(block).getAllByRole("listitem");
      expect(rows[0].textContent).toContain("1K");
      expect(rows[1].textContent).toContain("Hill Road");
      expect(rows[1].textContent).toContain("New best");
      // One sentence: the strongest place, the segment's 1st over the 1K's
      // 3rd.
      await waitFor(() =>
        expect(block.textContent).toContain(
          "Ran Hill Road in 3:20, your fastest yet."
        )
      );
      expect(block.querySelectorAll("p")).toHaveLength(1);
      expect(block.textContent).not.toContain("your 3rd fastest.");
    });

    it("shows nothing for the first effort on a segment", async () => {
      resetFirestore();
      seedFirestore({
        "segments/hill": {
          name: "Hill Road",
          lengthMeters: 1200,
          points: line,
          start: line[0],
          end: line[1],
          startCell: "gcpuc",
          createdAtMs: 1,
        },
      });
      seedOneKs([200, 210, 220]);
      renderAndSave();
      fireEvent.click(await screen.findByRole("button", { name: RUN.save }));
      await screen.findByRole("button", { name: RUN.done });
      await timeTheRun(217);
      await wait(50);
      expect(screen.queryByRole("region", { name: "Results" })).toBeNull();
    });

    it("stops waiting when the wait is over", async () => {
      seedOneKs([200, 210, 220]);
      renderAndSave();
      fireEvent.click(await screen.findByRole("button", { name: RUN.save }));
      await screen.findByRole("button", { name: RUN.done });
      await wait(1100);
      await timeTheRun(217);
      await wait(50);
      expect(screen.queryByRole("region", { name: "Results" })).toBeNull();
    });

    it("says no sentence of its own under the hero's reward", async () => {
      // Shorter runs before it: the longest run yet is the hero's reward.
      seedOneKs([200, 210, 220], 1000);
      renderAndSave();
      fireEvent.click(await screen.findByRole("button", { name: RUN.save }));
      await screen.findByRole("button", { name: RUN.done });
      await timeTheRun(217);
      const block = await screen.findByRole("region", { name: "Results" });
      expect(screen.getByText(/your longest run yet/)).toBeInTheDocument();
      expect(block.querySelector("p")).toBeNull();
      expect(within(block).getByRole("listitem").textContent).toContain(
        "Hill Road"
      );
    });

    it("listens for nothing offline", async () => {
      net.online = false;
      const navOnline = vi
        .spyOn(navigator, "onLine", "get")
        .mockReturnValue(false);
      try {
        seedOneKs([200, 210, 220]);
        renderAndSave();
        fireEvent.click(await screen.findByRole("button", { name: RUN.save }));
        await screen.findByRole("button", { name: RUN.done });
        const id = pendingDocumentWrites("runner", RUNS_PATH)[0]?.id;
        expect(id).toBeTruthy();
        seedFirestore({ [effortPath(id)]: effortDoc(id, 217, Date.now()) });
        await flushSnapshots();
        await wait(50);
        expect(screen.queryByRole("region", { name: "Results" })).toBeNull();
        expect(readsAt("users/runner/segmentEfforts")).toHaveLength(0);
      } finally {
        navOnline.mockRestore();
      }
    });
  });
});

describe("RunSummary — no weekly league line", () => {
  it("keeps the saved run receipt calm: the league is on Together", async () => {
    renderSummary();
    await screen.findByText("Average pace");
    expect(screen.queryByText(/league/i)).toBeNull();
  });
});

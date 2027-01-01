import type { PropsWithChildren } from "react";
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const mockInFlight = vi.hoisted(() => ({
  drafts: [] as unknown[],
  run: null as {
    accumulatedSeconds: number;
    phase?: "active" | "paused" | "finished";
    isRunning?: boolean;
    lastWriteAt?: number;
    config?: { target?: { type: string; value?: number } };
  } | null,
  routines: new Map(),
  refresh: vi.fn(),
}));

const account = vi.hoisted(() => ({
  profile: null as import("@/lib/auth").UserProfile | null,
}));

vi.mock("@/hooks/useSessionsInFlight", () => ({
  useSessionsInFlight: () => mockInFlight,
}));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
// The bar's way out is moved by framer's features, which MotionRoot loads
// above it in the app. Without them it would stand there for good.
vi.mock("framer-motion", async (importOriginal) => ({
  ...(await importOriginal<typeof import("framer-motion")>()),
  AnimatePresence: ({ children }: PropsWithChildren) => children,
}));
vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {} }));
vi.mock("@/lib/auth", () => ({
  useProfileSelector: <T,>(
    select: (profile: import("@/lib/auth").UserProfile | null) => T
  ) => select(account.profile),
}));

import ActiveSessionMiniBar from "../ActiveSessionMiniBar";
import type { UserProfile } from "@/lib/auth";
import {
  CURRENT_PROGRAM_SCHEMA_VERSION,
  type ProgramState,
} from "@/features/program/programTypes";
import type { SessionVariant } from "@/features/program/expressSession";
import { emptyWorkoutDraftIdentity } from "@/features/program/emptyWorkout";
import { homeProgramSnapshot } from "@/features/program/homeProgramSnapshot";
import {
  routineDraftIdentity,
  type RoutineLayout,
} from "@/features/program/routineSession";
import {
  programmeDraftIdentity,
  sessionDayContext,
} from "@/features/program/sessionDay";
import type { WorkoutDraft } from "@/hooks/useWorkoutDraft";
import { localWeekKey } from "@/lib/dateHelpers";
import { liftDayNameIn } from "@/lib/liftDayLabel";
import { subscribeProgramState } from "@/lib/programStateStore";
import {
  failNextFirestore,
  flushSnapshots,
  readsAt,
  resetFirestore,
  seedFirestore,
  setSnapshotMetadata,
  unfiredFailures,
} from "@/test/firestoreHarness";

const PLAN = "users/u1/programState/current";

const lift = (exerciseId: string, name: string) => ({
  instanceId: exerciseId,
  exerciseId,
  name,
  sets: 4,
  reps: 8,
  weight: 60,
  progressionType: "linear",
});
const day = (dayName: string, exercise: ReturnType<typeof lift>) => ({
  dayName,
  dayType: "lift",
  completed: false,
  skipped: false,
  exercises: [exercise],
});

/** A stored plan of two days, on this week. */
function plan(patch: Record<string, unknown> = {}) {
  return {
    goal: "recomp",
    weekNumber: 3,
    currentPhase: "base",
    splitType: "upper_lower",
    liftWeekKey: localWeekKey(),
    programSchemaVersion: CURRENT_PROGRAM_SCHEMA_VERSION,
    workouts: [
      day("Upper A", lift("bench-press", "Bench Press")),
      day("Lower A", lift("squat", "Squat")),
    ],
    updatedAt: 1,
    ...patch,
  };
}

/** The same plan with one day changed. */
function planWithDay(index: number, patch: Record<string, unknown>) {
  const stored = plan();
  return {
    ...stored,
    workouts: stored.workouts.map((d, i) =>
      i === index ? { ...d, ...patch } : d
    ),
  };
}

const setLogs = [
  [true, true, false, false].map((completed) => ({
    reps: 8,
    weight: 60,
    completed,
    type: "working" as const,
  })),
];

function kept(
  identity: string,
  dayIndex: number,
  name: string,
  savedAt: number,
  dayLabel?: string
): WorkoutDraft {
  return {
    identity,
    dayIndex,
    dayName: name,
    ...(dayLabel ? { dayLabel } : {}),
    elapsedSeconds: 1200,
    savedAt,
    setLogs,
    exerciseNotes: {},
    currentExIndex: 0,
    completionId: identity,
    completionCommandId: identity,
    prescription: { dayName: name, exercises: [] },
  } as unknown as WorkoutDraft;
}

/** A programme day's workout as its screen keeps it: named by the plan as
 *  the app reads it (`homeProgramSnapshot`), not as it is stored. */
function keptDay(
  stored: Record<string, unknown>,
  dayIndex: number,
  { savedAt = 1000, variant = "full" as SessionVariant } = {}
): WorkoutDraft {
  const read = homeProgramSnapshot(
    stored as unknown as ProgramState,
    account.profile!
  ).programState!;
  const { dayName } = read.workouts[dayIndex];
  const dayLabel = liftDayNameIn(
    read.workouts.map((w) => w.dayName),
    dayIndex,
    dayName
  );
  return kept(
    programmeDraftIdentity(
      read.workouts[dayIndex],
      dayIndex,
      read.weekNumber,
      variant,
      sessionDayContext(read, account.profile)
    ),
    dayIndex,
    dayName,
    savedAt,
    dayLabel
  );
}

const ARMS = {
  id: "r1",
  name: "Arms",
  exercises: [
    {
      name: "Curl",
      exerciseId: "curl",
      summary: "",
      setCount: 4,
      targetReps: 8,
      targetWeightKg: 20,
    },
  ],
} as RoutineLayout;
const keptRoutine = (routine: RoutineLayout, savedAt = 1000) =>
  kept(routineDraftIdentity(routine), -1, routine.name, savedAt);

function renderBar(pathname = "/food") {
  const at = (path: string) => (
    <MemoryRouter>
      <ActiveSessionMiniBar uid="u1" pathname={path} />
    </MemoryRouter>
  );
  const view = render(at(pathname));
  return { ...view, goTo: (path: string) => view.rerender(at(path)) };
}
/** Each is a read of the plan: what comes down one afterwards is not. */
const planListeners = () =>
  readsAt(PLAN).filter(({ op }) => op === "onSnapshot");
const gone = () => waitFor(() => expect(screen.queryByRole("link")).toBeNull());

beforeEach(() => {
  resetFirestore();
  account.profile = {
    uid: "u1",
    runMode: "freeform",
    weekScheduleVersion: 1,
  } as UserProfile;
});
afterEach(() => {
  expect(unfiredFailures()).toEqual([]);
  cleanup();
  vi.useRealTimers();
  mockInFlight.drafts = [];
  mockInFlight.run = null;
  mockInFlight.routines = new Map();
});

describe("ActiveSessionMiniBar", () => {
  it("shows a resume bar for an active run on non-session tabs", () => {
    mockInFlight.run = { accumulatedSeconds: 780 };
    render(
      <MemoryRouter>
        <ActiveSessionMiniBar uid="u1" pathname="/food" />
      </MemoryRouter>
    );
    const link = screen.getByRole("link", { name: /Run in progress/i });
    expect(link).toHaveAttribute("href", "/run?resume=1");
    expect(link).toHaveTextContent("Run in progress13:00Resume");
  });

  it("ticks live every second for a running session and updates time-target progress hairline", () => {
    vi.useFakeTimers();
    const start = new Date("2026-12-07T10:00:00Z").getTime();
    vi.setSystemTime(start + 5000);
    mockInFlight.run = {
      accumulatedSeconds: 600,
      phase: "active",
      isRunning: true,
      lastWriteAt: start,
      config: { target: { type: "time", value: 1200 } },
    };

    render(
      <MemoryRouter>
        <ActiveSessionMiniBar uid="u1" pathname="/food" />
      </MemoryRouter>
    );

    expect(screen.getByTestId("mini-bar-detail")).toHaveTextContent("10:05");
    // Still going: a look at it, not a way to start it again.
    expect(screen.getByRole("link")).toHaveTextContent("View");
    expect(screen.getByTestId("mini-bar-live")).toBeInTheDocument();
    expect(
      screen.getByTestId("mini-bar-progress").firstElementChild
    ).toHaveStyle({ width: "50%" });

    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(screen.getByTestId("mini-bar-detail")).toHaveTextContent("10:08");
  });

  it("freezes elapsed time and labels a paused run honestly", () => {
    vi.useFakeTimers();
    const start = new Date("2026-12-07T10:00:00Z").getTime();
    vi.setSystemTime(start + 60_000);
    mockInFlight.run = {
      accumulatedSeconds: 780,
      phase: "paused",
      isRunning: false,
      lastWriteAt: start,
    };

    render(
      <MemoryRouter>
        <ActiveSessionMiniBar uid="u1" pathname="/food" />
      </MemoryRouter>
    );

    expect(
      screen.getByRole("link", { name: /Run paused/i })
    ).toBeInTheDocument();
    expect(screen.getByTestId("mini-bar-detail")).toHaveTextContent("13:00");
    expect(screen.getByRole("link")).toHaveTextContent("Resume");
    expect(screen.queryByTestId("mini-bar-live")).toBeNull();
  });

  it("says a finished run is not saved, and goes to save it, before any workout", () => {
    mockInFlight.run = {
      accumulatedSeconds: 1700,
      phase: "finished",
      isRunning: false,
      lastWriteAt: 1,
    };
    seedFirestore({ [PLAN]: plan() });
    mockInFlight.drafts = [keptDay(plan(), 0)];
    render(
      <MemoryRouter>
        <ActiveSessionMiniBar uid="u1" pathname="/food" />
      </MemoryRouter>
    );
    const link = screen.getByRole("link", { name: /Run finished/ });
    expect(link).toHaveAttribute("href", "/run-summary");
    expect(link).toHaveTextContent("28:20 · not saved");
    expect(link).toHaveTextContent("Review & save");
    expect(screen.getAllByRole("link")).toHaveLength(1);
  });

  it("stays hidden on Home and Train where the full in-progress strip renders", () => {
    mockInFlight.run = { accumulatedSeconds: 300 };
    const { rerender } = render(
      <MemoryRouter>
        <ActiveSessionMiniBar uid="u1" pathname="/" />
      </MemoryRouter>
    );
    expect(screen.queryByRole("link")).toBeNull();

    rerender(
      <MemoryRouter>
        <ActiveSessionMiniBar uid="u1" pathname="/program" />
      </MemoryRouter>
    );
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("says Finish once every set is done, as Home and Train do", async () => {
    seedFirestore({ [PLAN]: plan() });
    const draft = keptDay(plan(), 0);
    mockInFlight.drafts = [
      {
        ...draft,
        setLogs: draft.setLogs.map((sets) =>
          sets.map((set) => ({ ...set, completed: true }))
        ),
      },
    ];
    renderBar("/food");
    const link = await screen.findByRole("link", { name: /Upper A/i });
    expect(link).toHaveTextContent("4/4 sets");
    expect(link).toHaveTextContent("Finish");
    expect(link).not.toHaveTextContent("Resume");
  });

  it("shows a resume bar with set-completion hairline for an active programme workout draft", async () => {
    seedFirestore({ [PLAN]: plan() });
    mockInFlight.drafts = [keptDay(plan(), 0)];
    renderBar("/history");
    const link = await screen.findByRole("link", { name: /Upper A/i });
    expect(link).toHaveAttribute("href", "/program?day=0&resume=1");
    expect(screen.getByText("2/4 sets · 20:00")).toBeInTheDocument();
    expect(
      screen.getByTestId("mini-bar-progress").firstElementChild
    ).toHaveStyle({ width: "50%" });
  });

  it("reserves --mini-bar-height while visible and sits 8px above the tab bar", () => {
    mockInFlight.run = { accumulatedSeconds: 120 };
    const { container, unmount } = render(
      <MemoryRouter>
        <ActiveSessionMiniBar uid="u1" pathname="/food" />
      </MemoryRouter>
    );
    expect(
      document.documentElement.style.getPropertyValue("--mini-bar-height")
    ).toBe("70px");
    expect(
      container.querySelector("a")!.parentElement!.parentElement
    ).toHaveStyle({
      marginBottom: "calc(var(--tab-bar-height) + var(--safe-bottom) + 8px)",
    });
    unmount();
    expect(
      document.documentElement.style.getPropertyValue("--mini-bar-height")
    ).toBe("");
  });
});

/* The bar asks what Home and Train ask (`resumableWorkout`): a workout
   Resume would open afresh is not offered, and does not stand in front of
   one it would open as it was left. */
describe("ActiveSessionMiniBar — only a workout that will open again", () => {
  it.each([
    ["finished on another phone", planWithDay(0, { completed: true })],
    ["skipped", planWithDay(0, { skipped: true })],
    [
      "edited",
      planWithDay(0, { exercises: [lift("overhead-press", "Press")] }),
    ],
    ["another week's", plan({ weekNumber: 4 })],
  ])("goes once the day is %s", async (_, after) => {
    seedFirestore({ [PLAN]: plan() });
    mockInFlight.drafts = [keptDay(plan(), 0)];
    renderBar();
    await screen.findByRole("link", { name: /Upper A/ });

    seedFirestore({ [PLAN]: after });
    await flushSnapshots();
    await gone();
  });

  it.each([
    ["finished on another phone", planWithDay(1, { completed: true })],
    ["skipped", planWithDay(1, { skipped: true })],
    ["edited", planWithDay(1, { exercises: [lift("deadlift", "Deadlift")] })],
  ])(
    "offers the older workout behind a newer one whose day is %s",
    async (_, stored) => {
      seedFirestore({ [PLAN]: stored });
      mockInFlight.drafts = [
        keptDay(plan(), 1, { savedAt: 2000 }),
        keptDay(plan(), 0, { savedAt: 1000 }),
      ];
      renderBar();
      expect(
        await screen.findByRole("link", { name: /Upper A/ })
      ).toHaveAttribute("href", "/program?day=0&resume=1");
    }
  );

  it("offers this week's workout behind a newer one of another week's", async () => {
    seedFirestore({ [PLAN]: plan() });
    mockInFlight.drafts = [
      keptDay(plan({ weekNumber: 2 }), 1, { savedAt: 2000 }),
      keptDay(plan(), 0, { savedAt: 1000 }),
    ];
    renderBar();
    expect(
      await screen.findByRole("link", { name: /Upper A/ })
    ).toHaveAttribute("href", "/program?day=0&resume=1");
  });

  it("offers a routine's workout until the routine is another one", async () => {
    mockInFlight.drafts = [keptRoutine(ARMS)];
    mockInFlight.routines = new Map([["r1", ARMS]]);
    seedFirestore({ [PLAN]: plan() });
    const { goTo } = renderBar();
    expect(await screen.findByRole("link", { name: /Arms/ })).toHaveAttribute(
      "href",
      "/routine/r1?resume=1"
    );

    mockInFlight.routines = new Map([
      [
        "r1",
        {
          ...ARMS,
          exercises: [{ ...ARMS.exercises[0], setCount: 3 }],
        },
      ],
    ]);
    goTo("/history");
    await gone();
  });

  it("offers a workout started short or in another gym, as its day's card does", async () => {
    seedFirestore({ [PLAN]: plan() });
    mockInFlight.drafts = [
      kept("v1|gym:travel|e3|d1|Lower A|goblet-squatx3", 1, "Lower A", 1000),
    ];
    const { unmount } = renderBar();
    expect(
      await screen.findByRole("link", { name: /Lower A/ })
    ).toHaveAttribute("href", "/program?day=1&resume=1");
    unmount();

    mockInFlight.drafts = [keptDay(plan(), 0, { variant: "easier_today" })];
    renderBar();
    expect(
      await screen.findByRole("link", { name: /Upper A/ })
    ).toHaveAttribute("href", "/program?day=0&resume=1");
  });

  it("reads the plan shaped as Home reads it, not as it is stored", async () => {
    // Saved when the bench led the squat day: as it is read the squat goes
    // first, and the workout is kept by the order the person saw.
    const stored = plan({
      programSchemaVersion: 5,
      workouts: [
        {
          ...day("Full Body — Squat Focus", lift("squat", "Squat")),
          exercises: [
            lift("bench-press", "Bench Press"),
            lift("squat", "Squat"),
          ],
        },
      ],
    });
    const draft = keptDay(stored, 0);
    expect(
      programmeDraftIdentity(
        (stored as unknown as ProgramState).workouts[0],
        0,
        3,
        "full",
        sessionDayContext(null, null)
      )
    ).not.toBe(draft.identity);
    seedFirestore({ [PLAN]: stored });
    mockInFlight.drafts = [draft];
    renderBar();
    expect(await screen.findByRole("link")).toHaveAttribute(
      "href",
      "/program?day=0&resume=1"
    );
  });

  it("waits for the plan as Home does, and then offers the newest", async () => {
    // This phone holds no plan yet: that is not the account having none.
    setSnapshotMetadata(PLAN, { fromCache: true });
    mockInFlight.drafts = [
      keptDay(plan(), 0, { savedAt: 2000 }),
      kept(emptyWorkoutDraftIdentity("s1"), -2, "Workout", 1000),
    ];
    renderBar();
    await act(() => import("@/lib/workoutToResume"));
    await flushSnapshots();
    // Nor the older one meanwhile, to be taken back a moment later.
    expect(screen.queryByRole("link")).toBeNull();

    seedFirestore({ [PLAN]: plan() });
    expect(
      await screen.findByRole("link", { name: /Upper A/ })
    ).toHaveAttribute("href", "/program?day=0&resume=1");
  });

  it("offers a workout the plan has no say in without waiting for it", async () => {
    setSnapshotMetadata(PLAN, { fromCache: true });
    mockInFlight.drafts = [
      kept(emptyWorkoutDraftIdentity("s1"), -2, "Workout", 2000),
      keptDay(plan(), 0, { savedAt: 1000 }),
    ];
    renderBar();
    expect(
      await screen.findByRole("link", { name: /Workout/ })
    ).toHaveAttribute("href", "/empty-workout?session=s1&resume=1");
  });

  it("has its answer ready as the person leaves Home, and keeps it from page to page", async () => {
    seedFirestore({ [PLAN]: plan() });
    mockInFlight.drafts = [keptDay(plan(), 0)];
    const { goTo } = renderBar("/");
    await act(() => import("@/lib/workoutToResume"));
    await flushSnapshots();
    expect(screen.queryByRole("link")).toBeNull();

    goTo("/food");
    expect(screen.getByRole("link", { name: /Upper A/ })).toBeInTheDocument();
    goTo("/history");
    expect(screen.getByRole("link", { name: /Upper A/ })).toBeInTheDocument();
  });

  it("reads the plan the app already holds, and nothing with no workout kept", async () => {
    seedFirestore({ [PLAN]: plan() });
    const { unmount } = renderBar();
    await flushSnapshots();
    expect(planListeners()).toHaveLength(0);
    unmount();

    const release = subscribeProgramState("u1", () => {});
    mockInFlight.drafts = [keptDay(plan(), 0)];
    renderBar();
    await screen.findByRole("link", { name: /Upper A/ });
    expect(planListeners()).toHaveLength(1);
    release();
  });

  it("stays up when the plan it has read cannot be read again", async () => {
    seedFirestore({ [PLAN]: plan() });
    mockInFlight.drafts = [keptDay(plan(), 0)];
    renderBar();
    await screen.findByRole("link", { name: /Upper A/ });

    failNextFirestore("onSnapshot", { path: PLAN, code: "unavailable" });
    seedFirestore({ [PLAN]: planWithDay(1, { completed: true }) });
    await flushSnapshots();
    expect(unfiredFailures()).toEqual([]);
    expect(screen.getByRole("link", { name: /Upper A/ })).toBeInTheDocument();
  });

  it("offers what needs no plan when the plan cannot be read", async () => {
    failNextFirestore("onSnapshot", { path: PLAN, code: "unavailable" });
    mockInFlight.drafts = [
      keptDay(plan(), 0, { savedAt: 2000 }),
      kept(emptyWorkoutDraftIdentity("s1"), -2, "Workout", 1000),
    ];
    renderBar();
    expect(
      await screen.findByRole("link", { name: /Workout/ })
    ).toHaveAttribute("href", "/empty-workout?session=s1&resume=1");
  });
});

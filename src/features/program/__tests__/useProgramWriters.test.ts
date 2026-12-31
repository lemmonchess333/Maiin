// @vitest-environment jsdom — needs DOM/storage APIs; the rest of this directory runs in the fast node environment (audit batch 2).
import { createRequire } from "node:module";
/**
 * PR-0b-ii: integration tests for useProgram's writer paths.
 *
 * Pins the V1→V2 swap end-to-end. Mocks the Firestore surface so
 * we can inspect what useProgram tries to save without booting a
 * real Firebase project, then renders the hook and triggers
 * different writer paths.
 *
 * What each test asserts:
 *   - initial no-doc creation writes `programSchemaVersion` and
 *     V2-shaped runDays (id/date/weekKey/status)
 *   - 6 lift + 2 run schedule produces 2 scheduled runs (the V1
 *     hybrid bug — V1 lost the Both-day's run exposure)
 *   - race-prep refresh writes V2 runDays
 *   - compressed race plans propagate the compressed flag
 *   - regenerate writes programSchemaVersion
 *
 * The editor's stale-schedule fix is covered in
 * `useProgrammeScheduleEditor.test.ts` (PR-0b-ii block).
 */
/* eslint-disable @typescript-eslint/no-explicit-any -- firebase mock surface needs any casts */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, waitFor, act } from "@testing-library/react";
import { generateSchedule } from "@/lib/scheduleUtils";
import { isRunWalkTemplateId } from "@/lib/workoutTemplates";
import { toCompletionSetLogs } from "../warmupRamp";
import {
  localWeekKey,
  localDateString,
  addLocalDays,
  parseLocalDate,
  weekPosition,
  dateForDayOfWeek,
} from "@/lib/dateHelpers";
import { CURRENT_PROGRAM_SCHEMA_VERSION } from "../programTypes";
import { regenerateRacePlan } from "../weekRollover";
import { sameStoredValue } from "../stateTransition";
import type { ProgramState, ScheduledRunDay } from "../programTypes";
import type { RealignOutcome } from "../programOutcome";
import {
  runMoveSourceSignature,
  runMoveCompletionEvidence,
} from "@/lib/runReschedule";

// ─── Firebase mocks ──────────────────────────────────────────────────

/**
 * MIGRATED off the inline SDK factory 2026-07-26 (ADR-0009: one fake).
 * The last of the legacy inline mocks.
 *
 * The factory was a second Firestore: a `mockDocData` store, a bespoke
 * `writeBatch` whose commit hand-applied each set, and a separate cache
 * pair. Three consequences the fake fixes rather than reproduces:
 *
 *   - its batch commit mutated the store and THEN threw on
 *     `mockBatchReject`, so the rollback test asserted against a store
 *     that had already been written to. A real batch is atomic; the
 *     fake fails before applying anything.
 *   - `doc()` returned `{ __ref, __id }`, so every ref assertion saw the
 *     LAST path segment only — `programState/current` and
 *     `workouts/current` were indistinguishable.
 *   - the cache could not be seeded independently of the server store
 *     without the bespoke `mockCacheData` pair.
 *
 * The shims keep this suite's vocabulary (`setDocCalls()`, `batchCommits()`)
 * so ~100 assertion sites did not have to be rewritten. A 2069-line
 * mechanical rewrite is precisely where coverage gets deleted while
 * staying green, which this file's own queue entry warns about.
 */
const PROGRAM = "users/test-user-1/programState/current";

/** Seed the IndexedDB cache copy only — invisible to server reads.
 *  `null` means "nothing cached", i.e. leave the cache cold. */
function seedCacheDoc(data: unknown): void {
  if (data == null) return;
  seedCache({ [PROGRAM]: data as Record<string, unknown> });
}

/** Seed the server-side program doc. `null` means "no doc exists" —
 *  NOT a document whose contents are null, which is what a naive
 *  translation of the old `mockDocData = null` would produce. */
function seedProgram(data: unknown): void {
  if (data == null) return;
  seedFirestore({
    "users/test-user-1": mockProfile ?? {},
    [PROGRAM]: data as Record<string, unknown>,
  });
}

/**
 * Baseline for the "ignore everything written before now" idiom.
 *
 * The old suite did `setDocCalls.length = 0` mid-test to isolate the
 * write under test from the load-time ones. Against a DERIVED view that
 * is a silent no-op, so every such assertion counts the load writes too
 * — which is exactly how 22 of these tests failed on the first run after
 * migrating. `markWrites()` makes the intent explicit instead.
 */
let writeMark = 0;
let batchMark = 0;
function markWrites(): void {
  writeMark = writeLog().length;
  batchMark = batchLog().length;
}

/** Program-doc writes, in order — the old `setDocCalls()`. `ref.__id` is
 *  preserved for the existing assertions, but now derived from the REAL
 *  path, and `ref.path` is available for anything that wants to be
 *  unambiguous about which collection was written. */
const setDocCalls = () => {
  // Week transitions now commit in transactions. Count the actual programme
  // mutations regardless of transport; batchCommits still proves atomicity.
  return writeLog()
    .slice(writeMark)
    .filter((w) => w.op.startsWith("set") && w.path === PROGRAM)
    .map((w) => ({
      ref: { path: w.path, __id: w.path.split("/").pop() },
      data: w.data as any,
      opts: undefined as any,
    }));
};

/** Committed batches, grouped — the old `batchCommits()`. */
const batchCommits = () =>
  batchLog()
    .slice(batchMark)
    .filter((writes) => writes.some((w) => w.path.includes("/workouts/")))
    .map((b) =>
      b.map((w) => ({
        ref: { path: w.path, __id: w.path.split("/").pop() },
        data: w.data as any,
      }))
    );

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({
  db: {},
  functions: {},
  auth: { currentUser: { uid: "test-user-1" } },
}));

import {
  seedFirestore,
  setSnapshotMetadata,
  flushSnapshots,
  readDoc,
  resetFirestore,
  seedCache,
  writeLog,
  batchLog,
  failNextFirestore,
  deferReads,
  pendingReads,
  resumeReads,
  releaseAllReads,
  readsAt,
} from "@/test/firestoreHarness";
import { savedRunDoc } from "@/test/sessionFixtures";
import {
  clearStoredRun,
  RUN_RESUME_SCHEMA_VERSION,
  writeStoredRun,
  type StoredRun,
} from "@/lib/runResumeStorage";
import { toast } from "sonner";

// ─── useAuth + adjacent mocks ────────────────────────────────────────

type MockProfile = {
  uid?: string;
  weekSchedule?: { day: number; type: string }[];
  weekScheduleVersion?: number;
  weeklyWorkoutsTarget?: number;
  weeklyRunDaysTarget?: number;
  weeklyRunsTarget?: number;
  runMode?: "freeform" | "race_prep" | "starter";
  raceGoal?: {
    distance: "5k" | "10k" | "half" | "marathon";
    targetDate: string;
    eventName?: string;
  } | null;
  primaryGoal?: string;
  program?: { goal?: string };
  raceLegTrim?: boolean;
  runFrequency?: string;
  onboardingCompletedAt?: { toMillis: () => number };
};

let mockProfile: MockProfile | null = null;
const mockUpdateProfile = vi.fn(async (patch: Partial<MockProfile>) => {
  mockProfile = { ...mockProfile, ...patch } as MockProfile;
  return { ok: true };
});

// Hoist `user` to a stable reference — returning a new object
// literal every call would churn useProgram's useEffect deps and
// produce an infinite re-render loop in tests.
const stableUser = { uid: "test-user-1" };
const mockRefreshProfile = vi.fn(async () => undefined);
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    user: stableUser,
    profile: mockProfile,
    updateProfile: mockUpdateProfile,
    // Added when skipRecoveryEarly migrated: that command's profile half
    // lands server-side, so the hook re-reads the profile afterwards.
    refreshProfile: mockRefreshProfile,
  }),
  useUid: () =>
    ({
      user: stableUser,
      profile: mockProfile,
      updateProfile: mockUpdateProfile,
    }).user?.uid ?? null,
}));

// Stub everything else useProgram imports but doesn't matter for
// PR-0b-ii's writer assertions.
/* P6: `setNextWorkout` (and the other migrated writers) no longer `setDoc` —
   they send a command. Mocked here so this suite can assert the command
   instead of a write it will never see.

   THE MOCK VALIDATES. It runs the REAL server validator
   (functions/lib/programCommands.js) before recording, so every test that
   exercises a migrated writer also proves the command it builds is one the
   server would accept.

   This is not belt-and-braces — it closes a gap that had already shipped a
   regression. The client suite mocked the sender, so it proved only what was
   SENT; the functions suite hand-builds commands, so it proved only what was
   ACCEPTED. Nothing joined the two, and `skipWorkoutDay` / `setNextWorkout`
   went out sending a bare `dayIndex` against a validator that requires all
   three precondition fields. Every such command was rejected, the client
   rolled back and refetched, and the user's skip silently did nothing — with
   both suites green. ADR-0008, reachability over prose: the pin has to sit on
   the path that actually runs. */
const require_ = createRequire(import.meta.url);
const { assertClientProgramCommand } = require_(
  "../../../../functions/lib/programCommands"
) as { assertClientProgramCommand: (c: unknown) => unknown };

const sentCommands: Record<string, unknown>[] = [];
vi.mock("../programCommandClient", () => ({
  sendProgramCommand: async (command: Record<string, unknown>) => {
    try {
      assertClientProgramCommand(command);
    } catch (err) {
      throw new Error(
        `the server would REJECT this ${command.kind} command: ` +
          `${(err as Error).message}\n${JSON.stringify(command, null, 2)}`
      );
    }
    sentCommands.push(command);
  },
}));

vi.mock("@/lib/socialApi", () => ({ postActivity: vi.fn() }));
vi.mock("@/lib/shareComposer", () => ({
  compose: vi.fn(),
  composeSettled: vi.fn(),
  enqueueShare: vi.fn(),
  showQueuedToast: vi.fn(),
}));
vi.mock("@/lib/workoutBurn", () => ({ estimateLiftBurn: vi.fn(() => 0) }));
vi.mock("sonner", () => ({
  toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() },
}));
vi.mock("date-fns", () => ({ format: vi.fn(() => "2026-05-12") }));

// ─── Test fixtures ───────────────────────────────────────────────────

function hybridProfile(overrides: Partial<MockProfile> = {}): MockProfile {
  return {
    uid: "test-user-1",
    weekSchedule: generateSchedule(6, 2), // hybrid — includes a Both day
    weekScheduleVersion: 1,
    weeklyWorkoutsTarget: 6,
    weeklyRunDaysTarget: 2,
    runMode: "freeform",
    primaryGoal: "hypertrophy",
    program: { goal: "recomp" },
    ...overrides,
  };
}

/**
 * A race date about three weeks out that never lands on the week's FIRST
 * day — the one calendar accident that changes the verdict these tests
 * assert.
 *
 * `trainingWeeksOf` deducts a week when the race falls on the week's first
 * day, because a Monday race holds no training days of its own. That is
 * correct behaviour, and it made the uncompressed assertion below flip on
 * every Monday: "today + 21" is the same weekday as today, so on a Monday
 * a declared 6-week block contained 5 training weeks and 10K's minWeeks of
 * 6 read it as compressed. The suite went red on main for the calendar
 * rather than for a defect. Nudging one day off keeps the scenario the
 * tests describe — three weeks out, full-length block — on every day of
 * the year.
 *
 * Also `localDateString` rather than `toISOString().split("T")[0]`: the
 * latter converts a LOCAL date through UTC and shifts a day west of
 * Greenwich, the local/UTC mix CLAUDE.md bans.
 */
function raceDateThreeWeeksOut(): string {
  const target = addLocalDays(new Date(), 21);
  return localDateString(
    weekPosition(target.getDay()) === 0 ? addLocalDays(target, 1) : target
  );
}

function raceProfile(
  targetDate: string,
  overrides: Partial<MockProfile> = {}
): MockProfile {
  return {
    ...hybridProfile(overrides),
    runMode: "race_prep",
    raceGoal: { distance: "10k", targetDate },
    ...overrides,
  };
}

/**
 * A race half a year out, for the tests that build a race plan more than
 * once. Each build runs through to the race, and each week a rollover moves
 * builds it twice, once to decide and again in the transaction
 * (`useProgram`'s run rollover), so a race in 2099, some 3,800 weeks of
 * plan, took a two-week roll past the 5 s test timeout on a loaded CI
 * runner, and a regeneration's tests to 1.5 s on an idle one. From the
 * clock, so it is half a year out on every CI clock.
 */
function raceHalfAYearOut(): string {
  return localDateString(addLocalDays(new Date(), 26 * 7));
}

// V2 runDays carry id / date / weekKey / status. Assert all four
// in one helper.
function expectV2Shape(rd: ScheduledRunDay) {
  expect(rd.id).toBeTruthy();
  expect(rd.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  expect(rd.weekKey).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  expect(rd.status).toBeTruthy();
}

// ─── Tests ───────────────────────────────────────────────────────────

// Vitest hoists vi.mock() above any imports, so a top-level
// import here resolves to the mocked dependencies. We deliberately
// import last so the read order is "mocks → consumers".
import { useProgram } from "../useProgram";

beforeEach(() => {
  // One reset clears documents, the cache, the write log and the batch
  // log together — the four things this suite used to zero by hand.
  resetFirestore();
  localStorage.clear();
  writeMark = 0;
  batchMark = 0;
  mockProfile = null;
  mockUpdateProfile.mockClear();
  // Migrated writers assert with `sentCommands.find(...)`, which would
  // happily match a command left behind by the PREVIOUS test. Reset it with
  // the write log rather than by hand in each test.
  sentCommands.length = 0;
});

describe("PR-0b-ii — useProgram writers swap V1 → V2", () => {
  it("initial creation for a free runner writes NO runDays", async () => {
    // Free running generates no auto-assigned runDays. Only a race plan
    // (race_prep + raceGoal) and the starter goal produce a week.
    mockProfile = hybridProfile();
    resetFirestore(); // no existing programState doc

    const { result } = mountProgram();

    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });

    // The initial doc still pins the schema version.
    expect(setDocCalls().length).toBeGreaterThan(0);
    const lastWrite = setDocCalls()[setDocCalls().length - 1]
      .data as ProgramState;
    expect(lastWrite.programSchemaVersion).toBe(CURRENT_PROGRAM_SCHEMA_VERSION);
    expect(lastWrite.runDays).toBeUndefined();
    expect(lastWrite.runPlan).toBeUndefined();
  });

  it("race-prep initial creation writes compressed flag on runPlan", async () => {
    // 3 weeks until race + 10K (minWeeks=6) → compressed.
    const targetDate = raceDateThreeWeeksOut();
    mockProfile = raceProfile(targetDate);
    resetFirestore();

    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });

    const lastWrite = setDocCalls()[setDocCalls().length - 1]
      .data as ProgramState;
    expect(lastWrite.runPlan).toBeDefined();
    expect(lastWrite.runPlan!.mode).toBe("race_prep");
    expect(lastWrite.runPlan!.compressed).toBe(true);
  });

  it.each([
    { raceWeekday: "Sunday", daysFromWeekStart: 27, totalWeeks: 6 },
    { raceWeekday: "Monday", daysFromWeekStart: 21, totalWeeks: 7 },
  ])(
    "race-prep refresh writes V2-shaped runDays + preserves compressed flag ($raceWeekday race)",
    async ({ daysFromWeekStart, totalWeeks }) => {
      // Both fixtures provide six training weeks. A Monday race needs one
      // extra calendar week because its race week has no training days.
      const targetDate = localDateString(
        addLocalDays(parseLocalDate(localWeekKey()), daysFromWeekStart)
      );
      mockProfile = raceProfile(targetDate);
      seedProgram({
        goal: "recomp",
        currentPhase: "base",
        weekNumber: 1,
        splitType: "ppl",
        workouts: [],
        updatedAt: Date.now(),
        settings: { autoProgression: true, smallPlates: false },
        weekHistory: [],
        programSchemaVersion: CURRENT_PROGRAM_SCHEMA_VERSION,
        runDays: [], // empty so refresh writes
        runPlan: {
          mode: "race_prep",
          raceGoal: mockProfile.raceGoal,
          totalWeeks,
          currentWeek: totalWeeks - 4,
        },
      } as ProgramState);

      const { result } = mountProgram();
      await waitFor(() => expect(result.current.loading).toBe(false), {
        timeout: 2000,
      });
      markWrites(); // reset to capture only the refresh write

      await act(async () => {
        await result.current.refreshRunSchedule();
      });

      expect(setDocCalls().length).toBeGreaterThan(0);
      const lastWrite = setDocCalls()[setDocCalls().length - 1]
        .data as ProgramState;
      expect(lastWrite.runDays).toBeDefined();
      expect(lastWrite.runDays!.length).toBeGreaterThan(0);
      lastWrite.runDays!.forEach(expectV2Shape);
      // Compression describes the original training block, not the weeks
      // remaining. A refresh must retain its length and current position.
      expect(lastWrite.runPlan).toMatchObject({
        totalWeeks,
        currentWeek: totalWeeks - 4,
      });
      expect(lastWrite.runPlan!.compressed).toBe(false);
    }
  );

  it("race-prep refresh keeps compressed TRUE for a genuinely short block", async () => {
    // The paired negative for the assertion above: flipping that expectation
    // without this one would pass for the wrong reason — `false` is also what
    // you get if the flag stopped being written at all.
    const targetDate = raceDateThreeWeeksOut();
    mockProfile = raceProfile(targetDate);
    seedProgram({
      goal: "recomp",
      currentPhase: "base",
      weekNumber: 1,
      splitType: "ppl",
      workouts: [],
      updatedAt: Date.now(),
      settings: { autoProgression: true, smallPlates: false },
      weekHistory: [],
      programSchemaVersion: CURRENT_PROGRAM_SCHEMA_VERSION,
      runDays: [],
      runPlan: {
        mode: "race_prep",
        raceGoal: mockProfile.raceGoal,
        // Declared 3 weeks out and never longer — 10K minWeeks is 6, so the
        // BLOCK itself is short. This one really is compressed.
        totalWeeks: 3,
        currentWeek: 0,
      },
    } as ProgramState);

    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });
    markWrites();

    await act(async () => {
      await result.current.refreshRunSchedule();
    });

    const lastWrite = setDocCalls()[setDocCalls().length - 1]
      .data as ProgramState;
    expect(lastWrite.runPlan!.compressed).toBe(true);
  });

  it("race-prep refresh preserves raceGoal.eventName (RACE-EVENT-IDENTITY-01)", async () => {
    // The regen path embeds profile.raceGoal whole (makeRunPlanRecord takes
    // the object by reference), so an optional eventName must survive a
    // schedule refresh — a regen that reconstructed the goal field-by-field
    // would silently wipe the name.
    const targetDate = raceDateThreeWeeksOut();
    mockProfile = raceProfile(targetDate, {
      raceGoal: {
        distance: "10k",
        targetDate,
        eventName: "Manchester 10K 2026",
      },
    });
    seedProgram({
      goal: "recomp",
      currentPhase: "base",
      weekNumber: 1,
      splitType: "ppl",
      workouts: [],
      updatedAt: Date.now(),
      settings: { autoProgression: true, smallPlates: false },
      weekHistory: [],
      programSchemaVersion: CURRENT_PROGRAM_SCHEMA_VERSION,
      runDays: [], // empty so refresh writes
      runPlan: {
        mode: "race_prep",
        raceGoal: mockProfile.raceGoal!,
        totalWeeks: 6,
        currentWeek: 2,
      },
    } as ProgramState);

    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });
    markWrites(); // reset to capture only the refresh write

    await act(async () => {
      await result.current.refreshRunSchedule();
    });

    expect(setDocCalls().length).toBeGreaterThan(0);
    const lastWrite = setDocCalls()[setDocCalls().length - 1]
      .data as ProgramState;
    expect(lastWrite.runPlan!.raceGoal).toMatchObject({
      distance: "10k",
      targetDate,
      eventName: "Manchester 10K 2026",
    });
  });

  it("App1 Q25: a stored plan of the retired structured mode loads as free running", async () => {
    // Run9 (3a) retired `structured` and App1 Q25 took it out of the code.
    // A plan still holding it loads as free running: its auto-assigned
    // runDays and its runPlan are cleared and stored so. The profile comes
    // here already read as free running (`hydrateProfile`, pinned by
    // authRetiredRunMode.test.tsx), and this load writes no run mode.
    mockProfile = hybridProfile();
    seedProgram({
      goal: "recomp",
      currentPhase: "base",
      weekNumber: 1,
      splitType: "ppl",
      workouts: [],
      updatedAt: Date.now(),
      settings: { autoProgression: true, smallPlates: false },
      weekHistory: [],
      programSchemaVersion: CURRENT_PROGRAM_SCHEMA_VERSION,
      runDays: [
        {
          id: "old_structured_run",
          dayIndex: 1,
          date: "2026-01-05",
          weekKey: "2026-01-04",
          templateId: "tempo_20",
          type: "tempo",
          status: "planned",
        } as ScheduledRunDay,
      ],
      runPlan: { mode: "structured" },
    } as unknown as ProgramState);

    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });

    const stored = readDoc(
      "users/test-user-1/programState/current"
    ) as unknown as ProgramState;
    expect(stored.runPlan).toBeUndefined();
    expect(stored.runDays).toEqual([]);
    expect(result.current.programState?.runPlan).toBeUndefined();
    expect(result.current.programState?.runDays).toEqual([]);
    // Nothing wrote a run mode, the retired one least of all.
    expect(
      writeLog().filter(
        (w) =>
          w.path === "users/test-user-1" &&
          "runMode" in ((w.data ?? {}) as Record<string, unknown>)
      )
    ).toEqual([]);
    expect(mockUpdateProfile).not.toHaveBeenCalledWith(
      expect.objectContaining({ runMode: expect.anything() }),
      expect.anything()
    );
  });

  it("refreshRunSchedule accepts explicit weekSchedule override (not stale closure)", async () => {
    // Set profile.weekSchedule to all-rest; override with hybrid
    // 6+2; assert the override is what gets used.
    const staleSchedule = [
      { day: 0, type: "rest" },
      { day: 1, type: "rest" },
      { day: 2, type: "rest" },
      { day: 3, type: "rest" },
      { day: 4, type: "rest" },
      { day: 5, type: "rest" },
      { day: 6, type: "rest" },
    ];
    // Run9: structured retired, so the override-threading contract is now
    // exercised via a race plan (the surviving runDays-generating mode). The
    // staleness concern is mode-agnostic.
    const raceDate = raceHalfAYearOut();
    mockProfile = raceProfile(raceDate, { weekSchedule: staleSchedule });
    seedProgram({
      goal: "recomp",
      currentPhase: "base",
      weekNumber: 1,
      splitType: "ppl",
      workouts: [],
      updatedAt: Date.now(),
      settings: { autoProgression: true, smallPlates: false },
      weekHistory: [],
      programSchemaVersion: CURRENT_PROGRAM_SCHEMA_VERSION,
      runDays: [],
      runPlan: {
        mode: "race_prep",
        raceGoal: { distance: "10k", targetDate: raceDate },
      },
    } as ProgramState);

    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });
    markWrites();

    const overrideSchedule = generateSchedule(6, 2);
    await act(async () => {
      await result.current.refreshRunSchedule({
        weekSchedule: overrideSchedule,
        weeklyRunDaysTarget: 2,
      });
    });

    const lastWrite = setDocCalls()[setDocCalls().length - 1]
      .data as ProgramState;
    // Override (hybrid 6+2) won → runs generated. Stale profile.weekSchedule
    // (all rest) would have produced 0.
    expect(lastWrite.runDays!.length).toBeGreaterThan(0);
  });

  /* A plan a newer build wrote: this build
     cannot build it, and a refresh or regenerate here read it as free
     running and cleared it. Installed builds have to keep it before any
     build writes one. */
  describe("a plan a newer build wrote", () => {
    const newerRunDay = (): ScheduledRunDay =>
      ({
        id: "newer_build_run",
        dayIndex: 3,
        date: localDateString(),
        weekKey: localWeekKey(),
        templateId: "run_walk_2",
        type: "easy",
        status: "planned",
      }) as ScheduledRunDay;
    const seedNewer = () => {
      mockProfile = hybridProfile({
        runMode: "next_kind" as MockProfile["runMode"],
      });
      seedProgram({
        goal: "recomp",
        currentPhase: "base",
        weekNumber: 2,
        splitType: "ppl",
        workouts: [],
        updatedAt: Date.now(),
        settings: { autoProgression: true, smallPlates: false },
        weekHistory: [],
        programSchemaVersion: CURRENT_PROGRAM_SCHEMA_VERSION,
        liftWeekKey: localWeekKey(),
        runDays: [newerRunDay()],
        runPlan: { mode: "next_kind", step: 2 },
      } as unknown as ProgramState);
    };

    it("survives a refresh of the run schedule", async () => {
      seedNewer();
      const { result } = mountProgram();
      await waitFor(() => expect(result.current.loading).toBe(false), {
        timeout: 2000,
      });
      markWrites();
      await act(async () => {
        await result.current.refreshRunSchedule();
      });
      const lastWrite = setDocCalls()[setDocCalls().length - 1]
        .data as ProgramState;
      expect(lastWrite.runPlan).toEqual({ mode: "next_kind", step: 2 });
      expect(lastWrite.runDays?.map((rd) => rd.id)).toEqual([
        "newer_build_run",
      ]);
    });

    it("survives a regenerate", async () => {
      seedNewer();
      const { result } = mountProgram();
      await waitFor(() => expect(result.current.loading).toBe(false), {
        timeout: 2000,
      });
      markWrites();
      await act(async () => {
        await result.current.regenerateProgram();
      });
      const lastWrite = setDocCalls()[setDocCalls().length - 1]
        .data as ProgramState;
      expect(lastWrite.runPlan).toEqual({ mode: "next_kind", step: 2 });
      expect(lastWrite.runDays?.map((rd) => rd.id)).toEqual([
        "newer_build_run",
      ]);
    });
  });

  it("regenerateProgram writes programSchemaVersion + V2-shape runDays", async () => {
    // RACE-prep, not structured. Run9 retired structured and WIPES its
    // runDays + runPlan on load, so a structured user legitimately
    // regenerates with no runDays — there is nothing V2-shaped to check.
    //
    // This read as a structured user until 2026-07-26 and passed, because
    // the old stub merged on EVERY setDoc regardless of `{ merge }`. The
    // load-time wipe therefore never actually removed `runPlan`, and
    // regenerate still saw `mode: "structured"`. Under a fake that honours
    // replace-vs-merge the wipe lands, and the assertion had no subject.
    mockProfile = raceProfile(raceHalfAYearOut());
    seedProgram({
      goal: "recomp",
      currentPhase: "base",
      weekNumber: 5,
      splitType: "ppl",
      workouts: [],
      updatedAt: Date.now(),
      settings: { autoProgression: true, smallPlates: false },
      weekHistory: [],
      // Deliberately omit programSchemaVersion to test the
      // explicit write on regenerate.
      runDays: [],
      runPlan: { mode: "race_prep" },
    } as ProgramState);

    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });
    markWrites();

    await act(async () => {
      await result.current.regenerateProgram();
    });

    const lastWrite = setDocCalls()[setDocCalls().length - 1]
      .data as ProgramState;
    expect(lastWrite.programSchemaVersion).toBe(CURRENT_PROGRAM_SCHEMA_VERSION);
    expect(lastWrite.runDays).toBeDefined();
    lastWrite.runDays!.forEach(expectV2Shape);
  });

  // Blk2 / H1. `saveProgram` is a no-merge full replace and regenerate's
  // newState literal spreads nothing from programState, so any field it
  // does not name is DELETED. The block was not named.
  //
  // This is not a rare path: `useProgrammeScheduleEditor`'s restructure
  // confirm calls regenerateProgram on any lift-day-count change, so an
  // ordinary two-tap edit destroyed an 8-week block — while leaving its
  // rep prescription and focus in force, with no goalBefore left to
  // release to. planBuilder carries the block through the identical
  // hazard; the fix was never carried to this sibling.
  it("regenerateProgram does not destroy an active training block", async () => {
    const block = {
      id: "2026-08-01-1",
      owned: true as const,
      focus: "strength" as const,
      pace: "full" as const,
      durationWeeks: 8 as const,
      startDate: "2026-08-01",
      goalBefore: "hypertrophy" as const,
      weeklyLiftTarget: 4,
      anchorExerciseIds: [],
      why: "",
      createdAt: 1,
      schemaVersion: 1 as const,
    };
    mockProfile = raceProfile(raceHalfAYearOut());
    seedProgram({
      goal: "recomp",
      currentPhase: "base",
      weekNumber: 5,
      splitType: "ppl",
      workouts: [],
      updatedAt: Date.now(),
      settings: { autoProgression: true, smallPlates: false },
      weekHistory: [],
      runDays: [],
      runPlan: { mode: "race_prep" },
      trainingBlock: block,
    } as ProgramState);

    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });
    markWrites();

    await act(async () => {
      await result.current.regenerateProgram();
    });

    const lastWrite = setDocCalls()[setDocCalls().length - 1]
      .data as ProgramState;
    expect(lastWrite.trainingBlock).toEqual(block);
  });

  it("regenerateProgram keeps the days the plan held off, which the streak reads (D2)", async () => {
    mockProfile = raceProfile(raceHalfAYearOut());
    const record = {
      runsOff: [{ from: "2026-05-01", until: "2026-05-08", lifts: true }],
      restedRunDays: ["2026-04-28"],
    };
    seedProgram({
      goal: "recomp",
      currentPhase: "base",
      weekNumber: 5,
      splitType: "ppl",
      workouts: [],
      updatedAt: Date.now(),
      settings: { autoProgression: true, smallPlates: false },
      weekHistory: [],
      runDays: [],
      runPlan: { mode: "race_prep" },
      ...record,
    } as ProgramState);

    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });
    markWrites();

    await act(async () => {
      await result.current.regenerateProgram();
    });

    const lastWrite = setDocCalls()[setDocCalls().length - 1]
      .data as ProgramState;
    expect(lastWrite).toMatchObject(record);
  });

  // The other direction, so the carry can't be "always write something".
  it("regenerateProgram writes no block when there was none", async () => {
    mockProfile = raceProfile(raceHalfAYearOut());
    seedProgram({
      goal: "recomp",
      currentPhase: "base",
      weekNumber: 5,
      splitType: "ppl",
      workouts: [],
      updatedAt: Date.now(),
      settings: { autoProgression: true, smallPlates: false },
      weekHistory: [],
      runDays: [],
      runPlan: { mode: "race_prep" },
    } as ProgramState);

    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });
    markWrites();

    await act(async () => {
      await result.current.regenerateProgram();
    });

    const lastWrite = setDocCalls()[setDocCalls().length - 1]
      .data as ProgramState;
    expect(lastWrite.trainingBlock).toBeUndefined();
  });
});

// ─── PR-0b-iii — writers respect status-aware gates ──────────────────

describe("PR-0b-iii — legacy completed:true is not treated as planned", () => {
  // Pre-PR-0b-iii, completeRunDay/skipRunDay read
  // `targetDay.status ?? "planned"` — which silently treated a
  // legacy `completed: true` + `status: undefined` doc as planned,
  // letting the transitionStatus gate accept planned → completed_exact
  // (or planned → skipped) on top of an already-done slot. With
  // getScheduledRunStatus the resolution is "completed_exact" so
  // the transitionStatus check refuses (terminal → anything is illegal).

  function legacyCompletedRunDay() {
    // Legacy shape: only `completed: true`, no v2 status field.
    // PR-0b-i migration would normally repair this on read, but
    // the helper is the defensive line for any caller that hasn't
    // been through migration. We construct the legacy shape
    // directly in the programState to bypass migration and verify
    // the writer-side gate.
    return {
      dayIndex: 2,
      templateId: "easy_30",
      type: "easy",
      completed: true,
      // intentionally no `status` field
    } as ScheduledRunDay;
  }

  // PR-J Q2 chunk B2: completeRunDay deleted. The legacy
  // re-completion path it guarded no longer exists — manual mark
  // (markManualComplete) writes to manualCompletions, not to the
  // runDay's status, so legacy completed_* + manual is just an OR
  // in the derivation (Q1 P27). This describe block's other tests
  // (skipRunDay refusal) survive unchanged.

  it("skipRunDay refuses to skip a legacy completed:true doc", async () => {
    mockProfile = hybridProfile();
    seedProgram({
      goal: "recomp",
      currentPhase: "base",
      weekNumber: 1,
      splitType: "ppl",
      workouts: [],
      updatedAt: Date.now(),
      settings: { autoProgression: true, smallPlates: false },
      weekHistory: [],
      programSchemaVersion: CURRENT_PROGRAM_SCHEMA_VERSION,
      runDays: [legacyCompletedRunDay()],
    } as ProgramState);

    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });
    markWrites();

    await act(async () => {
      await result.current.skipRunDay(2);
    });

    // transitionStatus(completed_exact, skipped) is illegal —
    // completed_* is terminal. Zero writes.
    expect(setDocCalls().length).toBe(0);
  });
});

// ─── PR-1 — overrideRunDay id-preferring overload ───────────────────

describe("Run9 phase-3 — realign keeps completions across regen", () => {
  // The realign writer (Slice DE; formerly compress) regenerates the current
  // week (new ids per day). It must persist the manualCompletions map and
  // never drop the user's record. Since Run19 (R21) it keeps the week's own
  // days before today with their ids, as the save does
  // (`planWeekFromToday`), so their completions stay keyed to them; the
  // by-date re-keying it used before is pinned in
  // src/lib/__tests__/runCompletionCarry.test.ts. The generator's exact
  // output dates are clock-dependent, so this integration test pins the
  // WIRING invariant (a map is persisted and keeps its data).
  it("persists a manualCompletions map and never drops an existing completion", async () => {
    const targetDate = localDateString(addLocalDays(new Date(), 70)); // ~10wk out
    mockProfile = raceProfile(targetDate);
    // The seeded week is TWO weeks behind whatever "today" is, never a
    // literal. Pinned to 2026-05-10 it drifted further into the past on
    // every run, and from a clock of ~2028 the gap exceeds the
    // auto-rollover's 12-iteration cap, so the carry never reaches the
    // current week and the re-keyed map this test is about is never
    // written. Two weeks keeps exactly the rollover step it exercises.
    const staleWeekKey = localWeekKey(addLocalDays(new Date(), -14));
    const staleRunDate = localDateString(
      addLocalDays(parseLocalDate(staleWeekKey), 2)
    );
    const staleRunId = `runday_${staleWeekKey}_2_tempo_40`;
    const completion = { completedAt: 1_700_000_000_000 };
    seedProgram({
      goal: "recomp",
      currentPhase: "base",
      weekNumber: 1,
      splitType: "ppl",
      workouts: [],
      updatedAt: Date.now(),
      programSchemaVersion: CURRENT_PROGRAM_SCHEMA_VERSION,
      runDays: [
        {
          id: staleRunId,
          dayIndex: 2,
          templateId: "tempo_40",
          type: "tempo",
          completed: true,
          status: "completed_exact",
          date: staleRunDate,
          weekKey: staleWeekKey,
        },
      ],
      runPlan: {
        mode: "race_prep",
        raceGoal: { distance: "10k", targetDate },
        totalWeeks: 12,
        currentWeek: 2,
      },
      // One entry keyed to the seeded runDay, plus a legacy orphan whose id is
      // in no runDay — the carry must preserve it rather than nuke the map.
      manualCompletions: {
        [staleRunId]: completion,
        legacy_orphan_key: { completedAt: 1_699_000_000_000 },
      },
      pendingFellBehindPrompt: {
        weekKey: staleWeekKey,
        completedRatio: 0.25,
        realRunCount: 1,
        weeklyTarget: 4,
      },
    } as ProgramState);

    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.realignRacePlan();
    });

    const lastSave = setDocCalls()[setDocCalls().length - 1]
      ?.data as ProgramState;
    // The block's length is carried with the position. Without it the regen
    // re-derived totalWeeks from the weeks REMAINING (~10 here), and a
    // carried currentWeek against that shorter block put the generated week
    // in a different phase from the one the cockpit showed. (currentWeek
    // itself is advanced by the load-time rollover from the fixture's fixed
    // 2026-05 weekKey, then clamped into the block — so only its bound is
    // asserted here.)
    expect(lastSave.runPlan?.totalWeeks).toBe(12);
    expect(lastSave.runPlan?.currentWeek).toBeLessThan(12);
    // A manualCompletions map is persisted.
    expect(lastSave.manualCompletions).toBeDefined();
    // The legacy-orphan completion is never silently dropped.
    expect(lastSave.manualCompletions!["legacy_orphan_key"]).toBeDefined();
    // The seeded completions' values survive in the map.
    const values = Object.values(lastSave.manualCompletions!);
    expect(values).toContainEqual({ completedAt: 1_699_000_000_000 });
  });
});

describe("Run19 — a race week built partway through plans no run before today (R21)", () => {
  // This week's Saturday, from the clock: a week built then has days behind
  // it. Only Date is faked; the hook's waits still run on real timers.
  beforeEach(() => {
    const saturday = addLocalDays(parseLocalDate(localWeekKey()), 5);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(saturday.getTime() + 12 * 3600 * 1000);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** Runs on Sunday, Monday, Wednesday and Friday; lifts between. */
  const weekSchedule = [
    { day: 0, type: "run" as const },
    { day: 1, type: "run" as const },
    { day: 2, type: "lift" as const },
    { day: 3, type: "run" as const },
    { day: 4, type: "lift" as const },
    { day: 5, type: "run" as const },
    { day: 6, type: "lift" as const },
  ];
  const runner = () =>
    raceProfile(localDateString(addLocalDays(new Date(), 70)), {
      weekSchedule,
      weeklyWorkoutsTarget: 3,
      weeklyRunDaysTarget: 4,
    });
  const runPlanOf = (profile: MockProfile) => ({
    mode: "race_prep" as const,
    raceGoal: profile.raceGoal ?? undefined,
    totalWeeks: 12,
    currentWeek: 2,
  });
  const programDoc = (extra: Partial<ProgramState>) =>
    ({
      goal: "recomp",
      currentPhase: "base",
      weekNumber: 1,
      splitType: "ppl",
      workouts: [],
      updatedAt: Date.now(),
      settings: { autoProgression: true, smallPlates: false },
      weekHistory: [],
      programSchemaVersion: CURRENT_PROGRAM_SCHEMA_VERSION,
      ...extra,
    }) as ProgramState;
  const beforeToday = (state: ProgramState) =>
    (state.runDays ?? []).filter((d) => (d.date ?? "") < localDateString());
  const lastSaved = () =>
    setDocCalls()[setDocCalls().length - 1].data as ProgramState;

  it("a first plan made on this device", async () => {
    mockProfile = runner();
    resetFirestore();
    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });
    expect(lastSaved().runDays!.length).toBeGreaterThan(0);
    expect(beforeToday(lastSaved())).toEqual([]);
  });

  it("the load that rebuilds a stale race week", async () => {
    mockProfile = runner();
    const week = localWeekKey();
    // This week holds a race the plan doesn't (the race is ten weeks
    // out), so the load rebuilds it. Monday's run is done.
    const done: ScheduledRunDay = {
      id: "runday_done",
      dayIndex: 1,
      templateId: "easy_20",
      type: "easy",
      completed: true,
      status: "completed_exact",
      date: localDateString(parseLocalDate(week)),
      weekKey: week,
    };
    const strayRace: ScheduledRunDay = {
      id: "runday_stray_race",
      dayIndex: 0,
      templateId: "10k_race",
      type: "race",
      completed: false,
      status: "planned",
      date: localDateString(addLocalDays(parseLocalDate(week), 6)),
      weekKey: week,
    };
    seedProgram(
      programDoc({
        runDays: [done, strayRace],
        runPlan: runPlanOf(mockProfile),
      })
    );
    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });
    const saved = lastSaved();
    expect(saved.runDays!.some((d) => d.id === strayRace.id)).toBe(false);
    expect(beforeToday(saved)).toEqual([done]);
  });

  it("the load that rebuilds a stale race week counts a run already saved as done", async () => {
    mockProfile = runner();
    const week = localWeekKey();
    const today = localDateString();
    // Today's long run, run and saved. A saved run leaves its row "planned".
    const longRun: ScheduledRunDay = {
      id: "runday_long",
      dayIndex: 6,
      templateId: "long_12k",
      type: "long",
      completed: false,
      status: "planned",
      date: today,
      weekKey: week,
    };
    const strayRace: ScheduledRunDay = {
      id: "runday_stray_race",
      dayIndex: 0,
      templateId: "10k_race",
      type: "race",
      completed: false,
      status: "planned",
      date: localDateString(addLocalDays(parseLocalDate(week), 6)),
      weekKey: week,
    };
    seedProgram(
      programDoc({
        runDays: [longRun, strayRace],
        runPlan: runPlanOf(mockProfile),
      })
    );
    seedFirestore({
      "users/test-user-1/runs/r1": savedRunDoc(today, {
        distance: 12_000,
        duration: 4500,
        templateId: "long_12k",
      }),
    });
    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });
    const { runDays } = lastSaved();
    expect(runDays!.some((d) => d.id === strayRace.id)).toBe(false);
    // Its row stays, and Sunday does not ask for the long run again.
    expect(runDays!.filter((d) => d.date === today)).toEqual([longRun]);
    expect(runDays!.filter((d) => d.type === "long")).toEqual([longRun]);
  });

  /** This week's Monday run done and Wednesday's skipped, each on its own
   *  session, as the layout tests below seed them. */
  function seededWeek() {
    const week = localWeekKey();
    const done: ScheduledRunDay = {
      id: "runday_done",
      dayIndex: 1,
      templateId: "easy_20",
      type: "easy",
      completed: true,
      status: "completed_exact",
      date: localDateString(parseLocalDate(week)),
      weekKey: week,
    };
    const skipped: ScheduledRunDay = {
      id: "runday_skipped",
      dayIndex: 3,
      templateId: "easy_20",
      type: "easy",
      completed: false,
      status: "skipped",
      date: localDateString(addLocalDays(parseLocalDate(week), 2)),
      weekKey: week,
    };
    return { done, skipped };
  }
  /** The new layout: runs on Tuesday, Thursday, Saturday and Sunday. */
  const newLayout = [
    { day: 0, type: "run" as const },
    { day: 1, type: "lift" as const },
    { day: 2, type: "run" as const },
    { day: 3, type: "lift" as const },
    { day: 4, type: "run" as const },
    { day: 5, type: "lift" as const },
    { day: 6, type: "run" as const },
  ];

  it("the weekly layout's save keeps the week's own days before today", async () => {
    mockProfile = runner();
    const { done, skipped } = seededWeek();
    seedProgram(
      programDoc({ runDays: [done, skipped], runPlan: runPlanOf(mockProfile) })
    );
    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false));
    markWrites();
    await act(async () => {
      await result.current.refreshRunSchedule({
        weekSchedule: newLayout,
        weeklyRunDaysTarget: 4,
      });
    });
    expect(beforeToday(lastSaved())).toEqual([done, skipped]);
    expect(lastSaved().runDays!.length).toBeGreaterThan(2);
  });

  it("the weekly layout's save keeps a recovery week's days before today", async () => {
    mockProfile = runner();
    const { done } = seededWeek();
    const recoveryEndDate = localDateString(addLocalDays(new Date(), 10));
    seedProgram(
      programDoc({
        runDays: [done],
        runPlan: {
          ...runPlanOf(mockProfile),
          phase: "recovery",
          recoveryEndDate,
        },
      })
    );
    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false));
    markWrites();
    await act(async () => {
      await result.current.refreshRunSchedule({
        weekSchedule: newLayout,
        weeklyRunDaysTarget: 4,
      });
    });
    expect(beforeToday(lastSaved())).toEqual([done]);
    const fromToday = lastSaved().runDays!.filter(
      (d) => (d.date ?? "") >= localDateString()
    );
    expect(fromToday.length).toBeGreaterThan(0);
    expect(fromToday.every((d) => d.templateId === "easy_30")).toBe(true);
  });

  it("the weekly layout's restructure keeps the week's own days before today", async () => {
    mockProfile = runner();
    const { done, skipped } = seededWeek();
    seedProgram(
      programDoc({ runDays: [done, skipped], runPlan: runPlanOf(mockProfile) })
    );
    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false));
    markWrites();
    await act(async () => {
      await result.current.regenerateProgram(undefined, 3, {
        weekSchedule: newLayout,
        weeklyRunDaysTarget: 4,
      });
    });
    expect(beforeToday(lastSaved())).toEqual([done, skipped]);
    expect(lastSaved().runDays!.length).toBeGreaterThan(2);
  });

  it("Re-plan from today, keeping the week's own days before today", async () => {
    mockProfile = runner();
    const week = localWeekKey();
    const monday = localDateString(parseLocalDate(week));
    const wednesday = localDateString(addLocalDays(parseLocalDate(week), 2));
    // Monday's run done, Wednesday's missed, each on its own session.
    const done: ScheduledRunDay = {
      id: "runday_done",
      dayIndex: 1,
      templateId: "easy_20",
      type: "easy",
      completed: true,
      status: "completed_exact",
      date: monday,
      weekKey: week,
    };
    const missed: ScheduledRunDay = {
      id: "runday_missed",
      dayIndex: 3,
      templateId: "easy_20",
      type: "easy",
      completed: false,
      status: "planned",
      date: wednesday,
      weekKey: week,
    };
    const manualCompletions = { runday_done: { completedAt: 1 } };
    seedProgram(
      programDoc({
        runDays: [done, missed],
        runPlan: runPlanOf(mockProfile),
        manualCompletions,
      })
    );
    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false));
    markWrites();
    await act(async () => {
      await result.current.realignRacePlan();
    });
    expect(beforeToday(lastSaved())).toEqual([done, missed]);
    expect(lastSaved().manualCompletions).toEqual(manualCompletions);
    expect(lastSaved().runDays!.length).toBeGreaterThan(2);
  });
});

describe("H9 — a change of lift days keeps the run plan where it is", () => {
  // The weekly layout's lift-day change rebuilds the lifts through
  // `regenerateProgram`, and it built the runs from nothing: a half at week
  // 10 of 16 went to week 1 of 7 with a 10 km long run, and in a race's
  // recovery it laid a block for the race already run (engine audit, H9).
  // This week's Monday, so the whole week is rebuilt; Date only.
  beforeEach(() => {
    const monday = parseLocalDate(localWeekKey());
    monday.setHours(12);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(monday);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** Runs Sunday, Tuesday and Thursday; four lift days. */
  const fourLifts = [
    { day: 0, type: "run" as const },
    { day: 1, type: "lift" as const },
    { day: 2, type: "run" as const },
    { day: 3, type: "lift" as const },
    { day: 4, type: "run" as const },
    { day: 5, type: "lift" as const },
    { day: 6, type: "lift" as const },
  ];
  /** Saturday's lift goes: three lift days, the same run days. */
  const threeLifts = fourLifts.map((d) =>
    d.day === 6 ? { day: 6, type: "rest" as const } : d
  );
  const blockInputs = {
    startingPoint: null,
    runsPaceSPerKm: 330,
    heldLongKm: 16,
  };
  const completedRaces = ["runday_2026-09-13_race"];
  const programDoc = (extra: Partial<ProgramState>) =>
    ({
      goal: "recomp",
      currentPhase: "base",
      weekNumber: 3,
      splitType: "upper_lower",
      workouts: [],
      updatedAt: Date.now(),
      settings: { autoProgression: true, smallPlates: false },
      weekHistory: [],
      programSchemaVersion: CURRENT_PROGRAM_SCHEMA_VERSION,
      liftWeekKey: localWeekKey(),
      ...extra,
    }) as ProgramState;
  const lastSaved = () =>
    setDocCalls()[setDocCalls().length - 1].data as ProgramState;
  const week = (state: ProgramState) =>
    (state.runDays ?? []).map((d) => ({
      date: d.date,
      templateId: d.templateId,
      type: d.type,
      userOverride: d.userOverride,
    }));
  const liftDayChange = (result: { current: ReturnType<typeof useProgram> }) =>
    act(async () => {
      await result.current.regenerateProgram(undefined, 3, {
        weekSchedule: threeLifts,
        weeklyRunDaysTarget: 3,
        profileUpdates: { weekSchedule: threeLifts, weeklyWorkoutsTarget: 3 },
      });
    });

  /** A half on the Sunday six weeks on: week 10 of a 16-week block, its
   *  inputs kept, a race done before it, and Tuesday's run changed by
   *  hand to 40 minutes easy. */
  function seedHalfAtWeekTen() {
    const monday = parseLocalDate(localWeekKey());
    const raceGoal = {
      distance: "half" as const,
      targetDate: localDateString(addLocalDays(monday, 48)),
    };
    mockProfile = raceProfile(raceGoal.targetDate, {
      raceGoal,
      weekSchedule: fourLifts,
      weeklyWorkoutsTarget: 4,
      weeklyRunDaysTarget: 3,
    });
    const built = regenerateRacePlan({
      record: {
        runPlan: {
          mode: "race_prep",
          raceGoal,
          currentWeek: 9,
          totalWeeks: 16,
          blockInputs,
          completedRaces,
        },
      },
      week: "stays",
      profile: mockProfile as never,
      raceGoal,
      recentLayoff: "none",
      recentRuns: null,
      weekSchedule: fourLifts,
      weeklyRunDays: 3,
      currentDate: localDateString(monday),
      weekStart: localWeekKey(),
    });
    const runDays = built.runDays.map((d) =>
      d.dayIndex === 2
        ? { ...d, templateId: "easy_40", userOverride: "easy_40" }
        : d
    );
    seedProgram(programDoc({ runDays, runPlan: built.runPlan }));
  }

  it("a race plan keeps its week, long run, block inputs, races done and changed days", async () => {
    seedHalfAtWeekTen();
    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false));
    markWrites();
    await liftDayChange(result);
    const saved = lastSaved();
    expect(saved.runPlan?.currentWeek).toBe(9);
    expect(saved.runPlan?.totalWeeks).toBe(16);
    expect(saved.runPlan?.blockInputs).toMatchObject({
      startingPoint: null,
      runsPaceSPerKm: 330,
    });
    expect(saved.runPlan?.blockInputs?.heldLongKm).toBeGreaterThanOrEqual(16);
    expect(saved.runPlan?.completedRaces).toEqual(completedRaces);
    const long = saved.runDays!.find((d) => d.type === "long");
    // B6 counts the race-pace long runs back from the race, past the time
    // trials' weeks: week 10 holds one, 16 km either way.
    expect(long?.templateId).toBe("long_16k_hmp");
    const tuesday = saved.runDays!.find((d) => d.dayIndex === 2);
    expect(tuesday?.userOverride).toBe("easy_40");
    expect(tuesday?.templateId).toBe("easy_40");
    // The lifts were rebuilt, as the sheet says.
    expect(saved.weekNumber).toBe(1);
  });

  it("lays the same runs as the layout's own save", async () => {
    seedHalfAtWeekTen();
    const first = mountProgram();
    await waitFor(() => expect(first.result.current.loading).toBe(false));
    markWrites();
    await act(async () => {
      await first.result.current.refreshRunSchedule({
        weekSchedule: threeLifts,
        weeklyRunDaysTarget: 3,
      });
    });
    const refreshed = lastSaved();
    first.unmount();

    resetFirestore();
    writeMark = 0;
    seedHalfAtWeekTen();
    const second = mountProgram();
    await waitFor(() => expect(second.result.current.loading).toBe(false));
    markWrites();
    await liftDayChange(second.result);
    expect(week(lastSaved())).toEqual(week(refreshed));
    expect(lastSaved().runPlan).toEqual(refreshed.runPlan);
  });

  it("a run marked done by hand this week stays done", async () => {
    // Wednesday: Tuesday's run is behind, marked done by hand.
    vi.setSystemTime(
      addLocalDays(parseLocalDate(localWeekKey()), 2).getTime() + 12 * 3600e3
    );
    seedHalfAtWeekTen();
    const stored = readDoc(PROGRAM) as unknown as ProgramState;
    const tuesday = stored.runDays!.find((d) => d.dayIndex === 2)!;
    const manualCompletions = { [tuesday.id!]: { completedAt: 1 } };
    seedProgram({ ...stored, manualCompletions });
    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false));
    markWrites();
    await liftDayChange(result);
    expect(lastSaved().runDays!.map((d) => d.id)).toContain(tuesday.id);
    expect(lastSaved().manualCompletions).toEqual(manualCompletions);
  });

  /** A half run yesterday, in its recovery, the race goal still set. */
  function seedRecovery(recoveryEndDate: string) {
    const yesterday = localDateString(addLocalDays(new Date(), -1));
    const raceGoal = { distance: "half" as const, targetDate: yesterday };
    mockProfile = raceProfile(yesterday, {
      raceGoal,
      weekSchedule: fourLifts,
      weeklyWorkoutsTarget: 4,
      weeklyRunDaysTarget: 3,
    });
    seedProgram(
      programDoc({
        runDays: [],
        runPlan: {
          mode: "race_prep",
          raceGoal,
          totalWeeks: 16,
          currentWeek: 15,
          blockInputs,
          completedRaces: [...completedRaces, "runday_yesterday_race"],
          phase: "recovery",
          recoveryEndDate,
        },
      })
    );
  }

  it("a plan in its recovery stays in recovery, with no block for the race run", async () => {
    const recoveryEndDate = localDateString(addLocalDays(new Date(), 10));
    seedRecovery(recoveryEndDate);
    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false));
    markWrites();
    await liftDayChange(result);
    const saved = lastSaved();
    expect(saved.runPlan?.phase).toBe("recovery");
    expect(saved.runPlan?.recoveryEndDate).toBe(recoveryEndDate);
    // The block that was run, not a week-long one for the race already run.
    expect(saved.runPlan?.currentWeek).toBe(15);
    expect(saved.runPlan?.totalWeeks).toBe(16);
    expect(saved.runPlan?.completedRaces).toEqual([
      ...completedRaces,
      "runday_yesterday_race",
    ]);
    // The recovery's own easy runs, graded from the race, from this week.
    expect(saved.runDays!.length).toBeGreaterThan(0);
    expect(saved.runDays!.every((d) => d.type === "easy")).toBe(true);
    expect(saved.runDays!.every((d) => (d.date ?? "") >= localWeekKey())).toBe(
      true
    );
  });

  it("Reset programme keeps a recovery too", async () => {
    const recoveryEndDate = localDateString(addLocalDays(new Date(), 10));
    seedRecovery(recoveryEndDate);
    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false));
    markWrites();
    await act(async () => {
      await result.current.regenerateProgram();
    });
    const saved = lastSaved();
    expect(saved.runPlan?.phase).toBe("recovery");
    expect(saved.runDays!.every((d) => d.type !== "race")).toBe(true);
    expect(saved.runDays!.every((d) => (d.date ?? "") >= localWeekKey())).toBe(
      true
    );
  });

  it("a race passed and out of recovery waits for its ending, as it was", async () => {
    // Recovery ended yesterday; the server clears the race goal a week on.
    seedRecovery(localDateString(addLocalDays(new Date(), -1)));
    const before = readDoc(PROGRAM) as unknown as ProgramState;
    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false));
    markWrites();
    await liftDayChange(result);
    expect(lastSaved().runPlan).toEqual(before.runPlan);
    expect(lastSaved().runDays).toEqual([]);
  });

  it("Reset programme keeps a race plan at week 10 of 16 while the lifts restart", async () => {
    // Reset restarts the lifts only, as it does a starter goal and a plan
    // with no race date (Run24 (3)); the run plan stays where it is.
    seedHalfAtWeekTen();
    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false));
    markWrites();
    await act(async () => {
      await result.current.regenerateProgram();
    });
    const saved = lastSaved();
    expect(saved.weekNumber).toBe(1);
    expect(saved.weekHistory).toEqual([]);
    expect(saved.runPlan?.currentWeek).toBe(9);
    expect(saved.runPlan?.totalWeeks).toBe(16);
    expect(saved.runPlan?.blockInputs).toMatchObject({ runsPaceSPerKm: 330 });
    expect(saved.runPlan?.completedRaces).toEqual(completedRaces);
    expect(saved.runDays!.find((d) => d.type === "long")?.templateId).toBe(
      "long_16k_hmp"
    );
    // A run day changed by hand is the run plan's, and stays.
    expect(saved.runDays!.find((d) => d.dayIndex === 2)?.userOverride).toBe(
      "easy_40"
    );
  });

  it("a starter goal and a plan with no race date keep a day changed by hand", async () => {
    for (const runPlan of [
      { mode: "starter" as const, stage: 3, stageStartedWeek: localWeekKey() },
      {
        mode: "rolling" as const,
        rollingGoal: "keep_fit" as const,
        rollingWeekKey: localWeekKey(),
        currentWeek: 4,
      },
    ]) {
      resetFirestore();
      writeMark = 0;
      mockProfile = hybridProfile({
        runMode: runPlan.mode === "starter" ? "starter" : "freeform",
        weekSchedule: fourLifts,
        weeklyWorkoutsTarget: 4,
        weeklyRunDaysTarget: 3,
      });
      const tuesday: ScheduledRunDay = {
        id: "runday_tuesday",
        dayIndex: 2,
        templateId: "easy_40",
        userOverride: "easy_40",
        type: "easy",
        status: "planned",
        date: localDateString(addLocalDays(parseLocalDate(localWeekKey()), 1)),
        weekKey: localWeekKey(),
      };
      seedProgram(programDoc({ runDays: [tuesday], runPlan } as never));
      const { result, unmount } = mountProgram();
      await waitFor(() => expect(result.current.loading).toBe(false));
      markWrites();
      await liftDayChange(result);
      const saved = lastSaved();
      expect(saved.runPlan?.mode, runPlan.mode).toBe(runPlan.mode);
      expect(
        saved.runDays!.find((d) => d.dayIndex === 2)?.userOverride,
        runPlan.mode
      ).toBe("easy_40");
      unmount();
    }
  });
});

describe("PR-1 — overrideRunDay accepts string id and number dayIndex", () => {
  // Pre-PR-1, overrideRunDay only took `dayIndex: number`. V2 docs
  // have stable IDs, and multi-week runDays arrays can share a
  // dayIndex across weeks — so a callable that addresses runDays
  // by id is essential before Week is retired (DayActionSheet
  // dispatches via id). The number overload stays for legacy
  // callers (per-day Run-tab select, Week-tab template <select>).

  function plannedRunDay(dayIndex: number, id: string): ScheduledRunDay {
    // Use TODAY's week so the auto-rollover effect (useProgram.ts:440)
    // doesn't fire and regenerate runDays with fresh IDs — which would
    // wipe the hard-coded `id` this test relies on for the
    // overrideRunDay lookup. Hard-coded dates like "2026-05-18" /
    // "2026-05-17" were stable when written but go stale as the
    // calendar advances; the rollover then runs as a silent
    // side-effect and the test sees zero setDoc calls. Anchor to
    // today instead.
    const todayWeekKey = localWeekKey();
    const todayDate = localDateString(addLocalDays(new Date(), 0));
    return {
      id,
      dayIndex,
      templateId: "easy_30",
      type: "easy",
      completed: false,
      status: "planned",
      // Date + weekKey present (PR-0b-i shape) so migration on
      // load doesn't touch the row.
      date: todayDate,
      weekKey: todayWeekKey,
    } as ScheduledRunDay;
  }

  it("called with a string id updates the matching runDay", async () => {
    // Run9 (3a): runDays only persist under race_prep now (structured is
    // retired + wiped on load). The override matching logic is mode-agnostic.
    mockProfile = raceProfile("2099-09-15");
    seedProgram({
      goal: "recomp",
      currentPhase: "base",
      weekNumber: 1,
      splitType: "ppl",
      workouts: [],
      updatedAt: Date.now(),
      settings: { autoProgression: true, smallPlates: false },
      weekHistory: [],
      programSchemaVersion: CURRENT_PROGRAM_SCHEMA_VERSION,
      runDays: [
        plannedRunDay(1, "runday_target_id"),
        plannedRunDay(3, "runday_other_id"),
      ],
    } as ProgramState);

    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });
    markWrites();

    await act(async () => {
      await result.current.overrideRunDay("runday_target_id", "tempo_20");
    });

    // Through the boundary: the command names the ONE slot to change, so
    // "did not splash across dayIndex matches" is now a property of the
    // address rather than of the written array.
    expect(setDocCalls().length).toBe(0);
    const cmd = sentCommands.find((c) => c.kind === "overrideRunDay");
    expect(cmd?.runDayId).toBe("runday_target_id");
    expect(cmd?.templateId).toBe("tempo_20");
  });

  it("called with a number dayIndex updates the matching runDay (legacy fallback)", async () => {
    mockProfile = raceProfile("2099-09-15");
    seedProgram({
      goal: "recomp",
      currentPhase: "base",
      weekNumber: 1,
      splitType: "ppl",
      workouts: [],
      updatedAt: Date.now(),
      settings: { autoProgression: true, smallPlates: false },
      weekHistory: [],
      programSchemaVersion: CURRENT_PROGRAM_SCHEMA_VERSION,
      runDays: [plannedRunDay(1, "runday_a"), plannedRunDay(3, "runday_b")],
    } as ProgramState);

    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });
    markWrites();

    await act(async () => {
      await result.current.overrideRunDay(3, "tempo_20");
    });

    // The dayIndex overload survives the migration as a LOOKUP: the caller
    // still passes a dow, and the writer resolves it to the stable id the
    // command addresses. dayIndex never reaches the wire.
    expect(setDocCalls().length).toBe(0);
    const cmd = sentCommands.find((c) => c.kind === "overrideRunDay");
    expect(cmd?.runDayId).toBe("runday_b");
    expect(cmd?.templateId).toBe("tempo_20");
    expect(cmd).not.toHaveProperty("dayIndex");
  });

  it("refuses to override a non-editable runDay (terminal status)", async () => {
    mockProfile = raceProfile("2099-09-15");
    seedProgram({
      goal: "recomp",
      currentPhase: "base",
      weekNumber: 1,
      splitType: "ppl",
      workouts: [],
      updatedAt: Date.now(),
      settings: { autoProgression: true, smallPlates: false },
      weekHistory: [],
      programSchemaVersion: CURRENT_PROGRAM_SCHEMA_VERSION,
      runDays: [
        {
          ...plannedRunDay(1, "runday_skipped"),
          status: "skipped",
        },
      ],
    } as ProgramState);

    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });
    markWrites();

    await act(async () => {
      await result.current.overrideRunDay("runday_skipped", "tempo_20");
    });

    // Editable gate refuses. Zero writes.
    expect(setDocCalls().length).toBe(0);
  });
});

// ─── PR-B regression — refreshRunSchedule REPLACES runDays, never patches ───

describe("PR-B — refreshRunSchedule replaces runDays, never merges", () => {
  // The inline mode picker (restored in PR-B) sequences
  // `updateProfile({ runMode: "structured" })` then
  // `refreshRunSchedule(...)`. Phase B QA flagged a concern: if
  // refreshRunSchedule were to MERGE the freshly-generated structured
  // runDays into the pre-existing race-shape array (rather than
  // replace), race-period templates would leak into structured mode
  // — the "leftover race entries in structured runDays" failure
  // mode in Test 4 of the device-QA brief.
  //
  // Structural pre-verification (read-only) showed:
  //   - scheduleStructuredWeekV2 builds a fresh array from scratch
  //   - refreshRunSchedule line 999: `saveProgram({ ...programState,
  //     runDays, runPlan })` — runDays is a top-level overwrite,
  //     not a merge
  //
  // This test locks that behaviour as a regression gate so a future
  // change to `saveProgram` or `refreshRunSchedule` that
  // accidentally introduces a merge-instead-of-replace pattern
  // fails CI before reaching device QA.

  // The structured→ direction of this contract is retired: structured is no
  // longer a mode (App1 Q25), and a stored structured plan is cleared on
  // load instead — held by "App1 Q25: a stored plan of the retired
  // structured mode loads as free running" above.
  //
  // Its test used to sit here as `it.skip`, kept "to preserve the
  // merge-vs-replace intent doc". That reason does not survive reading: the
  // intent doc is the comment above this one, which the surviving inverse
  // test below shares — 110 lines of unrunnable body preserved nothing, and
  // carried two template-id Sets that nothing else referenced. Deleted, with
  // the reason kept where the reason lives.
  //
  // Note what the surviving direction does NOT check, deliberately: the
  // retired test asserted every written templateId came from the structured
  // pool. The inverse has no such assertion and should not — a race-prep week
  // legitimately contains easy and tempo runs, so "no structured template in
  // race runDays" would be false. Only the marker id and the runPlan mode are
  // checkable here.

  it("race_prep refresh from an earlier runDays array replaces it (inverse direction)", async () => {
    // The reverse case — a race plan over run days an earlier plan left.
    // Same replace-not-merge contract; if we ever regress to merging,
    // the earlier easy_30 entries would leak into race-period weeks.
    mockProfile = raceProfile(raceHalfAYearOut(), { weeklyRunDaysTarget: 3 });

    const structuredPeriodRunDays: ScheduledRunDay[] = [
      {
        id: "LEGACY_STRUCTURED_easy_marker",
        dayIndex: 2,
        date: localDateString(),
        weekKey: localWeekKey(),
        templateId: "easy_30",
        type: "easy",
        status: "planned",
      } as ScheduledRunDay,
    ];

    seedProgram({
      goal: "recomp",
      currentPhase: "base",
      weekNumber: 1,
      splitType: "ppl",
      workouts: [],
      updatedAt: Date.now(),
      settings: { autoProgression: true, smallPlates: false },
      weekHistory: [],
      programSchemaVersion: CURRENT_PROGRAM_SCHEMA_VERSION,
      runDays: structuredPeriodRunDays,
    } as ProgramState);

    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });
    markWrites();

    await act(async () => {
      await result.current.refreshRunSchedule({
        weekSchedule: generateSchedule(6, 3),
        weeklyRunDaysTarget: 3,
      });
    });

    const lastWrite = setDocCalls()[setDocCalls().length - 1]
      .data as ProgramState;
    const writtenRunDays = lastWrite.runDays ?? [];

    // Marker ID must not survive.
    expect(
      writtenRunDays.some((rd) => rd.id?.startsWith("LEGACY_STRUCTURED_"))
    ).toBe(false);
    // runPlan flipped to race_prep with a goal.
    expect(lastWrite.runPlan?.mode).toBe("race_prep");
    expect(lastWrite.runPlan?.raceGoal?.distance).toBe("10k");
  });
});

// ─── PR-L L5 — race-no-show no longer written client-side ────────────

describe("PR-L L5 — useProgram does NOT write race_no_show client-side", () => {
  // The client `useEffect` that used to write race_no_show after a
  // 3-day grace was deleted in L5. The server-side trigger
  // (`dailyRaceReconciliationSweep`) now owns this transition, so
  // non-React clients (Apple Watch, future native) reach the same
  // state without per-client logic.
  //
  // These tests pin the post-L5 contract: given the exact state
  // that used to trigger the client effect, NO setDoc happens from
  // the hook's render path. The previous PR-D tests asserted the
  // client write; the new tests assert its absence.

  function pastDateOffset(daysAgo: number): string {
    const d = new Date();
    d.setDate(d.getDate() - daysAgo);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  it("does NOT write race_no_show even when the 3-day grace has passed (server now owns the transition)", async () => {
    const raceDate = pastDateOffset(5); // 5 days ago — pre-L5 this would have triggered the client effect
    mockProfile = raceProfile(raceDate);
    seedProgram({
      goal: "recomp",
      currentPhase: "base",
      weekNumber: 1,
      splitType: "ppl",
      workouts: [],
      updatedAt: Date.now(),
      settings: { autoProgression: true, smallPlates: false },
      weekHistory: [],
      programSchemaVersion: CURRENT_PROGRAM_SCHEMA_VERSION,
      runDays: [
        {
          id: "race_day",
          dayIndex: new Date(raceDate + "T00:00:00").getDay(),
          date: raceDate,
          weekKey: raceDate,
          templateId: "10k_race",
          type: "race",
          status: "planned",
          completed: false,
        } as ScheduledRunDay,
      ],
      runPlan: {
        mode: "race_prep",
        raceGoal: { distance: "10k", targetDate: raceDate },
      },
    } as ProgramState);

    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });
    markWrites();
    // Wait long enough for any post-load effect to have fired.
    await new Promise((r) => setTimeout(r, 200));
    // Scan all writes — none should carry race_no_show for the
    // race-day runDay. PR-G's auto-rollover may still fire if the
    // weekKey is stale, but it won't change the race-day status.
    const wroteRaceNoShow = setDocCalls().some((c) => {
      const data = c.data as ProgramState | undefined;
      const raceRunDay = data?.runDays?.find((rd) => rd.date === raceDate);
      return raceRunDay?.status === "race_no_show";
    });
    expect(wroteRaceNoShow).toBe(false);
  });
});

describe("current-week running prescription compatibility on open", () => {
  const rows = () =>
    Array.from({ length: 7 }, (_, i) => ({
      id: `legacy-run-${i}`,
      date: localDateString(addLocalDays(parseLocalDate("2026-11-09"), i)),
      weekKey: "2026-11-09",
      dayIndex: (i + 1) % 7,
      templateId: "easy_30",
      type: "easy",
      status: "planned",
    }));
  const stored = (runPlan: object) => ({
    goal: "recomp",
    currentPhase: "base",
    weekNumber: 1,
    splitType: "ppl",
    workouts: [],
    updatedAt: Date.now(),
    settings: { autoProgression: true, smallPlates: false },
    weekHistory: [],
    programSchemaVersion: CURRENT_PROGRAM_SCHEMA_VERSION,
    liftWeekKey: "2026-11-09",
    runDays: rows(),
    runPlan,
  });
  it("prunes an already-current seven-day beginner plan without waiting for rollover", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-09T12:00:00"));
    try {
      mockProfile = raceProfile("2027-01-31", {
        runFrequency: "new",
        onboardingCompletedAt: {
          toMillis: () => new Date("2026-11-09T12:00:00").getTime(),
        },
        weekSchedule: Array.from({ length: 7 }, (_, day) => ({
          day,
          type: "run" as const,
        })),
      } as Partial<MockProfile>);
      seedProgram(
        stored({
          mode: "race_prep",
          raceGoal: mockProfile.raceGoal,
          currentWeek: 0,
          totalWeeks: 12,
        })
      );
      const { result } = mountProgram();
      await waitFor(() => expect(result.current.readiness).toBe("ready"));
      expect(
        result.current.programState?.runDays?.map((row) => row.dayIndex)
      ).toEqual([1, 3, 5]);
      expect(
        (readDoc(PROGRAM) as unknown as ProgramState).runDays
      ).toHaveLength(3);
      expect(result.current.programState?.runPlan?.totalWeeks).toBe(12);
    } finally {
      vi.useRealTimers();
    }
  });
});

// ─── PR-E — recovery phase generation + exit ────────────────────────

describe("PR-E — recovery phase emits all easy_30 templates", () => {
  // PR-D writes the phase on race completion; PR-E consumes the
  // phase when refreshRunSchedule fires (e.g. mid-recovery
  // schedule edit). Test pins: while in recovery, ALL run/both
  // slots emit `easy_30` regardless of week position.

  it("scheduleRecoveryWeekV2 emits easy_30 for every scheduled run/both slot", async () => {
    // On this week's Monday, so the refresh rebuilds the whole week: it
    // keeps the days already gone as they were (Run19), and later in the
    // week they can be all of its run days.
    const monday = parseLocalDate(localWeekKey());
    monday.setHours(12);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(monday);
    try {
      await recoveryWeekIsEasy30();
    } finally {
      vi.useRealTimers();
    }
  });

  async function recoveryWeekIsEasy30() {
    // Set up: race_prep user in recovery phase. Schedule has 4
    // run slots (Mon/Tue/Thu/Sat). recoveryEndDate is in the
    // future so refreshRunSchedule's `inRecovery` check fires.
    const future = (() => {
      const d = new Date();
      d.setDate(d.getDate() + 10);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, "0");
      const day = String(d.getDate()).padStart(2, "0");
      return `${y}-${m}-${day}`;
    })();
    mockProfile = raceProfile("2099-09-15");
    seedProgram({
      goal: "recomp",
      currentPhase: "base",
      weekNumber: 1,
      splitType: "ppl",
      workouts: [],
      updatedAt: Date.now(),
      settings: { autoProgression: true, smallPlates: false },
      weekHistory: [],
      programSchemaVersion: CURRENT_PROGRAM_SCHEMA_VERSION,
      runDays: [],
      runPlan: {
        mode: "race_prep",
        raceGoal: { distance: "10k", targetDate: "2099-09-15" },
        phase: "recovery",
        recoveryEndDate: future,
      },
    } as ProgramState);

    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });
    markWrites();

    await act(async () => {
      await result.current.refreshRunSchedule({
        weekSchedule: generateSchedule(0, 4),
        weeklyRunDaysTarget: 4,
      });
    });

    const lastWrite = setDocCalls()[setDocCalls().length - 1]
      .data as ProgramState;
    expect(lastWrite.runDays).toBeDefined();
    expect(lastWrite.runDays!.length).toBeGreaterThan(0);
    for (const rd of lastWrite.runDays!) {
      expect(rd.templateId).toBe("easy_30");
      expect(rd.type).toBe("easy");
    }
    // Phase preserved (we're still in recovery).
    expect(lastWrite.runPlan?.phase).toBe("recovery");
  }

  /* Run20 (5): a new runner's race can come in their first weeks, and the
     recovery week after it was easy 30s, 30 minutes non-stop. Both writers
     of a recovery week give it that week's run-walk. */
  describe("a new runner's recovery week", () => {
    /** `runDays`: the week's run days as stored, none by default. */
    const seedRecovery = (runDays: ScheduledRunDay[] = []) => {
      const d = new Date();
      d.setDate(d.getDate() + 10);
      const future = localDateString(d);
      // Set up a week ago: well inside the six weeks, next week too.
      mockProfile = raceProfile("2099-09-15", {
        runFrequency: "new",
        onboardingCompletedAt: {
          toMillis: () => Date.now() - 7 * 24 * 60 * 60 * 1000,
        },
      });
      seedProgram({
        goal: "recomp",
        currentPhase: "base",
        weekNumber: 1,
        splitType: "ppl",
        workouts: [],
        updatedAt: Date.now(),
        settings: { autoProgression: true, smallPlates: false },
        weekHistory: [],
        programSchemaVersion: CURRENT_PROGRAM_SCHEMA_VERSION,
        runDays,
        runPlan: {
          mode: "race_prep",
          raceGoal: { distance: "10k", targetDate: "2099-09-15" },
          phase: "recovery",
          recoveryEndDate: future,
        },
      } as ProgramState);
    };
    const expectRunWalk = () => {
      const lastWrite = setDocCalls()[setDocCalls().length - 1]
        .data as ProgramState;
      expect(lastWrite.runPlan?.phase).toBe("recovery");
      expect(lastWrite.runDays!.length).toBeGreaterThan(0);
      for (const rd of lastWrite.runDays!)
        expect(isRunWalkTemplateId(rd.templateId), rd.templateId).toBe(true);
    };

    it("when the schedule is refreshed", async () => {
      // On this week's Monday, so the refresh rebuilds the whole week: it
      // keeps the days already gone as they were (Run19), and on a Sunday
      // they are all of its run days.
      const monday = parseLocalDate(localWeekKey());
      monday.setHours(12);
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(monday);
      try {
        seedRecovery();
        const { result } = mountProgram();
        await waitFor(() => expect(result.current.loading).toBe(false), {
          timeout: 2000,
        });
        markWrites();
        await act(async () => {
          await result.current.refreshRunSchedule({
            weekSchedule: generateSchedule(0, 4),
            weeklyRunDaysTarget: 4,
          });
        });
        expectRunWalk();
      } finally {
        vi.useRealTimers();
      }
    });

    it("when the week moves on", async () => {
      // The run rollover moves the week on ("Start next week" moves only
      // the lifts, H21): last week's recovery runs, rolled on this week's
      // Monday so the week moved into plans all its runs (Run19).
      const monday = parseLocalDate(localWeekKey());
      monday.setHours(12);
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(monday);
      try {
        const lastWeek = localWeekKey(addLocalDays(monday, -7));
        seedRecovery([
          {
            id: "last_week_run",
            dayIndex: 1,
            date: lastWeek,
            weekKey: lastWeek,
            templateId: "easy_30",
            type: "easy",
            status: "planned",
            completed: false,
          } as ScheduledRunDay,
        ]);
        markWrites();
        mountProgram();
        await waitFor(
          () =>
            expect(
              setDocCalls().at(-1)?.data?.runDays?.[0]?.weekKey as
                string | undefined
            ).toBe(localWeekKey()),
          { timeout: 2000 }
        );
        expectRunWalk();
      } finally {
        vi.useRealTimers();
      }
    });
  });

  it("Lift4 (10) — advanceToNextWeek into race week makes the lifts race week, and says so", async () => {
    const targetDate = raceDateThreeWeeksOut();
    mockProfile = raceProfile(targetDate);
    seedProgram({
      goal: "recomp",
      currentPhase: "progression",
      weekNumber: 6,
      splitType: "ppl",
      workouts: [], // shouldAdvanceWeek([]) === true → advanceToNextWeek proceeds
      updatedAt: Date.now(),
      settings: { autoProgression: true, smallPlates: false },
      weekHistory: [],
      programSchemaVersion: CURRENT_PROGRAM_SCHEMA_VERSION,
      runDays: [],
      // The week before race week: the advance carries the plan on a week.
      runPlan: {
        mode: "race_prep",
        raceGoal: { distance: "10k", targetDate },
        currentWeek: 2,
        totalWeeks: 4,
      },
    } as ProgramState);

    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });
    markWrites();
    vi.mocked(toast.info).mockClear();

    await act(async () => {
      await result.current.advanceToNextWeek();
    });

    const lastWrite = setDocCalls()[setDocCalls().length - 1]
      .data as ProgramState;
    // The lifts only (H21): the run plan moves into race week on Monday.
    expect(lastWrite.runPlan?.currentWeek).toBe(2);
    expect(lastWrite.raceWeek).toBe("race");
    expect(lastWrite.currentPhase).toBe("deload");
    expect(vi.mocked(toast.info).mock.calls.map(([text]) => text)).toEqual([
      "Race week: one short session, with nothing heavy for your legs",
    ]);
  });

  /** Race week with its one session not done yet, the race `daysOut`
   *  days from today. */
  function seedRaceWeek(daysOut: number) {
    const targetDate = localDateString(addLocalDays(new Date(), daysOut));
    mockProfile = raceProfile(targetDate);
    seedProgram({
      goal: "recomp",
      currentPhase: "deload",
      raceWeek: "race",
      weekNumber: 7,
      splitType: "ppl",
      workouts: [
        { dayName: "Push", dayType: "push", completed: false, exercises: [] },
        {
          dayName: "Pull",
          dayType: "pull",
          completed: false,
          skipped: true,
          exercises: [],
        },
      ],
      updatedAt: Date.now(),
      settings: { autoProgression: true, smallPlates: false },
      weekHistory: [],
      programSchemaVersion: CURRENT_PROGRAM_SCHEMA_VERSION,
      liftWeekKey: localWeekKey(),
      runDays: [],
      runPlan: {
        mode: "race_prep",
        raceGoal: { distance: "10k", targetDate },
        currentWeek: 4,
        totalWeeks: 4,
      },
    } as ProgramState);
  }

  const raceRestSkipsSent = () =>
    sentCommands.filter((command) => command.kind === "skipWorkoutDay");

  it("Lift4 (10) — the race's rest days skip a session not done yet", async () => {
    seedRaceWeek(1);
    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });
    // Through the skip command the person's own skip uses, so the server
    // checks it like any other (the mock holds it to the server's rules).
    await waitFor(
      () =>
        expect(raceRestSkipsSent()).toEqual([
          expect.objectContaining({ dayIndex: 0, expectedWeekNumber: 7 }),
        ]),
      { timeout: 2000 }
    );
    // Once: the fake doesn't apply commands, so the re-read brings the day
    // back unskipped, and the same day isn't tried again.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 100));
    });
    expect(raceRestSkipsSent()).toHaveLength(1);
  });

  it("Lift4 (10) — three days before the race, race week's session is still there", async () => {
    seedRaceWeek(3);
    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 100));
    });
    expect(result.current.programState?.workouts[0].skipped).toBeFalsy();
    expect(raceRestSkipsSent()).toEqual([]);
  });

  // The week was laid on its Monday, and a session has been missed since.
  it("the week before race week is laid again on the day it is opened", async () => {
    const monday = addLocalDays(parseLocalDate(localWeekKey()), 7);
    // The Wednesday of race week: a 10K's three light days start this Sunday.
    const targetDate = localDateString(addLocalDays(monday, 2));
    const light =
      localDateString() >= localDateString(addLocalDays(monday, -1));
    mockProfile = raceProfile(targetDate);
    seedProgram({
      goal: "recomp",
      currentPhase: "deload",
      raceWeek: "taper",
      weekNumber: 6,
      splitType: "full_body",
      workouts: [
        {
          dayName: "Legs",
          dayType: "legs",
          completed: false,
          exercises: [
            {
              exerciseId: "deadlift",
              name: "Deadlift",
              sets: 2,
              reps: 5,
              // As laid for the other side of that Sunday.
              ...(light
                ? { weight: 100 }
                : { weight: 50, preDeloadWeight: 100 }),
            },
          ],
        },
      ],
      updatedAt: Date.now(),
      settings: { autoProgression: true, smallPlates: false },
      weekHistory: [],
      programSchemaVersion: CURRENT_PROGRAM_SCHEMA_VERSION,
      liftWeekKey: localWeekKey(),
      runDays: [],
      runPlan: {
        mode: "race_prep",
        raceGoal: { distance: "10k", targetDate },
        currentWeek: 2,
        totalWeeks: 4,
        emptyRunWeekKey: localWeekKey(),
      },
    } as unknown as ProgramState);
    const { result } = mountProgram();
    const deadlift = () =>
      result.current.programState?.workouts[0].exercises[0].weight;
    // The first plan it shows is already light, and it is stored so.
    await waitFor(() => expect(deadlift()).toBeDefined());
    expect(deadlift()).toBe(light ? 50 : 100);
    await waitFor(
      () =>
        expect(
          (readDoc(PROGRAM) as unknown as ProgramState).workouts[0].exercises[0]
            .weight
        ).toBe(light ? 50 : 100),
      { timeout: 2000 }
    );
  });

  it("Lift4 (10) — advanceToNextWeek into a build week trims the legs on a yes at race setup", async () => {
    const targetDate = localDateString(addLocalDays(new Date(), 70));
    mockProfile = { ...raceProfile(targetDate), raceLegTrim: true };
    const squat = {
      instanceId: "squat-1",
      exerciseId: "squat",
      name: "Squat",
      movementCategory: "knee_dominant",
      sets: 3,
      reps: 5,
      weight: 100,
      progressionType: "linear",
    };
    const bench = {
      ...squat,
      instanceId: "bench-1",
      exerciseId: "bench-press",
      name: "Bench Press",
      movementCategory: "horizontal_push",
      weight: 80,
    };
    seedProgram({
      goal: "recomp",
      currentPhase: "progression",
      weekNumber: 6,
      splitType: "full_body",
      workouts: [
        {
          dayName: "Full body",
          dayType: "full_body",
          completed: true,
          exercises: [squat, bench],
        },
      ],
      updatedAt: Date.now(),
      settings: { autoProgression: true, smallPlates: false },
      weekHistory: [],
      programSchemaVersion: CURRENT_PROGRAM_SCHEMA_VERSION,
      runDays: [],
      // Base week 5 of 16: the advance carries the plan into build week 6.
      runPlan: {
        mode: "race_prep",
        raceGoal: { distance: "10k", targetDate },
        currentWeek: 5,
        totalWeeks: 16,
      },
    } as unknown as ProgramState);

    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });
    markWrites();

    await act(async () => {
      await result.current.advanceToNextWeek();
    });

    const lastWrite = setDocCalls()[setDocCalls().length - 1]
      .data as ProgramState;
    // The lifts only (H21): the run plan moves into week 6 on Monday.
    expect(lastWrite.runPlan?.currentWeek).toBe(5);
    expect(lastWrite.raceWeek).toBe("build");
    const lifts = lastWrite.workouts[0].exercises;
    expect(lifts.map((ex) => [ex.exerciseId, ex.sets])).toEqual([
      ["squat", 2],
      ["bench-press", 3],
    ]);
  });

  it("RUN-H1 — advanceToNextWeek mid-recovery keeps the phase and the week's recovery runs", async () => {
    // A manual advance mid-recovery must not regenerate a race plan — that
    // path drops phase/recoveryEndDate via makeRunPlanRecord and emits
    // race-training runDays. Pre-fix the regen branch wiped recovery. Since
    // H21 it moves the lifts only, and the recovery week's runs stay; the
    // run rollover's recovery week is pinned in weekRollover.test.ts.
    const thisWeek = localWeekKey();
    const recoveryRun = {
      id: `runday_${thisWeek}_1_easy_30`,
      dayIndex: 1,
      date: thisWeek,
      weekKey: thisWeek,
      templateId: "easy_30",
      type: "easy",
      status: "planned",
      completed: false,
    } as ScheduledRunDay;
    const future = (() => {
      const d = new Date();
      d.setDate(d.getDate() + 10);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, "0");
      const day = String(d.getDate()).padStart(2, "0");
      return `${y}-${m}-${day}`;
    })();
    mockProfile = raceProfile("2099-09-15");
    seedProgram({
      goal: "recomp",
      currentPhase: "base",
      weekNumber: 1,
      splitType: "ppl",
      workouts: [], // shouldAdvanceWeek([]) === true → advanceToNextWeek proceeds
      updatedAt: Date.now(),
      settings: { autoProgression: true, smallPlates: false },
      weekHistory: [],
      programSchemaVersion: CURRENT_PROGRAM_SCHEMA_VERSION,
      runDays: [recoveryRun],
      runPlan: {
        mode: "race_prep",
        raceGoal: { distance: "10k", targetDate: "2099-09-15" },
        phase: "recovery",
        recoveryEndDate: future,
      },
    } as ProgramState);

    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });
    markWrites();

    await act(async () => {
      await result.current.advanceToNextWeek();
    });

    const lastWrite = setDocCalls()[setDocCalls().length - 1]
      .data as ProgramState;
    // A manual advance anchors to NEXT week, so it BUYS a week rather than
    // borrowing the rest of this one. The rollover fires on
    // `anchor < localWeekKey()`, so the old current-week stamp was already
    // stale by the next Sunday: advancing on a Wednesday triggered the
    // automatic rollover four days later, on top of the advance the user
    // just asked for. For anyone who habitually finishes early that
    // compressed periodization — deloads every ~2 calendar weeks instead of
    // every 4th programme week.
    expect(lastWrite.liftWeekKey! > localWeekKey()).toBe(true);

    // Recovery preserved across the week advance, with its week's runs.
    expect(lastWrite.runPlan?.phase).toBe("recovery");
    expect(lastWrite.runPlan?.recoveryEndDate).toBe(future);
    expect(lastWrite.runDays?.map((rd) => [rd.id, rd.templateId])).toEqual([
      [recoveryRun.id, "easy_30"],
    ]);
  });

  // PR-L L5: the recovery-exit `useEffect` that used to clear phase
  // after `recoveryEndDate + 7d` was deleted. Server-side
  // `dailyRaceReconciliationSweep` now owns that clear. The previous
  // two PR-E tests (asserting the client write happened past grace
  // AND was suppressed within grace) are replaced by a single test
  // that pins the post-L5 contract: no client write fires from
  // recovery state, regardless of how stale `recoveryEndDate` is.

  it("PR-L L5 — useProgram does NOT clear recovery phase client-side past the 7-day grace", async () => {
    // 8 days past recoveryEndDate. Pre-L5 the client effect would
    // fire and clear phase + recoveryEndDate. Post-L5 the client is
    // a pure reader; the server (`dailyRaceReconciliationSweep`)
    // owns the clear.
    const eightDaysAgo = (() => {
      const d = new Date();
      d.setDate(d.getDate() - 8);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, "0");
      const day = String(d.getDate()).padStart(2, "0");
      return `${y}-${m}-${day}`;
    })();
    mockProfile = raceProfile("2099-09-15");
    seedProgram({
      goal: "recomp",
      currentPhase: "base",
      weekNumber: 1,
      splitType: "ppl",
      workouts: [],
      updatedAt: Date.now(),
      settings: { autoProgression: true, smallPlates: false },
      weekHistory: [],
      programSchemaVersion: CURRENT_PROGRAM_SCHEMA_VERSION,
      runDays: [],
      runPlan: {
        mode: "race_prep",
        raceGoal: { distance: "10k", targetDate: "2099-09-15" },
        phase: "recovery",
        recoveryEndDate: eightDaysAgo,
      },
    } as ProgramState);

    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });
    markWrites();
    await new Promise((r) => setTimeout(r, 200));
    // No writes from the deleted recovery-exit effect. Scan all
    // captured writes — none should clear the phase. (PR-G's
    // auto-rollover may still fire and rewrite runDays, but it
    // doesn't touch runPlan.phase.)
    const clearedPhase = setDocCalls().some((c) => {
      const data = c.data as ProgramState | undefined;
      return data?.runPlan !== undefined && data.runPlan.phase === undefined;
    });
    expect(clearedPhase).toBe(false);
    // Hook still surfaces the recovery state for the UI to read.
    expect(result.current.programState?.runPlan?.phase).toBe("recovery");
    expect(result.current.programState?.runPlan?.recoveryEndDate).toBe(
      eightDaysAgo
    );
  });

  // Run9 3a-ii: skipping recovery for the JUST-COMPLETED race returns the
  // user to freeform AND explicitly clears the race goal (raceGoal: null), so
  // the materialized runMode and the goal can't disagree. Pre-3a-ii this left
  // the goal stranded under freeform (the "deferred clear" from #883).
  it("Run9 3a-ii — skipRecoveryEarly for the completed race clears raceGoal (null) + runMode freeform", async () => {
    const future = (() => {
      const d = new Date();
      d.setDate(d.getDate() + 10);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, "0");
      const day = String(d.getDate()).padStart(2, "0");
      return `${y}-${m}-${day}`;
    })();
    // raceGoal on the profile === the race recovery is for (runPlan.raceGoal)
    // → resolveRecoveryExit clears it.
    mockProfile = raceProfile("2099-09-15");
    seedProgram({
      goal: "recomp",
      currentPhase: "base",
      weekNumber: 1,
      splitType: "ppl",
      workouts: [],
      updatedAt: Date.now(),
      settings: { autoProgression: true, smallPlates: false },
      weekHistory: [],
      programSchemaVersion: CURRENT_PROGRAM_SCHEMA_VERSION,
      runDays: [],
      runPlan: {
        mode: "race_prep",
        raceGoal: { distance: "10k", targetDate: "2099-09-15" },
        phase: "recovery",
        recoveryEndDate: future,
      },
    } as ProgramState);

    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });
    mockUpdateProfile.mockClear();
    markWrites();

    await act(async () => {
      await result.current.skipRecoveryEarly();
    });

    // P6: the materialization invariant is no longer this client's to keep.
    // It used to issue `Promise.all([updateProfile(patch), saveProgram(next)])`
    // — two documents, two independent writes, either able to land alone. Now
    // ONE command carries no payload at all and the reducer resolves the exit
    // from transaction-current state, writing both halves together. That
    // atomicity is asserted where it can actually be observed: against a real
    // emulator in functions/__tests__/integration/programCommands.test.js.
    //
    // What this test still owns is that the client stopped writing directly.
    expect(setDocCalls().length).toBe(0);
    expect(mockUpdateProfile).not.toHaveBeenCalled();
    const cmd = sentCommands.find((c) => c.kind === "skipRecoveryEarly");
    expect(cmd).toBeDefined();
    // No payload — the exit decision is server-derived, so anything else here
    // would be the client asserting a race outcome it does not own.
    expect(Object.keys(cmd!).sort()).toEqual(["commandId", "kind"]);
    // And that it re-reads the profile, since that half landed server-side.
    expect(mockRefreshProfile).toHaveBeenCalled();
  });
});

// ─── PR-G — auto week rollover ──────────────────────────────────────

describe("PR-G — auto-rollover on calendar-week change", () => {
  // Effect detects stale runDays (last week's weekKey) and runs
  // advanceWeek + runDays regen in a loop up to 12 iterations.
  // Batches writes into one saveProgram at the end.

  it("rolls forward when runDays weekKey is older than today's week", async () => {
    const twoWeeksAgoSunday = (() => {
      const d = new Date();
      d.setDate(d.getDate() - d.getDay() - 14); // Sunday two weeks ago
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, "0");
      const day = String(d.getDate()).padStart(2, "0");
      return `${y}-${m}-${day}`;
    })();
    // Run9: structured retired — auto-rollover (mode-agnostic) is exercised
    // via a race plan, the surviving runDays-bearing mode.
    const raceDate = raceHalfAYearOut();
    mockProfile = raceProfile(raceDate, { weeklyRunDaysTarget: 2 });
    seedProgram({
      goal: "recomp",
      currentPhase: "base",
      weekNumber: 1,
      splitType: "ppl",
      workouts: [],
      updatedAt: Date.now(),
      settings: { autoProgression: true, smallPlates: false },
      weekHistory: [],
      programSchemaVersion: CURRENT_PROGRAM_SCHEMA_VERSION,
      runDays: [
        {
          id: "stale_runday",
          dayIndex: 1,
          date: twoWeeksAgoSunday,
          weekKey: twoWeeksAgoSunday,
          templateId: "easy_30",
          type: "easy",
          status: "planned",
          completed: false,
        } as ScheduledRunDay,
      ],
      runPlan: {
        mode: "race_prep",
        raceGoal: { distance: "10k", targetDate: raceDate },
      },
    } as ProgramState);

    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });

    // Wait for the rollover effect to fire + save.
    await waitFor(
      () => {
        const lastWrite = setDocCalls()[setDocCalls().length - 1]?.data as
          ProgramState | undefined;
        // After rollover, runDays[0].weekKey should match current week
        expect(lastWrite?.runDays?.[0]?.weekKey).not.toBe(twoWeeksAgoSunday);
        // The run week is what this test is about. It deliberately does NOT
        // assert a lift-side archive: this fixture has `workouts: []`, so
        // there are no lift weeks to archive, and `advanceWeek` only archives
        // weeks that were trained. The old unconditional archive made an
        // empty-plan user look like they had lift history.
        expect(lastWrite?.runDays?.[0]?.weekKey).toBe(localWeekKey());
      },
      { timeout: 2000 }
    );
  });

  it("Lift4 (10): trims the legs rolling into a race build week on a yes", async () => {
    const lastWeek = localWeekKey(addLocalDays(new Date(), -7));
    const targetDate = localDateString(addLocalDays(new Date(), 70));
    mockProfile = {
      ...raceProfile(targetDate, { weeklyRunDaysTarget: 2 }),
      raceLegTrim: true,
    };
    const squat = {
      instanceId: "squat-1",
      exerciseId: "squat",
      name: "Squat",
      movementCategory: "knee_dominant",
      sets: 3,
      reps: 5,
      weight: 100,
      progressionType: "linear",
    };
    seedProgram({
      goal: "recomp",
      currentPhase: "progression",
      weekNumber: 6,
      splitType: "full_body",
      workouts: [
        {
          dayName: "Full body",
          dayType: "full_body",
          completed: true,
          exercises: [squat],
        },
      ],
      updatedAt: Date.now(),
      settings: { autoProgression: true, smallPlates: false },
      weekHistory: [],
      programSchemaVersion: CURRENT_PROGRAM_SCHEMA_VERSION,
      liftWeekKey: lastWeek,
      runDays: [
        {
          id: "last_week_run",
          dayIndex: 1,
          date: lastWeek,
          weekKey: lastWeek,
          templateId: "easy_30",
          type: "easy",
          status: "planned",
        } as ScheduledRunDay,
      ],
      // Base week 5 of 16, rolling into build week 6.
      runPlan: {
        mode: "race_prep",
        raceGoal: { distance: "10k", targetDate },
        currentWeek: 5,
        totalWeeks: 16,
      },
    } as unknown as ProgramState);

    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });
    await waitFor(
      () => {
        const lastWrite = setDocCalls()[setDocCalls().length - 1]?.data as
          ProgramState | undefined;
        expect(lastWrite?.runPlan?.currentWeek).toBe(6);
        expect(lastWrite?.raceWeek).toBe("build");
        expect(lastWrite?.workouts[0].exercises[0].sets).toBe(2);
      },
      { timeout: 2000 }
    );
  });

  describe("a lift anchor already at the week being rolled into", () => {
    // A Thursday-to-Sunday start anchors the lifts on the next week, so its
    // week 1 runs on to the following Sunday. The run side rolls each
    // Monday on its own dates; the lift side must not roll with it.
    const lastWeek = localWeekKey(addLocalDays(new Date(), -7));
    function hybrid(liftWeekKey: string) {
      const raceDate = raceHalfAYearOut();
      mockProfile = raceProfile(raceDate, { weeklyRunDaysTarget: 2 });
      seedProgram({
        goal: "recomp",
        currentPhase: "progression",
        weekNumber: 1,
        splitType: "full_body",
        workouts: [
          { dayName: "A", dayType: "full", exercises: [], completed: true },
          { dayName: "B", dayType: "full", exercises: [], completed: false },
        ],
        updatedAt: Date.now(),
        settings: { autoProgression: true, smallPlates: false },
        weekHistory: [],
        programSchemaVersion: CURRENT_PROGRAM_SCHEMA_VERSION,
        liftWeekKey,
        runDays: [
          {
            id: "last_week_run",
            dayIndex: 1,
            date: lastWeek,
            weekKey: lastWeek,
            templateId: "easy_30",
            type: "easy",
            status: "planned",
            completed: false,
          } as ScheduledRunDay,
        ],
        runPlan: {
          mode: "race_prep",
          raceGoal: { distance: "10k", targetDate: raceDate },
        },
      } as ProgramState);
    }
    async function rolled(): Promise<ProgramState> {
      const { result } = mountProgram();
      await waitFor(() => expect(result.current.loading).toBe(false), {
        timeout: 2000,
      });
      let write: ProgramState | undefined;
      await waitFor(
        () => {
          write = setDocCalls()[setDocCalls().length - 1]?.data as
            ProgramState | undefined;
          expect(write?.runDays?.[0]?.weekKey).toBe(localWeekKey());
        },
        { timeout: 2000 }
      );
      return write!;
    }

    it("rolls the runs and holds the lifts", async () => {
      hybrid(localWeekKey());
      const write = await rolled();
      expect(write.weekNumber).toBe(1);
      expect(write.workouts[0].completed).toBe(true);
      expect(write.workouts[1].completed).toBe(false);
      expect(write.liftWeekKey).toBe(localWeekKey());
    });

    it("rolls both when the lift anchor is behind", async () => {
      hybrid(lastWeek);
      const write = await rolled();
      expect(write.weekNumber).toBe(2);
      expect(write.workouts[0].completed).toBe(false);
    });
  });

  it("does not roll forward when runDays weekKey matches today's week", async () => {
    const thisSunday = (() => {
      const d = new Date();
      d.setDate(d.getDate() - d.getDay()); // Sunday of this week
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, "0");
      const day = String(d.getDate()).padStart(2, "0");
      return `${y}-${m}-${day}`;
    })();
    mockProfile = hybridProfile({ weeklyRunDaysTarget: 2 });
    seedProgram({
      goal: "recomp",
      currentPhase: "base",
      weekNumber: 1,
      splitType: "ppl",
      workouts: [],
      updatedAt: Date.now(),
      settings: { autoProgression: true, smallPlates: false },
      weekHistory: [],
      programSchemaVersion: CURRENT_PROGRAM_SCHEMA_VERSION,
      runDays: [
        {
          id: "current_runday",
          dayIndex: 1,
          date: thisSunday,
          weekKey: thisSunday,
          templateId: "easy_30",
          type: "easy",
          status: "planned",
          completed: false,
        } as ScheduledRunDay,
      ],
    } as ProgramState);

    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });
    markWrites();
    await new Promise((r) => setTimeout(r, 100));
    // No rollover write — current week, nothing to advance.
    expect(setDocCalls().length).toBe(0);
  });

  it("skips freeform users (no runDays to rotate)", async () => {
    mockProfile = hybridProfile({ runMode: "freeform" });
    seedProgram({
      goal: "recomp",
      currentPhase: "base",
      weekNumber: 1,
      splitType: "ppl",
      workouts: [],
      updatedAt: Date.now(),
      settings: { autoProgression: true, smallPlates: false },
      weekHistory: [],
      programSchemaVersion: CURRENT_PROGRAM_SCHEMA_VERSION,
      runDays: [],
    } as ProgramState);

    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });
    markWrites();
    await new Promise((r) => setTimeout(r, 100));
    expect(setDocCalls().length).toBe(0);
  });
});

describe("cache-first paint (cold-open latency)", () => {
  it("paints programState from the local cache without waiting on the server read", async () => {
    // Returning user: a valid doc is already in IndexedDB. Make the server
    // read hang so the only way the UI can unblock is the cache-first paint.
    const cached: ProgramState = {
      goal: "recomp",
      currentPhase: "base",
      weekNumber: 3,
      splitType: "full_body",
      workouts: [],
      updatedAt: Date.now(),
      settings: { autoProgression: true, smallPlates: false },
      weekHistory: [],
      programSchemaVersion: CURRENT_PROGRAM_SCHEMA_VERSION,
    } as ProgramState;
    seedCacheDoc(cached);
    // Server read never resolves — proves the cache paint alone flips loading.
    // Server read never answers. `deferReads` holds it open for real,
    // rather than swapping getDoc for a never-resolving stub — so the
    // cache paint is racing an actual in-flight read, which is the
    // situation being tested.
    deferReads();
    mockProfile = hybridProfile({ runMode: "freeform" });

    const { result } = mountProgram();

    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });
    expect(result.current.programState).toBeTruthy();
    expect(result.current.programState?.weekNumber).toBe(3);
  });

  it("falls through to the server read on a cache miss (no regression)", async () => {
    // First-ever load: nothing cached → getDocFromCache rejects. The server
    // read must still drive the load exactly as it did pre-cache-first.
    resetFirestore(); // no server doc either → initial-creation path
    mockProfile = hybridProfile({ runMode: "freeform" });

    const { result } = mountProgram();

    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });
    // The server path ran (initial-creation write) and produced state.
    expect(setDocCalls().length).toBeGreaterThan(0);
    expect(result.current.programState).toBeTruthy();
  });
});

// Packet 15 — completeWorkoutDay writes programme + workout atomically.
describe("packet 15 — completeWorkoutDay atomic batch", () => {
  function seedProgramWithDay(includeUnperformed = false) {
    mockProfile = { uid: "test-user-1", runMode: "freeform" };
    seedProgram({
      goal: "recomp",
      weekNumber: 1,
      currentPhase: "base",
      splitType: "ppl",
      updatedAt: Date.now(),
      settings: { autoProgression: true, smallPlates: false },
      weekHistory: [],
      programSchemaVersion: CURRENT_PROGRAM_SCHEMA_VERSION,
      workouts: [
        {
          dayName: "Push",
          dayType: "upper",
          completed: false,
          skipped: false,
          exercises: [
            {
              exerciseId: "bench",
              name: "Bench",
              movementCategory: "chest",
              sets: 3,
              reps: 5,
              weight: 100,
            },
            ...(includeUnperformed
              ? [
                  {
                    exerciseId: "curl",
                    name: "Curl",
                    movementCategory: "arms",
                    sets: 3,
                    reps: 10,
                    weight: 20,
                  },
                ]
              : []),
          ],
        },
      ],
    } as unknown as ProgramState);
  }
  const session = (completionId: string) => ({
    completionId,
    completionCommandId: completionId,
    durationMinutes: 30,
    setLogs: [[{ weight: 100, reps: 5, completed: true }]],
  });

  it("saves the session's original prescription while progression advances its next target", async () => {
    seedProgramWithDay();
    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false));
    const original = structuredClone(
      result.current.programState!.workouts[0].exercises
    );
    await act(async () => {
      await result.current.completeWorkoutDay(0, {
        ...session("prescription"),
        prescription: { exercises: original, progressionBaseline: original },
        setLogs: [
          Array.from({ length: 3 }, () => ({
            weight: 100,
            reps: 5,
            completed: true,
          })),
        ],
      });
    });
    const saved = readDoc("users/test-user-1/workouts/programme-prescription")!;
    expect((saved.exercises as any[])[0].sets).toHaveLength(3);
    expect((saved.exercises as any[])[0].sets[0]).toMatchObject({
      weightKg: 100,
      plannedWeightKg: 100,
      plannedReps: 5,
    });
    expect(
      result.current.programState!.workouts[0].exercises[0].weight
    ).toBeGreaterThan(100);
  });

  it("returns an observable failed receipt for an offline rejection", async () => {
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    try {
      seedProgramWithDay();
      const { result } = mountProgram();
      await waitFor(() => expect(result.current.loading).toBe(false));
      failNextFirestore("commit");
      await act(async () => {
        const receipt = await result.current.completeWorkoutDay(
          0,
          session("offline-rejected")
        );
        expect(receipt.syncStatus).toBe("queued");
        online.mockReturnValue(true);
        const { flushQueue } = await import("@/lib/offlineQueue");
        await flushQueue({} as Parameters<typeof flushQueue>[0], "test-user-1");
        await expect(receipt.sync).resolves.toBe("failed");
      });
      await waitFor(() =>
        expect(result.current.programState?.workouts[0].completed).toBe(false)
      );
    } finally {
      online.mockRestore();
    }
  });

  it("saves without a composer and shares only performed exercises on demand", async () => {
    const { compose } = await import("@/lib/shareComposer");
    const { postActivity } = await import("@/lib/socialApi");
    vi.mocked(compose).mockResolvedValueOnce({
      visibility: "followers",
      caption: "",
    });
    seedProgramWithDay(true);
    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false));
    await act(async () => {
      const receipt = await result.current.completeWorkoutDay(0, {
        ...session("partial-count"),
        setLogs: [[{ weight: 100, reps: 5, completed: true }], []],
      });
      expect(compose).not.toHaveBeenCalled();
      expect(postActivity).not.toHaveBeenCalled();
      await receipt.share.post();
    });
    expect(compose).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        meta: expect.arrayContaining(["1 exercise"]),
      })
    );
    expect(postActivity).toHaveBeenCalledWith(
      expect.objectContaining({
        exerciseCount: 1,
        totalVolume: 500,
        exercises: [expect.objectContaining({ name: "Bench" })],
        muscleGroups: ["chest"],
      })
    );
  });

  it("commits ONE batch writing the programme doc + a deterministic workout id", async () => {
    seedProgramWithDay();
    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });

    await act(async () => {
      await result.current.completeWorkoutDay(0, session("cid-1"));
    });

    expect(batchCommits()).toHaveLength(1);
    const ids = batchCommits()[0].map((s) => s.ref.__id);
    // Programme doc (PROGRAM_DOC = "current") + deterministic workout id.
    expect(ids).toContain("current");
    expect(ids).toContain("programme-cid-1");
    // Local programme state flipped the day to completed only after commit.
    expect(result.current.programState?.workouts[0].completed).toBe(true);
  });

  it("Lift3: the workout doc is dated by when the session STARTED, not by Finish", async () => {
    seedProgramWithDay();
    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });

    // Started 36 hours ago — a session that crossed midnight (or a resumed
    // draft) belongs to the day it began.
    const startedAt = Date.now() - 36 * 3600 * 1000;
    await act(async () => {
      await result.current.completeWorkoutDay(0, {
        ...session("cid-start"),
        startedAt,
      });
    });
    const workout = batchCommits()[0].find(
      (w) => w.ref.__id === "programme-cid-start"
    )!;
    expect(workout.data.date).toBe(localDateString(new Date(startedAt)));
    expect(workout.data.date).not.toBe(localDateString());
  });

  it("keeps the notes typed during the session on the workout doc", async () => {
    // These were written to the resume draft and dropped on Finish, so they
    // survived closing a session and were lost by completing one — and the
    // draft is deleted the moment the workout commits, which made Finish the
    // last point at which they existed anywhere.
    seedProgramWithDay(true);
    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });

    await act(async () => {
      await result.current.completeWorkoutDay(0, {
        ...session("cid-notes"),
        setLogs: [[{ weight: 100, reps: 5, completed: true }], []],
        exerciseNotes: { 0: "Level 8, 6.0 incline" },
      });
    });

    const workout = batchCommits()[0].find(
      (w) => w.ref.__id === "programme-cid-notes"
    )!;
    const exercises = workout.data.exercises as Array<Record<string, unknown>>;
    expect(exercises[0].notes).toBe("Level 8, 6.0 incline");
    // Keyed by exercise INDEX: a note on the first exercise must not land on
    // the second, which is the failure mode an off-by-one here would produce.
    expect(exercises[1]).not.toHaveProperty("notes");
  });

  it("omits an empty or whitespace-only note rather than storing one", async () => {
    // An empty string reads as "there is a note" to every consumer that
    // checks for presence, and would render an empty italic row in history.
    seedProgramWithDay();
    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });

    await act(async () => {
      await result.current.completeWorkoutDay(0, {
        ...session("cid-blank"),
        exerciseNotes: { 0: "   " },
      });
    });

    const workout = batchCommits()[0].find(
      (w) => w.ref.__id === "programme-cid-blank"
    )!;
    const exercises = workout.data.exercises as Array<Record<string, unknown>>;
    expect(exercises[0]).not.toHaveProperty("notes");
  });

  it("a session with no notes writes no notes field", async () => {
    // The overwhelming majority of sessions, and every pre-existing one.
    seedProgramWithDay();
    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });

    await act(async () => {
      await result.current.completeWorkoutDay(0, session("cid-nonotes"));
    });

    const workout = batchCommits()[0].find(
      (w) => w.ref.__id === "programme-cid-nonotes"
    )!;
    const exercises = workout.data.exercises as Array<Record<string, unknown>>;
    expect(exercises[0]).not.toHaveProperty("notes");
  });

  it("a rejected commit throws and does NOT mark the day completed locally", async () => {
    seedProgramWithDay();
    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });

    failNextFirestore("commit");
    vi.mocked(toast.error).mockClear();
    await expect(
      result.current.completeWorkoutDay(0, session("cid-2"))
      // The fake generates the message from the injected code, so match
      // that rather than the old stub's bespoke string. What the test
      // pins is unchanged: the rejection propagates to the caller.
    ).rejects.toThrow(/permission-denied/);
    // No split state: the day is still not completed in local state.
    expect(result.current.programState?.workouts[0].completed).toBe(false);
    // The workout screen says it couldn't save. The writer saying so too
    // put two of the same message on screen.
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("persists sessionVariant on the PRIVATE workout doc — easier_today saves truthfully (PROGRAM-ADAPT-01)", async () => {
    seedProgramWithDay();
    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });

    await act(async () => {
      await result.current.completeWorkoutDay(0, {
        ...session("cid-easier"),
        sessionVariant: "easier_today",
        // Reduced execution: only 2 of the 3 prescribed sets performed.
        setLogs: [
          [
            { weight: 85, reps: 5, completed: true },
            { weight: 85, reps: 5, completed: true },
          ],
        ],
      });
    });

    const workoutWrite = batchCommits()
      .flat()
      .find((s) => s.ref.__id === "programme-cid-easier");
    expect(workoutWrite).toBeTruthy();
    const doc = workoutWrite!.data as {
      sessionVariant?: string;
      exercises: { sets: { weightKg: number }[] }[];
    };
    // The variant lands on the private record…
    expect(doc.sessionVariant).toBe("easier_today");
    // …and only the sets ACTUALLY performed are saved (2, at the
    // reduced load), never the planned prescription.
    expect(doc.exercises[0].sets).toHaveLength(2);
    expect(doc.exercises[0].sets.every((s) => s.weightKg === 85)).toBe(true);
    // The STORED prescription is untouched by completion (sets/weight
    // unchanged — an easier session never rewrites the plan).
    const ex = result.current.programState?.workouts[0].exercises[0];
    expect(ex?.sets).toBe(3);
    expect(ex?.weight).toBe(100);
  });

  it("a retry with the same completionId targets the same workout doc (idempotent)", async () => {
    seedProgramWithDay();
    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });

    await act(async () => {
      await result.current.completeWorkoutDay(0, session("cid-3"));
      await result.current.completeWorkoutDay(0, session("cid-3"));
    });
    const workoutIds = batchCommits()
      .flat()
      .map((s) => s.ref.__id)
      .filter((id) => typeof id === "string" && id.startsWith("programme-"));
    // Both retries used the SAME deterministic id — no Date.now() duplicate.
    expect(new Set(workoutIds)).toEqual(new Set(["programme-cid-3"]));
  });
});

// ─── PROGRAM-SESSION-ORDER-01 — setNextWorkout cursor override ───────

describe("PROGRAM-SESSION-ORDER-01 — setNextWorkout writer contract", () => {
  const day = (
    name: string,
    flags: Partial<{ completed: boolean; skipped: boolean }> = {}
  ) =>
    ({
      dayName: name,
      exercises: [],
      completed: false,
      skipped: false,
      ...flags,
    }) as unknown as ProgramState["workouts"][number];

  function seedLiftState(extra: Partial<ProgramState> = {}) {
    mockProfile = hybridProfile();
    seedProgram({
      goal: "recomp",
      currentPhase: "base",
      weekNumber: 1,
      splitType: "ppl",
      workouts: [day("Push", { completed: true }), day("Pull"), day("Legs")],
      updatedAt: Date.now(),
      settings: { autoProgression: true, smallPlates: false },
      weekHistory: [],
      programSchemaVersion: CURRENT_PROGRAM_SCHEMA_VERSION,
      runDays: [],
      runPlan: { mode: "freeform" },
      ...extra,
    } as ProgramState);
  }

  async function mount() {
    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });
    markWrites();
    return result;
  }

  it("sets the override via a setNextWorkout COMMAND (P6)", async () => {
    seedLiftState();
    sentCommands.length = 0;
    const result = await mount();
    await act(async () => {
      await result.current.setNextWorkout(2);
    });
    const sent = sentCommands.find((c) => c.kind === "setNextWorkout");
    expect(sent).toBeDefined();
    expect(sent?.dayIndex).toBe(2);
    // Asserting the COMMAND, not the resulting state: on success the hook
    // refetches the authoritative document, and the mocked sender never
    // applied anything to it — so the post-command state is the seed, which is
    // correct here and says nothing. The optimistic-then-refetch behaviour is
    // covered in `useProgramCommandBoundary.test.ts`, which can hold the send
    // open and observe it.
  });

  it("ignores terminal and out-of-range selections (no command sent)", async () => {
    seedLiftState();
    const result = await mount();
    await act(async () => {
      await result.current.setNextWorkout(0); // completed day
      await result.current.setNextWorkout(9); // out of range
      await result.current.setNextWorkout(1.5); // malformed
    });
    expect(setDocCalls().length).toBe(0);
    expect(sentCommands.filter((c) => c.kind === "setNextWorkout")).toEqual([]);
  });

  it("null resets via a clearNextWorkout COMMAND, dropping the field", async () => {
    // P6: this used to assert the persisted document. The writer no longer
    // writes one — it sends a command, and the reset needed its own kind
    // because `setNextWorkout`'s dayIndex is part of the day precondition and
    // cannot express "no day". What must still hold is that the field is
    // REMOVED rather than left holding a stale value.
    seedLiftState({ nextWorkoutOverride: 2 });
    sentCommands.length = 0;
    const result = await mount();
    await act(async () => {
      await result.current.setNextWorkout(null);
    });
    expect(sentCommands.map((c) => c.kind)).toContain("clearNextWorkout");
    // The command carries no dayIndex — that is the whole reason it exists
    // rather than a nullable `setNextWorkout`.
    const clear = sentCommands.find((c) => c.kind === "clearNextWorkout");
    expect("dayIndex" in (clear ?? {})).toBe(false);
  });

  it("null with no active override is a no-op (no command sent)", async () => {
    seedLiftState();
    const result = await mount();
    await act(async () => {
      await result.current.setNextWorkout(null);
    });
    expect(setDocCalls().length).toBe(0);
    expect(sentCommands.filter((c) => c.kind === "clearNextWorkout")).toEqual(
      []
    );
  });
});

describe("RUN-RACE-GUARD-01 — race identity is immutable in the writers", () => {
  function seedRaceDay() {
    // From the clock, not a literal: "2027-01-01" went into the past under
    // unit-future's +90 days on 2026-10-06, the load dropped the past race
    // day, and the guard under test was never reached.
    const targetDate = raceDateThreeWeeksOut();
    mockProfile = raceProfile(targetDate);
    seedProgram({
      goal: "recomp",
      currentPhase: "base",
      weekNumber: 1,
      splitType: "ppl",
      workouts: [],
      updatedAt: Date.now(),
      settings: { autoProgression: true, smallPlates: false },
      weekHistory: [],
      programSchemaVersion: CURRENT_PROGRAM_SCHEMA_VERSION,
      // A valid V2 race run day so the load preserves it (no regen).
      runDays: [
        {
          id: "race_day_1",
          dayIndex: 3,
          date: targetDate,
          weekKey: localWeekKey(parseLocalDate(targetDate)),
          templateId: "10k_race",
          type: "race",
          status: "planned",
        } as ScheduledRunDay,
      ],
      runPlan: { mode: "race_prep", raceGoal: { distance: "10k", targetDate } },
    } as ProgramState);
  }

  it("overrideRunDay refuses to swap a scheduled race (no command sent)", async () => {
    seedRaceDay();
    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });
    markWrites(); // capture only writes after this point

    let returned: unknown;
    await act(async () => {
      returned = await result.current.overrideRunDay("race_day_1", "easy_30");
    });

    // The refusal is that no COMMAND goes out. Asserting `setDocCalls` alone
    // proved nothing: `overrideRunDay` stopped writing documents when it
    // moved behind the programme command boundary (ADR-0011), so "no write"
    // was true whether or not the guard fired — deleting the guard entirely
    // left both tests in this block green. Same shape as the `moveRunDay`
    // refusal tests CLAUDE.md already records.
    expect(
      sentCommands.find((c) => c.kind === "overrideRunDay")
    ).toBeUndefined();
    expect(returned).toBe(false);
    expect(setDocCalls().length).toBe(0);
  });

  it("markManualComplete refuses a scheduled race (no command sent)", async () => {
    seedRaceDay();
    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });
    markWrites();
    vi.mocked(toast.error).mockClear();

    let outcome: unknown;
    await act(async () => {
      outcome = await result.current.markManualComplete("race_day_1");
    });

    // Reported and said, so the run finish screen cannot announce "Scheduled
    // run marked complete" over the refusal, as it did when this returned
    // nothing.
    expect(outcome).toEqual({
      status: "declined",
      reason: "A race is complete once you log it as a run.",
    });
    expect(vi.mocked(toast.error).mock.calls.map(([text]) => text)).toEqual([
      "Couldn’t mark that complete. A race is complete once you log it as a run.",
    ]);
    // As above: the command channel is what carries the write now.
    expect(
      sentCommands.find((c) => c.kind === "setManualRunCompletion")
    ).toBeUndefined();
    expect(setDocCalls().length).toBe(0);
  });
});

/* A realign that cannot run used to come back as "healthy, 0 weeks", and
   Home, the Run tab and the adjust sheet each announced it as a realigned
   plan ("Plan realigned to today — 0 weeks to your 10K"). It now comes back
   as a refusal, said once by the writer, and nothing is saved. */
describe("realignRacePlan reports a refusal instead of a 0-week plan", () => {
  function seedRacePlan(targetDate: string) {
    seedProgram({
      goal: "recomp",
      currentPhase: "base",
      weekNumber: 1,
      splitType: "ppl",
      workouts: [],
      updatedAt: Date.now(),
      settings: { autoProgression: true, smallPlates: false },
      weekHistory: [],
      programSchemaVersion: CURRENT_PROGRAM_SCHEMA_VERSION,
      runDays: [],
      runPlan: {
        mode: "race_prep",
        raceGoal: { distance: "10k", targetDate },
      },
    } as unknown as ProgramState);
  }

  async function realign(): Promise<unknown> {
    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });
    markWrites();
    vi.mocked(toast.error).mockClear();
    let outcome: unknown;
    await act(async () => {
      outcome = await result.current.realignRacePlan();
    });
    return outcome;
  }

  it("a race whose date has passed is not realigned", async () => {
    const yesterday = localDateString(addLocalDays(new Date(), -1));
    mockProfile = raceProfile(yesterday);
    seedRacePlan(yesterday);

    expect(await realign()).toEqual({
      status: "declined",
      reason: "Your race date has passed.",
    });
    expect(vi.mocked(toast.error).mock.calls.map(([text]) => text)).toEqual([
      "Couldn’t realign your plan. Your race date has passed.",
    ]);
    expect(setDocCalls().length).toBe(0);
  });

  it("a plan with no race is not realigned", async () => {
    mockProfile = hybridProfile();
    seedRacePlan(localDateString(addLocalDays(new Date(), 70)));

    expect(await realign()).toEqual({
      status: "declined",
      reason: "There’s no race on your plan.",
    });
    expect(vi.mocked(toast.error).mock.calls.map(([text]) => text)).toEqual([
      "Couldn’t realign your plan. There’s no race on your plan.",
    ]);
    expect(setDocCalls().length).toBe(0);
  });
});

// ─── SESSION-RESTORE-01 — a skip is a reversible decision ────────────

describe("SESSION-RESTORE-01 — restore writers reverse a skip", () => {
  function stateWith(
    runDays: ScheduledRunDay[],
    workouts: any[] = []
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
      programSchemaVersion: CURRENT_PROGRAM_SCHEMA_VERSION,
      runDays,
    } as ProgramState;
  }

  // Anchor to today's week so the auto-rollover effect doesn't
  // regenerate runDays (which would wipe the hard-coded id).
  function skippedRunDay(status: "skipped" | "race_no_show"): ScheduledRunDay {
    return {
      id: "runday_restore_1",
      dayIndex: new Date().getDay(),
      date: localDateString(addLocalDays(new Date(), 0)),
      weekKey: localWeekKey(),
      templateId: "easy_30",
      type: "easy",
      completed: false,
      status,
    } as ScheduledRunDay;
  }

  it("restoreRunDay: skipped → planned, completed:false, no manual-completion key", async () => {
    mockProfile = raceProfile("2099-09-15");
    seedProgram(stateWith([skippedRunDay("skipped")]));
    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });
    markWrites();

    await act(async () => {
      await result.current.restoreRunDay("runday_restore_1");
    });

    // Through the command boundary: no direct write, one addressed command.
    expect(setDocCalls().length).toBe(0);
    const cmd = sentCommands.find((c) => c.kind === "transitionRunDay");
    expect(cmd).toBeDefined();
    expect(cmd?.runDayId).toBe("runday_restore_1");
    expect(cmd?.to).toBe("planned");
    // Restore is a pure status reversal — the command carries no
    // completion intent, and the reducer's own `completed: false` mirror is
    // pinned server-side in programCommands.test.js.
    expect(cmd).not.toHaveProperty("completed");
    // Nothing else was sent — a restore must not also mark the slot done.
    expect(sentCommands.map((c) => c.kind)).toEqual(["transitionRunDay"]);
  });

  it("restoreRunDay: race_no_show → planned", async () => {
    mockProfile = raceProfile("2099-09-15");
    seedProgram(stateWith([skippedRunDay("race_no_show")]));
    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });
    markWrites();

    await act(async () => {
      await result.current.restoreRunDay("runday_restore_1");
    });

    expect(setDocCalls().length).toBe(0);
    const cmd = sentCommands.find((c) => c.kind === "transitionRunDay");
    expect(cmd?.runDayId).toBe("runday_restore_1");
    expect(cmd?.to).toBe("planned");
  });

  it("restoreRunDay: refuses a completed slot (terminal → no command sent)", async () => {
    mockProfile = raceProfile("2099-09-15");
    seedProgram(
      stateWith([
        {
          id: "runday_restore_1",
          dayIndex: new Date().getDay(),
          date: localDateString(addLocalDays(new Date(), 0)),
          weekKey: localWeekKey(),
          templateId: "easy_30",
          type: "easy",
          completed: true,
          status: "completed_exact",
        } as ScheduledRunDay,
      ])
    );
    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });
    markWrites();

    await act(async () => {
      await result.current.restoreRunDay("runday_restore_1");
    });

    expect(setDocCalls().length).toBe(0);
    expect(sentCommands.filter((c) => c.kind === "transitionRunDay")).toEqual(
      []
    );
  });

  it("restoreWorkoutDay: clears `skipped` on a non-completed lift day", async () => {
    mockProfile = hybridProfile();
    seedProgram(
      stateWith(
        [],
        [
          {
            dayName: "Push",
            dayType: "lift",
            exercises: [],
            completed: false,
            skipped: true,
          },
        ]
      )
    );
    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });
    markWrites();

    await act(async () => {
      await result.current.restoreWorkoutDay(0);
    });

    // Through the boundary now (P6), paired with skipWorkoutDay so the set
    // and the reset share one write path. The command carries only the day
    // precondition — WHAT to restore is the day's own `skipped` flag, which
    // the reducer reads from its copy; the clearing itself is pinned
    // server-side in programCommands.test.js.
    expect(setDocCalls().length).toBe(0);
    const cmd = sentCommands.find((c) => c.kind === "restoreWorkoutDay");
    expect(cmd).toBeDefined();
    expect(cmd?.dayIndex).toBe(0);
    expect(cmd?.expectedWeekNumber).toBe(1);
    expect(typeof cmd?.expectedDaySignature).toBe("string");
  });

  it("restoreWorkoutDay: refuses a completed lift day (no command sent)", async () => {
    mockProfile = hybridProfile();
    seedProgram(
      stateWith(
        [],
        [
          {
            dayName: "Push",
            dayType: "lift",
            exercises: [],
            completed: true,
            skipped: false,
          },
        ]
      )
    );
    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });
    markWrites();

    await act(async () => {
      await result.current.restoreWorkoutDay(0);
    });

    expect(setDocCalls().length).toBe(0);
    expect(sentCommands.filter((c) => c.kind === "restoreWorkoutDay")).toEqual(
      []
    );
  });
});

// ─── RUN-RESCHEDULE-01 — move the plan, not the goalposts ────────────

describe("RUN-RESCHEDULE-01 — moveRunDay", () => {
  function stateWith(runDays: ScheduledRunDay[]): ProgramState {
    return {
      goal: "recomp",
      currentPhase: "base",
      weekNumber: 1,
      splitType: "ppl",
      workouts: [],
      updatedAt: Date.now(),
      settings: { autoProgression: true, smallPlates: false },
      weekHistory: [],
      programSchemaVersion: CURRENT_PROGRAM_SCHEMA_VERSION,
      runDays,
    } as ProgramState;
  }

  const today = new Date().getDay();
  const target = (today + 3) % 7; // guaranteed different day, same week

  function plannedToday(
    overrides: Partial<ScheduledRunDay> = {}
  ): ScheduledRunDay {
    return {
      id: "runday_move_1",
      dayIndex: today,
      date: localDateString(addLocalDays(new Date(), 0)),
      weekKey: localWeekKey(),
      templateId: "easy_30",
      type: "easy",
      completed: false,
      status: "planned",
      ...overrides,
    } as ScheduledRunDay;
  }

  async function run(
    runDays: ScheduledRunDay[],
    call: (api: any) => Promise<void>
  ) {
    // Keep a seeded race in its actual race week so load does not replace it.
    // Other scenarios need a future goal without building decades of runs.
    const raceDate = runDays.find((day) => day.type === "race")?.date;
    mockProfile = raceProfile(raceDate ?? raceHalfAYearOut());
    seedProgram(stateWith(runDays));
    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });
    markWrites();
    await act(async () => {
      await call(result.current);
    });
  }

  it("moves date + dayIndex and stamps movedFromDate; preserves id/template/status", async () => {
    await run([plannedToday()], (api) =>
      api.moveRunDay("runday_move_1", target)
    );
    // P6: through the boundary. The command names the run and the day and
    // NOTHING else — the date, both move markers and the clash flag are
    // re-derived server-side from the run's own week anchor, so a client
    // cannot place a run outside its week. Where the run lands is pinned in
    // programCommands.test.js and the two copies agree by
    // runReschedule.cross.test.ts; what this owns is that the client stopped
    // writing the document and stopped asserting the destination.
    expect(setDocCalls().length).toBe(0);
    const cmd = sentCommands.find((c) => c.kind === "moveRunDay");
    expect(cmd).toBeDefined();
    expect(Object.keys(cmd!).sort()).toEqual([
      "commandId",
      "kind",
      "runDayId",
      "targetDayIndex",
      "timeZone",
    ]);
    expect(cmd?.runDayId).toBe("runday_move_1");
    expect(cmd?.targetDayIndex).toBe(target);
    // The server reads "today" in the device's zone, not the profile's.
    expect(cmd?.timeZone).toBe(
      Intl.DateTimeFormat().resolvedOptions().timeZone
    );
  });

  /* The three refusals now assert NO COMMAND as well as no write. Checking
     only `setDocCalls()` would pass trivially post-migration — this writer no
     longer writes documents at all — so each of these would have kept its
     green tick while sending the refused move to the server. The reducer
     refuses them too (programCommands.test.js), but a client that fires a
     doomed command has still lost its guard. */
  it("refuses to move a race slot (immovable identity)", async () => {
    await run(
      [plannedToday({ type: "race", templateId: "10k_race" })],
      (api) => {
        expect(api.programState.runDays).toContainEqual(
          expect.objectContaining({
            id: "runday_move_1",
            type: "race",
            templateId: "10k_race",
            status: "planned",
            completed: false,
          })
        );
        return api.moveRunDay("runday_move_1", target);
      }
    );
    expect(setDocCalls().length).toBe(0);
    expect(sentCommands.filter((c) => c.kind === "moveRunDay")).toEqual([]);
  });

  it("refuses to move a skipped (non-editable) slot", async () => {
    await run([plannedToday({ status: "skipped" })], (api) =>
      api.moveRunDay("runday_move_1", target)
    );
    expect(setDocCalls().length).toBe(0);
    expect(sentCommands.filter((c) => c.kind === "moveRunDay")).toEqual([]);
  });

  describe("onto a day with a run on it (D4)", () => {
    const week = localWeekKey();
    // The week's Monday, so its Wednesday and Friday are both to come.
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date(`${week}T12:00:00`));
    });
    afterEach(() => {
      vi.useRealTimers();
    });
    const on = (day: number, over: Partial<ScheduledRunDay> = {}) =>
      plannedToday({
        dayIndex: day,
        date: dateForDayOfWeek(week, day),
        ...over,
      });

    it("names the run it swaps with, never doubling a day", async () => {
      await run([on(3), on(5, { id: "other" })], (api) =>
        api.moveRunDay("runday_move_1", 5)
      );
      expect(sentCommands.find((c) => c.kind === "moveRunDay")).toMatchObject({
        runDayId: "runday_move_1",
        targetDayIndex: 5,
        swapWithId: "other",
      });
    });

    it("refuses a run already done there", async () => {
      await run(
        [
          on(3),
          on(5, { id: "other", completed: true, status: "completed_exact" }),
        ],
        (api) => api.moveRunDay("runday_move_1", 5)
      );
      expect(sentCommands.filter((c) => c.kind === "moveRunDay")).toEqual([]);
    });
  });

  it("sends the reviewed precondition without a client-authored run patch", async () => {
    await run(
      [plannedToday({ dayIndex: 1, date: localWeekKey() })],
      async (api) => {
        const days = api.programState.runDays;
        const expected = {
          sourceSignature: runMoveSourceSignature(days[0]),
          todayKey: localDateString(new Date()),
          completionEvidence: runMoveCompletionEvidence(days, []),
        };
        await api.moveRunDay("runday_move_1", 0, expected);
        expect(sentCommands.find((c) => c.kind === "moveRunDay")).toMatchObject(
          { runDayId: "runday_move_1", targetDayIndex: 0, expected }
        );
      }
    );
    expect(setDocCalls().length).toBe(0);
  });

  it("says the day changed when a review outlives the day it was opened on", async () => {
    let outcome: unknown;
    await run([plannedToday()], async (api) => {
      const days = api.programState.runDays;
      outcome = await api.moveRunDay("runday_move_1", target, {
        sourceSignature: runMoveSourceSignature(days[0]),
        todayKey: "2000-01-01",
        completionEvidence: "[]",
      });
    });
    expect(sentCommands.filter((c) => c.kind === "moveRunDay")).toEqual([]);
    expect(outcome).toEqual({
      status: "declined",
      reason: "The day changed while this was open. Review the latest week.",
    });
  });

  it("rejects a stale reviewed source before sending any command", async () => {
    await run([plannedToday()], (api) =>
      api.moveRunDay("runday_move_1", target, {
        sourceSignature: "old prescription",
        todayKey: localDateString(new Date()),
        completionEvidence: "[]",
      })
    );
    expect(sentCommands.filter((c) => c.kind === "moveRunDay")).toEqual([]);
  });

  it("reads active-run storage at invocation, not a stale sheet snapshot", async () => {
    const storage = await import("@/lib/runResumeStorage");
    const active = vi.spyOn(storage, "readStoredRunSummary").mockReturnValue({
      config: { planMetadata: { scheduledRunId: "runday_move_1" } },
    } as never);
    try {
      await run([plannedToday()], (api) =>
        api.moveRunDay("runday_move_1", target)
      );
      expect(active).toHaveBeenCalledWith("test-user-1");
      expect(sentCommands.filter((c) => c.kind === "moveRunDay")).toEqual([]);
    } finally {
      active.mockRestore();
    }
  });

  it.each([
    ["finished", "Save or discard your last run before moving this one."],
    ["paused", "Finish or discard the active run before moving it."],
  ])("says what holds the move while its run is %s", async (phase, words) => {
    vi.mocked(toast.error).mockClear();
    const storage = await import("@/lib/runResumeStorage");
    const stored = vi.spyOn(storage, "readStoredRunSummary").mockReturnValue({
      phase,
      config: { planMetadata: { scheduledRunId: "runday_move_1" } },
    } as never);
    try {
      await run([plannedToday()], (api) =>
        api.moveRunDay("runday_move_1", target)
      );
      expect(vi.mocked(toast.error).mock.calls.map(([text]) => text)).toEqual([
        `${words} Refreshing.`,
      ]);
      expect(sentCommands.filter((c) => c.kind === "moveRunDay")).toEqual([]);
    } finally {
      stored.mockRestore();
    }
  });
});

/* ─── D1 · the lift week rolls over on the calendar ─────────────────────
   The defect these pin: the auto-rollover keyed on `runDays[0].weekKey` and
   returned early for freeform users, so a pure lifter had no automatic
   rollover at all. Their only other path was a manual button gated on EVERY
   day being completed-or-skipped — so missing one Friday and never tapping
   "skip" froze the programme on week N permanently. No deload, no adjustment
   rule, no mesocycle rotation, forever.

   Deliberately driven through the real hook rather than `advanceWeek`
   directly: `advanceWeek` was never broken. The bug was that nothing called
   it, which is exactly the class of failure ADR-0008 exists for
   ("reachability over prose"). A unit test of the engine passes on the
   broken build. ── */
describe("auto week-rollover for a freeform lifter (D1)", () => {
  /** A lifter: no run mode, no runDays, one incomplete day — the state that
   *  used to freeze forever. */
  function frozenLifter(liftWeekKey: string | undefined): ProgramState {
    return {
      goal: "recomp",
      currentPhase: "progression",
      weekNumber: 3,
      splitType: "upper_lower",
      updatedAt: 0,
      programSchemaVersion: CURRENT_PROGRAM_SCHEMA_VERSION,
      ...(liftWeekKey ? { liftWeekKey } : {}),
      workouts: [
        {
          dayName: "Upper",
          dayType: "push",
          completed: true,
          exercises: [],
        },
        // Never completed, never skipped — the whole point.
        {
          dayName: "Lower",
          dayType: "legs",
          completed: false,
          exercises: [],
        },
      ],
    } as unknown as ProgramState;
  }

  const lifterProfile = (): MockProfile => ({
    uid: "test-user-1",
    weekSchedule: generateSchedule(4, 0),
    weekScheduleVersion: 1,
    weeklyWorkoutsTarget: 4,
    weeklyRunDaysTarget: 0,
    primaryGoal: "hypertrophy",
    // No runMode at all — the modal pure lifter.
  });

  /** Three calendar weeks behind. */
  const staleKey = () =>
    localWeekKey(addLocalDays(parseLocalDate(localWeekKey()), -21));

  it("advances a stale lifter even with a day left incomplete", async () => {
    mockProfile = lifterProfile();
    resetFirestore();
    seedProgram(frozenLifter(staleKey()));
    vi.mocked(toast.success).mockClear();

    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });

    await waitFor(
      () => {
        const writes = setDocCalls();
        const last = writes[writes.length - 1]?.data as ProgramState;
        expect(last?.liftWeekKey).toBe(localWeekKey());
      },
      { timeout: 2000 }
    );

    const last = setDocCalls()[setDocCalls().length - 1].data as ProgramState;
    // Three weeks stale → three CALENDAR rollovers, and the anchor above
    // confirms all three ran. The BLOCK moves once: only the first of those
    // weeks had a completed session (`advanceWeek` clears the flags for each
    // new week), so 3 → 4 and then it holds.
    //
    // That is the point of the test as named — an incomplete day does not
    // BLOCK the rollover — and it is the fix for a returning lifter landing
    // on the top of the volume ramp. See ADR-0002: lifts are split-ordered,
    // not calendar-pinned.
    expect(last.weekNumber).toBe(4);
    // …and the week that WAS trained is archived rather than silently dropped.
    expect(last.weekHistory?.length).toBe(1);
    // Lift4: the session it didn't reach opens the week it comes back to.
    // The two empty weeks after it had nothing to move.
    expect(last.workouts.map((d) => d.dayName)).toEqual(["Lower", "Upper"]);
    // …and the change of week says nothing. It said "Week advanced — 3
    // weeks" here while the plan moved one. Settled past the save's own
    // continuation, which is where it spoke.
    await new Promise((r) => setTimeout(r, 50));
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("does nothing when the anchor is already the current week", async () => {
    mockProfile = lifterProfile();
    resetFirestore();
    seedProgram(frozenLifter(localWeekKey()));

    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });
    markWrites();
    await new Promise((r) => setTimeout(r, 50));

    // Anchored on a positive first (loading flipped above), then asserting no
    // FURTHER writes — a bare "expect nothing" would be satisfied at t=0.
    expect(setDocCalls().filter((_, i) => i >= writeMark).length).toBe(0);
  });

  it("catches a lifter twenty weeks behind up in two writes", async () => {
    // MAX_ROLLOVER_WEEKS caps one pass, not the catch-up: the effect runs
    // again on the plan it saved and moves the rest.
    mockProfile = lifterProfile();
    resetFirestore();
    const twentyBack = localWeekKey(
      addLocalDays(parseLocalDate(localWeekKey()), -140)
    );
    seedProgram(frozenLifter(twentyBack));

    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });
    await waitFor(
      () => {
        const writes = setDocCalls();
        const last = writes[writes.length - 1]?.data as ProgramState;
        expect(last?.liftWeekKey).toBe(localWeekKey());
      },
      { timeout: 4000 }
    );

    const moves = setDocCalls()
      .map((w) => (w.data as ProgramState).liftWeekKey)
      .filter((key) => key !== twentyBack);
    expect(moves).toEqual([
      localWeekKey(addLocalDays(parseLocalDate(twentyBack), 12 * 7)),
      localWeekKey(),
    ]);
  });

  it("does nothing for a pre-D1 doc with no anchor (migration seeds it first)", async () => {
    // Absent must never read as "stale since the epoch" — that would roll a
    // returning user forward by the whole iteration cap on first open.
    mockProfile = lifterProfile();
    resetFirestore();
    seedProgram(frozenLifter(undefined));

    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });

    const writes = setDocCalls();
    const last = writes[writes.length - 1]?.data as ProgramState | undefined;
    // The migration seeds today; the rollover then finds nothing to do.
    expect(last?.weekNumber ?? 3).toBe(3);
  });
});

/* ─── Lift4 · the week waits for a finish ───────────────────────────────
   A finish lands only on the week it was started in: `commitWorkoutCompletion`
   checks the week number and the day before it ticks the day and applies the
   session's progression. The rollover used to run regardless, so a session
   finished offline on Sunday and synced on Monday saved its workout while its
   day stayed undone in the archived week and its progression was dropped.
   A session left open across the change of week lost the same way. ── */
describe("the week rollover waits for a finish (Lift4)", () => {
  const lastWeek = () =>
    localWeekKey(addLocalDays(parseLocalDate(localWeekKey()), -7));

  const lifterProfile = (): MockProfile => ({
    uid: "test-user-1",
    weekSchedule: generateSchedule(2, 0),
    weekScheduleVersion: 1,
    weeklyWorkoutsTarget: 2,
    weeklyRunDaysTarget: 0,
    primaryGoal: "hypertrophy",
  });

  /** Last week's plan: Upper done, Lower still to do. Lower carries an
   *  exercise with an instance id, so a finish can name the day. */
  function lastWeeksPlan(): ProgramState {
    return {
      goal: "recomp",
      currentPhase: "progression",
      weekNumber: 3,
      splitType: "upper_lower",
      updatedAt: 0,
      programSchemaVersion: CURRENT_PROGRAM_SCHEMA_VERSION,
      liftWeekKey: lastWeek(),
      workouts: [
        { dayName: "Upper", dayType: "push", completed: true, exercises: [] },
        {
          dayName: "Lower",
          dayType: "legs",
          completed: false,
          exercises: [
            {
              instanceId: "lower-squat",
              exerciseId: "barbell-squat",
              name: "Barbell Squat",
              sets: 3,
              reps: 5,
              weight: 100,
              progressionType: "linear",
            },
          ],
        },
      ],
    } as unknown as ProgramState;
  }

  const rolled = () =>
    setDocCalls().some(
      (w) => (w.data as ProgramState)?.liftWeekKey === localWeekKey()
    );

  it("rolls only after a finish queued offline has landed on its own week", async () => {
    mockProfile = lifterProfile();
    resetFirestore();
    const plan = lastWeeksPlan();
    seedProgram(plan);
    const {
      flushQueue,
      hasPendingProgrammeCompletion,
      queueWorkoutCompletion,
    } = await import("@/lib/offlineQueue");
    const { workoutCompletionDayIdentity } =
      await import("@/lib/workoutCompletion");
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    try {
      // Sunday's Lower session, finished with no connection.
      void queueWorkoutCompletion(
        {} as Parameters<typeof queueWorkoutCompletion>[0],
        "test-user-1",
        "programme-sunday",
        { date: lastWeek(), completionId: "sunday", exercises: [] },
        {
          weekNumber: 3,
          dayIndex: 1,
          dayIdentity: workoutCompletionDayIdentity(plan.workouts[1])!,
        }
      );
      expect(hasPendingProgrammeCompletion("test-user-1")).toBe(true);

      const { result } = mountProgram();
      await waitFor(() => expect(result.current.loading).toBe(false), {
        timeout: 2000,
      });
      await new Promise((r) => setTimeout(r, 100));
      // Loaded, a week stale, and still last week's: the finish is waiting.
      expect(result.current.programState?.liftWeekKey).toBe(lastWeek());
      expect(rolled()).toBe(false);

      online.mockReturnValue(true);
      await act(async () => {
        await flushQueue({} as Parameters<typeof flushQueue>[0], "test-user-1");
      });

      await waitFor(() => expect(rolled()).toBe(true), { timeout: 2000 });
      const last = setDocCalls()[setDocCalls().length - 1].data as ProgramState;
      // The archived week is the one the session belonged to, with its day
      // ticked by the finish rather than left undone.
      const archived = last.weekHistory?.[last.weekHistory.length - 1];
      expect(archived?.weekNumber).toBe(3);
      expect(archived?.workouts[1]).toMatchObject({
        completed: true,
        completedWorkoutId: "programme-sunday",
      });
      expect(
        readDoc("users/test-user-1/workouts/programme-sunday")
      ).toBeTruthy();
    } finally {
      online.mockRestore();
    }
  });

  it("rolls only once an open session closes", async () => {
    mockProfile = lifterProfile();
    resetFirestore();
    seedProgram(lastWeeksPlan());
    const { openLiftSession } = await import("../openLiftSession");
    const close = openLiftSession();
    try {
      const { result } = mountProgram();
      await waitFor(() => expect(result.current.loading).toBe(false), {
        timeout: 2000,
      });
      await new Promise((r) => setTimeout(r, 100));
      expect(result.current.programState?.liftWeekKey).toBe(lastWeek());
      expect(rolled()).toBe(false);

      act(() => close());
      await waitFor(() => expect(rolled()).toBe(true), { timeout: 2000 });
    } finally {
      close();
    }
  });

  it("does not wait on a finish whose sync failed", async () => {
    // A failed entry waits on the person's retry. The week must not freeze
    // behind it, the defect D1 fixed.
    mockProfile = lifterProfile();
    resetFirestore();
    seedProgram(lastWeeksPlan());
    localStorage.setItem(
      "tropos_offline_queue",
      JSON.stringify([
        {
          id: "failed-finish",
          uid: "test-user-1",
          collectionPath: "users/test-user-1/workouts",
          docId: "programme-failed",
          data: {},
          timestamp: Date.now(),
          durable: true,
          workoutCompletion: {
            programme: { weekNumber: 3, dayIndex: 1, dayIdentity: "x" },
          },
          failed: true,
        },
      ])
    );

    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });
    await waitFor(() => expect(rolled()).toBe(true), { timeout: 2000 });
  });

  it("holds the race-plan rollover the same way", async () => {
    const stale = lastWeek();
    const raceDate = raceHalfAYearOut();
    mockProfile = raceProfile(raceDate, { weeklyRunDaysTarget: 2 });
    resetFirestore();
    seedProgram({
      goal: "recomp",
      currentPhase: "base",
      weekNumber: 1,
      splitType: "ppl",
      workouts: [],
      updatedAt: Date.now(),
      settings: { autoProgression: true, smallPlates: false },
      weekHistory: [],
      programSchemaVersion: CURRENT_PROGRAM_SCHEMA_VERSION,
      runDays: [
        {
          id: "stale_runday",
          dayIndex: 1,
          date: stale,
          weekKey: stale,
          templateId: "easy_30",
          type: "easy",
          status: "planned",
          completed: false,
        } as ScheduledRunDay,
      ],
      runPlan: {
        mode: "race_prep",
        raceGoal: { distance: "10k", targetDate: raceDate },
      },
    } as ProgramState);
    const { openLiftSession } = await import("../openLiftSession");
    const close = openLiftSession();
    const runWeekRolled = () =>
      setDocCalls().some(
        (w) =>
          (w.data as ProgramState)?.runDays?.[0]?.weekKey === localWeekKey()
      );
    try {
      const { result } = mountProgram();
      await waitFor(() => expect(result.current.loading).toBe(false), {
        timeout: 2000,
      });
      await new Promise((r) => setTimeout(r, 100));
      expect(result.current.programState?.runDays?.[0]?.weekKey).toBe(stale);
      expect(runWeekRolled()).toBe(false);

      act(() => close());
      await waitFor(() => expect(runWeekRolled()).toBe(true), {
        timeout: 2000,
      });
    } finally {
      close();
    }
  });

  /** A run started late last Sunday and still on this phone, unsaved: it
   *  ran past midnight, or waits on its summary. */
  function storeLastSundaysRun(): void {
    const sunday = addLocalDays(parseLocalDate(localWeekKey()), -1);
    sunday.setHours(23, 30, 0, 0);
    writeStoredRun("test-user-1", {
      v: RUN_RESUME_SCHEMA_VERSION,
      config: { activityType: "easy" } as StoredRun["config"],
      startedAt: sunday.getTime(),
      accumulatedSeconds: 1800,
      isRunning: true,
      points: [],
      lastWriteAt: Date.now(),
      phase: "active",
    });
  }

  it("rolls only once last week's run on this phone is saved", async () => {
    // Saved, the run counts for the week it started in. Rolled first, that
    // week was weighed without it.
    mockProfile = lifterProfile();
    resetFirestore();
    seedProgram(lastWeeksPlan());
    storeLastSundaysRun();

    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });
    await new Promise((r) => setTimeout(r, 100));
    expect(rolled()).toBe(false);

    act(() => clearStoredRun("test-user-1"));
    await waitFor(() => expect(rolled()).toBe(true), { timeout: 2000 });
  });

  it("rolls only once a lift from last week, still on this phone, is finished", async () => {
    // The app was closed partway through Lower on Sunday night. Its draft is
    // kept for the plan's week, so rolled first, Lower was not offered
    // again and its sets were lost.
    mockProfile = lifterProfile();
    resetFirestore();
    const plan = lastWeeksPlan();
    seedProgram(plan);
    const { programmeDraftIdentity, sessionDayContext } =
      await import("../sessionDay");
    const { listWorkoutDrafts } = await import("@/hooks/useWorkoutDraft");
    const { resumableLift } = await import("@/lib/sessionsInFlight");
    const context = sessionDayContext(plan, mockProfile as never);
    const identity = programmeDraftIdentity(
      plan.workouts[1],
      1,
      plan.weekNumber,
      "full",
      context
    );
    localStorage.setItem(
      `tropos_workout_draft:v2:test-user-1:${encodeURIComponent(identity)}`,
      JSON.stringify({
        dayIndex: 1,
        dayName: "Lower",
        setLogs: [
          [
            { reps: 5, weight: 100, completed: true, type: "working" },
            { reps: 5, weight: 100, completed: false, type: "working" },
            { reps: 5, weight: 100, completed: false, type: "working" },
          ],
        ],
        exerciseNotes: {},
        elapsedSeconds: 900,
        currentExIndex: 0,
        savedAt: Date.now() - 60 * 60 * 1000,
        identity,
        completionId: "lower-draft",
        completionCommandId: "lower-draft",
      })
    );

    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });
    await new Promise((r) => setTimeout(r, 100));
    expect(rolled()).toBe(false);
    // Home still offers Lower to resume.
    expect(
      resumableLift(
        listWorkoutDrafts("test-user-1"),
        result.current.programState,
        context
      )
    ).toMatchObject({ dayIndex: 1, sets: 1 });

    // Resumed and finished (or ended with nothing kept): the draft goes
    // with the session, and the week rolls.
    const { openLiftSession } = await import("../openLiftSession");
    const close = openLiftSession();
    for (const key of Object.keys(localStorage))
      if (key.startsWith("tropos_workout_draft:")) localStorage.removeItem(key);
    act(() => close());
    await waitFor(() => expect(rolled()).toBe(true), { timeout: 2000 });
  });

  it("weighs a race plan's week on the runs read after last week's run is saved", async () => {
    // The recent runs are read once a day. The one taken while the run was
    // still on the phone does not have it, so the rollover reads them again.
    const stale = lastWeek();
    const raceDate = raceHalfAYearOut();
    mockProfile = raceProfile(raceDate, { weeklyRunDaysTarget: 2 });
    resetFirestore();
    seedProgram({
      goal: "recomp",
      currentPhase: "base",
      weekNumber: 1,
      splitType: "ppl",
      workouts: [],
      updatedAt: Date.now(),
      settings: { autoProgression: true, smallPlates: false },
      weekHistory: [],
      programSchemaVersion: CURRENT_PROGRAM_SCHEMA_VERSION,
      runDays: [
        {
          id: "stale_runday",
          dayIndex: 1,
          date: stale,
          weekKey: stale,
          templateId: "easy_30",
          type: "easy",
          status: "planned",
          completed: false,
        } as ScheduledRunDay,
      ],
      runPlan: {
        mode: "race_prep",
        raceGoal: { distance: "10k", targetDate: raceDate },
      },
    } as ProgramState);
    storeLastSundaysRun();
    const runWeekRolled = () =>
      setDocCalls().some(
        (w) =>
          (w.data as ProgramState)?.runDays?.[0]?.weekKey === localWeekKey()
      );
    const runReads = () => readsAt("users/test-user-1/runs").length;

    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });
    await waitFor(() => expect(runReads()).toBeGreaterThan(0), {
      timeout: 2000,
    });
    await new Promise((r) => setTimeout(r, 100));
    expect(runWeekRolled()).toBe(false);
    const readsWhileOnPhone = runReads();

    act(() => clearStoredRun("test-user-1"));
    await waitFor(() => expect(runWeekRolled()).toBe(true), {
      timeout: 2000,
    });
    expect(runReads()).toBeGreaterThan(readsWhileOnPhone);
  });
});

/* ─── D2 · the per-set evidence reaches Firestore ───────────────────────
   The unit tests above prove the projection is correct in isolation. This
   proves the whole write path carries it, which is the thing that was broken:
   every hop existed and worked, and the data still died at
   `toCompletionSetLogs` one function before the batch commit.

   None of this is backfillable — every workout document ever written has
   three fields per set, and `applyProgression` overwrites the prescription
   immediately after each session — so the value of this change is entirely in
   the clock it starts. Nothing reads these fields yet, by design. ── */
describe("per-set evidence survives the save (D2)", () => {
  it("writes set type, RPE and the planned pair onto the workout doc", async () => {
    mockProfile = hybridProfile({ runMode: "freeform" });
    resetFirestore();

    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });
    markWrites();

    await act(async () => {
      await result.current.completeWorkoutDay(0, {
        completionId: "abcdefgh",
        completionCommandId: "abcdefghabcdefgh",
        durationMinutes: 45,
        // Fed through the REAL capture boundary rather than hand-built.
        // A hand-built payload skips `toCompletionSetLogs` — which is where
        // the evidence was being destroyed — so the assertions below would
        // pass against the broken build. (They did, on the first attempt;
        // the mutation check is what caught it.) The warm-up row is here to
        // prove the filter that must NOT change still fires.
        setLogs: toCompletionSetLogs([
          [
            { weight: 40, reps: 5, completed: true, type: "warmup", rpe: 4 },
            { weight: 100, reps: 8, completed: true, type: "working", rpe: 8 },
            { weight: 60, reps: 12, completed: true, type: "dropset" },
          ],
        ]),
      });
    });

    const workoutWrite = batchCommits()
      .flat()
      .find((w) => w.ref.path.includes("/workouts/"));

    expect(workoutWrite).toBeDefined();
    const ex = (
      workoutWrite!.data!.exercises as Array<{
        sets: Array<Record<string, unknown>>;
        plannedSetCount?: number;
      }>
    )[0];

    expect(ex.sets[0]).toMatchObject({
      reps: 8,
      weightKg: 100,
      type: "working",
      rpe: 8,
    });
    // The prescription the set was executed against — destroyed by
    // applyProgression a moment later, so unrecoverable from any later read.
    expect(ex.sets[0].plannedReps).toBeTypeOf("number");
    expect(ex.sets[0].plannedWeightKg).toBeTypeOf("number");
    // A drop set is PERSISTED (it is real work) even though D3 bars it from
    // driving progression.
    expect(ex.sets[1]).toMatchObject({ type: "dropset", weightKg: 60 });
    // Planned-vs-completed set count, recorded additively.
    expect(ex.plannedSetCount).toBeTypeOf("number");

    // Session-level provenance, so a consumer can tell whose RPE this is.
    expect(workoutWrite!.data!.rpeProvenance).toMatchObject({
      shownByDefault: expect.any(Boolean),
    });
  });
});

function mountProgram() {
  seedFirestore({ "users/test-user-1": mockProfile ?? {} });
  return renderHook(() => useProgram());
}

// ─── #2422 — the programme mirrors writes it did not make ─────────────

describe("#2422 — programState mirrors server writes this client did not make", () => {
  function seedCurrentWeekRace() {
    const targetDate = localDateString(addLocalDays(new Date(), 70));
    mockProfile = raceProfile(targetDate);
    const thisWeek = localWeekKey();
    seedProgram({
      goal: "recomp",
      currentPhase: "base",
      weekNumber: 1,
      splitType: "ppl",
      workouts: [],
      updatedAt: Date.now(),
      programSchemaVersion: CURRENT_PROGRAM_SCHEMA_VERSION,
      runDays: [
        {
          id: "runday_a",
          dayIndex: 2,
          templateId: "tempo_40",
          type: "tempo",
          completed: false,
          status: "planned",
          date: localDateString(addLocalDays(parseLocalDate(thisWeek), 2)),
          weekKey: thisWeek,
        },
      ],
      runPlan: {
        mode: "race_prep",
        raceGoal: { distance: "10k", targetDate },
        totalWeeks: 12,
        currentWeek: 2,
      },
    } as ProgramState);
  }

  // The defect, before the mirror: `useProgram` read the document once with
  // getDoc, and that read was the base every action committed against. A
  // server trigger, the app's own rollover, or a second device moving the
  // document left this client stale for as long as the user stayed put —
  // and the next overlapping action failed the precondition with "Your
  // programme changed while you were editing." Pinned here as the two
  // halves that matter: the hook SEES the write, and the action that used
  // to be refused now commits.
  it("an out-of-band change reaches programState, and the next action commits against it", async () => {
    seedCurrentWeekRace();
    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });
    expect(result.current.programState?.runDays?.[0]?.id).toBe("runday_a");

    // Another writer lands. Nothing on this client asked for it.
    const seen = readDoc(PROGRAM) as unknown as ProgramState;
    seedFirestore({
      [PROGRAM]: {
        ...seen,
        runDays: [{ ...(seen.runDays ?? [])[0], id: "runday_b" }],
        updatedAt: Date.now() + 1,
      } as unknown as Record<string, unknown>,
    });
    await flushSnapshots();

    await waitFor(() =>
      expect(result.current.programState?.runDays?.[0]?.id).toBe("runday_b")
    );

    let caught: unknown;
    await act(async () => {
      await result.current.realignRacePlan().catch((e) => {
        caught = e;
      });
    });
    expect(caught).toBeUndefined();
    const lastSave = setDocCalls()[setDocCalls().length - 1]
      ?.data as ProgramState;
    expect(lastSave.runDays?.length ?? 0).toBeGreaterThan(0);
  });

  // The mirror is a mirror: a snapshot this client has not yet had
  // acknowledged, or one served from the local cache, is not a base to
  // build on. The loader owns the cache-first paint; a pending local write
  // is the writer's own to settle.
  it("ignores cache-served and pending-write snapshots", async () => {
    seedCurrentWeekRace();
    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });

    const seen = readDoc(PROGRAM) as unknown as ProgramState;
    setSnapshotMetadata(PROGRAM, { fromCache: true });
    seedFirestore({
      [PROGRAM]: {
        ...seen,
        runDays: [{ ...(seen.runDays ?? [])[0], id: "runday_cache_only" }],
      } as unknown as Record<string, unknown>,
    });
    await flushSnapshots();
    expect(result.current.programState?.runDays?.[0]?.id).toBe("runday_a");

    setSnapshotMetadata(PROGRAM, { fromCache: false, hasPendingWrites: true });
    await flushSnapshots();
    expect(result.current.programState?.runDays?.[0]?.id).toBe("runday_a");

    // Acknowledged: now it lands.
    setSnapshotMetadata(PROGRAM, { fromCache: false, hasPendingWrites: false });
    await flushSnapshots();
    await waitFor(() =>
      expect(result.current.programState?.runDays?.[0]?.id).toBe(
        "runday_cache_only"
      )
    );
  });

  // The invariant the mirror must keep, stated directly: what it puts in
  // `programState` is byte-for-byte what the store holds. Every writer
  // commits with `programState` as its `base`, and `mergeChangedFields`
  // refuses when a key it changes differs between base and store. The
  // store legitimately carries shapes normalisation would "repair" — a
  // workout day with no `skipped` field is what the rollover writes — so a
  // normalising mirror set base ≠ store on `workouts`, and the next
  // rollover conflicted, refetched, re-normalised, and conflicted again
  // (442 times in useProgramLayoffWiring before this was raw). The four
  // rollover tests there hold the consequence; this holds the cause.
  it("mirrors the store byte-for-byte, because writers commit against it as their base", async () => {
    seedCurrentWeekRace();
    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });

    const seen = readDoc(PROGRAM) as unknown as ProgramState;
    seedFirestore({
      [PROGRAM]: {
        ...seen,
        workouts: [
          {
            dayName: "Mirrored day",
            dayType: "full_body",
            completed: false,
            exercises: [],
          },
        ],
        updatedAt: Date.now() + 1,
      } as unknown as Record<string, unknown>,
    });
    await flushSnapshots();
    await waitFor(() =>
      expect(result.current.programState?.workouts?.[0]?.dayName).toBe(
        "Mirrored day"
      )
    );

    const held = result.current.programState!;
    expect(sameStoredValue(held, readDoc(PROGRAM))).toBe(true);
    // The default a normaliser would add, and the store does not have.
    expect("skipped" in (held.workouts[0] as object)).toBe(false);
  });
});

// ─── refetch must hold the same invariant the mirror does ─────────────

describe("refetchProgramState keeps programState byte-equal to the store", () => {
  // The invariant every writer depends on — `programState` is byte-for-byte
  // what the store holds — is held by the loader (it COMMITS the normalised
  // form) and by the mirror (it sets the snapshot raw). A refetch that
  // normalises breaks it: `normalizeProgramState` adds `skipped: false` to a
  // workout day the store does not carry, so the next write that changes
  // `workouts` finds base ≠ store on that key and is refused. Every command
  // path refetches, so this is one skipped day away from a refused
  // regenerate — or from the rollover conflict loop the mirror's test
  // describes, since the rollover's refusal handler refetches too.
  it("a workouts-changing write after a refetch is not refused", async () => {
    mockProfile = hybridProfile();
    seedProgram({
      goal: "recomp",
      currentPhase: "base",
      weekNumber: 1,
      splitType: "ppl",
      workouts: [],
      updatedAt: Date.now(),
      settings: { autoProgression: true, smallPlates: false },
      weekHistory: [],
      programSchemaVersion: CURRENT_PROGRAM_SCHEMA_VERSION,
      runDays: [],
    } as ProgramState);
    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });

    // A store shape normalisation would "repair": a workout day with no
    // `skipped` field, which is what the rollover writes. Lands out of band,
    // so the mirror carries it raw and the invariant holds…
    const seen = readDoc(PROGRAM) as unknown as ProgramState;
    seedFirestore({
      [PROGRAM]: {
        ...seen,
        workouts: [
          {
            dayName: "Raw day",
            dayType: "full_body",
            completed: false,
            exercises: [],
          },
        ],
        updatedAt: Date.now() + 1,
      } as unknown as Record<string, unknown>,
    });
    await flushSnapshots();
    await waitFor(() =>
      expect(result.current.programState?.workouts?.[0]?.dayName).toBe(
        "Raw day"
      )
    );

    // …until a refetch. Every applied command ends in one; skipping the
    // day is the smallest command that touches this fixture.
    await act(async () => {
      await result.current.skipWorkoutDay(0);
    });
    expect(
      sentCommands.find((c) => c.kind === "skipWorkoutDay"),
      "the skip must reach the boundary, or nothing refetched"
    ).toBeDefined();
    expect(sameStoredValue(result.current.programState, readDoc(PROGRAM))).toBe(
      true
    );

    // The write that changes `workouts` must commit, not be refused.
    let caught: unknown;
    await act(async () => {
      await result.current.regenerateProgram().catch((e) => {
        caught = e;
      });
    });
    expect(caught).toBeUndefined();
  });
});

describe("#2422 — an action computed before another write landed still commits", () => {
  function seedCurrentWeekRace() {
    const targetDate = localDateString(addLocalDays(new Date(), 70));
    mockProfile = raceProfile(targetDate);
    const thisWeek = localWeekKey();
    seedProgram({
      goal: "recomp",
      currentPhase: "base",
      weekNumber: 1,
      splitType: "ppl",
      workouts: [],
      updatedAt: Date.now(),
      programSchemaVersion: CURRENT_PROGRAM_SCHEMA_VERSION,
      runDays: [
        {
          id: "runday_a",
          dayIndex: 2,
          templateId: "tempo_40",
          type: "tempo",
          completed: false,
          status: "planned",
          date: localDateString(addLocalDays(parseLocalDate(thisWeek), 2)),
          weekKey: thisWeek,
        },
      ],
      runPlan: {
        mode: "race_prep",
        raceGoal: { distance: "10k", targetDate },
        totalWeeks: 12,
        currentWeek: 2,
      },
    } as ProgramState);
  }

  // The rollover race, modelled at the point it bites. The mirror keeps
  // `programState` current, but a user action is a closure over the state
  // it was rendered with: tap Realign while the rollover's transaction is
  // still in flight and the action's proposal was computed from the
  // pre-rollover base. A plain proposal then commits against a store that
  // moved under it on the very keys it changes, and `mergeChangedFields`
  // refuses with "Your programme changed while you were editing." They
  // were not editing.
  //
  // Held here by capturing the writer BEFORE the other write lands and
  // calling it after. Two things must be true: the action is not refused,
  // and it was computed against the LIVE document — `runPlan.currentWeek`
  // is carried through the realign, so the committed value is the
  // rollover's 3, not the stale closure's 2.
  it("a realign captured before a rollover landed commits, computed against the live document", async () => {
    seedCurrentWeekRace();
    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });
    expect(result.current.programState?.runPlan?.currentWeek).toBe(2);

    // The action as the user saw it: bound to the pre-rollover state.
    const realignAsRendered = result.current.realignRacePlan;

    // The rollover lands. It moves exactly the keys a realign moves.
    const seen = readDoc(PROGRAM) as unknown as ProgramState;
    const nextWeek = localWeekKey(
      addLocalDays(parseLocalDate(localWeekKey()), 7)
    );
    seedFirestore({
      [PROGRAM]: {
        ...seen,
        weekNumber: 2,
        runDays: [
          {
            ...(seen.runDays ?? [])[0],
            id: "runday_rolled",
            date: localDateString(addLocalDays(parseLocalDate(nextWeek), 2)),
            weekKey: nextWeek,
          },
        ],
        runPlan: { ...seen.runPlan, currentWeek: 3 },
        updatedAt: Date.now() + 1,
      } as unknown as Record<string, unknown>,
    });
    await flushSnapshots();
    await waitFor(() =>
      expect(result.current.programState?.runPlan?.currentWeek).toBe(3)
    );

    let caught: unknown;
    let outcome: RealignOutcome | undefined;
    await act(async () => {
      outcome = await realignAsRendered().catch((e) => {
        caught = e;
        return undefined;
      });
    });
    expect(caught).toBeUndefined();
    expect(outcome?.status).toBe("applied");
    expect(
      outcome?.status === "applied" ? outcome.weeksLeft : 0
    ).toBeGreaterThan(0);

    const stored = readDoc(PROGRAM) as unknown as ProgramState;
    expect(stored.runPlan?.currentWeek).toBe(3);
    expect(stored.weekNumber).toBe(2);
    expect(stored.runDays?.length ?? 0).toBeGreaterThan(0);
    expect(sameStoredValue(result.current.programState, stored)).toBe(true);
  });
});

describe("the rollover waits for the loader's migration", () => {
  /** A pure lifter's document at a given schema, with the lift anchor in
   *  whatever vocabulary that schema used. Two days, one never touched, so
   *  the manual advance gate is closed and only a calendar rollover could
   *  move the week. */
  function lifter(liftWeekKey: string, version: number): ProgramState {
    return {
      goal: "recomp",
      currentPhase: "progression",
      weekNumber: 3,
      splitType: "upper_lower",
      updatedAt: 0,
      programSchemaVersion: version,
      liftWeekKey,
      workouts: [
        { dayName: "Upper", dayType: "push", completed: true, exercises: [] },
        { dayName: "Lower", dayType: "legs", completed: false, exercises: [] },
      ],
    } as unknown as ProgramState;
  }

  const lifterProfile = (): MockProfile => ({
    uid: "test-user-1",
    weekSchedule: generateSchedule(4, 0),
    weekScheduleVersion: 1,
    weeklyWorkoutsTarget: 4,
    weeklyRunDaysTarget: 0,
    primaryGoal: "hypertrophy",
  });

  /** The anchor a pre-Monday document carries for THIS week: the Sunday
   *  before this Monday. As a string it sorts before today's Monday key,
   *  which is exactly what read as "last week" to a rollover that had not
   *  waited for the migration. */
  const sundayAnchor = () =>
    localDateString(addLocalDays(parseLocalDate(localWeekKey()), -1));

  // The defect: the mirror handed the effects a document one schema behind,
  // its anchor still Sunday-first. Compared with a Monday-keyed today that
  // is "last week", so the lift rollover advanced a week nobody had
  // finished and wrote it — and the loader's migration commit, arriving
  // next, found the document moved on every key it touches and gave up.
  // The store was left at the old schema with a week it never had.
  //
  // Pinned at the effect: the snapshot IS mirrored (the invariant holds —
  // base is what the store holds), and nothing rolls it.
  it("a snapshot at an older schema is mirrored but never rolled", async () => {
    mockProfile = lifterProfile();
    seedProgram(lifter(localWeekKey(), CURRENT_PROGRAM_SCHEMA_VERSION));
    const { result } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });
    expect(result.current.programState?.weekNumber).toBe(3);
    markWrites();

    const anchor = sundayAnchor();
    seedFirestore({
      [PROGRAM]: {
        ...lifter(anchor, CURRENT_PROGRAM_SCHEMA_VERSION - 1),
        updatedAt: Date.now() + 1,
      } as unknown as Record<string, unknown>,
    });
    await flushSnapshots();
    await waitFor(() =>
      expect(result.current.programState?.liftWeekKey).toBe(anchor)
    );
    // Room for any effect that wanted to write to have written.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 25));
    });
    expect(setDocCalls()).toEqual([]);
    expect((readDoc(PROGRAM) as unknown as ProgramState).weekNumber).toBe(3);
  });

  // How that document reached the effects at all: the mirror was gated on
  // `loading`, which the load effect sets false on its early return while
  // the profile is still hydrating. The mirror subscribed in that window
  // and painted the raw server document before the loader had read it.
  it("does not mirror before the profile has hydrated and the loader has read", async () => {
    mockProfile = null;
    const anchor = sundayAnchor();
    seedProgram(lifter(anchor, CURRENT_PROGRAM_SCHEMA_VERSION - 1));
    const { result, rerender } = mountProgram();
    await waitFor(() => expect(result.current.loading).toBe(false), {
      timeout: 2000,
    });
    expect(result.current.programState).toBeNull();

    // The document is there and a snapshot for it is deliverable; nothing
    // must pick it up yet.
    seedFirestore({
      [PROGRAM]: {
        ...lifter(anchor, CURRENT_PROGRAM_SCHEMA_VERSION - 1),
        updatedAt: Date.now() + 1,
      } as unknown as Record<string, unknown>,
    });
    await flushSnapshots();
    expect(result.current.programState).toBeNull();

    // The profile lands. The loader reads, migrates and commits — and the
    // week it commits is the one the document had, at the current schema.
    mockProfile = lifterProfile();
    rerender();
    await waitFor(
      () =>
        expect(
          (readDoc(PROGRAM) as unknown as ProgramState).programSchemaVersion
        ).toBe(CURRENT_PROGRAM_SCHEMA_VERSION),
      { timeout: 2000 }
    );
    const stored = readDoc(PROGRAM) as unknown as ProgramState;
    expect(stored.weekNumber).toBe(3);
    expect(stored.liftWeekKey).toBe(localWeekKey());
    await waitFor(() =>
      expect(result.current.programState?.programSchemaVersion).toBe(
        CURRENT_PROGRAM_SCHEMA_VERSION
      )
    );
  });
});

describe("the rollover waits for the loader's server read", () => {
  /** A pure lifter's plan as `completeOnboarding` writes it: current
   *  schema, and exercises with no instanceId. The loader fills those in
   *  (`legacyInstanceId`) and commits on its first server read, so the
   *  stored plan and the loader's copy differ on `workouts` until it has. */
  function serverPlan(liftWeekKey: string): ProgramState {
    return {
      goal: "recomp",
      currentPhase: "progression",
      weekNumber: 1,
      splitType: "full_body",
      updatedAt: 0,
      programSchemaVersion: CURRENT_PROGRAM_SCHEMA_VERSION,
      liftWeekKey,
      workouts: [
        {
          dayName: "Full Body A",
          dayType: "lift",
          completed: true,
          exercises: [
            {
              name: "Barbell Squat",
              exerciseId: "squat",
              sets: 3,
              reps: 8,
              weight: 80,
            },
          ],
        },
        {
          dayName: "Full Body B",
          dayType: "lift",
          completed: false,
          exercises: [
            {
              name: "Bench Press",
              exerciseId: "bench-press",
              sets: 3,
              reps: 8,
              weight: 60,
            },
          ],
        },
      ],
    } as unknown as ProgramState;
  }

  // The first Monday after a mid-week sign-up. The phone has the plan
  // cached, so the loader paints its normalised copy at once and waits
  // for the server. The lift rollover acted on that paint and committed
  // against a base the store did not hold (the store still had no
  // instanceIds), and was refused: "Your programme changed while you were
  // editing", in red, on Train, before the person had touched anything.
  // It refetched and tried again from the raw document, which the
  // loader's own commit then moved on, and was refused again.
  it("rolls the week once, after the loader has committed, with no error", async () => {
    mockProfile = {
      uid: "test-user-1",
      weekSchedule: generateSchedule(2, 0),
      weekScheduleVersion: 1,
      weeklyWorkoutsTarget: 2,
      weeklyRunDaysTarget: 0,
      primaryGoal: "hypertrophy",
    };
    const lastWeek = localWeekKey(
      addLocalDays(parseLocalDate(localWeekKey()), -7)
    );
    seedProgram(serverPlan(lastWeek));
    seedCacheDoc(serverPlan(lastWeek));
    vi.mocked(toast.error).mockClear();
    deferReads();
    const { result } = mountProgram();

    // Painted from the cache while the server read is out.
    await waitFor(() =>
      expect(result.current.programState?.liftWeekKey).toBe(lastWeek)
    );
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 25));
    });
    // Only the loader's read is waiting: nothing has started a save.
    expect(pendingReads()).toEqual([PROGRAM]);

    resumeReads();
    releaseAllReads();
    await waitFor(
      () =>
        expect((readDoc(PROGRAM) as unknown as ProgramState).liftWeekKey).toBe(
          localWeekKey()
        ),
      { timeout: 2000 }
    );
    const stored = readDoc(PROGRAM) as unknown as ProgramState;
    expect(stored.weekNumber).toBe(2);
    expect(stored.workouts[0].exercises[0].instanceId).toBeTruthy();
    expect(toast.error).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(result.current.programState?.liftWeekKey).toBe(localWeekKey())
    );
  });
});

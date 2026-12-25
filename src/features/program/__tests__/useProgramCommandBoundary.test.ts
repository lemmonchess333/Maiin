// @vitest-environment jsdom — renders the hook; the rest of this directory
// runs in the fast node environment.
/**
 * The command boundary's client seam (P6).
 *
 * `reorderDayExercises` is the first writer migrated off `saveProgram`, and it
 * is the shape every later one copies. What has to be true:
 *
 *   - the UI does not wait for the server (optimistic first);
 *   - a TRANSPORT failure keeps the change and queues it, because the command
 *     is durable and the server dedupes on `commandId`;
 *   - a server REJECTION rolls back, because that is the only case where the
 *     user's change is genuinely not happening;
 *   - a document with no persisted `instanceId`s falls back to a direct write
 *     rather than sending a command the reducer must reject.
 *
 * The last one is the non-obvious hazard. `instanceId` is assigned lazily by
 * `normalizeExercise` on READ, so the client sees ids the server's copy may not
 * have — and `reorderExercises` refuses anything but an exact permutation of
 * the ids it holds. Without the fallback, drag-and-drop would break for every
 * user whose document predates the field.
 */
/* eslint-disable @typescript-eslint/no-explicit-any -- firebase mock surface */

import { createRequire } from "node:module";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, waitFor, act } from "@testing-library/react";
import { generateSchedule } from "@/lib/scheduleUtils";
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";

import type { ProgramState } from "../programTypes";
import { CURRENT_PROGRAM_SCHEMA_VERSION } from "../programTypes";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({
  db: {},
  functions: {},
  auth: { currentUser: { uid: "test-user-1" } },
}));

import {
  seedFirestore,
  resetFirestore,
  writeLog,
} from "@/test/firestoreHarness";

// BOTH of these must be stable references. The sibling writer suite hoists
// `user` with the reason spelled out — "returning a new object literal every
// call would churn useProgram's useEffect deps and produce an infinite
// re-render loop in tests" — and `profile` is a dep of exactly the same
// callbacks, so an inline literal there hangs the suite identically. It did.
const stableUser = { uid: "test-user-1" };
const stableProfile = {
  uid: "test-user-1",
  primaryGoal: "hypertrophy",
  weekSchedule: generateSchedule(3, 0),
  weekScheduleVersion: 1,
  weeklyWorkoutsTarget: 3,
  weeklyRunDaysTarget: 0,
  weeklyRunsTarget: 0,
  runMode: "freeform",
};
const stableUpdateProfile = vi.fn(async () => ({ ok: true }));
const stableRefreshProfile = vi.fn(async () => undefined);
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    user: stableUser,
    profile: stableProfile,
    updateProfile: stableUpdateProfile,
    // Added when skipRecoveryEarly migrated: the profile half of that
    // command lands server-side, so the hook re-reads it. A mock missing an
    // export the hook transitively needs is the same failure shape as the
    // useUid gap that only showed up in CI.
    refreshProfile: stableRefreshProfile,
  }),
  // Added by #1833, which split the uid onto its own context. `useProgram`
  // reaches it through `usePerformanceWeeks`, so a mock without it renders
  // nothing — and because that landed on main AFTER this branch forked, it
  // failed only in CI (which tests the merge) while passing locally.
  useUid: () => stableUser.uid,
}));
vi.mock("@/lib/socialApi", () => ({ postActivity: vi.fn() }));
vi.mock("@/lib/shareComposer", () => ({
  compose: vi.fn(),
  enqueueShare: vi.fn(),
  showQueuedToast: vi.fn(),
}));
vi.mock("@/lib/workoutBurn", () => ({ estimateLiftBurn: vi.fn(() => 0) }));
vi.mock("sonner", () => ({
  toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() },
}));
vi.mock("date-fns", async (importOriginal) => ({
  ...(await importOriginal<typeof import("date-fns")>()),
  format: vi.fn(() => "2026-05-12"),
}));

/** The command client is the seam — mocking it keeps the callable out and
 *  lets each failure mode be produced exactly. */
const sendProgramCommand = vi.fn(
  async (_command: Record<string, unknown>) => undefined
);
vi.mock("../programCommandClient", () => ({
  sendProgramCommand: (...args: unknown[]) =>
    (sendProgramCommand as any)(...args),
}));

/**
 * Every command this suite sends must be one the REAL server validator
 * accepts. Asserted in an afterEach rather than inside the mock because half
 * these tests replace the implementation with `mockRejectedValue` to exercise
 * the rejection paths — an implementation-side check would vanish exactly
 * where the interesting cases are.
 *
 * The gap this closes: the file already asserted the exact KEY SET of two
 * commands, with a comment noting the validator rejects unknown keys. It only
 * ever caught keys that were extra. Every one of these commands was missing
 * two REQUIRED precondition fields and would have been rejected in
 * production, and this suite — the one named for the boundary — read green.
 */
afterEach(() => {
  const cfRequire = createRequire(import.meta.url);
  const { assertClientProgramCommand } = cfRequire(
    "../../../../functions/lib/programCommands"
  ) as { assertClientProgramCommand: (c: unknown) => unknown };
  for (const [command] of sendProgramCommand.mock.calls) {
    try {
      assertClientProgramCommand(command);
    } catch (err) {
      throw new Error(
        `the server would REJECT this ${(command as { kind?: string })?.kind} ` +
          `command: ${(err as Error).message}\n` +
          JSON.stringify(command, null, 2)
      );
    }
  }
});

import { openLiftSession } from "../openLiftSession";
import { useProgram } from "../useProgram";
import {
  __resetCommandOutboxForTests,
  outboxLength,
  enqueueCommand,
  MAX_OUTBOX_ENTRIES,
} from "../commandOutbox";
import { addedExerciseWeight } from "../startingLoads";
import { buildPlan } from "../planBuilder";
import { liftPlanInput, savedLiftPlan } from "../liftPlanInput";
import type { UserProfile } from "@/lib/auth";

const PROGRAM = "users/test-user-1/programState/current";

const ex = (instanceId: string | undefined, name: string) => ({
  name,
  exerciseId: name.toLowerCase(),
  instanceId,
  movementCategory: "horizontal_push",
  sets: 3,
  reps: 8,
  weight: 60,
  progressionType: "double",
  lastSuccessfulWeight: 60,
  lastAttemptedWeight: 60,
  consecutiveFailures: 0,
  plateauCount: 0,
  performanceHistory: [],
  lastPerformance: null,
});

function seed(withIds: boolean, bravo: object = {}, over: object = {}): void {
  const state = {
    ...over,
    weekNumber: 1,
    splitType: "upper_lower",
    goal: "recomp",
    workouts: [
      {
        dayName: "Push",
        dayType: "upper",
        completed: false,
        exercises: [
          ex(withIds ? "i-a" : undefined, "Alpha"),
          { ...ex(withIds ? "i-b" : undefined, "Bravo"), ...bravo },
          ex(withIds ? "i-c" : undefined, "Charlie"),
        ],
      },
    ],
    runDays: [],
    settings: { autoProgression: true, smallPlates: false },
  } as unknown as ProgramState;
  seedFirestore({ [PROGRAM]: state as unknown as Record<string, unknown> });
}

async function mounted(withIds = true, bravo: object = {}, over: object = {}) {
  seed(withIds, bravo, over);
  const hook = renderHook(() => useProgram());
  await waitFor(() => expect(hook.result.current.programState).toBeTruthy());
  return hook;
}

const names = (hook: { result: { current: { programState: unknown } } }) =>
  (hook.result.current.programState as ProgramState).workouts[0].exercises.map(
    (e) => e.name
  );

/** As the SDK throws one with no body to read: its message is the bare
 *  code ("internal" for a request that got no answer). */
const callableError = (code: string) =>
  Object.assign(new Error(code.replace(/^functions\//, "")), { code });

beforeEach(() => {
  resetFirestore();
  __resetCommandOutboxForTests();
  sendProgramCommand.mockReset();
  sendProgramCommand.mockResolvedValue(undefined);
});

describe("reorderDayExercises — the migrated writer", () => {
  it("sends a reorderExercises command instead of writing the document", async () => {
    const hook = await mounted();
    const before = writeLog().length;

    await act(async () => {
      await hook.result.current.reorderDayExercises(0, ["i-c", "i-a", "i-b"]);
    });

    expect(sendProgramCommand).toHaveBeenCalledTimes(1);
    const sent = sendProgramCommand.mock.calls[0][0] as any;
    expect(sent.kind).toBe("reorderExercises");
    expect(sent.dayIndex).toBe(0);
    expect(sent.orderedInstanceIds).toEqual(["i-c", "i-a", "i-b"]);
    expect(typeof sent.commandId).toBe("string");
    // The whole point: the client no longer writes the document itself.
    expect(writeLog().length).toBe(before);
  });

  it("applies the new order locally before the server answers", async () => {
    // The UX property that justified the optimistic path at all — a drag that
    // waits on a round trip is a worse app than one that does not.
    const hook = await mounted();
    let release: (() => void) | undefined;
    sendProgramCommand.mockImplementation(
      () => new Promise<undefined>((r) => (release = () => r(undefined)))
    );

    let pending: Promise<boolean> | undefined;
    await act(async () => {
      pending = hook.result.current.reorderDayExercises(0, [
        "i-c",
        "i-a",
        "i-b",
      ]);
    });
    expect(names(hook)).toEqual(["Charlie", "Alpha", "Bravo"]);

    await act(async () => {
      release?.();
      await pending;
    });
  });

  it("QUEUES on a transport failure and keeps the change", async () => {
    sendProgramCommand.mockRejectedValue(
      callableError("functions/unavailable")
    );
    const hook = await mounted();

    await act(async () => {
      await hook.result.current.reorderDayExercises(0, ["i-c", "i-a", "i-b"]);
    });

    expect(outboxLength("test-user-1")).toBe(1);
    // The intent stands — it replays on reconnect, and the server dedupes on
    // commandId — so rolling back here would discard a change that is going
    // to happen.
    expect(names(hook)).toEqual(["Charlie", "Alpha", "Bravo"]);
  });

  it("does NOT queue a rejected command", async () => {
    // The rollback itself is exercised by the fallback test below (reorder
    // repairs itself rather than leaving the state reverted). What must hold
    // regardless of the caller's recovery: a command the server refused never
    // enters the outbox, because it would fail identically on every flush.
    sendProgramCommand.mockRejectedValue(
      callableError("functions/failed-precondition")
    );
    const hook = await mounted();

    await act(async () => {
      await hook.result.current.reorderDayExercises(0, ["i-c", "i-a", "i-b"]);
    });

    expect(outboxLength("test-user-1")).toBe(0);
  });

  it("falls back to a direct write when the reducer refuses the permutation", async () => {
    // The legacy-document case. It CANNOT be pre-detected: `normalizeExercise`
    // assigns instanceIds on read, so the client always sees them and only the
    // server knows its copy lacks them. A first version of this guarded on
    // "do the exercises have ids?" and that guard never fired once — this test
    // is what found it.
    //
    // So the fallback is on the rejection, and the direct write also persists
    // the ids, which is what makes it self-heal in a single use.
    sendProgramCommand.mockRejectedValue(
      callableError("functions/failed-precondition")
    );
    const hook = await mounted();
    const before = writeLog().length;

    await act(async () => {
      await hook.result.current.reorderDayExercises(0, ["i-c", "i-a", "i-b"]);
    });

    expect(sendProgramCommand).toHaveBeenCalledTimes(1);
    expect(writeLog().length).toBeGreaterThan(before);
    // …and the reorder is what got written, not the rolled-back order.
    const written = writeLog()[writeLog().length - 1].data as any;
    expect(written.workouts[0].exercises.map((e: any) => e.name)).toEqual([
      "Charlie",
      "Alpha",
      "Bravo",
    ]);
  });
});

/* ─── What a writer reports (C2) ─────────────────────────────────────────
   A writer used to return nothing, and four of them said nothing when the
   server refused: a refused skip, setting or "follow programme order"
   quietly undid itself on screen. The seam now says a refusal once (the
   writer's line plus the server's reason) and every writer hands back what
   happened, so a screen announces success only when the change stands. ── */
describe("a refused command is said once and reported", () => {
  const refusal = (message: string) =>
    Object.assign(new Error(message), {
      code: "functions/failed-precondition",
    });

  beforeEach(async () => {
    const { toast } = await import("sonner");
    vi.mocked(toast.error).mockClear();
  });

  it("a refused skip rolls back, says why, and reports the refusal", async () => {
    sendProgramCommand.mockRejectedValue(
      refusal("This workout changed since you started. Refresh and try again.")
    );
    const hook = await mounted();

    let outcome: unknown;
    await act(async () => {
      outcome = await hook.result.current.skipWorkoutDay(0);
    });

    expect(outcome).toEqual({
      status: "declined",
      reason: "This workout changed since you started. Refresh and try again.",
    });
    const { toast } = await import("sonner");
    // The app's toast wrapper adds a dedupe id; the text is what is said.
    expect(vi.mocked(toast.error).mock.calls.map(([text]) => text)).toEqual([
      "Couldn’t skip that session. This workout changed since you started. Refresh and try again.",
    ]);
    expect(
      (hook.result.current.programState as ProgramState).workouts[0].skipped
    ).toBeFalsy();
    expect(outboxLength("test-user-1")).toBe(0);
  });

  it("a refused setting is said, not silently undone", async () => {
    // A code with no user-fit prose: the line says the plan is re-read.
    sendProgramCommand.mockRejectedValue(
      callableError("functions/invalid-argument")
    );
    const hook = await mounted();

    let outcome: unknown;
    await act(async () => {
      outcome = await hook.result.current.updateSettings({
        autoProgression: false,
      });
    });

    expect(outcome).toEqual({ status: "declined", reason: null });
    const { toast } = await import("sonner");
    expect(vi.mocked(toast.error).mock.calls.map(([text]) => text)).toEqual([
      "Couldn’t save that setting. Refreshing.",
    ]);
    expect(
      (hook.result.current.programState as ProgramState).settings
        ?.autoProgression
    ).toBe(true);
  });

  it("an offline change is queued, stands, and says nothing", async () => {
    sendProgramCommand.mockRejectedValue(
      callableError("functions/unavailable")
    );
    const hook = await mounted();

    let outcome: unknown;
    await act(async () => {
      outcome = await hook.result.current.skipWorkoutDay(0);
    });

    expect(outcome).toEqual({ status: "queued" });
    expect(
      (hook.result.current.programState as ProgramState).workouts[0].skipped
    ).toBe(true);
    const { toast } = await import("sonner");
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("a change with nothing to do is applied without a command", async () => {
    const hook = await mounted();

    let outcome: unknown;
    await act(async () => {
      outcome = await hook.result.current.setNextWorkout(null);
    });

    expect(outcome).toEqual({ status: "applied" });
    expect(sendProgramCommand).not.toHaveBeenCalled();
  });
});

/* ─── The other two writers with no new server code (P6) ─────────────────
   `removeExercise` and `addExercises` are the only remaining Program.tsx
   sites whose reducer already reproduces the client. The recovery differs
   from the reorder's on purpose: a rejected reorder can be repaired by
   writing it (which also persists the ids), whereas a rejected remove means
   "it is already gone" — you cannot fix a stale view by forcing it, so those
   REFETCH. ── */
describe("removeExerciseFromDay", () => {
  it("sends removeExercise and drops the row optimistically", async () => {
    const hook = await mounted();
    const before = writeLog().length;

    await act(async () => {
      await hook.result.current.removeExerciseFromDay(0, "i-b");
    });

    const sent = sendProgramCommand.mock.calls[0][0] as any;
    expect(sent.kind).toBe("removeExercise");
    expect(sent.exerciseInstanceId).toBe("i-b");
    expect(writeLog().length).toBe(before);
  });

  it("REFETCHES rather than forcing a stale removal", async () => {
    // The server said the exercise is no longer there. Rolling back to the
    // client's pre-command view would restore a state already known to be
    // wrong, and writing it directly would clobber whatever really happened.
    sendProgramCommand.mockRejectedValue(
      callableError("functions/failed-precondition")
    );
    const hook = await mounted();
    const before = writeLog().length;

    await act(async () => {
      await hook.result.current.removeExerciseFromDay(0, "i-b");
    });

    // No write — the correct response to a stale view is to re-read it.
    expect(writeLog().length).toBe(before);
    expect(names(hook)).toEqual(["Alpha", "Bravo", "Charlie"]);
  });
});

describe("addExercisesToDayCmd", () => {
  it("sends exercise ids and a seeded weight, never a client-built exercise", async () => {
    // The boundary's security stance: the server derives name and category
    // from the catalog. A client-supplied exercise object is rejected by the
    // validator by construction, so sending one would be a latent failure.
    // The weight is the one scalar the validator takes (`weight`, bounded),
    // seeded as Replace seeds its own: a loaded lift can't be ticked at 0 kg.
    const hook = await mounted();

    await act(async () => {
      await hook.result.current.addExercisesToDayCmd(0, [
        "bench-press",
        "pull-ups",
      ]);
    });

    const sent = sendProgramCommand.mock.calls[0][0] as any;
    expect(sent.kind).toBe("addExercises");
    // This profile has no bodyweight, so the bench starts at the bar and
    // the pull-ups, a bodyweight lift, at 0.
    expect(sent.exercises).toEqual([
      {
        exerciseId: "bench-press",
        weight: addedExerciseWeight("bench-press", undefined),
      },
      { exerciseId: "pull-ups", weight: 0 },
    ]);
    expect(sent.exercises[0].weight).toBeGreaterThanOrEqual(20);
  });

  it("shows the added lift at the weight it sent while the send is in flight", async () => {
    const hook = await mounted();
    let release: (() => void) | undefined;
    sendProgramCommand.mockImplementation(
      () => new Promise<undefined>((r) => (release = () => r(undefined)))
    );
    let pending: Promise<boolean> | undefined;
    await act(async () => {
      pending = hook.result.current.addExercisesToDayCmd(0, ["bench-press"]);
    });
    const sent = sendProgramCommand.mock.calls[0][0] as any;
    const added = (
      hook.result.current.programState as ProgramState
    ).workouts[0].exercises.at(-1);
    expect(added?.weight).toBe(sent.exercises[0].weight);
    expect(added?.weight).toBeGreaterThan(0);
    await act(async () => {
      release?.();
      await pending;
    });
  });

  it("mints the SAME instanceIds the reducer will, so rows do not remount", async () => {
    // The reducer derives `cmd-<commandId>-<n>`. If the optimistic row used a
    // different id, the refetch would swap it for a different React key and
    // the freshly-added row would visibly remount.
    //
    // Asserted while the send is still in flight. After it resolves the hook
    // refetches, and the seeded doc never gained the exercise because the
    // send is a mock — so the post-success state is the seed, correctly.
    const hook = await mounted();
    let release: (() => void) | undefined;
    sendProgramCommand.mockImplementation(
      () => new Promise<undefined>((r) => (release = () => r(undefined)))
    );

    let pending: Promise<boolean> | undefined;
    await act(async () => {
      pending = hook.result.current.addExercisesToDayCmd(0, ["bench-press"]);
    });

    const sent = sendProgramCommand.mock.calls[0][0] as any;
    const added = (
      hook.result.current.programState as ProgramState
    ).workouts[0].exercises.at(-1);
    expect(added?.instanceId).toBe(`cmd-${sent.commandId}-0`);

    await act(async () => {
      release?.();
      await pending;
    });
  });

  it("does nothing when given no exercises", async () => {
    const hook = await mounted();
    await act(async () => {
      await hook.result.current.addExercisesToDayCmd(0, []);
    });
    expect(sendProgramCommand).not.toHaveBeenCalled();
  });
});

describe("replaceExerciseInDay — the load the reducer cannot compute", () => {
  it("sends the CALIBRATED weight, not zero and not the old bar", async () => {
    // The reducer has no profile and used to hard-code `weight: 0`, so routing
    // the swap through the boundary without this would have downgraded every
    // replacement to uncalibrated. The client seeds it from the profile and
    // sends it as a bounded scalar.
    const hook = await mounted();

    await act(async () => {
      await hook.result.current.replaceExerciseInDay(0, "i-b", "back-squat");
    });

    const sent = sendProgramCommand.mock.calls[0][0] as any;
    expect(sent.kind).toBe("replaceExercise");
    expect(sent.oldInstanceId).toBe("i-b");
    expect(sent.replacementExerciseId).toBe("back-squat");
    expect(typeof sent.replacementWeight).toBe("number");
    expect(sent.replacementWeight).toBeGreaterThanOrEqual(0);
    // Not the old exercise's bar — carrying kilograms across an arbitrary swap
    // is the unsafe thing the reducer's comment refuses.
    expect(sent.replacementWeight).not.toBe(60);
  });

  it("sends only ids and a number — never a built exercise", async () => {
    // The part of the boundary's stance that does NOT relax: name and category
    // stay server-derived from the catalog. The validator rejects unknown keys,
    // so anything extra here would be a latent invalid-argument.
    const hook = await mounted();
    await act(async () => {
      await hook.result.current.replaceExerciseInDay(0, "i-b", "back-squat");
    });
    expect(
      Object.keys(sendProgramCommand.mock.calls[0][0] as any).sort()
    ).toEqual([
      "commandId",
      "dayIndex",
      "expectedDaySignature",
      "expectedWeekNumber",
      "kind",
      "oldInstanceId",
      "replacementExerciseId",
      "replacementWeight",
    ]);
  });

  it("sends the plan's weight too where the slot is lighter this week", async () => {
    // The week after a marathon: half weight, the plan's 60 kg behind it.
    const hook = await mounted(
      true,
      {
        exerciseId: "squat",
        movementCategory: "knee_dominant",
        weight: 30,
        preDeloadWeight: 60,
      },
      {
        currentPhase: "deload",
        programSchemaVersion: CURRENT_PROGRAM_SCHEMA_VERSION,
      }
    );
    let release: (() => void) | undefined;
    sendProgramCommand.mockImplementation(
      () => new Promise<undefined>((r) => (release = () => r(undefined)))
    );
    let pending: Promise<unknown> | undefined;
    await act(async () => {
      pending = hook.result.current.replaceExerciseInDay(
        0,
        "i-b",
        "front-squat"
      );
    });
    const sent = sendProgramCommand.mock.calls[0][0] as any;
    expect(sent.replacementPlanWeight).toBeGreaterThan(sent.replacementWeight);
    const row = (hook.result.current.programState as ProgramState).workouts[0]
      .exercises[1];
    expect(row).toMatchObject({
      weight: sent.replacementWeight,
      preDeloadWeight: sent.replacementPlanWeight,
    });
    await act(async () => {
      release?.();
      await pending;
    });
  });

  it("REFETCHES on rejection — a stale swap cannot be forced", async () => {
    sendProgramCommand.mockRejectedValue(
      callableError("functions/failed-precondition")
    );
    const hook = await mounted();
    const before = writeLog().length;

    await act(async () => {
      await hook.result.current.replaceExerciseInDay(0, "i-b", "back-squat");
    });

    expect(writeLog().length).toBe(before);
    expect(names(hook)).toEqual(["Alpha", "Bravo", "Charlie"]);
  });

  it("does nothing when the exercise is not in the day", async () => {
    const hook = await mounted();
    await act(async () => {
      await hook.result.current.replaceExerciseInDay(0, "nope", "back-squat");
    });
    expect(sendProgramCommand).not.toHaveBeenCalled();
  });
});

describe("restoreRemovedExercise — the soft-delete undo", () => {
  it("sends restoreExercise with NO payload beyond the precondition", async () => {
    // What to restore is SERVER state. The client cannot rebuild a removed
    // exercise's history or calibrated load, so an undo that sent one would
    // hand back a different exercise wearing the same name — and the validator
    // refuses a client-supplied exercise anyway.
    const hook = await mounted();

    await act(async () => {
      await hook.result.current.restoreRemovedExercise(0);
    });

    expect(
      Object.keys(sendProgramCommand.mock.calls[0][0] as any).sort()
    ).toEqual([
      "commandId",
      "dayIndex",
      "expectedDaySignature",
      "expectedWeekNumber",
      "kind",
    ]);
    expect((sendProgramCommand.mock.calls[0][0] as any).kind).toBe(
      "restoreExercise"
    );
  });

  it("does NOT guess the restored state locally", async () => {
    // Deliberately no optimistic transform: reconstructing the exercise is the
    // exact thing the client cannot do faithfully. It waits for the refetch.
    const hook = await mounted();
    let release: (() => void) | undefined;
    sendProgramCommand.mockImplementation(
      () => new Promise<undefined>((r) => (release = () => r(undefined)))
    );

    let pending: Promise<boolean> | undefined;
    await act(async () => {
      pending = hook.result.current.restoreRemovedExercise(0);
    });
    expect(names(hook)).toEqual(["Alpha", "Bravo", "Charlie"]);

    await act(async () => {
      release?.();
      await pending;
    });
  });

  it("QUEUES an undo taken offline", async () => {
    // The soft-delete slot is server state and survives, so the undo is still
    // meaningful when it replays.
    sendProgramCommand.mockRejectedValue(
      callableError("functions/unavailable")
    );
    const hook = await mounted();

    await act(async () => {
      await hook.result.current.restoreRemovedExercise(0);
    });

    expect(outboxLength("test-user-1")).toBe(1);
  });

  it("refetches when the server says there is nothing to restore", async () => {
    sendProgramCommand.mockRejectedValue(
      callableError("functions/failed-precondition")
    );
    const hook = await mounted();
    const before = writeLog().length;

    await act(async () => {
      await hook.result.current.restoreRemovedExercise(0);
    });

    expect(writeLog().length).toBe(before);
  });
});

/**
 * Coverage gate for the validating `afterEach` above.
 *
 * The afterEach only proves what the suite actually SENDS, and that is a
 * sharper limitation than it sounds: after fixing the missing-precondition
 * bug, reintroducing it in `skipWorkoutDay` still passed both suites, because
 * nothing drove that writer through the send path. A validator you never
 * reach is prose.
 *
 * So this drives every migrated writer at least once. It asserts almost
 * nothing itself — the afterEach is the assertion. What it owns is
 * REACHABILITY: when the next writer migrates, it gets a line here, and its
 * command shape is then checked against the real validator for free.
 */
describe("every migrated writer sends a command the server accepts", () => {
  const RUN_PROGRAM = "users/test-user-1/programState/current";

  function seedFull(): void {
    seedFirestore({
      [RUN_PROGRAM]: {
        weekNumber: 1,
        splitType: "upper_lower",
        goal: "recomp",
        workouts: [
          {
            dayName: "Push",
            dayType: "upper",
            completed: false,
            skipped: false,
            exercises: [
              ex("i-a", "Alpha"),
              ex("i-b", "Bravo"),
              ex("i-c", "Charlie"),
            ],
          },
          // Day 1 is seeded ALREADY SKIPPED. Restoring day 0 after skipping
          // it in the same act() does not work: the post-success refetch
          // re-reads the seeded doc (the mocked sender never mutates it), so
          // the optimistic `skipped` is gone by the next call and the writer
          // early-returns. Seeding the precondition is what makes the
          // command actually reach the wire.
          {
            dayName: "Pull",
            dayType: "upper",
            completed: false,
            skipped: true,
            exercises: [ex("i-d", "Delta")],
          },
        ],
        // moveRunDay needs a planned run with a week anchor to move.
        runDays: [
          {
            id: "rd-1",
            dayIndex: 2,
            date: "2026-03-03",
            weekKey: "2026-03-01",
            templateId: "tempo_20",
            type: "tempo",
            status: "planned",
            completed: false,
          },
        ],
        // skipRecoveryEarly refuses unless the plan is actually in recovery.
        runPlan: {
          mode: "race_prep",
          phase: "recovery",
          recoveryEndDate: "2026-04-01",
        },
        // Likewise for the dismissal — no prompt, no command.
        pendingFellBehindPrompt: { weekKey: "2026-03-01", ran: 1, target: 3 },
        // Same reason as the two above: no block, no command.
        trainingBlock: {
          id: "blk1",
          owned: true,
          focus: "strength",
          pace: "standard",
          durationWeeks: 8,
          startDate: "2026-03-02",
          goalBefore: "hypertrophy",
        },
        settings: { autoProgression: true, smallPlates: false },
      } as unknown as Record<string, unknown>,
    });
  }

  async function mountedFull() {
    seedFull();
    const hook = renderHook(() => useProgram());
    await waitFor(() => expect(hook.result.current.programState).toBeTruthy());
    return hook;
  }

  it("lift-side writers", async () => {
    const hook = await mountedFull();
    const c = hook.result.current;

    await act(async () => {
      await c.reorderDayExercises(0, ["i-c", "i-a", "i-b"]);
      await c.removeExerciseFromDay(0, "i-b");
      await c.addExercisesToDayCmd(0, ["bench-press"]);
      await c.replaceExerciseInDay(0, "i-a", "back-squat");
      await c.restoreRemovedExercise(0);
      await c.skipWorkoutDay(0);
      await c.restoreWorkoutDay(1);
      await c.setNextWorkout(0);
      await c.updateSettings({ autoProgression: false });
      await c.dismissFellBehindPrompt();
      await c.releaseTrainingBlock();
      await c.keepTrainingBlockFocus();
      await c.moveRunDay("rd-1", 1);
      await c.skipRecoveryEarly();
    });

    // Every kind above reached the wire — otherwise the afterEach validated
    // an empty list and proved nothing.
    const kinds = new Set(
      sendProgramCommand.mock.calls.map((a) => (a[0] as any).kind)
    );
    expect(kinds).toContain("skipWorkoutDay");
    expect(kinds).toContain("setNextWorkout");
    expect(kinds).toContain("setProgramSettings");
    expect(kinds).toContain("reorderExercises");
    expect(kinds).toContain("removeExercise");
    expect(kinds).toContain("addExercises");
    expect(kinds).toContain("replaceExercise");
    expect(kinds).toContain("restoreExercise");
    expect(kinds).toContain("restoreWorkoutDay");
    expect(kinds).toContain("dismissFellBehindPrompt");
    expect(kinds).toContain("endTrainingBlockKeepingFocus");
    expect(kinds).toContain("skipRecoveryEarly");
    expect(kinds).toContain("moveRunDay");
    expect(kinds).toContain("releaseTrainingBlock");
  });

  it("names both runs of a swap, and only the run put on Monday (D4)", async () => {
    // Thu 5 March 2026, then Sunday the 8th: a week still to run.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 2, 5, 12));
    try {
      const day = (id: string, dayIndex: number, date: string, over = {}) => ({
        id,
        dayIndex,
        date,
        weekKey: "2026-03-02",
        templateId: "easy_30",
        type: "easy",
        status: "planned",
        completed: false,
        ...over,
      });
      seedFirestore({
        [RUN_PROGRAM]: {
          weekNumber: 1,
          splitType: "upper_lower",
          goal: "recomp",
          workouts: [],
          runDays: [
            day("fri", 5, "2026-03-06"),
            day("sat", 6, "2026-03-07"),
            day("long", 0, "2026-03-08", {
              templateId: "long_12k",
              type: "long",
            }),
          ],
          runPlan: { mode: "race_prep", currentWeek: 2, totalWeeks: 12 },
          settings: { autoProgression: true, smallPlates: false },
        } as unknown as Record<string, unknown>,
      });
      const hook = renderHook(() => useProgram());
      await waitFor(() =>
        expect(hook.result.current.programState).toBeTruthy()
      );
      sendProgramCommand.mockClear();
      await act(async () => {
        await hook.result.current.moveRunDay("fri", 6);
      });
      vi.setSystemTime(new Date(2026, 2, 8, 12));
      await act(async () => {
        await hook.result.current.carryRunToMonday("long");
      });
      expect(
        sendProgramCommand.mock.calls.map(([command]) => command)
      ).toMatchObject([
        {
          kind: "moveRunDay",
          runDayId: "fri",
          targetDayIndex: 6,
          swapWithId: "sat",
        },
        { kind: "carryRunToMonday", runDayId: "long" },
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("lets the lifts move for a long run taken on the Monday, but not under an open one", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date(2026, 2, 9, 12));
      const row = (id: string, date: string, over = {}) => ({
        id,
        dayIndex: new Date(`${date}T12:00:00`).getDay(),
        date,
        weekKey: date < "2026-03-09" ? "2026-03-02" : "2026-03-09",
        templateId: "easy_30",
        type: "easy",
        status: "planned",
        completed: false,
        ...over,
      });
      seedFirestore({
        [RUN_PROGRAM]: {
          weekNumber: 1,
          splitType: "upper_lower",
          goal: "recomp",
          workouts: [],
          liftWeekKey: "2026-03-09",
          runDays: [row("mon", "2026-03-09")],
          runWeekHistory: [
            {
              weekKey: "2026-03-02",
              runDays: [
                row("long", "2026-03-08", {
                  templateId: "long_12k",
                  type: "long",
                }),
              ],
            },
          ],
          runPlan: { mode: "race_prep", currentWeek: 2, totalWeeks: 12 },
          settings: { autoProgression: true, smallPlates: false },
        } as unknown as Record<string, unknown>,
      });
      const hook = renderHook(() => useProgram());
      await waitFor(() =>
        expect(hook.result.current.programState).toBeTruthy()
      );
      const sent = async () => {
        sendProgramCommand.mockClear();
        await act(async () => {
          await hook.result.current.carryRunToMonday("long");
        });
        return sendProgramCommand.mock.calls.map(([command]) => command);
      };
      const close = openLiftSession();
      const underWay = await sent();
      close();
      expect(underWay).toMatchObject([{ kind: "carryRunToMonday" }]);
      expect(underWay[0]).not.toHaveProperty("movesLifts");
      expect(await sent()).toMatchObject([{ movesLifts: true }]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("puts the lifts back with an undone long run, but not under an open one", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date(2026, 2, 9, 12));
      seedFirestore({
        [RUN_PROGRAM]: {
          weekNumber: 1,
          splitType: "upper_lower",
          goal: "recomp",
          workouts: [],
          liftWeekKey: "2026-03-09",
          runDays: [
            {
              id: "long",
              dayIndex: 1,
              date: "2026-03-09",
              weekKey: "2026-03-09",
              templateId: "long_12k",
              type: "long",
              status: "planned",
              completed: false,
              carried: { from: "2026-03-08" },
            },
          ],
          runPlan: { mode: "race_prep", currentWeek: 2, totalWeeks: 12 },
          settings: { autoProgression: true, smallPlates: false },
        } as unknown as Record<string, unknown>,
      });
      const hook = renderHook(() => useProgram());
      await waitFor(() =>
        expect(hook.result.current.programState).toBeTruthy()
      );
      const undone = async () => {
        sendProgramCommand.mockClear();
        await act(async () => {
          await hook.result.current.undoCarriedRun("long");
        });
        return sendProgramCommand.mock.calls.map(([command]) => command);
      };
      const close = openLiftSession();
      const underWay = await undone();
      close();
      expect(underWay).toMatchObject([{ kind: "undoCarriedRun" }]);
      expect(underWay[0]).not.toHaveProperty("movesLifts");
      expect(await undone()).toMatchObject([{ movesLifts: true }]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("startTrainingBlock — needs its own fixture", async () => {
    // Cannot share the block above. `startTrainingBlock` refuses when a
    // block already exists, and ending the seeded one only clears it
    // OPTIMISTICALLY — the post-success refetch re-reads the seeded doc (the
    // mocked sender never mutates it), so the block is back before the next
    // call. Two preconditions that contradict each other need two fixtures,
    // not a clever ordering.
    seedFirestore({
      [RUN_PROGRAM]: {
        weekNumber: 1,
        splitType: "upper_lower",
        goal: "recomp",
        primaryGoal: "hypertrophy",
        workouts: [
          {
            dayName: "Push",
            dayType: "upper",
            completed: false,
            skipped: false,
            exercises: [ex("i-a", "Alpha")],
          },
        ],
        runDays: [],
        settings: { autoProgression: true, smallPlates: false },
      } as unknown as Record<string, unknown>,
    });
    const hook = renderHook(() => useProgram());
    await waitFor(() => expect(hook.result.current.programState).toBeTruthy());

    await act(async () => {
      await hook.result.current.startTrainingBlock({
        focus: "strength",
        pace: "full",
        durationWeeks: 8,
        startDate: "2026-03-02",
      });
    });

    const kinds = sendProgramCommand.mock.calls.map((a) => (a[0] as any).kind);
    expect(kinds).toContain("startTrainingBlock");
  });
});

/* ─── Lift4: a block with the week's own focus changes nothing ─────────
   The reducer and this optimistic copy make the same call
   (`programCommands.js` startTrainingBlock / releaseTrainingBlock). Read
   while the server's answer is held, so what is asserted is the
   optimistic week and not the refetch that replaces it. */
describe("a block with the week's own focus changes nothing", () => {
  const PROGRAM = "users/test-user-1/programState/current";

  function seedClimbingWeek(extra: Record<string, unknown> = {}) {
    seedFirestore({
      [PROGRAM]: {
        // Current, so the loader's one-time resets leave the miss count be.
        programSchemaVersion: CURRENT_PROGRAM_SCHEMA_VERSION,
        weekNumber: 1,
        splitType: "upper_lower",
        goal: "recomp",
        primaryGoal: "strength",
        workouts: [
          {
            dayName: "Push",
            dayType: "upper",
            completed: false,
            skipped: false,
            // Mid-climb: reps above the focus's base, and a miss counted.
            exercises: [
              {
                ...ex("i-a", "Alpha"),
                reps: 7,
                baseReps: 5,
                consecutiveFailures: 1,
              },
            ],
          },
        ],
        runDays: [],
        settings: { autoProgression: true, smallPlates: false },
        ...extra,
      } as unknown as Record<string, unknown>,
    });
  }

  async function heldWhile(
    run: (
      h: ReturnType<typeof renderHook<ReturnType<typeof useProgram>, unknown>>
    ) => Promise<unknown>
  ) {
    const hook = renderHook(() => useProgram());
    await waitFor(() => expect(hook.result.current.programState).toBeTruthy());
    let release: (() => void) | undefined;
    sendProgramCommand.mockImplementation(
      () => new Promise<undefined>((r) => (release = () => r(undefined)))
    );
    let pending: Promise<unknown> | undefined;
    await act(async () => {
      pending = run(hook);
    });
    const held = hook.result.current.programState?.workouts[0].exercises[0];
    await act(async () => {
      release?.();
      await pending;
    });
    return held;
  }

  const start =
    (focus: "strength" | "hypertrophy") =>
    (hook: { result: { current: ReturnType<typeof useProgram> } }) =>
      hook.result.current.startTrainingBlock({
        focus,
        pace: "full",
        durationWeeks: 8,
        startDate: "2026-03-02",
      });

  it("starting one keeps the week's climbing reps and misses", async () => {
    seedClimbingWeek();
    const held = await heldWhile(start("strength"));
    expect(held?.reps).toBe(7);
    expect(held?.consecutiveFailures).toBe(1);
  });

  it("starting one with another focus still re-derives the week", async () => {
    seedClimbingWeek();
    const held = await heldWhile(start("hypertrophy"));
    expect(held?.reps).not.toBe(7);
  });

  it("ending one that hands back its own focus keeps the week", async () => {
    seedClimbingWeek({
      trainingBlock: {
        id: "blk",
        owned: true,
        focus: "strength",
        goalBefore: "strength",
        pace: "full",
        durationWeeks: 8,
        startDate: "2026-03-02",
      },
    });
    const held = await heldWhile((hook) =>
      hook.result.current.releaseTrainingBlock()
    );
    expect(held?.reps).toBe(7);
    expect(held?.consecutiveFailures).toBe(1);
  });
});

it.each(["functions/internal", "functions/unavailable"])(
  "reports failed, rolls back, and does not promise sync when storage refuses after %s",
  async (code) => {
    sendProgramCommand.mockRejectedValue(callableError(code));
    const hook = await mounted();
    const spy = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(() => {
        throw new DOMException("Full", "QuotaExceededError");
      });
    try {
      let outcome: unknown;
      await act(async () => {
        outcome = await hook.result.current.updateSettings({
          autoProgression: false,
        });
      });
      expect(outcome).toEqual({ status: "failed" });
      expect(hook.result.current.programState?.settings?.autoProgression).toBe(
        true
      );
      expect(outboxLength("test-user-1")).toBe(0);
      const { toast } = await import("sonner");
      expect(toast.error).toHaveBeenCalledWith(
        "Couldn’t save that change on this device. Try again.",
        expect.anything()
      );
    } finally {
      spy.mockRestore();
    }
  }
);

it("reports failed and rolls back when the command queue is full", async () => {
  const hook = await mounted();
  for (let i = 0; i < MAX_OUTBOX_ENTRIES; i++) {
    enqueueCommand("other-account", {
      kind: "applyDeloadWeek",
      commandId: `pending-${i}`,
    });
  }
  const before = localStorage.getItem("tropos.program.commandOutbox");
  sendProgramCommand.mockRejectedValue(callableError("functions/unavailable"));
  let outcome: unknown;
  await act(async () => {
    outcome = await hook.result.current.updateSettings({
      autoProgression: false,
    });
  });
  expect(outcome).toEqual({ status: "failed" });
  expect(hook.result.current.programState?.settings?.autoProgression).toBe(
    true
  );
  expect(localStorage.getItem("tropos.program.commandOutbox")).toBe(before);
  const { toast } = await import("sonner");
  expect(toast.error).toHaveBeenCalledWith(
    "Couldn’t save that change on this device. Try again.",
    expect.anything()
  );
});

/**
 * H22: "keep this focus" makes the block's focus the person's own on the
 * app's profile too. A Lift plan save builds from `profile.primaryGoal`
 * (`savedLiftPlan`); left at the focus from before the block, the next
 * save, even a kit-only one, wrote that back.
 */
describe("keeping a block's focus (H22)", () => {
  it("puts the focus on the profile, so a Lift plan save keeps it", async () => {
    seedFirestore({
      [PROGRAM]: {
        weekNumber: 9,
        splitType: "upper_lower",
        goal: "recomp",
        primaryGoal: "strength",
        workouts: [
          {
            dayName: "Push",
            dayType: "upper",
            completed: false,
            exercises: [ex("i-a", "Alpha")],
          },
        ],
        runDays: [],
        trainingBlock: {
          id: "blk1",
          owned: true,
          focus: "strength",
          pace: "standard",
          durationWeeks: 8,
          startDate: "2026-03-02",
          goalBefore: "hypertrophy",
        },
        settings: { autoProgression: true, smallPlates: false },
      } as unknown as Record<string, unknown>,
    });
    const hook = renderHook(() => useProgram());
    await waitFor(() =>
      expect(hook.result.current.programState?.trainingBlock).toBeTruthy()
    );
    stableUpdateProfile.mockClear();
    let kept = false;
    await act(async () => {
      kept = await hook.result.current.keepTrainingBlockFocus();
    });
    expect(kept).toBe(true);
    expect(stableUpdateProfile).toHaveBeenCalledWith({
      primaryGoal: "strength",
    });

    // The next Lift plan save, from the profile as the app now holds it,
    // with only the kit changed.
    const profile = {
      ...stableProfile,
      ...(stableUpdateProfile.mock.calls[0] as unknown as [object])[0],
    } as unknown as UserProfile;
    const programState = hook.result.current.programState as ProgramState;
    const saved = savedLiftPlan(profile);
    const built = buildPlan({
      ...liftPlanInput({
        profile,
        programState,
        saved,
        draft: { ...saved, equipment: "home_gym" },
        recentLayoff: "none",
        recentRuns: null,
      }),
      currentDate: "2026-05-12",
    });
    expect(built.programState.primaryGoal).toBe("strength");
  });
});

/**
 * M31c: a lighter week queued offline was held to the lift week's NUMBER
 * alone. A week with no lift trained holds the number, so the queue
 * replayed after the Monday rollover lightened the next calendar week,
 * which nobody had asked about. The command names the lift week it was
 * planned against, and the server refuses it anywhere else.
 */
describe("a lighter week queued offline (M31c)", () => {
  it("names its lift week, so a replay after a quiet week is refused", async () => {
    const hook = await mounted();
    const state = hook.result.current.programState as ProgramState;
    expect(state.liftWeekKey).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    sendProgramCommand.mockRejectedValue(
      callableError("functions/unavailable")
    );
    await act(async () => {
      await hook.result.current.applyDeloadWeek();
    });
    expect(outboxLength("test-user-1")).toBe(1);
    const queued = sendProgramCommand.mock.calls[0][0];
    expect(queued).toMatchObject({
      kind: "applyDeloadWeek",
      expectedWeekNumber: state.weekNumber,
      expectedWeekKey: state.liftWeekKey,
    });

    // Back on Monday: nothing was lifted, so the rollover held the number
    // and moved the lift week on.
    const { applyProgramCommand } = createRequire(import.meta.url)(
      "../../../../functions/lib/programCommands"
    ) as {
      applyProgramCommand: (args: Record<string, unknown>) => unknown;
    };
    const nextWeekKey = localDateString(
      addLocalDays(parseLocalDate(state.liftWeekKey as string), 7)
    );
    expect(() =>
      applyProgramCommand({
        state: { ...state, liftWeekKey: nextWeekKey },
        profile: {},
        command: queued,
        now: 1,
      })
    ).toThrow("Your training week changed since you started.");
  });
});

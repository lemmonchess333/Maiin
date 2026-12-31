// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Firestore } from "firebase/firestore";
import {
  allPaths,
  deferReads,
  pendingReads,
  releaseAllReads,
  resumeReads,
  failNextFirestore,
  readDoc,
  resetFirestore,
} from "@/test/firestoreHarness";
import type { ProgramExercise } from "@/features/program/programTypes";
import { localDateString } from "@/lib/dateHelpers";

/**
 * Finishing a lift, as both writers (a programme day and a saved routine)
 * now do it: the saved workout, the receipt and the post it can share.
 * Driven through the one Firestore fake (ADR-0009).
 */
vi.mock("firebase/firestore");
const h = vi.hoisted(() => ({
  user: { uid: "lifter" } as { uid: string } | null,
  compose: vi.fn(),
}));
vi.mock("@/lib/firebase", () => ({
  db: {},
  auth: {
    get currentUser() {
      return h.user;
    },
  },
}));
vi.mock("@/lib/shareComposer", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/shareComposer")>()),
  compose: h.compose,
}));

import {
  completeLift,
  SAVE_WAIT_MS,
  liftTotals,
  liftWorkoutExercises,
  type FinishedLift,
} from "../liftCompletion";
import { estimateLiftBurn } from "../workoutBurn";
import {
  flushQueue,
  unsyncedCounts,
  getQueueLength,
  hasQueuedWorkoutCompletion,
} from "../offlineQueue";
import { queuedShares } from "../shareComposer";

const exercise = (extra: Partial<ProgramExercise>): ProgramExercise =>
  ({
    exerciseId: "bench-press",
    name: "Bench Press",
    movementCategory: "horizontal_push",
    sets: 3,
    reps: 8,
    weight: 60,
    ...extra,
  }) as ProgramExercise;

const BENCH = exercise({});
const CURL = exercise({
  exerciseId: "curl",
  name: "Curl",
  movementCategory: "arms" as ProgramExercise["movementCategory"],
  sets: 2,
  reps: 12,
  weight: 15,
});
const PLANK = exercise({
  exerciseId: "weighted-plank",
  name: "Weighted Plank",
  movementCategory: "core" as ProgramExercise["movementCategory"],
  repUnit: "seconds",
  sets: 2,
  reps: 60,
  weight: 20,
});

const done = (reps: number, weight: number) => ({
  reps,
  weight,
  completed: true,
});

/** Started at noon two days ago: the workout belongs to that day. */
const STARTED = new Date(Date.now() - 2 * 86_400_000);
STARTED.setHours(12, 0, 0, 0);

const routineLift = (extra: Partial<FinishedLift> = {}): FinishedLift => ({
  uid: "lifter",
  author: { displayName: "Alex" },
  source: "routine",
  completionId: "c1",
  startedAt: STARTED.getTime(),
  ran: [BENCH, CURL],
  // Bench done, two of three sets; the curl left out.
  setLogs: [
    [done(8, 60), done(7, 60), { ...done(8, 60), completed: false }],
    [],
  ],
  exerciseNotes: { 0: "  Seat at 4 " },
  durationMinutes: 41,
  bodyweightKg: 80,
  title: "Bench day",
  notes: "Routine: Bench day (saved from Sam)",
  extra: { routineId: "r1", routineName: "Bench day" },
  ...extra,
});

let online: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  resetFirestore();
  localStorage.clear();
  h.user = { uid: "lifter" };
  h.compose.mockReset().mockResolvedValue(null);
  online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
});
afterEach(() => online.mockRestore());

describe("liftWorkoutExercises", () => {
  it("keeps the lift's own weight where the plan had it lighter", () => {
    const own = (ran: ProgramExercise, planned?: ProgramExercise) =>
      liftWorkoutExercises(
        [ran],
        [[done(8, ran.weight)]],
        undefined,
        undefined,
        planned && [planned]
      )[0].lighterThan;
    // Race week, or a lighter week.
    expect(own(exercise({ weight: 30, preDeloadWeight: 60 }))).toEqual({
      weightKg: 60,
      reps: 8,
    });
    // On its way back after a race or a break.
    const lowered = {
      exerciseId: "bench-press",
      from: 60,
      unit: "kg" as const,
      target: 8,
    };
    expect(
      own(exercise({ weight: 55, lowered: { ...lowered, rested: "race" } }))
    ).toEqual({ weightKg: 60, reps: 8, climbing: true });
    // "Easier today" is lighter than the plan's copy of the lift.
    expect(own(exercise({ weight: 50 }), BENCH)).toEqual({
      weightKg: 60,
      reps: 8,
      easier: true,
    });
    // Two misses say what the person can lift, and so does the plan.
    expect(own(exercise({ weight: 55, lowered }))).toBeUndefined();
    expect(own(BENCH, BENCH)).toBeUndefined();
    // Another lift's weight says nothing of this one.
    expect(own(BENCH, exercise({ ...CURL, weight: 90 }))).toBeUndefined();
  });

  it("records the sets done against the prescription, and how many were planned", () => {
    const [bench, curl] = liftWorkoutExercises(
      [BENCH, CURL],
      [[done(8, 62.5), { ...done(8, 62.5), completed: false }], []],
      { 0: " Seat at 4 ", 1: "   " }
    );
    expect(bench).toMatchObject({
      exerciseId: "bench-press",
      exerciseName: "Bench Press",
      category: "horizontal_push",
      notes: "Seat at 4",
      plannedSetCount: 3,
      sets: [
        expect.objectContaining({
          reps: 8,
          weightKg: 62.5,
          plannedReps: 8,
          plannedWeightKg: 60,
        }),
      ],
    });
    // A blank note is no note.
    expect(curl).not.toHaveProperty("notes");
    expect(curl).toMatchObject({ sets: [], plannedSetCount: 2 });
  });

  it("records the superset each grouped exercise was done in, by its slot", () => {
    const rows = liftWorkoutExercises(
      [
        { ...BENCH, instanceId: "bench-1" },
        { ...CURL, instanceId: "curl-1" },
        { ...PLANK, instanceId: "plank-1" },
      ],
      [[done(8, 60)], [done(12, 15)], [done(60, 20)]],
      undefined,
      [{ ids: ["bench-1", "curl-1"] }]
    );
    expect(rows.map((row) => row.superset)).toEqual([1, 1, undefined]);
    // An exercise done on its own carries no field at all.
    expect(rows[2]).not.toHaveProperty("superset");
  });

  it("tags no superset an exercise was skipped from, nor a partner left alone", () => {
    const slotted = [
      { ...BENCH, instanceId: "bench-1" },
      { ...CURL, instanceId: "curl-1" },
      { ...PLANK, instanceId: "plank-1" },
    ];
    // Three in a superset, the curl skipped: the other two still are one.
    const skipped = liftWorkoutExercises(
      slotted,
      [[done(8, 60)], [], [done(60, 20)]],
      undefined,
      [{ ids: ["bench-1", "curl-1", "plank-1"] }]
    );
    expect(skipped.map((row) => row.superset)).toEqual([1, undefined, 1]);
    // A pair whose partner was never started: no superset at all.
    const alone = liftWorkoutExercises(
      slotted,
      [[done(8, 60)], [{ ...done(12, 15), completed: false }], [done(60, 20)]],
      undefined,
      [{ ids: ["bench-1", "curl-1"] }]
    );
    expect(alone.map((row) => row.superset)).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
  });

  it("carries a timed hold's unit", () => {
    const [plank] = liftWorkoutExercises([PLANK], [[done(60, 20)]]);
    expect(plank.repUnit).toBe("seconds");
    expect(liftWorkoutExercises([BENCH], [[]])[0]).not.toHaveProperty(
      "repUnit"
    );
  });

  it("takes a day marked done without a session as its last attempt", () => {
    const [bench] = liftWorkoutExercises(
      [
        exercise({
          lastAttemptedWeight: 57.5,
          lastPerformance: { reps: 7 } as ProgramExercise["lastPerformance"],
        }),
      ],
      undefined
    );
    expect(bench.sets).toHaveLength(3);
    expect(bench.sets[0]).toMatchObject({ reps: 7, weightKg: 57.5 });
  });
});

describe("liftTotals", () => {
  it("counts weight moved, which a timed hold has none of", () => {
    const exercises = liftWorkoutExercises(
      [BENCH, PLANK],
      [[done(8, 60), done(8, 60)], [done(60, 20)]]
    );
    const totals = liftTotals(exercises, {
      durationMinutes: 30,
      bodyweightKg: 80,
    });
    expect(totals).toMatchObject({
      tonnageKg: 960,
      completedSetCount: 3,
      durationMinutes: 30,
    });
    expect(totals.totalCalories).toBe(
      estimateLiftBurn({
        durationMinutes: 30,
        tonnageKg: 960,
        bodyweightKg: 80,
        completedSetCount: 3,
      })
    );
  });

  it("saves three minutes a set without a clock, and burns from the sets", () => {
    const exercises = liftWorkoutExercises([BENCH], [[done(8, 60)]]);
    const totals = liftTotals(exercises, {
      durationMinutes: 0,
      bodyweightKg: 80,
    });
    expect(totals.durationMinutes).toBe(3);
    expect(totals.totalCalories).toBe(
      estimateLiftBurn({
        durationMinutes: 0,
        tonnageKg: 480,
        bodyweightKg: 80,
        completedSetCount: 1,
      })
    );
  });
});

describe("completeLift", () => {
  it("saves a routine's workout as a programme's is saved", async () => {
    const receipt = await completeLift(routineLift());
    expect(receipt).toMatchObject({
      workoutId: "routine-c1",
      syncStatus: "synced",
      committed: null,
    });
    await expect(receipt.sync).resolves.toBe("synced");
    const saved = readDoc("users/lifter/workouts/routine-c1");
    expect(saved).toMatchObject({
      date: localDateString(STARTED),
      source: "routine",
      completionId: "c1",
      routineId: "r1",
      routineName: "Bench day",
      notes: "Routine: Bench day (saved from Sam)",
      durationMinutes: 41,
      totalVolume: 8 * 60 + 7 * 60,
      burnContext: { bodyweightKg: 80 },
    });
    // D2's planned set count, which a routine's workout did not carry.
    expect(saved?.exercises).toEqual([
      expect.objectContaining({ notes: "Seat at 4", plannedSetCount: 3 }),
      expect.objectContaining({ sets: [], plannedSetCount: 2 }),
    ]);
  });

  it("offers a post of what was done, not the routine as written", async () => {
    const receipt = await completeLift(routineLift());
    await receipt.share.post();
    expect(h.compose).toHaveBeenCalledWith("lifter", {
      type: "workout",
      title: "Bench day",
      meta: ["1 exercise", "900 kg volume", "41 min"],
    });
  });

  it("posts the session's moments and its PR count; the workout keeps only its count of new bests (Soc15, App1 Q33)", async () => {
    h.compose.mockResolvedValue({ visibility: "public", caption: "" });
    // A session of its own: a post is remembered per session for the life
    // of the module (sessionPost.ts), so sharing c1 here would answer the
    // other tests' c1 posts with this one whenever it runs first.
    const receipt = await completeLift(
      routineLift({
        completionId: "c-moments",
        moments: {
          prs: [{ exercise: "Bench Press", weightKg: 60, reps: 8 }],
          streak: { before: 29, after: 30 },
          firstSession: false,
        },
      })
    );
    await receipt.share.post();
    const posted = allPaths().filter((p) => p.startsWith("activities/"));
    expect(posted).toHaveLength(1);
    expect(readDoc(posted[0])).toMatchObject({
      prCount: 1,
      moments: [
        { kind: "streak", days: 30 },
        { kind: "pr", exercise: "Bench Press", weightKg: 60, reps: 8 },
      ],
    });
    const saved = readDoc("users/lifter/workouts/routine-c-moments");
    expect(saved).not.toHaveProperty("moments");
    expect(saved).not.toHaveProperty("prCount");
    // What onWorkoutCreated awards first_pr from.
    expect(saved).toMatchObject({ newBests: 1 });
  });

  it("saves no count of new bests for a session that set none", async () => {
    await completeLift(routineLift({ moments: { prs: [] } }));
    const saved = readDoc("users/lifter/workouts/routine-c1");
    // POSITIVE anchor: the workout itself landed.
    expect(saved).toMatchObject({ source: "routine" });
    expect(saved).not.toHaveProperty("newBests");
  });

  it("waits in the offline queue, then saves", async () => {
    online.mockReturnValue(false);
    const receipt = await completeLift(routineLift());
    expect(receipt.syncStatus).toBe("queued");
    expect(receipt).not.toHaveProperty("committed");
    expect(readDoc("users/lifter/workouts/routine-c1")).toBeUndefined();
    online.mockReturnValue(true);
    const { flushQueue } = await import("@/lib/offlineQueue");
    await flushQueue({} as Firestore, "lifter");
    await expect(receipt.sync).resolves.toBe("synced");
    expect(readDoc("users/lifter/workouts/routine-c1")).toMatchObject({
      source: "routine",
    });
  });

  it("retains a failed online save for the global retry after its screen closes", async () => {
    failNextFirestore("commit", { code: "unavailable" });
    await expect(completeLift(routineLift())).rejects.toThrow();
    expect(allPaths()).toEqual([]);
    expect(getQueueLength("lifter")).toBe(1);
    expect(unsyncedCounts("lifter").failed).toBe(1);
    await flushQueue({} as Firestore, "lifter");
    expect(readDoc("users/lifter/workouts/routine-c1")).toMatchObject({
      date: localDateString(STARTED),
      durationMinutes: 41,
      notes: "Routine: Bench day (saved from Sam)",
    });
    expect(getQueueLength("lifter")).toBe(0);
    await flushQueue({} as Firestore, "lifter");
    expect(
      allPaths().filter((path) => path.includes("/workouts/"))
    ).toHaveLength(1);
  });

  it("keeps a lighter lift's own weight in the queue, on the phone's list and in the save", async () => {
    online.mockReturnValue(false);
    await completeLift(
      routineLift({ ran: [{ ...BENCH, preDeloadWeight: 120 }, CURL] })
    );
    const own = [{ lighterThan: { weightKg: 120, reps: 8 } }, {}];
    const { withQueuedWorkouts } = await import("@/lib/savedWorkouts");
    expect(withQueuedWorkouts("lifter", [], { all: true })).toMatchObject([
      { exercises: own },
    ]);
    online.mockReturnValue(true);
    const { flushQueue } = await import("@/lib/offlineQueue");
    await flushQueue({} as Firestore, "lifter");
    expect(readDoc("users/lifter/workouts/routine-c1")).toMatchObject({
      exercises: own,
    });
  });

  it("retains the exact payload before an online transaction can finish", async () => {
    deferReads();
    const saving = completeLift(routineLift());
    await vi.waitFor(() => expect(pendingReads().length).toBeGreaterThan(0));
    expect(hasQueuedWorkoutCompletion("lifter", "routine-c1")).toBe(true);
    expect(readDoc("users/lifter/workouts/routine-c1")).toBeUndefined();
    resumeReads();
    releaseAllReads();
    await expect(saving).resolves.toMatchObject({ syncStatus: "synced" });
    expect(getQueueLength("lifter")).toBe(0);
  });

  it("finishes on this phone when the server is slow, and says when it lands", async () => {
    // A gym's signal: the screen sat on "Saving workout…" until the server
    // answered, with the workout already safe in the queue.
    deferReads();
    const receipt = await completeLift(routineLift());
    expect(receipt).toMatchObject({ syncStatus: "queued", sending: true });
    expect(receipt).not.toHaveProperty("committed");
    expect(hasQueuedWorkoutCompletion("lifter", "routine-c1")).toBe(true);
    expect(readDoc("users/lifter/workouts/routine-c1")).toBeUndefined();
    resumeReads();
    releaseAllReads();
    await expect(receipt.sync).resolves.toBe("synced");
    expect(readDoc("users/lifter/workouts/routine-c1")).toBeDefined();
    expect(getQueueLength("lifter")).toBe(0);
  });

  it("says a slow save failed, and keeps it for the retry", async () => {
    deferReads();
    const receipt = await completeLift(routineLift());
    failNextFirestore("commit", { code: "unavailable" });
    resumeReads();
    releaseAllReads();
    await expect(receipt.sync).resolves.toBe("failed");
    expect(unsyncedCounts("lifter").failed).toBe(1);
  });

  it("posts a workout still being sent once it has landed", async () => {
    deferReads();
    const receipt = await completeLift(
      routineLift({ completionId: "slow-post" })
    );
    const posting = receipt.share.post({ visibility: "public", caption: "" });
    const posts = () =>
      allPaths().filter((path) => path.startsWith("activities/"));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(posts()).toEqual([]);
    resumeReads();
    releaseAllReads();
    await expect(posting).resolves.toMatchObject({ status: "posted" });
    expect(posts()).toHaveLength(1);
    // The workout holds the link its post is deleted by.
    expect(readDoc("users/lifter/workouts/routine-slow-post")).toMatchObject({
      sharedActivityId: posts()[0].slice("activities/".length),
    });
  });

  it("keeps the post of a slow save that failed, to go when it is sent again", async () => {
    deferReads();
    const receipt = await completeLift(
      routineLift({ completionId: "slow-fail" })
    );
    const posting = receipt.share.post({ visibility: "public", caption: "" });
    failNextFirestore("commit", { code: "unavailable" });
    resumeReads();
    releaseAllReads();
    // As a workout finished offline: both wait on the phone.
    await expect(posting).resolves.toEqual({
      status: "queued",
      visibility: "public",
    });
    expect(allPaths()).toEqual([]);
    expect(queuedShares("lifter")).toHaveLength(1);
    expect(hasQueuedWorkoutCompletion("lifter", "routine-slow-fail")).toBe(
      true
    );
  });

  it("waits for the server when this phone could not keep the workout", async () => {
    const storage = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(() => {
        throw new DOMException("Storage is full", "QuotaExceededError");
      });
    try {
      deferReads();
      let answered = false;
      const saving = completeLift(routineLift()).finally(() => {
        answered = true;
      });
      await new Promise((resolve) => setTimeout(resolve, SAVE_WAIT_MS + 100));
      expect(answered).toBe(false);
      resumeReads();
      releaseAllReads();
      await expect(saving).resolves.toMatchObject({ syncStatus: "synced" });
    } finally {
      storage.mockRestore();
    }
  });

  it("still saves online when the browser refuses recovery storage", async () => {
    const storage = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(() => {
        throw new DOMException("Storage is full", "QuotaExceededError");
      });
    try {
      await expect(completeLift(routineLift())).resolves.toMatchObject({
        syncStatus: "synced",
      });
      expect(readDoc("users/lifter/workouts/routine-c1")).toBeDefined();
    } finally {
      storage.mockRestore();
    }
  });

  it("keeps a failed online completion scoped to its original account", async () => {
    failNextFirestore("commit", { code: "unavailable" });
    await expect(completeLift(routineLift())).rejects.toThrow();
    h.user = { uid: "other-account" };
    await flushQueue({} as Firestore, "other-account");
    expect(allPaths()).toEqual([]);
    expect(unsyncedCounts("other-account").failed).toBe(0);
    expect(unsyncedCounts("lifter").failed).toBe(1);
    h.user = { uid: "lifter" };
    await flushQueue({} as Firestore, "lifter");
    expect(readDoc("users/lifter/workouts/routine-c1")).toBeDefined();
  });

  it("queues nothing for an account no longer signed in, offline too", async () => {
    // The queue takes whatever account it is given; the check is here.
    online.mockReturnValue(false);
    h.user = { uid: "someone-else" };
    await expect(completeLift(routineLift())).rejects.toThrow(/Sign in/);
    const { hasQueuedWorkoutCompletion } = await import("@/lib/offlineQueue");
    expect(hasQueuedWorkoutCompletion("lifter", "routine-c1")).toBe(false);
  });

  it("saves nothing for an account that is no longer signed in", async () => {
    h.user = { uid: "someone-else" };
    await expect(completeLift(routineLift())).rejects.toThrow(/Sign in/);
    expect(allPaths()).toEqual([]);
  });
});

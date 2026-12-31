/**
 * `deleteLoggedSession` — ADR-0012's client half.
 *
 * Two properties worth holding, both about ORDER and both invisible in a
 * happy-path test:
 *
 *   1. A shared feed post is deleted BEFORE the session. The reverse order
 *      strands the post when the second delete fails, and the post is the
 *      half the user cannot clear by retrying — nothing in the app deletes
 *      an activity on its own, and the session it was reachable from is
 *      already gone.
 *   2. The session is not deleted when the post delete fails. A retry then
 *      repeats the whole thing rather than resuming from a half-state.
 *
 * Driven through the one Firestore fake (ADR-0009) rather than spies on
 * `deleteDoc`, so the assertions are about documents that did or did not
 * survive, not about which functions were called with what.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("firebase/firestore");
const queueHealthWorkoutDeletion = vi.hoisted(() => vi.fn(() => true));
const reconcilePendingHealthExports = vi.hoisted(() =>
  vi.fn(() => Promise.resolve())
);
vi.mock("@/lib/healthWorkoutExport", () => ({
  queueHealthWorkoutDeletion,
  reconcilePendingHealthExports,
}));

import {
  resetFirestore,
  seedFirestore,
  allPaths,
  writeLog,
  failNextFirestore,
  unfiredFailures,
  readDoc,
} from "@/test/firestoreHarness";
import { deleteLoggedSession } from "@/lib/sessionDelete";
import {
  forgetPlacingHistory,
  holdRunHistory,
  placingHistory,
} from "@/lib/runPlacingHistory";

/** Deletes only, in the order they were applied. */
function deletions(): string[] {
  return writeLog()
    .filter((w) => w.op === "delete")
    .map((w) => w.path);
}

beforeEach(() => {
  queueHealthWorkoutDeletion.mockReset();
  queueHealthWorkoutDeletion.mockReturnValue(true);
  reconcilePendingHealthExports.mockClear();
  resetFirestore();
  seedFirestore({
    "users/u1/workouts/w-1": { date: "2026-08-05", totalVolume: 6000 },
    "users/u1/runs/r-1": { date: "2026-08-05", distance: 6000 },
    "activities/act-1": { authorId: "u1", type: "workout" },
  });
});

describe("deleteLoggedSession", () => {
  it("deletes a workout document", async () => {
    await deleteLoggedSession({ uid: "u1", kind: "workout", id: "w-1" });
    expect(allPaths()).not.toContain("users/u1/workouts/w-1");
    // The run is untouched — the id alone does not pick the collection.
    expect(allPaths()).toContain("users/u1/runs/r-1");
  });

  it("deletes a run from the runs subcollection", async () => {
    // Pinned separately because the collection is chosen by `kind`, and a
    // mapping bug would delete from the wrong subcollection and still
    // resolve: deleting a document that does not exist is not an error in
    // Firestore, so the caller sees success either way.
    await deleteLoggedSession({ uid: "u1", kind: "run", id: "r-1" });
    expect(allPaths()).not.toContain("users/u1/runs/r-1");
    expect(allPaths()).toContain("users/u1/workouts/w-1");
    expect(queueHealthWorkoutDeletion).toHaveBeenCalledWith("u1", "r-1");
  });

  describe("a deleted run's shoe", () => {
    const run = (more: Record<string, unknown> = {}) => ({
      "users/u1/runs/r-1": {
        date: "2026-08-05",
        distance: 6000,
        duration: 1800,
        shoeId: "s-1",
        ...more,
      },
    });
    const shoe = (more: Record<string, unknown> = {}) => ({
      "users/u1/shoes/s-1": {
        totalKm: 512,
        maxKm: 600,
        alert85Shown: true,
        alert100Shown: false,
        ...more,
      },
    });
    const remove = () =>
      deleteLoggedSession({ uid: "u1", kind: "run", id: "r-1" });

    it("gives the run's distance back, and its warning with it", async () => {
      seedFirestore({ ...run(), ...shoe() });
      await remove();
      expect(allPaths()).not.toContain("users/u1/runs/r-1");
      expect(readDoc("users/u1/shoes/s-1")).toMatchObject({
        totalKm: 506,
        alert85Shown: false,
      });
    });

    it("leaves the pair alone when the run never counted, or it is retired", async () => {
      seedFirestore({ ...run({ isInvalid: true }), ...shoe() });
      await remove();
      expect(readDoc("users/u1/shoes/s-1")?.totalKm).toBe(512);
      seedFirestore({ ...run(), ...shoe({ retired: true }) });
      await remove();
      expect(readDoc("users/u1/shoes/s-1")?.totalKm).toBe(512);
    });

    it("still deletes the run when its shoe cannot be read", async () => {
      seedFirestore({ ...run(), ...shoe() });
      failNextFirestore("getDoc", { path: "users/u1/shoes/s-1" });
      await remove();
      expect(unfiredFailures()).toEqual([]);
      expect(allPaths()).not.toContain("users/u1/runs/r-1");
    });
  });

  it("takes a deleted run out of the history a run's page ranks against", async () => {
    forgetPlacingHistory();
    const at = new Date(2026, 7, 5);
    holdRunHistory(
      "u1",
      [
        { id: "r-1", completedAt: at, distance: 6000 },
        { id: "r-2", completedAt: at, distance: 5000 },
      ],
      true
    );
    await deleteLoggedSession({ uid: "u1", kind: "run", id: "r-1" });
    // POSITIVE anchor: the run itself is gone from the store.
    expect(allPaths()).not.toContain("users/u1/runs/r-1");
    expect(placingHistory("u1")?.runs.map((run) => run.id)).toEqual(["r-2"]);
    expect(placingHistory("u1")?.known).toBe(true);
  });

  it("retains a run when its Health cleanup intent cannot be stored", async () => {
    queueHealthWorkoutDeletion.mockReturnValue(false);
    await expect(
      deleteLoggedSession({ uid: "u1", kind: "run", id: "r-1" })
    ).rejects.toThrow("Apple Health cleanup");
    expect(allPaths()).toContain("users/u1/runs/r-1");
    expect(deletions()).toEqual([]);
  });

  it("deletes a linked feed post BEFORE the session", async () => {
    await deleteLoggedSession({
      uid: "u1",
      kind: "workout",
      id: "w-1",
      sharedActivityId: "act-1",
    });
    expect(deletions()).toEqual(["activities/act-1", "users/u1/workouts/w-1"]);
  });

  it("leaves the session in place when the post delete fails", async () => {
    failNextFirestore("deleteDoc", { path: "activities/act-1" });

    await expect(
      deleteLoggedSession({
        uid: "u1",
        kind: "workout",
        id: "w-1",
        sharedActivityId: "act-1",
      })
    ).rejects.toBeTruthy();

    // The failure actually fired — without this the test would pass just
    // as happily against a typo'd path, exercising the happy path and
    // asserting nothing.
    expect(unfiredFailures()).toEqual([]);
    // The session survived, so the user's retry is a plain repeat rather
    // than a resume from a half-deleted state.
    expect(allPaths()).toContain("users/u1/workouts/w-1");
  });

  it("a failed workout delete leaves the best-lift map as it was", async () => {
    // One batch: the delete and the map's invalidation land together or
    // not at all, so a retry starts from the same state.
    seedFirestore({ "users/u1/stats/prMap": { revision: 2, map: {} } });
    failNextFirestore("commit");

    await expect(
      deleteLoggedSession({ uid: "u1", kind: "workout", id: "w-1" })
    ).rejects.toBeTruthy();

    expect(unfiredFailures()).toEqual([]);
    expect(allPaths()).toContain("users/u1/workouts/w-1");
    expect(readDoc("users/u1/stats/prMap")).toEqual({ revision: 2, map: {} });
  });

  it("touches no activity when the session was never shared", async () => {
    await deleteLoggedSession({
      uid: "u1",
      kind: "run",
      id: "r-1",
      sharedActivityId: null,
    });
    expect(deletions()).toEqual(["users/u1/runs/r-1"]);
    expect(allPaths()).toContain("activities/act-1");
  });
});

/**
 * `recordSharedActivity` — the other half of the same contract: what
 * `deleteLoggedSession` READS, every share path WRITES through this one
 * helper. It existed as three inline copies (both workout save-composers
 * and the share sheet) while the run path and the offline drain wrote
 * nothing — so a shared run, or any session shared offline, stranded its
 * post on delete: the copy said "your post stays" because the link that
 * would let the delete clear it was never recorded.
 */
describe("recordSharedActivity", () => {
  it("links a run to its post — the side that never wrote the marker", async () => {
    const { recordSharedActivity } = await import("@/lib/sessionDelete");
    await recordSharedActivity("u1", { kind: "run", id: "r-1" }, "act-9");
    const write = writeLog().find(
      (w) => w.path === "users/u1/runs/r-1" && w.op === "update"
    );
    expect(write).toBeTruthy();
    expect(write?.data).toEqual({ sharedActivityId: "act-9" });
  });

  it("links a workout to its post", async () => {
    const { recordSharedActivity } = await import("@/lib/sessionDelete");
    await recordSharedActivity("u1", { kind: "workout", id: "w-1" }, "act-9");
    expect(
      writeLog().some(
        (w) => w.path === "users/u1/workouts/w-1" && w.op === "update"
      )
    ).toBe(true);
  });

  it("swallows a failed marker write — the post must never cost the save", async () => {
    /* Every caller depends on this contract: the marker rides AFTER a
       successful post (and after a successful save), so a helper that
       rethrew would turn a cosmetic failure into a failed share — or in
       the drain, re-queue a post that already landed and duplicate it on
       the next drain. */
    const { recordSharedActivity } = await import("@/lib/sessionDelete");
    failNextFirestore("updateDoc", { path: "users/u1/runs/r-1" });
    await expect(
      recordSharedActivity("u1", { kind: "run", id: "r-1" }, "act-9")
    ).resolves.toBeUndefined();
    // The failure DID fire and was absorbed — an unfired arm would mean
    // this test silently exercised the happy path.
    expect(unfiredFailures()).toEqual([]);
  });
});

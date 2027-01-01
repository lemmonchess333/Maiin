// @vitest-environment jsdom — needs DOM/storage APIs; the rest of this directory runs in the fast node environment (audit batch 2).
import { describe, it, expect, beforeEach, vi } from "vitest";
import { Timestamp } from "firebase/firestore";
import {
  queueWrite,
  queueBehindWaitingSave,
  queueDurableWrite,
  queueDurableWritesBatch,
  queueWorkoutCompletion,
  discardRefusedSaves,
  unsyncedCounts,
  getQueueLength,
  pendingDocumentWrites,
  flushQueue,
  safeSave,
  safeMerge,
} from "../offlineQueue";
import {
  resetFirestore,
  readDoc,
  failNextFirestore,
  unfiredFailures,
  writeLog,
  deferWrites,
  resumeWrites,
  pendingWrites,
  releaseAllWrites,
} from "@/test/firestoreHarness";

vi.mock("firebase/firestore");
const { auth } = vi.hoisted(() => ({
  auth: { currentUser: { uid: "user-a" } as { uid: string } | null },
}));
vi.mock("@/lib/firebase", () => ({ auth, db: {} }));
const { clearCompletedWorkoutDraft } = vi.hoisted(() => ({
  clearCompletedWorkoutDraft: vi.fn(),
}));
vi.mock("@/hooks/useWorkoutDraft", () => ({ clearCompletedWorkoutDraft }));

/** Ids the fake mints for `doc(collectionRef)` — the client-minted-id
 *  shape these tests pin. */
const GENERATED_ID = /^fake-id-\d+$/;

/**
 * MIGRATED off the inline SDK factory 2026-07-26 (ADR-0009: one fake).
 *
 * The queue was filed under BROAD SDK SURFACE, but it only ever touched
 * `collection` / `doc` / `addDoc` / `setDoc` — all long since covered.
 * What the inline factory really carried was a hand-rolled id minter
 * (`gen-N`) reimplementing the fake's `nextId()`, which is why the
 * client-minted-id assertions were written against `/gen-\d+$/`: a
 * pattern only the stub could ever produce.
 *
 * Failure injection moves to `failNextFirestore`, so a flush failure is
 * raised by the same layer that stores the successes — the previous
 * `mockRejectedValueOnce` could disagree with the store about what
 * landed.
 */
// Mock errorReporting to avoid transitive Firebase dependency
vi.mock("@/lib/errorReporting", () => ({
  captureError: vi.fn(),
}));

// Mock crypto.randomUUID
vi.stubGlobal("crypto", { randomUUID: () => "test-uuid-" + Math.random() });

const UID_A = "user-a";
const UID_B = "user-b";

/** jsdom's own, before any test below says what the connection is. */
const realNavigator = navigator;

describe("offlineQueue", () => {
  beforeEach(() => {
    // A test that went offline leaves the next one offline otherwise, and
    // the next one differs each night in the shuffled run.
    vi.stubGlobal("navigator", realNavigator);
    resetFirestore();
    localStorage.clear();
    auth.currentUser = { uid: UID_A };
  });

  it.each([null, { uid: UID_B }])(
    "keeps an old flush queued when the current account is %j",
    async (currentUser) => {
      queueWrite(
        UID_A,
        `users/${UID_A}/logs`,
        { calories: 100 },
        "2026-09-07",
        true
      );
      auth.currentUser = currentUser;
      expect(
        await flushQueue({} as Parameters<typeof flushQueue>[0], UID_A)
      ).toBe(0);
      expect(writeLog()).toEqual([]);
      expect(getQueueLength(UID_A)).toBe(1);
      auth.currentUser = { uid: UID_A };
      expect(
        await flushQueue({} as Parameters<typeof flushQueue>[0], UID_A)
      ).toBe(1);
      expect(getQueueLength(UID_A)).toBe(0);
    }
  );

  it("stops between writes when the account changes during an acknowledgement", async () => {
    queueWrite(UID_A, `users/${UID_A}/logs`, { calories: 100 }, "first", true);
    queueWrite(UID_A, `users/${UID_A}/logs`, { calories: 200 }, "second", true);
    deferWrites();
    const flushing = flushQueue({} as Parameters<typeof flushQueue>[0], UID_A);
    await vi.waitFor(() =>
      expect(pendingWrites()).toEqual([`users/${UID_A}/logs/first`])
    );
    auth.currentUser = { uid: UID_B };
    resumeWrites();
    releaseAllWrites();
    expect(await flushing).toBe(1);
    expect(writeLog().map((w) => w.path)).toEqual([
      `users/${UID_A}/logs/first`,
    ]);
    expect(getQueueLength(UID_A)).toBe(1);
    auth.currentUser = { uid: UID_A };
    expect(
      await flushQueue({} as Parameters<typeof flushQueue>[0], UID_A)
    ).toBe(1);
  });

  it("starts with empty queue", () => {
    expect(getQueueLength()).toBe(0);
  });

  it("queues a write and increments length", () => {
    queueWrite(UID_A, "users/abc/meals", { name: "chicken" });
    expect(getQueueLength()).toBe(1);
  });

  it("queues multiple writes", () => {
    queueWrite(UID_A, "users/abc/meals", { name: "chicken" });
    queueWrite(UID_A, "users/abc/meals", { name: "rice" });
    queueWrite(UID_A, "users/abc/workouts", { type: "push" });
    expect(getQueueLength()).toBe(3);
  });

  it("queues write with docId and merge flag", () => {
    queueWrite(UID_A, "users/abc", { name: "updated" }, "profile", true);
    expect(getQueueLength()).toBe(1);
    const stored = JSON.parse(
      localStorage.getItem("tropos_offline_queue") || "[]"
    );
    expect(stored[0].docId).toBe("profile");
    expect(stored[0].merge).toBe(true);
    expect(stored[0].uid).toBe(UID_A);
  });

  it.each([false, true])(
    "preserves SDK timestamps when a merge is queued (initially online: %s)",
    async (online) => {
      const originalNavigator = navigator;
      vi.stubGlobal("navigator", { onLine: online });
      try {
        const stamp = new Timestamp(1_800_000_000, 123_456_789);
        const path = `users/${UID_A}/logs/2026-10-23`;
        if (online) failNextFirestore("setDoc", { path, code: "unavailable" });
        const db = {} as Parameters<typeof safeMerge>[0];
        await safeMerge(db, UID_A, `users/${UID_A}/logs`, "2026-10-23", {
          date: "2026-10-23",
          meals: 2,
          createdAt: stamp,
          nested: { times: [stamp] },
        });
        expect(getQueueLength(UID_A)).toBe(1);
        expect(unfiredFailures()).toEqual([]);

        vi.stubGlobal("navigator", { onLine: true });
        expect(await flushQueue(db, UID_A)).toBe(1);
        const saved = readDoc(path)!;
        expect(saved.createdAt).toBeInstanceOf(Timestamp);
        expect(saved.createdAt).toEqual(stamp);
        expect(saved.nested).toEqual({ times: [stamp] });
        expect(getQueueLength(UID_A)).toBe(0);
      } finally {
        vi.stubGlobal("navigator", originalNavigator);
      }
    }
  );

  it("retains JSON serialization for non-Timestamp class values", async () => {
    const date = new Date("2026-10-23T10:30:00.123Z");
    queueWrite(
      UID_A,
      `users/${UID_A}/logs`,
      { metadata: { capturedAt: date } },
      "date-json",
      true
    );
    await flushQueue({} as Parameters<typeof flushQueue>[0], UID_A);
    expect(readDoc(`users/${UID_A}/logs/date-json`)).toMatchObject({
      metadata: { capturedAt: date.toISOString() },
    });
  });

  it("flushes only this user's items on success", async () => {
    queueWrite(UID_A, "users/abc/meals", { name: "chicken" });
    queueWrite(UID_A, "users/abc/meals", { name: "rice" });

    const mockDb = {} as Parameters<typeof flushQueue>[0];
    const count = await flushQueue(mockDb, UID_A);

    expect(count).toBe(2);
    expect(getQueueLength()).toBe(0);
  });

  it("returns 0 when flushing empty queue", async () => {
    const mockDb = {} as Parameters<typeof flushQueue>[0];
    const count = await flushQueue(mockDb, UID_A);
    expect(count).toBe(0);
  });

  it("keeps failed items in queue after flush", async () => {
    queueWrite(UID_A, "users/abc/meals", { name: "chicken" });
    queueWrite(UID_A, "users/abc/meals", { name: "will-fail" });

    // One of the two writes fails. Which one is immaterial to the
    // contract under test — a partial flush must retire exactly the
    // items that landed and leave the rest queued.
    failNextFirestore("addDoc", {
      path: "users/abc/meals",
      code: "unavailable",
    });

    const mockDb = {} as Parameters<typeof flushQueue>[0];
    const count = await flushQueue(mockDb, UID_A);

    // Assert the injected failure actually fired — a path typo would
    // otherwise leave this quietly exercising a clean flush.
    expect(unfiredFailures()).toEqual([]);
    expect(count).toBe(1);
    expect(getQueueLength()).toBe(1);
  });

  it("handles corrupted localStorage gracefully", () => {
    localStorage.setItem("tropos_offline_queue", "not-json{{{");
    expect(getQueueLength()).toBe(0);
    expect(() =>
      queueDurableWrite(UID_A, `users/${UID_A}/runs`, "new", {})
    ).toThrow();
    expect(localStorage.getItem("tropos_offline_queue")).toBe("not-json{{{");
  });

  it.each(["run", "import", "workout", "daily log"])(
    "does not replace a saved meal on a failed read while adding a %s",
    async (kind) => {
      const meals = `users/${UID_A}/meals`;
      const runs = `users/${UID_A}/runs`;
      const db = {} as Parameters<typeof flushQueue>[0];
      queueDurableWrite(UID_A, meals, "mine", { foodName: "Oats" });
      queueDurableWrite(UID_B, `users/${UID_B}/meals`, "theirs", {});
      const before = localStorage.getItem("tropos_offline_queue");
      const read = vi
        .spyOn(Storage.prototype, "getItem")
        .mockImplementation(() => {
          throw new DOMException("read blocked", "SecurityError");
        });
      try {
        // Render-only consumers still have a safe fallback.
        expect(getQueueLength(UID_A)).toBe(0);
        expect(() => {
          if (kind === "run") return queueDurableWrite(UID_A, runs, "r", {});
          if (kind === "import")
            return queueDurableWritesBatch(UID_A, [
              { collectionPath: runs, docId: "r", data: {} },
            ]);
          if (kind === "workout")
            return queueWorkoutCompletion(db, UID_A, "w", {
              completionId: "new",
            });
          queueWrite(UID_A, `users/${UID_A}/logs`, {}, "today");
        }).toThrow();
      } finally {
        read.mockRestore();
      }
      expect(localStorage.getItem("tropos_offline_queue")).toBe(before);
      queueDurableWrite(UID_A, runs, "r", { distance: 5000 });
      expect(await flushQueue(db, UID_A)).toBe(2);
      expect(readDoc(`${meals}/mine`)?.foodName).toBe("Oats");
      expect(readDoc(`${runs}/r`)?.distance).toBe(5000);
      expect(getQueueLength(UID_B)).toBe(1);
    }
  );

  it("retiring a write cannot also retire another account's equal id", async () => {
    const key = "tropos_offline_queue";
    queueDurableWrite(UID_A, `users/${UID_A}/meals`, "meal-a", {});
    queueDurableWrite(UID_B, `users/${UID_B}/runs`, "run-b", {});
    const entries = JSON.parse(localStorage.getItem(key)!);
    entries[1].id = entries[0].id;
    localStorage.setItem(key, JSON.stringify(entries));
    expect(
      await flushQueue({} as Parameters<typeof flushQueue>[0], UID_A)
    ).toBe(1);
    expect(getQueueLength(UID_A)).toBe(0);
    expect(getQueueLength(UID_B)).toBe(1);
  });

  it("only flushes items belonging to the given uid", async () => {
    queueWrite(UID_A, "users/abc/meals", { name: "chicken" });
    queueWrite(UID_B, "users/bcd/meals", { name: "tofu" });
    queueWrite(UID_A, "users/abc/meals", { name: "rice" });

    const mockDb = {} as Parameters<typeof flushQueue>[0];
    const count = await flushQueue(mockDb, UID_A);

    // Only UID_A's two items flushed; UID_B's item still in queue.
    expect(count).toBe(2);
    expect(getQueueLength()).toBe(1);
    expect(getQueueLength(UID_B)).toBe(1);
    expect(getQueueLength(UID_A)).toBe(0);
  });

  /**
   * The flush is a read-modify-write across a network round trip, and
   * `queueWrite` is a synchronous localStorage write — so anything the
   * user logs while the queue is draining lands in the middle of it.
   *
   * `deferWrites` is what makes that expressible: it holds the flush
   * suspended exactly where a real in-flight write would be, so the
   * interleaving is constructed rather than raced for. Without it the
   * test would depend on the mock's microtask depth, which is not a
   * property anyone should be pinning.
   */
  describe("a write queued DURING a flush", () => {
    it("survives the flush that was already in progress", async () => {
      queueWrite(UID_A, "users/abc/meals", { name: "chicken" }, "meal-1");

      deferWrites();
      const mockDb = {} as Parameters<typeof flushQueue>[0];
      const flushing = flushQueue(mockDb, UID_A);
      // Prove the flush really is suspended mid-write before continuing —
      // otherwise this test could assert an interleaving that never
      // happened and pass for the wrong reason.
      await vi.waitFor(() =>
        expect(pendingWrites()).toEqual(["users/abc/meals/meal-1"])
      );

      // The user logs something while the queue is draining.
      queueWrite(UID_A, "users/abc/meals", { name: "rice" }, "meal-2");

      resumeWrites();
      releaseAllWrites();
      expect(await flushing).toBe(1);

      // meal-1 flushed and retired; meal-2 must still be queued. It was
      // silently destroyed before the flush subtracted rather than
      // overwriting.
      expect(getQueueLength(UID_A)).toBe(1);
      const stored = JSON.parse(
        localStorage.getItem("tropos_offline_queue") || "[]"
      );
      expect(stored.map((q: { docId: string }) => q.docId)).toEqual(["meal-2"]);
    });

    it("is flushed by the NEXT flush, not stranded", async () => {
      // The queue surviving is only half of it — a survivor nothing ever
      // drains is a leak with extra steps.
      queueWrite(UID_A, "users/abc/meals", { name: "chicken" }, "meal-1");

      deferWrites();
      const mockDb = {} as Parameters<typeof flushQueue>[0];
      const flushing = flushQueue(mockDb, UID_A);
      await vi.waitFor(() => expect(pendingWrites()).toHaveLength(1));
      queueWrite(UID_A, "users/abc/meals", { name: "rice" }, "meal-2");
      resumeWrites();
      releaseAllWrites();
      await flushing;

      expect(await flushQueue(mockDb, UID_A)).toBe(1);
      expect(getQueueLength(UID_A)).toBe(0);
      expect(writeLog().map((w) => w.path)).toContain("users/abc/meals/meal-2");
    });

    it("leaves a failed item queued without stranding a mid-flush write", async () => {
      // Both preservation paths at once: the old code carried failures
      // forward in an explicit `remaining` list, and subtracting has to
      // keep them by never removing them.
      queueWrite(UID_A, "users/abc/meals", { name: "chicken" }, "meal-1");
      queueWrite(UID_A, "users/abc/meals", { name: "will-fail" }, "meal-2");
      failNextFirestore("setDoc", {
        path: "users/abc/meals/meal-2",
        code: "unavailable",
      });

      deferWrites();
      const mockDb = {} as Parameters<typeof flushQueue>[0];
      const flushing = flushQueue(mockDb, UID_A);
      await vi.waitFor(() =>
        expect(pendingWrites()).toEqual(["users/abc/meals/meal-1"])
      );
      queueWrite(UID_A, "users/abc/meals", { name: "rice" }, "meal-3");

      resumeWrites();
      releaseAllWrites();
      // meal-1 landed, meal-2 rejected at issue.
      expect(await flushing).toBe(1);

      expect(unfiredFailures()).toEqual([]);
      const stored = JSON.parse(
        localStorage.getItem("tropos_offline_queue") || "[]"
      );
      expect(stored.map((q: { docId: string }) => q.docId).sort()).toEqual([
        "meal-2",
        "meal-3",
      ]);
    });

    it("does not resurrect another user's item it never touched", async () => {
      queueWrite(UID_A, "users/abc/meals", { name: "chicken" }, "meal-1");
      queueWrite(UID_B, "users/bcd/meals", { name: "tofu" }, "meal-b");

      const mockDb = {} as Parameters<typeof flushQueue>[0];
      expect(await flushQueue(mockDb, UID_A)).toBe(1);
      expect(getQueueLength(UID_A)).toBe(0);
      expect(getQueueLength(UID_B)).toBe(1);
    });
  });

  /**
   * `AppRoutes` calls `flushQueue` on BOTH the auth-user change and the
   * `online` event, and signing in while already online fires the two
   * within a tick — so overlapping flushes are the ordinary case.
   */
  describe("overlapping flushes", () => {
    it("replays each queued item exactly once", async () => {
      queueWrite(UID_A, "users/abc/meals", { name: "chicken" }, "meal-1");
      queueWrite(UID_A, "users/abc/meals", { name: "rice" }, "meal-2");

      const mockDb = {} as Parameters<typeof flushQueue>[0];
      const [first, second] = await Promise.all([
        flushQueue(mockDb, UID_A),
        flushQueue(mockDb, UID_A),
      ]);

      // The second waits, re-reads, and finds nothing left to do.
      expect(first + second).toBe(2);
      expect(getQueueLength(UID_A)).toBe(0);
      // Two items, two writes — not four. Unserialised, both flushes
      // replay the same snapshot.
      expect(writeLog()).toHaveLength(2);
    });

    it("keeps running after a flush whose write rejects", async () => {
      // A rejected pass must not break the chain for every later one.
      queueWrite(UID_A, "users/abc/meals", { name: "will-fail" }, "meal-1");
      failNextFirestore("setDoc", {
        path: "users/abc/meals/meal-1",
        code: "unavailable",
      });

      const mockDb = {} as Parameters<typeof flushQueue>[0];
      expect(await flushQueue(mockDb, UID_A)).toBe(0);
      expect(unfiredFailures()).toEqual([]);

      // Same item, no failure armed this time.
      expect(await flushQueue(mockDb, UID_A)).toBe(1);
      expect(getQueueLength(UID_A)).toBe(0);
    });
  });

  describe("queueBehindWaitingSave", () => {
    const db = {} as Parameters<typeof flushQueue>[0];
    const RUNS = `users/${UID_A}/runs`;
    const saysOffline = () =>
      vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);

    it("queues the change behind the save, and both land in order", async () => {
      const offline = saysOffline();
      queueDurableWrite(UID_A, RUNS, "r-1", { distance: 5000, name: "Run" });
      expect(
        queueBehindWaitingSave(db, UID_A, RUNS, "r-1", { name: "Hills" })
      ).toBe(true);
      expect(readDoc(`${RUNS}/r-1`)).toBeUndefined();
      offline.mockRestore();
      await flushQueue(db, UID_A);
      expect(readDoc(`${RUNS}/r-1`)).toMatchObject({
        distance: 5000,
        name: "Hills",
      });
      expect(pendingDocumentWrites(UID_A, RUNS)).toEqual([]);
    });

    it("starts the send itself when there is a connection", async () => {
      queueDurableWrite(UID_A, RUNS, "r-1", { distance: 5000 });
      queueBehindWaitingSave(db, UID_A, RUNS, "r-1", { name: "Hills" });
      await vi.waitFor(() =>
        expect(readDoc(`${RUNS}/r-1`)).toMatchObject({
          distance: 5000,
          name: "Hills",
        })
      );
    });

    it.each([
      ["the document is in the account already", RUNS, "r-2", UID_A],
      ["another document waits", RUNS, "r-3", UID_A],
      ["another account's document waits", RUNS, "r-1", UID_B],
      ["another collection's waits", `users/${UID_A}/workouts`, "r-1", UID_A],
    ])("queues nothing and says so when %s", (_why, path, id, uid) => {
      const offline = saysOffline();
      queueDurableWrite(UID_A, RUNS, "r-1", { distance: 5000 });
      expect(queueBehindWaitingSave(db, uid, path, id, { name: "x" })).toBe(
        false
      );
      expect(getQueueLength(UID_A) + getQueueLength(UID_B)).toBe(1);
      offline.mockRestore();
    });
  });

  it("ignores a stored entry that names no account", () => {
    localStorage.setItem(
      "tropos_offline_queue",
      JSON.stringify([
        {
          id: "no-uid-1",
          collectionPath: "meals",
          data: { foo: 1 },
          timestamp: 0,
        },
        {
          id: "tagged-1",
          uid: UID_A,
          collectionPath: "meals",
          data: { foo: 2 },
          timestamp: 0,
        },
      ])
    );
    // Filtered out on read: counted as if it never existed.
    expect(getQueueLength()).toBe(1);
    expect(getQueueLength(UID_A)).toBe(1);
  });

  // ── CORE-01: idempotent creates + accountable quota handling ──
  /**
   * A save the rules refuse for good (or one Firestore cannot store) fails
   * the same way on every flush. Every failure used to stop the flush, so
   * one such meal kept every meal, run and edit behind it on the phone.
   */
  describe("a save the rules refuse for good", () => {
    const meals = `users/${UID_A}/meals`;
    const db = {} as Parameters<typeof flushQueue>[0];
    beforeEach(() => vi.stubGlobal("navigator", { onLine: true }));

    it("syncs what is queued behind it, and keeps it as needing attention", async () => {
      queueDurableWrite(UID_A, meals, "refused", { foodName: "Oats" });
      queueDurableWrite(UID_A, meals, "fine", { foodName: "Eggs" });
      failNextFirestore("commit", { code: "permission-denied" });

      expect(await flushQueue(db, UID_A)).toBe(1);
      expect(unfiredFailures()).toEqual([]);
      expect(readDoc(`${meals}/fine`)?.foodName).toBe("Eggs");
      expect(readDoc(`${meals}/refused`)).toBeUndefined();
      expect(pendingDocumentWrites(UID_A, meals).map((w) => w.id)).toEqual([
        "refused",
      ]);
      expect(unsyncedCounts(UID_A).refused).toBe(1);
    });

    it("holds a later change to the same document behind it", async () => {
      queueDurableWrite(UID_A, meals, "refused", { foodName: "Oats" });
      queueDurableWrite(UID_A, meals, "refused", { deletedAt: 1 }, true);
      queueDurableWrite(UID_A, meals, "fine", { foodName: "Eggs" });
      failNextFirestore("commit", { code: "invalid-argument" });

      expect(await flushQueue(db, UID_A)).toBe(1);
      // Applied on its own, the Undo would create a meal that is only a
      // deletion stamp.
      expect(readDoc(`${meals}/refused`)).toBeUndefined();
      expect(readDoc(`${meals}/fine`)?.foodName).toBe("Eggs");
      expect(pendingDocumentWrites(UID_A, meals)).toHaveLength(2);
    });

    it("still stops at a save that may land later", async () => {
      queueDurableWrite(UID_A, meals, "first", { foodName: "Oats" });
      queueDurableWrite(UID_A, meals, "second", { foodName: "Eggs" });
      failNextFirestore("commit", { code: "unavailable" });

      expect(await flushQueue(db, UID_A)).toBe(0);
      expect(readDoc(`${meals}/second`)).toBeUndefined();
      expect(pendingDocumentWrites(UID_A, meals)).toHaveLength(2);
    });

    it("drops a best-effort change no flush can land, and keeps one that can", async () => {
      queueWrite(UID_A, `users/${UID_A}/logs`, { meals: 2 }, "d1", true);
      queueWrite(UID_A, `users/${UID_A}/logs`, { meals: 3 }, "d2", true);
      failNextFirestore("setDoc", {
        path: `users/${UID_A}/logs/d1`,
        code: "permission-denied",
      });
      failNextFirestore("setDoc", {
        path: `users/${UID_A}/logs/d2`,
        code: "unavailable",
      });

      expect(await flushQueue(db, UID_A)).toBe(0);
      const stored = JSON.parse(
        localStorage.getItem("tropos_offline_queue") || "[]"
      );
      expect(stored.map((q: { docId: string }) => q.docId)).toEqual(["d2"]);
    });

    it("holds a later change to the same document behind one that may land later", async () => {
      // Two merges of one day's log, each with the whole figure. The first
      // times out; the second must not land ahead of it, or the next flush
      // replays the older figure over the newer one.
      queueWrite(UID_A, `users/${UID_A}/logs`, { meals: 2 }, "d1", true);
      queueWrite(UID_A, `users/${UID_A}/logs`, { meals: 3 }, "d1", true);
      queueWrite(UID_A, `users/${UID_A}/logs`, { meals: 1 }, "d2", true);
      failNextFirestore("setDoc", {
        path: `users/${UID_A}/logs/d1`,
        code: "unavailable",
      });

      // Another document still goes ahead.
      expect(await flushQueue(db, UID_A)).toBe(1);
      expect(readDoc(`users/${UID_A}/logs/d2`)).toMatchObject({ meals: 1 });

      expect(await flushQueue(db, UID_A)).toBe(2);
      expect(readDoc(`users/${UID_A}/logs/d1`)).toMatchObject({ meals: 3 });
      expect(getQueueLength(UID_A)).toBe(0);
    });

    it("can be discarded, with what waits behind it, and only by its account", async () => {
      queueDurableWrite(UID_A, meals, "refused", { foodName: "Oats" });
      queueDurableWrite(UID_A, meals, "refused", { deletedAt: 1 }, true);
      queueDurableWrite(UID_A, meals, "waiting", { foodName: "Eggs" });
      queueDurableWrite(UID_B, `users/${UID_B}/meals`, "theirs", {});
      failNextFirestore("commit", { code: "permission-denied" });
      vi.stubGlobal("navigator", { onLine: false });
      await flushQueue(db, UID_A);
      vi.stubGlobal("navigator", { onLine: true });
      // Offline, nothing was tried: nothing is refused yet.
      expect(unsyncedCounts(UID_A).refused).toBe(0);
      expect(await discardRefusedSaves(UID_A)).toBe(0);

      await flushQueue(db, UID_A);
      expect(unsyncedCounts(UID_A).refused).toBe(1);
      expect(await discardRefusedSaves(UID_A)).toBe(1);
      expect(pendingDocumentWrites(UID_A, meals)).toEqual([]);
      expect(readDoc(`${meals}/waiting`)?.foodName).toBe("Eggs");
      expect(getQueueLength(UID_B)).toBe(1);
    });

    it("discarding a refused workout retires its finished-session draft", async () => {
      clearCompletedWorkoutDraft.mockClear();
      failNextFirestore("commit", { code: "permission-denied" });
      const settled = queueWorkoutCompletion(db, UID_A, "programme-c1", {
        completionId: "c1",
        date: "2026-10-20",
        exercises: [],
      });
      expect(await settled).toBe("failed");
      expect(unsyncedCounts(UID_A).refused).toBe(1);

      expect(await discardRefusedSaves(UID_A)).toBe(1);
      expect(getQueueLength(UID_A)).toBe(0);
      expect(clearCompletedWorkoutDraft).toHaveBeenCalledWith(UID_A, "c1");
    });

    it("tells safeMerge's caller, and queues nothing", async () => {
      failNextFirestore("setDoc", {
        path: `users/${UID_A}/logs/d1`,
        code: "permission-denied",
      });
      await expect(
        safeMerge(db, UID_A, `users/${UID_A}/logs`, "d1", { meals: 2 })
      ).rejects.toMatchObject({ code: "permission-denied" });
      expect(getQueueLength(UID_A)).toBe(0);

      failNextFirestore("setDoc", {
        path: `users/${UID_A}/logs/d1`,
        code: "unavailable",
      });
      await safeMerge(db, UID_A, `users/${UID_A}/logs`, "d1", { meals: 2 });
      expect(getQueueLength(UID_A)).toBe(1);
    });
  });

  describe("CORE-01 idempotent creates", () => {
    it("safeSave online uses setDoc with a client-minted id, not addDoc", async () => {
      vi.stubGlobal("navigator", { onLine: true });
      const mockDb = {} as Parameters<typeof safeSave>[0];
      await safeSave(mockDb, UID_A, "users/abc/meals", { name: "chicken" });

      const writes = writeLog();
      expect(writes.map((w) => w.op)).toEqual(["set"]);
      // The ref carries a concrete generated id, never …/undefined.
      expect(writes[0].path).toMatch(/^users\/abc\/meals\/fake-id-\d+$/);
    });

    it("an ambiguous online failure queues the SAME id — a retry re-sets, never duplicates", async () => {
      failNextFirestore("setDoc", {
        path: "users/abc/meals",
        code: "unavailable",
      });
      vi.stubGlobal("navigator", { onLine: true });
      const mockDb = {} as Parameters<typeof safeSave>[0];
      await safeSave(mockDb, UID_A, "users/abc/meals", { name: "rice" });
      const stored = JSON.parse(
        localStorage.getItem("tropos_offline_queue") || "[]"
      );
      expect(stored).toHaveLength(1);
      // A stable docId rode into the queue → the flush setDoc is idempotent.
      expect(typeof stored[0].docId).toBe("string");
      expect(stored[0].docId).toMatch(GENERATED_ID);
      expect(stored[0].merge).toBeUndefined();
    });

    it("offline safeSave queues with a stable docId too", async () => {
      vi.stubGlobal("navigator", { onLine: false });
      const mockDb = {} as Parameters<typeof safeSave>[0];
      await safeSave(mockDb, UID_A, "users/abc/meals", { name: "eggs" });
      const stored = JSON.parse(
        localStorage.getItem("tropos_offline_queue") || "[]"
      );
      expect(stored[0].docId).toMatch(GENERATED_ID);
    });
  });

  describe("CORE-01 quota handling never bulk-wipes the queue", () => {
    it("sheds the OLDEST item one at a time instead of clearing everything", () => {
      // Seed three items directly.
      localStorage.setItem(
        "tropos_offline_queue",
        JSON.stringify([
          {
            id: "a",
            uid: UID_A,
            collectionPath: "meals",
            data: {},
            timestamp: 1,
          },
          {
            id: "b",
            uid: UID_A,
            collectionPath: "meals",
            data: {},
            timestamp: 2,
          },
          {
            id: "c",
            uid: UID_A,
            collectionPath: "meals",
            data: {},
            timestamp: 3,
          },
        ])
      );
      // Make the FIRST setItem of the next queueWrite throw quota, then
      // succeed once one item has been shed.
      const real = Storage.prototype.setItem;
      let threw = false;
      const spy = vi
        .spyOn(Storage.prototype, "setItem")
        .mockImplementation(function (this: Storage, k: string, v: string) {
          if (!threw && k === "tropos_offline_queue") {
            threw = true;
            const err = new DOMException("quota", "QuotaExceededError");
            throw err;
          }
          return real.call(this, k, v);
        });
      queueWrite(UID_A, "meals", { name: "d" });
      spy.mockRestore();
      const stored = JSON.parse(
        localStorage.getItem("tropos_offline_queue") || "[]"
      );
      // The queue is NOT wiped — only the oldest ("a") was shed; b, c, d remain.
      expect(stored.length).toBeGreaterThan(0);
      expect(stored.map((x: { id: string }) => x.id)).not.toContain("a");
    });

    it("evicts non-durable entries before failing when durable records coexist", () => {
      queueWrite(UID_A, "users/abc/logs", { water: 1 }, "log-1", true);
      queueDurableWrite(UID_A, `users/${UID_A}/meals`, "meal-1", {
        foodName: "Oats",
      });
      const real = Storage.prototype.setItem;
      let threw = false;
      const spy = vi
        .spyOn(Storage.prototype, "setItem")
        .mockImplementation(function (this: Storage, k: string, v: string) {
          if (!threw && k === "tropos_offline_queue") {
            threw = true;
            throw new DOMException("quota", "QuotaExceededError");
          }
          return real.call(this, k, v);
        });
      try {
        queueWrite(UID_A, "users/abc/logs", { water: 2 }, "log-2", true);
      } finally {
        spy.mockRestore();
      }
      const stored = JSON.parse(
        localStorage.getItem("tropos_offline_queue") || "[]"
      );
      expect(stored.map((x: { docId?: string }) => x.docId)).toEqual([
        "meal-1",
        "log-2",
      ]);
    });
  });

  describe("per-item checkpointing and cross-tab lock", () => {
    it("retires each landed item from localStorage before the next item finishes", async () => {
      queueWrite(UID_A, `users/${UID_A}/logs`, { calories: 100 }, "d1", true);
      queueWrite(UID_A, `users/${UID_A}/logs`, { calories: 200 }, "d2", true);
      deferWrites();
      const flushing = flushQueue(
        {} as Parameters<typeof flushQueue>[0],
        UID_A
      );
      await vi.waitFor(() =>
        expect(pendingWrites()).toEqual([`users/${UID_A}/logs/d1`])
      );
      // Release only the first write while keeping the second deferred.
      releaseAllWrites();
      await vi.waitFor(() =>
        expect(pendingWrites()).toEqual([`users/${UID_A}/logs/d2`])
      );
      // Item 1 is already checkpoint-retired while item 2 is still in flight.
      expect(getQueueLength(UID_A)).toBe(1);
      resumeWrites();
      releaseAllWrites();
      expect(await flushing).toBe(2);
      expect(getQueueLength(UID_A)).toBe(0);
    });

    it("serializes flushes through navigator.locks when available", async () => {
      const requested: string[] = [];
      const originalNavigator = navigator;
      vi.stubGlobal("navigator", {
        onLine: true,
        locks: {
          request: async <T>(name: string, cb: () => Promise<T>) => {
            requested.push(name);
            return cb();
          },
        },
      });
      try {
        queueWrite(UID_A, `users/${UID_A}/logs`, { calories: 50 }, "d1", true);
        expect(
          await flushQueue({} as Parameters<typeof flushQueue>[0], UID_A)
        ).toBe(1);
        expect(requested).toEqual([`tropos:offline-queue:${UID_A}`]);
      } finally {
        vi.stubGlobal("navigator", originalNavigator);
      }
    });
  });
});

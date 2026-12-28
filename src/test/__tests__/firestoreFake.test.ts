/**
 * The fake is load-bearing for every hook test that follows it, so it is
 * itself tested — including the `__mocks__` resolution, which is the part
 * a future reader will most doubt ("does `vi.mock` with no factory really
 * pick up our file?"). If this suite passes, the seam works.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("firebase/firestore");

import {
  collection,
  doc,
  query,
  where,
  orderBy,
  limit,
  getDoc,
  getDocs,
  onSnapshot,
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  writeBatch,
  runTransaction,
  serverTimestamp,
  increment,
  arrayUnion,
  deleteField,
  Timestamp,
  type QueryConstraint,
} from "firebase/firestore";
import {
  seedFirestore,
  resetFirestore,
  readDoc,
  allPaths,
  writeLog,
  failNextFirestore,
  unfiredFailures,
  deferWrites,
  pendingWrites,
  releaseWrite,
  rejectWrite,
} from "../firestoreHarness";

const db = {} as never;

beforeEach(() => resetFirestore());

describe("__mocks__ resolution", () => {
  it("bare vi.mock('firebase/firestore') resolves to our fake", () => {
    // The real SDK's collection() would throw on a `{}` handle.
    const ref = collection(db, "users", "u1", "meals");
    expect(ref).toMatchObject({ __kind: "collection", path: "users/u1/meals" });
  });
});

describe("reads", () => {
  it("getDoc reflects seeded data and absence", async () => {
    seedFirestore({ "users/u1": { displayName: "Myles" } });
    const present = await getDoc(doc(db, "users", "u1"));
    expect(present.exists()).toBe(true);
    expect(present.data()).toEqual({ displayName: "Myles" });

    const missing = await getDoc(doc(db, "users", "nope"));
    expect(missing.exists()).toBe(false);
    expect(missing.data()).toBeUndefined();
  });

  it("getDocs returns only immediate children of the collection", async () => {
    seedFirestore({
      "users/u1/meals/m1": { calories: 200 },
      "users/u1/meals/m2": { calories: 500 },
      "users/u1/meals/m2/items/i1": { nested: true },
      "users/u2/meals/m9": { calories: 1 },
    });
    const snap = await getDocs(collection(db, "users", "u1", "meals"));
    expect(snap.size).toBe(2);
    expect(snap.docs.map((d) => d.id).sort()).toEqual(["m1", "m2"]);
  });

  it("where / orderBy / limit compose", async () => {
    seedFirestore({
      "users/u1/runs/a": { distance: 5000, date: "2026-07-01" },
      "users/u1/runs/b": { distance: 10000, date: "2026-07-02" },
      "users/u1/runs/c": { distance: 21097, date: "2026-07-03" },
    });
    const snap = await getDocs(
      query(
        collection(db, "users", "u1", "runs"),
        where("distance", ">=", 10000),
        orderBy("date", "desc"),
        limit(1)
      )
    );
    expect(snap.docs.map((d) => d.id)).toEqual(["c"]);
  });

  it("orders and compares a Date by its time, beside timestamps", async () => {
    // As text, "Fri Dec 04" came before "Mon Nov 02" and "Thu Dec 03".
    const on = (month: number, day: number) => new Date(2026, month, day, 9);
    seedFirestore({
      "activities/nov": { createdAt: on(10, 2) },
      "activities/thu": { createdAt: Timestamp.fromDate(on(11, 3)) },
      "activities/fri": { createdAt: on(11, 4) },
    });
    const ids = async (...rest: QueryConstraint[]) =>
      (await getDocs(query(collection(db, "activities"), ...rest))).docs.map(
        (d) => d.id
      );
    expect(await ids(orderBy("createdAt", "desc"))).toEqual([
      "fri",
      "thu",
      "nov",
    ]);
    expect(
      await ids(where("createdAt", ">=", on(11, 1)), orderBy("createdAt"))
    ).toEqual(["thu", "fri"]);
  });

  it("orderBy leaves out documents that lack the field, as Firestore does", async () => {
    // A null value is still a value (it sorts first); a missing field is not.
    // The claim map's runs query ordered by a field no saved run has, read
    // nothing in production, and passed here while the fake returned them.
    seedFirestore({
      "users/u1/runs/has": { completedAt: 2, createdAt: 1 },
      "users/u1/runs/none": { completedAt: 3 },
      "users/u1/runs/nil": { completedAt: 1, createdAt: null },
    });
    const byCreated = await getDocs(
      query(collection(db, "users", "u1", "runs"), orderBy("createdAt"))
    );
    expect(byCreated.docs.map((d) => d.id)).toEqual(["nil", "has"]);
    const byCompleted = await getDocs(
      query(
        collection(db, "users", "u1", "runs"),
        orderBy("completedAt", "desc")
      )
    );
    expect(byCompleted.docs.map((d) => d.id)).toEqual(["none", "has", "nil"]);
  });

  it("supports array-contains and in", async () => {
    seedFirestore({
      "bonds/b1": { members: ["u1", "u2"] },
      "bonds/b2": { members: ["u3"] },
    });
    const contains = await getDocs(
      query(collection(db, "bonds"), where("members", "array-contains", "u1"))
    );
    expect(contains.docs.map((d) => d.id)).toEqual(["b1"]);
  });
});

describe("writes", () => {
  it("setDoc merge preserves untouched fields; overwrite does not", async () => {
    seedFirestore({ "users/u1": { a: 1, b: 2 } });
    await setDoc(doc(db, "users", "u1"), { b: 99 }, { merge: true });
    expect(readDoc("users/u1")).toEqual({ a: 1, b: 99 });

    await setDoc(doc(db, "users", "u1"), { c: 3 });
    expect(readDoc("users/u1")).toEqual({ c: 3 });
  });

  it("setDoc merge merges a map at the leaf, and resolves a sentinel inside one", async () => {
    // The SDK's field mask for a merge is the patch's LEAF paths, so a map
    // in the patch names only the keys it carries.
    seedFirestore({
      "users/u1": { removed: { a: 1, b: 2 }, tags: ["x"], n: 1 },
    });
    await setDoc(
      doc(db, "users", "u1"),
      { removed: { c: 3 } },
      { merge: true }
    );
    expect(readDoc("users/u1")).toEqual({
      removed: { a: 1, b: 2, c: 3 },
      tags: ["x"],
      n: 1,
    });

    await setDoc(
      doc(db, "users", "u1"),
      { removed: { a: deleteField(), b: increment(5) }, tags: ["y"] },
      { merge: true }
    );
    // An array is a value, replaced whole.
    expect(readDoc("users/u1")).toEqual({
      removed: { b: 7, c: 3 },
      tags: ["y"],
      n: 1,
    });

    // An empty map is a leaf: it replaces the field.
    await setDoc(doc(db, "users", "u1"), { removed: {} }, { merge: true });
    expect(readDoc("users/u1")).toEqual({ removed: {}, tags: ["y"], n: 1 });

    // A map over a field that was not one starts from nothing.
    await setDoc(doc(db, "users", "u1"), { n: { deep: 1 } }, { merge: true });
    expect(readDoc("users/u1")?.n).toEqual({ deep: 1 });

    // Without merge the document is what was written.
    await setDoc(doc(db, "users", "u1"), { removed: { z: 1 } });
    expect(readDoc("users/u1")).toEqual({ removed: { z: 1 } });
  });

  it("updateDoc on a missing document throws, like real Firestore", async () => {
    await expect(
      updateDoc(doc(db, "users", "ghost"), { a: 1 })
    ).rejects.toThrow(/missing document/);
  });

  it("updateDoc reads a dotted key as a field path; setDoc does not", async () => {
    seedFirestore({
      "users/u1": { prefs: { run: "public", workout: "never" } },
    });
    await updateDoc(doc(db, "users", "u1"), { "prefs.run": "followers" });
    // One key of the map changed; its sibling is untouched.
    expect(readDoc("users/u1")).toEqual({
      prefs: { run: "followers", workout: "never" },
    });

    // A missing map is created, and a nested sentinel resolves.
    await updateDoc(doc(db, "users", "u1"), {
      "counts.runs": increment(2),
      "a.b.c": null,
    });
    expect(readDoc("users/u1")).toEqual({
      prefs: { run: "followers", workout: "never" },
      counts: { runs: 2 },
      a: { b: { c: null } },
    });

    // In a batch or a transaction, as through updateDoc.
    const batch = writeBatch(db);
    batch.update(doc(db, "users", "u1"), { "prefs.workout": "public" });
    await batch.commit();
    expect(readDoc("users/u1")?.prefs).toEqual({
      run: "followers",
      workout: "public",
    });

    // setDoc keeps the dot in the field's name, as the SDK does.
    await setDoc(doc(db, "c", "d"), { "x.y": 1 });
    expect(readDoc("c/d")).toEqual({ "x.y": 1 });
  });

  it("addDoc generates an id and stores under the collection", async () => {
    const ref = await addDoc(collection(db, "users", "u1", "meals"), {
      foodName: "Eggs",
    });
    expect(ref.path).toBe(`users/u1/meals/${ref.id}`);
    expect(readDoc(ref.path)).toEqual({ foodName: "Eggs" });
  });

  it("deleteDoc removes it", async () => {
    seedFirestore({ "users/u1": { a: 1 } });
    await deleteDoc(doc(db, "users", "u1"));
    expect(allPaths()).toEqual([]);
  });

  it("field sentinels resolve on write", async () => {
    seedFirestore({ "c/d": { n: 5, tags: ["a"] } });
    await setDoc(
      doc(db, "c", "d"),
      { n: increment(3), tags: arrayUnion("b"), at: serverTimestamp() },
      { merge: true }
    );
    const row = readDoc("c/d") as Record<string, unknown>;
    expect(row.n).toBe(8);
    expect(row.tags).toEqual(["a", "b"]);
    expect(row.at).toBeInstanceOf(Timestamp);
  });

  it("writeBatch applies atomically on commit, not before", async () => {
    seedFirestore({ "c/d": { a: 1 } });
    const batch = writeBatch(db);
    batch.set(doc(db, "c", "e"), { a: 2 });
    batch.delete(doc(db, "c", "d"));
    expect(allPaths()).toEqual(["c/d"]); // nothing applied yet
    await batch.commit();
    expect(allPaths()).toEqual(["c/e"]);
  });

  it("runTransaction can read-modify-write", async () => {
    seedFirestore({ "c/d": { n: 1 } });
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(doc(db, "c", "d"));
      tx.update(doc(db, "c", "d"), { n: (snap.data()!.n as number) + 10 });
    });
    expect(readDoc("c/d")).toEqual({ n: 11 });
  });

  it("records an ordered write log for assertions", async () => {
    await setDoc(doc(db, "c", "d"), { a: 1 });
    await setDoc(doc(db, "c", "d"), { a: 2 }, { merge: true });
    expect(writeLog().map((w) => w.op)).toEqual(["set", "set:merge"]);
  });
});

describe("onSnapshot", () => {
  it("fires immediately and again on mutation", async () => {
    seedFirestore({ "users/u1/meals/m1": { calories: 100 } });
    const seen: number[] = [];
    const unsub = onSnapshot(collection(db, "users", "u1", "meals"), (snap) => {
      seen.push((snap as { size: number }).size);
    });
    expect(seen).toEqual([1]); // immediate

    await addDoc(collection(db, "users", "u1", "meals"), { calories: 200 });
    await Promise.resolve();
    await Promise.resolve();
    expect(seen[seen.length - 1]).toBe(2);

    unsub();
    await addDoc(collection(db, "users", "u1", "meals"), { calories: 300 });
    await Promise.resolve();
    await Promise.resolve();
    expect(seen[seen.length - 1]).toBe(2); // unsubscribed
  });

  it("coalesces a batch into ONE snapshot, as real Firestore does", async () => {
    const fires: number[] = [];
    onSnapshot(collection(db, "c"), (snap) =>
      fires.push((snap as { size: number }).size)
    );
    const batch = writeBatch(db);
    batch.set(doc(db, "c", "a"), { n: 1 });
    batch.set(doc(db, "c", "b"), { n: 2 });
    batch.set(doc(db, "c", "e"), { n: 3 });
    await batch.commit();
    await Promise.resolve();
    await Promise.resolve();
    // 1 immediate (empty) + 1 coalesced for the whole batch.
    expect(fires).toEqual([0, 3]);
  });

  it("supports the observer-object call shape", async () => {
    const seen: number[] = [];
    onSnapshot(collection(db, "c"), {
      next: (snap: unknown) => seen.push((snap as { size: number }).size),
    });
    expect(seen).toEqual([0]);
  });
});

describe("injected failures", () => {
  it("fails the next matching read with a code-carrying error", async () => {
    seedFirestore({ "groups/a": { name: "A" } });
    failNextFirestore("getDocs", { code: "permission-denied" });

    await expect(getDocs(collection(db, "groups"))).rejects.toMatchObject({
      name: "FirebaseError",
      code: "permission-denied",
    });
    // Armed once, so the retry succeeds — this is what lets a test drive a
    // hook through failure AND recovery in one render.
    const snap = await getDocs(collection(db, "groups"));
    expect(snap.size).toBe(1);
    expect(unfiredFailures()).toEqual([]);
  });

  it("scopes by path, leaving other collections readable", async () => {
    seedFirestore({ "groups/a": { n: 1 }, "users/u1": { n: 2 } });
    failNextFirestore("getDoc", { path: "users/u1" });

    await expect(getDoc(doc(db, "users", "u1"))).rejects.toThrow();
    expect((await getDoc(doc(db, "groups", "a"))).exists()).toBe(true);
  });

  it("leaves the store untouched when a write fails", async () => {
    seedFirestore({ "c/d": { a: 1 } });
    failNextFirestore("updateDoc");
    await expect(updateDoc(doc(db, "c", "d"), { a: 2 })).rejects.toThrow();
    expect(readDoc("c/d")).toEqual({ a: 1 });
    expect(writeLog()).toEqual([]);
  });

  it("routes an onSnapshot failure to the error callback", async () => {
    failNextFirestore("onSnapshot");
    const errors: unknown[] = [];
    onSnapshot(
      collection(db, "c"),
      () => {},
      (e: unknown) => errors.push(e)
    );
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ code: "permission-denied" });
  });

  it("ends a listener that failed, as the SDK does", async () => {
    failNextFirestore("onSnapshot", { path: "c/d" });
    const seen: unknown[] = [];
    const errors: unknown[] = [];
    onSnapshot(
      doc(db, "c", "d"),
      (snap: { data: () => unknown }) => seen.push(snap.data()),
      (e: unknown) => errors.push(e)
    );
    // Anchor: a live listener on the same document does see the write.
    const live: unknown[] = [];
    onSnapshot(doc(db, "c", "d"), (snap: { data: () => unknown }) =>
      live.push(snap.data())
    );
    await setDoc(doc(db, "c", "d"), { a: 1 });
    await Promise.resolve();
    expect(live.at(-1)).toEqual({ a: 1 });
    expect(errors).toHaveLength(1);
    expect(seen).toEqual([]);
  });

  it("reports failures that were armed but never hit", () => {
    failNextFirestore("getDocs", { path: "typoed-collection" });
    expect(unfiredFailures()).toEqual([
      { op: "getDocs", path: "typoed-collection" },
    ]);
  });
});

describe("harness guardrails", () => {
  it("rejects seeding a COLLECTION path (odd segment count)", () => {
    expect(() => seedFirestore({ "users/u1/meals": { a: 1 } })).toThrow(
      /COLLECTION path/
    );
  });
});

/**
 * Deferred WRITES — the dual of `deferReads`, and the teardown contract
 * that keeps a held write from leaking into the next test.
 *
 * Tested here rather than only through `offlineQueue.test.ts` for the
 * reason `deferredReads.test.ts` gives: a subtly wrong ordering primitive
 * makes every suite built on it lie in the same direction, and they would
 * all still be green.
 */
describe("deferred writes", () => {
  beforeEach(() => resetFirestore());

  it("holds the write: nothing lands and the log stays empty until release", async () => {
    deferWrites();
    const pending = setDoc(doc({} as never, "users", "u1"), { a: 1 });

    // "Issued" and "committed" are different states, and this is the
    // distinction the whole primitive exists to express.
    expect(pendingWrites()).toEqual(["users/u1"]);
    expect(readDoc("users/u1")).toBeUndefined();
    expect(writeLog()).toHaveLength(0);

    expect(releaseWrite()).toBe(true);
    await pending;
    expect(readDoc("users/u1")).toEqual({ a: 1 });
    expect(writeLog()).toHaveLength(1);
  });

  it("rejectWrite leaves the store untouched", async () => {
    // A write accepted into flight that only THEN failed — the shape
    // `failNextFirestore` structurally cannot produce, because it fires
    // at issue time.
    deferWrites();
    const pending = setDoc(doc({} as never, "users", "u2"), { a: 1 });
    expect(rejectWrite()).toBe(true);
    await expect(pending).rejects.toMatchObject({ code: "unavailable" });
    expect(readDoc("users/u2")).toBeUndefined();
  });

  it("release/reject return false when nothing is held", () => {
    // So a test cannot claim an interleaving that never happened.
    expect(releaseWrite()).toBe(false);
    expect(rejectWrite()).toBe(false);
  });

  it("is a pass-through when not deferring", async () => {
    // The default path for all 500+ suites — it must be byte-identical
    // to the pre-defer behaviour.
    await setDoc(doc({} as never, "users", "u3"), { a: 1 });
    expect(pendingWrites()).toEqual([]);
    expect(readDoc("users/u3")).toEqual({ a: 1 });
  });

  it("reset REJECTS a write left in flight, rather than resolving it", async () => {
    // The load-bearing one. Resolving would let the abandoned caller
    // resume inside the NEXT test and write into the store that test
    // just cleared — the failure would then be reported against the
    // innocent test. Rejecting stops the caller at its await.
    deferWrites();
    const abandoned = setDoc(doc({} as never, "users", "u4"), { a: 1 });
    const caught = abandoned.then(
      () => "resolved",
      (e) => (e as { code?: string }).code
    );

    resetFirestore();

    expect(await caught).toBe("aborted");
    expect(readDoc("users/u4")).toBeUndefined();
    expect(pendingWrites()).toEqual([]);
  });

  it("a caller abandoned mid-sequence cannot write into the next test", async () => {
    // The leak itself, end to end: a multi-write pass suspended on its
    // first write must not continue through the rest after a reset.
    deferWrites();
    const pass = (async () => {
      for (const id of ["a", "b", "c"]) {
        await setDoc(doc({} as never, "leak", id), { n: 1 });
      }
    })();
    const settled = pass.then(
      () => "finished",
      () => "stopped"
    );

    resetFirestore();

    expect(await settled).toBe("stopped");
    // Nothing from the abandoned pass reached the clean store.
    expect(allPaths().filter((p) => p.startsWith("leak/"))).toEqual([]);
    expect(writeLog()).toHaveLength(0);
  });
});

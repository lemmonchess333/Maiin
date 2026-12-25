// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("firebase/firestore");

import { collection, doc, setDoc } from "firebase/firestore";
import {
  flushSnapshots,
  resetFirestore,
  seedCache,
  seedFirestore,
  setSnapshotMetadata,
} from "@/test/firestoreHarness";
import { getPerfSnapshot } from "../perfReport";
import { resetPerfTelemetryForTests } from "../perfTelemetry";
import {
  getCountFromServer,
  getDoc,
  getDocFromCache,
  getDocFromServer,
  getDocs,
  getDocsFromServer,
  onSnapshot,
} from "../firestoreMeter";

const fakeDb = {} as never;

describe("firestoreMeter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetFirestore();
    resetPerfTelemetryForTests();
  });

  it("counts getDoc, getDocFromCache, and getDocFromServer reads by source", async () => {
    seedFirestore({ "users/u1": { displayName: "A" } });
    seedCache({ "users/u1": { displayName: "A (cached)" } });

    const ref = doc(fakeDb, "users", "u1");
    const serverSnap = await getDoc(ref);
    const cacheSnap = await getDocFromCache(ref);
    const explicitServerSnap = await getDocFromServer(ref);

    expect(serverSnap.exists()).toBe(true);
    expect(cacheSnap.exists()).toBe(true);
    expect(explicitServerSnap.exists()).toBe(true);
    expect(getPerfSnapshot().firestore).toEqual({
      serverDocs: 2,
      cacheDocs: 1,
      readOps: 3,
      activeListeners: 0,
      listenerPeak: 0,
      listenerMounts: 0,
    });
  });

  it("counts getDocs (empty server min 1, cache size), getDocsFromServer, and getCountFromServer", async () => {
    seedFirestore({
      "users/u1/meals/m1": { calories: 300 },
      "users/u1/meals/m2": { calories: 400 },
      "users/u1/meals/m3": { calories: 500 },
    });

    // Empty server query bills 1 minimum read.
    const emptyCol = collection(fakeDb, "users", "u1", "workouts");
    await getDocs(emptyCol);

    // Cached collection read counts cache docs.
    const mealsCol = collection(fakeDb, "users", "u1", "meals");
    setSnapshotMetadata("users/u1/meals", { fromCache: true });
    const cachedSnap = await getDocs(mealsCol);
    expect(cachedSnap.size).toBe(3);

    // Explicit server query + count read.
    setSnapshotMetadata("users/u1/meals", { fromCache: false });
    await getDocsFromServer(mealsCol);
    const countSnap = await getCountFromServer(mealsCol);
    expect(countSnap.data().count).toBe(3);

    expect(getPerfSnapshot().firestore).toEqual({
      serverDocs: 5, // 1 (empty) + 3 (meals server) + 1 (count)
      cacheDocs: 3,
      readOps: 4,
      activeListeners: 0,
      listenerPeak: 0,
      listenerMounts: 0,
    });
  });

  it("instruments onSnapshot across callback and options+observer overloads and tracks listener lifecycle", async () => {
    seedFirestore({
      "users/u1": { displayName: "A" },
      "users/u1/meals/m1": { calories: 250 },
      "users/u1/meals/m2": { calories: 450 },
    });
    await flushSnapshots();

    const delivered: number[] = [];
    const mealsCol = collection(fakeDb, "users", "u1", "meals");
    const unsub1 = onSnapshot(mealsCol, (snap) => {
      delivered.push(snap.size);
    });
    await flushSnapshots();
    expect(delivered).toEqual([2]);

    // Live write triggers a second delivery on the active collection listener.
    await setDoc(doc(fakeDb, "users", "u1", "meals", "m3"), { calories: 500 });
    await flushSnapshots();
    expect(delivered).toEqual([2, 3]);

    // Options + observer overload on a document snapshot.
    const docObserved = vi.fn();
    const unsub2 = onSnapshot(
      doc(fakeDb, "users", "u1"),
      { includeMetadataChanges: true },
      { next: docObserved }
    );
    await flushSnapshots();
    expect(docObserved).toHaveBeenCalledTimes(1);

    expect(getPerfSnapshot().firestore).toMatchObject({
      serverDocs: 4, // 2 initial + the 1 the write added + 1 doc snap
      activeListeners: 2,
      listenerPeak: 2,
      listenerMounts: 2,
    });

    // Double unsubscribe only detaches once.
    unsub1();
    unsub1();
    expect(getPerfSnapshot().firestore.activeListeners).toBe(1);

    unsub2();
    expect(getPerfSnapshot().firestore.activeListeners).toBe(0);
  });

  it("attributes cache-sourced onSnapshot deliveries to cacheDocs", async () => {
    seedFirestore({
      "users/u1/meals/m1": { calories: 250 },
      "users/u1/meals/m2": { calories: 450 },
    });
    setSnapshotMetadata("users/u1/meals", { fromCache: true });
    await flushSnapshots();

    const unsub = onSnapshot(
      collection(fakeDb, "users", "u1", "meals"),
      () => {}
    );
    await flushSnapshots();
    unsub();

    expect(getPerfSnapshot().firestore).toMatchObject({
      serverDocs: 0,
      cacheDocs: 2,
      activeListeners: 0,
      listenerPeak: 1,
      listenerMounts: 1,
    });
  });
});

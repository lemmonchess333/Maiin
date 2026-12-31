// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {} }));

import {
  resetFirestore,
  seedFirestore,
  readDoc,
} from "@/test/firestoreHarness";
import { assignRunShoe } from "../runShoe";
import { pendingDocumentWrites, queueDurableWrite } from "@/lib/offlineQueue";
import type { Shoe } from "@/hooks/useShoes";

function makeShoe(overrides: Partial<Shoe> & { id: string }): Shoe {
  return {
    name: "Pegasus",
    brand: "Nike",
    totalKm: 100,
    maxKm: 600,
    isDefault: false,
    retired: false,
    role: null,
    addedAt: new Date("2026-01-01T00:00:00Z"),
    alert85Shown: false,
    alert100Shown: false,
    ...overrides,
  };
}

beforeEach(() => {
  resetFirestore();
  localStorage.clear();
});

describe("assignRunShoe", () => {
  it("assigns a shoe to an unassigned run and increments its mileage", async () => {
    const pegasus = makeShoe({ id: "s1", name: "Pegasus", totalKm: 120 });
    seedFirestore({
      "users/u1/runs/r1": { distance: 10_000, shoeId: null },
      "users/u1/shoes/s1": {
        name: "Pegasus",
        totalKm: 120,
        maxKm: 600,
        retired: false,
      },
    });

    const alert = await assignRunShoe("u1", "r1", {
      previousShoeId: null,
      nextShoeId: "s1",
      distanceMeters: 10_000,
      volumeEligible: true,
      shoes: [pegasus],
    });

    expect(alert).toBeNull();
    expect(readDoc("users/u1/runs/r1")?.shoeId).toBe("s1");
    expect(readDoc("users/u1/shoes/s1")?.totalKm).toBe(130);
  });

  it("transfers mileage cleanly when switching from one active shoe to another", async () => {
    const s1 = makeShoe({ id: "s1", name: "Pegasus", totalKm: 50 });
    const s2 = makeShoe({ id: "s2", name: "Vaporfly", totalKm: 20 });
    seedFirestore({
      "users/u1/runs/r1": { distance: 12_500, shoeId: "s1" },
      "users/u1/shoes/s1": { name: "Pegasus", totalKm: 50, maxKm: 600 },
      "users/u1/shoes/s2": { name: "Vaporfly", totalKm: 20, maxKm: 500 },
    });

    await assignRunShoe("u1", "r1", {
      previousShoeId: "s1",
      nextShoeId: "s2",
      distanceMeters: 12_500,
      volumeEligible: true,
      shoes: [s1, s2],
    });

    expect(readDoc("users/u1/runs/r1")?.shoeId).toBe("s2");
    expect(readDoc("users/u1/shoes/s1")?.totalKm).toBe(37.5);
    expect(readDoc("users/u1/shoes/s2")?.totalKm).toBe(32.5);
  });

  it("returns warning and replace alerts when crossing 85% and 100% thresholds", async () => {
    const sWarn = makeShoe({
      id: "sw",
      totalKm: 505,
      maxKm: 600,
      alert85Shown: false,
    });
    const sRep = makeShoe({
      id: "sr",
      totalKm: 595,
      maxKm: 600,
      alert85Shown: true,
      alert100Shown: false,
    });
    seedFirestore({
      "users/u1/runs/r1": { distance: 10_000, shoeId: null },
      "users/u1/runs/r2": { distance: 10_000, shoeId: null },
      "users/u1/shoes/sw": { totalKm: 505, maxKm: 600, alert85Shown: false },
      "users/u1/shoes/sr": {
        totalKm: 595,
        maxKm: 600,
        alert85Shown: true,
        alert100Shown: false,
      },
    });

    const a1 = await assignRunShoe("u1", "r1", {
      previousShoeId: null,
      nextShoeId: "sw",
      distanceMeters: 10_000,
      volumeEligible: true,
      shoes: [sWarn],
    });
    expect(a1).toBe("warning");
    expect(readDoc("users/u1/shoes/sw")?.alert85Shown).toBe(true);

    const a2 = await assignRunShoe("u1", "r2", {
      previousShoeId: null,
      nextShoeId: "sr",
      distanceMeters: 10_000,
      volumeEligible: true,
      shoes: [sRep],
    });
    expect(a2).toBe("replace");
    expect(readDoc("users/u1/shoes/sr")?.alert100Shown).toBe(true);
  });

  it("leaves retired shoes untouched and skips mileage when run is not volume-eligible", async () => {
    const retired = makeShoe({ id: "old", totalKm: 650, retired: true });
    const active = makeShoe({ id: "new", totalKm: 10 });
    seedFirestore({
      "users/u1/runs/r1": { distance: 5_000, shoeId: "old" },
      "users/u1/shoes/old": { totalKm: 650, retired: true },
      "users/u1/shoes/new": { totalKm: 10, retired: false },
    });

    await assignRunShoe("u1", "r1", {
      previousShoeId: "old",
      nextShoeId: "new",
      distanceMeters: 5_000,
      volumeEligible: false,
      shoes: [retired, active],
    });

    expect(readDoc("users/u1/runs/r1")?.shoeId).toBe("new");
    expect(readDoc("users/u1/shoes/old")?.totalKm).toBe(650);
    expect(readDoc("users/u1/shoes/new")?.totalKm).toBe(10);
  });

  /* The finish put a waiting run on its first pair already, so changing the
     pair before it syncs has to take the distance off that one: it stayed on
     the first, and the second never got it. */
  it("moves the distance between two pairs while the run waits to sync", async () => {
    seedFirestore({
      "users/u1/shoes/s1": { totalKm: 105, maxKm: 600 },
      "users/u1/shoes/s2": { totalKm: 40, maxKm: 600 },
    });
    queueDurableWrite("u1", "users/u1/runs", "r-wait", {
      distance: 5_000,
      shoeId: "s1",
    });
    await assignRunShoe("u1", "r-wait", {
      previousShoeId: "s1",
      nextShoeId: "s2",
      distanceMeters: 5_000,
      volumeEligible: true,
      shoes: [
        makeShoe({ id: "s1", totalKm: 105 }),
        makeShoe({ id: "s2", totalKm: 40 }),
      ],
    });
    expect(readDoc("users/u1/shoes/s1")?.totalKm).toBe(100);
    expect(readDoc("users/u1/shoes/s2")?.totalKm).toBe(45);
  });

  it("queues the shoe update when the run is still pending in the offline queue", async () => {
    Object.defineProperty(navigator, "onLine", {
      configurable: true,
      value: false,
    });
    try {
      seedFirestore({ "users/u1/shoes/s1": { totalKm: 100, maxKm: 600 } });
      queueDurableWrite("u1", "users/u1/runs", "r-offline", {
        distance: 5_000,
      });

      const alert = await assignRunShoe("u1", "r-offline", {
        previousShoeId: null,
        nextShoeId: "s1",
        distanceMeters: 5_000,
        volumeEligible: true,
        shoes: [makeShoe({ id: "s1" })],
      });

      expect(alert).toBeNull();
      expect(pendingDocumentWrites("u1", "users/u1/runs").at(-1)).toMatchObject(
        { id: "r-offline", merge: true, data: { shoeId: "s1" } }
      );
      // The distance moves now: nothing moves it when the run syncs.
      expect(readDoc("users/u1/shoes/s1")?.totalKm).toBe(105);
      expect(readDoc("users/u1/runs/r-offline")).toBeUndefined();
    } finally {
      Object.defineProperty(navigator, "onLine", {
        configurable: true,
        value: true,
      });
    }
  });
});

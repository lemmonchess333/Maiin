/**
 * Offline meal editing via useMeals.editMeal: editing both a meal just logged
 * offline (sitting in offlineQueue) and a previously synced meal while offline
 * queues a durable merge write and reflects immediately in hook state.
 */
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {}, auth: { currentUser: null } }));
vi.mock("@/lib/auth", () => ({ useUid: () => "u1" }));
vi.mock("@/lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

import { useMeals } from "../useMeals";
import { resetFirestore, seedFirestore } from "@/test/firestoreHarness";
import { pendingDocumentWrites, queueDurableWrite } from "@/lib/offlineQueue";

beforeEach(() => {
  resetFirestore();
  localStorage.clear();
  Object.defineProperty(navigator, "onLine", {
    configurable: true,
    value: true,
  });
});

afterEach(() => {
  Object.defineProperty(navigator, "onLine", {
    configurable: true,
    value: true,
  });
  vi.clearAllMocks();
});

describe("useMeals.editMeal offline", () => {
  it("edits a previously synced meal while offline and updates hook state immediately", async () => {
    seedFirestore({
      "users/u1/meals/m1": {
        date: "2026-12-16",
        foodName: "Chicken bowl",
        items: [],
        totalCalories: 600,
        totalProtein: 50,
        totalCarbs: 60,
        totalFat: 15,
        confidence: "high",
        createdAt: "__T1__",
        updatedAt: "__T1__",
        revisionCount: 1,
        userEditCount: 0,
        userEditedFields: [],
      },
    });
    const { result } = renderHook(() => useMeals());
    await waitFor(() => expect(result.current.meals).toHaveLength(1));

    Object.defineProperty(navigator, "onLine", {
      configurable: true,
      value: false,
    });

    await act(async () => {
      await result.current.editMeal("m1", {
        foodName: "Double chicken bowl",
        totalCalories: 850,
        totalProtein: 80,
      });
    });

    expect(result.current.meals[0].foodName).toBe("Double chicken bowl");
    expect(result.current.meals[0].totalCalories).toBe(850);
    expect(result.current.meals[0].userEditCount).toBe(1);
    const queued = pendingDocumentWrites("u1", "users/u1/meals").filter(
      (entry) => entry.id === "m1"
    );
    expect(queued).toHaveLength(1);
    expect(queued[0].merge).toBe(true);
    expect(queued[0].data).toMatchObject({
      foodName: "Double chicken bowl",
      totalCalories: 850,
      totalProtein: 80,
      revisionCount: 2,
      userEditCount: 1,
    });
  });

  it("edits a meal that was just logged offline in the durable queue", async () => {
    Object.defineProperty(navigator, "onLine", {
      configurable: true,
      value: false,
    });
    queueDurableWrite("u1", "users/u1/meals", "m-offline", {
      date: "2026-12-16",
      foodName: "Oats",
      items: [],
      totalCalories: 350,
      totalProtein: 14,
      totalCarbs: 55,
      totalFat: 7,
      confidence: "high",
    });

    const { result } = renderHook(() => useMeals());
    await waitFor(() => expect(result.current.meals).toHaveLength(1));

    await act(async () => {
      await result.current.editMeal("m-offline", {
        totalCalories: 420,
        meal: "breakfast",
      });
    });

    expect(result.current.meals[0].totalCalories).toBe(420);
    expect(result.current.meals[0].meal).toBe("breakfast");
    const queued = pendingDocumentWrites("u1", "users/u1/meals").filter(
      (entry) => entry.id === "m-offline"
    );
    expect(queued.at(-1)?.merge).toBe(true);
    expect(queued.at(-1)?.data).toMatchObject({
      totalCalories: 420,
      meal: "breakfast",
      userEditCount: 1,
    });
  });
});

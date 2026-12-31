/**
 * Meal editing via useMeals.editMeal: every edit is a durable merge write
 * queued on the phone, so the diary shows it at once, with a connection or
 * without, for a meal just logged offline (sitting in offlineQueue) as for one
 * already saved. What the server then makes of it is the queue's to say.
 */
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("firebase/firestore");
const auth = vi.hoisted(() => ({
  currentUser: null as { uid: string } | null,
}));
vi.mock("@/lib/firebase", () => ({ db: {}, auth }));
vi.mock("@/lib/auth", () => ({ useUid: () => "u1" }));
vi.mock("@/lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

import { useMeals } from "../useMeals";
import {
  deferWrites,
  flushSnapshots,
  pendingWrites,
  readDoc,
  rejectWrite,
  releaseAllWrites,
  resetFirestore,
  resumeWrites,
  seedFirestore,
} from "@/test/firestoreHarness";
import {
  discardRefusedSaves,
  flushQueue,
  isSaveWaiting,
  pendingDocumentWrites,
  queueDurableWrite,
  unsyncedCounts,
} from "@/lib/offlineQueue";

beforeEach(() => {
  resetFirestore();
  localStorage.clear();
  auth.currentUser = null;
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

describe("useMeals.editMeal with a connection", () => {
  const PATH = "users/u1/meals/m1";

  async function openDiary(over: Record<string, unknown> = {}) {
    seedFirestore({
      [PATH]: {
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
        ...over,
      },
    });
    auth.currentUser = { uid: "u1" };
    const { result } = renderHook(() => useMeals());
    await waitFor(() => expect(result.current.meals).toHaveLength(1));
    return result;
  }
  const row = (result: Awaited<ReturnType<typeof openDiary>>) =>
    result.current.meals[0];
  /** Lets everything queued reach the server and come back. */
  const sent = () =>
    act(async () => {
      resumeWrites();
      releaseAllWrites();
      await flushQueue({} as never, "u1");
      await flushSnapshots();
    });

  it("shows the change before the server has answered", async () => {
    const result = await openDiary({ userEditedFields: ["totalCarbs"] });
    deferWrites();
    let saved = false;
    act(() => {
      void result.current
        .editMeal("m1", { foodName: "Double chicken bowl", totalCalories: 850 })
        .then(() => (saved = true));
    });
    expect(row(result)).toMatchObject({
      foodName: "Double chicken bowl",
      totalCalories: 850,
    });
    await act(async () => {});
    expect(saved).toBe(true);
    await waitFor(() => expect(pendingWrites()).toEqual([PATH]));
    expect(readDoc(PATH)?.totalCalories).toBe(600);

    await sent();
    expect(readDoc(PATH)).toMatchObject({
      foodName: "Double chicken bowl",
      totalCalories: 850,
      totalProtein: 50,
      revisionCount: 2,
      userEditCount: 1,
      // The field already locked stays locked beside the two edited.
      userEditedFields: ["totalCarbs", "foodName", "totalCalories"],
    });
    expect(row(result).totalCalories).toBe(850);
    expect(isSaveWaiting("u1", "users/u1/meals", "m1")).toBe(false);
  });

  it("ends on the last of two edits made before the first was answered", async () => {
    const result = await openDiary();
    deferWrites();
    await act(() => result.current.editMeal("m1", { totalCalories: 700 }));
    await act(() =>
      result.current.editMeal("m1", { totalCalories: 650, meal: "dinner" })
    );
    expect(row(result)).toMatchObject({ totalCalories: 650, meal: "dinner" });
    await sent();
    expect(readDoc(PATH)).toMatchObject({
      totalCalories: 650,
      meal: "dinner",
      revisionCount: 3,
      userEditCount: 2,
    });
  });

  it("keeps an edit through a delete and its undo", async () => {
    const result = await openDiary();
    deferWrites();
    await act(() => result.current.editMeal("m1", { totalCalories: 700 }));
    await act(() => result.current.deleteMeal("m1"));
    expect(result.current.meals).toHaveLength(0);
    await act(() => result.current.restoreMeal("m1"));
    expect(row(result).totalCalories).toBe(700);
    await sent();
    expect(readDoc(PATH)).toMatchObject({
      totalCalories: 700,
      deletedAt: null,
    });
    expect(row(result).totalCalories).toBe(700);
  });

  it("keeps an edit that did not land, says so, and sends it again", async () => {
    const result = await openDiary();
    deferWrites();
    await act(() => result.current.editMeal("m1", { totalCalories: 700 }));
    await waitFor(() => expect(pendingWrites()).toEqual([PATH]));
    await act(async () => {
      rejectWrite(0, "unavailable");
    });
    await waitFor(() => expect(unsyncedCounts("u1").failed).toBe(1));
    expect(row(result).totalCalories).toBe(700);
    await sent();
    expect(readDoc(PATH)?.totalCalories).toBe(700);
    expect(unsyncedCounts("u1")).toEqual({ waiting: 0, failed: 0, refused: 0 });
  });

  it("puts the diary back when an edit the server refused is discarded", async () => {
    const result = await openDiary();
    deferWrites();
    await act(() => result.current.editMeal("m1", { totalCalories: 700 }));
    await waitFor(() => expect(pendingWrites()).toEqual([PATH]));
    await act(async () => {
      rejectWrite(0, "permission-denied");
    });
    await waitFor(() => expect(unsyncedCounts("u1").refused).toBe(1));
    await act(async () => {
      await discardRefusedSaves("u1");
    });
    expect(row(result).totalCalories).toBe(600);
  });

  it("drops a vitamin that only a food taken out had", async () => {
    const result = await openDiary({
      totalMicros: { iron: 3, caffeine: 90 },
    });
    await act(() =>
      result.current.editMeal("m1", {
        totalCalories: 400,
        totalMicros: { iron: 2 },
      })
    );
    await sent();
    expect(row(result).totalMicros).toEqual({ iron: 2 });
  });

  it("still saves through the server when the phone has no room to queue it", async () => {
    const result = await openDiary();
    const full = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(() => {
        throw new DOMException("full", "QuotaExceededError");
      });
    try {
      await act(() => result.current.editMeal("m1", { totalCalories: 700 }));
    } finally {
      full.mockRestore();
    }
    expect(readDoc(PATH)).toMatchObject({
      totalCalories: 700,
      revisionCount: 2,
    });
  });
});

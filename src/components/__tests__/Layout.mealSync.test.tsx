import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const state = vi.hoisted(() => ({
  uid: "queue-grill-user",
  auth: { currentUser: { uid: "queue-grill-user" } },
  db: {},
  errors: vi.fn(),
}));
vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: state.db, auth: state.auth }));
vi.mock("@/lib/auth", () => ({
  useUid: () => state.uid,
  useProfileSelector: <T,>(select: (profile: null) => T) => select(null),
}));
vi.mock("@/lib/errorReporting", () => ({ captureError: state.errors }));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/hooks/useNotifications", () => ({
  useNotifications: () => ({ unreadCount: 0 }),
}));
vi.mock("@/hooks/useReducedMotion", () => ({ useReducedMotion: () => true }));
vi.mock("@/features/program/commandOutbox", () => ({
  outboxLength: () => 0,
  queuedCommands: () => [],
  commandOutboxVersion: () => 0,
  subscribeCommandOutbox: () => () => {},
}));
vi.mock("framer-motion", async (importOriginal) => ({
  ...(await importOriginal<typeof import("framer-motion")>()),
  AnimatePresence: ({ children }: PropsWithChildren) => children,
}));

import Layout from "@/components/Layout";
import {
  flushQueue,
  queueDurableWrite,
  getQueueLength,
  unsyncedCounts,
  safeMerge,
  queueWorkoutCompletion,
} from "@/lib/offlineQueue";
import { createMealEntry } from "@/lib/mealEntry";
import { completeRun, type FinishedRun } from "@/lib/runCompletion";
import { Timestamp } from "firebase/firestore";
import {
  deferReads,
  failNextFirestore,
  pendingReads,
  readDoc,
  releaseAllReads,
  resetFirestore,
  resumeReads,
  seedFirestore,
  unfiredFailures,
  writeLog,
} from "@/test/firestoreHarness";

const uid = state.uid;
const meals = `users/${uid}/meals`;
const runs = `users/${uid}/runs`;
const workouts = `users/${uid}/workouts`;
const meal = {
  foodName: "Oats",
  totalCalories: 420,
  totalProtein: 20,
  date: "2026-10-16",
};
const banner = () => document.querySelector(".sync-line-host")!;
/** Opens what the line names, if it is not open, and hands back its button. */
const openSheet = async () => {
  if (!screen.queryByRole("dialog"))
    fireEvent.click(within(banner() as HTMLElement).getByRole("button"));
  await screen.findByRole("dialog");
};
async function tryAgain() {
  await openSheet();
  return screen.findByRole("button", { name: "Try again" });
}
const pressTryAgain = async () => {
  const button = await tryAgain();
  await act(async () => fireEvent.click(button));
};
const entries = () =>
  JSON.parse(localStorage.getItem("tropos_offline_queue") ?? "[]");
function App() {
  return (
    <MemoryRouter>
      <Layout />
    </MemoryRouter>
  );
}
function renderLayout() {
  return render(<App />);
}
function setNetwork(online: boolean) {
  Object.defineProperty(navigator, "onLine", {
    configurable: true,
    value: online,
  });
  act(() => window.dispatchEvent(new Event(online ? "online" : "offline")));
}
async function failMealOnce() {
  failNextFirestore("getDoc", { path: `${meals}/first`, code: "unavailable" });
  expect(
    await flushQueue(state.db as Parameters<typeof flushQueue>[0], uid)
  ).toBe(0);
  expect(unfiredFailures()).toEqual([]);
  expect(state.errors).toHaveBeenCalledWith(
    expect.objectContaining({ code: "unavailable" }),
    "network",
    expect.objectContaining({ collectionPath: meals, docId: "first" })
  );
}
beforeEach(() => {
  resetFirestore();
  localStorage.clear();
  state.uid = uid;
  state.auth.currentUser = { uid };
  state.errors.mockClear();
  Object.defineProperty(navigator, "onLine", {
    configurable: true,
    value: true,
  });
});
afterEach(() => {
  cleanup();
  expect(unfiredFailures()).toEqual([]);
  vi.useRealTimers();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe("meal sync status — real queue and Layout, shared Firestore fake", () => {
  it("shows the failed meal and pending changes without bypassing the failed write or auto-retrying on the status poll", async () => {
    queueDurableWrite(uid, meals, "first", meal);
    queueDurableWrite(uid, meals, "later-meal", { ...meal, foodName: "Rice" });
    queueDurableWrite(uid, runs, "later-run", {
      distance: 5000,
      duration: 1800,
    });
    queueDurableWrite(uid, workouts, "later-workout", { totalVolume: 1000 });
    await failMealOnce();
    expect(writeLog()).toEqual([]);
    expect(
      entries().map((entry: { failed?: boolean }) => !!entry.failed)
    ).toEqual([true, false, false, false]);
    expect(unsyncedCounts(uid)).toEqual({ waiting: 3, failed: 1, refused: 0 });
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    renderLayout();
    expect(banner()).toHaveTextContent("1 couldn’t sync · saved on this phone");
    expect(await tryAgain()).toBeEnabled();
    const names = (group: string) =>
      within(screen.getByRole("region", { name: group }))
        .getAllByRole("listitem")
        .map((row) => row.querySelector("p")!.textContent);
    expect(names("Couldn’t sync")).toEqual(["Oats"]);
    expect(names("Waiting").sort()).toEqual(["Rice", "Run, 5.0 km", "Workout"]);
    act(() => vi.advanceTimersByTime(9000));
    expect(getQueueLength(uid)).toBe(4);
    expect(writeLog()).toEqual([]);
    expect(state.errors).toHaveBeenCalledTimes(1);
  });

  it("keeps the same failed meal visible through a rejected UI retry and clears it only after acknowledgement", async () => {
    queueDurableWrite(uid, meals, "first", meal);
    await failMealOnce();
    const queuedId = entries()[0].id;
    renderLayout();
    expect(banner()).toHaveTextContent("1 couldn’t sync · saved on this phone");
    failNextFirestore("getDoc", {
      path: `${meals}/first`,
      code: "unavailable",
    });
    await pressTryAgain();
    await waitFor(() => expect(state.errors).toHaveBeenCalledTimes(2));
    expect(entries()).toEqual([
      expect.objectContaining({ id: queuedId, docId: "first", failed: true }),
    ]);
    expect(readDoc(`${meals}/first`)).toBeUndefined();
    expect(banner()).toHaveTextContent("1 couldn’t sync · saved on this phone");

    deferReads();
    await pressTryAgain();
    await waitFor(() => expect(pendingReads()).toEqual([`${meals}/first`]));
    // Asked once: a second tap while it is out asks nothing more.
    const trying = screen.getByRole("button", { name: "Trying…" });
    expect(trying).toHaveAttribute("aria-busy", "true");
    fireEvent.click(trying);
    expect(screen.queryByText("Synced")).toBeNull();
    expect(banner()).toHaveTextContent("1 couldn’t sync");
    expect(getQueueLength(uid)).toBe(1);
    await act(async () => {
      resumeReads();
      releaseAllReads();
    });
    await waitFor(() => expect(getQueueLength(uid)).toBe(0));
    expect(readDoc(`${meals}/first`)).toMatchObject(meal);
    expect(unsyncedCounts(uid).failed).toBe(0);
    expect(writeLog().map((write) => write.path)).toEqual([`${meals}/first`]);
    expect(banner()).toBeEmptyDOMElement();
    // It ticks off where it stood, and the sheet says all is well.
    expect(
      within(screen.getByRole("listitem")).getByText("Synced")
    ).toBeInTheDocument();
    expect(screen.getByText("Everything’s synced")).toBeInTheDocument();
  });

  it("distinguishes an offline pending meal from a failed meal, and offers Try again only online", async () => {
    setNetwork(false);
    queueDurableWrite(uid, meals, "first", meal);
    renderLayout();
    expect(banner()).toHaveTextContent("Offline · 1 saved on this phone");
    fireEvent.click(within(banner() as HTMLElement).getByRole("button"));
    expect(
      await screen.findByText("It syncs when you’re back online")
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    setNetwork(true);
    await act(async () => failMealOnce());
    expect(banner()).toHaveTextContent("1 couldn’t sync");
    expect(await tryAgain()).toBeEnabled();
    setNetwork(false);
    expect(banner()).toHaveTextContent("Offline · 1 saved on this phone");
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    expect(getQueueLength(uid)).toBe(1);
    expect(entries()[0].failed).toBe(true);
  });

  it("does not let an old account's delayed retry write or change the next account's status", async () => {
    queueDurableWrite(uid, meals, "first", meal);
    await failMealOnce();
    queueDurableWrite("other-user", "users/other-user/meals", "other", meal);
    const view = renderLayout();
    deferReads();
    await pressTryAgain();
    await waitFor(() => expect(pendingReads()).toEqual([`${meals}/first`]));
    state.uid = "other-user";
    state.auth.currentUser = { uid: state.uid };
    view.rerender(<App />);
    expect(banner()).toHaveTextContent(
      "Syncing 1 change · saved on this phone"
    );
    expect(banner()).not.toHaveTextContent("couldn’t");
    // Nor is the first account's sheet left open over the second.
    expect(screen.queryByRole("dialog")).toBeNull();
    await act(async () => {
      resumeReads();
      releaseAllReads();
    });
    await waitFor(() => expect(state.errors).toHaveBeenCalledTimes(2));
    expect(writeLog()).toEqual([]);
    expect(getQueueLength(uid)).toBe(1);
    expect(getQueueLength("other-user")).toBe(1);
    expect(unsyncedCounts(uid).failed).toBe(1);
    expect(unsyncedCounts("other-user").failed).toBe(0);
    expect(banner()).toHaveTextContent(
      "Syncing 1 change · saved on this phone"
    );
    state.uid = uid;
    state.auth.currentUser = { uid };
    view.rerender(<App />);
    expect(banner()).toHaveTextContent("1 couldn’t sync");
    await pressTryAgain();
    await waitFor(() => expect(getQueueLength(uid)).toBe(0));
    expect(readDoc(`${meals}/first`)).toMatchObject(meal);
    expect(readDoc("users/other-user/meals/other")).toBeUndefined();
    expect(getQueueLength("other-user")).toBe(1);
    expect(banner()).toBeEmptyDOMElement();
  });

  it("acknowledges an already saved meal without duplicating it or overwriting later diary edits", async () => {
    seedFirestore({
      [`${meals}/first`]: {
        ...meal,
        foodName: "Edited oats",
        totalCalories: 500,
      },
    });
    queueDurableWrite(uid, meals, "first", meal);
    await failMealOnce();
    renderLayout();
    await pressTryAgain();
    await waitFor(() => expect(getQueueLength(uid)).toBe(0));
    expect(readDoc(`${meals}/first`)).toMatchObject({
      foodName: "Edited oats",
      totalCalories: 500,
    });
    expect(writeLog()).toEqual([]);
    expect(banner()).toBeEmptyDOMElement();
  });

  it("disproves permanent stranding: a later flush retries failed records and drains unrelated writes", async () => {
    queueDurableWrite(uid, meals, "first", meal);
    queueDurableWrite(uid, runs, "later-run", { distance: 5000 });
    await failMealOnce();
    expect(
      await flushQueue(state.db as Parameters<typeof flushQueue>[0], uid)
    ).toBe(2);
    expect(readDoc(`${meals}/first`)).toMatchObject(meal);
    expect(readDoc(`${runs}/later-run`)).toMatchObject({ distance: 5000 });
    expect(getQueueLength(uid)).toBe(0);
  });

  it("disproves no recovery path: logging another meal automatically retries the failed meal", async () => {
    queueDurableWrite(uid, meals, "first", meal);
    await failMealOnce();
    await createMealEntry(uid, { ...meal, foodName: "Rice" }, "new-meal");
    await waitFor(() => expect(getQueueLength(uid)).toBe(0));
    expect(readDoc(`${meals}/first`)).toMatchObject(meal);
    expect(readDoc(`${meals}/new-meal`)).toMatchObject({ foodName: "Rice" });
  });

  it("disproves all activity being blocked: an online direct safeMerge still writes", async () => {
    queueDurableWrite(uid, meals, "first", meal);
    await failMealOnce();
    await safeMerge(
      state.db as Parameters<typeof safeMerge>[0],
      uid,
      `users/${uid}/logs`,
      "today",
      { weight: 82 }
    );
    expect(readDoc(`users/${uid}/logs/today`)).toMatchObject({ weight: 82 });
    expect(readDoc(`${meals}/first`)).toBeUndefined();
    expect(getQueueLength(uid)).toBe(1);
  });

  it("an actual new run completion also auto-retries the failed meal", async () => {
    queueDurableWrite(uid, meals, "first", meal);
    await failMealOnce();
    const run: FinishedRun = {
      points: [],
      distance: 5000,
      elapsed: 1800,
      avgPaceSeconds: 360,
      calories: 400,
      elevationGain: 0,
      splits: [],
      runConfig: null,
      notes: "",
      relativeEffort: null,
      paceVerdictTone: null,
      isInvalid: false,
      invalidReason: null,
      routeQuality: null,
      shoeId: null,
      bestEfforts: [],
    };
    completeRun({
      uid,
      author: {},
      runId: "actual-run",
      alreadySaved: false,
      run,
      route: { routePreview: [], mapLine: [], hidden: 0 },
      unit: "km",
    });
    await waitFor(() => expect(getQueueLength(uid)).toBe(0));
    expect(readDoc(`${meals}/first`)).toMatchObject(meal);
    expect(readDoc(`${runs}/actual-run`)).toMatchObject({
      distance: 5000,
      duration: 1800,
    });
  });

  it("actual workout completion also auto-retries the failed meal and resolves synced", async () => {
    queueDurableWrite(uid, meals, "first", meal);
    await failMealOnce();
    expect(
      await queueWorkoutCompletion(
        state.db as Parameters<typeof flushQueue>[0],
        uid,
        "actual-workout",
        { totalVolume: 1000 }
      )
    ).toBe("synced");
    expect(readDoc(`${meals}/first`)).toMatchObject(meal);
    expect(readDoc(`${workouts}/actual-workout`)).toMatchObject({
      totalVolume: 1000,
    });
    expect(getQueueLength(uid)).toBe(0);
  });

  it("positive control: a failed run offers actual Retry and clicking it drains the real queue", async () => {
    queueDurableWrite(uid, runs, "run", { distance: 5000 });
    failNextFirestore("getDoc", { path: `${runs}/run`, code: "unavailable" });
    expect(
      await flushQueue(state.db as Parameters<typeof flushQueue>[0], uid)
    ).toBe(0);
    renderLayout();
    expect(banner()).toHaveTextContent("1 couldn’t sync");
    await pressTryAgain();
    expect(readDoc(`${runs}/run`)).toMatchObject({ distance: 5000 });
    expect(getQueueLength(uid)).toBe(0);
    expect(banner()).toBeEmptyDOMElement();
  });

  it("preserves the deliberate create-delete-restore dependency when a create fails", async () => {
    queueDurableWrite(uid, meals, "first", meal);
    queueDurableWrite(
      uid,
      meals,
      "first",
      { deletedAt: Timestamp.fromMillis(1_700_000_000_000) },
      true
    );
    queueDurableWrite(uid, meals, "first", { deletedAt: null }, true);
    await failMealOnce();
    expect(readDoc(`${meals}/first`)).toBeUndefined();
    expect(writeLog()).toEqual([]);
    renderLayout();
    expect(banner()).toHaveTextContent(
      // One meal, however many changes to it wait.
      "1 couldn’t sync · saved on this phone"
    );
    await pressTryAgain();
    await waitFor(() => expect(getQueueLength(uid)).toBe(0));
    expect(readDoc(`${meals}/first`)).toMatchObject({
      ...meal,
      deletedAt: null,
    });
    expect(writeLog().map((write) => write.op)).toEqual([
      "set",
      "set:merge",
      "set:merge",
    ]);
    expect(getQueueLength(uid)).toBe(0);
  });
});

describe("a meal the server refuses for good", () => {
  async function refuseMeal() {
    failNextFirestore("getDoc", {
      path: `${meals}/first`,
      code: "permission-denied",
    });
    await flushQueue(state.db as Parameters<typeof flushQueue>[0], uid);
    expect(unfiredFailures()).toEqual([]);
  }

  it("can be discarded with its Undo, after a confirmation, and nothing is written", async () => {
    queueDurableWrite(uid, meals, "first", meal);
    queueDurableWrite(
      uid,
      meals,
      "first",
      { deletedAt: Timestamp.fromMillis(1_700_000_000_000) },
      true
    );
    queueDurableWrite(uid, meals, "later", { ...meal, foodName: "Rice" });
    await refuseMeal();
    // The flush went past it: the later meal synced.
    expect(readDoc(`${meals}/later`)?.foodName).toBe("Rice");
    renderLayout();
    expect(banner()).toHaveTextContent("1 couldn’t sync · saved on this phone");

    await openSheet();
    expect(await screen.findByText("1 change can’t be saved")).toBeVisible();
    // Trying again would fail the same way, so it is not offered.
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Discard Oats" }));
    expect(
      screen.getByRole("alertdialog", { name: "Discard Oats?" })
    ).toHaveTextContent(
      "Trying again won’t save it. Discarding removes it from this phone for good. You can log the meal again."
    );
    expect(getQueueLength(uid)).toBe(2);
    await act(async () =>
      fireEvent.click(screen.getByRole("button", { name: "Discard" }))
    );

    await waitFor(() => expect(getQueueLength(uid)).toBe(0));
    await waitFor(() => expect(banner()).toHaveTextContent(""));
    // Let go, not synced: nothing ticks, and the sheet goes.
    expect(screen.queryByText("Everything’s synced")).toBeNull();
    await flushQueue(state.db as Parameters<typeof flushQueue>[0], uid);
    // The Undo was discarded with its meal, never applied on its own.
    expect(readDoc(`${meals}/first`)).toBeUndefined();
  });

  it("keeps the meal when the person cancels", async () => {
    queueDurableWrite(uid, meals, "first", meal);
    await refuseMeal();
    renderLayout();
    await openSheet();
    fireEvent.click(
      await screen.findByRole("button", { name: "Discard Oats" })
    );
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(getQueueLength(uid)).toBe(1);
    expect(banner()).toHaveTextContent("1 couldn’t sync");
  });

  it("is not offered for a meal a retry can still save", async () => {
    queueDurableWrite(uid, meals, "first", meal);
    await failMealOnce();
    renderLayout();
    expect(await tryAgain()).toBeEnabled();
    expect(screen.queryByRole("button", { name: /^Discard/ })).toBeNull();
  });
});

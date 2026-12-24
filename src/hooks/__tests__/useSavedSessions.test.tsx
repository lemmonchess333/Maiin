/**
 * The shared saved-session engine (`useSavedSessions`), through both of its
 * sources: runs (`useSavedRuns`) and workouts.
 *
 * Its two readiness signals mean different things. `loading` is for
 * display: a session saved on this phone shows at once, so a queued one is
 * enough to stop loading. `answered` is for readers that save what they
 * derive (the streak): only the list itself answers. A streak counted from
 * the one queued session would overwrite the saved streak.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {} }));
vi.mock("@/lib/auth", () => ({ useUid: () => "runner" }));

import {
  STREAM_LINGER_MAX,
  dropLingeringStreams,
  lingerStream,
} from "@/lib/sharedStreamRegistry";
import { useSavedRuns } from "../useSavedRuns";
import {
  activeSharedSessionStreamCount,
  useSavedSessions,
} from "../useSavedSessions";
import { SAVED_WORKOUTS } from "@/lib/savedWorkouts";
import { queueDurableWrite } from "@/lib/offlineQueue";
import {
  failNextFirestore,
  resetFirestore,
  seedFirestore,
  setSnapshotMetadata,
  unfiredFailures,
} from "@/test/firestoreHarness";
import { savedRunDoc, savedWorkoutDoc } from "@/test/sessionFixtures";

const WINDOW = { latest: 10 } as const;

beforeEach(() => {
  resetFirestore();
  localStorage.clear();
  seedFirestore({
    "users/runner/runs/old": savedRunDoc("2026-09-01", { distance: 8000 }),
  });
});
afterEach(() => cleanup());

describe("useSavedRuns readiness", () => {
  it("shows a queued run before the list answers, without calling it an answer", async () => {
    queueDurableWrite(
      "runner",
      "users/runner/runs",
      "queued",
      savedRunDoc("2026-09-02", { distance: 5000 })
    );
    const seen: { ids: string[]; loading: boolean; answered: boolean }[] = [];
    const { result } = renderHook(() => {
      const value = useSavedRuns(WINDOW);
      seen.push({
        ids: value.runs.map((run) => run.id),
        loading: value.loading,
        answered: value.answered,
      });
      return value;
    });

    // The first render, before the live query has answered.
    expect(seen[0]).toEqual({
      ids: ["queued"],
      loading: false,
      answered: false,
    });
    await waitFor(() => expect(result.current.answered).toBe(true));
    expect(result.current.runs.map((run) => run.id)).toEqual(["queued", "old"]);
  });

  it("is loading and unanswered until the list answers when nothing is queued", async () => {
    const seen: { loading: boolean; answered: boolean }[] = [];
    const { result } = renderHook(() => {
      const value = useSavedRuns(WINDOW);
      seen.push({ loading: value.loading, answered: value.answered });
      return value;
    });
    expect(seen[0]).toEqual({ loading: true, answered: false });
    await waitFor(() => expect(result.current.answered).toBe(true));
    expect(result.current.loading).toBe(false);
  });
});

describe("useSavedRuns: where a run was run (Pgm8)", () => {
  it("reads a treadmill run as one, saved before Pgm8 or since, and keeps it through a queued edit", async () => {
    seedFirestore({
      // Since Pgm8: the plan's type, on the treadmill.
      "users/runner/runs/belt-new": savedRunDoc("2026-09-03", {
        activityType: "long",
        place: "treadmill",
      }),
      // Before: the treadmill was the run's type.
      "users/runner/runs/belt-old": savedRunDoc("2026-09-02", {
        activityType: "treadmill",
      }),
      // Outdoors, saved since Pgm8.
      "users/runner/runs/road": savedRunDoc("2026-09-04", { place: null }),
    });
    // A note added offline: a merge that leaves the place alone.
    queueDurableWrite(
      "runner",
      "users/runner/runs",
      "belt-new",
      { notes: "Hills on the belt" },
      true
    );
    const { result } = renderHook(() => useSavedRuns(WINDOW));
    await waitFor(() => expect(result.current.answered).toBe(true));
    const byId = Object.fromEntries(
      result.current.runs.map((run) => [run.id, run])
    );
    expect(byId["belt-new"]).toMatchObject({
      activityType: "long",
      place: "treadmill",
    });
    expect(byId["belt-old"]).toMatchObject({
      activityType: "treadmill",
      place: "treadmill",
    });
    expect(byId.road.place).toBeUndefined();
    expect(byId.old.place).toBeUndefined();
  });
});

describe("the same engine for workouts", () => {
  it("reports a refresh failure while preserving already visible sessions", async () => {
    seedFirestore({
      "users/runner/workouts/saved": savedWorkoutDoc("2026-09-01"),
    });
    const { result } = renderHook(() =>
      useSavedSessions(SAVED_WORKOUTS, "runner", { all: true })
    );
    await waitFor(() => expect(result.current.evidenceReady).toBe(true));
    expect(result.current.items.map((item) => item.id)).toEqual(["saved"]);
    failNextFirestore("onSnapshot", { path: "users/runner/workouts" });
    act(() => result.current.refresh());
    await waitFor(() => expect(result.current.readFailed).toBe(true));
    expect(unfiredFailures()).toEqual([]);
    expect(result.current.items.map((item) => item.id)).toEqual(["saved"]);
    expect(result.current.failed).toBe(false);
    expect(result.current.evidenceReady).toBe(false);
    act(() => result.current.refresh());
    await waitFor(() => expect(result.current.evidenceReady).toBe(true));
    expect(result.current.readFailed).toBe(false);
  });
  it("shows a workout finished on this phone, and answers with the list", async () => {
    seedFirestore({
      "users/runner/workouts/synced": savedWorkoutDoc("2026-09-01"),
    });
    queueDurableWrite(
      "runner",
      "users/runner/workouts",
      "offline",
      savedWorkoutDoc("2026-09-02")
    );
    const seen: { ids: string[]; loading: boolean; answered: boolean }[] = [];
    const { result } = renderHook(() => {
      const value = useSavedSessions(SAVED_WORKOUTS, "runner", {
        latest: 10,
      });
      seen.push({
        ids: value.items.map((w) => w.id),
        loading: value.loading,
        answered: value.answered,
      });
      return value;
    });

    expect(seen[0]).toEqual({
      ids: ["offline"],
      loading: false,
      answered: false,
    });
    await waitFor(() => expect(result.current.answered).toBe(true));
    expect(result.current.items.map((w) => w.id)).toEqual([
      "offline",
      "synced",
    ]);
  });

  it("never shows one account's workouts under another", async () => {
    seedFirestore({
      "users/a/workouts/mine": savedWorkoutDoc("2026-09-01"),
    });
    const seen: { uid: string; ids: string[] }[] = [];
    const { result, rerender } = renderHook(
      ({ uid }: { uid: string }) => {
        const value = useSavedSessions(SAVED_WORKOUTS, uid, { all: true });
        seen.push({ uid, ids: value.items.map((w) => w.id) });
        return value;
      },
      { initialProps: { uid: "a" } }
    );
    // POSITIVE anchor: account A's workout is showing before the switch.
    await waitFor(() =>
      expect(result.current.items.map((w) => w.id)).toEqual(["mine"])
    );
    rerender({ uid: "b" });
    await waitFor(() => expect(result.current.answered).toBe(true));
    const underB = seen.filter((render) => render.uid === "b");
    expect(underB.length).toBeGreaterThan(0);
    for (const render of underB) expect(render.ids).toEqual([]);
  });
});

describe("a count or a sum waits for `settled`", () => {
  it("is answered by the cache, and settled by the server", async () => {
    setSnapshotMetadata("users/runner/runs", { fromCache: true });
    const { result } = renderHook(() => useSavedRuns(WINDOW));
    await waitFor(() => expect(result.current.answered).toBe(true));
    expect(result.current.settled).toBe(false);

    act(() => setSnapshotMetadata("users/runner/runs", { fromCache: false }));
    await waitFor(() => expect(result.current.settled).toBe(true));
  });
});

describe("shared ref-counted live session pool", () => {
  it("deduplicates concurrent subscribers with the same window and keeps the stream a while after the last unmounts", async () => {
    const first = renderHook(() => useSavedRuns(WINDOW));
    const second = renderHook(() => useSavedRuns(WINDOW));
    await waitFor(() => expect(first.result.current.answered).toBe(true));
    expect(second.result.current.answered).toBe(true);
    expect(activeSharedSessionStreamCount()).toBe(1);

    // Late joiner gets the already-answered snapshot synchronously on render 1.
    const third = renderHook(() => useSavedRuns(WINDOW));
    expect(third.result.current.answered).toBe(true);
    expect(third.result.current.runs.map((r) => r.id)).toEqual(["old"]);
    expect(activeSharedSessionStreamCount()).toBe(1);

    first.unmount();
    second.unmount();
    expect(activeSharedSessionStreamCount()).toBe(1);
    third.unmount();
    // Kept: the next screen is answered on its first render.
    expect(activeSharedSessionStreamCount()).toBe(1);
    const fourth = renderHook(() => useSavedRuns(WINDOW));
    expect(fourth.result.current.answered).toBe(true);
    expect(fourth.result.current.runs.map((r) => r.id)).toEqual(["old"]);
    fourth.unmount();
    dropLingeringStreams(null);
    expect(activeSharedSessionStreamCount()).toBe(0);
  });

  it("borrows an active covering superset stream and rebinds when the host is closed", async () => {
    seedFirestore({
      "users/runner/runs/aug": savedRunDoc("2026-08-15", { distance: 6000 }),
      "users/runner/runs/sep": savedRunDoc("2026-09-10", { distance: 10000 }),
    });
    const wide = renderHook(() => useSavedRuns({ all: true }));
    await waitFor(() => expect(wide.result.current.answered).toBe(true));
    expect(activeSharedSessionStreamCount()).toBe(1);

    const narrow = renderHook(() =>
      useSavedRuns({ since: "2026-09-01", until: "2026-09-30" })
    );
    // Reuses the active `{ all: true }` stream without opening a second listener.
    expect(activeSharedSessionStreamCount()).toBe(1);
    expect(narrow.result.current.answered).toBe(true);
    expect(narrow.result.current.runs.map((r) => r.id)).toEqual(["sep", "old"]);

    // The wide screen closes: its stream is kept, and narrow stays on it.
    wide.unmount();
    expect(activeSharedSessionStreamCount()).toBe(1);
    expect(narrow.result.current.answered).toBe(true);

    // The wide stream is closed for good: narrow opens its own.
    act(() => {
      for (let i = 0; i <= STREAM_LINGER_MAX; i++)
        lingerStream({}, "runner", () => {});
    });
    await waitFor(() => expect(narrow.result.current.answered).toBe(true));
    expect(activeSharedSessionStreamCount()).toBe(1);
    expect(narrow.result.current.runs.map((r) => r.id)).toEqual(["sep", "old"]);

    narrow.unmount();
    dropLingeringStreams(null);
    expect(activeSharedSessionStreamCount()).toBe(0);
  });

  it("gives a borrower its own read when the stream it borrowed fails, and keeps its rows meanwhile", async () => {
    seedFirestore({
      "users/runner/workouts/push": savedWorkoutDoc("2026-09-01"),
    });
    const { result, unmount } = renderHook(() => ({
      wide: useSavedSessions(SAVED_WORKOUTS, "runner", { all: true }),
      narrow: useSavedSessions(SAVED_WORKOUTS, "runner", WINDOW),
    }));
    await waitFor(() => expect(result.current.narrow.answered).toBe(true));
    expect(activeSharedSessionStreamCount()).toBe(1);

    // From here the cache answers first, as it does on a phone.
    act(() =>
      setSnapshotMetadata("users/runner/workouts", { fromCache: true })
    );
    failNextFirestore("onSnapshot", { path: "users/runner/workouts" });
    act(() => result.current.wide.refresh());
    expect(unfiredFailures()).toEqual([]);
    expect(result.current.wide.readFailed).toBe(true);
    expect(result.current.narrow.items.map((w) => w.id)).toEqual(["push"]);
    // A total drawn from them stays up while they are asked for again.
    expect(result.current.narrow.settled).toBe(true);
    await waitFor(() => expect(result.current.narrow.answered).toBe(true));
    expect(result.current.narrow.loading).toBe(false);
    expect(result.current.narrow.readFailed).toBe(false);
    expect(result.current.narrow.items.map((w) => w.id)).toEqual(["push"]);

    unmount();
    dropLingeringStreams(null);
    expect(activeSharedSessionStreamCount()).toBe(0);
  });

  it("lends the newest workouts to a narrower window while they are all there are", async () => {
    seedFirestore({
      "users/runner/workouts/old": savedWorkoutDoc("2026-08-01"),
      "users/runner/workouts/new": savedWorkoutDoc("2026-09-10"),
    });
    const { result, unmount } = renderHook(() => ({
      newest: useSavedSessions(SAVED_WORKOUTS, "runner", { latest: 3 }),
      month: useSavedSessions(SAVED_WORKOUTS, "runner", {
        since: "2026-09-01",
      }),
    }));
    await waitFor(() => expect(result.current.month.answered).toBe(true));
    expect(activeSharedSessionStreamCount()).toBe(1);
    expect(result.current.month.items.map((w) => w.id)).toEqual(["new"]);

    // Two more: the newest three are full and may have cut something off, so
    // the month reads for itself and misses nothing.
    await act(async () =>
      seedFirestore({
        "users/runner/workouts/a": savedWorkoutDoc("2026-09-11"),
        "users/runner/workouts/b": savedWorkoutDoc("2026-09-12"),
        "users/runner/workouts/c": savedWorkoutDoc("2026-09-13"),
      })
    );
    await waitFor(() =>
      expect(result.current.month.items.map((w) => w.id)).toEqual([
        "c",
        "b",
        "a",
        "new",
      ])
    );
    expect(result.current.newest.items.map((w) => w.id)).toEqual([
      "c",
      "b",
      "a",
    ]);
    expect(activeSharedSessionStreamCount()).toBe(2);
    unmount();
    dropLingeringStreams(null);
  });

  it("never draws a full stream's first answer as a wider window's", async () => {
    seedFirestore(
      Object.fromEntries(
        ["01", "02", "03", "04", "05"].map((d) => [
          `users/runner/workouts/${d}`,
          savedWorkoutDoc(`2026-09-${d}`),
        ])
      )
    );
    const answers: string[][] = [];
    const { result, unmount } = renderHook(() => {
      const newest = useSavedSessions(SAVED_WORKOUTS, "runner", { latest: 2 });
      const month = useSavedSessions(SAVED_WORKOUTS, "runner", {
        since: "2026-09-01",
      });
      if (month.answered) answers.push(month.items.map((w) => w.id));
      return { newest, month };
    });
    await waitFor(() => expect(result.current.month.answered).toBe(true));
    expect(answers.length).toBeGreaterThan(0);
    for (const ids of answers) expect(ids).toHaveLength(5);
    unmount();
    dropLingeringStreams(null);
  });

  it("keeps its rows as they are when the server only agrees with the cache", async () => {
    setSnapshotMetadata("users/runner/runs", { fromCache: true });
    const { result } = renderHook(() => useSavedRuns(WINDOW));
    await waitFor(() => expect(result.current.answered).toBe(true));
    const { runs } = result.current;
    expect(runs).toHaveLength(1);
    act(() => setSnapshotMetadata("users/runner/runs", { fromCache: false }));
    await waitFor(() => expect(result.current.evidenceReady).toBe(true));
    expect(result.current.runs).toBe(runs);
  });
});

/**
 * What the challenges hook reads, and when. Challenges are never deleted,
 * and every join or leave anywhere rewrites a challenge's
 * `participantCount`, so the listener reaches back only as far as the
 * finale window and the progress and leaderboard reads follow the
 * challenges' ids, not each snapshot.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import { Timestamp } from "firebase/firestore";
import {
  deferReads,
  failNextFirestore,
  flushSnapshots,
  pendingReads,
  readLog,
  rejectRead,
  releaseAllReads,
  resetFirestore,
  resumeReads,
  seedFirestore,
  setSnapshotMetadata,
  unfiredFailures,
} from "@/test/firestoreHarness";
import { useChallenges } from "../useChallenges";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {} }));
vi.mock("@/lib/auth", () => ({ useUid: () => "athlete-a" }));
vi.mock("@/hooks/useRestrictedStatus", () => ({
  useRestrictedStatus: () => ({ isRestricted: false, loading: false }),
}));
vi.mock("@/lib/toast", () => ({ toast: { error: vi.fn() } }));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn() } }));

const DAY = 86_400_000;
/** A UTC midnight `days` from the pinned clock's day. */
const dayFromNow = (days: number) => {
  const d = new Date(Date.now() + days * DAY);
  d.setUTCHours(0, 0, 0, 0);
  return Timestamp.fromDate(d);
};
const definition = (startDays: number, endDays: number) => ({
  name: "Training Minutes",
  metric: "training_minutes",
  type: "monthly",
  icon: "clock",
  tiers: { bronze: 120, silver: 300, gold: 600 },
  startDate: dayFromNow(startDays),
  endDate: dayFromNow(endDays),
  participantCount: 1,
});
const progress = (currentValue: number) => ({
  currentValue,
  tierAchieved: null,
  joinedAt: dayFromNow(-2),
});

/** The one-shot reads: progress (`getDoc`) and leaderboards (`getDocs`). */
const oneShotReads = () =>
  readLog().filter((r) => r.op === "getDoc" || r.op === "getDocs");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-15T12:00:00Z"));
  resetFirestore();
  seedFirestore({
    "challenges/open": definition(-14, 16),
    "challenges/just-ended": definition(-33, -3),
    "challenges/open/participants/athlete-a": progress(150),
    "challenges/open/participants/athlete-b": progress(90),
  });
});
afterEach(async () => {
  cleanup();
  resumeReads();
  releaseAllReads();
  await flushSnapshots();
  vi.useRealTimers();
});

describe("useChallenges reads", () => {
  it("a participant count changing anywhere starts no progress or leaderboard read", async () => {
    const { result } = renderHook(() => useChallenges());
    await flushSnapshots();
    await flushSnapshots();
    expect(result.current.challenges.map((c) => c.id)).toEqual(["open"]);
    expect(result.current.leaderboards.open?.map((p) => p.uid)).toEqual([
      "athlete-a",
      "athlete-b",
    ]);

    // Held reads are the one-shot ones; a listener's re-delivery is not one.
    deferReads();
    await act(async () => {
      seedFirestore({
        "challenges/open": { ...definition(-14, 16), participantCount: 2 },
        "challenges/just-ended": {
          ...definition(-33, -3),
          participantCount: 5,
        },
      });
      await flushSnapshots();
    });

    expect(pendingReads()).toEqual([]);
  });

  it("pull-to-refresh reads the progress and the boards again", async () => {
    const { result } = renderHook(() => useChallenges());
    await flushSnapshots();
    await flushSnapshots();
    const before = oneShotReads();

    await act(async () => {
      await result.current.refreshProgress();
      await flushSnapshots();
    });

    const after = oneShotReads().slice(before.length);
    expect(after.some((r) => r.op === "getDoc")).toBe(true);
    expect(
      after.some(
        (r) => r.op === "getDocs" && r.path === "challenges/open/participants"
      )
    ).toBe(true);
  });

  it("reaches back only as far as the finale window", async () => {
    const undated: Record<string, unknown> = { ...definition(0, 1) };
    delete undated.endDate;
    seedFirestore({
      "challenges/long-ended": definition(-60, -30),
      "challenges/undated": undated,
    });
    renderHook(() => useChallenges());
    await flushSnapshots();
    await flushSnapshots();
    const progressReads = oneShotReads()
      .filter((r) => r.op === "getDoc")
      .map((r) => r.path);
    expect(progressReads).toContain("challenges/open/participants/athlete-a");
    expect(progressReads).toContain(
      "challenges/just-ended/participants/athlete-a"
    );
    expect(progressReads.some((p) => p.includes("long-ended"))).toBe(false);
    expect(progressReads.some((p) => p.includes("undated"))).toBe(false);
  });
});

/* `loading` is what Together holds its placeholders on. It ends on the
   two answers the page is drawn from, the challenges and the person's own
   places in them, and on nothing else. A timer that ended it would run
   out on a slow connection, and the page would say "No active challenges"
   until the answer came. With only the challenges in hand it would draw
   everyone as not joined, then move the joined ones up the page.

   The fake answers a listener as it subscribes, so the wait these tests
   can hold open is the second one, the person's own places. */
describe("useChallenges loading", () => {
  const MINE = "challenges/weekly/participants/athlete-a";

  beforeEach(() => {
    // A challenge with no live listener on the person's place in it, so
    // the one-shot read is the only thing that can say they are in it.
    resetFirestore();
    seedFirestore({
      "challenges/weekly": {
        ...definition(-3, 4),
        name: "Weekly Warrior",
        metric: "workout_count",
        type: "weekly",
      },
      [MINE]: progress(1),
    });
  });

  it("holds until the person's own places have been read", async () => {
    deferReads();
    const { result } = renderHook(() => useChallenges());
    await flushSnapshots();
    await flushSnapshots();
    // The challenges are in hand, and who is in them is not known yet.
    expect(result.current.challenges.map((c) => c.id)).toEqual(["weekly"]);
    expect(result.current.loading).toBe(true);

    resumeReads();
    releaseAllReads();
    await flushSnapshots();
    await flushSnapshots();
    expect(result.current.loading).toBe(false);
    expect(result.current.myChallenges.map((c) => c.id)).toEqual(["weekly"]);
    expect(result.current.availableChallenges).toEqual([]);
  });

  it("asks for every place together, not one after the other", async () => {
    seedFirestore({
      "challenges/monthly": {
        ...definition(-14, 16),
        metric: "total_km",
      },
    });
    deferReads();
    renderHook(() => useChallenges());
    await flushSnapshots();
    await flushSnapshots();
    expect(
      pendingReads().filter((path) => path.endsWith("/athlete-a"))
    ).toHaveLength(2);
  });

  it("no clock ends it while that read is still out", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    vi.setSystemTime(new Date("2026-10-15T12:00:00Z"));
    deferReads();
    const { result } = renderHook(() => useChallenges());
    await flushSnapshots();
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(result.current.loading).toBe(true);
  });

  it("a read of them that fails ends it too", async () => {
    deferReads();
    const { result } = renderHook(() => useChallenges());
    await flushSnapshots();
    await flushSnapshots();
    expect(result.current.loading).toBe(true);

    // Pull-to-refresh asks again, and that read fails.
    let refresh: Promise<void> = Promise.resolve();
    act(() => {
      refresh = result.current.refreshProgress();
    });
    const settled = refresh.then(
      () => "read",
      () => "failed"
    );
    expect(rejectRead(pendingReads().lastIndexOf(MINE))).toBe(true);
    expect(await settled).toBe("failed");
    await flushSnapshots();

    expect(result.current.loading).toBe(false);
    // Nothing was learnt, so nothing is claimed: the page shows the
    // challenge as it would to someone not in it.
    expect(result.current.myChallenges).toEqual([]);
  });

  it("with no challenge at all it ends on the empty answer", async () => {
    resetFirestore();
    const { result } = renderHook(() => useChallenges());
    await flushSnapshots();
    expect(result.current.loading).toBe(false);
    expect(result.current.challenges).toEqual([]);
  });
});

/* The weekly card's leaders come from the challenge's board, which is read
   after the card is drawn. `boardsLoading` is what the card keeps their
   room on: a board that is missing while it is true is still on its way. */
describe("useChallenges boards", () => {
  const BOARD = "challenges/weekly/participants";

  beforeEach(() => {
    resetFirestore();
    seedFirestore({
      "challenges/weekly": {
        ...definition(-3, 4),
        name: "Weekly Warrior",
        metric: "workout_count",
        type: "weekly",
      },
      [`${BOARD}/athlete-a`]: progress(1),
    });
  });

  it("are still out until they have been read", async () => {
    deferReads();
    const { result } = renderHook(() => useChallenges());
    await flushSnapshots();
    await flushSnapshots();
    expect(result.current.boardsLoading).toBe(true);
    expect(result.current.leaderboards.weekly).toBeUndefined();

    resumeReads();
    releaseAllReads();
    await flushSnapshots();
    await flushSnapshots();
    expect(result.current.boardsLoading).toBe(false);
    expect(result.current.leaderboards.weekly?.map((p) => p.uid)).toEqual([
      "athlete-a",
    ]);
  });

  it("a board that could not be read ends the wait too", async () => {
    deferReads();
    const { result } = renderHook(() => useChallenges());
    await flushSnapshots();
    await flushSnapshots();
    expect(result.current.boardsLoading).toBe(true);
    expect(rejectRead(pendingReads().indexOf(BOARD))).toBe(true);
    await flushSnapshots();
    await flushSnapshots();
    // No board, and nothing more to wait for: the card lets its room go.
    expect(result.current.boardsLoading).toBe(false);
    expect(result.current.leaderboards.weekly).toBeUndefined();
  });

  it("with no challenge there is no board to wait for", async () => {
    resetFirestore();
    const { result } = renderHook(() => useChallenges());
    await flushSnapshots();
    expect(result.current.boardsLoading).toBe(false);
  });
});

/* "No active challenges" is said only when the server has said so. An
   empty list from the phone's cache (offline, or before the server's
   first answer) or a read that failed is not the server's answer, and
   the card says what happened instead. */
describe("useChallenges listUnconfirmed", () => {
  beforeEach(() => {
    resetFirestore();
  });

  it("is set for an empty list from the cache, and cleared by the server's answer", async () => {
    setSnapshotMetadata("challenges", { fromCache: true });
    const { result } = renderHook(() => useChallenges());
    await flushSnapshots();
    expect(result.current.loading).toBe(false);
    expect(result.current.challenges).toEqual([]);
    expect(result.current.listUnconfirmed).toBe(true);

    // The server answers with the same empty list: only the metadata
    // changes, which the listener asks to hear.
    await act(async () => {
      setSnapshotMetadata("challenges", { fromCache: false });
    });
    await flushSnapshots();
    expect(result.current.listUnconfirmed).toBe(false);
  });

  it("is set when the read fails", async () => {
    failNextFirestore("onSnapshot", { path: "challenges" });
    const { result } = renderHook(() => useChallenges());
    await flushSnapshots();
    expect(unfiredFailures()).toEqual([]);
    expect(result.current.loading).toBe(false);
    expect(result.current.listUnconfirmed).toBe(true);
  });

  it("is not set for challenges the cache holds", async () => {
    seedFirestore({ "challenges/monthly": definition(-14, 16) });
    setSnapshotMetadata("challenges", { fromCache: true });
    const { result } = renderHook(() => useChallenges());
    await flushSnapshots();
    await flushSnapshots();
    expect(result.current.challenges.map((c) => c.id)).toEqual(["monthly"]);
    expect(result.current.listUnconfirmed).toBe(false);
  });
});

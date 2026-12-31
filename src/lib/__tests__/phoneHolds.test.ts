// @vitest-environment jsdom
/**
 * What the phone holds, on the five real queues: only the server and the
 * programme's callable are stand-ins. What each row is called is
 * `unsynced.test.ts`'s.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const world = vi.hoisted(() => ({
  auth: { currentUser: { uid: "a" } },
  post: vi.fn(),
  link: vi.fn(),
  plan: vi.fn(async (_uid: string) => 0),
}));
vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {}, auth: world.auth }));
vi.mock("@/lib/errorReporting", () => ({ captureError: vi.fn() }));
vi.mock("@/lib/socialApi", () => ({ postActivity: world.post }));
vi.mock("@/lib/sessionDelete", () => ({ recordSharedActivity: world.link }));
vi.mock("@/features/program/programCommandClient", () => ({
  flushProgramCommands: world.plan,
}));

import {
  failNextFirestore,
  readDoc,
  resetFirestore,
  unfiredFailures,
} from "@/test/firestoreHarness";
import {
  enqueueCommand,
  type OutboxEntry,
} from "@/features/program/commandOutbox";
import { queueDurableWrite } from "../offlineQueue";
import {
  discardPhoneHold,
  phoneHoldCounts,
  phoneHolds,
  phoneHoldsVersion,
  sendPhoneHolds,
  subscribePhoneHolds,
} from "../phoneHolds";
import { enqueueShare, withdrawQueuedShare } from "../shareComposer";
import { unsyncedChanges } from "../unsynced";
import { queueWater } from "../waterActions";
import { queueWeightEntry } from "../weightQueue";

const run = { kind: "run", id: "r1" } as const;
const drink = (uid: string, id: string) =>
  queueWater(uid, {
    id,
    date: "2026-12-30",
    delta: 250,
    targetMl: 2000,
    queuedAt: 0,
  });
/** One of each on the phone, and a second weight for the same day. */
async function holdOneOfEach(uid: string) {
  world.auth.currentUser = { uid };
  queueDurableWrite(uid, `users/${uid}/runs`, "r1", { distance: 5000 });
  enqueueCommand(uid, {
    commandId: `c-${uid}`,
    kind: "adjustSession",
  } as unknown as OutboxEntry["command"]);
  queueWeightEntry(uid, "2026-12-30", 82);
  queueWeightEntry(uid, "2026-12-30", 82.4);
  drink(uid, `${uid}-1`);
  drink(uid, `${uid}-2`);
  enqueueShare(uid, { type: "run", runName: "Hills" }, run);
  // Each queue tries at once, and puts the try away a moment later.
  await new Promise((resolve) => setTimeout(resolve));
}
const setNetwork = (online: boolean) =>
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(online);
const named = (uid: string) =>
  unsyncedChanges(phoneHolds(uid), { distance: "km", weight: "kg" });
/** What the line counts, held to what the sheet behind it names. */
function counts(uid = "a") {
  const line = phoneHoldCounts(uid);
  const rows = named(uid);
  const total = (stuck: boolean) =>
    rows
      .filter((r) => (r.state !== "waiting") === stuck)
      .reduce((sum, r) => sum + r.count, 0);
  expect({ waiting: total(false), stuck: total(true) }).toEqual(line);
  return [line.waiting, line.stuck];
}

beforeEach(() => {
  resetFirestore();
  localStorage.clear();
  vi.restoreAllMocks();
  world.post.mockReset().mockResolvedValue("post-1");
  world.link.mockReset();
  world.plan.mockReset().mockResolvedValue(0);
  world.auth.currentUser = { uid: "a" };
  setNetwork(false);
});

describe("what the phone holds", () => {
  it("counts a run, a plan change, a day's weight, each drink and a post, for this account only", async () => {
    await holdOneOfEach("b");
    expect(counts("a")).toEqual([0, 0]);
    await holdOneOfEach("a");
    expect(counts("a")).toEqual([6, 0]);
    expect(counts("b")).toEqual([6, 0]);
  });

  it("sends all of it, and leaves another account's alone", async () => {
    await holdOneOfEach("b");
    await holdOneOfEach("a");
    setNetwork(true);
    await sendPhoneHolds("a");
    expect(readDoc("users/a/runs/r1")?.distance).toBe(5000);
    expect(readDoc("users/a/bodyweightLogs/2026-12-30")?.weight).toBe(82.4);
    expect(readDoc("users/a/waterLog/2026-12-30")?.ml).toBe(500);
    expect(world.plan.mock.calls).toEqual([["a"]]);
    expect(world.post).toHaveBeenCalledTimes(1);
    // Only the plan's, which the callable's stand-in never took.
    expect(counts("a")).toEqual([1, 0]);
    expect(counts("b")).toEqual([6, 0]);
  });

  it("sends nothing without a connection", async () => {
    await holdOneOfEach("a");
    await sendPhoneHolds("a");
    expect(world.post).not.toHaveBeenCalled();
    expect(counts()).toEqual([6, 0]);
  });

  it("counts what could not be sent apart, and one that fails holds up no other", async () => {
    await holdOneOfEach("a");
    setNetwork(true);
    failNextFirestore("getDoc", {
      path: "users/a/waterLog/2026-12-30",
      code: "unavailable",
    });
    world.post.mockRejectedValue(
      Object.assign(new Error(), { code: "unavailable" })
    );
    world.plan.mockRejectedValue(new Error("offline"));
    await sendPhoneHolds("a");
    expect(readDoc("users/a/runs/r1")?.distance).toBe(5000);
    expect(named("a").map((r) => [r.kind, r.state])).toContainEqual([
      "post",
      "failed",
    ]);
    expect(unfiredFailures()).toEqual([]);
    expect(readDoc("users/a/bodyweightLogs/2026-12-30")?.weight).toBe(82.4);
    // The plan's change waits; the post and both drinks need another try.
    expect(counts()).toEqual([1, 3]);
    world.post.mockResolvedValue("post-1");
    await sendPhoneHolds("a");
    expect(counts()).toEqual([1, 0]);
  });

  it("holds nothing it can name while the phone's store refuses to be read", async () => {
    await holdOneOfEach("a");
    const read = vi
      .spyOn(Storage.prototype, "getItem")
      .mockImplementation(() => {
        throw new DOMException("refused", "SecurityError");
      });
    expect(counts()).toEqual([0, 0]);
    setNetwork(true);
    await sendPhoneHolds("a");
    expect(world.post).not.toHaveBeenCalled();
    read.mockRestore();
    // Nothing was written over what could not be read.
    expect(counts()).toEqual([6, 0]);
  });

  it("tells of every change, once a listener is there and not after", async () => {
    const heard = vi.fn();
    const stop = subscribePhoneHolds(heard);
    const moves = (act: () => void) => {
      const [calls, version] = [heard.mock.calls.length, phoneHoldsVersion()];
      act();
      expect(heard.mock.calls.length).toBeGreaterThan(calls);
      expect(phoneHoldsVersion()).not.toBe(version);
    };
    moves(() => enqueueShare("a", { type: "run" }, run));
    moves(() => queueWeightEntry("a", "2026-12-30", 82));
    moves(() => drink("a", "d1"));
    moves(() => queueDurableWrite("a", "users/a/runs", "r1", {}));
    const calls = heard.mock.calls.length;
    localStorage.setItem("tropos-dark-mode", "true");
    stop();
    drink("a", "d2");
    expect(heard).toHaveBeenCalledTimes(calls);
  });
});

describe("a waiting post", () => {
  it("is linked to its session, and handed back so Undo can delete it", async () => {
    enqueueShare("a", { type: "run", runName: "Hills" }, run);
    setNetwork(true);
    await sendPhoneHolds("a");
    expect(world.post).toHaveBeenCalledWith({ type: "run", runName: "Hills" });
    expect(world.link).toHaveBeenCalledWith("a", run, "post-1");
    await expect(withdrawQueuedShare("a", run)).resolves.toEqual({
      status: "posted",
      activityId: "post-1",
    });
  });

  it("can be let go once the server will never take it", async () => {
    enqueueShare("a", { type: "run" }, run);
    setNetwork(true);
    world.post.mockRejectedValue(
      Object.assign(new Error(), { code: "permission-denied" })
    );
    await sendPhoneHolds("a");
    const [post] = named("a");
    expect(post).toMatchObject({ kind: "post", state: "refused" });
    expect(counts()).toEqual([0, 1]);
    await discardPhoneHold("a", post.key);
    expect(counts()).toEqual([0, 0]);
    await sendPhoneHolds("a");
    expect(world.post).toHaveBeenCalledTimes(1);
  });

  it("leaves a queued save it does not name to the saves' own discard", async () => {
    queueDurableWrite("a", "users/a/meals", "m1", { foodName: "Oats" });
    enqueueShare("a", { type: "run" }, run);
    await discardPhoneHold("a", "users/a/meals/m1");
    // Only a refused save can go, and this one is only waiting.
    expect(counts()).toEqual([2, 0]);
  });
});

// @vitest-environment jsdom — needs DOM/storage APIs; the rest of this directory runs in the fast node environment (audit batch 2).
import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  closeCompose,
  compose,
  composeSettled,
  resolveCompose,
  enqueueShare,
  cancelQueuedShare,
  getQueueLength,
  drainQueue,
  withdrawQueuedShare,
  subscribeShareComposer,
  type ActivityPreview,
} from "../shareComposer";

const WORKOUT_PREVIEW: ActivityPreview = {
  type: "workout",
  title: "Push Day",
  meta: ["1h 12m", "12,840kg volume"],
};

const RUN_PREVIEW: ActivityPreview = {
  type: "run",
  title: "Run",
  meta: ["5.20km", "28:14"],
};

const UID = "u1";

function deviceKeys(): string[] {
  return Object.keys(localStorage)
    .filter((k) => k.startsWith("tropos.share.always"))
    .sort();
}

beforeEach(() => {
  localStorage.clear();
});

describe("compose / resolveCompose", function () {
  it("opens the sheet and resolves with the choice", async () => {
    const listener = vi.fn();
    const stop = subscribeShareComposer(listener);
    const promise = compose(UID, WORKOUT_PREVIEW);
    expect(listener).toHaveBeenLastCalledWith(
      expect.objectContaining({ open: true, type: "workout", uid: UID })
    );
    resolveCompose({ visibility: "followers", caption: "" });
    await expect(promise).resolves.toEqual({
      visibility: "followers",
      caption: "",
    });
    // It stays while the post goes out, and closes once that has settled.
    expect(listener).toHaveBeenLastCalledWith(
      expect.objectContaining({ open: true, sending: "followers", sent: false })
    );
    composeSettled(true);
    expect(listener).toHaveBeenLastCalledWith(
      expect.objectContaining({ open: true, sent: true })
    );
    closeCompose();
    expect(listener).toHaveBeenLastCalledWith(
      expect.objectContaining({ open: false, uid: null, sending: null })
    );
    stop();
  });

  it("opens the sheet (returns an unresolved promise) until the sheet answers", async function () {
    const promise = compose(UID, WORKOUT_PREVIEW);
    let settled = false;
    void promise.then(() => {
      settled = true;
    });
    // Microtask flush — promise should not resolve without an explicit
    // resolveCompose call from the sheet.
    await Promise.resolve();
    expect(settled).toBe(false);
    resolveCompose({ visibility: "followers", caption: "" });
    await expect(promise).resolves.toEqual({
      visibility: "followers",
      caption: "",
    });
  });

  it("saves nothing on this device: the default lives on the account", async function () {
    // The sheet saves "Every run from now on" through AuthProvider. A
    // singleton that still wrote a device answer would bring back a second
    // copy for one phone to act on.
    const first = compose(UID, RUN_PREVIEW);
    resolveCompose(null);
    await expect(first).resolves.toBeNull();
    const second = compose(UID, WORKOUT_PREVIEW);
    resolveCompose({ visibility: "public", caption: "" });
    await expect(second).resolves.toEqual({
      visibility: "public",
      caption: "",
    });
    expect(deviceKeys()).toEqual([]);
  });
});

describe("offline queue", function () {
  const UID_A = "user-a";
  const UID_B = "user-b";

  it("does not confirm a queued post if storage refused the write", () => {
    const write = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(() => {
        throw new DOMException("full", "QuotaExceededError");
      });
    try {
      expect(() => enqueueShare(UID_A, { type: "run" })).toThrow();
    } finally {
      write.mockRestore();
    }
    expect(getQueueLength()).toBe(0);
  });

  it("can still withdraw the last post when the device only allows removal", async () => {
    const source = { kind: "run" as const, id: "full" };
    enqueueShare(UID_A, {}, source);
    const write = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(() => {
        throw new DOMException("full", "QuotaExceededError");
      });
    try {
      await expect(withdrawQueuedShare(UID_A, source)).resolves.toEqual({
        status: "cancelled",
      });
    } finally {
      write.mockRestore();
    }
    expect(getQueueLength()).toBe(0);
  });

  it.each(["getItem", "setItem"] as const)(
    "does not confirm Undo or drain the post on reconnect if %s failed",
    async (method) => {
      const source = { kind: "run" as const, id: method };
      enqueueShare(UID_A, { held: true }, source);
      enqueueShare(UID_A, { mine: true }, { ...source, kind: "workout" });
      enqueueShare(UID_B, { theirs: true }, source);
      const blocked = vi
        .spyOn(Storage.prototype, method)
        .mockImplementation(() => {
          throw new DOMException("unavailable", "SecurityError");
        });
      try {
        await expect(withdrawQueuedShare(UID_A, source)).rejects.toThrow();
      } finally {
        blocked.mockRestore();
      }
      const post = vi.fn().mockResolvedValue("other-post");
      await drainQueue(UID_A, post);
      expect(post).toHaveBeenCalledTimes(1);
      expect(post).toHaveBeenCalledWith(
        { mine: true },
        { ...source, kind: "workout" }
      );
      expect(getQueueLength(UID_B)).toBe(1);
      await expect(withdrawQueuedShare(UID_A, source)).resolves.toEqual({
        status: "cancelled",
      });
      await drainQueue(UID_A, post);
      expect(post).toHaveBeenCalledTimes(1);
      expect(getQueueLength(UID_A)).toBe(0);
      await drainQueue(UID_B, post);
      expect(post).toHaveBeenLastCalledWith({ theirs: true }, source);
    }
  );

  it("preserves unreadable entries instead of replacing the queue", () => {
    localStorage.setItem("tropos.share.queue", "[");
    expect(() => enqueueShare(UID_A, {})).toThrow();
    expect(localStorage.getItem("tropos.share.queue")).toBe("[");
  });

  it("only claims the active account's item, even with equal queue ids", async () => {
    const data = [UID_A, UID_B].map((uid) => ({
      id: "same",
      uid,
      payload: { uid },
      queuedAt: 1,
    }));
    localStorage.setItem("tropos.share.queue", JSON.stringify(data));
    const post = vi.fn().mockResolvedValue("post");
    await drainQueue(UID_A, post);
    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith({ uid: UID_A }, undefined);
    expect(getQueueLength(UID_B)).toBe(1);
  });

  it("does not send when the device cannot persist the claim", async () => {
    enqueueShare(UID_A, { authorId: UID_A });
    enqueueShare(UID_B, { authorId: UID_B });
    const post = vi.fn().mockResolvedValue("post");
    const blocked = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(() => {
        throw new DOMException("full", "QuotaExceededError");
      });
    try {
      await expect(drainQueue(UID_A, post)).rejects.toThrow();
    } finally {
      blocked.mockRestore();
    }
    expect(post).not.toHaveBeenCalled();
    expect(getQueueLength()).toBe(2);
    await drainQueue(UID_A, post);
    expect(post).toHaveBeenCalledTimes(1);
    expect(getQueueLength(UID_B)).toBe(1);
  });

  it("settles a waiting Undo even when a failed post cannot be requeued", async () => {
    const source = { kind: "run" as const, id: "lost-write" };
    enqueueShare(UID_A, {}, source);
    let undo: ReturnType<typeof withdrawQueuedShare> | undefined;
    const write = vi.spyOn(Storage.prototype, "setItem");
    try {
      const drain = drainQueue(UID_A, async () => {
        undo = withdrawQueuedShare(UID_A, source);
        write.mockImplementation(() => {
          throw new Error("full");
        });
        throw new Error("offline");
      });
      await expect(drain).rejects.toThrow();
    } finally {
      write.mockRestore();
    }
    await expect(undo).resolves.toEqual({ status: "unknown" });
  });

  it("enqueueShare appends payloads and getQueueLength reflects them", function () {
    enqueueShare(UID_A, { type: "workout", workoutName: "Push Day" });
    enqueueShare(UID_A, { type: "run", runName: "Easy 5k" });
    expect(getQueueLength()).toBe(2);
    expect(getQueueLength(UID_A)).toBe(2);
  });

  it("drainQueue posts each item and empties the queue on success", async function () {
    enqueueShare(UID_A, { type: "workout", workoutName: "Push Day" });
    enqueueShare(UID_A, { type: "run", runName: "Easy 5k" });
    const post = vi.fn().mockResolvedValue(undefined);
    await drainQueue(UID_A, post);
    expect(post).toHaveBeenCalledTimes(2);
    expect(getQueueLength()).toBe(0);
  });

  it("drainQueue keeps failed items in the queue for the next attempt", async function () {
    enqueueShare(UID_A, { id: "a" });
    enqueueShare(UID_A, { id: "b" });
    const post = vi
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("network"));
    await drainQueue(UID_A, post);
    expect(post).toHaveBeenCalledTimes(2);
    expect(getQueueLength()).toBe(1);
  });

  it("drainQueue is a no-op on an empty queue", async function () {
    const post = vi.fn();
    await drainQueue(UID_A, post);
    expect(post).not.toHaveBeenCalled();
  });

  it("carries the item's source through to the drain", async function () {
    /* The source is what lets a DRAINED post record `sharedActivityId`
       back onto its session — the link `deleteLoggedSession` needs to
       clear the post. Before it existed, any session shared offline
       stranded its post on delete, while the same share made online was
       cleanable: two different delete outcomes for one user action,
       decided by network state the user can't see. */
    enqueueShare(
      UID_A,
      { type: "run", runName: "Easy 5k" },
      {
        kind: "run",
        id: "r-42",
      }
    );
    const post = vi.fn().mockResolvedValue(undefined);
    await drainQueue(UID_A, post);
    expect(post).toHaveBeenCalledWith(
      { type: "run", runName: "Easy 5k" },
      { kind: "run", id: "r-42" }
    );
  });

  it("a legacy item without a source drains with undefined, not a crash", async function () {
    // Items queued before the field existed — and any future writer that
    // has nothing to link — must behave exactly as pre-fix: post, no link.
    enqueueShare(UID_A, { type: "workout" });
    const post = vi.fn().mockResolvedValue(undefined);
    await drainQueue(UID_A, post);
    expect(post).toHaveBeenCalledWith({ type: "workout" }, undefined);
  });

  it("a failed post keeps its source for the retry", async function () {
    /* Losing the source on requeue would make the RETRY succeed as a
       link-less post — the stranded-post bug reappearing only for shares
       that failed once, the least observable slice. */
    enqueueShare(UID_A, { id: "a" }, { kind: "workout", id: "w-9" });
    const failing = vi.fn().mockRejectedValue(new Error("network"));
    await drainQueue(UID_A, failing);
    expect(getQueueLength(UID_A)).toBe(1);
    const retry = vi.fn().mockResolvedValue(undefined);
    await drainQueue(UID_A, retry);
    expect(retry).toHaveBeenCalledWith(
      { id: "a" },
      { kind: "workout", id: "w-9" }
    );
  });

  it("keeps one pending post per session: queueing a session again replaces it", function () {
    /* A retried save re-runs its finish screen, and with sharing automatic
       that queues the same session again. Two items would post it twice. */
    const source = { kind: "workout" as const, id: "w-1" };
    enqueueShare(UID_A, { attempt: 1 }, source);
    enqueueShare(UID_A, { attempt: 2 }, source);
    enqueueShare(UID_A, { attempt: 1 }, { kind: "run", id: "w-1" });
    enqueueShare(UID_B, { attempt: 1 }, source);
    enqueueShare(UID_A, { noSource: true });
    enqueueShare(UID_A, { noSource: true });
    expect(getQueueLength(UID_A)).toBe(4);
    expect(getQueueLength(UID_B)).toBe(1);
  });

  it("cancelQueuedShare drops only that account's post for that session", async function () {
    const source = { kind: "run" as const, id: "r-1" };
    enqueueShare(UID_A, { mine: true }, source);
    enqueueShare(UID_A, { other: true }, { kind: "run", id: "r-2" });
    enqueueShare(UID_B, { theirs: true }, source);
    expect(cancelQueuedShare(UID_A, source)).toBe(true);
    expect(cancelQueuedShare(UID_A, source)).toBe(false);
    const post = vi.fn().mockResolvedValue(undefined);
    await drainQueue(UID_A, post);
    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith(
      { other: true },
      { kind: "run", id: "r-2" }
    );
    expect(getQueueLength(UID_B)).toBe(1);
  });

  it("a post cancelled while the drain is running is not posted", async function () {
    const first = { kind: "run" as const, id: "r-1" };
    const second = { kind: "run" as const, id: "r-2" };
    enqueueShare(UID_A, { n: 1 }, first);
    enqueueShare(UID_A, { n: 2 }, second);
    const post = vi.fn(async (payload: Record<string, unknown>) => {
      // The user taps Undo on the second session while the first posts.
      if (payload.n === 1) cancelQueuedShare(UID_A, second);
    });
    await drainQueue(UID_A, post);
    expect(post).toHaveBeenCalledTimes(1);
    expect(getQueueLength(UID_A)).toBe(0);
  });

  it("a post queued while the drain is running survives it", async function () {
    enqueueShare(UID_A, { n: 1 });
    const post = vi.fn(async () => {
      enqueueShare(UID_A, { n: 2 }, { kind: "workout", id: "w-late" });
    });
    await drainQueue(UID_A, post);
    expect(getQueueLength(UID_A)).toBe(1);
  });

  it("takes an item out of the queue while it posts: Undo waits for the post and learns its id", async function () {
    /* Left in the queue during the request, the item could be "cancelled"
       while the post was already on its way, and then the post landed. */
    const source = { kind: "workout" as const, id: "w-1" };
    enqueueShare(UID_A, { n: 1 }, source);
    let land!: (activityId: string) => void;
    const post = vi.fn(
      () =>
        new Promise<string>((resolve) => {
          land = resolve;
        })
    );
    const draining = drainQueue(UID_A, post);
    await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(1));

    expect(cancelQueuedShare(UID_A, source)).toBe(false);
    const withdrawn = withdrawQueuedShare(UID_A, source);
    land("act-9");
    await draining;
    await expect(withdrawn).resolves.toEqual({
      status: "posted",
      activityId: "act-9",
    });
  });

  it("a post that fails on its way goes back in the queue, where Undo cancels it", async function () {
    const source = { kind: "run" as const, id: "r-1" };
    enqueueShare(UID_A, { n: 1 }, source);
    let fail!: (err: Error) => void;
    const post = vi.fn(
      () =>
        new Promise<string>((_resolve, reject) => {
          fail = reject;
        })
    );
    const draining = drainQueue(UID_A, post);
    await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(1));

    const withdrawn = withdrawQueuedShare(UID_A, source);
    fail(new Error("network"));
    await draining;
    await expect(withdrawn).resolves.toEqual({ status: "cancelled" });
    expect(getQueueLength(UID_A)).toBe(0);
  });

  it("remembers the id the drain passed back, for an Undo after the drain", async function () {
    const source = { kind: "workout" as const, id: "w-2" };
    enqueueShare(UID_A, { n: 1 }, source);
    await drainQueue(UID_A, vi.fn().mockResolvedValue("act-7"));
    await expect(withdrawQueuedShare(UID_A, source)).resolves.toEqual({
      status: "posted",
      activityId: "act-7",
    });
    // Nothing is known about a session this app never queued.
    await expect(
      withdrawQueuedShare(UID_A, { kind: "workout", id: "w-never" })
    ).resolves.toEqual({ status: "unknown" });
  });

  it("forgets a drained post's id once the session is queued again", async function () {
    const source = { kind: "workout" as const, id: "w-3" };
    enqueueShare(UID_A, { attempt: 1 }, source);
    await drainQueue(UID_A, vi.fn().mockResolvedValue("act-old"));
    // Shared again, and this time sent by a drain this app did not run (a
    // second tab), so only the session's link can say which post it was.
    enqueueShare(UID_A, { attempt: 2 }, source);
    localStorage.setItem("tropos.share.queue", "[]");
    await expect(withdrawQueuedShare(UID_A, source)).resolves.toEqual({
      status: "unknown",
    });
  });

  it("runs one drain at a time, so a connection that drops and returns cannot send a post twice", async function () {
    /* The sheet drains on every return to online. A drop and return in the
       middle of a post starts a second drain while the first is waiting. */
    enqueueShare(UID_A, { n: 1 }, { kind: "workout", id: "w-1" });
    enqueueShare(UID_A, { n: 2 }, { kind: "run", id: "r-2" });
    let land!: () => void;
    const post = vi.fn((payload: Record<string, unknown>) =>
      payload.n === 1
        ? new Promise<string>((resolve) => {
            land = () => resolve("act-1");
          })
        : Promise.resolve("act-2")
    );
    const first = drainQueue(UID_A, post);
    const second = drainQueue(UID_A, post);
    await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    await new Promise((resolve) => setTimeout(resolve, 0));
    // The second drain waits for the first rather than sending alongside it.
    expect(post).toHaveBeenCalledTimes(1);

    land();
    await Promise.all([first, second]);
    expect(post.mock.calls.map(([payload]) => payload.n)).toEqual([1, 2]);
    expect(getQueueLength(UID_A)).toBe(0);
  });

  it("one account's drain waiting on its post does not hold up another account's", async function () {
    // A's post waits on a write that goes out only when A signs back in.
    enqueueShare(UID_A, { n: 1 }, { kind: "workout", id: "w-a" });
    enqueueShare(UID_B, { n: 2 }, { kind: "workout", id: "w-b" });
    let landA!: () => void;
    const postA = vi.fn(
      () =>
        new Promise<string>((resolve) => {
          landA = () => resolve("act-a");
        })
    );
    const drainingA = drainQueue(UID_A, postA);
    await vi.waitFor(() => expect(postA).toHaveBeenCalledTimes(1));

    const postB = vi.fn().mockResolvedValue("act-b");
    await drainQueue(UID_B, postB);
    expect(postB).toHaveBeenCalledTimes(1);
    expect(getQueueLength(UID_B)).toBe(0);

    landA();
    await drainingA;
  });

  it("drainQueue only replays items belonging to the given uid", async function () {
    enqueueShare(UID_A, { type: "workout", workoutName: "A's push day" });
    enqueueShare(UID_B, { type: "run", runName: "B's 10k" });
    enqueueShare(UID_A, { type: "run", runName: "A's easy 5k" });
    const post = vi.fn().mockResolvedValue(undefined);
    await drainQueue(UID_A, post);
    expect(post).toHaveBeenCalledTimes(2); // both A items
    // B's item still pending — preserved for B's next sign-in.
    expect(getQueueLength()).toBe(1);
    expect(getQueueLength(UID_B)).toBe(1);
  });
});

describe("subscribeShareComposer", function () {
  // The last answer's post is not settled here: close its sheet.
  beforeEach(closeCompose);

  it("calls the listener immediately with the current (closed) state", function () {
    const seen: { open: boolean }[] = [];
    const unsub = subscribeShareComposer((s) => seen.push({ open: s.open }));
    expect(seen).toHaveLength(1);
    expect(seen[0].open).toBe(false);
    unsub();
  });

  it("notifies subscribers when compose opens the sheet", async function () {
    const states: { open: boolean; type: string | null }[] = [];
    const unsub = subscribeShareComposer((s) =>
      states.push({ open: s.open, type: s.type })
    );
    // compose opens the sheet and emits.
    const p = compose(UID, WORKOUT_PREVIEW);
    // Initial emit (closed) + the open emit.
    expect(states[states.length - 1]).toEqual({ open: true, type: "workout" });
    resolveCompose({ visibility: "followers", caption: "" });
    await p;
    unsub();
  });

  it("stops notifying after unsubscribe", async function () {
    let count = 0;
    const unsub = subscribeShareComposer(() => count++);
    expect(count).toBe(1); // immediate call
    unsub();
    const p = compose(UID, WORKOUT_PREVIEW); // would emit if still subscribed
    expect(count).toBe(1); // no further calls
    resolveCompose(null);
    await p;
  });
});

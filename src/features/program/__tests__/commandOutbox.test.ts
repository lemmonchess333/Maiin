// @vitest-environment jsdom — the outbox is a localStorage queue; the rest of
// this directory runs in the fast node environment.
/**
 * The programme command outbox (P6).
 *
 * The queue exists because migrating writers to the command boundary otherwise
 * trades a clobbering bug for offline data loss — `saveProgram` rides
 * Firestore's `persistentLocalCache` and replays; a callable does not. So these
 * tests are about the three ways a replay queue goes wrong:
 *
 *   1. **Retrying poison.** A command the server REJECTED must be dropped, not
 *      retried forever. CLAUDE.md records this exact defect from the offline
 *      queue — "a raw write that fails online fails forever on every flush" —
 *      and it cost a ~25-call-site migration to fix.
 *   2. **Crossing accounts.** PR #820 fixed one account's queued work flushing
 *      under another's auth on a shared device.
 *   3. **Losing work silently.** Storage failure must preserve the old
 *      queue and report failure, not silently shed unsynced commands.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

import { logger } from "@/lib/logger";
import {
  MAX_OUTBOX_ENTRIES,
  __resetCommandOutboxForTests,
  enqueueCommand,
  flushCommandOutbox,
  isTransportFailure,
  outboxLength,
  subscribeCommandOutbox,
  commandOutboxVersion,
  lastCommandSettlement,
} from "../commandOutbox";

const cmd = (commandId: string, kind = "applyDeloadWeek") => ({
  kind,
  commandId,
  expectedWeekNumber: 3,
});

/** A Firebase callable error, which carries a `code`. */
const callableError = (code: string, message = code) =>
  Object.assign(new Error(message), { code });
/** The SDK's error for a request that got no answer: code and message
 *  both "internal" (@firebase/functions postJSON → codeForHTTPStatus(0)). */
const noAnswer = () => callableError("functions/internal", "internal");

beforeEach(() => {
  __resetCommandOutboxForTests();
});

describe("live replay feedback", () => {
  it("notifies after rejection is settled and the queue is drained, scoped to its account", async () => {
    const seen: Array<{ count: number; result: string | undefined }> = [];
    const stop = subscribeCommandOutbox(() =>
      seen.push({
        count: outboxLength("alice"),
        result: lastCommandSettlement("alice")?.result,
      })
    );
    enqueueCommand("alice", cmd("move-1", "moveRunDay"));
    await flushCommandOutbox("alice", async () => {
      throw callableError("functions/failed-precondition");
    });
    expect(seen.at(-1)).toEqual({ count: 0, result: "declined" });
    expect(lastCommandSettlement("alice")).toEqual({
      commandId: "move-1",
      kind: "moveRunDay",
      result: "declined",
    });
    expect(lastCommandSettlement("bob")).toBeNull();
    stop();
    const calls = seen.length;
    enqueueCommand("alice", cmd("move-2", "moveRunDay"));
    expect(seen.length).toBe(calls);
  });

  it("notifies another tab's storage change and records an applied replay", async () => {
    const listener = vi.fn();
    const stop = subscribeCommandOutbox(listener);
    const before = commandOutboxVersion();
    window.dispatchEvent(
      new StorageEvent("storage", { key: "tropos.program.commandOutbox" })
    );
    expect(commandOutboxVersion()).toBeGreaterThan(before);
    expect(listener).toHaveBeenCalledOnce();
    enqueueCommand("alice", cmd("move-3", "moveRunDay"));
    await flushCommandOutbox("alice", async () => {});
    expect(lastCommandSettlement("alice")?.result).toBe("applied");
    stop();
  });
});

describe("isTransportFailure — what may be retried", () => {
  it("treats the network codes as retryable", () => {
    expect(isTransportFailure(noAnswer())).toBe(true);
    expect(isTransportFailure(callableError("internal", "internal"))).toBe(
      true
    );
    // A function that crashed before it answered.
    expect(
      isTransportFailure(callableError("functions/internal", "INTERNAL"))
    ).toBe(true);
    for (const code of [
      "auth/network-request-failed",
      "functions/unavailable",
      "functions/deadline-exceeded",
      "functions/cancelled",
    ]) {
      expect(isTransportFailure(callableError(code)), code).toBe(true);
    }
    // A raw fetch rejection carries no code at all — the airplane-mode case
    // this module exists for.
    expect(isTransportFailure(new Error("Failed to fetch"))).toBe(true);
  });

  it("does NOT retry a server judgement", () => {
    // The distinction the whole design rests on: these fail identically on
    // every replay, so queuing them builds a queue that never drains.
    for (const code of [
      "functions/invalid-argument",
      "functions/failed-precondition",
      "functions/permission-denied",
      "functions/unauthenticated",
    ]) {
      expect(isTransportFailure(callableError(code)), code).toBe(false);
    }
    // The server's own internal error names what failed, and fails the
    // same way on every replay.
    expect(
      isTransportFailure(
        callableError(
          "functions/internal",
          "Failed to apply programme command."
        )
      )
    ).toBe(false);
  });
});

describe("enqueueCommand", () => {
  it("queues and counts per uid", () => {
    enqueueCommand("alice", cmd("c1"));
    enqueueCommand("bob", cmd("c2"));
    expect(outboxLength("alice")).toBe(1);
    expect(outboxLength("bob")).toBe(1);
    expect(outboxLength()).toBe(2);
  });

  it("replaces rather than appends on a repeated commandId", () => {
    // A locally-retried send must not grow the queue. The server would dedupe
    // them anyway, so two entries would only mean two round trips.
    enqueueCommand("alice", cmd("c1"));
    enqueueCommand("alice", cmd("c1"));
    expect(outboxLength("alice")).toBe(1);
  });

  it("is bounded, refusing new commands at capacity", () => {
    for (let i = 0; i < MAX_OUTBOX_ENTRIES + 5; i++) {
      expect(enqueueCommand("alice", cmd(`c${i}`))).toBe(
        i < MAX_OUTBOX_ENTRIES
      );
    }
    expect(outboxLength("alice")).toBe(MAX_OUTBOX_ENTRIES);
  });
});

describe("flushCommandOutbox", () => {
  it("sends queued commands oldest first and clears them", async () => {
    enqueueCommand("alice", cmd("c1"));
    enqueueCommand("alice", cmd("c2"));
    const seen: string[] = [];
    const sent = await flushCommandOutbox("alice", async (c) => {
      seen.push(c.commandId);
    });
    expect(seen).toEqual(["c1", "c2"]);
    expect(sent).toBe(2);
    expect(outboxLength("alice")).toBe(0);
  });

  it("keeps the queue when the network is still down, in order", async () => {
    enqueueCommand("alice", cmd("c1"));
    enqueueCommand("alice", cmd("c2"));
    await flushCommandOutbox("alice", async () => {
      throw callableError("functions/unavailable");
    });
    expect(outboxLength("alice")).toBe(2);

    // …and the retained order is preserved on the next attempt.
    const seen: string[] = [];
    await flushCommandOutbox("alice", async (c) => {
      seen.push(c.commandId);
    });
    expect(seen).toEqual(["c1", "c2"]);
  });

  it("stops at the first transport failure rather than walking the queue", async () => {
    enqueueCommand("alice", cmd("c1"));
    enqueueCommand("alice", cmd("c2"));
    enqueueCommand("alice", cmd("c3"));
    let calls = 0;
    await flushCommandOutbox("alice", async () => {
      calls += 1;
      if (calls === 2) throw callableError("functions/unavailable");
    });
    // c1 sent, c2 failed — c3 is not attempted, and both remain queued in
    // order. Commands can depend on each other, so skipping ahead is wrong.
    expect(calls).toBe(2);
    expect(outboxLength("alice")).toBe(2);
  });

  it("DROPS a command the server rejected, loudly", async () => {
    // The defect this guards: a poison entry that retries forever. Dropping is
    // right; dropping silently is not — a user action that vanished must leave
    // a trace.
    // Spy on the LOGGER, not on console.error: `logger.error` is
    // `console.error.bind(console)` captured at module load, so a late spy on
    // console never sees it.
    const spy = vi.spyOn(logger, "error").mockImplementation(() => undefined);
    enqueueCommand("alice", cmd("c1"));
    enqueueCommand("alice", cmd("c2"));
    const cleared = await flushCommandOutbox("alice", async (c) => {
      if (c.commandId === "c1") {
        throw callableError("functions/failed-precondition");
      }
    });
    expect(cleared).toBe(2); // the rejected one is done, not pending
    expect(outboxLength("alice")).toBe(0);
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });

  it("never touches another account's queue", async () => {
    // PR #820's lesson at command scope: on a shared device, alice's flush
    // must not send bob's work under alice's auth, and must not delete it.
    enqueueCommand("alice", cmd("c1"));
    enqueueCommand("bob", cmd("c2"));
    const seen: string[] = [];
    await flushCommandOutbox("alice", async (c) => {
      seen.push(c.commandId);
    });
    expect(seen).toEqual(["c1"]);
    expect(outboxLength("bob")).toBe(1);
  });

  it("is a no-op for a uid with nothing queued", async () => {
    enqueueCommand("bob", cmd("c1"));
    const send = vi.fn();
    expect(await flushCommandOutbox("alice", send)).toBe(0);
    expect(send).not.toHaveBeenCalled();
  });

  it("discards a malformed entry rather than sending a command with no id", async () => {
    // An entry with no `commandId` would post a command the server cannot
    // dedupe, defeating the property the whole design rests on.
    localStorage.setItem(
      "tropos.program.commandOutbox",
      JSON.stringify([
        { uid: "alice", command: { kind: "applyDeloadWeek" }, queuedAt: 1 },
        { uid: "alice", command: cmd("good"), queuedAt: 2 },
      ])
    );
    const seen: string[] = [];
    await flushCommandOutbox("alice", async (c) => {
      seen.push(c.commandId);
    });
    expect(seen).toEqual(["good"]);
  });

  it("survives a corrupt store instead of throwing", () => {
    localStorage.setItem("tropos.program.commandOutbox", "{not json");
    expect(outboxLength("alice")).toBe(0);
    expect(() => enqueueCommand("alice", cmd("c1"))).not.toThrow();
    expect(outboxLength("alice")).toBe(1);
  });
});

describe("flushCommandOutbox — a command enqueued DURING a flush survives it", () => {
  /**
   * The flush snapshotted the queue, awaited every send, then wrote the
   * snapshot's leftovers back — so anything enqueued while a send was in
   * flight (another failed write, or the auth-change flush racing the
   * online one) was erased. Silent loss, no test. The write-back now
   * removes only what this pass finished from the LIVE queue.
   */
  it("keeps a command queued mid-flush, for this account and another", async () => {
    enqueueCommand("alice", cmd("c1"));
    const seen: string[] = [];
    await flushCommandOutbox("alice", async (c) => {
      seen.push(c.commandId);
      if (c.commandId === "c1") {
        // Arrives while c1's send is in flight.
        enqueueCommand("alice", cmd("c2"));
        enqueueCommand("bob", cmd("c3"));
      }
    });
    expect(seen).toEqual(["c1"]);
    expect(outboxLength("alice")).toBe(1);
    expect(outboxLength("bob")).toBe(1);

    // The retained command is intact and sends on the next pass.
    const next: string[] = [];
    await flushCommandOutbox("alice", async (c) => {
      next.push(c.commandId);
    });
    expect(next).toEqual(["c2"]);
    expect(outboxLength("alice")).toBe(0);
    expect(outboxLength("bob")).toBe(1);
  });

  it("still clears what it sent when the queue changed underneath it", async () => {
    enqueueCommand("alice", cmd("c1"));
    enqueueCommand("alice", cmd("c2"));
    await flushCommandOutbox("alice", async (c) => {
      if (c.commandId === "c1") enqueueCommand("alice", cmd("c9"));
    });
    // c1 and c2 sent; c9 (mid-flush) remains — nothing sent is left behind,
    // nothing new is lost.
    expect(outboxLength("alice")).toBe(1);
  });
});

describe("enqueueCommand — full queue preservation", () => {
  it.each([
    ["alice", "overflow"],
    ["bob", "overflow"],
    ["bob", "c0"],
  ])("refuses %s/%s without changing any stored bytes", (uid, id) => {
    const spy = vi.spyOn(logger, "error").mockImplementation(() => undefined);
    for (let i = 0; i < MAX_OUTBOX_ENTRIES; i++) {
      expect(enqueueCommand("alice", cmd(`c${i}`))).toBe(true);
    }
    const before = localStorage.getItem("tropos.program.commandOutbox");
    const version = commandOutboxVersion();
    expect(enqueueCommand(uid, cmd(id))).toBe(false);
    expect(localStorage.getItem("tropos.program.commandOutbox")).toBe(before);
    expect(commandOutboxVersion()).toBe(version);
    expect(outboxLength("alice")).toBe(MAX_OUTBOX_ENTRIES);
    expect(outboxLength("bob")).toBe(0);
    expect(spy).toHaveBeenCalledWith(
      expect.stringMatching(/queue full — could not queue command/),
      "applyDeloadWeek"
    );
    spy.mockRestore();
  });

  it("permits an existing owner's replacement at capacity without growth or reordering", async () => {
    for (let i = 0; i < MAX_OUTBOX_ENTRIES; i++) {
      enqueueCommand("alice", cmd(`c${i}`));
    }
    expect(
      enqueueCommand("alice", { ...cmd("c0"), expectedWeekNumber: 4 })
    ).toBe(true);
    expect(outboxLength("alice")).toBe(MAX_OUTBOX_ENTRIES);
    const sent: Array<{ commandId: string; expectedWeekNumber?: unknown }> = [];
    await flushCommandOutbox("alice", async (command) => {
      sent.push(command);
    });
    expect(sent.map((command) => command.commandId)).toEqual(
      Array.from({ length: MAX_OUTBOX_ENTRIES }, (_, i) => `c${i}`)
    );
    expect(sent[0].expectedWeekNumber).toBe(4);
  });
});

describe("durable storage failures", () => {
  it("does not overwrite a different account’s commands after a blocked read", () => {
    enqueueCommand("alice", cmd("old"));
    const key = "tropos.program.commandOutbox";
    const before = localStorage.getItem(key);
    const read = vi
      .spyOn(Storage.prototype, "getItem")
      .mockImplementationOnce(() => {
        throw new DOMException("No access", "SecurityError");
      });
    try {
      expect(enqueueCommand("bob", cmd("new"))).toBe(false);
      expect(localStorage.getItem(key)).toBe(before);
    } finally {
      read.mockRestore();
    }
  });

  it("keeps the live queue when a read fails after a command was sent", async () => {
    enqueueCommand("alice", cmd("a"));
    enqueueCommand("bob", cmd("b"));
    const read = vi.spyOn(Storage.prototype, "getItem");
    try {
      const count = await flushCommandOutbox("alice", async () => {
        read.mockImplementationOnce(() => {
          throw new DOMException("No access", "SecurityError");
        });
      });
      expect(count).toBe(0);
      expect(outboxLength("bob")).toBe(1);
      const retry = vi.fn().mockResolvedValue(undefined);
      expect(await flushCommandOutbox("alice", retry)).toBe(1);
      expect(retry).toHaveBeenCalledWith(cmd("a"));
      expect(outboxLength("bob")).toBe(1);
    } finally {
      read.mockRestore();
    }
  });

  it("leaves the previous queue unchanged and reports a failed enqueue", () => {
    enqueueCommand("alice", cmd("old"));
    const before = localStorage.getItem("tropos.program.commandOutbox");
    const spy = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(() => {
        throw new DOMException("Full", "QuotaExceededError");
      });
    try {
      expect(enqueueCommand("alice", cmd("new"))).toBe(false);
      expect(localStorage.getItem("tropos.program.commandOutbox")).toBe(before);
    } finally {
      spy.mockRestore();
    }
  });

  it("does not report a drained queue when persisting the settlement fails", async () => {
    enqueueCommand("alice", cmd("old"));
    const spy = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(() => {
        throw new DOMException("Full", "QuotaExceededError");
      });
    try {
      expect(await flushCommandOutbox("alice", async () => {})).toBe(0);
      expect(outboxLength("alice")).toBe(1);
      expect(lastCommandSettlement("alice")).toBeNull();
    } finally {
      spy.mockRestore();
    }
  });

  it("never overwrites or consumes another account's matching command id", async () => {
    enqueueCommand("alice", cmd("same"));
    enqueueCommand("bob", cmd("same"));
    expect(outboxLength("alice")).toBe(1);
    await flushCommandOutbox("alice", async () => {});
    expect(outboxLength("bob")).toBe(1);
  });

  it("retains the SDK's internal network failure and commands after it", async () => {
    enqueueCommand("alice", cmd("first"));
    enqueueCommand("alice", cmd("second"));
    const send = vi.fn().mockRejectedValue(noAnswer());
    expect(await flushCommandOutbox("alice", send)).toBe(0);
    expect(send).toHaveBeenCalledTimes(1);
    expect(outboxLength("alice")).toBe(2);
  });

  it("settles the server's own internal refusal, so the commands after it go", async () => {
    enqueueCommand("alice", cmd("first"));
    enqueueCommand("alice", cmd("second"));
    const send = vi
      .fn()
      .mockRejectedValueOnce(
        callableError(
          "functions/internal",
          "Failed to apply programme command."
        )
      )
      .mockResolvedValueOnce(undefined);
    expect(await flushCommandOutbox("alice", send)).toBe(2);
    expect(send).toHaveBeenCalledTimes(2);
    expect(outboxLength("alice")).toBe(0);
  });
});

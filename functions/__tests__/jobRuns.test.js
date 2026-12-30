/**
 * The scheduled jobs' run record: a start, then a finish that says how,
 * and the job's own result and failure passed through untouched.
 */
import { describe, it, expect, vi } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { recordJobRun, failuresIn, storableMessage } = require("../lib/jobRuns");

function fakeFirestore({ failWrites = false, failReads = false } = {}) {
  const doc = {};
  const writes = [];
  const firestore = {
    collection: (name) => ({
      doc: (id) => ({
        get: async () => {
          if (failReads) throw new Error("unavailable");
          return { data: () => (doc.name ? { ...doc } : undefined) };
        },
        set: async (fields, options) => {
          writes.push({ path: `${name}/${id}`, fields, options });
          if (failWrites) throw new Error("unavailable");
          Object.assign(doc, fields);
        },
      }),
    }),
  };
  return { firestore, doc, writes };
}

const clock = (...times) => {
  const queue = times.map((t) => new Date(t));
  return () => queue.shift();
};

describe("recordJobRun", () => {
  it("records a start, then a finish with the job's summary", async () => {
    const { firestore, doc, writes } = fakeFirestore();
    const result = await recordJobRun(
      firestore,
      "weeklyPerformanceRollup",
      async () => {
        // While it runs, the record says so.
        expect(doc.running).toBe(true);
        return { users: 12, failed: 1 };
      },
      { now: clock("2026-10-20T23:15:00Z", "2026-10-20T23:16:30Z") }
    );

    expect(result).toEqual({ users: 12, failed: 1 });
    expect(
      writes.every((w) => w.path === "jobRuns/weeklyPerformanceRollup")
    ).toBe(true);
    expect(writes.every((w) => w.options?.merge === true)).toBe(true);
    expect(doc).toEqual({
      name: "weeklyPerformanceRollup",
      lastStartedAt: new Date("2026-10-20T23:15:00Z"),
      lastFinishedAt: new Date("2026-10-20T23:16:30Z"),
      lastOutcome: "ok",
      lastDurationMs: 90000,
      lastSummary: { users: 12, failed: 1 },
      lastPartFailedAt: new Date("2026-10-20T23:16:30Z"),
      lastPartFailures: 1,
      running: false,
    });
  });

  it("keeps what went wrong once the next run is well", async () => {
    const { firestore, doc } = fakeFirestore();
    const at = (hour) => new Date(Date.UTC(2026, 9, 20, hour));
    const run = (hour, job) =>
      recordJobRun(firestore, "hourlyEmailSweep", job, { now: () => at(hour) });
    await run(1, async () => {
      throw new Error("deadline exceeded");
    }).catch(() => {});
    void run(2, () => new Promise(() => {}));
    await new Promise((done) => setTimeout(done));
    await run(3, async () => ({ "weekly:sent": 4, "weekly:error": 2 }));
    await run(4, async () => ({ "weekly:sent": 6 }));
    expect(doc).toMatchObject({
      lastOutcome: "ok",
      lastFinishedAt: at(4),
      lastFailedAt: at(1),
      lastError: "deadline exceeded",
      lastCutOffAt: at(2),
      lastPartFailedAt: at(3),
      lastPartFailures: 2,
    });
  });

  it("records a failure and rethrows it, so the run is not counted a success", async () => {
    const { firestore, doc } = fakeFirestore();
    const failure = new Error("lastActiveAt query failed for ana@example.com");
    await expect(
      recordJobRun(firestore, "dailyPerformanceRefresh", async () => {
        throw failure;
      })
    ).rejects.toBe(failure);
    expect(doc).toMatchObject({
      lastOutcome: "failed",
      lastError: "lastActiveAt query failed for <email>",
      running: false,
    });
    expect(doc.lastFailedAt).toEqual(doc.lastFinishedAt);
  });

  it("leaves a start with no finish when the job never ends", async () => {
    const { firestore, doc } = fakeFirestore();
    void recordJobRun(
      firestore,
      "hourlyStreakNudge",
      () => new Promise(() => {})
    );
    await Promise.resolve();
    expect(doc).toMatchObject({ running: true });
    expect(doc.lastFinishedAt).toBeUndefined();
  });

  it.each([
    ["record", { failWrites: true }],
    ["read", { failReads: true }],
  ])("never fails the job when it could not %s", async (step, fails) => {
    const { firestore } = fakeFirestore(fails);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(
      recordJobRun(firestore, "rolloverChallenges", async () => "done")
    ).resolves.toBe("done");
    expect(log).toHaveBeenCalledWith(
      `jobRuns: could not ${step} rolloverChallenges:`,
      "unavailable"
    );
    log.mockRestore();
  });
});

describe("failuresIn", () => {
  it("counts what a finished run says failed, as each job says it", () => {
    expect(failuresIn({ users: 12, failed: 3 })).toBe(3);
    expect(
      failuresIn({ "weekly:sent": 9, "weekly:error": 2, "return:error": 1 })
    ).toBe(3);
  });

  it("counts nothing in a run that went well, or that keeps no counts", () => {
    for (const summary of [null, undefined, "done", {}, { sent: 4, failed: 0 }])
      expect(failuresIn(summary)).toBe(0);
    // A refused address is counted again every hour, with nothing to do.
    expect(failuresIn({ "weekly:failed": 1 })).toBe(0);
  });
});

describe("storableMessage", () => {
  it("drops addresses and keeps it short", () => {
    expect(
      storableMessage(new Error("bounce for a.b+c@mail.example.org"))
    ).toBe("bounce for <email>");
    expect(storableMessage(new Error("x".repeat(400)))).toHaveLength(300);
    expect(storableMessage("plain")).toBe("plain");
  });
});

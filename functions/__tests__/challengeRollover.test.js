/**
 * The nightly job that opens the next challenges goes on past one it could
 * not open. The run finishes, so its record has to say how many are missing:
 * it returned nothing, and the morning check (lib/jobWatch.js) called a night
 * with no new challenges a good one.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
process.env.GCLOUD_PROJECT ||= "tropos-unit-test";
const { memoryFirestore } = require("./helpers/memoryFirestore.cjs");
const { buildUpcomingChallenges } = require("../lib/challengeDefs");
const fns = require("../index");
const admin = require("../lib/adminSdk");
const db = admin.firestore();

const NIGHT = new Date("2026-11-16T00:05:00Z");
const RECORD = "jobRuns/rolloverChallenges";

describe("rolloverChallenges", () => {
  let firestore;
  beforeEach(() => {
    firestore = memoryFirestore({});
    vi.spyOn(db, "collection").mockImplementation(firestore.collection);
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.useFakeTimers({ now: NIGHT });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("opens every challenge, and records none missing", async () => {
    const defs = buildUpcomingChallenges(NIGHT);
    await fns.rolloverChallenges.run();
    for (const { id } of defs)
      expect(firestore.data.has(`challenges/${id}`), id).toBe(true);
    const record = firestore.data.get(RECORD);
    expect(record).toMatchObject({
      lastOutcome: "ok",
      lastSummary: { created: defs.length, failed: 0 },
    });
    expect(record.lastPartFailedAt).toBeUndefined();
  });

  it("opens the others when one fails, and records the one that did not", async () => {
    const [missing, ...others] = buildUpcomingChallenges(NIGHT);
    const { collection } = firestore;
    db.collection.mockImplementation((name) => {
      const real = collection(name);
      if (name !== "challenges") return real;
      return {
        ...real,
        doc: (id) =>
          id === missing.id
            ? { get: () => Promise.reject(new Error("unavailable")) }
            : real.doc(id),
      };
    });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await fns.rolloverChallenges.run();
    expect(log).toHaveBeenCalledWith(
      `rolloverChallenges: failed for ${missing.id}:`,
      "unavailable"
    );
    for (const { id } of others)
      expect(firestore.data.has(`challenges/${id}`), id).toBe(true);
    expect(firestore.data.get(RECORD)).toMatchObject({
      lastOutcome: "ok",
      lastPartFailedAt: NIGHT,
      lastPartFailures: 1,
    });
  });
});

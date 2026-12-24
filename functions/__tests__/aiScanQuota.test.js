/**
 * The daily allowance of AI reads: one count for photos, labels and typed
 * meals.
 *
 * Pinned-by-test invariants:
 *
 *   1. Free: BLOCKED at 0, with no write (no AI on the free plan, #1102).
 *   2. Pro: 15 reads a day, whatever mix of photos and typed meals.
 *   3. Window rolls over when the UTC date changes, and only then: the
 *      client-written `timezone` on the user doc cannot move it.
 *   4. quotaDayKey is the UTC date, whatever the profile's timezone.
 *   5. Trial user (subscriptionTier="pro" via webhook) gets the Pro
 *      limit — `computeEffectiveTier` handles this, no separate
 *      branch needed.
 *   6. Fail-closed — transaction errors return
 *      `{ allowed: false, error: "quota-check-failed" }`.
 *   7. A refusal says which it was: used up (never an upgrade), Pro only,
 *      or could not check.
 */
import { describe, it, expect, vi } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { memoryFirestore } = require("./helpers/memoryFirestore.cjs");
const { DAILY_LIMITS } = require("../lib/aiScanQuota");

// Light Firestore stub — same shape as our other helper tests.
// `userData` and `usageData` are the fixture-injected current state;
// `_writes` captures every txn.set so the test can assert atomicity.
function makeFirestoreStub({ userData = null, usageData = null } = {}) {
  const writes = [];
  const userRef = { _kind: "user" };
  const usageRef = { _kind: "usage" };

  const firestore = {
    collection: vi.fn((name) => ({
      doc: vi.fn(() => (name === "users" ? userRef : usageRef)),
    })),
    runTransaction: vi.fn(async (cb) => {
      const txnWrites = [];
      const tx = {
        get: vi.fn(async (ref) => {
          if (ref === userRef) {
            return userData
              ? { exists: true, data: () => userData }
              : { exists: false, data: () => null };
          }
          return usageData
            ? { exists: true, data: () => usageData }
            : { exists: false, data: () => null };
        }),
        set: vi.fn((ref, data, opts) => {
          txnWrites.push({ ref, data, opts });
        }),
      };
      const result = await cb(tx);
      firestore._lastTxnWrites = txnWrites;
      txnWrites.forEach((w) => writes.push(w));
      return result;
    }),
    _writes: writes,
  };
  return { firestore, writes };
}

describe("checkDailyAiQuota", () => {
  it("Cycle 1 (tracer): a Pro read is allowed and counted", async () => {
    const { checkDailyAiQuota } = require("../lib/aiScanQuota");
    const { firestore, writes } = makeFirestoreStub({
      userData: { subscriptionTier: "pro" },
      usageData: null, // first call ever
    });
    const now = new Date("2026-05-25T15:00:00Z");
    const result = await checkDailyAiQuota(firestore, {
      uid: "uid_alice",
      now,
    });
    expect(result.allowed).toBe(true);
    expect(result.limit).toBe(DAILY_LIMITS.pro);
    expect(result.remaining).toBe(DAILY_LIMITS.pro - 1);
    expect(result.tier).toBe("pro");
    expect(writes).toHaveLength(1);
    expect(writes[0].data.ai).toEqual({ day: "2026-05-25", count: 1 });
    expect(writes[0].opts).toEqual({ merge: true });
  });

  it("Cycle 2: a free account is blocked at 0 — no AI on the free plan (#1102)", async () => {
    const { checkDailyAiQuota } = require("../lib/aiScanQuota");
    const { firestore, writes } = makeFirestoreStub({
      userData: { subscriptionTier: "free" },
    });
    const result = await checkDailyAiQuota(firestore, {
      uid: "uid_alice",
      now: new Date("2026-05-25T15:00:00Z"),
    });
    expect(result.allowed).toBe(false);
    expect(result.limit).toBe(0);
    expect(result.remaining).toBe(0);
    expect(result.tier).toBe("free");
    // No write — defensive against abuse-via-blocked-attempts crowding
    // the doc with junk.
    expect(writes).toHaveLength(0);
  });

  it("Cycle 3: the last read of the day is allowed", async () => {
    const { checkDailyAiQuota } = require("../lib/aiScanQuota");
    const { firestore } = makeFirestoreStub({
      userData: { subscriptionTier: "pro" },
      usageData: { ai: { day: "2026-05-25", count: DAILY_LIMITS.pro - 1 } },
    });
    const result = await checkDailyAiQuota(firestore, {
      uid: "uid_carol",
      now: new Date("2026-05-25T15:00:00Z"),
    });
    expect(result.allowed).toBe(true);
    expect(result.limit).toBe(DAILY_LIMITS.pro);
    expect(result.remaining).toBe(0);
    // The next call would block.
  });

  it("Cycle 3 guard: the one after it is blocked, and writes nothing", async () => {
    const { checkDailyAiQuota } = require("../lib/aiScanQuota");
    const { firestore, writes } = makeFirestoreStub({
      userData: { subscriptionTier: "pro" },
      usageData: { ai: { day: "2026-05-25", count: DAILY_LIMITS.pro } },
    });
    const result = await checkDailyAiQuota(firestore, {
      uid: "uid_carol",
      now: new Date("2026-05-25T15:00:00Z"),
    });
    expect(result.allowed).toBe(false);
    expect(result.remaining).toBe(0);
    expect(result.limit).toBe(DAILY_LIMITS.pro);
    expect(writes).toHaveLength(0);
  });

  it("Cycle 6: window rollover — yesterday's count is ignored when today's date differs", async () => {
    const { checkDailyAiQuota } = require("../lib/aiScanQuota");
    // User maxed out yesterday but it's now a fresh day.
    const { firestore } = makeFirestoreStub({
      userData: { subscriptionTier: "pro" },
      usageData: { ai: { day: "2026-05-24", count: DAILY_LIMITS.pro } },
    });
    const result = await checkDailyAiQuota(firestore, {
      uid: "uid_frank",
      now: new Date("2026-05-25T00:01:00Z"),
    });
    expect(result.allowed).toBe(true);
    expect(result.remaining).toBe(DAILY_LIMITS.pro - 1);
  });

  it("Cycle 6 (UTC day): a zone ahead of UTC does not reset at its own midnight", async () => {
    const { checkDailyAiQuota, quotaDayKey } = require("../lib/aiScanQuota");
    // 2026-05-25T13:00:00Z is 01:00 on the 26th in Auckland, and still the
    // 25th in UTC: the count from the 25th stands.
    expect(quotaDayKey(new Date("2026-05-25T13:00:00Z"))).toBe("2026-05-25");
    const { firestore } = makeFirestoreStub({
      userData: { subscriptionTier: "pro", timezone: "Pacific/Auckland" },
      usageData: { ai: { day: "2026-05-25", count: DAILY_LIMITS.pro } },
    });
    const result = await checkDailyAiQuota(firestore, {
      uid: "uid_grace",
      now: new Date("2026-05-25T13:00:00Z"),
    });
    expect(result.allowed).toBe(false);
  });

  it("Cycle 6 (UTC day): changing timezone does not reset the count; a new UTC day does", async () => {
    const { checkDailyAiQuota } = require("../lib/aiScanQuota");
    // Pacific/Kiritimati (UTC+14) and Pacific/Pago_Pago (UTC-11) never
    // share a date: at 12:00 UTC one is on the 26th, the other the 25th.
    const db = memoryFirestore({
      "users/uid_hopper": {
        subscriptionTier: "pro",
        timezone: "Pacific/Kiritimati",
      },
    });
    const scan = (now) => checkDailyAiQuota(db, { uid: "uid_hopper", now });
    const noon = new Date("2026-05-25T12:00:00Z");
    for (let i = 0; i < DAILY_LIMITS.pro; i++) {
      expect((await scan(noon)).allowed).toBe(true);
    }
    expect((await scan(noon)).allowed).toBe(false);
    for (const zone of ["Pacific/Pago_Pago", "Pacific/Kiritimati"]) {
      db.data.set("users/uid_hopper", {
        subscriptionTier: "pro",
        timezone: zone,
      });
      // Before: each switch moved the day key, and the count restarted.
      expect((await scan(noon)).allowed).toBe(false);
    }
    expect(db.data.get("scanUsage/uid_hopper").ai).toEqual({
      day: "2026-05-25",
      count: DAILY_LIMITS.pro,
    });
    // 00:00 UTC is the one thing that starts a fresh count.
    const next = await scan(new Date("2026-05-26T00:00:00Z"));
    expect(next).toMatchObject({
      allowed: true,
      remaining: DAILY_LIMITS.pro - 1,
    });
    expect(db.data.get("scanUsage/uid_hopper").ai).toEqual({
      day: "2026-05-26",
      count: 1,
    });
  });

  it("Cycle 7: quotaDayKey is the UTC date, whatever zone the profile names", () => {
    const { quotaDayKey } = require("../lib/aiScanQuota");
    expect(quotaDayKey(new Date("2026-05-25T00:00:00Z"))).toBe("2026-05-25");
    expect(quotaDayKey(new Date("2026-05-25T23:59:59.999Z"))).toBe(
      "2026-05-25"
    );
    expect(quotaDayKey(new Date("2026-05-26T00:00:00Z"))).toBe("2026-05-26");
  });

  it("Cycle 7: the usage doc no longer carries the profile's timezone", async () => {
    const { checkDailyAiQuota } = require("../lib/aiScanQuota");
    const { firestore, writes } = makeFirestoreStub({
      userData: { subscriptionTier: "pro", timezone: "Europe/London" },
    });
    await checkDailyAiQuota(firestore, {
      uid: "uid_ivy",
      now: new Date("2026-05-25T15:00:00Z"),
    });
    expect(writes[0].data).not.toHaveProperty("timezone");
  });

  it("Cycle 8: trial user (subscriptionTier=pro via webhook) gets the Pro limit — no extra branch", async () => {
    const { checkDailyAiQuota } = require("../lib/aiScanQuota");
    // Sub1a P1: trialing → "pro" mapping flips subscriptionTier
    // immediately. computeEffectiveTier resolves to "pro" with no
    // extra trial-bypass code needed in this module.
    const { firestore } = makeFirestoreStub({
      userData: { subscriptionTier: "pro" },
    });
    const result = await checkDailyAiQuota(firestore, {
      uid: "uid_trial",
      now: new Date("2026-05-25T15:00:00Z"),
    });
    expect(result.allowed).toBe(true);
    expect(result.limit).toBe(DAILY_LIMITS.pro);
    expect(result.tier).toBe("pro");
  });

  it("Cycle 11 (fail-closed): transaction error returns allowed=false + quota-check-failed", async () => {
    const { checkDailyAiQuota } = require("../lib/aiScanQuota");
    // Make the txn throw mid-flight by giving it a Firestore that
    // rejects from runTransaction.
    const firestore = {
      collection: vi.fn(() => ({ doc: vi.fn(() => ({})) })),
      runTransaction: vi.fn(async () => {
        throw new Error("simulated firestore outage");
      }),
    };
    const result = await checkDailyAiQuota(firestore, {
      uid: "uid_panic",
      now: new Date("2026-05-25T15:00:00Z"),
    });
    expect(result.allowed).toBe(false);
    expect(result.error).toBe("quota-check-failed");
    expect(result.limit).toBe(0); // free fallback
  });
});

/* Refunds (the scan given back when the service failed after the charge)
   are bounded per UTC day. A person can make the model fail:
   a typed list long enough runs the answer past its token limit, and the
   unreadable answer was refunded every time, so the daily cap stopped
   bounding the spend. */
describe("refundDailyAiQuota", () => {
  const {
    checkDailyAiQuota,
    refundDailyAiQuota,
    failedScanResponse,
    MAX_REFUNDS_PER_DAY,
    DAILY_LIMITS,
  } = require("../lib/aiScanQuota");
  const NOON = new Date("2026-05-25T12:00:00Z");

  async function failedScan(db, now = NOON) {
    const charge = await checkDailyAiQuota(db, {
      uid: "uid_loop",
      now,
    });
    expect(charge.allowed).toBe(true);
    return refundDailyAiQuota(db, {
      uid: "uid_loop",
      dayKey: charge.dayKey,
    });
  }

  it("gives back a failed scan, a few times a day", async () => {
    const db = memoryFirestore({
      "users/uid_loop": { subscriptionTier: "pro" },
    });
    for (let i = 0; i < MAX_REFUNDS_PER_DAY; i++) {
      expect(await failedScan(db)).toBe(true);
    }
    expect(db.data.get("scanUsage/uid_loop").ai).toEqual({
      day: "2026-05-25",
      count: 0,
    });
  });

  it("keeps the charge once the day's refunds are spent, so the cap holds", async () => {
    const db = memoryFirestore({
      "users/uid_loop": { subscriptionTier: "pro" },
    });
    // Every call fails after its charge, as a cut-short answer does.
    let calls = 0;
    let refunded = 0;
    for (;;) {
      const charge = await checkDailyAiQuota(db, {
        uid: "uid_loop",
        now: NOON,
      });
      if (!charge.allowed) break;
      calls++;
      if (
        await refundDailyAiQuota(db, {
          uid: "uid_loop",
          dayKey: charge.dayKey,
        })
      )
        refunded++;
      expect(calls).toBeLessThan(1000);
    }
    expect(refunded).toBe(MAX_REFUNDS_PER_DAY);
    expect(calls).toBe(DAILY_LIMITS.pro + MAX_REFUNDS_PER_DAY);
  });

  it("starts the day's refunds again with the day", async () => {
    const db = memoryFirestore({
      "users/uid_loop": { subscriptionTier: "pro" },
    });
    for (let i = 0; i < MAX_REFUNDS_PER_DAY; i++) await failedScan(db);
    expect(await failedScan(db)).toBe(false);
    expect(await failedScan(db, new Date("2026-05-26T00:00:00Z"))).toBe(true);
  });

  it("says the scan was not used only when it was given back", () => {
    expect(failedScanResponse(undefined).body.message).toMatch(
      /didn't use an AI read/
    );
    expect(
      failedScanResponse(undefined, { refunded: false }).body.message
    ).toBe("Couldn't analyse this. Try again.");
    expect(failedScanResponse(429, { refunded: false }).body.message).toBe(
      "Food analysis is busy right now. Try again in a minute."
    );
  });
});

describe("refusedQuotaResponse", () => {
  const {
    AI_LIMIT_REASON,
    checkDailyAiQuota,
    refusedQuotaResponse,
  } = require("../lib/aiScanQuota");
  const refuse = async (userData, usageData) => {
    const { firestore } = makeFirestoreStub({ userData, usageData });
    return refusedQuotaResponse(
      await checkDailyAiQuota(firestore, {
        uid: "uid_x",
        now: new Date("2026-05-25T15:00:00Z"),
      })
    );
  };

  it("tells a Pro account what it used, and never to upgrade", async () => {
    const { status, body } = await refuse(
      { subscriptionTier: "pro" },
      { ai: { day: "2026-05-25", count: DAILY_LIMITS.pro } }
    );
    expect(status).toBe(429);
    expect(body).toEqual({
      error: `You've used today's ${DAILY_LIMITS.pro} AI reads.`,
      reason: AI_LIMIT_REASON,
      remaining: 0,
      limit: DAILY_LIMITS.pro,
    });
    expect(JSON.stringify(body)).not.toMatch(/upgrade|part of Pro/i);
  });

  it("tells a free account it is part of Pro, not that it used anything", async () => {
    const { status, body } = await refuse({ subscriptionTier: "free" });
    expect(status).toBe(429);
    expect(body).toEqual({
      error: "Reading meals with AI is part of Pro.",
      remaining: 0,
      limit: 0,
    });
  });

  it("says to try again when the count could not be read", () => {
    const { status, body } = refusedQuotaResponse({
      allowed: false,
      limit: 0,
      error: "quota-check-failed",
    });
    expect(status).toBe(503);
    expect(body).toEqual({
      error: "Couldn't check your AI reads. Try again in a moment.",
      transient: true,
    });
  });
});

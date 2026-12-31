/**
 * Pins the per-user rate limits on these callables, and that each asks the
 * deletion lock before the limiter writes, each driven through
 * `.run(data, context)` with the limiter and the deletion lock swapped
 * on their shared module objects (index.js calls both through the
 * module, so the swap is what it sees). Nothing here reaches Firestore:
 * a limited call must throw before the handler's first read.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

process.env.GCLOUD_PROJECT = process.env.GCLOUD_PROJECT || "demo-tropos";

const admin = require("../lib/adminSdk");
const rateLimiter = require("../rateLimiter");
const accountDeletionLocks = require("../lib/accountDeletionLocks");
const { memoryFirestore } = require("./helpers/memoryFirestore.cjs");
const {
  applyProgramCommand,
  backfillMyActivityCategories,
  readActivityMedia,
  readReportedActivityMedia,
  recreditMyLiftVolume,
  sendTestPush,
  setModerator,
  uploadPhoto,
} = require("../index");

const TEN_MINUTES = 600_000;
const ONE_HOUR = 3_600_000;
const UID = "uid-rate-limit";
const CONTEXT = { auth: { uid: UID } };

const realIsRateLimited = rateLimiter.isRateLimited;
const realIsOverCount = rateLimiter.isOverCount;
const realActorLock = accountDeletionLocks.assertCallableActorNotDeleting;
const realAdmins = process.env.ADMIN_UIDS;
/** The smallest upload the callable takes: a JPEG's first bytes. */
const PROFILE_PHOTO = { kind: "profile", base64: "/9j/4AEC" };
const NEW_MODERATOR = { action: "add", uid: "uid-other" };

let limiterCalls;
let order;

beforeEach(() => {
  limiterCalls = [];
  order = [];
  process.env.ADMIN_UIDS = UID;
  const limited = async (_db, uid, action, maxCalls, windowMs) => {
    order.push("limiter");
    limiterCalls.push({ uid, action, maxCalls, windowMs });
    return true;
  };
  rateLimiter.isRateLimited = limited;
  rateLimiter.isOverCount = limited;
  accountDeletionLocks.assertCallableActorNotDeleting = async () => {
    order.push("lock");
  };
});

afterEach(() => {
  rateLimiter.isRateLimited = realIsRateLimited;
  rateLimiter.isOverCount = realIsOverCount;
  accountDeletionLocks.assertCallableActorNotDeleting = realActorLock;
  if (realAdmins === undefined) delete process.env.ADMIN_UIDS;
  else process.env.ADMIN_UIDS = realAdmins;
});

describe("backfillMyActivityCategories — rate limit", () => {
  it("refuses with resource-exhausted at 3 calls per hour", async () => {
    await expect(
      backfillMyActivityCategories.run({}, CONTEXT)
    ).rejects.toMatchObject({ code: "resource-exhausted" });
    expect(limiterCalls).toEqual([
      {
        uid: UID,
        action: "backfillMyActivityCategories",
        maxCalls: 3,
        windowMs: ONE_HOUR,
      },
    ]);
  });
});

describe("recreditMyLiftVolume — rate limit", () => {
  it("refuses with resource-exhausted at 30 pages per 10 minutes", async () => {
    await expect(
      recreditMyLiftVolume.run({ startAfter: "w1" }, CONTEXT)
    ).rejects.toMatchObject({ code: "resource-exhausted" });
    expect(limiterCalls).toEqual([
      {
        uid: UID,
        action: "recreditMyLiftVolume",
        maxCalls: 30,
        windowMs: TEN_MINUTES,
      },
    ]);
  });

  it("rejects a malformed cursor before consulting the limiter", async () => {
    await expect(
      recreditMyLiftVolume.run({ startAfter: 42 }, CONTEXT)
    ).rejects.toMatchObject({ code: "invalid-argument" });
    expect(limiterCalls).toEqual([]);
  });
});

describe("applyProgramCommand — rate limit", () => {
  it("refuses with resource-exhausted at 120 calls per 10 minutes", async () => {
    await expect(
      applyProgramCommand.run(
        {
          command: {
            kind: "dismissFellBehindPrompt",
            commandId: "c".repeat(20),
          },
          expectedUid: UID,
        },
        CONTEXT
      )
    ).rejects.toMatchObject({ code: "resource-exhausted" });
    expect(limiterCalls).toEqual([
      {
        uid: UID,
        action: "applyProgramCommand",
        maxCalls: 120,
        windowMs: TEN_MINUTES,
      },
    ]);
  });
});

describe("sendTestPush — rate limit", () => {
  it("throws resource-exhausted at 5 calls per 10 minutes instead of an ok:false report", async () => {
    await expect(sendTestPush.run({}, CONTEXT)).rejects.toMatchObject({
      code: "resource-exhausted",
    });
    expect(limiterCalls).toEqual([
      { uid: UID, action: "sendTestPush", maxCalls: 5, windowMs: TEN_MINUTES },
    ]);
  });
});

describe("photos — rate limits", () => {
  it("uploadPhoto spends screenPhoto's allowance, thirty in 10 minutes", async () => {
    await expect(uploadPhoto.run(PROFILE_PHOTO, CONTEXT)).rejects.toMatchObject(
      { code: "resource-exhausted" }
    );
    expect(limiterCalls).toEqual([
      { uid: UID, action: "screenPhoto", maxCalls: 30, windowMs: TEN_MINUTES },
    ]);
  });

  it("uploadPhoto refuses what is not a photo before spending any", async () => {
    await expect(
      uploadPhoto.run({ kind: "profile", base64: "bm8=" }, CONTEXT)
    ).rejects.toMatchObject({ code: "invalid-argument" });
    expect(limiterCalls).toEqual([]);
  });

  it.each([
    ["readActivityMedia", readActivityMedia],
    ["readReportedActivityMedia", readReportedActivityMedia],
  ])(
    "%s refuses past 240 a minute, counted so that a page of photos never queues",
    async (action, fn) => {
      rateLimiter.isRateLimited = async () => {
        throw new Error("a transaction per photo makes each wait for the rest");
      };
      await expect(fn.run({}, CONTEXT)).rejects.toMatchObject({
        code: "resource-exhausted",
      });
      expect(limiterCalls).toEqual([
        { uid: UID, action, maxCalls: 240, windowMs: 60_000 },
      ]);
    }
  );

  it("readReportedActivityMedia is a moderator's, before the limiter", async () => {
    process.env.ADMIN_UIDS = "someone-else";
    // Whether they are one is the caller's own record, read each time.
    Object.defineProperty(admin, "firestore", {
      value: () => memoryFirestore({}),
      configurable: true,
      writable: true,
    });
    try {
      await expect(
        readReportedActivityMedia.run({}, CONTEXT)
      ).rejects.toMatchObject({ code: "permission-denied" });
    } finally {
      // The own property shadowed firebase-admin's prototype getter.
      delete admin.firestore;
    }
    expect(order).toEqual([]);
  });
});

/* The limiter writes `rateLimits/{uid}_…`, and a deleting account must
   receive no new server writes, so every one of these asks the deletion
   lock first. Three of the four did not: recreditMyLiftVolume, which the
   app calls by itself on each device, could re-create lifetime totals and
   challenge markers the deletion executor had already swept. */
describe("rate-limited callables — deletion lock first", () => {
  const CALLS = [
    ["applyProgramCommand", applyProgramCommand, { expectedUid: UID }],
    ["backfillMyActivityCategories", backfillMyActivityCategories, {}],
    ["recreditMyLiftVolume", recreditMyLiftVolume, { startAfter: "w1" }],
    ["sendTestPush", sendTestPush, {}],
    ["uploadPhoto", uploadPhoto, PROFILE_PHOTO],
    ["readActivityMedia", readActivityMedia, {}],
    ["readReportedActivityMedia", readReportedActivityMedia, {}],
    ["setModerator", setModerator, NEW_MODERATOR],
  ];

  it.each(CALLS)(
    "%s consults the deletion lock BEFORE the limiter writes",
    async (_n, fn, data) => {
      await fn.run(data, CONTEXT).catch(() => {});
      expect(order).toEqual(["lock", "limiter"]);
    }
  );

  it.each(CALLS)(
    "%s never reaches the limiter for a deleting account",
    async (_n, fn, data) => {
      accountDeletionLocks.assertCallableActorNotDeleting = async (
        _db,
        uid
      ) => {
        order.push("lock");
        expect(uid).toBe(UID);
        const err = new Error("Account deletion in progress.");
        err.code = "failed-precondition";
        throw err;
      };
      await expect(fn.run(data, CONTEXT)).rejects.toMatchObject({
        message: "Account deletion in progress.",
      });
      expect(order).toEqual(["lock"]);
      expect(limiterCalls).toEqual([]);
    }
  );
});

describe("rate-limited callables — auth precedence", () => {
  it.each([
    ["applyProgramCommand", applyProgramCommand],
    ["backfillMyActivityCategories", backfillMyActivityCategories],
    ["recreditMyLiftVolume", recreditMyLiftVolume],
    ["sendTestPush", sendTestPush],
    ["uploadPhoto", uploadPhoto],
    ["readActivityMedia", readActivityMedia],
    ["readReportedActivityMedia", readReportedActivityMedia],
    ["setModerator", setModerator],
  ])(
    "%s rejects unauthenticated before consulting the limiter",
    async (_n, fn) => {
      await expect(fn.run({}, {})).rejects.toMatchObject({
        code: "unauthenticated",
      });
      expect(limiterCalls).toEqual([]);
    }
  );
});

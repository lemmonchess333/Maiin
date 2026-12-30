/**
 * The hourly reminder job reaches everyone who has logged something in the
 * last fourteen days, food included, and leaves alone anyone who has not.
 *
 * Driven through `hourlyStreakNudge` itself over an in-memory Firestore, so
 * which accounts the job finds is under test, not only what it decides about
 * one it was handed.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
process.env.GCLOUD_PROJECT ||= "tropos-unit-test";
const { memoryFirestore } = require("./helpers/memoryFirestore.cjs");
const pushTokenOwnership = require("../lib/pushTokenOwnership");
const { loggedLately } = require("../lib/reminderReach");
const { PAGE_SIZE } = require("../lib/boundedReads");
const fns = require("../index");
const admin = require("../lib/adminSdk");
const db = admin.firestore();

// Thursday 12 November 2026; London is on UTC.
const EVENING = "2026-11-12T20:00:00Z";
const MONDAY_9 = "2026-11-16T09:00:00Z";

let sentTo;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  sentTo = [];
  Object.defineProperty(admin, "messaging", {
    configurable: true,
    value: () => ({
      sendEachForMulticast: async ({ tokens }) => {
        sentTo.push(...tokens);
        return {
          successCount: tokens.length,
          responses: tokens.map(() => ({ success: true })),
        };
      },
    }),
  });
  vi.spyOn(pushTokenOwnership, "loadClaimedRegistrations").mockImplementation(
    async (options) => {
      const uid = options.uid ?? options;
      return [{ token: uid, hash: `hash-${uid}`, bindingId: `bind-${uid}` }];
    }
  );
  vi.spyOn(pushTokenOwnership, "acquireSendLease").mockResolvedValue({
    leaseId: "lease",
  });
  vi.spyOn(pushTokenOwnership, "releaseSendLease").mockResolvedValue();
  vi.spyOn(console, "log").mockImplementation(() => {});
});

afterEach(() => {
  delete admin.messaging;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** Someone with push and both reminders on, and the days they logged food. */
function person(uid, mealDays, { anchorDate, push = true } = {}) {
  return {
    [`users/${uid}`]: { timezone: "Europe/London" },
    [`users/${uid}/settings/push`]: { enabled: push },
    [`users/${uid}/settings/reminders`]: {
      streakEnabled: true,
      streakTime: "20:00",
      reviewEnabled: true,
    },
    ...(anchorDate
      ? {
          [`users/${uid}/streaks/data`]: {
            anchorStreak: 5,
            anchorDate,
            lastActiveDate: anchorDate,
          },
        }
      : {}),
    ...Object.fromEntries(
      mealDays.map((date, i) => [
        `users/${uid}/meals/m${i}`,
        { date, items: [{ name: "Porridge" }] },
      ])
    ),
  };
}

async function runJobAt(now, docs) {
  vi.setSystemTime(new Date(now));
  const memory = memoryFirestore(docs);
  for (const method of ["doc", "collection", "runTransaction"])
    vi.spyOn(db, method).mockImplementation(memory[method]);
  await fns.hourlyStreakNudge.run({});
  return memory;
}

describe("the hourly reminders", () => {
  it("reach a streak kept on food alone, with no session ever saved", async () => {
    const memory = await runJobAt(
      EVENING,
      person("food-only", ["2026-11-10", "2026-11-11"], {
        anchorDate: "2026-11-11",
      })
    );
    expect(sentTo).toEqual(["food-only"]);
    expect(memory.data.get("jobRuns/hourlyStreakNudge").lastSummary).toEqual({
      users: 1,
      failed: 0,
      stoppedAtTimeLimit: false,
    });
    // Being reminded is not training: the leagues' date is left alone.
    expect(memory.data.get("users/food-only")).not.toHaveProperty(
      "lastActiveAt"
    );
  });

  it("send Monday's review to someone who logs only food", async () => {
    await runJobAt(MONDAY_9, person("food-only", ["2026-11-12"]));
    expect(sentTo).toEqual(["food-only"]);
  });

  it("stop after a fortnight with nothing logged", async () => {
    // A review has something to show, but no one has been here for weeks.
    await runJobAt(MONDAY_9, {
      ...person("away", ["2026-10-01"]),
      ...person("here", ["2026-11-03"]),
    });
    expect(sentTo).toEqual(["here"]);
  });

  it("still go to nobody with push off", async () => {
    await runJobAt(
      EVENING,
      person("quiet", ["2026-11-11"], {
        anchorDate: "2026-11-11",
        push: false,
      })
    );
    expect(sentTo).toEqual([]);
  });

  it("reach past the first page of accounts", async () => {
    const others = Object.fromEntries(
      Array.from({ length: 500 }, (_, i) => [
        `users/a${String(i).padStart(3, "0")}`,
        {},
      ])
    );
    await runJobAt(EVENING, {
      ...others,
      ...person("zoe", ["2026-11-11"], { anchorDate: "2026-11-11" }),
    });
    expect(sentTo).toEqual(["zoe"]);
  });
});

describe("what the hourly job reads of one person", () => {
  /** Every read of sessions or meals the job made: which, and how many
   *  documents it could have brought back. */
  async function readsAt(now, docs) {
    vi.setSystemTime(new Date(now));
    const memory = memoryFirestore(docs);
    const reads = [];
    const watched = (query, ask) => ({
      ...query,
      where: (...a) => watched(query.where(...a), ask),
      orderBy: (...a) => watched(query.orderBy(...a), ask),
      startAfter: (...a) => watched(query.startAfter(...a), ask),
      limit: (n) => watched(query.limit(n), { ...ask, limit: n }),
      select: (...fields) => watched(query, { ...ask, fields }),
      get: () => {
        reads.push(ask);
        return query.get();
      },
    });
    const sessions = /^users\/[^/]+\/(workouts|runs|meals)$/;
    const collection = (path) => {
      const found = memory.collection(path);
      const name = sessions.exec(path)?.[1];
      return name ? watched(found, { name, limit: Infinity }) : found;
    };
    const doc = (path) => ({
      ...memory.doc(path),
      collection: (name) => collection(`${path}/${name}`),
    });
    vi.spyOn(db, "doc").mockImplementation(doc);
    vi.spyOn(db, "collection").mockImplementation((path) =>
      path === "users"
        ? { ...memory.collection(path), doc: (uid) => doc(`users/${uid}`) }
        : collection(path)
    );
    vi.spyOn(db, "runTransaction").mockImplementation(memory.runTransaction);
    await fns.hourlyStreakNudge.run({});
    return reads;
  }

  it.each([
    ["the evening reminder", EVENING],
    ["Monday's review", MONDAY_9],
  ])(
    "is a few documents at a time, with the fields it uses: %s",
    async (_push, now) => {
      const reads = await readsAt(now, {
        ...person("busy", Array(12).fill("2026-11-11"), {
          anchorDate: "2026-11-11",
        }),
        "users/busy": { timezone: "Europe/London", runMode: "race_prep" },
        "users/busy/programState/current": { runPlan: {} },
      });
      expect(sentTo).toEqual(["busy"]);
      expect(new Set(reads.map((r) => r.name))).toEqual(
        new Set(["workouts", "runs", "meals"])
      );
      for (const read of reads) {
        expect(read.limit, read.name).toBeLessThanOrEqual(PAGE_SIZE);
        expect(read.fields, read.name).toBeDefined();
      }
    }
  );
});

describe("whether someone has logged lately", () => {
  const now = new Date(EVENING);
  const at = (iso) => ({
    timezone: "Europe/London",
    lastActiveAt: admin.firestore.Timestamp.fromDate(new Date(iso)),
  });

  it("takes a recent session without reading their meals", async () => {
    const none = {
      collection: () => {
        throw new Error("read the meals");
      },
    };
    expect(await loggedLately(none, "u", at("2026-11-01T08:00:00Z"), now)).toBe(
      true
    );
  });

  it("counts a meal when the last session was longer ago", async () => {
    const eaten = (date) => memoryFirestore({ "users/u/meals/m": { date } });
    const long = at("2026-06-01T08:00:00Z");
    expect(await loggedLately(eaten("2026-10-29"), "u", long, now)).toBe(true);
    expect(await loggedLately(eaten("2026-10-28"), "u", long, now)).toBe(false);
  });
});

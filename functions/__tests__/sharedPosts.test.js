/**
 * What the server does to a feed post before other people see it
 * (lib/sharedPosts.js), driven through onActivityCreated,
 * onActivitySpaceRows and the hourly sweep against the in-memory database,
 * for a post held private until it is read, as the app writes one
 * (lib/heldPosts.js), and for one written with its audience already:
 *
 *   - its author's name and photo are the ones on their public profile,
 *     whatever the post was written with;
 *   - one account shares thirty posts in any 24 hours. One more stays
 *     private to its author, reaches no feed, and its author is told once.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
process.env.GCLOUD_PROJECT ||= "demo-tropos";
const {
  memoryFirestore,
  fieldDelete,
} = require("./helpers/memoryFirestore.cjs");
const admin = require("../lib/adminSdk");
const deletion = require("../lib/accountDeletionLocks");
const {
  SHARED_POSTS_PER_DAY,
  POST_KEPT_PRIVATE_MESSAGE,
} = require("../lib/sharedPosts");
const { NOTIFICATION_RETENTION_DAYS } = require("../lib/socialFanout");
const {
  hourlyHeldPostSweep,
  onActivityCreated,
  onActivitySpaceRows,
} = require("../index");

const DAY_MS = 24 * 60 * 60 * 1000;
const PHOTO =
  "https://firebasestorage.googleapis.com/v0/b/adaptive-fitness-af8bb.appspot.com/o/profile-photos%2Fann%2Fa.jpg";
const real = admin.firestore();
const NOTICE = "notifications/ann/items/post_kept_private";
let db;
/** Whether posts are written held, and the events each one's create fired. */
let writtenHeld;
let events;

function open(seed = {}) {
  db = memoryFirestore({
    "users/ann": {},
    "users/ann/public/profile": { displayName: "Ann", photoURL: PHOTO },
    "users/bo": {},
    "followers/ann/users/bo": {},
    ...seed,
  });
  for (const method of [
    "doc",
    "collection",
    "collectionGroup",
    "getAll",
    "runTransaction",
  ])
    vi.spyOn(real, method).mockImplementation(db[method]);
}

beforeEach(() => {
  writtenHeld = true;
  events = new Map();
  open();
  const { FieldValue } = admin.firestore;
  vi.spyOn(FieldValue, "serverTimestamp").mockImplementation(() => Date.now());
  vi.spyOn(FieldValue, "delete").mockImplementation(fieldDelete);
  vi.spyOn(deletion, "shouldSystemWriteProceed").mockResolvedValue(true);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const at = (id) => db.data.get(`activities/${id}`);
const inFeed = (id) =>
  [...db.data.entries()].some(
    ([path, row]) =>
      path.startsWith("feeds/bo/items/") && path.endsWith(id) && !!row
  );

/** A post as it is written: held, it is private and asks for its audience. */
function write(id, more = {}) {
  const data = {
    authorId: "ann",
    authorName: "Ann",
    authorPhotoURL: PHOTO,
    type: "run",
    visibility: "public",
    createdAt: Date.now(),
    kudosCount: 0,
    commentCount: 0,
    ...more,
  };
  if (writtenHeld && data.visibility !== "private") {
    data.requestedVisibility = data.visibility;
    data.visibility = "private";
  }
  db.data.set(`activities/${id}`, data);
  events.set(id, structuredClone(data));
}

/** The app's write of a post, and the trigger it fires. */
async function post(id, more) {
  write(id, more);
  await deliver(id);
}

/** The create event of a post, delivered: once more is a retry, with the
 *  post as it was written, not as it is now. */
function deliver(id) {
  return onActivityCreated.run(
    {
      id,
      ref: db.doc(`activities/${id}`),
      exists: true,
      data: () => structuredClone(events.get(id)),
    },
    {
      eventId: `create-${id}`,
      timestamp: new Date().toISOString(),
      params: { activityId: id },
    }
  );
}

let audienceChanges = 0;

/** The author changes who can see a post, and the trigger that fires.
 *  Answers with the same event delivered once more. */
async function setAudience(id, visibility) {
  const before = structuredClone(at(id));
  await db.doc(`activities/${id}`).update({ visibility });
  const after = structuredClone(at(id));
  const change = ++audienceChanges;
  // A post is made once and written many times: its createTime never moves.
  const seconds = Math.floor(Date.now() / 1000);
  const deliverChange = () =>
    onActivitySpaceRows.run(
      {
        before: { exists: true, data: () => before },
        after: {
          exists: true,
          ref: db.doc(`activities/${id}`),
          data: () => structuredClone(after),
          createTime: { seconds: 1, nanoseconds: 0 },
          updateTime: { seconds, nanoseconds: change },
        },
      },
      {
        eventId: `audience-${id}-${change}`,
        timestamp: new Date().toISOString(),
        params: { activityId: id },
      }
    );
  await deliverChange();
  return deliverChange;
}

async function fillTheDay(more = {}) {
  for (let i = 0; i < SHARED_POSTS_PER_DAY; i++) await post(`p${i}`, more);
}

const WAYS = [
  ["held until it is read", true],
  ["written with its audience", false],
];

describe.each(WAYS)("whose name and photo a post carries: %s", (_way, held) => {
  beforeEach(() => {
    writtenHeld = held;
  });

  it("is its author's public name and photo, not what it was written with", async () => {
    await post("p", {
      authorName: "Someone else",
      authorPhotoURL: `${PHOTO}?v=2`,
    });
    expect(at("p")).toMatchObject({
      authorName: "Ann",
      authorPhotoURL: PHOTO,
      visibility: "public",
    });
    expect(inFeed("p")).toBe(true);
  });

  it("has no photo when their profile has none", async () => {
    open({ "users/ann/public/profile": { displayName: "Ann" } });
    await post("p");
    expect(at("p")).not.toHaveProperty("authorPhotoURL");
  });

  it.each([
    ["a name the word filter refuses", { displayName: "shit" }],
    ["no name", {}],
  ])("is Athlete for a profile with %s", async (_, profile) => {
    open({ "users/ann/public/profile": profile });
    await post("p");
    expect(at("p").authorName).toBe("Athlete");
  });

  it("is not looked at on a post only its author reads", async () => {
    await post("p", { authorName: "Old name", visibility: "private" });
    expect(at("p").authorName).toBe("Old name");
    expect(db.data.has("rateLimits/ann_sharedPosts")).toBe(false);
  });
});

describe.each(WAYS)(
  "how many posts one account shares in a day: %s",
  (_way, held) => {
    beforeEach(() => {
      writtenHeld = held;
    });

    it("keeps the thirty-first private, out of every feed, and tells its author once", async () => {
      await fillTheDay();
      expect(at(`p${SHARED_POSTS_PER_DAY - 1}`).visibility).toBe("public");
      expect(db.data.has(NOTICE)).toBe(false);

      await post("over");
      expect(at("over").visibility).toBe("private");
      expect(at("over")).not.toHaveProperty("flagged");
      expect(inFeed("over")).toBe(false);
      const notice = db.data.get(NOTICE);
      expect(notice).toMatchObject({
        type: "post_kept_private",
        activityId: "over",
        message: POST_KEPT_PRIVATE_MESSAGE,
        read: false,
      });
      expect(notice).not.toHaveProperty("fromUserId");

      // One more the same day adds nothing to the inbox.
      await post("over2");
      expect(at("over2").visibility).toBe("private");
      expect(db.data.get(NOTICE)).toEqual(notice);
    });

    it("counts a followers-only post, and not a private one", async () => {
      for (let i = 0; i < 40; i++)
        await post(`quiet${i}`, { visibility: "private" });
      await fillTheDay({ visibility: "followers" });
      expect(at(`p${SHARED_POSTS_PER_DAY - 1}`).visibility).toBe("followers");
      await post("over", { visibility: "followers" });
      expect(at("over").visibility).toBe("private");
    });

    it("counts a post once however often its event is delivered", async () => {
      await post("p0");
      for (let i = 0; i < 40; i++) await deliver("p0");
      await post("p1");
      expect(at("p1").visibility).toBe("public");
      expect(
        Object.keys(db.data.get("rateLimits/ann_sharedPosts").posts)
      ).toEqual(["p0", "p1"]);
    });

    it("leaves the day's last post up when its event comes again on a full day", async () => {
      await fillTheDay();
      const last = `p${SHARED_POSTS_PER_DAY - 1}`;
      await deliver(last);
      expect(at(last).visibility).toBe("public");
      expect(inFeed(last)).toBe(true);
      expect(db.data.has(NOTICE)).toBe(false);
    });

    it("tells the author on the retry when the first attempt could not", async () => {
      await fillTheDay();
      write("over");
      db.failures.set(`set:${NOTICE}`, new Error("unavailable"));
      await expect(deliver("over")).rejects.toThrow("unavailable");
      expect(at("over").visibility).toBe("private");
      expect(inFeed("over")).toBe(false);

      db.failures.clear();
      await deliver("over");
      expect(db.data.get(NOTICE)).toMatchObject({ activityId: "over" });
      expect(at("over").visibility).toBe("private");
    });

    it("makes room as each post passes a day old", async () => {
      await fillTheDay();
      vi.useFakeTimers({ now: Date.now() + DAY_MS + 1000, toFake: ["Date"] });
      await post("next");
      expect(at("next").visibility).toBe("public");
      // Only what still counts is kept, and the record goes a day later.
      const record = db.data.get("rateLimits/ann_sharedPosts");
      expect(Object.keys(record.posts)).toEqual(["next"]);
      expect(record.expiresAt.getTime()).toBe(Date.now() + DAY_MS);
    });

    it("counts each account on its own", async () => {
      await fillTheDay();
      open({
        "rateLimits/ann_sharedPosts": db.data.get("rateLimits/ann_sharedPosts"),
        "users/bo/public/profile": { displayName: "Bo" },
      });
      await post("theirs", { authorId: "bo", authorName: "Bo" });
      expect(at("theirs").visibility).toBe("public");
    });

    it("holds a post made private and widened afterwards to the same day and name", async () => {
      await fillTheDay();
      await post("later", {
        visibility: "private",
        authorName: "Someone else",
      });
      await setAudience("later", "public");
      expect(at("later").visibility).toBe("private");
      expect(db.data.get(NOTICE)).toMatchObject({ activityId: "later" });

      // The next day it can be shared, under the author's own name.
      vi.useFakeTimers({ now: Date.now() + DAY_MS + 1000, toFake: ["Date"] });
      await setAudience("later", "public");
      expect(at("later")).toMatchObject({
        visibility: "public",
        authorName: "Ann",
      });
      expect(at("later")).not.toHaveProperty("keptPrivate");
    });

    it("says so again, for that post, when its author gives a kept one an audience", async () => {
      await fillTheDay();
      await post("over");
      await post("over2");
      const read = () => db.doc(NOTICE).update({ read: true });
      await read();
      await setAudience("over2", "public");
      expect(at("over2").visibility).toBe("private");
      expect(db.data.get(NOTICE)).toMatchObject({
        activityId: "over2",
        read: false,
      });
      await read();
      const again = await setAudience("over2", "public");
      expect(db.data.get(NOTICE).read).toBe(false);

      // The same change delivered twice is one thing to be told.
      await read();
      await again();
      expect(db.data.get(NOTICE).read).toBe(true);
    });

    it("asks nothing when a post is narrowed or left as it was", async () => {
      await post("p");
      await fillTheDay();
      const before = structuredClone(db.data.get("rateLimits/ann_sharedPosts"));
      await setAudience("p", "followers");
      expect(at("p").visibility).toBe("followers");
      expect(db.data.get("rateLimits/ann_sharedPosts")).toEqual(before);
    });

    it("says so in words that match the number and stay while the notice does", () => {
      expect(POST_KEPT_PRIVATE_MESSAGE).toContain(
        `${SHARED_POSTS_PER_DAY} sessions`
      );
      expect(POST_KEPT_PRIVATE_MESSAGE.length).toBeLessThanOrEqual(200);
      expect(NOTIFICATION_RETENTION_DAYS).toBeGreaterThan(1);
    });
  }
);

describe("a held post past its author's day", () => {
  /** What anyone but its author could have read of a post, at any moment. */
  function watchShown(id) {
    const shown = [];
    const { runTransaction } = db;
    vi.spyOn(real, "runTransaction").mockImplementation(async (fn) => {
      const value = await runTransaction(fn);
      if (at(id)?.visibility !== "private") shown.push(at(id)?.authorName);
      return value;
    });
    return shown;
  }

  it("is never public, not for a moment", async () => {
    await fillTheDay();
    const shown = watchShown("over");
    await post("over");
    expect(shown).toEqual([]);
    expect(at("over")).toMatchObject({
      visibility: "private",
      keptPrivate: "daily-limit",
    });
    expect(at("over")).not.toHaveProperty("requestedVisibility");
  });

  it("goes out under its author's own name from the first moment", async () => {
    const shown = watchShown("p");
    await post("p", { authorName: "Tropos Team" });
    expect(new Set(shown)).toEqual(new Set(["Ann"]));
  });

  it("is kept back, and its author told, by the sweep as by the trigger", async () => {
    await fillTheDay();
    // Long enough ago for the sweep to take them.
    write("over", { createdAt: 1 });
    write("over2", { createdAt: 1 });
    // The first try at the notice fails.
    let failed = false;
    db.failures.set(`set:${NOTICE}`, new Error("unavailable"));
    vi.spyOn(db.failures, "get").mockImplementation(() => {
      failed = true;
      db.failures.clear();
      return new Error("unavailable");
    });
    await hourlyHeldPostSweep.run({});
    expect(failed).toBe(true);
    for (const id of ["over", "over2"]) {
      expect(at(id)).toMatchObject({
        visibility: "private",
        keptPrivate: "daily-limit",
      });
      expect(inFeed(id)).toBe(false);
    }
    expect(db.data.get(NOTICE)).toMatchObject({ read: false });
    expect(db.data.get("jobRuns/hourlyHeldPostSweep").lastSummary).toEqual({
      published: 0,
      flagged: 0,
      withheld: 0,
      over: 2,
      failed: 0,
      decisionsFinished: 0,
      copiesEnded: 0,
    });
  });
});

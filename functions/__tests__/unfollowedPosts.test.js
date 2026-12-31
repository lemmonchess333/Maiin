/**
 * Unfollowing someone takes their sessions out of your Following feed
 * (lib/unfollowedPosts.js), through the trigger on the follow record.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
process.env.GCLOUD_PROJECT ||= "tropos-unit-test";
const { memoryFirestore } = require("./helpers/memoryFirestore.cjs");
const { PAGE_SIZE } = require("../lib/unfollowedPosts");
const fns = require("../index");
const admin = require("../lib/adminSdk");
const real = admin.firestore();

afterEach(() => vi.restoreAllMocks());

const row = (authorId) => ({ schemaVersion: 2, authorId, activityId: "x" });

function seeded(extra = {}) {
  const db = memoryFirestore({
    "users/ann": {},
    "users/bo": {},
    "feeds/ann/items/bo-1": row("bo"),
    "feeds/ann/items/bo-2": row("bo"),
    "feeds/ann/items/cy-1": row("cy"),
    "feeds/dee/items/bo-1": row("bo"),
    "activities/bo-1": { authorId: "bo", visibility: "public" },
    ...extra,
  });
  for (const method of ["doc", "collection", "runTransaction"])
    vi.spyOn(real, method).mockImplementation(db[method]);
  return db;
}

/** The follow record's write, as the trigger is handed it. */
const followWritten = (before, after) =>
  fns.onFollowingEdgeWritten.run(
    { before: { exists: before }, after: { exists: after } },
    {
      params: { uid: "ann", targetUid: "bo" },
      timestamp: new Date().toISOString(),
    }
  );

const feed = (db, uid = "ann") =>
  [...db.data.keys()]
    .filter((path) => path.startsWith(`feeds/${uid}/items/`))
    .map((path) => path.split("/").at(-1));

describe("unfollowing someone", () => {
  it("takes their sessions out of your feed, and nobody else's", async () => {
    const db = seeded();
    await followWritten(true, false);
    expect(feed(db)).toEqual(["cy-1"]);
    expect(feed(db, "dee")).toEqual(["bo-1"]);
    // The session is theirs, and stays.
    expect(db.data.has("activities/bo-1")).toBe(true);
    expect(db.data.get("followCounts/ann").following).toBe(0);
  });

  it("takes out more than one page of them", async () => {
    const db = seeded(
      Object.fromEntries(
        Array.from({ length: PAGE_SIZE * 2 + 5 }, (_, i) => [
          `feeds/ann/items/more-${i}`,
          row("bo"),
        ])
      )
    );
    await followWritten(true, false);
    expect(feed(db)).toEqual(["cy-1"]);
  });

  it("leaves the feed alone when they are followed again by the time it runs", async () => {
    const db = seeded({ "following/ann/users/bo": { followedAt: 1 } });
    await followWritten(true, false);
    expect(feed(db)).toEqual(["bo-1", "bo-2", "cy-1"]);
  });

  it("removes nothing on a follow", async () => {
    const db = seeded({ "following/ann/users/bo": { followedAt: 1 } });
    await followWritten(false, true);
    expect(feed(db)).toEqual(["bo-1", "bo-2", "cy-1"]);
  });
});

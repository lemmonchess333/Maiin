/**
 * Integration: a run being shared while its author adds a privacy zone,
 * against real transactions, collection-group queries and the real trigger.
 *
 * Whichever lands first, nothing other people can read ends up holding a
 * point inside the zone: the answer a fake with no isolation cannot give.
 * What a cut may do is routePrivacy.test.js.
 *
 * Gated on FIRESTORE_EMULATOR_HOST — skips in an ordinary unit run.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const suite = process.env.FIRESTORE_EMULATOR_HOST ? describe : describe.skip;

const UID = "routeprivacy-alice";
const POST = "activities/routeprivacy-p1";
const SPACE_POST = "spaces/runners/posts/routeprivacy-s1";
/** About 9.5 km due north, a point every 500 m. */
const ROUTE = Array.from({ length: 20 }, (_, i) => ({
  lat: 51.5 + i * 0.0045,
  lon: -0.1,
}));
const HOME = { lat: 51.529, lon: -0.1, radiusMeters: 600 };
const WORK = { lat: 51.5585, lon: -0.1, radiusMeters: 600 };
const inside = (zone) => (p) =>
  Math.abs(p.lat - zone.lat) * 111_195 <= zone.radiusMeters;

let db;
let admin;
let onPrivacyZoneWritten;
let settleHeldPost;
let publishSpacePost;

beforeAll(() => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) return;
  ({ onPrivacyZoneWritten } = require("../../index"));
  ({ settleHeldPost } = require("../../lib/heldPosts"));
  ({ publishSpacePost } = require("../../lib/spacePostPublish"));
  admin = require("../../lib/adminSdk");
  db = admin.firestore();
  vi.spyOn(admin, "storage").mockReturnValue({
    bucket: () => ({ deleteFiles: async () => {} }),
  });
});

/** The zone written, then its trigger, as it is delivered after the write. */
async function addZone(id, zone) {
  await db.doc(`users/${UID}/privacyZones/${id}`).set(zone);
  await onPrivacyZoneWritten.run(
    { before: { exists: false }, after: { exists: true } },
    { params: { uid: UID, zoneId: id }, timestamp: new Date().toISOString() }
  );
}

const settle = (firestore = db) =>
  settleHeldPost({
    firestore,
    ref: db.doc(POST),
    deleteField: admin.firestore.FieldValue.delete,
    serverTimestamp: admin.firestore.FieldValue.serverTimestamp,
  });
const publish = (firestore = db) =>
  publishSpacePost({
    firestore,
    uid: UID,
    spaceId: "runners",
    postId: "routeprivacy-s1",
    post: {
      body: "Long one done",
      activity: { type: "run", routePreview: ROUTE, routeEnds: "hidden" },
    },
    serverTimestamp: admin.firestore.FieldValue.serverTimestamp,
  });

/** The database, with `meanwhile` started once a publisher has read what it
 *  needs and before it commits. */
function interrupted(meanwhile) {
  let started = null;
  const firestore = new Proxy(db, {
    get(target, key) {
      if (key !== "runTransaction") {
        const value = Reflect.get(target, key);
        return typeof value === "function" ? value.bind(target) : value;
      }
      return (work) =>
        target.runTransaction(async (tx) => {
          const result = await work(tx);
          started ??= meanwhile();
          await new Promise((resolve) => setTimeout(resolve, 250));
          return result;
        });
    },
  });
  return { firestore, settled: () => started };
}

suite("a run shared while a privacy zone is added", () => {
  beforeEach(async () => {
    await Promise.all([
      db.recursiveDelete(db.doc(`users/${UID}`)),
      db.doc(POST).delete(),
      db.recursiveDelete(db.doc(SPACE_POST)),
    ]);
    await Promise.all([
      db.doc(`users/${UID}`).set({ displayName: "Alice" }),
      db.doc(`users/${UID}/public/profile`).set({ displayName: "Alice" }),
      db.doc(`spaces/runners/members/${UID}`).set({ uid: UID }),
      db.doc(POST).set({
        authorId: UID,
        authorName: "Alice",
        type: "run",
        distance: 9500,
        visibility: "private",
        requestedVisibility: "public",
        createdAt: new Date(),
        routePreview: ROUTE,
        routeEnds: "hidden",
      }),
    ]);
  });
  const feedRoute = async () => (await db.doc(POST).get()).data();
  const spaceRoute = async () => (await db.doc(SPACE_POST).get()).data();

  it("shows no point of it, the zone landing between the publisher's reads and its write", async () => {
    const feed = interrupted(() => addZone("home", HOME));
    await settle(feed.firestore);
    await feed.settled();
    const post = await feedRoute();
    expect(post.visibility).toBe("public");
    expect(post.routePreview.some(inside(HOME))).toBe(false);
    expect(post.routePreview.length).toBeGreaterThan(10);

    const space = interrupted(() => addZone("work", WORK));
    await publish(space.firestore);
    await space.settled();
    const { routePreview } = (await spaceRoute()).activity;
    expect(routePreview.some(inside(HOME))).toBe(false);
    expect(routePreview.some(inside(WORK))).toBe(false);
    expect(routePreview.length).toBeGreaterThan(8);
  });

  it("shows no point of either of two zones added at once, whatever order they land in", async () => {
    for (let round = 0; round < 5; round += 1) {
      await db.recursiveDelete(db.collection(`users/${UID}/privacyZones`));
      await db.doc(POST).set({
        ...(await feedRoute()),
        visibility: "private",
        requestedVisibility: "public",
        routePreview: ROUTE,
      });
      await db.recursiveDelete(db.doc(SPACE_POST));
      await Promise.all([
        settle(),
        publish(),
        addZone("home", HOME),
        addZone("work", WORK),
      ]);
      const shown = [
        ...(await feedRoute()).routePreview,
        ...(await spaceRoute()).activity.routePreview,
      ];
      expect(shown.some(inside(HOME))).toBe(false);
      expect(shown.some(inside(WORK))).toBe(false);
    }
  });
});

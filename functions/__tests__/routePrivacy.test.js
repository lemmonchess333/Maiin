/**
 * A route other people can see is held to its author's privacy settings as
 * they are when it is published, and again whenever they are tightened
 * (lib/sharedRoute.js).
 *
 * The phone cuts a route with the zones it knew at the tap. A post can land
 * days later from the queue, or beside a zone being added, and every test
 * here is one of those: the real triggers and publishers, with the zones in
 * the database changed under them. The run itself is never touched.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
process.env.GCLOUD_PROJECT ||= "tropos-unit-test";
const admin = require("../lib/adminSdk");
const {
  memoryFirestore,
  fieldDelete,
} = require("./helpers/memoryFirestore.cjs");
const { memoryBucket } = require("./helpers/memoryBucket.cjs");

const { Timestamp, FieldPath } = admin.firestore;
const RealFieldValue = admin.firestore.FieldValue;
const FieldValue = new Proxy(RealFieldValue, {
  get: (target, key) =>
    key === "delete" ? fieldDelete : Reflect.get(target, key),
});
const db = memoryFirestore({});
const bucket = memoryBucket();
Object.defineProperty(admin, "firestore", {
  configurable: true,
  get: () => Object.assign(() => db, { FieldValue, Timestamp, FieldPath }),
});
Object.defineProperty(admin, "storage", {
  configurable: true,
  get: () => () => ({ bucket: () => bucket }),
});
const fns = require("../index");
const deletion = require("../lib/accountDeletionLocks");
const { settleHeldPost } = require("../lib/heldPosts");
const { SHARED_POSTS_PER_DAY } = require("../lib/sharedPosts");
const fanout = require("../lib/socialFanout");
const { publishSpacePost } = require("../lib/spacePostPublish");

const UID = "alice";
/** About 9.5 km due north, twenty points 500 m apart, as a post keeps it. */
const ROUTE = Array.from({ length: 20 }, (_, i) => ({
  lat: 51.5 + i * 0.0045,
  lon: -0.1,
}));
/** Over the seventh and eighth points: half way up the road. */
const FRIENDS = {
  name: "A friend's",
  lat: 51.529,
  lon: -0.1,
  radiusMeters: 600,
};
const WORK = { name: "Work", lat: 51.5585, lon: -0.1, radiusMeters: 600 };
const ZONE = `users/${UID}/privacyZones/friends`;
const POST = "activities/post-1";
const SPACE_POST = "spaces/london-marathon/posts/space-post-1";

const seed = (path, value) => db.data.set(path, structuredClone(value));
const read = (path) => db.data.get(path);
const inside = (zone) => (p) =>
  Math.abs(p.lat - zone.lat) * 111_195 <= zone.radiusMeters &&
  Math.abs(p.lon - zone.lon) < 0.005;
const context = (params) => ({ params, timestamp: new Date().toISOString() });

function runPost(fields = {}) {
  return {
    authorId: UID,
    authorName: "Alice",
    type: "run",
    visibility: "followers",
    distance: 9500,
    duration: 3000,
    createdAt: Timestamp.now(),
    routePreview: ROUTE,
    routeEnds: "hidden",
    ...fields,
  };
}

function settle() {
  return settleHeldPost({
    firestore: db,
    ref: db.doc(POST),
    deleteField: fieldDelete,
    serverTimestamp: () => "now",
  });
}

const zoneWritten = (before, after, zoneId = "friends") =>
  fns.onPrivacyZoneWritten.run(
    {
      before: { exists: !!before, data: () => before },
      after: { exists: !!after, data: () => after },
    },
    context({ uid: UID, zoneId })
  );

const profileWritten = (before, after) =>
  fns.onRouteEndsHidden.run(
    { before: { data: () => before }, after: { data: () => after } },
    context({ uid: UID })
  );

const folder = `route-maps/${UID}/post-1/`;
const keepMap = () => {
  for (const theme of ["light", "dark"])
    bucket.files.set(`${folder}${theme}.jpg`, { bytes: Buffer.from("x") });
};
const mapFiles = () =>
  [...bucket.files.keys()].filter((path) => path.startsWith(folder));

beforeEach(() => {
  db.data.clear();
  db.failures.clear();
  bucket.files.clear();
  bucket.hooks.beforeDeleteFiles = undefined;
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(deletion, "shouldSystemWriteProceed").mockResolvedValue(true);
  seed(`users/${UID}`, { displayName: "Alice" });
  seed(`users/${UID}/public/profile`, { displayName: "Alice" });
  seed(`spaces/london-marathon/members/${UID}`, { joinedAt: "x" });
});
afterEach(() => vi.restoreAllMocks());

describe("a feed post, as it is given its audience", () => {
  const held = (fields) =>
    runPost({
      visibility: "private",
      requestedVisibility: "followers",
      ...fields,
    });

  it("loses the part of its route inside a zone added since the tap", async () => {
    seed(POST, held());
    seed(ZONE, FRIENDS);
    expect((await settle()).outcome).toBe("published");
    const post = read(POST);
    expect(post.visibility).toBe("followers");
    expect(post.routePreview.some(inside(FRIENDS))).toBe(false);
    expect(post.routePreview.length).toBeGreaterThan(10);
    // The gap is a gap: no line drawn across it.
    expect(post.routePreview.filter((p) => p.breakBefore)).toHaveLength(1);
  });

  it("goes out as it was posted when nothing has changed", async () => {
    seed(POST, held({ routeMap: { light: "l", dark: "d" } }));
    seed(ZONE, { ...FRIENDS, lat: 40 });
    const { requestedVisibility, ...posted } = read(POST);
    await settle();
    expect(read(POST)).toEqual({ ...posted, visibility: requestedVisibility });
  });

  it("loses its start and finish if they have been hidden since", async () => {
    seed(POST, held({ routeEnds: "shown" }));
    await settle();
    expect(read(POST)).toMatchObject({ routeEnds: "hidden" });
    expect(read(POST).routePreview).toEqual(ROUTE.slice(1, -1));

    // Shown on purpose, and still wanted so.
    seed(`users/${UID}`, { hideSharedRouteEnds: false });
    seed(POST, held({ routeEnds: "shown" }));
    await settle();
    expect(read(POST).routePreview).toEqual(ROUTE);
  });

  it("takes a post that does not say as showing its start and finish", async () => {
    seed(POST, held({ routeEnds: undefined }));
    await settle();
    expect(read(POST).routePreview).toEqual(ROUTE.slice(1, -1));
  });

  it("shares no route it cannot be sure of", async () => {
    // Too little route to take the ends off.
    seed(POST, held({ routeEnds: "shown", routePreview: ROUTE.slice(0, 2) }));
    await settle();
    expect(read(POST).routePreview).toEqual([]);

    // A zone with no place.
    seed(POST, held());
    seed(ZONE, { name: "Home", radiusMeters: 500 });
    await settle();
    expect(read(POST)).toMatchObject({
      visibility: "followers",
      routePreview: [],
    });
  });

  it("stays private while the settings cannot be read", async () => {
    seed(POST, held());
    db.failures.set(`query:users/${UID}/privacyZones`, new Error("away"));
    await expect(settle()).rejects.toThrow("away");
    expect(read(POST)).toEqual(held({ createdAt: read(POST).createdAt }));
  });

  it("is cut even past its author's posts for the day: they may give it an audience tomorrow", async () => {
    const today = Array.from({ length: SHARED_POSTS_PER_DAY }, (_, i) => [
      `p${i}`,
      Date.now(),
    ]);
    seed(`rateLimits/${UID}_sharedPosts`, { posts: Object.fromEntries(today) });
    seed(POST, held({ routeMap: { light: "l", dark: "d" } }));
    seed(ZONE, FRIENDS);
    const { outcome, data } = await settle();
    expect(outcome).toBe("over");
    const post = read(POST);
    expect(post).toMatchObject({
      visibility: "private",
      keptPrivate: "daily-limit",
      routeMapOff: true,
    });
    expect(post.routePreview.some(inside(FRIENDS))).toBe(false);
    expect(post).not.toHaveProperty("routeMap");
    expect(post).not.toHaveProperty("requestedVisibility");
    // What the caller goes on with is the post as it now stands.
    expect(data).toEqual(post);
  });

  it("is cut even when the word filter keeps it private: a moderator may give it back", async () => {
    seed(POST, held({ caption: "shit run" }));
    seed(ZONE, FRIENDS);
    expect((await settle()).outcome).toBe("flagged");
    expect(read(POST).routePreview.some(inside(FRIENDS))).toBe(false);
  });

  it("loses a map image drawn from the route it no longer has, file and all", async () => {
    vi.spyOn(fanout, "fanoutActivityToFeeds").mockResolvedValue({ fanned: 0 });
    seed(POST, held({ routeMap: { light: "l", dark: "d" } }));
    seed(ZONE, FRIENDS);
    keepMap();
    const created = () =>
      fns.onActivityCreated.run(
        { data: () => read(POST), ref: db.doc(POST) },
        context({ activityId: "post-1" })
      );
    // Storage is away the first time; the event is delivered again.
    bucket.hooks.beforeDeleteFiles = () => {
      throw new Error("away");
    };
    const first = { ...read(POST) };
    await expect(created()).rejects.toThrow("away");
    expect(read(POST)).toMatchObject({
      visibility: "followers",
      routeMapOff: true,
    });
    expect(read(POST)).not.toHaveProperty("routeMap");
    bucket.hooks.beforeDeleteFiles = undefined;
    await fns.onActivityCreated.run(
      { data: () => first, ref: db.doc(POST) },
      context({ activityId: "post-1" })
    );
    expect(mapFiles()).toEqual([]);
  });
});

describe("a Space post, as it is published", () => {
  const publish = (activity = {}) =>
    publishSpacePost({
      firestore: db,
      uid: UID,
      spaceId: "london-marathon",
      postId: "space-post-1",
      post: {
        body: "Long one done",
        activity: {
          type: "run",
          distance: 9500,
          routePreview: ROUTE,
          routeEnds: "hidden",
          ...activity,
        },
      },
      serverTimestamp: () => "now",
    });

  it("loses the part of its route inside a zone added since the tap", async () => {
    seed(ZONE, FRIENDS);
    await publish();
    const { activity } = read(SPACE_POST);
    expect(activity.distance).toBe(9500);
    expect(activity.routePreview.some(inside(FRIENDS))).toBe(false);
    expect(activity.routePreview.length).toBeGreaterThan(10);
  });

  it("goes out without a route that is all inside one", async () => {
    seed(ZONE, { ...FRIENDS, radiusMeters: 20_000 });
    await publish();
    expect(read(SPACE_POST).activity).toEqual({ type: "run", distance: 9500 });
  });

  it("is not posted while the settings cannot be read", async () => {
    db.failures.set(`query:users/${UID}/privacyZones`, new Error("away"));
    await expect(publish()).rejects.toThrow("away");
    expect(read(SPACE_POST)).toBeUndefined();
  });
});

describe("a zone added after a run was shared", () => {
  it("reaches a feed post whose run is not linked to it yet", async () => {
    seed(POST, runPost());
    seed(ZONE, FRIENDS);
    await zoneWritten(null, FRIENDS);
    expect(read(POST).routePreview.some(inside(FRIENDS))).toBe(false);
  });

  it("reaches a Space post", async () => {
    seed(SPACE_POST, {
      authorId: UID,
      body: "Long one done",
      activity: { type: "run", routePreview: ROUTE, routeEnds: "hidden" },
    });
    seed(ZONE, FRIENDS);
    await zoneWritten(null, FRIENDS);
    expect(read(SPACE_POST).activity.routePreview.some(inside(FRIENDS))).toBe(
      false
    );
  });

  it("puts nothing back when a zone is deleted", async () => {
    const points = ROUTE.map((p, i) => ({ ...p, timestamp: i * 1000 }));
    seed(`users/${UID}/runs/r1`, { sharedActivityId: "post-1", points });
    seed(POST, runPost());
    seed(ZONE, FRIENDS);
    await zoneWritten(null, FRIENDS);
    const cut = read(POST).routePreview;
    db.data.delete(ZONE);
    await zoneWritten(FRIENDS, null);
    expect(read(POST).routePreview).toEqual(cut);
  });

  it("cuts every zone there is, not only the one its event names", async () => {
    // Two added together: the first event reads the settings, then the
    // second zone lands before the first event writes.
    seed(POST, runPost());
    seed(ZONE, FRIENDS);
    const { runTransaction } = db;
    db.runTransaction = async (work) => {
      seed(`users/${UID}/privacyZones/work`, WORK);
      return runTransaction(work);
    };
    try {
      await zoneWritten(null, FRIENDS);
    } finally {
      db.runTransaction = runTransaction;
    }
    const { routePreview } = read(POST);
    expect(routePreview.some(inside(FRIENDS))).toBe(false);
    expect(routePreview.some(inside(WORK))).toBe(false);
    // The second event finds its work done.
    await zoneWritten(null, WORK, "work");
    expect(read(POST).routePreview).toEqual(routePreview);
  });

  it("leaves the run, a private post's words and other people's posts alone", async () => {
    const run = {
      sharedActivityId: "post-1",
      points: ROUTE.map((p, i) => ({ ...p, timestamp: i * 1000 })),
    };
    seed(`users/${UID}/runs/r1`, run);
    seed(POST, runPost({ caption: "Out and up" }));
    seed("activities/bobs", runPost({ authorId: "bob" }));
    seed("activities/lift", { authorId: UID, type: "workout", totalVolume: 1 });
    seed(ZONE, FRIENDS);
    await zoneWritten(null, FRIENDS);
    expect(read(`users/${UID}/runs/r1`)).toEqual(run);
    expect(read("activities/bobs").routePreview).toEqual(ROUTE);
    expect(read("activities/lift")).toEqual({
      authorId: UID,
      type: "workout",
      totalVolume: 1,
    });
    const { routePreview, routeMapOff, ...rest } = read(POST);
    const { routePreview: _was, ...before } = runPost({
      caption: "Out and up",
      createdAt: rest.createdAt,
    });
    expect(rest).toEqual(before);
    expect(routeMapOff).toBe(true);
    expect(routePreview.length).toBeLessThan(ROUTE.length);
  });

  describe("and the post has a map image", () => {
    /** Between two of the post's own points, a side street off the road
     *  they are on: nothing on the post says the run went there. */
    const DETOUR = { lat: ROUTE[9].lat + 0.002, lon: -0.094 };
    const side = { ...DETOUR, name: "Side street", radiusMeters: 150 };
    const trace = ROUTE.flatMap((p, i) =>
      i === 9 ? [p, { ...DETOUR }] : [p]
    ).map((p, i) => ({ ...p, timestamp: i * 1000 }));
    const mapped = () =>
      seed(POST, runPost({ routeMap: { light: "l", dark: "d" } }));
    beforeEach(keepMap);

    it("takes the image away when the run went there and the post's points do not show it", async () => {
      mapped();
      seed(`users/${UID}/runs/r1`, {
        sharedActivityId: "post-1",
        points: trace,
      });
      seed(ZONE, side);
      await zoneWritten(null, side);
      expect(read(POST).routePreview).toEqual(ROUTE);
      expect(read(POST)).not.toHaveProperty("routeMap");
      expect(read(POST).routeMapOff).toBe(true);
      expect(mapFiles()).toEqual([]);
    });

    it("keeps it when the run did not", async () => {
      mapped();
      seed(`users/${UID}/runs/r1`, {
        sharedActivityId: "post-1",
        points: ROUTE,
      });
      seed(ZONE, side);
      await zoneWritten(null, side);
      expect(read(POST)).toMatchObject({ routeMap: { light: "l", dark: "d" } });
      expect(mapFiles()).toHaveLength(2);
    });

    it("takes it away when the run cannot be found to ask", async () => {
      mapped();
      seed(ZONE, side);
      await zoneWritten(null, side);
      expect(read(POST)).not.toHaveProperty("routeMap");
      expect(mapFiles()).toEqual([]);
    });

    it("asks nothing about a zone in another town", async () => {
      mapped();
      seed(ZONE, { ...side, lat: 53 });
      await zoneWritten(null, { ...side, lat: 53 });
      expect(read(POST)).toMatchObject({ routeMap: { light: "l", dark: "d" } });
    });

    it("deletes the files on the retry when Storage was away", async () => {
      mapped();
      seed(ZONE, FRIENDS);
      bucket.hooks.beforeDeleteFiles = () => {
        throw new Error("away");
      };
      await expect(zoneWritten(null, FRIENDS)).rejects.toThrow("retried");
      expect(mapFiles()).toHaveLength(2);
      bucket.hooks.beforeDeleteFiles = undefined;
      await zoneWritten(null, FRIENDS);
      expect(mapFiles()).toEqual([]);
    });
  });
});

describe("route ends hidden again", () => {
  const SHOWN = { hideSharedRouteEnds: false };

  it("takes them off what was shared showing them, once", async () => {
    seed(POST, runPost({ routeEnds: "shown" }));
    seed("activities/hidden", runPost());
    seed(SPACE_POST, {
      authorId: UID,
      body: "Long one done",
      activity: { type: "run", routePreview: ROUTE, routeEnds: "shown" },
    });
    seed(`users/${UID}`, {});
    await profileWritten(SHOWN, {});
    const cut = { routePreview: ROUTE.slice(1, -1), routeEnds: "hidden" };
    expect(read(POST)).toMatchObject(cut);
    expect(read(SPACE_POST).activity).toEqual({ type: "run", ...cut });
    expect(read("activities/hidden").routePreview).toEqual(ROUTE);
    // Turned off, and on again: they are off already.
    await profileWritten({}, SHOWN);
    await profileWritten(SHOWN, { hideSharedRouteEnds: true });
    expect(read(POST)).toMatchObject(cut);
  });

  it("reads nothing for any other change to a profile", async () => {
    seed(POST, runPost({ routeEnds: "shown" }));
    await profileWritten({ displayName: "A" }, { displayName: "B" });
    await profileWritten(SHOWN, { ...SHOWN, displayName: "B" });
    await profileWritten({}, SHOWN);
    expect(deletion.shouldSystemWriteProceed).not.toHaveBeenCalled();
    expect(read(POST).routePreview).toEqual(ROUTE);
  });
});

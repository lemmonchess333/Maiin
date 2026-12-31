/**
 * What a moderator or the word filter took out of the app, and putting it
 * back (lib/moderationHold.js), through the callables, the triggers and the
 * hourly job against the in-memory database.
 *
 * The property held throughout: for 30 days a hide loses nothing that was
 * up, nobody but a moderator can read it meanwhile, and after that nothing
 * of it is left.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
process.env.GCLOUD_PROJECT ||= "demo-tropos";

const admin = require("../lib/adminSdk");
const rateLimiter = require("../rateLimiter");
const locks = require("../lib/accountDeletionLocks");
const hold = require("../lib/moderationHold");
const heldPosts = require("../lib/heldPosts");
const socialFanout = require("../lib/socialFanout");
const { SHARED_POSTS_PER_DAY } = require("../lib/sharedPosts");
const { cleanupSocial } = require("../lib/accountDeletionSocial");
const {
  fieldDelete,
  increment,
  memoryFirestore,
} = require("./helpers/memoryFirestore.cjs");
const {
  decideHiddenContent,
  listHiddenContent,
  listPendingReports,
  onActivityCreated,
  onCommentCreated,
  onReportAuthorityDeleted,
  onSpacePostWritten,
  resolveReport,
} = require("../index");

const DAY = 86_400_000;
const as = (uid) => ({ auth: { uid, token: { email_verified: true } } });
const MOD = as("mod");
const BUCKET = "adaptive-fitness-af8bb.firebasestorage.app";
const photoUrl = (path) =>
  `https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o/${encodeURIComponent(path)}?alt=media&token=t0ken`;
const FILE = "space-photos/writer/1.jpg";

const real = {
  isRateLimited: rateLimiter.isRateLimited,
  actorLock: locks.assertCallableActorNotDeleting,
  proceed: locks.shouldSystemWriteProceed,
  storage: Object.getOwnPropertyDescriptor(admin, "storage"),
};

let db;
/** The tokens each file opens with, or null when it opens for nobody. */
let files;

function use(seed) {
  db = memoryFirestore(structuredClone(seed));
  Object.defineProperty(admin, "firestore", {
    value: Object.assign(() => db, admin.firestore, {
      FieldValue: {
        serverTimestamp: () => "SERVER_TS",
        increment,
        delete: fieldDelete,
      },
    }),
    configurable: true,
    writable: true,
  });
}

beforeEach(() => {
  rateLimiter.isRateLimited = async () => false;
  locks.assertCallableActorNotDeleting = async () => {};
  locks.shouldSystemWriteProceed = async () => true;
  vi.stubEnv("ADMIN_UIDS", "mod");
  files = new Map([[FILE, "t0ken"]]);
  const file = (path) => {
    const missing = () => Object.assign(new Error("gone"), { code: 404 });
    return {
      setMetadata: async ({ metadata }) => {
        if (!files.has(path)) throw missing();
        files.set(path, metadata.firebaseStorageDownloadTokens);
      },
      delete: async () => {
        if (!files.delete(path)) throw missing();
      },
    };
  };
  // No feed post here has a picture (hiddenPostLinks.test.js has).
  const getFiles = async () => [[]];
  Object.defineProperty(admin, "storage", {
    value: () => ({ bucket: () => ({ name: BUCKET, file, getFiles }) }),
    configurable: true,
    writable: true,
  });
});
afterEach(() => {
  vi.useRealTimers();
  delete admin.firestore;
  delete admin.storage;
  if (real.storage) Object.defineProperty(admin, "storage", real.storage);
  rateLimiter.isRateLimited = real.isRateLimited;
  locks.assertCallableActorNotDeleting = real.actorLock;
  locks.shouldSystemWriteProceed = real.proceed;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const get = (path) => db.data.get(path);
const under = (prefix) =>
  [...db.data.keys()].filter((path) => path.startsWith(prefix)).sort();
/** The two rows a decision writes, and all that hiding something and putting
 *  it back sends (lib/decisionNotices.js). */
const THE_DECISION = ["reader report_outcome", "writer moderation_decision"];
/** Who has been told anything, and what kind of notice it was. */
const noticesTo = () =>
  under("notifications/").map(
    (path) => `${path.split("/")[1]} ${db.data.get(path).type}`
  );
const context = (params) => ({ params, timestamp: new Date().toISOString() });

const PEOPLE = {
  "users/writer": {},
  "users/poster": {},
  "users/fan": {},
  "users/writer/public/profile": { displayName: "Sam" },
};
const report = (id, targetType, targetId, more = {}) => ({
  [`reports/${id}`]: {
    reporterId: "reader",
    targetType,
    targetId,
    targetUid: "writer",
    category: "harassment",
    reason: "harassment",
    status: "pending",
    ...more,
  },
  [`reportAuthority/${id}`]: {
    version: 1,
    targetType,
    targetId,
    targetUid: "writer",
    reported: { photos: [] },
  },
});

const POST = "activities/a1";
const COMMENT = "comments/a1/items/c1";
const SPACE_POST = "spaces/runners/posts/p1";
const SPACE_COMMENT = `${SPACE_POST}/comments/c1`;

const hide = (reportId = "r1") =>
  resolveReport.run({ reportId, hideActivity: true }, MOD);
const decide = (decision, id = "r1", who = MOD) =>
  decideHiddenContent.run({ id, decision }, who);
const putBack = (id, who) => decide("put-back", id, who);
const listed = async () => (await listHiddenContent.run({}, MOD)).hidden;
const refusal = (message) => ({ code: "failed-precondition", message });

/** What the Space post trigger does with the last write, told of it as
 *  Firestore would. */
const spaceTrigger = (before, after) =>
  onSpacePostWritten.run(
    {
      before: {
        exists: !!before,
        data: () => before,
        ref: { ...db.doc(SPACE_POST), listCollections: () => [] },
      },
      after: {
        exists: !!after,
        data: () => after,
        ref: db.doc(SPACE_POST),
      },
    },
    context({ spaceId: "runners", postId: "p1" })
  );

/** The hourly job's step, and the trigger on each record it deletes. */
async function endCopies(now = Date.now()) {
  const records = under("reportAuthority/").map((path) => [path, get(path)]);
  await hold.sweepExpired({ firestore: db, now });
  await recordsGone(records);
}
async function recordsGone(records) {
  for (const [path, data] of records)
    if (!db.data.has(path))
      await onReportAuthorityDeleted.run(
        { data: () => data },
        context({ reportId: path.split("/")[1] })
      );
}

describe("a hidden feed post", () => {
  const seed = (post = {}) => ({
    ...PEOPLE,
    [POST]: {
      authorId: "writer",
      authorName: "Sam",
      visibility: "followers",
      type: "run",
      caption: "Easy ten",
      kudosCount: 3,
      commentCount: 1,
      ...post,
    },
    [COMMENT]: { authorId: "poster", text: "Nice" },
    [`feeds/writer/items/a1`]: { activityId: "a1", createdAt: 1 },
    ...report("r1", "activity", "a1"),
  });

  it("goes back to who could see it, with its likes and comments", async () => {
    use(seed());
    const before = structuredClone(get(POST));
    await hide();
    expect(get(POST)).toMatchObject({ visibility: "private", flagged: true });

    await expect(putBack()).resolves.toEqual({ ok: true });
    expect(get(POST)).toEqual(before);
    expect(get(COMMENT)).toEqual({ authorId: "poster", text: "Nice" });
    expect(get("reports/r1")).toMatchObject({
      hideUndoneBy: "mod",
      hideUndoneAt: "SERVER_TS",
    });
  });

  it("tells its author and whoever reported it, and is not moved up a feed it was in", async () => {
    const fanout = vi.spyOn(socialFanout, "fanoutActivityToFeeds");
    use(seed());
    await hide();
    await putBack();
    expect(noticesTo()).toEqual(THE_DECISION);
    expect(fanout).not.toHaveBeenCalled();
    expect(get("feeds/writer/items/a1").createdAt).toBe(1);
  });

  it("is listed until it is put back, as the post is now", async () => {
    use(seed());
    expect(await listed()).toEqual([]);
    await hide();
    const [row] = await listed();
    expect(row).toMatchObject({
      id: "r1",
      targetType: "activity",
      targetUid: "writer",
      by: "admin",
      refused: [],
      target: { caption: "Easy ten", authorName: "Sam" },
      needsLift: false,
    });
    expect(row.expiresAt - row.hiddenAt).toBe(30 * DAY);
    await putBack();
    expect(await listed()).toEqual([]);
  });

  it("is one row and one decision for two reports of it", async () => {
    use({ ...seed(), ...report("r2", "activity", "a1") });
    await hide("r1");
    await hide("r2");
    expect(await listed()).toHaveLength(1);
    await putBack("r2");
    // The audience is the one it had before either.
    expect(get(POST).visibility).toBe("followers");
    expect(await listed()).toEqual([]);
    await expect(putBack("r1")).resolves.toEqual({ ok: true });
    expect(get(POST).visibility).toBe("followers");
  });

  it("goes back though its author has shared a day's posts since", async () => {
    const posts = Object.fromEntries(
      Array.from({ length: SHARED_POSTS_PER_DAY }, (_, i) => [
        `p${i}`,
        Date.now(),
      ])
    );
    use({ ...seed(), "rateLimits/writer_sharedPosts": { posts } });
    await hide();
    await putBack();
    expect(get(POST).visibility).toBe("followers");
    // Counted, so widening it does not take it private again.
    expect(get("rateLimits/writer_sharedPosts").posts).toHaveProperty("a1");
  });

  it("stays private when it was private by then", async () => {
    use(seed({ visibility: "private" }));
    await hide();
    await putBack();
    expect(get(POST).visibility).toBe("private");
    expect(get(POST)).not.toHaveProperty("flagged");
  });

  it("cannot be put back once its author has deleted it", async () => {
    use(seed());
    await hide();
    db.data.delete(POST);
    expect(await listed()).toEqual([]);
    await expect(putBack()).rejects.toMatchObject(
      refusal(
        "This isn’t here any more. The person who wrote it may have deleted it."
      )
    );
  });
});

describe.each([
  {
    kind: "a comment on an activity",
    targetType: "comment",
    targetId: "a1:c1",
    path: COMMENT,
    parent: POST,
  },
  {
    kind: "a comment on a Space post",
    targetType: "space_post_comment",
    targetId: "runners:p1:c1",
    path: SPACE_COMMENT,
    parent: SPACE_POST,
  },
])("a hidden $kind", ({ targetType, targetId, path, parent }) => {
  const doc = {
    authorId: "writer",
    authorName: "Sam",
    text: "the words",
    createdAt: 5,
    reactions: { like: ["fan", "poster"] },
  };
  const seed = (more = {}) => ({
    ...PEOPLE,
    [parent]: { authorId: "poster", visibility: "public", commentCount: 2 },
    [path]: doc,
    ...report("r1", targetType, targetId),
    ...more,
  });

  it("comes back as it stood, once on the count, however often it is asked", async () => {
    use(seed());
    await hide();
    expect(get(path)).toBeUndefined();
    expect(get(parent).commentCount).toBe(1);

    await putBack();
    await putBack();
    expect(get(path)).toEqual(doc);
    expect(get(parent).commentCount).toBe(2);
    expect(noticesTo()).toEqual(THE_DECISION);
  });

  it("is listed with its words while it is hidden", async () => {
    use(seed());
    await hide();
    expect((await listed())[0]).toMatchObject({
      targetType,
      target: { text: "the words", authorName: "Sam" },
      photo: null,
    });
  });

  it("comes back under the writer's name and photo as they are now", async () => {
    use(seed({ [path]: { ...doc, authorPhotoURL: "https://old.invalid/a" } }));
    await hide();
    db.data.set("users/writer/public/profile", { displayName: "Sam K" });
    await putBack();
    expect(get(path).authorName).toBe("Sam K");
    expect(get(path)).not.toHaveProperty("authorPhotoURL");
  });

  it("brings back no reaction of an account deleted since", async () => {
    use(seed());
    await hide();
    db.data.delete("users/fan");
    await putBack();
    expect(get(path).reactions).toEqual({ like: ["poster"] });
  });

  it("has nowhere to go once its post is gone", async () => {
    use(seed());
    await hide();
    db.data.delete(parent);
    await expect(putBack()).rejects.toMatchObject(
      refusal("The post this comment was on isn’t up, so it can’t go back.")
    );
    expect(get(path)).toBeUndefined();
  });
});

it("a comment put back is not taken away by the filter again", async () => {
  const doc = { authorId: "writer", authorName: "Sam", text: "this sucks" };
  use({
    ...PEOPLE,
    [POST]: { authorId: "poster", visibility: "public", commentCount: 1 },
    [COMMENT]: doc,
    ...report("r1", "comment", "a1:c1"),
  });
  const created = () =>
    onCommentCreated.run(
      { data: () => doc, ref: db.doc(COMMENT) },
      context({ activityId: "a1", commentId: "c1" })
    );
  await hide();
  await putBack();
  await created();
  expect(get(COMMENT)).toBeDefined();
  expect(get(POST).commentCount).toBe(1);

  // The same words from someone no moderator has read still go.
  db.data.delete("reportAuthority/r1");
  await created();
  expect(get(COMMENT)).toBeUndefined();
});

describe("a hidden Space post", () => {
  const doc = {
    authorId: "writer",
    authorName: "Sam",
    title: "Long run",
    body: "the words",
    photoUrl: photoUrl(FILE),
    likeCount: 2,
    commentCount: 1,
    createdAt: 5,
  };
  const seed = (more = {}) => ({
    ...PEOPLE,
    [SPACE_POST]: doc,
    [`${SPACE_POST}/likes/fan`]: { createdAt: 6 },
    [`${SPACE_POST}/likes/poster`]: { createdAt: 7 },
    [SPACE_COMMENT]: { authorId: "poster", text: "Nice" },
    ...report("r1", "space_post", "runners:p1"),
    ...more,
  });
  /** Hidden, and the trigger told. */
  async function hidden(more) {
    use(seed(more));
    await hide();
    await spaceTrigger(doc, null);
  }

  it("comes back with its likes, its comments and its photo", async () => {
    await hidden();
    expect(get(SPACE_POST)).toBeUndefined();
    // Its photo's link opens nothing meanwhile.
    expect(files.get(FILE)).toBeNull();
    expect((await listed())[0]).toMatchObject({
      photo: "kept",
      target: { title: "Long run", body: "the words", spaceId: "runners" },
    });

    await putBack();
    await spaceTrigger(null, get(SPACE_POST));
    expect(get(SPACE_POST)).toEqual(doc);
    expect(under(`${SPACE_POST}/`)).toEqual([
      SPACE_COMMENT,
      `${SPACE_POST}/likes/fan`,
      `${SPACE_POST}/likes/poster`,
    ]);
    expect(files.get(FILE)).toBe("t0ken");
    expect(noticesTo()).toEqual(THE_DECISION);
  });

  it("keeps its photo open when it is put back before the trigger is told", async () => {
    use(seed());
    await hide();
    await putBack();
    await spaceTrigger(doc, null);
    expect(files.get(FILE)).toBe("t0ken");
    expect(under(`${SPACE_POST}/`)).toHaveLength(3);
  });

  it("opens the photo again when it is put back while it was closing", async () => {
    use(seed());
    await hide();
    const bucket = admin.storage().bucket();
    admin.storage = () => ({
      bucket: () => ({
        ...bucket,
        file: (path) => ({
          ...bucket.file(path),
          setMetadata: async (value) => {
            if (!get(SPACE_POST)) await putBack();
            await bucket.file(path).setMetadata(value);
          },
        }),
      }),
    });
    await spaceTrigger(doc, null);
    expect(files.get(FILE)).toBe("t0ken");
  });

  it("counts the likes and comments left, not the ones it had", async () => {
    await hidden();
    db.data.delete(`${SPACE_POST}/likes/fan`);
    await putBack();
    expect(get(SPACE_POST)).toMatchObject({ likeCount: 1, commentCount: 1 });
  });

  it("comes back with its route cut by the writer's zones as they are now", async () => {
    const routePreview = Array.from({ length: 10 }, (_, i) => ({
      lat: 51.5 + i / 100,
      lon: -0.12,
    }));
    const run = { ...doc, activity: { type: "run", routePreview } };
    use(seed({ [SPACE_POST]: run }));
    await hide();
    db.data.set("users/writer/privacyZones/home", {
      lat: 51.5,
      lon: -0.12,
      radiusMeters: 500,
    });
    await putBack();
    const kept = get(SPACE_POST).activity.routePreview;
    expect(kept.length).toBeLessThan(routePreview.length);
    expect(kept).not.toContainEqual(routePreview[0]);
  });

  // One reported for child safety is kept instead: keptReports.test.js.
  it("reported as an intimate image, loses its photo at once and for good", async () => {
    await hidden(
      report("r1", "space_post", "runners:p1", {
        subReason: "Intimate image shared without consent",
      })
    );
    expect(files.has(FILE)).toBe(false);
    expect((await listed())[0].photo).toBe("deleted");
    await putBack();
    await spaceTrigger(null, get(SPACE_POST));
    expect(get(SPACE_POST)).not.toHaveProperty("photoUrl");
    expect(get(SPACE_POST).body).toBe("the words");
  });

  it("leaves nothing once it can no longer be put back", async () => {
    await hidden();
    await endCopies(Date.now() + 30 * DAY - 60_000);
    expect(under("spaces/")).toHaveLength(3);
    await endCopies(Date.now() + 30 * DAY + 1);
    expect(under("spaces/")).toEqual([]);
    expect(under("reportAuthority/")).toEqual([]);
    expect(files.has(FILE)).toBe(false);
    // The report that says what was decided stays, without a word of it.
    expect(get("reports/r1").status).toBe("resolved");
  });

  it("leaves everything when it was put back before then", async () => {
    await hidden();
    await putBack();
    await spaceTrigger(null, get(SPACE_POST));
    await endCopies(Date.now() + 31 * DAY);
    expect(get(SPACE_POST)).toEqual(doc);
    expect(under(`${SPACE_POST}/`)).toHaveLength(3);
    expect(files.get(FILE)).toBe("t0ken");
  });

  it("goes altogether when its writer deletes their account", async () => {
    await hidden();
    const records = under("reportAuthority/").map((p) => [p, get(p)]);
    await cleanupSocial({
      firestore: db,
      uid: "writer",
      now: Date.now(),
      checkpoint: async () => {},
    });
    await recordsGone(records);
    expect(under("spaces/")).toEqual([]);
    expect(files.has(FILE)).toBe(false);
    expect(JSON.stringify([...db.data])).not.toContain("the words");
    await expect(putBack()).rejects.toMatchObject({
      code: "failed-precondition",
    });
  });

  it("deleted by its writer, is gone at once as ever", async () => {
    use(seed());
    db.data.delete(SPACE_POST);
    await spaceTrigger(doc, null);
    expect(under("spaces/")).toEqual([]);
    expect(files.has(FILE)).toBe(false);
  });

  it("signed by the Tropos Team keeps that name", async () => {
    use(
      seed({
        [SPACE_POST]: { ...doc, official: true, authorName: "Tropos Team" },
      })
    );
    await hide();
    await putBack();
    expect(get(SPACE_POST).authorName).toBe("Tropos Team");
  });
});

describe("a hidden segment", () => {
  const seed = {
    ...PEOPLE,
    "segments/hill": { name: "the words", lengthMeters: 800 },
    "segmentOwners/hill": { uid: "writer" },
    "segments/hill/board/fan": { uid: "fan", elapsedSeconds: 240 },
    "users/fan/segmentEfforts/r9_hill_1": { uid: "fan", segmentId: "hill" },
    ...report("r1", "segment", "hill"),
  };
  const PLACES = Object.keys(seed).filter((path) => path.includes("hill"));
  const left = () => PLACES.filter((path) => db.data.has(path));

  it("comes back with everyone's times", async () => {
    use(seed);
    await hide();
    expect(get("segments/hill")).toBeUndefined();
    await putBack();
    expect(left()).toEqual(PLACES);
    expect(get("segments/hill")).toEqual(seed["segments/hill"]);
  });

  it("goes with everyone's times once it can no longer be put back", async () => {
    use(seed);
    await hide();
    await endCopies(Date.now() + 31 * DAY);
    expect(left()).toEqual([]);
  });

  it("stays gone when its maker deleted it meanwhile", async () => {
    use(seed);
    await hide();
    db.data.delete("segmentOwners/hill");
    await expect(putBack()).rejects.toMatchObject({
      code: "failed-precondition",
    });
  });
});

describe("a post the word filter holds", () => {
  const post = (more) => ({
    authorId: "writer",
    authorName: "Sam",
    type: "run",
    caption: "this sucks",
    visibility: "public",
    createdAt: 1,
    ...more,
  });
  /** Written and filtered: held private first, as the app does, or not. */
  async function filtered(data) {
    use({ ...PEOPLE, [POST]: data });
    await onActivityCreated.run(
      { data: () => data, ref: db.doc(POST) },
      context({ activityId: "a1" })
    );
    return hold.filterRecordId("activity", "a1");
  }
  const WAYS = [
    [
      "held private while it was read",
      post({ visibility: "private", requestedVisibility: "public" }),
    ],
    ["written straight to everyone", post()],
  ];

  it.each(WAYS)("is on the page, %s", async (_way, data) => {
    const id = await filtered(data);
    expect(get(POST)).toMatchObject({ flagged: true, visibility: "private" });
    expect(await listed()).toEqual([
      expect.objectContaining({
        id,
        by: "filter",
        refused: ["this sucks"],
        target: expect.objectContaining({ caption: "this sucks" }),
      }),
    ]);
    // It is not a report anyone filed.
    const { reports, waiting } = await listPendingReports.run({}, MOD);
    expect([reports, waiting]).toEqual([[], 0]);
  });

  it.each(WAYS)("goes out once when it is put back, %s", async (_way, data) => {
    const fanout = vi
      .spyOn(socialFanout, "fanoutActivityToFeeds")
      .mockImplementation(async ({ authorId, activityId }) => {
        await db.doc(`feeds/${authorId}/items/${activityId}`).set({});
        return { fanned: 1 };
      });
    const id = await filtered(data);
    expect(fanout).not.toHaveBeenCalled();

    await putBack(id);
    await putBack(id);
    expect(get(POST)).toMatchObject({ visibility: "public" });
    for (const field of ["flagged", "autoFlagged", "flaggedField"])
      expect(get(POST)).not.toHaveProperty(field);
    expect(heldPosts.isShown(get(POST))).toBe(true);
    expect(fanout).toHaveBeenCalledTimes(1);
    expect(under("notifications/")).toEqual([]);
    expect(get(`reports/${id}`)).toMatchObject({
      status: "resolved",
      resolvedBy: "mod",
    });
  });

  it("kept hidden, is a moderator's decision, to be put back for 30 days", async () => {
    vi.useFakeTimers({ now: 1_800_000_000_000, toFake: ["Date"] });
    const id = await filtered(WAYS[0][1]);
    vi.setSystemTime(1_800_000_000_000 + 10 * DAY);
    await decide("keep-hidden", id);
    const [row] = await listed();
    expect(row).toMatchObject({ id, by: "admin" });
    expect(row.expiresAt).toBe(Date.now() + 30 * DAY);

    // The same tap twice, a day on, does not start the 30 days again.
    vi.setSystemTime(Date.now() + DAY);
    await decide("keep-hidden", id);
    expect((await listed())[0].expiresAt).toBe(row.expiresAt);

    await putBack(id);
    expect(get(POST).visibility).toBe("public");
    await expect(decide("keep-hidden", id)).rejects.toMatchObject(
      refusal("This has already been put back.")
    );
  });

  it("of a restricted account waits for the restriction to be lifted", async () => {
    const id = await filtered(WAYS[0][1]);
    db.data.set("globalRestrictedUids/writer", {});
    expect((await listed())[0].needsLift).toBe(true);
    await expect(putBack(id)).rejects.toMatchObject(
      refusal(
        "This account is restricted, so nothing new of theirs goes up. Lift the restriction first."
      )
    );
    expect(get(POST).visibility).toBe("private");
    db.data.delete("globalRestrictedUids/writer");
    await expect(putBack(id)).resolves.toEqual({ ok: true });
  });

  it("only for its size is not listed: no reading of it would let it out", async () => {
    await filtered(post({ exercises: [{ summary: "x".repeat(70_000) }] }));
    expect(get(POST).flaggedField).toBe("size");
    expect(await listed()).toEqual([]);
    expect(under("report")).toEqual([]);
  });

  it("leaves no record after 30 days, and the post with its author", async () => {
    const id = await filtered(WAYS[0][1]);
    await endCopies(Date.now() + 31 * DAY);
    expect(under("report")).toEqual([]);
    expect(get(POST)).toMatchObject({ flagged: true, visibility: "private" });
    await expect(putBack(id)).rejects.toMatchObject({
      code: "failed-precondition",
    });
  });

  it("in a Space, is held whole, comes back, and is not taken again", async () => {
    const data = { authorId: "writer", authorName: "Sam", body: "this sucks" };
    use({ ...PEOPLE, [SPACE_POST]: data });
    await spaceTrigger(null, data);
    await spaceTrigger(data, null);
    expect(get(SPACE_POST)).toBeUndefined();

    const id = hold.filterRecordId("space_post", "runners:p1");
    expect((await listed())[0]).toMatchObject({
      id,
      by: "filter",
      refused: ["this sucks"],
      target: { body: "this sucks" },
    });
    await putBack(id);
    await spaceTrigger(null, get(SPACE_POST));
    expect(get(SPACE_POST)).toMatchObject({ body: "this sucks" });
  });
});

describe("what can no longer be put back", () => {
  const seed = {
    ...PEOPLE,
    [POST]: { authorId: "poster", visibility: "public", commentCount: 1 },
    [COMMENT]: { authorId: "writer", authorName: "Sam", text: "the words" },
    ...report("r1", "comment", "a1:c1"),
  };

  it("is anything hidden more than 30 days ago, swept or not", async () => {
    vi.useFakeTimers({ now: 1_800_000_000_000, toFake: ["Date"] });
    use(seed);
    await hide();
    vi.setSystemTime(1_800_000_000_000 + 30 * DAY - 1);
    expect(await listed()).toHaveLength(1);
    vi.setSystemTime(1_800_000_000_000 + 30 * DAY);
    expect(await listed()).toEqual([]);
    await expect(putBack()).rejects.toMatchObject(
      refusal("This was hidden more than 30 days ago, so it can’t be put back.")
    );
    expect(get(COMMENT)).toBeUndefined();
  });

  it.each([
    ["is deleted", () => db.data.delete("users/writer")],
    [
      "is being deleted",
      () =>
        db.data.set("accountDeletionRequests/writer", { status: "running" }),
    ],
  ])("is what an account wrote that %s", async (_how, change) => {
    use(seed);
    await hide();
    change();
    await expect(putBack()).rejects.toMatchObject(
      refusal("The account that wrote this has been deleted.")
    );
    expect(get(COMMENT)).toBeUndefined();
  });

  it("is not what a restricted account had up before", async () => {
    use(seed);
    await resolveReport.run(
      { reportId: "r1", hideActivity: true, restrictUser: true },
      MOD
    );
    await putBack();
    expect(get(COMMENT)).toBeDefined();
    // Putting the comment back lifts nothing.
    expect(db.data.has("globalRestrictedUids/writer")).toBe(true);
  });

  it("is a report nobody hid anything for, or that is not there", async () => {
    use(seed);
    await resolveReport.run({ reportId: "r1", restrictUser: true }, MOD);
    expect(await listed()).toEqual([]);
    for (const id of ["r1", "nope"])
      await expect(putBack(id)).rejects.toMatchObject({
        code: "failed-precondition",
      });
  });
});

describe("who may ask", () => {
  it.each([
    ["listHiddenContent", listHiddenContent, {}],
    [
      "decideHiddenContent",
      decideHiddenContent,
      { id: "r1", decision: "put-back" },
    ],
  ])("%s answers a moderator alone", async (_name, callable, data) => {
    use({
      ...PEOPLE,
      [POST]: { authorId: "writer", visibility: "public" },
      ...report("r1", "activity", "a1"),
    });
    await hide();
    const before = structuredClone([...db.data]);
    await expect(callable.run(data, {})).rejects.toMatchObject({
      code: "unauthenticated",
    });
    for (const uid of ["writer", "reader"])
      await expect(callable.run(data, as(uid))).rejects.toMatchObject({
        code: "permission-denied",
      });
    expect([...db.data]).toEqual(before);
  });

  it("refuses a request that names no decision", async () => {
    use(PEOPLE);
    for (const data of [
      null,
      {},
      { id: "r1" },
      { id: "a/b", decision: "put-back" },
      { id: "r1", decision: "delete" },
    ])
      await expect(decideHiddenContent.run(data, MOD)).rejects.toMatchObject({
        code: "invalid-argument",
      });
  });
});

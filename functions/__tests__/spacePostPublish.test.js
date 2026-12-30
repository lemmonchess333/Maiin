/**
 * A Community Space post, read before it is written
 * (lib/spacePostPublish.js, wired as publishSpacePostCallable).
 *
 * What the call takes is held to what firestore.rules takes of a post made
 * directly, so the two ways in admit the same posts while both are open.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
process.env.GCLOUD_PROJECT ||= "tropos-unit-test";
const { memoryFirestore } = require("./helpers/memoryFirestore.cjs");
const {
  BODY_MAX,
  OBJECTIONABLE_POST,
  SNAPSHOT_KEYS,
  SNAPSHOT_NUMBERS,
  TITLE_MAX,
  normaliseSpacePost,
  publishSpacePost,
} = require("../lib/spacePostPublish");
const rateLimiter = require("../rateLimiter");
const { RESTRICTED_REASON } = require("../lib/restriction");

const UID = "poster-uid";
const SPACE = "runners";
const REF = `spaces/${SPACE}/posts/p1`;
const OWN_PHOTO = `https://firebasestorage.googleapis.com/v0/b/adaptive-fitness-af8bb.firebasestorage.app/o/space-photos%2F${UID}%2F1.jpg?alt=media&token=t`;
const REQUEST = { spaceId: SPACE, postId: "p1", body: "20 km, easy." };
const RUN = {
  type: "run",
  distance: 10000,
  duration: 3521,
  avgPace: 352,
  elevationGain: 40,
  routePreview: [
    { lat: 51.5, lon: -0.12 },
    { lat: 51.6, lon: -0.12, breakBefore: true },
  ],
  routeEnds: "hidden",
};

const normalise = (fields = {}) =>
  normaliseSpacePost(
    { ...REQUEST, ...fields },
    { uid: UID, spaceIds: [SPACE] }
  );

function space(extra = {}) {
  return memoryFirestore({
    [`spaces/${SPACE}/members/${UID}`]: { uid: UID },
    [`users/${UID}/public/profile`]: { displayName: "Sam", photoURL: null },
    ...extra,
  });
}

function publish(db, fields = {}) {
  return publishSpacePost({
    firestore: db,
    uid: UID,
    ...normalise(fields),
    serverTimestamp: () => "now",
  });
}

describe("normaliseSpacePost", () => {
  it("takes a post with words, a title, a session and a photo", () => {
    expect(
      normalise({ title: " Long run ", activity: RUN, photoUrl: OWN_PHOTO })
        .post
    ).toEqual({
      title: "Long run",
      body: "20 km, easy.",
      activity: RUN,
      photoUrl: OWN_PHOTO,
    });
  });

  it.each([
    ["the body", { body: "sh1t weather" }],
    ["the body across a line", { body: "f\nu\nc\nk this" }],
    ["the title", { title: "fuck! hills" }],
    ["a muscle group", { activity: { ...RUN, muscleGroups: ["shit"] } }],
  ])("refuses objectionable words in %s, with the app's sentence", (_l, f) => {
    expect(() => normalise(f)).toThrow(
      expect.objectContaining({
        code: "failed-precondition",
        message: OBJECTIONABLE_POST,
      })
    );
  });

  it.each([
    ["no words", { body: "   " }],
    ["words too long", { body: "a".repeat(BODY_MAX + 1) }],
    ["a title too long", { title: "a".repeat(TITLE_MAX + 1) }],
    ["a body that is not text", { body: ["hi"] }],
    ["an unknown Space", { spaceId: "nowhere" }],
    ["an id that is a path", { postId: "p1/likes/x" }],
    ["someone else's photo", { photoUrl: OWN_PHOTO.replace(UID, "bob") }],
    ["another site's photo", { photoUrl: "https://example.com/x.jpg" }],
    ["a session with a key of its own", { activity: { ...RUN, note: "hi" } }],
    ["a session of no kind", { activity: { distance: 5 } }],
    ["a distance past the limit", { activity: { ...RUN, distance: 5e6 } }],
    [
      "a distance that is not a number",
      { activity: { ...RUN, distance: "5" } },
    ],
    [
      "a route through nowhere",
      { activity: { ...RUN, routePreview: [{ lat: 91, lon: 1 }] } },
    ],
    [
      "words for a place in a route",
      { activity: { ...RUN, routePreview: [{ lat: "hello", lon: 1 }] } },
    ],
    [
      "a word for its route's ends that says neither",
      { activity: { ...RUN, routeEnds: "maybe" } },
    ],
    [
      "route ends without a route",
      { activity: { type: "run", routeEnds: "hidden" } },
    ],
    ["a run marked as a circuit", { activity: { ...RUN, circuit: true } }],
  ])("refuses %s", (_label, fields) => {
    expect(() => normalise(fields)).toThrow(
      expect.objectContaining({ code: "invalid-argument" })
    );
  });

  it("drops what the author may not set for themselves", () => {
    const { post } = normalise({
      official: true,
      pinned: true,
      likeCount: 900,
      authorName: "Tropos Team",
      authorId: "bob",
    });
    expect(post).toEqual({ body: "20 km, easy." });
  });

  it("keeps a route's places and nothing else sent with them", () => {
    const { post } = normalise({
      activity: {
        ...RUN,
        routePreview: [
          { lat: 1, lon: 2, timestamp: 1_760_000_000_000, accuracy: 4 },
          { lat: 1.1, lon: 2, breakBefore: true, n: "hello" },
        ],
      },
    });
    expect(post.activity.routePreview).toEqual([
      { lat: 1, lon: 2 },
      { lat: 1.1, lon: 2, breakBefore: true },
    ]);
  });

  it("takes the session keys and ranges firestore.rules takes", () => {
    const rules = readFileSync(
      fileURLToPath(new URL("../../firestore.rules", import.meta.url)),
      "utf8"
    );
    const posts = rules.slice(rules.indexOf("match /posts/{postId}"));
    const [, keys] = posts.match(/activity\.keys\(\)\.hasOnly\(\[([^\]]*)\]\)/);
    // Only the call takes `routeEnds`: a build that posts directly has no
    // such field to send.
    expect([...keys.matchAll(/'([^']+)'/g)].map((m) => m[1])).toEqual(
      SNAPSHOT_KEYS.filter((key) => key !== "routeEnds")
    );
    const ranges = Object.fromEntries(
      [...posts.matchAll(/spaceSnapshotNumber\('(\w+)', (\d+)\)/g)].map((m) => [
        m[1],
        Number(m[2]),
      ])
    );
    expect(ranges).toEqual({ ...SNAPSHOT_NUMBERS });
    expect(posts).toContain(`body.size() <= ${BODY_MAX}`);
    expect(posts).toContain(`title.size() <= ${TITLE_MAX}`);
  });
});

describe("publishSpacePost", () => {
  it("writes the post under the author's public name", async () => {
    const db = space();
    expect(await publish(db, { activity: RUN })).toEqual({
      postId: "p1",
      repeated: false,
    });
    expect(db.data.get(REF)).toEqual({
      authorId: UID,
      authorName: "Sam",
      body: "20 km, easy.",
      activity: RUN,
      likeCount: 0,
      commentCount: 0,
      createdAt: "now",
    });
  });

  it("posts once however often it is sent, and leaves its counts alone", async () => {
    const db = space();
    await publish(db);
    db.data.get(REF).likeCount = 3;
    expect(await publish(db)).toEqual({ postId: "p1", repeated: true });
    expect(db.data.get(REF).likeCount).toBe(3);
    expect(db.operations.filter(([, path]) => path === REF)).toHaveLength(1);
  });

  it("never writes over someone else's post", async () => {
    const db = space({ [REF]: { authorId: "bob", body: "Mine" } });
    await expect(publish(db)).rejects.toMatchObject({
      code: "invalid-argument",
    });
    expect(db.data.get(REF).body).toBe("Mine");
  });

  it("shows no name the filter refuses", async () => {
    const db = space({
      [`users/${UID}/public/profile`]: { displayName: "shit head" },
    });
    await publish(db);
    expect(db.data.get(REF).authorName).toBe("Athlete");
  });

  it.each([
    [
      "someone outside the Space",
      { [`spaces/${SPACE}/members/${UID}`]: undefined },
      "failed-precondition",
    ],
    [
      "a restricted account",
      { [`globalRestrictedUids/${UID}`]: { reason: "abuse" } },
      "restricted",
    ],
    [
      "an account being deleted",
      { [`accountDeletionRequests/${UID}`]: { status: "running" } },
      "failed-precondition",
    ],
  ])("refuses %s", async (_label, extra, code) => {
    const db = space(extra);
    for (const [path, value] of Object.entries(extra))
      if (value === undefined) db.data.delete(path);
    await expect(publish(db)).rejects.toMatchObject({ code });
    expect(db.data.has(REF)).toBe(false);
  });
});

describe("publishSpacePostCallable", () => {
  const { publishSpacePostCallable } = require("../index");
  const locks = require("../lib/accountDeletionLocks");
  const adminDb = require("../lib/adminSdk").firestore();
  const VERIFIED = { auth: { uid: UID, token: { email_verified: true } } };
  let db;

  beforeEach(() => {
    db = space();
    vi.spyOn(adminDb, "collection").mockImplementation(db.collection);
    vi.spyOn(adminDb, "doc").mockImplementation(db.doc);
    vi.spyOn(adminDb, "runTransaction").mockImplementation(db.runTransaction);
    vi.spyOn(locks, "assertCallableActorNotDeleting").mockResolvedValue();
    vi.spyOn(rateLimiter, "isRateLimited").mockResolvedValue(false);
  });
  afterEach(() => vi.restoreAllMocks());

  it("posts for a member with a verified email", async () => {
    await expect(
      publishSpacePostCallable.run(REQUEST, VERIFIED)
    ).resolves.toEqual({ postId: "p1", repeated: false });
    expect(db.data.get(REF).body).toBe("20 km, easy.");
  });

  it.each([
    ["nobody signed in", {}, "unauthenticated"],
    [
      "an unverified email",
      { auth: { uid: UID, token: { email_verified: false } } },
      "failed-precondition",
    ],
  ])("refuses %s before reading anything", async (_label, context, code) => {
    await expect(
      publishSpacePostCallable.run(REQUEST, context)
    ).rejects.toMatchObject({ code });
    expect(adminDb.runTransaction).not.toHaveBeenCalled();
    expect(locks.assertCallableActorNotDeleting).not.toHaveBeenCalled();
  });

  it("refuses objectionable words before anything is stored", async () => {
    await expect(
      publishSpacePostCallable.run({ ...REQUEST, body: "shit run" }, VERIFIED)
    ).rejects.toMatchObject({
      code: "failed-precondition",
      message: OBJECTIONABLE_POST,
    });
    expect(db.operations).toEqual([]);
  });

  it("tells a restricted account so, with the reason the app reads", async () => {
    db.data.set(`globalRestrictedUids/${UID}`, { reason: "abuse" });
    await expect(
      publishSpacePostCallable.run(REQUEST, VERIFIED)
    ).rejects.toMatchObject({
      code: "permission-denied",
      details: { reason: RESTRICTED_REASON },
    });
  });

  it("says a slow sentence, not the server's, when the write fails", async () => {
    db.failures.set(`create:${REF}`, new Error("13 INTERNAL: grpc"));
    await expect(
      publishSpacePostCallable.run(REQUEST, VERIFIED)
    ).rejects.toMatchObject({
      code: "internal",
      message: "Couldn’t post. Try again.",
    });
    db.failures.clear();
    // The same request again, once the server answers.
    await expect(
      publishSpacePostCallable.run(REQUEST, VERIFIED)
    ).resolves.toMatchObject({ postId: "p1" });
  });
});

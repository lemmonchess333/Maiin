/**
 * A post's photos and maps, handed only to someone who may see the post
 * (lib/activityMedia.js, wired as readActivityMedia and
 * readReportedActivityMedia).
 */
import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { memoryFirestore } = require("./helpers/memoryFirestore.cjs");
const { memoryBucket } = require("./helpers/memoryBucket.cjs");
const {
  MEDIA_LIMITS,
  mediaAddress,
  readActivityMedia,
  readReportedMedia,
} = require("../lib/activityMedia");

const BUCKET = "adaptive-fitness-af8bb.firebasestorage.app";
const JPEG = Buffer.from([255, 216, 255, 224, 1, 2, 255, 217]);
const ID = "photo_001";
const PHOTO = `post-photos/author/post/${ID}.jpg`;
const MAP = "route-maps/author/post/light.jpg";
const POST = "activities/post";
const SHOWN = { base64: JPEG.toString("base64"), contentType: "image/jpeg" };

function world({ visibility = "public", post = {}, docs = {} } = {}) {
  const db = memoryFirestore({
    [POST]: {
      authorId: "author",
      visibility,
      photos: [{ id: ID, url: mediaAddress(BUCKET, PHOTO), w: 4, h: 3 }],
      routePreview: [
        { lat: 1, lon: 1 },
        { lat: 1, lon: 2 },
      ],
      routeMap: { light: mediaAddress(BUCKET, MAP) },
      ...post,
    },
    "users/author": {},
    "users/viewer": {},
    "users/mod": {},
    ...docs,
  });
  const bucket = memoryBucket(BUCKET, {
    [PHOTO]: { bytes: JPEG },
    [MAP]: { bytes: JPEG },
  });
  const read = (uid = "viewer", request = {}) =>
    readActivityMedia({
      firestore: db,
      bucket,
      uid,
      data: { activityId: "post", kind: "photo", id: ID, ...request },
    });
  return { db, bucket, read };
}

const refused = async (call, { bucket }) => {
  await expect(call).rejects.toMatchObject({ code: "permission-denied" });
  expect(bucket.events).toEqual([]);
};

describe("who is shown a post's photo", () => {
  it("answers with the bytes, and with no link", async () => {
    const { read } = world();
    expect(await read()).toEqual(SHOWN);
    expect(await read("viewer", { kind: "map", id: "light" })).toEqual(SHOWN);
  });

  it("shows a private post's to its author alone", async () => {
    const w = world({ visibility: "private" });
    await refused(w.read(), w);
    expect(await w.read("author")).toEqual(SHOWN);
  });

  it("shows a followers-only post's to a follower, until they are not one", async () => {
    const w = world({
      visibility: "followers",
      docs: { "followRequests/author/users/viewer": {} },
    });
    await refused(w.read(), w);
    w.db.data.set("followers/author/users/viewer", {});
    expect(await w.read()).toEqual(SHOWN);
    w.db.data.delete("followers/author/users/viewer");
    w.bucket.events.length = 0;
    await refused(w.read(), w);
  });

  for (const edge of [
    "blocks/author/users/viewer",
    "blocks/viewer/users/author",
  ])
    it(`refuses across ${edge}, a public post's too`, async () => {
      const w = world({ docs: { [edge]: {} } });
      await refused(w.read(), w);
    });

  it("refuses a flagged post's, and shows its author", async () => {
    const w = world({ post: { flagged: true } });
    await refused(w.read(), w);
    expect(await w.read("author")).toEqual(SHOWN);
  });

  it("refuses an audience it does not know", async () => {
    const w = world({ visibility: "everyone" });
    await refused(w.read(), w);
  });

  for (const uid of ["author", "viewer"]) {
    it(`refuses while the ${uid}'s account is being deleted, and after`, async () => {
      for (const record of ["accountDeletionRequests", "deletedAccounts"]) {
        const w = world({
          docs: { [`${record}/${uid}`]: { status: "running" } },
        });
        await refused(w.read(), w);
      }
      const gone = world();
      gone.db.data.delete(`users/${uid}`);
      await refused(gone.read(), gone);
    });
  }
});

describe("which file it is", () => {
  it("reads an older post's download link as the file's name", async () => {
    const w = world({
      post: {
        photos: [
          {
            id: ID,
            url: `${mediaAddress(BUCKET, PHOTO)}?alt=media&token=old`,
          },
        ],
      },
    });
    expect(await w.read()).toEqual(SHOWN);
  });

  it("refuses a file the post does not name, or names as another post's", async () => {
    for (const photos of [
      [],
      undefined,
      [{ id: "photo_002", url: mediaAddress(BUCKET, PHOTO) }],
      [
        {
          id: ID,
          url: mediaAddress(BUCKET, PHOTO.replace("/post/", "/other/")),
        },
      ],
      [{ id: ID, url: `${mediaAddress(BUCKET, PHOTO)}.png` }],
      [{ id: ID, url: `https://example.com/${PHOTO}` }],
    ]) {
      const w = world({ post: { photos } });
      await refused(w.read(), w);
    }
  });

  it("refuses a map the post does not name, or of a route it does not share", async () => {
    for (const post of [
      { routeMap: { dark: mediaAddress(BUCKET, MAP) } },
      { routeMap: undefined },
      { routePreview: [] },
      { routePreview: undefined },
    ]) {
      const w = world({ post });
      await refused(w.read("viewer", { kind: "map", id: "light" }), w);
    }
  });

  it("answers a missing post, a missing file and a hidden one alike", async () => {
    const none = world();
    none.db.data.delete(POST);
    const gone = world();
    gone.bucket.files.clear();
    const hidden = world({ visibility: "private" });
    const [a, b, c] = await Promise.all(
      [none, gone, hidden].map((w) => w.read().catch((err) => err))
    );
    expect([b.code, b.message]).toEqual([a.code, a.message]);
    expect([c.code, c.message]).toEqual([a.code, a.message]);
  });

  it("refuses an id that could name another folder", async () => {
    const w = world();
    for (const request of [
      { activityId: "a/b" },
      { activityId: ".." },
      { activityId: "" },
      { activityId: "x".repeat(300) },
      { id: "../photo_001" },
      { id: "short" },
      { kind: "avatar" },
      { kind: "map", id: "photo_001" },
    ])
      await expect(w.read("viewer", request)).rejects.toMatchObject({
        code: "invalid-argument",
      });
    expect(w.bucket.events).toEqual([]);
  });

  it("refuses a file that is not a JPEG, or is at its limit", async () => {
    const png = world();
    png.bucket.files.get(PHOTO).contentType = "image/png";
    await refused(png.read(), png);
    const big = world();
    big.bucket.files.get(PHOTO).bytes = Buffer.alloc(MEDIA_LIMITS.photo);
    await refused(big.read(), big);
  });
});

describe("a change while the file is being read", () => {
  for (const [what, change] of [
    [
      "the post made private",
      (db) => (db.data.get(POST).visibility = "private"),
    ],
    ["the photo taken off", (db) => (db.data.get(POST).photos = [])],
    ["the post deleted", (db) => db.data.delete(POST)],
    ["a block", (db) => db.data.set("blocks/author/users/viewer", {})],
    [
      "the author's deletion",
      (db) =>
        db.data.set("accountDeletionRequests/author", { status: "running" }),
    ],
  ])
    it(`sends nothing after ${what}`, async () => {
      const w = world();
      w.bucket.hooks.afterDownload = () => change(w.db);
      await expect(w.read()).rejects.toMatchObject({
        code: "permission-denied",
      });
    });

  it("says to try again when Storage fails, and names no cause", async () => {
    const w = world();
    w.bucket.hooks.afterDownload = () => {
      throw new Error("socket hang up at 10.0.0.1");
    };
    await expect(w.read()).rejects.toMatchObject({
      code: "unavailable",
      message: "Couldn't do that with this photo. Try again.",
    });
  });
});

describe("a moderator's read", () => {
  const REPORTED = {
    "reports/r1": { status: "pending", targetId: "someone-elses-post" },
    "reportAuthority/r1": {
      version: 1,
      targetType: "activity",
      targetId: "post",
    },
  };
  function queue({ docs = REPORTED, moderators = ["mod"], ...rest } = {}) {
    const w = world({ visibility: "private", docs, ...rest });
    const read = (uid = "mod", data = {}) =>
      readReportedMedia({
        firestore: w.db,
        bucket: w.bucket,
        uid,
        data: { reportId: "r1", id: ID, ...data },
        assertModerator: async (_firestore, who) => {
          if (!moderators.includes(who))
            throw Object.assign(new Error("no"), { code: "permission-denied" });
        },
      });
    return { ...w, moderators, read };
  }

  it("shows a reported private post's photo, whoever has blocked whom", async () => {
    const w = queue();
    w.db.data.set("blocks/author/users/mod", {});
    expect(await w.read()).toEqual(SHOWN);
  });

  it("refuses anyone else, and a moderator with no such report", async () => {
    const w = queue();
    await refused(w.read("viewer"), w);
    await refused(w.read("mod", { reportId: "r2" }), w);
  });

  it("goes by the server's record of what was reported, never the report's words or the call's", async () => {
    const w = queue({ docs: { "reports/r1": REPORTED["reports/r1"] } });
    await refused(w.read("mod", { activityId: "post" }), w);
    for (const record of [
      { targetType: "user" },
      { version: 2 },
      { targetId: "a/b" },
    ]) {
      const other = queue({
        docs: {
          ...REPORTED,
          "reportAuthority/r1": {
            ...REPORTED["reportAuthority/r1"],
            ...record,
          },
        },
      });
      await refused(other.read(), other);
    }
  });

  it("ends when the report is settled, the photo is gone or the role is", async () => {
    const settled = queue();
    settled.db.data.get("reports/r1").status = "dismissed";
    await refused(settled.read(), settled);
    for (const change of [
      (w) => (w.db.data.get("reports/r1").status = "dismissed"),
      (w) => (w.db.data.get(POST).photos = []),
      (w) => w.moderators.pop(),
    ]) {
      const w = queue({ moderators: ["mod"] });
      w.bucket.hooks.afterDownload = () => change(w);
      await expect(w.read()).rejects.toMatchObject({
        code: "permission-denied",
      });
    }
  });

  it("stays open on a post hidden lately, until that can't be put back", async () => {
    const hidden = (ends) =>
      queue({
        docs: {
          "reports/r1": { status: "resolved" },
          "reportAuthority/r1": {
            ...REPORTED["reportAuthority/r1"],
            targetUid: "author",
            takenDown: { by: "admin" },
            expiresAt: new Date(Date.now() + ends),
          },
        },
      });
    expect(await hidden(60_000).read()).toEqual(SHOWN);
    const over = hidden(-1);
    await refused(over.read(), over);
    // Settled without hiding it: nothing is held, and nothing is shown.
    const dismissed = hidden(60_000);
    delete dismissed.db.data.get("reportAuthority/r1").takenDown;
    await refused(dismissed.read(), dismissed);
  });

  it("is not reached by a report id sent to the ordinary read", async () => {
    const w = queue();
    await refused(
      readActivityMedia({
        firestore: w.db,
        bucket: w.bucket,
        uid: "mod",
        data: { activityId: "post", kind: "photo", id: ID, reportId: "r1" },
      }),
      w
    );
  });
});

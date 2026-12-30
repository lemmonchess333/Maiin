/**
 * What a report holds of the thing it is about (lib/reportedCopy.js): the
 * words and the photo paths, copied as it is filed, on a record no client
 * reads. Whatever becomes of the thing, a moderator still sees what was
 * reported and can act on the person who wrote it.
 *
 * Driven through the callables against the in-memory database.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
process.env.GCLOUD_PROJECT ||= "demo-tropos";

const admin = require("../lib/adminSdk");
const rateLimiter = require("../rateLimiter");
const locks = require("../lib/accountDeletionLocks");
const { cleanupSocial } = require("../lib/accountDeletionSocial");
const {
  fieldDelete,
  increment,
  memoryFirestore,
} = require("./helpers/memoryFirestore.cjs");
const { createReport, listPendingReports, resolveReport } = require("../index");

const real = {
  isRateLimited: rateLimiter.isRateLimited,
  actorLock: locks.assertCallableActorNotDeleting,
};
const as = (uid) => ({ auth: { uid, token: { email_verified: true } } });
const DAY = 86_400_000;
const BUCKET =
  "https://firebasestorage.googleapis.com/v0/b/adaptive-fitness-af8bb.firebasestorage.app/o";
const link = (path) =>
  `${BUCKET}/${encodeURIComponent(path)}?alt=media&token=t0ken`;

const PEOPLE = {
  "users/writer": {},
  "users/reader": {},
  "users/writer/public/profile": { displayName: "Sam" },
};

/** Each kind of thing: its document, and what its words are. */
const KINDS = {
  activity: {
    targetId: "a1",
    path: "activities/a1",
    seed: {
      "activities/a1": {
        authorId: "writer",
        authorName: "Sam",
        visibility: "public",
        type: "run",
        caption: "the words",
        photos: [
          {
            id: "photo0001",
            url: link("post-photos/writer/a1/photo0001.jpg"),
          },
        ],
      },
    },
    reported: {
      type: "run",
      caption: "the words",
      photos: ["post-photos/writer/a1/photo0001.jpg"],
    },
    target: { authorId: "writer", type: "run", caption: "the words" },
  },
  comment: {
    targetId: "a1:c1",
    path: "comments/a1/items/c1",
    seed: {
      "activities/a1": { authorId: "poster", visibility: "public" },
      "comments/a1/items/c1": { authorId: "writer", text: "the words" },
    },
    reported: { text: "the words", photos: [] },
    target: { authorId: "writer", text: "the words", activityId: "a1" },
  },
  space_post: {
    targetId: "runners:p1",
    path: "spaces/runners/posts/p1",
    seed: {
      "spaces/runners/posts/p1": {
        authorId: "writer",
        authorName: "Sam",
        title: "Long run",
        body: "the words",
        photoUrl: link("space-photos/writer/1.jpg"),
      },
    },
    reported: {
      title: "Long run",
      body: "the words",
      photos: ["space-photos/writer/1.jpg"],
    },
    target: { authorId: "writer", title: "Long run", body: "the words" },
  },
  space_post_comment: {
    targetId: "runners:p1:c1",
    path: "spaces/runners/posts/p1/comments/c1",
    seed: {
      "spaces/runners/posts/p1": { authorId: "poster", body: "Hello" },
      "spaces/runners/posts/p1/comments/c1": {
        authorId: "writer",
        text: "the words",
      },
    },
    reported: { text: "the words", photos: [] },
    target: { text: "the words", spaceId: "runners", postId: "p1" },
  },
  segment: {
    targetId: "hill",
    path: "segments/hill",
    seed: {
      "segments/hill": { name: "the words" },
      "segmentOwners/hill": { uid: "writer" },
    },
    reported: { name: "the words", photos: [] },
    target: { authorId: "writer", name: "the words", segmentId: "hill" },
  },
  user: {
    targetId: "writer",
    path: "users/writer/public/profile",
    seed: {
      "users/writer/public/profile": {
        displayName: "the words",
        photoURL: link("profile-photos/writer/1.jpg"),
      },
    },
    reported: {
      displayName: "the words",
      photos: ["profile-photos/writer/1.jpg"],
    },
    target: { uid: "writer", displayName: "the words" },
  },
};

let db;
function use(seed) {
  db = memoryFirestore(structuredClone({ ...PEOPLE, ...seed }));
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
  vi.stubEnv("ADMIN_UIDS", "mod");
  vi.stubEnv("RESEND_API_KEY", "re_test_key");
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true }));
});
afterEach(() => {
  delete admin.firestore;
  rateLimiter.isRateLimited = real.isRateLimited;
  locks.assertCallableActorNotDeleting = real.actorLock;
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const file = (targetType, more = {}) =>
  createReport.run(
    {
      targetType,
      targetId: KINDS[targetType].targetId,
      category: "harassment",
      ...more,
    },
    as("reader")
  );
const record = (id) => db.data.get(`reportAuthority/${id}`);
const queue = async () => (await listPendingReports.run({}, as("mod"))).reports;

describe.each(Object.entries(KINDS))(
  "a reported %s",
  (targetType, { path, seed, reported, target }) => {
    it("leaves its words and photo paths with the report, and tells the reporter nothing of them", async () => {
      use(seed);
      const answer = await file(targetType);
      expect(record(answer.reportId).reported).toEqual(reported);
      expect(Object.keys(answer).sort()).toEqual([
        "blocked",
        "hidden",
        "reportId",
      ]);
      // The report itself, which outlives the copy, holds none.
      const report = db.data.get(`reports/${answer.reportId}`);
      expect(JSON.stringify(report)).not.toContain("the words");
    });

    it("can be read and acted on once it is gone", async () => {
      use(seed);
      const { reportId } = await file(targetType);
      db.data.delete(path);

      const [row] = await queue();
      expect(row).toMatchObject({
        targetType,
        targetUid: "writer",
        targetActionable: true,
        targetHideable: false,
        targetRemoved: true,
        target,
        reportedPhotos: reported.photos.length,
      });
      await expect(
        resolveReport.run({ reportId, hideActivity: true }, as("mod"))
      ).rejects.toMatchObject({ code: "failed-precondition" });
      await resolveReport.run({ reportId, restrictUser: true }, as("mod"));
      expect(db.data.get("globalRestrictedUids/writer")).toMatchObject({
        lastActionedReport: reportId,
      });
      expect(db.data.get(`reports/${reportId}`)).toMatchObject({
        status: "resolved",
        targetResolution: "removed",
      });
    });

    it("loses the copy when the report is dismissed, up or gone", async () => {
      for (const gone of [false, true]) {
        use(seed);
        const { reportId } = await file(targetType);
        if (gone) db.data.delete(path);
        await resolveReport.run({ reportId }, as("mod"));
        expect(db.data.get(`reports/${reportId}`).status).toBe("resolved");
        expect(JSON.stringify(record(reportId))).not.toContain("the words");
        expect(record(reportId)).not.toHaveProperty("expiresAt");
      }
    });

    it("keeps it for 30 days once something was done about it", async () => {
      use(seed);
      const { reportId } = await file(targetType);
      const before = Date.now();
      await resolveReport.run({ reportId, restrictUser: true }, as("mod"));
      expect(record(reportId).reported).toEqual(reported);
      const ends = record(reportId).expiresAt.getTime();
      expect(ends).toBeGreaterThanOrEqual(before + 30 * DAY);
      expect(ends).toBeLessThanOrEqual(Date.now() + 30 * DAY);
    });

    it("goes with the account of the person who wrote it, waiting or closed", async () => {
      for (const act of [null, { restrictUser: true }]) {
        use(seed);
        const { reportId } = await file(targetType);
        if (act) await resolveReport.run({ reportId, ...act }, as("mod"));
        await cleanupSocial({
          firestore: db,
          uid: "writer",
          now: Date.now(),
          checkpoint: async () => {},
        });
        expect(record(reportId)).toBeUndefined();
        expect(
          JSON.stringify(db.data.get(`reports/${reportId}`))
        ).not.toContain("writer");
      }
    });
  }
);

describe("a thing that changed after it was reported", () => {
  const change = (path, more) =>
    db.data.set(path, { ...db.data.get(path), ...more });

  it("shows the words each report was made about beside the ones up now", async () => {
    use(KINDS.space_post.seed);
    await file("space_post");
    change(KINDS.space_post.path, { body: "Second." });
    await file("space_post", { freeformNote: "Again" });
    change(KINDS.space_post.path, { body: "Third." });

    const rows = await queue();
    expect(rows.map((r) => r.target.body)).toEqual(["Third.", "Third."]);
    expect(rows.map((r) => r.reportedWords.body).sort()).toEqual([
      "Second.",
      "the words",
    ]);
  });

  it("shows a profile's reported name when it has another now", async () => {
    use(KINDS.user.seed);
    await file("user");
    expect((await queue())[0].reportedWords).toBeNull();
    change(KINDS.user.path, { displayName: "Sam" });
    expect((await queue())[0].reportedWords).toEqual({
      displayName: "the words",
    });
  });

  it("says how many photos a post had, when it has fewer now", async () => {
    use(KINDS.activity.seed);
    await file("activity");
    change(KINDS.activity.path, { photos: [] });
    const [row] = await queue();
    expect(row.target.photos).toEqual([]);
    expect(row.reportedPhotos).toBe(1);
  });
});

describe("reports of something already gone, and two of the same thing", () => {
  it("files none of a thing that is not there", async () => {
    use(PEOPLE);
    await expect(file("activity")).rejects.toMatchObject({
      code: "failed-precondition",
    });
    expect([...db.data.keys()].some((k) => k.startsWith("report"))).toBe(false);
  });

  it("holds the words on each report of one post, and either can act", async () => {
    use(KINDS.comment.seed);
    const first = await file("comment");
    const second = await createReport.run(
      {
        targetType: "comment",
        targetId: KINDS.comment.targetId,
        category: "spam",
      },
      as("poster")
    );
    await resolveReport.run(
      { reportId: first.reportId, hideActivity: true },
      as("mod")
    );

    const [row] = await queue();
    expect(row).toMatchObject({
      reportId: second.reportId,
      targetRemoved: true,
      targetHideable: false,
      target: { text: "the words" },
    });
    await resolveReport.run({ reportId: second.reportId }, as("mod"));
    expect(await queue()).toEqual([]);
    // Dismissing the second takes nothing from the first's decision.
    expect(record(first.reportId).takenDown.doc.text).toBe("the words");
  });

  it("is filed once when the same tap is sent twice", async () => {
    use(KINDS.comment.seed);
    const first = await file("comment");
    const again = await file("comment");
    expect(again.reportId).toBe(first.reportId);
    expect(await queue()).toHaveLength(1);
  });

  it("can be filed by a restricted account", async () => {
    use({ ...KINDS.comment.seed, "globalRestrictedUids/reader": {} });
    await expect(file("comment")).resolves.toHaveProperty("reportId");
  });
});

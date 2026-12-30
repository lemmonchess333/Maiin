/**
 * An author's edit of their own Community Space post
 * (lib/spacePostEdit.js, wired as editSpacePostCallable).
 *
 * The property held throughout: whatever goes wrong, the post says either
 * what it said before or words the filter has passed, and nothing but
 * `body` and `editedAt` ever moves. Two edits at once, on real transactions,
 * are integration/spacePostEdit.test.js; a post updated straight in the
 * database is firestore.spaces.rules.test.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
process.env.GCLOUD_PROJECT ||= "tropos-unit-test";
process.env.ADMIN_UIDS = "admin-1";
const {
  fieldDelete,
  memoryFirestore,
} = require("./helpers/memoryFirestore.cjs");
const { normaliseSpacePostEdit } = require("../lib/spacePostEdit");
const { removalField } = require("../lib/spacePostModeration");
const { BODY_MAX, OBJECTIONABLE_POST } = require("../lib/spacePostPublish");
const restriction = require("../lib/restriction");
const profanityFilter = require("../profanityFilter");
const rateLimiter = require("../rateLimiter");
const locks = require("../lib/accountDeletionLocks");
const {
  editSpacePostCallable,
  listPendingReports,
  resolveReport,
} = require("../index");
const admin = require("../lib/adminSdk");
const adminDb = admin.firestore();

const { RESTRICTED_REASON } = restriction;
const UID = "author-uid";
const SPACE = "runners";
const REF = `spaces/${SPACE}/posts/p1`;
const FIRST = "20 km, easy.";
const POST = {
  authorId: UID,
  authorName: "Sam",
  authorPhotoURL: "https://example.invalid/sam.jpg",
  title: "Long run",
  body: FIRST,
  activity: { type: "run", distance: 20000 },
  photoUrl: "https://example.invalid/run.jpg",
  official: true,
  pinned: true,
  likeCount: 7,
  commentCount: 2,
  createdAt: 1000,
};
const EDIT = {
  spaceId: SPACE,
  postId: "p1",
  body: "21 km, easy.",
  previousBody: FIRST,
};
const as = (uid, token = { email_verified: true }) => ({
  auth: { uid, token },
});

let db;
function use(extra = {}) {
  db = memoryFirestore({
    [REF]: { ...POST },
    [`${REF}/likes/bob`]: { uid: "bob" },
    [`${REF}/comments/c1`]: { text: "Nice", authorId: "bob" },
    [`spaces/${SPACE}/members/${UID}`]: { uid: UID },
    ["spaces/runners/members/bob"]: { uid: "bob" },
    ...extra,
  });
  vi.spyOn(adminDb, "collection").mockImplementation(db.collection);
  vi.spyOn(adminDb, "doc").mockImplementation(db.doc);
  vi.spyOn(adminDb, "runTransaction").mockImplementation(db.runTransaction);
}
const stored = () => db.data.get(REF);
const edit = (fields = {}, context = as(UID)) =>
  editSpacePostCallable.run({ ...EDIT, ...fields }, context);

/** The post exactly as it was, whatever was asked of it. */
const expectUntouched = () => expect(stored()).toEqual(POST);

beforeEach(() => {
  use();
  vi.spyOn(locks, "assertCallableActorNotDeleting").mockResolvedValue();
  vi.spyOn(rateLimiter, "isRateLimited").mockResolvedValue(false);
  vi.spyOn(admin.firestore.FieldValue, "delete").mockImplementation(
    fieldDelete
  );
});
afterEach(() => vi.restoreAllMocks());

describe("an author's edit", () => {
  it("changes the words, says so, and changes nothing else", async () => {
    await expect(edit()).resolves.toEqual({
      body: "21 km, easy.",
      edited: true,
    });
    const { body, editedAt, ...rest } = stored();
    const { body: _before, ...unchanged } = POST;
    expect(body).toBe("21 km, easy.");
    expect(editedAt).toBeDefined();
    expect(rest).toEqual(unchanged);
    expect(db.data.get(`${REF}/likes/bob`)).toEqual({ uid: "bob" });
    expect(db.data.get(`${REF}/comments/c1`).text).toBe("Nice");
  });

  it("answers the same when it is sent again after a lost answer", async () => {
    await edit();
    const writes = db.operations.length;
    await expect(edit()).resolves.toEqual({
      body: "21 km, easy.",
      edited: true,
    });
    expect(db.operations).toHaveLength(writes);
  });

  it("marks nothing edited when the words are the ones already there", async () => {
    await expect(edit({ body: `  ${FIRST} ` })).resolves.toEqual({
      body: FIRST,
      edited: false,
    });
    expectUntouched();
  });

  it("is refused over words another device has since put there", async () => {
    await edit({ body: "From the phone." });
    await expect(edit({ body: "From the iPad." })).rejects.toMatchObject({
      code: "aborted",
    });
    expect(stored().body).toBe("From the phone.");
  });
});

describe("who may edit", () => {
  it("nobody but the author, not even another member", async () => {
    await expect(edit({}, as("bob"))).rejects.toMatchObject({
      code: "permission-denied",
      message: "Only the person who wrote a post can edit it.",
    });
    expectUntouched();
  });

  it.each([
    ["nobody signed in", {}, "unauthenticated"],
    [
      "an unverified email",
      as(UID, { email_verified: false }),
      "failed-precondition",
    ],
  ])("refuses %s before reading anything", async (_label, context, code) => {
    await expect(edit({}, context)).rejects.toMatchObject({ code });
    expect(adminDb.runTransaction).not.toHaveBeenCalled();
    expectUntouched();
  });

  it("refuses a restricted author, with the reason the app reads", async () => {
    db.data.set(`globalRestrictedUids/${UID}`, { uid: UID });
    await expect(edit()).rejects.toMatchObject({
      code: "permission-denied",
      details: { reason: RESTRICTED_REASON },
    });
    expectUntouched();
  });

  it("holds to a restriction set while the edit was on its way", async () => {
    // Past the first look at it, which the call makes before anything else.
    vi.spyOn(restriction, "assertNotRestricted").mockImplementation(
      async () => {
        db.data.set(`globalRestrictedUids/${UID}`, { uid: UID });
      }
    );
    await expect(edit()).rejects.toMatchObject({
      code: "permission-denied",
      details: { reason: RESTRICTED_REASON },
    });
    expectUntouched();
  });

  it("refuses an author who has left the Space", async () => {
    db.data.delete(`spaces/${SPACE}/members/${UID}`);
    await expect(edit()).rejects.toMatchObject({
      code: "failed-precondition",
      message: "Join the space to edit your post in it.",
    });
    expectUntouched();
  });

  it("refuses an account being deleted", async () => {
    db.data.set(`accountDeletionRequests/${UID}`, { status: "running" });
    await expect(edit()).rejects.toMatchObject({
      code: "failed-precondition",
    });
    expectUntouched();
  });

  it("says a deleted post is gone", async () => {
    db.data.delete(REF);
    await expect(edit()).rejects.toMatchObject({ code: "not-found" });
    expect(db.data.has(REF)).toBe(false);
  });

  it("holds an author to twenty edits in ten minutes", async () => {
    rateLimiter.isRateLimited.mockResolvedValue(true);
    await expect(edit()).rejects.toMatchObject({ code: "resource-exhausted" });
    expect(rateLimiter.isRateLimited.mock.calls[0]).toEqual(
      expect.arrayContaining([UID, "editSpacePost", 20, 600_000])
    );
    expectUntouched();
  });
});

describe("what an edit may carry", () => {
  it.each([
    ["the title", { title: "New" }],
    ["the author", { authorId: "bob" }],
    ["the author's name", { authorName: "Tropos Team" }],
    ["the time it was posted", { createdAt: 5 }],
    ["the counts", { likeCount: 900 }],
    ["the Team's badge", { official: true }],
    ["a pin", { pinned: true }],
    ["a photo", { photoUrl: "https://example.com/x.jpg" }],
    ["a session", { activity: { type: "run" } }],
    ["the edited mark", { editedAt: 1 }],
    ["no words", { body: " \n " }],
    ["words too long", { body: "a".repeat(BODY_MAX + 1) }],
    ["words that are not text", { body: ["hi"] }],
    ["no words to compare with", { previousBody: undefined }],
    ["an unknown Space", { spaceId: "nowhere" }],
    ["an id that is a path", { postId: "p1/comments/c1" }],
  ])("refuses %s", async (_label, fields) => {
    await expect(edit(fields)).rejects.toMatchObject({
      code: "invalid-argument",
    });
    expect(adminDb.runTransaction).not.toHaveBeenCalled();
    expectUntouched();
  });
});

describe("the word filter reads every edit", () => {
  it.each([
    ["plain", "shit run"],
    ["with a figure for a letter", "sh1t run"],
    ["ending in a mark", "fuck! hills"],
    ["down the page", "f\nu\nc\nk this"],
    ["accented", "fück this"],
    ["with the letters spaced", "f u c k this"],
  ])("refuses objectionable words %s", async (_label, body) => {
    await expect(edit({ body })).rejects.toMatchObject({
      code: "failed-precondition",
      message: OBJECTIONABLE_POST,
    });
    expectUntouched();
  });

  it("takes training and food words that only look like them", async () => {
    const body =
      "Snatch day, then a cock-a-leekie soup and Scunthorpe parkrun.";
    await expect(edit({ body })).resolves.toMatchObject({ body });
  });

  it("changes nothing when the filter cannot answer", async () => {
    vi.spyOn(profanityFilter, "containsProfanity").mockImplementation(() => {
      throw new Error("word list missing");
    });
    await expect(edit()).rejects.toMatchObject({
      code: "internal",
      message: "Couldn’t save your changes. Try again.",
    });
    expectUntouched();
  });

  it("changes nothing when the write fails, and works on the next try", async () => {
    db.failures.set(`update:${REF}`, new Error("13 INTERNAL: grpc"));
    await expect(edit()).rejects.toMatchObject({
      code: "internal",
      message: "Couldn’t save your changes. Try again.",
    });
    expectUntouched();
    db.failures.clear();
    await expect(edit()).resolves.toMatchObject({ edited: true });
  });

  it("refuses an edit the clean-up would delete the post for", async () => {
    /* onSpacePostWritten reads the whole post after any change to its words
       and deletes it if the filter refuses any of them. A title from before
       the filter knew a word would take the post with an innocent edit. */
    use({ [REF]: { ...POST, title: "shit run" } });
    await expect(edit()).rejects.toMatchObject({
      code: "failed-precondition",
    });
    expect(stored()).toEqual({ ...POST, title: "shit run" });
  });

  it("leaves nothing for the clean-up to remove", async () => {
    await edit();
    expect(removalField(stored())).toBeNull();
  });
});

describe("a post edited after it was reported", () => {
  const ADMIN = as("admin-1");
  const report = (id, extra = {}) => ({
    [`reports/${id}`]: {
      reporterId: "bob",
      targetType: "space_post",
      targetId: `${SPACE}:p1`,
      targetUid: UID,
      reason: "harassment",
      status: "pending",
      createdAt: 1,
      ...extra,
    },
    [`reportAuthority/${id}`]: {
      version: 1,
      targetType: "space_post",
      targetId: `${SPACE}:p1`,
      targetUid: UID,
    },
  });
  const words = (id) => db.data.get(`reportAuthority/${id}`).reportedBody;

  it("keeps the words each report was made about for the moderator", async () => {
    use(report("r1"));
    await edit({ body: "Second." });
    for (const [path, value] of Object.entries(report("r2")))
      db.data.set(path, value);
    await edit({ body: "Third.", previousBody: "Second." });

    expect(words("r1")).toBe(FIRST);
    expect(words("r2")).toBe("Second.");
    const { reports } = await listPendingReports.run({}, ADMIN);
    expect(
      Object.fromEntries(
        reports.map((r) => [r.reportId, [r.reportedBody, r.target.body]])
      )
    ).toEqual({ r1: [FIRST, "Third."], r2: ["Second.", "Third."] });
  });

  it("tells the author nothing of a report", async () => {
    const plain = await edit();
    use(report("r1"));
    await expect(edit()).resolves.toEqual(plain);
    expect(JSON.stringify(stored())).not.toContain("report");
  });

  it("keeps none for a report already settled, or of something else", async () => {
    use({
      ...report("r1", { status: "resolved" }),
      ...report("r2", { targetId: `${SPACE}:p2` }),
    });
    await edit();
    expect(words("r1")).toBeUndefined();
    expect(words("r2")).toBeUndefined();
  });

  it("forgets them once the report is settled", async () => {
    use(report("r1"));
    await edit();
    expect(words("r1")).toBe(FIRST);
    await resolveReport.run({ reportId: "r1" }, ADMIN);
    expect(db.data.get("reports/r1").status).toBe("resolved");
    expect(db.data.get("reportAuthority/r1")).not.toHaveProperty(
      "reportedBody"
    );
  });

  it("forgets them too when the post has gone by then", async () => {
    use(report("r1"));
    await edit();
    db.data.delete(REF);
    await resolveReport.run({ reportId: "r1" }, ADMIN);
    expect(db.data.get("reportAuthority/r1")).not.toHaveProperty(
      "reportedBody"
    );
  });
});

it("normaliseSpacePostEdit keeps the words compared with exactly as sent", () => {
  // A post saved before the server trimmed may start with a space.
  expect(
    normaliseSpacePostEdit(
      { ...EDIT, previousBody: " 20 km " },
      { spaceIds: [SPACE] }
    ).previousBody
  ).toBe(" 20 km ");
});

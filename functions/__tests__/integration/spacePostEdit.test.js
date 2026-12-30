/**
 * Integration: an author's edit of a Space post against real transactions
 * and the real clean-up trigger.
 *
 * Two phones editing one post at once, an edit while props and a rename
 * land, and an edit while the post is reported or deleted: the answers a
 * fake with no isolation cannot give. What one edit may do is
 * spacePostEdit.test.js.
 *
 * Gated on FIRESTORE_EMULATOR_HOST — skips in an ordinary unit run.
 */
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const suite = process.env.FIRESTORE_EMULATOR_HOST ? describe : describe.skip;

const AUTHOR = "spaceedit-sam";
const POST = "spaces/runners/posts/spaceedit-p1";
const REPORTER = "spaceedit-reader";
const FIRST = "20 km, easy.";

let db;
let admin;
let createReport;
let editSpacePostCallable;
let onSpacePostWritten;

beforeAll(() => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) return;
  ({
    createReport,
    editSpacePostCallable,
    onSpacePostWritten,
  } = require("../../index"));
  admin = require("../../lib/adminSdk");
  db = admin.firestore();
});

const edit = (body, previousBody = FIRST) =>
  editSpacePostCallable.run(
    {
      spaceId: "runners",
      postId: "spaceedit-p1",
      body,
      previousBody,
    },
    { auth: { uid: AUTHOR, token: { email_verified: true } } }
  );
const stored = async () => (await db.doc(POST).get()).data();

suite("editing a Space post", () => {
  beforeEach(async () => {
    const limits = await db.collection("rateLimits").listDocuments();
    const reports = await db
      .collection("reports")
      .where("reporterId", "==", REPORTER)
      .get();
    await Promise.all([
      db.recursiveDelete(db.doc(POST)),
      ...reports.docs.flatMap(({ id, ref }) => [
        ref.delete(),
        db.doc(`reportAuthority/${id}`).delete(),
      ]),
      ...limits
        .filter((ref) => /spaceedit-/.test(ref.id))
        .map((ref) => ref.delete()),
    ]);
    await db.doc(`spaces/runners/members/${AUTHOR}`).set({ uid: AUTHOR });
    await db.doc(POST).set({
      authorId: AUTHOR,
      authorName: "Sam",
      body: FIRST,
      likeCount: 0,
      commentCount: 0,
      createdAt: admin.firestore.Timestamp.fromMillis(1_700_000_000_000),
    });
  });

  it("lets one of two edits made at once in, and tells the other", async () => {
    for (let round = 0; round < 5; round++) {
      await db.doc(POST).update({ body: FIRST });
      const words = ["From the phone.", "From the iPad."];
      const settled = await Promise.allSettled(words.map((w) => edit(w)));
      const won = settled.findIndex((s) => s.status === "fulfilled");
      expect(settled.map((s) => s.status).sort()).toEqual([
        "fulfilled",
        "rejected",
      ]);
      expect(settled[1 - won].reason.code).toBe("aborted");
      expect((await stored()).body).toBe(words[won]);
    }
  });

  it("answers the same edit sent twice at once with one edit", async () => {
    const answers = await Promise.all([edit("Once."), edit("Once.")]);
    expect(answers).toEqual([
      { body: "Once.", edited: true },
      { body: "Once.", edited: true },
    ]);
  });

  it("keeps the props and the new name that land during it", async () => {
    const { increment } = admin.firestore.FieldValue;
    await Promise.all([
      edit("Edited."),
      ...Array.from({ length: 5 }, () =>
        db.doc(POST).update({ likeCount: increment(1) })
      ),
      db.doc(POST).update({ authorName: "Samira" }),
    ]);
    const post = await stored();
    expect(post).toMatchObject({
      authorId: AUTHOR,
      authorName: "Samira",
      body: "Edited.",
      likeCount: 5,
      commentCount: 0,
    });
    expect(post.createdAt.toMillis()).toBe(1_700_000_000_000);
    expect(post.editedAt.toMillis()).toBeGreaterThan(1_700_000_000_000);
  });

  it("never brings back a post deleted during it", async () => {
    for (let round = 0; round < 3; round++) {
      await db.doc(POST).set({ authorId: AUTHOR, body: FIRST });
      await Promise.allSettled([edit("Edited."), db.doc(POST).delete()]);
      expect(await stored()).toBeUndefined();
    }
  });

  it("keeps words the post really said, reported while it is edited", async () => {
    const [{ reportId }] = await Promise.all([
      createReport.run(
        {
          targetType: "space_post",
          targetId: "runners:spaceedit-p1",
          category: "harassment",
        },
        { auth: { uid: REPORTER, token: { email_verified: true } } }
      ),
      edit("Second."),
    ]);
    const reported = async () =>
      (await db.doc(`reportAuthority/${reportId}`).get()).data().reported;
    const then = await reported();
    expect([FIRST, "Second."]).toContain(then.body);
    await edit("Third.", "Second.");
    expect(await reported()).toEqual(then);
  });

  it("is left up by the clean-up that runs after every write", async () => {
    const before = await db.doc(POST).get();
    await edit("Snatch day, then 5 km.");
    const after = await db.doc(POST).get();
    await onSpacePostWritten.run(
      { before, after },
      {
        params: { spaceId: "runners", postId: "spaceedit-p1" },
        timestamp: new Date().toISOString(),
      }
    );
    expect((await stored()).body).toBe("Snatch day, then 5 km.");
  });
});

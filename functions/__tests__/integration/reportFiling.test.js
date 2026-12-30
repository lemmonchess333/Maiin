/**
 * Integration: a report, its hide and its block against real transactions.
 *
 * The same report sent twice at once, and a report racing the block that
 * ends the follow it depends on: the answers a fake with no isolation
 * cannot give. What one report does is reportCallables.test.js.
 *
 * Gated on FIRESTORE_EMULATOR_HOST — skips in an ordinary unit run.
 */
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const suite = process.env.FIRESTORE_EMULATOR_HOST ? describe : describe.skip;

const ME = "reportfiling-me";
const AUTHOR = "reportfiling-author";
const POST = "reportfiling-post";

let db;
let admin;
let fileReport;

beforeAll(() => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) return;
  ({ fileReport } = require("../../lib/reportFiling"));
  admin = require("../../lib/adminSdk");
  // Loads the SDK's Firestore the way the callable does.
  require("../../index");
  db = admin.firestore();
});

const INPUT = {
  targetType: "activity",
  targetId: POST,
  category: "harassment",
  reason: "harassment",
  subReason: "Targeted insults or threats",
  hideFromFeed: true,
  blockAuthor: true,
};
const file = (input = INPUT) =>
  fileReport({
    firestore: db,
    uid: ME,
    input,
    serverTimestamp: () => admin.firestore.FieldValue.serverTimestamp(),
  });
const reports = async () =>
  (await db.collection("reports").where("reporterId", "==", ME).get()).docs;
const exists = async (path) => (await db.doc(path).get()).exists;

suite("filing a report", () => {
  beforeEach(async () => {
    for (const doc of await reports()) {
      await db.doc(`reportAuthority/${doc.id}`).delete();
      await doc.ref.delete();
    }
    await Promise.all([
      db.doc(`blocks/${ME}/users/${AUTHOR}`).delete(),
      db.doc(`users/${ME}/hiddenPosts/${POST}`).delete(),
      db
        .doc(`activities/${POST}`)
        .set({ authorId: AUTHOR, type: "run", visibility: "followers" }),
      db.doc(`followers/${AUTHOR}/users/${ME}`).set({ followedAt: 1 }),
      db.doc(`following/${ME}/users/${AUTHOR}`).set({ followedAt: 1 }),
    ]);
  });

  it("five of the same at once are one report, one block and one hide", async () => {
    const answers = await Promise.all(Array.from({ length: 5 }, () => file()));
    expect(new Set(answers.map((a) => a.reportId)).size).toBe(1);
    expect(answers.filter((a) => a.created)).toHaveLength(1);
    expect(answers.every((a) => a.hidden && a.blocked)).toBe(true);
    const [report, ...others] = await reports();
    expect(others).toEqual([]);
    expect(await exists(`reportAuthority/${report.id}`)).toBe(true);
    expect(await exists(`blocks/${ME}/users/${AUTHOR}`)).toBe(true);
    expect(await exists(`users/${ME}/hiddenPosts/${POST}`)).toBe(true);
    expect(await exists(`followers/${AUTHOR}/users/${ME}`)).toBe(false);
    expect(await exists(`following/${ME}/users/${AUTHOR}`)).toBe(false);
  });

  it("a repeat leaves the block and the hide as they were made", async () => {
    await file();
    const stamps = async () => [
      (await db.doc(`blocks/${ME}/users/${AUTHOR}`).get()).updateTime,
      (await db.doc(`users/${ME}/hiddenPosts/${POST}`).get()).updateTime,
    ];
    const before = await stamps();
    expect(await file()).toMatchObject({ created: false, blocked: true });
    expect(await stamps()).toEqual(before);
  });

  it("a post deleted while it is reported is refused whole, or filed whole", async () => {
    const [answer] = await Promise.allSettled([
      file(),
      db.doc(`activities/${POST}`).delete(),
    ]);
    const filed = answer.status === "fulfilled";
    expect(await reports()).toHaveLength(filed ? 1 : 0);
    expect(await exists(`blocks/${ME}/users/${AUTHOR}`)).toBe(filed);
    expect(await exists(`users/${ME}/hiddenPosts/${POST}`)).toBe(filed);
  });
});

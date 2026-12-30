/**
 * Integration: a feed post whose shown text trips the word filter, or one
 * past the size limit, is made private before it reaches any follower.
 *
 * Driven through the real create trigger against the emulator, so the test
 * holds what a follower ends up with, a feed copy or none, and not only
 * the filter's answer (activityModeration.test.js has that).
 *
 * Gated on FIRESTORE_EMULATOR_HOST — skips in an ordinary unit run.
 */
import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

const EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST;
const suite = EMULATOR_HOST ? describe : describe.skip;

let db;
let onActivityCreated;

const AUTHOR = "autoflag-alice";
const FOLLOWER = "autoflag-bob";
const POST_IDS = [
  "autoflag-clean",
  "autoflag-title",
  "autoflag-name",
  "autoflag-size",
  "autoflag-held",
  "autoflag-held-rude",
  "autoflag-held-retry",
  "autoflag-held-gone",
];

beforeAll(() => {
  if (!EMULATOR_HOST) return;
  onActivityCreated = require("../../index").onActivityCreated;
  db = require("../../lib/adminSdk").firestore();
});

async function wipe() {
  for (const uid of [AUTHOR, FOLLOWER]) {
    for (const ref of await db.collection(`feeds/${uid}/items`).listDocuments())
      await ref.delete();
  }
  for (const id of POST_IDS) await db.doc(`activities/${id}`).delete();
}

/** A public post as a client writes one, and the create trigger it fires. */
async function post(id, fields = {}) {
  const ref = db.collection("activities").doc(id);
  await ref.set({
    authorId: AUTHOR,
    authorName: "Alice",
    type: "run",
    visibility: "public",
    runName: "Morning run",
    activityTitle: "Morning run",
    distance: 5000,
    duration: 1800,
    avgPace: 360,
    kudosCount: 0,
    commentCount: 0,
    ...fields,
  });
  await onActivityCreated.run(await ref.get(), { params: { activityId: id } });
  return (await ref.get()).data();
}

async function followerHasCopy(id) {
  return (await db.doc(`feeds/${FOLLOWER}/items/${id}`).get()).exists;
}

suite("onActivityCreated reads every text a feed card shows", () => {
  // The first call reaches a cold emulator, which can take past the
  // default ten seconds.
  beforeEach(async () => {
    await wipe();
    await db.doc(`followers/${AUTHOR}/users/${FOLLOWER}`).set({});
  }, 60_000);

  it("fans out a clean post", async () => {
    const after = await post("autoflag-clean");
    expect(after.visibility).toBe("public");
    expect(after.flagged).toBeUndefined();
    expect(await followerHasCopy("autoflag-clean")).toBe(true);
  });

  it.each([
    ["autoflag-title", { activityTitle: "shit head" }, "activityTitle"],
    ["autoflag-name", { authorName: "shit head" }, "authorName"],
    [
      "autoflag-size",
      // Rows the rules cannot look inside, a megabyte of them in all.
      {
        routePreview: Array(100).fill({ lat: 0, lon: 0, n: "y".repeat(9000) }),
      },
      "size",
    ],
  ])("flags %s and keeps it from followers", async (id, fields, field) => {
    const after = await post(id, fields);
    expect(after).toMatchObject({
      flagged: true,
      autoFlagged: true,
      flaggedField: field,
      visibility: "private",
    });
    expect(await followerHasCopy(id)).toBe(false);
  });

  const HELD = { visibility: "private", requestedVisibility: "followers" };

  it("publishes a held post, and copies it to followers", async () => {
    const after = await post("autoflag-held", HELD);
    expect(after.visibility).toBe("followers");
    expect(after).not.toHaveProperty("requestedVisibility");
    expect(await followerHasCopy("autoflag-held")).toBe(true);
  });

  it("never shows a held post the filter refuses", async () => {
    const after = await post("autoflag-held-rude", {
      ...HELD,
      caption: "fuck!\nhills",
    });
    expect(after).toMatchObject({
      flagged: true,
      flaggedField: "caption",
      visibility: "private",
    });
    expect(after).not.toHaveProperty("requestedVisibility");
    expect(await followerHasCopy("autoflag-held-rude")).toBe(false);
  });

  // The platform sends an event again, as it was, when the first run failed
  // after the post was published.
  it("copies a held post when the event comes again after it was published", async () => {
    const id = "autoflag-held-retry";
    const ref = db.doc(`activities/${id}`);
    await ref.set({
      authorId: AUTHOR,
      authorName: "Alice",
      type: "run",
      runName: "Morning run",
      kudosCount: 0,
      commentCount: 0,
      ...HELD,
    });
    const event = await ref.get();
    await onActivityCreated.run(event, { params: { activityId: id } });
    await db.doc(`feeds/${FOLLOWER}/items/${id}`).delete();
    await onActivityCreated.run(event, { params: { activityId: id } });
    expect((await ref.get()).data().visibility).toBe("followers");
    expect(await followerHasCopy(id)).toBe(true);
  });

  it("copies nothing of a held post its author took back first", async () => {
    const id = "autoflag-held-gone";
    const ref = db.doc(`activities/${id}`);
    await ref.set({ authorId: AUTHOR, authorName: "Alice", ...HELD });
    const event = await ref.get();
    await ref.delete();
    await onActivityCreated.run(event, { params: { activityId: id } });
    expect((await ref.get()).exists).toBe(false);
    expect(await followerHasCopy(id)).toBe(false);
  });
});

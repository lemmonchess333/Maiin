/**
 * A name published by the server once the word filter has read it
 * (lib/publicName.js, wired as onUserNameWritten).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
process.env.GCLOUD_PROJECT ||= "tropos-unit-test";
const { memoryFirestore } = require("./helpers/memoryFirestore.cjs");
const { publishName, publishableName } = require("../lib/publicName");
const { MAX_DISPLAY_NAME_LENGTH } = require("../profileSanitizer");
const { onUserNameWritten } = require("../index");
const adminDb = require("../lib/adminSdk").firestore();

const UID = "maya";
const USER = `users/${UID}`;
const PUBLIC = `users/${UID}/public/profile`;

function account(displayName, shown = {}) {
  return memoryFirestore({
    [USER]: { displayName },
    [PUBLIC]: { displayName: null, currentStreak: 4, ...shown },
  });
}

describe("publishName", () => {
  it("publishes a new account's name, and the copy search reads", async () => {
    const db = account("  Maya Chen ");
    expect(await publishName({ firestore: db, uid: UID })).toBe("published");
    expect(db.data.get(PUBLIC)).toEqual({
      displayName: "Maya Chen",
      displayNameLower: "maya chen",
      currentStreak: 4,
    });
  });

  it("never publishes a refused name, and keeps the last good one", async () => {
    const shown = { displayName: "Maya", displayNameLower: "maya" };
    const db = account("shit head", shown);
    expect(await publishName({ firestore: db, uid: UID })).toBe("refused");
    expect(db.data.get(PUBLIC)).toMatchObject(shown);
    expect(db.operations).toEqual([]);
  });

  it("carries a cleared name", async () => {
    const db = account("", { displayName: "Maya", displayNameLower: "maya" });
    expect(await publishName({ firestore: db, uid: UID })).toBe("published");
    expect(db.data.get(PUBLIC)).toMatchObject({
      displayName: null,
      displayNameLower: null,
    });
  });

  it("writes nothing when the name already stands", async () => {
    const db = account("Maya", {
      displayName: "Maya",
      displayNameLower: "maya",
    });
    expect(await publishName({ firestore: db, uid: UID })).toBe("same");
    expect(db.operations).toEqual([]);
  });

  it("makes no profile for an account without one, or one being deleted", async () => {
    const bare = memoryFirestore({ [USER]: { displayName: "Maya" } });
    expect(await publishName({ firestore: bare, uid: UID })).toBe("gone");
    expect(bare.data.has(PUBLIC)).toBe(false);

    const leaving = account("Maya");
    leaving.data.set(`accountDeletionRequests/${UID}`, {
      status: "running",
    });
    expect(await publishName({ firestore: leaving, uid: UID })).toBe("gone");
    expect(leaving.data.get(PUBLIC).displayName).toBeNull();
  });

  it("holds a name to the app's limit", () => {
    expect(publishableName("a".repeat(80))).toHaveLength(
      MAX_DISPLAY_NAME_LENGTH
    );
    for (const none of [null, undefined, "", "   ", 7, {}])
      expect(publishableName(none)).toBeNull();
  });
});

describe("onUserNameWritten", () => {
  let db;
  const event = (before, after) =>
    onUserNameWritten.run(
      {
        before: { exists: !!before, data: () => before },
        after: { exists: !!after, data: () => after },
      },
      { params: { uid: UID } }
    );

  beforeEach(() => {
    db = account("Maya Chen");
    vi.spyOn(adminDb, "collection").mockImplementation(db.collection);
    vi.spyOn(adminDb, "runTransaction").mockImplementation(db.runTransaction);
  });
  afterEach(() => vi.restoreAllMocks());

  it("publishes at sign-up and on a rename", async () => {
    await event(null, { displayName: "Maya Chen" });
    expect(db.data.get(PUBLIC).displayName).toBe("Maya Chen");
    db.data.set(USER, { displayName: "Maya C" });
    await event({ displayName: "Maya Chen" }, { displayName: "Maya C" });
    expect(db.data.get(PUBLIC).displayName).toBe("Maya C");
  });

  it("publishes the name as it is now, not an older delivery's", async () => {
    db.data.set(USER, { displayName: "Newest" });
    await event({ displayName: "Older" }, { displayName: "Old" });
    expect(db.data.get(PUBLIC).displayName).toBe("Newest");
  });

  it("reads nothing for a write that leaves the name alone", async () => {
    await event(
      { displayName: "Maya", streak: 1 },
      { displayName: "Maya", streak: 2 }
    );
    await event({ displayName: "Maya" }, null);
    expect(adminDb.runTransaction).not.toHaveBeenCalled();
  });

  it("fails loudly when the write fails, so the platform tries again", async () => {
    db.failures.set(`update:${PUBLIC}`, new Error("unavailable"));
    await expect(event(null, { displayName: "Maya Chen" })).rejects.toThrow(
      "unavailable"
    );
    db.failures.clear();
    await event(null, { displayName: "Maya Chen" });
    expect(db.data.get(PUBLIC).displayName).toBe("Maya Chen");
  });
});

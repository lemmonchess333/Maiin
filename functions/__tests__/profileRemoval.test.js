/**
 * The moderation page's Remove photo and name (lib/profileRemoval.js),
 * through its callable: both documents that hold them, the files, and the
 * copies beside everything the person wrote.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
process.env.GCLOUD_PROJECT ||= "tropos-unit-test";
const admin = require("../lib/adminSdk");
const {
  fieldDelete,
  memoryFirestore,
} = require("./helpers/memoryFirestore.cjs");
const { listPendingReports, removeProfileIdentity } = require("../index");
const profileRemoval = require("../lib/profileRemoval");
const { ACTIVITY_CAP, SCAN_CAP } = require("../lib/identityResync");

const ADMIN = { auth: { uid: "admin-1" } };
const PHOTO =
  "https://firebasestorage.googleapis.com/v0/b/adaptive-fitness-af8bb.firebasestorage.app/o/profile-photos%2Fann%2F1.jpg?alt=media";
const BO_PHOTO = PHOTO.replace("ann", "bo");
const DAY = 86_400_000;
const ago = (days) => new Date(Date.now() - days * DAY);

let deleteFiles;

beforeEach(() => {
  vi.stubEnv("ADMIN_UIDS", "admin-1");
  deleteFiles = vi.fn(async () => {});
  Object.defineProperty(admin, "storage", {
    configurable: true,
    value: () => ({ bucket: () => ({ deleteFiles }) }),
  });
});

afterEach(() => {
  delete admin.firestore;
  delete admin.storage;
  vi.unstubAllEnvs();
});

/** Ann, reported, with a copy of her name and photo of each kind. */
function world(extra = {}) {
  const copy = { authorName: "Ann", authorPhotoURL: PHOTO };
  const db = memoryFirestore({
    "users/ann": { displayName: "Ann", photoURL: PHOTO, weightKg: 60 },
    "users/ann/public/profile": {
      displayName: "Ann",
      displayNameLower: "ann",
      photoURL: PHOTO,
      photoStoragePath: "profile-photos/ann/1.jpg",
      athleteType: "Runner",
    },
    "users/bo": { displayName: "Bo", photoURL: BO_PHOTO },
    "users/bo/public/profile": { displayName: "Bo", photoURL: BO_PHOTO },
    "activities/new": {
      authorId: "ann",
      visibility: "public",
      createdAt: ago(1),
      ...copy,
    },
    "activities/old": {
      authorId: "ann",
      visibility: "public",
      createdAt: ago(300),
      ...copy,
    },
    "activities/bos": {
      authorId: "bo",
      visibility: "public",
      createdAt: ago(1),
      authorName: "Bo",
      recentPropsByUids: ["ann"],
      recentPropsBy: [{ uid: "ann", name: "Ann", photoURL: PHOTO }],
    },
    "comments/bos/items/c1": {
      authorId: "ann",
      text: "Nice run",
      createdAt: ago(200),
      ...copy,
    },
    "challenges/over": { endDate: ago(300) },
    "challenges/over/participants/ann": {
      userId: "ann",
      displayName: "Ann",
      photoURL: PHOTO,
      progress: 12,
    },
    "notifications/bo/items/n1": {
      fromUserId: "ann",
      fromName: "Ann",
      message: "Ann gave you props",
      createdAt: ago(1),
    },
    "reports/r1": {
      reporterId: "bo",
      targetType: "user",
      targetId: "ann",
      targetUid: "ann",
      category: "inappropriate",
      subReason: "Hateful symbols or slurs",
      status: "pending",
      createdAt: 1,
    },
    "reportAuthority/r1": {
      version: 1,
      targetType: "user",
      targetId: "ann",
      targetUid: "ann",
    },
    ...extra,
  });
  Object.defineProperty(admin, "firestore", {
    configurable: true,
    value: Object.assign(() => db, {
      FieldValue: {
        serverTimestamp: () => "SERVER_TS",
        delete: () => "DELETED",
      },
    }),
  });
  return db;
}

const at = (db, path) => db.data.get(path);

describe("a reported profile", () => {
  it("is shown with its photo, and only one the app would show", async () => {
    world();
    const seen = async () =>
      (await listPendingReports.run({}, ADMIN)).reports[0].target;
    expect(await seen()).toEqual({
      uid: "ann",
      displayName: "Ann",
      photos: [PHOTO],
    });
    world({
      "users/ann/public/profile": {
        displayName: "Ann",
        photoURL: "https://elsewhere.example/p.jpg",
      },
    });
    expect((await seen()).photos).toEqual([]);
  });
});

describe("Remove photo and name", () => {
  it("clears both documents that hold them, and nothing else on them", async () => {
    const db = world();
    await expect(
      removeProfileIdentity.run({ uid: "ann" }, ADMIN)
    ).resolves.toEqual({ ok: true, removed: true, finished: true });
    expect(at(db, "users/ann")).toEqual({
      displayName: "",
      photoURL: "",
      weightKg: 60,
    });
    expect(at(db, "users/ann/public/profile")).toEqual({
      displayName: null,
      displayNameLower: null,
      photoURL: "",
      photoStoragePath: null,
      athleteType: "Runner",
    });
    expect(at(db, "users/bo/public/profile").displayName).toBe("Bo");
  });

  it("deletes their photo files, in their folder alone", async () => {
    world();
    await removeProfileIdentity.run({ uid: "ann" }, ADMIN);
    expect(deleteFiles.mock.calls).toEqual([
      [{ prefix: "profile-photos/ann/" }],
    ]);
  });

  it.each([
    ["an account in good standing", {}],
    [
      "a restricted one",
      { "globalRestrictedUids/ann": { uid: "ann", restrictedAt: 1 } },
    ],
  ])("takes them off what they wrote, however old: %s", async (_who, extra) => {
    const db = world(extra);
    await removeProfileIdentity.run({ uid: "ann" }, ADMIN);
    for (const path of [
      "activities/new",
      "activities/old",
      "comments/bos/items/c1",
    ])
      expect(at(db, path)).toMatchObject({
        authorName: "Athlete",
        authorPhotoURL: "DELETED",
      });
    expect(at(db, "activities/bos").recentPropsBy).toEqual([
      { uid: "ann", name: "Athlete" },
    ]);
    const place = at(db, "challenges/over/participants/ann");
    expect(place.progress).toBe(12);
    expect(JSON.stringify(place)).not.toMatch(/"Ann"|profile-photos/);
    expect(at(db, "notifications/bo/items/n1")).toMatchObject({
      fromName: "Someone",
      message: "Someone gave you props",
    });
    expect(at(db, "activities/bos").authorName).toBe("Bo");
    expect(at(db, "comments/bos/items/c1").text).toBe("Nice run");
  });

  it("records who did it on the report, which stays open", async () => {
    const db = world();
    await removeProfileIdentity.run({ uid: "ann", reportId: "r1" }, ADMIN);
    expect(at(db, "reports/r1")).toMatchObject({
      status: "pending",
      identityRemovedBy: "admin-1",
      identityRemovedAt: "SERVER_TS",
    });
  });

  it("writes on no report about somebody else", async () => {
    const db = world();
    await removeProfileIdentity.run({ uid: "bo", reportId: "r1" }, ADMIN);
    expect(at(db, "reports/r1")).not.toHaveProperty("identityRemovedBy");
  });

  it("says it is part way after a failure, until a second press finishes it", async () => {
    const db = world();
    const queued = async () =>
      (await listPendingReports.run({}, ADMIN)).reports[0];
    expect((await queued()).identityUnfinished).toBe(false);

    deleteFiles.mockRejectedValueOnce(new Error("storage unavailable"));
    await expect(
      removeProfileIdentity.run({ uid: "ann", reportId: "r1" }, ADMIN)
    ).rejects.toThrow("storage unavailable");
    // The queue read again: nothing on the profile is left to show what
    // still has the name, so the report says so itself.
    expect(await queued()).toMatchObject({
      identityUnfinished: true,
      target: { displayName: null, photos: [] },
    });
    expect(at(db, "activities/new").authorName).toBe("Ann");
    expect(at(db, "reports/r1")).not.toHaveProperty("identityRemovedAt");

    await removeProfileIdentity.run({ uid: "ann", reportId: "r1" }, ADMIN);
    expect(deleteFiles).toHaveBeenCalledTimes(2);
    expect(at(db, "activities/new").authorName).toBe("Athlete");
    expect((await queued()).identityUnfinished).toBe(false);
    expect(at(db, "reports/r1").identityRemovedAt).toBe("SERVER_TS");
  });

  /** More posts and comments than one read of either takes. */
  const prolific = () => {
    const extra = {};
    const copy = { authorId: "ann", authorName: "Ann", authorPhotoURL: PHOTO };
    for (let i = 0; i < ACTIVITY_CAP + 50; i++)
      extra[`activities/p${i}`] = {
        visibility: "public",
        createdAt: ago(1),
        ...copy,
      };
    for (let i = 0; i < SCAN_CAP + 100; i++)
      extra[`comments/bos/items/m${i}`] = {
        text: `Nice ${i}`,
        createdAt: ago(1),
        ...copy,
      };
    return extra;
  };
  const stillNamed = (db) =>
    [...db.data.values()].filter((d) => d.authorName === "Ann").length;

  it("takes them off every post and comment, however many", async () => {
    const db = world(prolific());
    await expect(
      removeProfileIdentity.run({ uid: "ann" }, ADMIN)
    ).resolves.toMatchObject({ removed: true, finished: true });
    expect(stillNamed(db)).toBe(0);
  });

  it("stops when it is out of time, says so, and gets further each press", async () => {
    const db = world(prolific());
    let took;
    const press = (msPerWrite) => {
      // Each transaction takes a while on this clock.
      const start = 1_800_000_000_000;
      let clock = start;
      vi.spyOn(Date, "now").mockImplementation(() => clock);
      const real = db.runTransaction;
      const slow = {
        ...db,
        runTransaction: async (fn) => {
          clock += msPerWrite;
          return real(fn);
        },
      };
      return profileRemoval
        .removeProfileIdentity({
          firestore: slow,
          uid: "ann",
          getBucket: () => ({ deleteFiles }),
          deleteField: fieldDelete,
          serverTimestamp: () => new Date(),
        })
        .finally(() => {
          vi.restoreAllMocks();
          took = clock - start;
        });
    };
    const before = stillNamed(db);
    const first = await press(8_000);
    expect(first).toMatchObject({ removed: true, finished: false });
    // Within a page of its rewrites too: the app waits 70 seconds.
    expect(took).toBeLessThan(70_000);
    expect(first.copies.truncated).toEqual(
      expect.arrayContaining(["comment", "notification"])
    );
    const left = stillNamed(db);
    expect(left).toBeGreaterThan(0);
    expect(left).toBeLessThan(before);
    expect(
      await profileRemoval.removalUnfinished({ firestore: db, uid: "ann" })
    ).toBe(true);

    let last = first;
    for (let i = 0; i < 10 && !last.finished; i++) last = await press(8_000);
    expect(last.finished).toBe(true);
    expect(stillNamed(db)).toBe(0);
    expect(
      await profileRemoval.removalUnfinished({ firestore: db, uid: "ann" })
    ).toBe(false);
  });

  it("is out of time while it only reads, too", async () => {
    const db = world();
    const press = (timeLimitMs) =>
      profileRemoval.removeProfileIdentity({
        firestore: db,
        uid: "ann",
        getBucket: () => ({ deleteFiles }),
        deleteField: fieldDelete,
        serverTimestamp: () => new Date(),
        timeLimitMs,
      });
    expect((await press(undefined)).finished).toBe(true);
    // Nothing left to rewrite, and no time to find that out.
    expect((await press(0)).finished).toBe(false);
  });

  it("reaches someone who has no public profile left", async () => {
    const db = world();
    db.data.delete("users/ann/public/profile");
    await removeProfileIdentity.run({ uid: "ann" }, ADMIN);
    expect(at(db, "activities/new").authorName).toBe("Athlete");
  });

  it("says so when there is no such profile, and touches no files", async () => {
    world();
    await expect(
      removeProfileIdentity.run({ uid: "nobody" }, ADMIN)
    ).resolves.toEqual({ ok: true, removed: false, finished: true });
    expect(deleteFiles).not.toHaveBeenCalled();
  });

  it("refuses anyone but an admin, and a malformed uid", async () => {
    const db = world();
    await expect(
      removeProfileIdentity.run({ uid: "ann" }, {})
    ).rejects.toMatchObject({ code: "unauthenticated" });
    await expect(
      removeProfileIdentity.run({ uid: "ann" }, { auth: { uid: "bo" } })
    ).rejects.toMatchObject({ code: "permission-denied" });
    for (const input of [
      undefined,
      {},
      { uid: "" },
      { uid: "a/b" },
      { uid: ".." },
      { uid: 7 },
      { uid: "ann", reportId: "a/b" },
    ])
      await expect(
        removeProfileIdentity.run(input, ADMIN)
      ).rejects.toMatchObject({ code: "invalid-argument" });
    expect(at(db, "users/ann").displayName).toBe("Ann");
    expect(deleteFiles).not.toHaveBeenCalled();
  });
});

/**
 * A photo other people will see, checked before it is kept anywhere
 * (lib/photoUpload.js, wired as uploadPhoto).
 */
import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { memoryFirestore } = require("./helpers/memoryFirestore.cjs");
const { memoryBucket } = require("./helpers/memoryBucket.cjs");
const { MEDIA_LIMITS } = require("../lib/activityMedia");
const {
  LINKED_LIMIT,
  normaliseUpload,
  uploadPhoto,
} = require("../lib/photoUpload");
const { ownedPhotoPath } = require("../lib/spacePostPhoto");
const { postPhotoUrls } = require("../lib/postPhotos");
const { screenedOwner } = require("../lib/photoScreen");

const BUCKET = "adaptive-fitness-af8bb.firebasestorage.app";
const JPEG = Buffer.from([255, 216, 255, 224, 1, 2, 255, 217]);
const BASE64 = JPEG.toString("base64");
const PHOTO = { kind: "photo", activityId: "post", id: "photo_001" };
/** Two and a half kilometres up a road, as the phone drew it. */
const LINE = Array.from({ length: 25 }, (_, i) => ({
  lat: 1 + i / 1000,
  lon: 1,
}));
const MAP = { kind: "map", activityId: "post", id: "light", line: LINE };
const PHOTO_PATH = "post-photos/me/post/photo_001.jpg";
const MAP_PATH = "route-maps/me/post/light.jpg";

function world({ visibility = "public", docs = {}, objects = {} } = {}) {
  const db = memoryFirestore({
    "users/me": {},
    "activities/post": {
      authorId: "me",
      visibility,
      routePreview: [LINE[0], LINE[12], LINE[24]],
      routeEnds: "hidden",
    },
    ...docs,
  });
  const bucket = memoryBucket(BUCKET, objects);
  const seen = { screens: 0, passes: [] };
  const upload = async (request, over = {}) => {
    const uid = over.uid ?? "me";
    return uploadPhoto({
      firestore: db,
      bucket,
      uid,
      emailVerified: true,
      upload: normaliseUpload({ base64: BASE64, ...request }, uid),
      screen: async () => {
        seen.screens += 1;
        return { adult: "VERY_UNLIKELY" };
      },
      recordPass: async (file) => {
        seen.passes.push(file);
        return true;
      },
      ...over,
    });
  };
  return { db, bucket, seen, upload };
}

const kept = ({ bucket }) => [...bucket.files.keys()];

describe("a post's photo or map", () => {
  it("is screened, then kept, and answered by an address that opens nothing", async () => {
    const w = world();
    const answer = await w.upload(PHOTO, {
      screen: async (bytes) => {
        expect(kept(w)).toEqual([]);
        expect(bytes).toEqual(JPEG);
        return { adult: "UNLIKELY" };
      },
    });
    expect(answer).toEqual({
      ok: true,
      path: PHOTO_PATH,
      url: `https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o/${encodeURIComponent(PHOTO_PATH)}`,
    });
    const file = w.bucket.files.get(PHOTO_PATH);
    expect(file).toMatchObject({
      contentType: "image/jpeg",
      cacheControl: "private, no-store, max-age=0",
    });
    // No token of any kind, an empty one included.
    expect(file.custom).toBeUndefined();
    expect(w.seen.passes).toEqual([
      { path: PHOTO_PATH, generation: file.generation },
    ]);
    // The moderation queue takes it as this post's own.
    expect(
      postPhotoUrls([{ id: PHOTO.id, url: answer.url }], "me", "post")
    ).toEqual([answer.url]);
  });

  it("never writes over a photo, and a map only over the one it saw", async () => {
    const w = world({
      objects: { [PHOTO_PATH]: { bytes: JPEG }, [MAP_PATH]: { bytes: JPEG } },
    });
    await expect(w.upload(PHOTO)).rejects.toMatchObject({ code: "aborted" });
    const before = w.bucket.files.get(MAP_PATH).generation;
    expect((await w.upload(MAP)).ok).toBe(true);
    expect(w.bucket.files.get(MAP_PATH).generation).not.toBe(before);
    w.bucket.hooks.beforeSave = () => {
      w.bucket.files.get(MAP_PATH).generation = "999";
    };
    await expect(w.upload(MAP)).rejects.toMatchObject({ code: "aborted" });
  });

  it("is its author's to add, with a verified email, before anything is spent", async () => {
    const w = world({ docs: { "users/other": {} } });
    await expect(w.upload(PHOTO, { uid: "other" })).rejects.toMatchObject({
      code: "permission-denied",
    });
    await expect(
      w.upload(PHOTO, { emailVerified: false })
    ).rejects.toMatchObject({ reason: "email-unverified" });
    await expect(
      w.upload({ ...PHOTO, activityId: "nothing" })
    ).rejects.toMatchObject({ code: "permission-denied" });
    expect(w.seen.screens).toBe(0);
    expect(kept(w)).toEqual([]);
  });

  it("is a restricted account's to add to a private post only", async () => {
    const restricted = { "globalRestrictedUids/me": {} };
    const shared = world({ docs: restricted });
    for (const request of [PHOTO, MAP])
      await expect(shared.upload(request)).rejects.toMatchObject({
        reason: "restricted",
      });
    const own = world({ visibility: "private", docs: restricted });
    expect((await own.upload(PHOTO)).ok).toBe(true);
    expect((await own.upload(MAP)).ok).toBe(true);
  });

  it("keeps a map only while its author's privacy settings allow the line it was drawn from", async () => {
    const ZONE = "users/me/privacyZones/z";
    // Between the post's own points, and on the line.
    const zone = { lat: LINE[6].lat, lon: 1, radiusMeters: 200 };
    const refused = { code: "permission-denied" };

    // Added before the map was sent.
    const late = world({ docs: { [ZONE]: zone } });
    await expect(late.upload(MAP)).rejects.toMatchObject(refused);
    expect(late.seen.screens).toBe(0);

    // Added while it was being screened, and while it was being written.
    for (const hook of ["screen", "afterSave"]) {
      const w = world();
      const add = () => w.db.data.set(ZONE, zone);
      if (hook === "afterSave") w.bucket.hooks.afterSave = add;
      await expect(
        w.upload(MAP, {
          screen: async () => {
            if (hook === "screen") add();
            return { adult: "VERY_UNLIKELY" };
          },
        })
      ).rejects.toMatchObject(refused);
      expect(kept(w)).toEqual([]);
    }

    // Route ends hidden again since the post went out showing them.
    const ends = world();
    ends.db.data.get("activities/post").routeEnds = "shown";
    await expect(ends.upload(MAP)).rejects.toMatchObject(refused);
    ends.db.data.set("users/me", { hideSharedRouteEnds: false });
    expect((await ends.upload(MAP)).ok).toBe(true);

    // Its route was cut on the server: the phone's picture is of the old one.
    const cut = world();
    cut.db.data.get("activities/post").routeMapOff = true;
    await expect(cut.upload(MAP)).rejects.toMatchObject(refused);

    // A zone somewhere else changes nothing.
    const away = world({ docs: { [ZONE]: { ...zone, lat: 2 } } });
    expect((await away.upload(MAP)).ok).toBe(true);
  });

  it("makes no map for a post that shares no route", async () => {
    const w = world();
    w.db.data.get("activities/post").routePreview = [];
    await expect(w.upload(MAP)).rejects.toMatchObject({
      code: "permission-denied",
    });
  });
});

describe("a Space post's photo and a profile photo", () => {
  for (const [kind, folder] of [
    ["space", "space-photos"],
    ["profile", "profile-photos"],
  ])
    it(`${kind}: goes under a new name of the server's, answered by its link`, async () => {
      const w = world();
      const one = await w.upload({ kind, path: "elsewhere/x.jpg" });
      const two = await w.upload({ kind });
      expect(one.path).toMatch(
        new RegExp(`^${folder}/me/[0-9a-f-]{36}\\.jpg$`)
      );
      expect(two.path).not.toBe(one.path);
      const { custom } = w.bucket.files.get(one.path);
      expect(one.url).toBe(
        `https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o/${encodeURIComponent(one.path)}?alt=media&token=${custom.firebaseStorageDownloadTokens}`
      );
      expect(screenedOwner(one.path)).toBe("me");
      if (kind === "space")
        expect(ownedPhotoPath(one.url, "me", BUCKET)).toBe(one.path);
    });

  it("a Space photo needs a verified email and an unrestricted account; a profile photo neither", async () => {
    const w = world({ docs: { "globalRestrictedUids/me": {} } });
    await expect(w.upload({ kind: "space" })).rejects.toMatchObject({
      reason: "restricted",
    });
    await expect(
      w.upload({ kind: "space" }, { emailVerified: false })
    ).rejects.toMatchObject({ reason: "email-unverified" });
    expect(
      (await w.upload({ kind: "profile" }, { emailVerified: false })).ok
    ).toBe(true);
  });
});

describe("a photo that is not passed", () => {
  it("is kept nowhere when refused as nudity", async () => {
    for (const adult of ["LIKELY", "VERY_LIKELY"]) {
      const w = world();
      expect(
        await w.upload(PHOTO, { screen: async () => ({ adult }) })
      ).toEqual({ ok: false });
      expect(w.bucket.events).toEqual([]);
    }
  });

  it("is kept nowhere when it could not be checked", async () => {
    for (const screen of [
      async () => {
        throw new Error("Vision is off for project 1234");
      },
      async () => null,
      async () => ({}),
      async () => ({ adult: "UNKNOWN" }),
      async () => ({ adult: "SOMETHING_NEW" }),
    ]) {
      const w = world();
      await expect(w.upload(PHOTO, { screen })).rejects.toMatchObject({
        code: "unavailable",
        message: "Couldn't do that with this photo. Try again.",
      });
      expect(w.bucket.events).toEqual([]);
    }
  });

  it("is refused unread when it is not a JPEG, or is past its size", () => {
    const at = (limit) => {
      const bytes = Buffer.alloc(limit);
      JPEG.copy(bytes);
      return bytes.toString("base64");
    };
    for (const request of [
      { ...PHOTO, base64: undefined },
      { ...PHOTO, base64: "" },
      { ...PHOTO, base64: "not base64!" },
      { ...PHOTO, base64: `${BASE64}\n` },
      { ...PHOTO, base64: Buffer.from("<svg></svg>!").toString("base64") },
      { ...PHOTO, base64: at(MEDIA_LIMITS.photo) },
      { ...MAP, base64: at(MEDIA_LIMITS.map) },
      { ...MAP, line: undefined, base64: BASE64 },
      { ...MAP, line: Array(1001).fill(LINE[0]), base64: BASE64 },
      { kind: "space", base64: at(LINKED_LIMIT) },
      { kind: "constructor", base64: BASE64 },
      { ...PHOTO, id: "../../x" },
      { base64: BASE64 },
      null,
    ])
      expect(() => normaliseUpload(request, "me")).toThrow(
        expect.objectContaining({ code: "invalid-argument" })
      );
    expect(
      normaliseUpload({ ...MAP, base64: at(MEDIA_LIMITS.map - 3) }, "me").path
    ).toBe(MAP_PATH);
  });
});

describe("a change while the photo is on its way", () => {
  const changes = [
    ["the post is deleted", (db) => db.data.delete("activities/post")],
    ["the account is deleted", (db) => db.data.delete("users/me")],
    [
      "the account's deletion starts",
      (db) => db.data.set("accountDeletionRequests/me", { status: "running" }),
    ],
    [
      "the account is restricted",
      (db) => db.data.set("globalRestrictedUids/me", {}),
    ],
  ];
  for (const [what, change] of changes) {
    it(`writes nothing when ${what} during the screen`, async () => {
      const w = world();
      await expect(
        w.upload(PHOTO, {
          screen: async () => {
            change(w.db);
            return { adult: "UNLIKELY" };
          },
        })
      ).rejects.toMatchObject({ code: "permission-denied" });
      expect(w.bucket.events).toEqual([]);
    });

    it(`takes the file back when ${what} during the write`, async () => {
      const w = world();
      w.bucket.hooks.afterSave = () => change(w.db);
      await expect(w.upload(PHOTO)).rejects.toMatchObject({
        code: "permission-denied",
      });
      expect(kept(w)).toEqual([]);
    });
  }

  it("takes back its own file and never a newer one", async () => {
    const w = world();
    w.bucket.hooks.afterSave = () => {
      w.bucket.files.get(MAP_PATH).generation = "999";
      w.db.data.delete("activities/post");
    };
    await expect(w.upload(MAP)).rejects.toMatchObject({
      code: "permission-denied",
    });
    expect(kept(w)).toEqual([MAP_PATH]);
  });

  it("takes the file back when the trigger dropped it, or its pass cannot be noted", async () => {
    for (const [recordPass, code] of [
      [async () => false, "resource-exhausted"],
      [
        async () => {
          throw new Error("Firestore is down");
        },
        "unavailable",
      ],
    ]) {
      const w = world();
      await expect(w.upload(PHOTO, { recordPass })).rejects.toMatchObject({
        code,
      });
      expect(kept(w)).toEqual([]);
    }
  });
});

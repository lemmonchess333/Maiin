/**
 * The download links to a hidden feed post's photos and maps
 * (lib/hiddenPostLinks.js), through the callables and the hourly job against
 * the in-memory database and bucket.
 *
 * Held throughout: while the post is hidden no link opens any file in its
 * folders; put back, exactly the links it had open again; and its author and
 * a moderator see its pictures in the app all the while.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";
import fc from "fast-check";

const require = createRequire(import.meta.url);
process.env.GCLOUD_PROJECT ||= "demo-tropos";

const admin = require("../lib/adminSdk");
const rateLimiter = require("../rateLimiter");
const locks = require("../lib/accountDeletionLocks");
const hold = require("../lib/moderationHold");
const { LEFT_MS, sweepUnfinished } = require("../lib/decisionFinish");
const {
  fieldDelete,
  increment,
  memoryFirestore,
} = require("./helpers/memoryFirestore.cjs");
const { memoryBucket } = require("./helpers/memoryBucket.cjs");
const {
  decideHiddenContent,
  listHiddenContent,
  readActivityMedia,
  readReportedActivityMedia,
  resolveReport,
} = require("../index");

const NOW = Date.UTC(2027, 2, 1, 12);
const as = (uid) => ({ auth: { uid, token: { email_verified: true } } });
const MOD = as("mod");
const BUCKET = "adaptive-fitness-af8bb.firebasestorage.app";
const PHOTO = "post-photos/writer/a1/photo-01.jpg";
/** In the post's folder, and no longer named by it. */
const LEFT = "post-photos/writer/a1/photo-02.jpg";
const LIGHT = "route-maps/writer/a1/light.jpg";
const DARK = "route-maps/writer/a1/dark.jpg";
const FILES = [PHOTO, LEFT, LIGHT, DARK];
/** Another post's, and someone else's. */
const OTHERS = [
  "post-photos/writer/a11/photo-01.jpg",
  "route-maps/x/a1/light.jpg",
];
const link = (path, token) =>
  `https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o/${encodeURIComponent(path)}${token ? `?alt=media&token=${token}` : ""}`;

const report = (id, more = {}) => ({
  [`reports/${id}`]: {
    reporterId: "reader",
    targetType: "activity",
    targetId: "a1",
    targetUid: "writer",
    category: "harassment",
    status: "pending",
    createdAt: new Date(NOW),
    ...more,
  },
  [`reportAuthority/${id}`]: {
    version: 1,
    targetType: "activity",
    targetId: "a1",
    targetUid: "writer",
    issuedAt: new Date(NOW),
    reported: { caption: "the words", photos: [PHOTO] },
  },
});
const world = (...parts) =>
  Object.assign(
    {
      "users/mod": {},
      "users/reader": {},
      "users/writer": {},
      "users/mod/_engine/moderator": { role: "moderator" },
      "activities/a1": {
        authorId: "writer",
        visibility: "public",
        type: "run",
        caption: "the words",
        photos: [{ id: "photo-01", url: link(PHOTO, "t1") }],
        routePreview: [
          { lat: 1, lon: 1 },
          { lat: 2, lon: 2 },
        ],
        routeMap: { light: link(LIGHT, "t3"), dark: link(DARK) },
      },
    },
    ...parts
  );

const real = {
  isRateLimited: rateLimiter.isRateLimited,
  actorLock: locks.assertCallableActorNotDeleting,
  storage: Object.getOwnPropertyDescriptor(admin, "storage"),
};
let db;
let bucket;

/** `tokens` is the link each file has, or nothing for one with none. */
function use(seed, tokens = { [PHOTO]: "t1", [LEFT]: "t2", [LIGHT]: "t3" }) {
  db = memoryFirestore(structuredClone(seed));
  bucket = memoryBucket(
    BUCKET,
    Object.fromEntries(
      [...FILES, ...OTHERS].map((path) => [
        path,
        {
          bytes: Buffer.from(path),
          custom: {
            screened: "yes",
            ...(tokens[path] || OTHERS.includes(path)
              ? { firebaseStorageDownloadTokens: tokens[path] || "other" }
              : {}),
          },
        },
      ])
    )
  );
  Object.defineProperty(admin, "firestore", {
    value: Object.assign(() => db, admin.firestore, {
      FieldValue: {
        serverTimestamp: () => new Date(),
        increment,
        delete: fieldDelete,
      },
    }),
    configurable: true,
    writable: true,
  });
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  rateLimiter.isRateLimited = async () => false;
  locks.assertCallableActorNotDeleting = async () => {};
  vi.stubEnv("ADMIN_UIDS", "owner");
  Object.defineProperty(admin, "storage", {
    value: () => ({ bucket: () => bucket }),
    configurable: true,
    writable: true,
  });
});
afterEach(() => {
  vi.useRealTimers();
  delete admin.firestore;
  delete admin.storage;
  if (real.storage) Object.defineProperty(admin, "storage", real.storage);
  rateLimiter.isRateLimited = real.isRateLimited;
  locks.assertCallableActorNotDeleting = real.actorLock;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const get = (path) => db.data.get(path);
/** The link each of the post's files opens with now. */
const links = (paths = FILES) =>
  Object.fromEntries(
    paths
      .map((path) => [
        path,
        bucket.files.get(path)?.custom?.firebaseStorageDownloadTokens,
      ])
      .filter(([, token]) => token)
  );
const hide = (reportId = "r1") =>
  resolveReport.run({ reportId, hideActivity: true }, MOD);
const decide = (decision, id = "r1") =>
  decideHiddenContent.run({ id, decision }, MOD);
const sweep = () =>
  sweepUnfinished({
    firestore: db,
    getBucket: () => bucket,
    deleteField: fieldDelete,
    serverTimestamp: () => new Date(),
    now: Date.now(),
    logger: { error: () => {} },
  });
const bytesOf = ({ base64 }) => Buffer.from(base64, "base64").toString();

describe("a feed post a moderator hides", () => {
  it("has no link left, and the same ones back when it is put back", async () => {
    use(world(report("r1")));
    const before = links();
    await hide();
    expect(links()).toEqual({});
    expect(links(OTHERS)).toEqual({
      [OTHERS[0]]: "other",
      [OTHERS[1]]: "other",
    });
    // What else each file says of itself stays.
    expect(bucket.files.get(PHOTO).custom).toEqual({ screened: "yes" });

    await decide("put-back");
    await decide("put-back");
    expect(links()).toEqual(before);
    expect(get("activities/a1").photos[0].url).toBe(link(PHOTO, "t1"));
  });

  it("closes them whatever it was reported for", async () => {
    for (const subReason of [
      undefined,
      "Someone in danger",
      "Intimate image shared without consent",
    ]) {
      use(world(report("r1", { subReason })));
      await hide();
      expect(links()).toEqual({});
    }
  });

  it("still shows its author its photo and its map in the app, and nobody else", async () => {
    use(world(report("r1")));
    await hide();
    const read = (what, who) =>
      readActivityMedia.run({ activityId: "a1", ...what }, as(who));
    const photo = { kind: "photo", id: "photo-01" };
    expect(bytesOf(await read(photo, "writer"))).toBe(PHOTO);
    expect(bytesOf(await read({ kind: "map", id: "light" }, "writer"))).toBe(
      LIGHT
    );
    await expect(read(photo, "reader")).rejects.toMatchObject({
      code: "permission-denied",
    });
    await decide("put-back");
    expect(bytesOf(await read(photo, "reader"))).toBe(PHOTO);
  });

  it("still shows a moderator its photo, and tells the page no link", async () => {
    use(world(report("r1")));
    await hide();
    expect(
      bytesOf(
        await readReportedActivityMedia.run(
          { reportId: "r1", id: "photo-01" },
          MOD
        )
      )
    ).toBe(PHOTO);
    const { hidden } = await listHiddenContent.run({}, MOD);
    expect(hidden).toHaveLength(1);
    expect(JSON.stringify(hidden)).not.toContain("closedLinks");
  });

  it("leaves a post alone that was only restricted for, or dismissed", async () => {
    use(world(report("r1"), report("r2")));
    const before = links();
    await resolveReport.run({ reportId: "r1", restrictUser: true }, MOD);
    await resolveReport.run({ reportId: "r2", hideActivity: false }, MOD);
    expect(links()).toEqual(before);
  });

  it("holds for whichever links there were", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.uniqueArray(fc.constantFrom(...FILES)),
        fc.constantFrom("r1", "r2"),
        async (open, back) => {
          use(
            world(report("r1"), report("r2")),
            Object.fromEntries(open.map((path) => [path, `t-${path}`]))
          );
          const before = links();
          // Hidden through both reports, and put back through either.
          await hide("r1");
          await hide("r2");
          expect(links()).toEqual({});
          await decide("put-back", back);
          expect(links()).toEqual(before);
        }
      ),
      { seed: 1, numRuns: 40 }
    );
  });
});

describe("what the word filter holds", () => {
  it("has its links closed when a moderator keeps it hidden", async () => {
    use(world());
    db.doc("activities/a1").update({
      visibility: "private",
      hiddenFrom: "public",
      flagged: true,
    });
    const before = links();
    hold.recordFilterHold({
      firestore: db,
      tx: { set: (ref, data) => ref.set(data) },
      targetType: "activity",
      targetId: "a1",
      targetUid: "writer",
      field: "caption",
    });
    const id = hold.filterRecordId("activity", "a1");
    await decide("keep-hidden", id);
    expect(links()).toEqual({});
    await decide("put-back", id);
    expect(links()).toEqual(before);
  });
});

describe("when it stops part way", () => {
  it("is finished by the hourly job, with every link noted", async () => {
    use(world(report("r1")));
    const before = links();
    bucket.hooks.beforeSetMetadata = (path) => {
      if (path === LIGHT) throw new Error("unavailable");
    };
    await expect(hide()).resolves.toEqual({ ok: true });
    expect(links()).toEqual({ [LIGHT]: "t3" });
    expect(get("reportAuthority/r1").unfinishedSince).toBeTruthy();

    bucket.hooks.beforeSetMetadata = undefined;
    vi.setSystemTime(NOW + LEFT_MS);
    await sweep();
    expect(links()).toEqual({});
    expect(get("reportAuthority/r1")).not.toHaveProperty("unfinishedSince");
    await decide("put-back");
    expect(links()).toEqual(before);
  });

  it("opens them again when it is put back while they are being closed", async () => {
    use(world(report("r1")));
    const before = links();
    // The whole of the put back happens before the first link is closed.
    const { getFiles } = bucket;
    let back = null;
    bucket.getFiles = async (query) => {
      const [found] = await getFiles(query);
      return [
        found.map((file) => ({
          ...file,
          setMetadata: async (value) => {
            await (back ??= decide("put-back"));
            return file.setMetadata(value);
          },
        })),
      ];
    };
    await hide();
    expect(back).not.toBeNull();
    expect(links()).toEqual(before);
  });

  it("does nothing for a photo its author has taken off since", async () => {
    use(world(report("r1")));
    await hide();
    bucket.files.delete(LEFT);
    await decide("put-back");
    expect(links()).toEqual({ [PHOTO]: "t1", [LIGHT]: "t3" });
  });

  it("keeps the link of a map uploaded again meanwhile", async () => {
    use(world(report("r1")));
    await hide();
    bucket.files.get(LIGHT).custom.firebaseStorageDownloadTokens = "newer";
    await decide("put-back");
    expect(links()).toMatchObject({ [PHOTO]: "t1", [LIGHT]: "newer" });
  });
});

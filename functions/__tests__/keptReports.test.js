/**
 * What a moderator takes down as a danger to a child, kept and locked
 * (lib/keptReports.js), through the callables, the triggers and the hourly
 * job against the in-memory database and bucket.
 *
 * Two properties are held throughout: whatever the moderator pressed,
 * nothing about it is deleted until its time is up; and from the moment they
 * press it, nobody can open a file it names, its writer included.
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
const kept = require("../lib/keptReports");
const { LEFT_MS, sweepUnfinished } = require("../lib/decisionFinish");
const { cleanupSocial } = require("../lib/accountDeletionSocial");
const {
  fieldDelete,
  increment,
  memoryFirestore,
} = require("./helpers/memoryFirestore.cjs");
const { memoryBucket } = require("./helpers/memoryBucket.cjs");
const {
  createReport,
  decideHiddenContent,
  listHiddenContent,
  listPendingReports,
  onActivityDeleted,
  onReportAuthorityDeleted,
  onSpacePostWritten,
  readActivityMedia,
  readReportedActivityMedia,
  removeProfileIdentity,
  resolveReport,
} = require("../index");

const DAY = 86_400_000;
const NOW = Date.UTC(2027, 2, 1, 12);
const ago = (days) => new Date(NOW - days * DAY);
const as = (uid) => ({ auth: { uid, token: { email_verified: true } } });
const OWNER = as("owner");
const MOD = as("mod");
const BUCKET = "adaptive-fitness-af8bb.firebasestorage.app";
const link = (path) =>
  `https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o/${encodeURIComponent(path)}?alt=media&token=t0ken`;

const POST = "activities/a1";
const COMMENT = "comments/a2/items/c1";
const SPACE_POST = "spaces/runners/posts/p1";
const SPACE_COMMENT = "spaces/runners/posts/p2/comments/c1";
const PROFILE = "users/writer/public/profile";

const SPACE_PHOTO = "space-photos/writer/1.jpg";
const PROFILE_PHOTO = "profile-photos/writer/me.jpg";
const POST_PHOTO = "post-photos/writer/a1/photo-01.jpg";
/** In the post's folder, and no longer named by it. */
const LEFT_PHOTO = "post-photos/writer/a1/photo-02.jpg";
const MAPS = ["light", "dark"].map((id) => `route-maps/writer/a1/${id}.jpg`);

/** Each kind that can be reported, the document it is, the words it says and
 *  the files it has. */
const KINDS = {
  activity: { id: "a1", path: POST, files: [POST_PHOTO, LEFT_PHOTO, ...MAPS] },
  comment: { id: "a2:c1", path: COMMENT, files: [] },
  space_post: { id: "runners:p1", path: SPACE_POST, files: [SPACE_PHOTO] },
  space_post_comment: { id: "runners:p2:c1", path: SPACE_COMMENT, files: [] },
  segment: { id: "hill", path: "segments/hill", files: [] },
  user: { id: "writer", path: PROFILE, files: [PROFILE_PHOTO] },
};
const HIDEABLE = Object.keys(KINDS).filter((kind) => kind !== "user");
const WORDS = "the words";

const report = (id, targetType, more = {}, authority = {}) => ({
  [`reports/${id}`]: {
    reporterId: "reader",
    targetType,
    targetId: KINDS[targetType].id,
    targetUid: "writer",
    category: "inappropriate",
    subReason: "Child safety",
    freeformNote: "the reporter’s note",
    reason: "inappropriate",
    status: "pending",
    ...more,
  },
  [`reportAuthority/${id}`]: {
    version: 1,
    targetType,
    targetId: KINDS[targetType].id,
    targetUid: "writer",
    issuedAt: ago(1),
    reported: { text: WORDS, photos: KINDS[targetType].files.slice(0, 1) },
    childSafety: true,
    ...authority,
  },
});
const ORDINARY = { subReason: "Bullying or harassment" };

const world = (targetType, more = {}) => ({
  "users/owner": {},
  "users/mod": {},
  "users/reader": {},
  "users/poster": {},
  "users/mod/_engine/moderator": { role: "moderator" },
  "users/writer": { displayName: "Sam", photoURL: link(PROFILE_PHOTO) },
  [PROFILE]: {
    displayName: "Sam",
    photoURL: link(PROFILE_PHOTO),
    photoStoragePath: PROFILE_PHOTO,
  },
  [POST]: {
    authorId: "writer",
    authorName: "Sam",
    visibility: "public",
    type: "run",
    caption: WORDS,
    createdAt: ago(2),
    photos: [{ id: "photo-01", url: link(POST_PHOTO) }],
    routePreview: [
      { lat: 1, lon: 1 },
      { lat: 2, lon: 2 },
    ],
    routeMap: { light: link(MAPS[0]), dark: link(MAPS[1]) },
  },
  "activities/a2": {
    authorId: "poster",
    visibility: "public",
    commentCount: 1,
  },
  [COMMENT]: { authorId: "writer", text: WORDS, createdAt: ago(2) },
  [SPACE_POST]: {
    authorId: "writer",
    authorName: "Sam",
    title: "Long run",
    body: WORDS,
    photoUrl: link(SPACE_PHOTO),
    createdAt: ago(2),
  },
  "spaces/runners/posts/p2": { authorId: "poster", commentCount: 1 },
  [SPACE_COMMENT]: { authorId: "writer", text: WORDS, createdAt: ago(2) },
  "segments/hill": { name: WORDS },
  "segmentOwners/hill": { uid: "writer" },
  ...report("r1", targetType),
  ...more,
});

const real = {
  isRateLimited: rateLimiter.isRateLimited,
  actorLock: locks.assertCallableActorNotDeleting,
  storage: Object.getOwnPropertyDescriptor(admin, "storage"),
};
let db;
let bucket;

const object = (path, days = 2) => ({
  bytes: Buffer.from(path),
  custom: { firebaseStorageDownloadTokens: "t0ken" },
  timeCreated: ago(days).toISOString(),
});

function use(seed, objects = {}) {
  db = memoryFirestore(structuredClone(seed));
  bucket = memoryBucket(BUCKET, {
    ...Object.fromEntries(
      Object.values(KINDS)
        .flatMap(({ files }) => files)
        .map((path) => [path, object(path)])
    ),
    ...objects,
  });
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
const context = (params) => ({ params, timestamp: new Date().toISOString() });
const paths = () => [...bucket.files.keys()].sort();
const inFolder = (id = "r1") =>
  paths()
    .filter((path) => path.startsWith(`kept-reports/${id}/`))
    .map((path) => path.slice(`kept-reports/${id}/`.length));
const pictures = (id) =>
  inFolder(id).filter((path) => !path.startsWith("account"));
const account = (id = "r1") =>
  JSON.parse(bucket.files.get(`kept-reports/${id}/account.json`).bytes);

/** Told of a write to the Space post, or a deletion, as Firestore would. */
async function toldOf(before) {
  const spaceAfter = get(SPACE_POST);
  if (before.get(SPACE_POST) && !spaceAfter)
    await onSpacePostWritten.run(
      {
        before: {
          exists: true,
          data: () => before.get(SPACE_POST),
          ref: { ...db.doc(SPACE_POST), listCollections: () => [] },
        },
        after: { exists: false, ref: db.doc(SPACE_POST) },
      },
      context({ spaceId: "runners", postId: "p1" })
    );
  if (before.get(POST) && !get(POST))
    await onActivityDeleted.run(
      { data: () => before.get(POST) },
      context({ activityId: "a1" })
    );
  for (const [path, data] of before)
    if (path.startsWith("reportAuthority/") && !db.data.has(path))
      await onReportAuthorityDeleted.run(
        { data: () => data },
        context({ reportId: path.split("/")[1] })
      );
}
async function run(step) {
  const before = new Map(structuredClone([...db.data]));
  const answer = await step();
  await toldOf(before);
  return answer;
}

const hide = (reportId = "r1", who = MOD) =>
  run(() => resolveReport.run({ reportId, hideActivity: true }, who));
const restrict = (reportId = "r1") =>
  run(() => resolveReport.run({ reportId, restrictUser: true }, MOD));
const dismiss = (reportId = "r1") =>
  run(() => resolveReport.run({ reportId }, MOD));
const removeIdentity = (reportId) =>
  run(() =>
    removeProfileIdentity.run(
      { uid: "writer", ...(reportId ? { reportId } : {}) },
      MOD
    )
  );
const putBack = (who = OWNER, id = "r1") =>
  run(() => decideHiddenContent.run({ id, decision: "put-back" }, who));
const listed = async (who = OWNER) =>
  (await listHiddenContent.run({}, who)).hidden;
/** The hourly job, `ms` from now. */
const job = (ms = 0) =>
  run(async () => {
    const args = {
      firestore: db,
      now: Date.now() + ms,
      getBucket: () => bucket,
      logger: { error: () => {} },
    };
    await sweepUnfinished({ ...args, deleteField: fieldDelete });
    await hold.sweepExpired(args);
  });

/** Nothing anyone can read names one of the files, no link opens one, and
 *  the callable gives its bytes to nobody. */
async function expectClosed(files) {
  for (const [path, data] of db.data)
    if (!path.startsWith("report"))
      for (const file of files)
        expect(JSON.stringify(data) ?? "").not.toContain(
          encodeURIComponent(file)
        );
  for (const [path, { custom }] of bucket.files) {
    if (path.startsWith("kept-reports/"))
      expect(custom ?? {}).not.toHaveProperty("firebaseStorageDownloadTokens");
    expect(files).not.toContain(path);
  }
  if (!files.includes(POST_PHOTO)) return;
  for (const who of ["writer", "reader", "owner"])
    for (const what of [
      { kind: "photo", id: "photo-01" },
      { kind: "map", id: "light" },
    ])
      await expect(
        readActivityMedia.run({ activityId: "a1", ...what }, as(who))
      ).rejects.toMatchObject({ code: "permission-denied" });
  await expect(
    readReportedActivityMedia.run({ reportId: "r1", id: "photo-01" }, OWNER)
  ).rejects.toMatchObject({ code: "permission-denied" });
}

const WAYS = [
  ...HIDEABLE.map((kind) => ["Hide content", kind, () => hide()]),
  ...Object.keys(KINDS).map((kind) => [
    "Restrict user",
    kind,
    () => restrict(),
  ]),
  ["Remove photo and name", "user", () => removeIdentity("r1")],
  ["Remove photo and name, from the list", "user", () => removeIdentity()],
];

describe.each(WAYS)(
  "%s, on a %s reported for child safety",
  (_, kind, press) => {
    const { files, path } = KINDS[kind];

    it("keeps the words and locks every file, from everyone", async () => {
      use(world(kind));
      await press();

      const record = get("reportAuthority/r1");
      expect(JSON.stringify(record)).toContain(WORDS);
      expect(record.kept).toMatchObject({
        by: "mod",
        pictures: files.length,
      });
      expect(record).not.toHaveProperty("unfinishedSince");
      // Whole, under the name it had.
      expect(pictures().sort()).toEqual([...files].sort());
      for (const file of files)
        expect(bucket.files.get(`kept-reports/r1/${file}`)).toMatchObject({
          bytes: Buffer.from(file),
          custom: { uploadedAt: ago(2).toISOString() },
        });
      await expectClosed(files);
      if (kind === "user")
        expect(get("users/writer").photoURL).toBe(get(path).photoURL);
      else if (kind !== "activity") expect(get(path)).toBeUndefined();
    });

    it("is kept for a year and a month, and then not at all", async () => {
      use(world(kind));
      await press();
      await job((kept.KEEP_DAYS - 1) * DAY);
      expect(pictures()).toHaveLength(files.length);
      expect(JSON.stringify(get("reportAuthority/r1"))).toContain(WORDS);

      await job(kept.KEEP_DAYS * DAY);
      expect(get("reportAuthority/r1")).toBeUndefined();
      expect(inFolder()).toEqual([]);
    });
  }
);

it("lasts a year from any day in the month it can be reported on", () => {
  fc.assert(
    fc.property(
      fc.integer({ min: Date.UTC(2026, 0, 1), max: Date.UTC(2040, 0, 1) }),
      fc.integer({ min: 0, max: 30 * DAY }),
      (decidedAt, wait) => {
        const aYearOn = new Date(decidedAt + wait);
        aYearOn.setUTCFullYear(aYearOn.getUTCFullYear() + 1);
        expect(+kept.keptUntil(decidedAt)).toBeGreaterThanOrEqual(+aYearOn);
      }
    ),
    { seed: 7 }
  );
});

describe("which reports are kept", () => {
  it("one filed as something else, while a child safety one waits", async () => {
    use(
      world(
        "space_post",
        report("r2", "space_post", ORDINARY, { childSafety: undefined })
      )
    );
    await hide("r2");
    expect(pictures("r2")).toEqual([SPACE_PHOTO]);
    await expectClosed([SPACE_PHOTO]);
  });

  it("not one filed as something else, once the other was dismissed", async () => {
    use(
      world(
        "space_post",
        report("r2", "space_post", ORDINARY, { childSafety: undefined })
      )
    );
    await dismiss("r1");
    await hide("r2");
    expect(get("reportAuthority/r2")).not.toHaveProperty("kept");
    expect(inFolder("r2")).toEqual([]);
  });

  it("one whose reporter has deleted their account since", async () => {
    use(world("space_post"));
    await cleanupSocial({
      firestore: db,
      uid: "reader",
      now: NOW,
      checkpoint: async () => {},
    });
    expect(get("reports/r1")).not.toHaveProperty("subReason");
    await hide();
    expect(pictures()).toEqual([SPACE_PHOTO]);
  });

  it("one a person files is marked as it is filed, and only one of these", async () => {
    use(world("comment"));
    const file = async (subReason) =>
      (
        await createReport.run(
          {
            targetType: "comment",
            targetId: KINDS.comment.id,
            category: "inappropriate",
            subReason,
          },
          as("poster")
        )
      ).reportId;
    expect(get(`reportAuthority/${await file("Child safety")}`)).toHaveProperty(
      "childSafety",
      true
    );
    expect(
      get(`reportAuthority/${await file("Violence or threats")}`)
    ).not.toHaveProperty("childSafety");
  });

  it("a dismissed one is not: its words go with it", async () => {
    use(world("space_post"));
    await dismiss();
    expect(get("reportAuthority/r1")).not.toHaveProperty("reported");
    expect(get("reportAuthority/r1")).not.toHaveProperty("childSafety");
    expect(paths()).toContain(SPACE_PHOTO);
  });

  it("one settled after the photo and name went keeps what it was about", async () => {
    use(world("user"));
    await removeIdentity("r1");
    await dismiss();
    expect(get("reportAuthority/r1")).toMatchObject({
      reported: { text: WORDS },
      kept: { pictures: 1 },
    });
    expect(pictures()).toEqual([PROFILE_PHOTO]);
  });

  it("a profile photo goes with a report of what the person wrote", async () => {
    use(world("comment"));
    await hide();
    expect(pictures()).toEqual([]);
    await removeIdentity();
    expect(pictures()).toEqual([PROFILE_PHOTO]);
  });

  it("a restricted person’s own words, deleted by them before anyone looked", async () => {
    use(world("space_post"));
    await run(async () => db.data.delete(SPACE_POST));
    await restrict();
    expect(get("reportAuthority/r1")).toMatchObject({
      reported: { text: WORDS },
      kept: { pictures: 0 },
    });
    expect((await listed())[0].kept.putBack).toBeNull();
  });
});

describe("the two weeks before", () => {
  const activity = (days, more = {}) => ({
    authorId: "writer",
    visibility: "public",
    caption: `post ${days}`,
    createdAt: ago(days),
    ...more,
  });
  const seed = () =>
    world("space_post", {
      "activities/recent": activity(9),
      "activities/early": activity(17),
      "activities/later": activity(1),
      "activities/theirs": activity(9, { visibility: "private" }),
      "activities/another": activity(9, { authorId: "poster" }),
      "comments/x/items/recent": {
        authorId: "writer",
        text: "a comment",
        createdAt: ago(10),
      },
      "following/writer/users/followed": { followedAt: ago(5) },
      "following/writer/users/longAgo": { followedAt: ago(50) },
      "followers/writer/users/fan": { followedAt: ago(5) },
      "notifications/asked/items/n1": {
        fromUserId: "writer",
        type: "follow_request",
        createdAt: ago(4),
      },
      "users/writer/privateThings/1": { weightKg: 60, createdAt: ago(5) },
    });

  it("are copied from what the person shared, and nothing else", async () => {
    use(seed(), {
      "post-photos/writer/recent/photo-09.jpg": object("recent", 9),
      "post-photos/writer/theirs/photo-09.jpg": object("private", 9),
      "progress-photos/writer/1.jpg": object("progress", 9),
    });
    await hide();
    const copy = account();
    expect([copy.uid, copy.from, copy.to]).toEqual([
      "writer",
      ago(16).toISOString(),
      ago(2).toISOString(),
    ]);
    expect(copy.posts.map((post) => post.path).sort()).toEqual([
      POST,
      "activities/recent",
    ]);
    expect(copy.posts.find((p) => p.caption === "post 9").createdAt).toBe(
      ago(9).toISOString()
    );
    expect(copy.comments.map(({ text }) => text)).toEqual([WORDS, "a comment"]);
    expect(copy.following).toEqual([
      { uid: "followed", at: ago(5).toISOString() },
    ]);
    expect(copy.followers).toEqual([{ uid: "fan", at: ago(5).toISOString() }]);
    expect(copy.contacts).toEqual([
      { uid: "asked", type: "follow_request", at: ago(4).toISOString() },
    ]);
    expect(JSON.stringify(copy)).not.toMatch(/weightKg|post 17|post 1"/);
    // Copies: the posts themselves are as they were, and open as they did.
    expect(
      inFolder()
        .filter((path) => path.startsWith("account/"))
        .sort()
    ).toEqual(
      [
        "post-photos/writer/recent/photo-09.jpg",
        POST_PHOTO,
        LEFT_PHOTO,
        PROFILE_PHOTO,
      ]
        .map((path) => `account/${path}`)
        .sort()
    );
    const [original] = [bucket.files.get(POST_PHOTO)];
    expect(original.custom.firebaseStorageDownloadTokens).toBe("t0ken");
    expect(get(POST).photos).toHaveLength(1);
    for (const path of inFolder())
      expect(
        bucket.files.get(`kept-reports/r1/${path}`).custom ?? {}
      ).not.toHaveProperty("firebaseStorageDownloadTokens");
  });

  it("are counted from when a profile photo was uploaded", async () => {
    use(
      { ...seed(), ...report("r1", "user") },
      {
        [PROFILE_PHOTO]: object(PROFILE_PHOTO, 40),
      }
    );
    await removeIdentity("r1");
    expect(account().to).toBe(ago(40).toISOString());
  });

  it("are not copied of an account being deleted", async () => {
    use({
      ...seed(),
      "accountDeletionRequests/writer": { status: "running" },
    });
    await hide();
    expect(inFolder()).toEqual([SPACE_PHOTO]);
  });
});

describe("putting back what was a mistake", () => {
  it.each(["activity", "space_post"])(
    "a %s: the owner alone, its words without its pictures, which stay locked",
    async (kind) => {
      use(world(kind));
      await hide();
      await expect(putBack(MOD)).rejects.toMatchObject({
        code: "failed-precondition",
        message:
          "This was reported as a danger to a child, so only the owner can put it back.",
      });
      await putBack(OWNER);
      const { path, files } = KINDS[kind];
      const post = get(path);
      expect(post.caption ?? post.body).toBe(WORDS);
      expect(post).not.toHaveProperty("photos");
      expect(post).not.toHaveProperty("photoUrl");
      expect(post).not.toHaveProperty("routeMap");
      if (kind === "activity") expect(post.visibility).toBe("public");
      expect(pictures().sort()).toEqual([...files].sort());
      await expectClosed(files);

      // Still there to be asked for, until its own end.
      const [row] = await listed();
      expect(row).toMatchObject({
        id: "r1",
        kept: { pictures: files.length, putBack: null, putBackAt: NOW },
      });
      await job(kept.KEEP_DAYS * DAY);
      expect(inFolder()).toEqual([]);
      expect(get(path)).toEqual(post);
    }
  );

  it("a comment goes back as it was", async () => {
    use(world("comment"));
    const before = get(COMMENT);
    await hide();
    await putBack();
    expect(get(COMMENT)).toMatchObject(before);
  });

  it("through a hide made before it was reported for this, the same", async () => {
    use(
      world(
        "activity",
        report("r0", "activity", ORDINARY, { childSafety: undefined })
      )
    );
    db.data.delete("reportAuthority/r1");
    await hide("r0");
    db.data.set(
      "reportAuthority/r1",
      report("r1", "activity")["reportAuthority/r1"]
    );
    await hide("r1");
    await expect(putBack(MOD, "r0")).rejects.toMatchObject({
      code: "failed-precondition",
    });
    await putBack(OWNER, "r0");
    expect(get(POST)).not.toHaveProperty("photos");
  });

  it("a later report of it, for something else, is any other report", async () => {
    use(world("comment"));
    await hide();
    await putBack();
    for (const [path, data] of Object.entries(
      report("r2", "comment", ORDINARY, { childSafety: undefined })
    ))
      db.data.set(path, data);
    await hide("r2");
    expect(get("reportAuthority/r2")).not.toHaveProperty("kept");
    await putBack(MOD, "r2");
    expect(get(COMMENT).text).toBe(WORDS);
  });
});

describe("on the moderation page", () => {
  it("is listed with its words, and no picture nor the address of one", async () => {
    use(world("activity"));
    await hide();
    const [row] = await listed();
    expect(row).toMatchObject({
      id: "r1",
      by: "admin",
      target: { caption: WORDS },
      photo: null,
      hiddenAt: NOW,
      expiresAt: NOW + kept.KEEP_DAYS * DAY,
      kept: {
        pictures: 4,
        putBack: "owner",
        putBackAt: null,
        folder: "kept-reports/r1/",
      },
    });
    expect(JSON.stringify(row)).not.toMatch(/firebasestorage|\.jpg/);
    // Where it is, is for the owner.
    expect((await listed(MOD))[0].kept).not.toHaveProperty("folder");
  });

  it("says so on every report of the same thing, and on no other", async () => {
    use({
      ...world("activity"),
      ...report("r2", "activity", ORDINARY, { childSafety: undefined }),
      ...report("r3", "comment", ORDINARY, { childSafety: undefined }),
    });
    const { reports } = await listPendingReports.run({}, MOD);
    expect(
      Object.fromEntries(reports.map((r) => [r.reportId, r.childSafety]))
    ).toEqual({ r1: true, r2: true, r3: false });
  });

  it("does not push what was hidden lately off the list", async () => {
    const old = Object.fromEntries(
      Array.from({ length: hold.LIST_PAGE }, (_, i) => [
        `reportAuthority/k${i}`,
        {
          ...report("k", "segment")["reportAuthority/k"],
          kept: { by: "mod", at: ago(9), from: [] },
          expiresAt: new Date(NOW + 300 * DAY),
        },
      ])
    );
    use(
      world("comment", {
        ...old,
        ...report("r1", "comment", ORDINARY, { childSafety: undefined }),
      })
    );
    await hide();
    const rows = await listed();
    expect(rows).toHaveLength(hold.LIST_PAGE + 1);
    expect(rows.filter((row) => !row.kept)).toHaveLength(1);
  });

  it("a waiting report of the same post shows no picture of it any more", async () => {
    use(
      world(
        "activity",
        report("r2", "activity", ORDINARY, { childSafety: undefined })
      )
    );
    await hide("r1");
    const { reports } = await listPendingReports.run({}, MOD);
    expect(reports.map((r) => [r.reportId, r.target.photos])).toEqual([
      ["r2", []],
    ]);
  });
});

describe("when something goes wrong part way", () => {
  beforeEach(() => vi.spyOn(console, "error").mockImplementation(() => {}));

  it("the decision stands, the links are closed, and the job moves the files", async () => {
    use(world("activity"));
    bucket.hooks.beforeCopy = () => {
      throw Object.assign(new Error("unavailable"), { code: 503 });
    };
    await expect(hide()).resolves.toEqual({ ok: true });
    expect(get(POST)).toMatchObject({ flagged: true });
    for (const file of KINDS.activity.files)
      expect(bucket.files.get(file).custom).not.toHaveProperty(
        "firebaseStorageDownloadTokens"
      );
    expect((await listed())[0].kept.pictures).toBeNull();

    bucket.hooks.beforeCopy = undefined;
    // Not while the call that decided may still be at it.
    await job(LEFT_MS - 1);
    expect(pictures()).toEqual([]);
    await job(LEFT_MS);
    expect(pictures()).toHaveLength(4);
    await expectClosed(KINDS.activity.files);
    expect((await listed())[0].kept.pictures).toBe(4);
  });

  it("the author deletes the post first: its files are locked, not deleted", async () => {
    use(world("activity"));
    bucket.hooks.beforeCopy = () => {
      throw new Error("unavailable");
    };
    await hide();
    bucket.hooks.beforeCopy = undefined;
    await run(async () => db.data.delete(POST));
    expect(pictures()).toHaveLength(4);
    expect((await listed())[0].target.caption).toBe(WORDS);
  });

  it("a folder that will not go keeps its record, and holds up no other", async () => {
    use(
      world(
        "activity",
        report("r2", "comment", ORDINARY, { childSafety: undefined })
      )
    );
    await hide("r1");
    await hide("r2");
    bucket.hooks.beforeDeleteFiles = (prefix) => {
      if (prefix.startsWith("kept-reports/")) throw new Error("unavailable");
    };
    await job(kept.KEEP_DAYS * DAY);
    expect(get("reportAuthority/r1")).toBeDefined();
    expect(get("reportAuthority/r2")).toBeUndefined();
    bucket.hooks.beforeDeleteFiles = undefined;
    await job(kept.KEEP_DAYS * DAY);
    expect(get("reportAuthority/r1")).toBeUndefined();
    expect(inFolder()).toEqual([]);
  });
});

describe("the person who wrote it", () => {
  it("deletes the hidden post, and nothing of what is kept goes", async () => {
    use(world("activity"));
    await hide();
    const before = inFolder();
    await run(async () => db.data.delete(POST));
    expect(inFolder()).toEqual(before);
    expect((await listed())[0]).toMatchObject({ target: { caption: WORDS } });
  });

  it("deletes their account, and all of it goes at once", async () => {
    use(world("activity"));
    await hide();
    await run(() =>
      cleanupSocial({
        firestore: db,
        uid: "writer",
        now: NOW,
        checkpoint: async () => {},
      })
    );
    expect(get("reportAuthority/r1")).toBeUndefined();
    expect(inFolder()).toEqual([]);
  });

  it("deletes it while the files are moving, and none is left behind", async () => {
    use(world("space_post"));
    bucket.hooks.beforeCopy = () => {
      db.data.delete("reportAuthority/r1");
    };
    await hide();
    expect(inFolder()).toEqual([]);
  });
});

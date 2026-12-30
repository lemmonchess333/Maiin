/**
 * The packet 14 report callables, driven through `.run(data, context)`.
 * The heavy target-resolution / authority logic lives in
 * reportTargets.test.js (pure) and the emulator integration lane; this file
 * pins the wiring around it:
 *
 *   - createReport rejects an unauthenticated call BEFORE doing any work.
 *   - createReport stores the report and its authority, THEN emails the
 *     owner (MODERATION_ALERT_EMAIL) through Resend; a failed or hung email
 *     never fails the report, and a report that failed to store sends none.
 *   - listPendingReports says which reports Hide content can act on.
 *   - resolveReport's Hide content removes each kind of content: an activity
 *     made private, a comment or Space comment deleted with its parent's
 *     count, a space post deleted with its likes and comments.
 *   - resolveReport's Restrict user writes the restriction, and the
 *     moderation page's Lift takes it off again (S4e).
 *
 * Firestore is the in-memory double (helpers/memoryFirestore.cjs), put
 * behind `admin.firestore()` for the duration of a test; the rate limiter
 * and the deletion lock are swapped on their module objects (index.js calls
 * both through the module). Resend is mocked at `fetch`.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

// firebase-functions/v1 refuses to construct triggers without a project id.
process.env.GCLOUD_PROJECT = process.env.GCLOUD_PROJECT || "demo-tropos";

const admin = require("../lib/adminSdk");
const rateLimiter = require("../rateLimiter");
const accountDeletionLocks = require("../lib/accountDeletionLocks");
const { memoryFirestore } = require("./helpers/memoryFirestore.cjs");
const {
  createReport,
  listPendingReports,
  resolveReport,
  listRestrictedUsers,
  liftRestriction,
} = require("../index");

const realIsRateLimited = rateLimiter.isRateLimited;
const realActorLock = accountDeletionLocks.assertCallableActorNotDeleting;

/** Point admin.firestore() at an in-memory database. FieldValue sentinels
 *  become plain markers so stored values read back as data. */
function useMemoryFirestore(seed) {
  const db = memoryFirestore(seed);
  const ns = Object.assign(() => db, admin.firestore, {
    FieldValue: {
      serverTimestamp: () => "SERVER_TS",
      increment: (n) => ({ increment: n }),
    },
  });
  Object.defineProperty(admin, "firestore", {
    value: ns,
    configurable: true,
    writable: true,
  });
  return db;
}

beforeEach(() => {
  rateLimiter.isRateLimited = async () => false;
  accountDeletionLocks.assertCallableActorNotDeleting = async () => {};
});

afterEach(() => {
  // The own property shadowed firebase-admin's prototype getter.
  delete admin.firestore;
  rateLimiter.isRateLimited = realIsRateLimited;
  accountDeletionLocks.assertCallableActorNotDeleting = realActorLock;
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("createReport — auth precedence", () => {
  it("rejects an unauthenticated call with unauthenticated", async () => {
    await expect(createReport.run({}, {})).rejects.toMatchObject({
      code: "unauthenticated",
    });
  });
});

const SPACE = "spaces/runners/posts/p1";
const SPACE_COMMENT = `${SPACE}/comments/c1`;

function spaceCommentSeed() {
  return {
    [SPACE]: {
      authorId: "poster",
      body: "First run of the block.",
      commentCount: 2,
    },
    [SPACE_COMMENT]: {
      authorId: "commenter",
      authorName: "Sam",
      text: "rude words",
    },
  };
}

const REPORTER = { auth: { uid: "reporter-1" } };
const SPACE_COMMENT_REPORT = {
  targetType: "space_post_comment",
  targetId: "runners:p1:c1",
  category: "harassment",
  subReason: "Targeted insults or threats",
  freeformNote: "Third time this week.",
};

function storedReports(db) {
  return [...db.data.keys()].filter((k) => k.startsWith("reports/"));
}

describe("createReport — the alert to the owner", () => {
  beforeEach(() => {
    vi.stubEnv("RESEND_API_KEY", "re_test_key");
    vi.stubEnv("MODERATION_ALERT_EMAIL", "mod@troposfit.com");
    vi.stubEnv("PUBLIC_APP_BASE_URL", "https://troposfit.com/");
  });

  it("stores a Space comment report with its authority, then emails the owner", async () => {
    const db = useMemoryFirestore(spaceCommentSeed());
    let storedWhenEmailed = null;
    const fetchMock = vi.fn(async () => {
      storedWhenEmailed = storedReports(db).length;
      return { ok: true };
    });
    vi.stubGlobal("fetch", fetchMock);

    const { reportId } = await createReport.run(SPACE_COMMENT_REPORT, REPORTER);

    expect(db.data.get(`reports/${reportId}`)).toMatchObject({
      reporterId: "reporter-1",
      targetType: "space_post_comment",
      targetId: "runners:p1:c1",
      targetUid: "commenter",
      category: "harassment",
      freeformNote: "Third time this week.",
      status: "pending",
    });
    expect(db.data.get(`reportAuthority/${reportId}`)).toMatchObject({
      version: 1,
      targetType: "space_post_comment",
      targetUid: "commenter",
    });

    // One email, sent once the report was already stored.
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(storedWhenEmailed).toBe(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.resend.com/emails");
    expect(init.headers.Authorization).toBe("Bearer re_test_key");
    const body = JSON.parse(init.body);
    expect(body.to).toBe("mod@troposfit.com");
    expect(body.subject).toBe(
      "New report: Harassment or bullying (a comment on a space post)"
    );
    expect(body.html).toContain(
      "Harassment or bullying: Targeted insults or threats"
    );
    expect(body.html).toContain("A comment on a space post");
    expect(body.html).toContain("Third time this week.");
    expect(body.html).toContain(
      'href="https://lemmonchess333.github.io/Maiin/admin/moderation"'
    );
    // No uids in the email: they stay behind the admin gate.
    expect(body.html).not.toContain("commenter");
    expect(body.html).not.toContain("reporter-1");
  });

  it("sends to support@troposfit.com when MODERATION_ALERT_EMAIL is unset", async () => {
    vi.stubEnv("MODERATION_ALERT_EMAIL", "");
    useMemoryFirestore(spaceCommentSeed());
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchMock);

    await createReport.run(SPACE_COMMENT_REPORT, REPORTER);

    expect(JSON.parse(fetchMock.mock.calls[0][1].body).to).toBe(
      "support@troposfit.com"
    );
  });

  it("still files the report when the email fails", async () => {
    const db = useMemoryFirestore(spaceCommentSeed());
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Resend down")));

    const { reportId } = await createReport.run(SPACE_COMMENT_REPORT, REPORTER);

    expect(db.data.get(`reports/${reportId}`).status).toBe("pending");
  });

  it("still files the report when Resend never answers", async () => {
    vi.useFakeTimers();
    const db = useMemoryFirestore(spaceCommentSeed());
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise(() => {}))
    );

    const pending = createReport.run(SPACE_COMMENT_REPORT, REPORTER);
    await vi.advanceTimersByTimeAsync(10_000);
    const { reportId } = await pending;

    expect(db.data.get(`reports/${reportId}`).status).toBe("pending");
  });

  it("sends no email for a report that failed to store", async () => {
    const db = useMemoryFirestore(spaceCommentSeed());
    // The first auto id the in-memory database mints.
    db.failures.set(
      "create:reports/auto0000000000000001",
      new Error("commit failed")
    );
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      createReport.run(SPACE_COMMENT_REPORT, REPORTER)
    ).rejects.toThrow("commit failed");
    expect(storedReports(db)).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

const ADMIN = { auth: { uid: "admin-1" } };

function pendingReport(id, authority) {
  return {
    [`reports/${id}`]: {
      reporterId: "reporter-1",
      targetType: authority.targetType,
      targetId: authority.targetId,
      targetUid: authority.targetUid,
      reason: "harassment",
      category: "harassment",
      status: "pending",
      createdAt: 1,
    },
    [`reportAuthority/${id}`]: { version: 1, ...authority },
  };
}

/* A report, its hide and its block are one commit, safe to send again
   (lib/reportFiling.js). */
describe("createReport — with a hide and a block, and sent again", () => {
  const POST = "activities/act-1";
  const FOLLOW = "followers/poster/users/reporter-1";
  const BLOCK = "blocks/reporter-1/users/poster";
  const HIDDEN = "users/reporter-1/hiddenPosts/act-1";
  const REPORT = {
    targetType: "activity",
    targetId: "act-1",
    category: "harassment",
    subReason: "Targeted insults or threats",
    hideFromFeed: true,
    blockAuthor: true,
  };
  const seed = () => ({
    [POST]: { authorId: "poster", visibility: "followers", type: "run" },
    [FOLLOW]: { followedAt: 1 },
    "following/reporter-1/users/poster": { followedAt: 1 },
    "followers/reporter-1/users/poster": { followedAt: 1 },
    "following/poster/users/reporter-1": { followedAt: 1 },
    "followRequests/poster/users/reporter-1": { requestedAt: 1 },
    "followRequests/reporter-1/users/poster": { requestedAt: 1 },
    "followers/poster/users/bystander": { followedAt: 1 },
  });
  const edges = (db) =>
    [...db.data.keys()].filter((k) => /^follow/.test(k)).sort();
  let email;
  beforeEach(() => {
    vi.stubEnv("RESEND_API_KEY", "re_test_key");
    email = vi.fn(async () => ({ ok: true }));
    vi.stubGlobal("fetch", email);
  });

  it("files a followers-only post and blocks its author in one go", async () => {
    const db = useMemoryFirestore(seed());
    const answer = await createReport.run(REPORT, REPORTER);
    expect(answer).toEqual({
      reportId: expect.any(String),
      hidden: true,
      blocked: true,
    });
    expect(db.data.get(`reports/${answer.reportId}`)).toMatchObject({
      targetUid: "poster",
      status: "pending",
    });
    expect(db.data.get(BLOCK)).toEqual({ blockedAt: "SERVER_TS" });
    expect(db.data.get(HIDDEN)).toEqual({
      hiddenAt: "SERVER_TS",
      authorId: "poster",
    });
    // Neither follows the other any more; nobody else's follow is touched.
    expect(edges(db)).toEqual(["followers/poster/users/bystander"]);
  });

  it("answers a repeat with the first report, though the block ended the follow", async () => {
    const db = useMemoryFirestore(seed());
    const first = await createReport.run(REPORT, REPORTER);
    const before = structuredClone([...db.data]);
    expect(await createReport.run(REPORT, REPORTER)).toEqual(first);
    expect(storedReports(db)).toHaveLength(1);
    expect([...db.data]).toEqual(before);
    expect(email).toHaveBeenCalledTimes(1);
  });

  it("still blocks when only the repeat asks for it", async () => {
    const db = useMemoryFirestore(seed());
    const asked = { ...REPORT, hideFromFeed: false, blockAuthor: false };
    const first = await createReport.run(asked, REPORTER);
    expect(first).toMatchObject({ hidden: false, blocked: false });
    expect(db.data.has(BLOCK) || db.data.has(HIDDEN)).toBe(false);
    expect(edges(db)).toHaveLength(7);
    expect(await createReport.run(REPORT, REPORTER)).toEqual({
      reportId: first.reportId,
      hidden: true,
      blocked: true,
    });
    expect(db.data.has(BLOCK)).toBe(true);
    expect(storedReports(db)).toHaveLength(1);
  });

  it("spends none of the ten an hour on a repeat", async () => {
    const db = useMemoryFirestore(seed());
    const first = await createReport.run(REPORT, REPORTER);
    rateLimiter.isRateLimited = async () => true;
    expect((await createReport.run(REPORT, REPORTER)).reportId).toBe(
      first.reportId
    );
    await expect(
      createReport.run({ ...REPORT, freeformNote: "Again." }, REPORTER)
    ).rejects.toMatchObject({ code: "resource-exhausted" });
    expect(storedReports(db)).toHaveLength(1);
  });

  it.each([
    ["another reason", { subReason: "Hate speech" }, REPORTER],
    ["a note added", { freeformNote: "Third time." }, REPORTER],
    ["another person", {}, { auth: { uid: "bystander" } }],
  ])("%s is another report", async (_label, change, who) => {
    const db = useMemoryFirestore(seed());
    const asked = { ...REPORT, blockAuthor: false };
    await createReport.run(asked, REPORTER);
    await createReport.run({ ...asked, ...change }, who);
    expect(storedReports(db)).toHaveLength(2);
  });

  it("can be reported again once the first is settled", async () => {
    const db = useMemoryFirestore(seed());
    const asked = { ...REPORT, blockAuthor: false };
    const { reportId } = await createReport.run(asked, REPORTER);
    db.data.set(`reports/${reportId}`, {
      ...db.data.get(`reports/${reportId}`),
      status: "dismissed",
    });
    expect((await createReport.run(asked, REPORTER)).reportId).not.toBe(
      reportId
    );
    expect(storedReports(db)).toHaveLength(2);
  });

  it("leaves nothing behind when the commit fails", async () => {
    const db = useMemoryFirestore(seed());
    const before = structuredClone([...db.data]);
    db.failures.set(`set:${BLOCK}`, new Error("unavailable"));
    await expect(createReport.run(REPORT, REPORTER)).rejects.toThrow();
    expect([...db.data]).toEqual(before);
    expect(email).not.toHaveBeenCalled();
  });

  it("blocks and hides nothing for a post the reporter cannot see", async () => {
    const db = useMemoryFirestore(seed());
    await expect(
      createReport.run(REPORT, { auth: { uid: "stranger" } })
    ).rejects.toMatchObject({ code: "failed-precondition" });
    expect([...db.data.keys()].some((k) => k.includes("stranger/"))).toBe(
      false
    );
  });

  it("takes no block on an account being deleted, or on oneself", async () => {
    const db = useMemoryFirestore({
      ...seed(),
      "accountDeletionRequests/poster": { status: "running" },
    });
    expect(await createReport.run(REPORT, REPORTER)).toMatchObject({
      hidden: true,
      blocked: false,
    });
    expect(db.data.has(BLOCK)).toBe(false);

    const own = useMemoryFirestore(seed());
    expect(
      await createReport.run(REPORT, { auth: { uid: "poster" } })
    ).toMatchObject({ blocked: false });
    expect(own.data.has("blocks/poster/users/poster")).toBe(false);
  });

  it("never blocks a segment's maker, whom the reporter is not told", async () => {
    const db = useMemoryFirestore({
      "segments/hill": { name: "The hill" },
      "segmentOwners/hill": { uid: "maker" },
    });
    expect(
      await createReport.run(
        {
          targetType: "segment",
          targetId: "hill",
          category: "other",
          hideFromFeed: true,
          blockAuthor: true,
        },
        REPORTER
      )
    ).toEqual({
      reportId: expect.any(String),
      hidden: false,
      blocked: false,
    });
    expect([...db.data.keys()].some((k) => k.startsWith("blocks/"))).toBe(
      false
    );
  });
});

describe("createReport — how many alerts go", () => {
  beforeEach(() => {
    vi.stubEnv("RESEND_API_KEY", "re_test_key");
    vi.stubEnv("PUBLIC_APP_BASE_URL", "https://troposfit.com/");
    // The real limiter, over the in-memory database: the counts are the
    // thing under test.
    rateLimiter.isRateLimited = realIsRateLimited;
  });

  it("emails a reporter's first three in a day, and queues the rest without one", async () => {
    const db = useMemoryFirestore(spaceCommentSeed());
    const fetchMock = vi.fn(async () => ({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);

    for (let i = 0; i < 6; i++)
      await createReport.run(
        { ...SPACE_COMMENT_REPORT, freeformNote: `Time ${i + 1}.` },
        REPORTER
      );

    expect(storedReports(db)).toHaveLength(6);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("counts a reporter's urgent reports apart, so ordinary ones hold none back", async () => {
    useMemoryFirestore(spaceCommentSeed());
    const fetchMock = vi.fn(async () => ({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);
    const urgent = {
      ...SPACE_COMMENT_REPORT,
      category: "inappropriate",
      subReason: "Intimate image shared without consent",
    };

    // A note of its own makes each a new report: the same one sent again is
    // filed once.
    const noted = (report, i) => ({ ...report, freeformNote: `Time ${i}.` });
    for (let i = 0; i < 4; i++)
      await createReport.run(noted(SPACE_COMMENT_REPORT, i), REPORTER);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    for (let i = 0; i < 4; i++)
      await createReport.run(noted(urgent, i), REPORTER);
    expect(fetchMock).toHaveBeenCalledTimes(6);
    expect(JSON.parse(fetchMock.mock.calls[3][1].body).subject).toBe(
      "Urgent report: Intimate image shared without consent (a comment on a space post)"
    );
  });

  it("says the day's last alert is the last, and sends none after it", async () => {
    const now = Date.now();
    const db = useMemoryFirestore({
      ...spaceCommentSeed(),
      // Everyone's alerts today (the UTC day), one short of the day's number.
      [`rateLimits/reportalert_all_${new Date(now).toISOString().slice(0, 10)}`]:
        { count: 49 },
    });
    const fetchMock = vi.fn(async () => ({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);

    await createReport.run(SPACE_COMMENT_REPORT, REPORTER);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).html).toContain(
      "This is the last alert until midnight UTC, except for urgent reports."
    );

    await createReport.run(SPACE_COMMENT_REPORT, {
      auth: { uid: "reporter-2" },
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(storedReports(db)).toHaveLength(2);
  });
});

describe("createReport — an urgent report's alert", () => {
  const URGENT = {
    ...SPACE_COMMENT_REPORT,
    category: "inappropriate",
    subReason: "Child safety",
  };
  const today = () => new Date().toISOString().slice(0, 10);
  const from = (uid) => ({ auth: { uid } });
  let fetchMock;

  beforeEach(() => {
    vi.stubEnv("RESEND_API_KEY", "re_test_key");
    rateLimiter.isRateLimited = realIsRateLimited;
    fetchMock = vi.fn(async () => ({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);
  });

  it("goes out when ordinary reports have used up everyone's day", async () => {
    useMemoryFirestore(spaceCommentSeed());
    // Seventeen accounts, three each: the day's fifty.
    for (let i = 0; i < 51; i++)
      await createReport.run(
        { ...SPACE_COMMENT_REPORT, freeformNote: `Time ${i}.` },
        from(`reporter-${Math.floor(i / 3)}`)
      );
    expect(fetchMock).toHaveBeenCalledTimes(50);

    await createReport.run(URGENT, from("someone-else"));
    expect(fetchMock).toHaveBeenCalledTimes(51);
    expect(JSON.parse(fetchMock.mock.calls[50][1].body).subject).toMatch(
      /^Urgent report: Child safety/
    );
  });

  it("has a day's number of its own, and says when it is the last", async () => {
    useMemoryFirestore({
      ...spaceCommentSeed(),
      [`rateLimits/reportalert_urgent_${today()}`]: { count: 49 },
    });
    await createReport.run(URGENT, from("reporter-1"));
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).html).toContain(
      "This is the last urgent alert until midnight UTC."
    );
    await createReport.run(URGENT, from("reporter-2"));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    // An ordinary report still has its own.
    await createReport.run(SPACE_COMMENT_REPORT, from("reporter-3"));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe("listPendingReports — what Hide content can act on", () => {
  beforeEach(() => vi.stubEnv("ADMIN_UIDS", "admin-1"));

  it("marks a Space comment hideable and a profile not", async () => {
    useMemoryFirestore({
      ...spaceCommentSeed(),
      "users/u9/public/profile": { displayName: "Dana" },
      ...pendingReport("r1", {
        targetType: "space_post_comment",
        targetId: "runners:p1:c1",
        targetUid: "commenter",
      }),
      ...pendingReport("r2", {
        targetType: "user",
        targetId: "u9",
        targetUid: "u9",
      }),
    });

    const { reports } = await listPendingReports.run({}, ADMIN);
    const byId = Object.fromEntries(reports.map((r) => [r.reportId, r]));

    expect(byId.r1).toMatchObject({
      targetType: "space_post_comment",
      targetActionable: true,
      targetHideable: true,
      target: { text: "rude words", authorName: "Sam" },
    });
    expect(byId.r2).toMatchObject({
      targetType: "user",
      targetActionable: true,
      targetHideable: false,
    });
  });
});

describe("listPendingReports — the order", () => {
  it("puts urgent reports above the rest, each part as it was read", async () => {
    vi.stubEnv("ADMIN_UIDS", "admin-1");
    const profile = (uid) => ({
      targetType: "user",
      targetId: uid,
      targetUid: uid,
    });
    const db = useMemoryFirestore({
      ...pendingReport("r1", profile("u1")),
      ...pendingReport("r2", profile("u2")),
      ...pendingReport("r3", profile("u3")),
      ...pendingReport("r4", profile("u4")),
    });
    for (const [id, subReason] of [
      ["r2", "Intimate image shared without consent"],
      ["r3", "Sexual or explicit"],
      ["r4", "Child safety"],
    ])
      db.data.set(`reports/${id}`, {
        ...db.data.get(`reports/${id}`),
        subReason,
      });

    const { reports } = await listPendingReports.run({}, ADMIN);
    expect(reports.map((r) => r.reportId)).toEqual(["r2", "r4", "r1", "r3"]);
  });

  it("lists an urgent report however many ordinary ones are ahead of it", async () => {
    vi.stubEnv("ADMIN_UIDS", "admin-1");
    // The test database reads in the order of the ids, so the urgent ones
    // are past the page, and the first of the ordinary ones are on it.
    const ids = Array.from({ length: 60 }, (_, i) => `a${10 + i}`);
    const seed = {};
    for (const id of [...ids, "z1", "z2", "z3"])
      Object.assign(
        seed,
        pendingReport(id, { targetType: "user", targetId: id, targetUid: id })
      );
    const db = useMemoryFirestore(seed);
    const set = (id, more) =>
      db.data.set(`reports/${id}`, {
        ...db.data.get(`reports/${id}`),
        ...more,
      });
    set("z1", { subReason: "Child safety" });
    set("z2", { subReason: "Child safety", status: "resolved" });
    set("z3", { subReason: "Intimate image shared without consent" });
    // One on both reads is listed once.
    set("a10", { subReason: "Child safety" });

    const { reports } = await listPendingReports.run({}, ADMIN);
    expect(reports.map((r) => r.reportId)).toEqual([
      "a10",
      "z1",
      "z3",
      ...ids.slice(1, 50),
    ]);
  });

  it("still shows the queue when the urgent ones can't be read on their own", async () => {
    vi.stubEnv("ADMIN_UIDS", "admin-1");
    const db = useMemoryFirestore(
      pendingReport("r1", {
        targetType: "user",
        targetId: "u1",
        targetUid: "u1",
      })
    );
    const collection = db.collection;
    db.collection = (name) => {
      const query = collection(name);
      if (name !== "reports") return query;
      const where = query.where;
      query.where = (field, ...rest) => {
        if (field !== "subReason") return where(field, ...rest);
        return {
          limit: () => ({ get: () => Promise.reject(new Error("no index")) }),
        };
      };
      return query;
    };
    const { reports } = await listPendingReports.run({}, ADMIN);
    expect(reports.map((r) => r.reportId)).toEqual(["r1"]);
  });
});

describe("resolveReport — Hide content", () => {
  beforeEach(() => vi.stubEnv("ADMIN_UIDS", "admin-1"));

  it("deletes a reported Space comment and takes it off the post's count", async () => {
    const db = useMemoryFirestore({
      ...spaceCommentSeed(),
      ...pendingReport("r1", {
        targetType: "space_post_comment",
        targetId: "runners:p1:c1",
        targetUid: "commenter",
      }),
    });

    await expect(
      resolveReport.run({ reportId: "r1", hideActivity: true }, ADMIN)
    ).resolves.toEqual({ ok: true });

    expect(db.data.has(SPACE_COMMENT)).toBe(false);
    expect(db.data.get(SPACE).commentCount).toEqual({ increment: -1 });
    expect(db.data.get("reports/r1")).toMatchObject({
      status: "resolved",
      resolvedBy: "admin-1",
      hideAppliedByAdmin: true,
      hideOutcome: "deleted",
      targetResolution: "revalidated",
    });
  });

  it("deletes a reported activity comment and takes it off the activity's count", async () => {
    const db = useMemoryFirestore({
      "activities/a1": {
        authorId: "author-9",
        visibility: "public",
        commentCount: 4,
      },
      "comments/a1/items/c1": { authorId: "commenter", text: "rude words" },
      ...pendingReport("r1", {
        targetType: "comment",
        targetId: "a1:c1",
        targetUid: "commenter",
      }),
    });

    await resolveReport.run({ reportId: "r1", hideActivity: true }, ADMIN);

    expect(db.data.has("comments/a1/items/c1")).toBe(false);
    expect(db.data.get("activities/a1").commentCount).toEqual({
      increment: -1,
    });
    expect(db.data.get("reports/r1").hideOutcome).toBe("deleted");
  });

  it("deletes a reported space post with its likes and comments", async () => {
    const db = useMemoryFirestore({
      ...spaceCommentSeed(),
      [`${SPACE}/likes/u2`]: { createdAt: 1 },
      "spaces/runners/posts/p2": { authorId: "someone", body: "Keep me." },
      ...pendingReport("r1", {
        targetType: "space_post",
        targetId: "runners:p1",
        targetUid: "poster",
      }),
    });

    await resolveReport.run({ reportId: "r1", hideActivity: true }, ADMIN);

    const left = [...db.data.keys()].filter((k) => k.startsWith("spaces/"));
    expect(left).toEqual(["spaces/runners/posts/p2"]);
    expect(db.data.get("reports/r1").hideOutcome).toBe("deleted");
  });

  it("still makes a reported activity private rather than deleting it", async () => {
    const db = useMemoryFirestore({
      "activities/a1": { authorId: "author-9", visibility: "public" },
      ...pendingReport("r1", {
        targetType: "activity",
        targetId: "a1",
        targetUid: "author-9",
      }),
    });

    await resolveReport.run({ reportId: "r1", hideActivity: true }, ADMIN);

    expect(db.data.get("activities/a1")).toMatchObject({
      visibility: "private",
      flagged: true,
      flaggedBy: "admin",
      flaggedByAdminUid: "admin-1",
    });
    expect(db.data.get("reports/r1").hideOutcome).toBe("flagged-private");
  });

  it("refuses to hide a profile, and leaves the report pending", async () => {
    const db = useMemoryFirestore({
      "users/u9/public/profile": { displayName: "Dana" },
      ...pendingReport("r1", {
        targetType: "user",
        targetId: "u9",
        targetUid: "u9",
      }),
    });

    await expect(
      resolveReport.run({ reportId: "r1", hideActivity: true }, ADMIN)
    ).rejects.toMatchObject({ code: "invalid-argument" });
    expect(db.data.get("reports/r1").status).toBe("pending");
    expect(db.data.has("users/u9/public/profile")).toBe(true);
  });

  it("dismissing leaves the content where it is", async () => {
    const db = useMemoryFirestore({
      ...spaceCommentSeed(),
      ...pendingReport("r1", {
        targetType: "space_post_comment",
        targetId: "runners:p1:c1",
        targetUid: "commenter",
      }),
    });

    await resolveReport.run({ reportId: "r1", hideActivity: false }, ADMIN);

    expect(db.data.get("reports/r1").status).toBe("resolved");
    expect(db.data.get("reports/r1")).not.toHaveProperty("hideOutcome");
    expect(db.data.has(SPACE_COMMENT)).toBe(true);
    expect(db.data.get(SPACE).commentCount).toBe(2);
  });
});

describe("resolveReport — Restrict user (S4e)", () => {
  beforeEach(() => vi.stubEnv("ADMIN_UIDS", "admin-1"));

  it("restricts the reported account with the report, in one write", async () => {
    const db = useMemoryFirestore({
      ...spaceCommentSeed(),
      ...pendingReport("r1", {
        targetType: "space_post_comment",
        targetId: "runners:p1:c1",
        targetUid: "commenter",
      }),
    });

    await resolveReport.run(
      { reportId: "r1", hideActivity: false, restrictUser: true },
      ADMIN
    );

    expect(db.data.get("globalRestrictedUids/commenter")).toEqual({
      uid: "commenter",
      restrictedAt: "SERVER_TS",
      restrictionEndsAt: null,
      strikes: null,
      lastActionedReport: "r1",
    });
    expect(db.data.get("reports/r1")).toMatchObject({
      status: "resolved",
      restrictAppliedByAdmin: true,
      hideAppliedByAdmin: false,
    });
    // Restricting is not hiding: the comment stays until it is hidden.
    expect(db.data.has(SPACE_COMMENT)).toBe(true);
  });

  it("restricts nobody from a report the server cannot vouch for", async () => {
    const db = useMemoryFirestore({
      ...spaceCommentSeed(),
      "reports/r1": {
        reporterId: "reporter-1",
        targetUid: "commenter",
        status: "pending",
        createdAt: 1,
      },
    });

    await expect(
      resolveReport.run(
        { reportId: "r1", hideActivity: false, restrictUser: true },
        ADMIN
      )
    ).rejects.toMatchObject({ code: "failed-precondition" });
    expect(db.data.has("globalRestrictedUids/commenter")).toBe(false);
    expect(db.data.get("reports/r1").status).toBe("pending");
  });
});

describe("listRestrictedUsers and liftRestriction (S4e)", () => {
  /* Lift reads the account's sign-ins to forget the identities a deleted
     restricted account left (S4e, STATUS 2026-10-20): an Auth stand-in,
     and the secret those identities are hashed with. */
  const SECRET = "test-secret-0123456789abcdef";
  beforeEach(() => {
    vi.stubEnv("ADMIN_UIDS", "admin-1");
    vi.stubEnv("BILLING_HMAC_SECRET", SECRET);
    Object.defineProperty(admin, "auth", {
      value: () => ({
        getUser: async (uid) => ({
          uid,
          email: `${uid}@example.com`,
          providerData: [],
        }),
      }),
      configurable: true,
      writable: true,
    });
  });
  afterEach(() => {
    // The own property shadowed firebase-admin's prototype getter.
    delete admin.auth;
  });

  const restricted = (uid, report) => ({
    [`globalRestrictedUids/${uid}`]: {
      uid,
      restrictedAt: "SERVER_TS",
      restrictionEndsAt: null,
      strikes: null,
      lastActionedReport: report,
    },
  });

  it("lists each restricted account with its report, and what of its name and photo is still up", async () => {
    useMemoryFirestore({
      ...restricted("u1", "r1"),
      ...restricted("u2", "r2"),
      "users/u1/public/profile": {
        displayName: "Dana",
        photoURL: "https://lh3.googleusercontent.com/a/dana",
      },
      // Taken off the profile, and not yet off everything u2 wrote.
      "users/u2/public/profile": { displayName: null, photoURL: "" },
      "users/u2/_engine/identityRemoval": { startedAt: 1 },
    });

    const { restricted: rows } = await listRestrictedUsers.run({}, ADMIN);

    expect(rows).toEqual([
      {
        uid: "u1",
        displayName: "Dana",
        hasPhoto: true,
        identityUnfinished: false,
        restrictedAt: null,
        lastActionedReport: "r1",
      },
      {
        uid: "u2",
        displayName: null,
        hasPhoto: false,
        identityUnfinished: true,
        restrictedAt: null,
        lastActionedReport: "r2",
      },
    ]);
  });

  it("lifts a restriction and records who lifted it on its report", async () => {
    const db = useMemoryFirestore({
      ...restricted("u1", "r1"),
      "reports/r1": { status: "resolved", resolvedBy: "admin-2" },
    });

    await expect(liftRestriction.run({ uid: "u1" }, ADMIN)).resolves.toEqual({
      ok: true,
      lifted: true,
    });

    expect(db.data.has("globalRestrictedUids/u1")).toBe(false);
    expect(db.data.get("reports/r1")).toEqual({
      status: "resolved",
      resolvedBy: "admin-2",
      restrictionLiftedBy: "admin-1",
      restrictionLiftedAt: "SERVER_TS",
    });
    // A second tap finds nothing to lift and changes nothing.
    await expect(liftRestriction.run({ uid: "u1" }, ADMIN)).resolves.toEqual({
      ok: true,
      lifted: false,
    });
  });

  it("forgets the identities that would restrict the account's next one", async () => {
    const { computeBillingHash } = require("../lib/billingIdentityHash");
    const kept = `restrictedIdentities/${computeBillingHash(
      "restriction-email",
      "u1@example.com",
      SECRET
    )}`;
    const db = useMemoryFirestore({
      ...restricted("u1", "r1"),
      [kept]: { reason: "restricted-account-deleted" },
      "restrictedIdentities/someone-else": {
        reason: "restricted-account-deleted",
      },
    });

    await liftRestriction.run({ uid: "u1" }, ADMIN);

    expect(db.data.has(kept)).toBe(false);
    expect(db.data.has("restrictedIdentities/someone-else")).toBe(true);
  });

  it("still lifts when the report has gone", async () => {
    const db = useMemoryFirestore(restricted("u1", "r-gone"));
    await liftRestriction.run({ uid: "u1" }, ADMIN);
    expect(db.data.has("globalRestrictedUids/u1")).toBe(false);
    expect(db.data.has("reports/r-gone")).toBe(false);
  });

  it("refuses anyone but an admin, and a malformed uid", async () => {
    const db = useMemoryFirestore(restricted("u1", "r1"));
    const someone = { auth: { uid: "someone" } };
    await expect(listRestrictedUsers.run({}, someone)).rejects.toMatchObject({
      code: "permission-denied",
    });
    await expect(
      liftRestriction.run({ uid: "u1" }, someone)
    ).rejects.toMatchObject({ code: "permission-denied" });
    await expect(liftRestriction.run({ uid: "u1" }, {})).rejects.toMatchObject({
      code: "unauthenticated",
    });
    for (const uid of ["", " u1", "a/b", "..", 7, undefined]) {
      await expect(liftRestriction.run({ uid }, ADMIN)).rejects.toMatchObject({
        code: "invalid-argument",
      });
    }
    expect(db.data.has("globalRestrictedUids/u1")).toBe(true);
  });
});

describe("a reported segment", () => {
  beforeEach(() => {
    vi.stubEnv("ADMIN_UIDS", "admin-1");
    vi.stubEnv("RESEND_API_KEY", "re_test_key");
    vi.stubEnv("PUBLIC_APP_BASE_URL", "https://troposfit.com/");
  });

  const effort = (uid, segmentId, runId) => ({
    [`users/${uid}/segmentEfforts/${runId}_${segmentId}_1`]: {
      uid,
      segmentId,
      runId,
      lap: 1,
      elapsedSeconds: 250,
    },
  });

  function segmentSeed() {
    return {
      "segments/hill": { name: "Common hill", lengthMeters: 800 },
      "segmentOwners/hill": { uid: "maker", sourceRunId: "r1" },
      "segments/hill/board/runner": { uid: "runner", elapsedSeconds: 240 },
      "users/maker/public/profile": { displayName: "Mo" },
      ...effort("maker", "hill", "r1"),
      ...effort("runner", "hill", "r9"),
      // Someone else's segment, which nothing here touches.
      "segments/lane": { name: "Back lane", lengthMeters: 500 },
      "segmentOwners/lane": { uid: "runner", sourceRunId: "r9" },
      ...effort("runner", "lane", "r9"),
    };
  }

  it("is filed against its maker, whom the reporter never names", async () => {
    const db = useMemoryFirestore(segmentSeed());
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("fetch", fetchMock);

    const { reportId } = await createReport.run(
      {
        targetType: "segment",
        targetId: "hill",
        category: "inappropriate",
        subReason: "Child safety",
      },
      REPORTER
    );

    expect(db.data.get(`reports/${reportId}`)).toMatchObject({
      targetType: "segment",
      targetId: "hill",
      targetUid: "maker",
      category: "inappropriate",
      subReason: "Child safety",
      status: "pending",
    });
    expect(db.data.get(`reportAuthority/${reportId}`)).toMatchObject({
      version: 1,
      targetType: "segment",
      targetUid: "maker",
    });
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.subject).toBe("Urgent report: Child safety (a segment)");
    expect(body.html).toContain("Inappropriate content: Child safety");
    expect(body.html).not.toContain("maker");
  });

  it("shows the moderator its name, its maker and the reporter's reason", async () => {
    const db = useMemoryFirestore({
      ...segmentSeed(),
      ...pendingReport("r1", {
        targetType: "segment",
        targetId: "hill",
        targetUid: "maker",
      }),
    });
    db.data.set("reports/r1", {
      ...db.data.get("reports/r1"),
      reason: "inappropriate",
      category: "inappropriate",
      subReason: "Promotes eating disorders",
    });

    const { reports } = await listPendingReports.run({}, ADMIN);

    expect(reports[0]).toMatchObject({
      targetType: "segment",
      targetUid: "maker",
      targetActionable: true,
      targetHideable: true,
      category: "inappropriate",
      subReason: "Promotes eating disorders",
      target: {
        authorId: "maker",
        authorName: "Mo",
        name: "Common hill",
        segmentId: "hill",
      },
    });
  });

  it("is removed as its maker's Delete removes it: everyone's times, its board, its owner", async () => {
    const db = useMemoryFirestore({
      ...segmentSeed(),
      ...pendingReport("r1", {
        targetType: "segment",
        targetId: "hill",
        targetUid: "maker",
      }),
    });

    await expect(
      resolveReport.run({ reportId: "r1", hideActivity: true }, ADMIN)
    ).resolves.toEqual({ ok: true });

    const keys = [...db.data.keys()];
    expect(keys.filter((k) => k.includes("hill"))).toEqual([]);
    // The other segment, and the runner's time on it, stay.
    expect(db.data.has("segments/lane")).toBe(true);
    expect(db.data.has("users/runner/segmentEfforts/r9_lane_1")).toBe(true);
    expect(db.data.get("reports/r1")).toMatchObject({
      status: "resolved",
      hideAppliedByAdmin: true,
      hideOutcome: "deleted",
      restrictAppliedByAdmin: false,
    });
    // Removing the segment is not restricting its maker.
    expect(db.data.has("globalRestrictedUids/maker")).toBe(false);
  });

  it("still resolves when the sweep after the commit fails", async () => {
    const db = useMemoryFirestore({
      ...segmentSeed(),
      ...pendingReport("r1", {
        targetType: "segment",
        targetId: "hill",
        targetUid: "maker",
      }),
    });
    db.failures.set(
      "delete:segmentOwners/hill",
      new Error("cleanup unavailable")
    );

    await expect(
      resolveReport.run({ reportId: "r1", hideActivity: true }, ADMIN)
    ).resolves.toEqual({ ok: true });
    expect(db.data.has("segments/hill")).toBe(false);
    expect(db.data.get("reports/r1").status).toBe("resolved");
  });

  it("restricts its maker, and leaves the segment until it is removed", async () => {
    const db = useMemoryFirestore({
      ...segmentSeed(),
      ...pendingReport("r1", {
        targetType: "segment",
        targetId: "hill",
        targetUid: "maker",
      }),
    });

    await resolveReport.run(
      { reportId: "r1", hideActivity: false, restrictUser: true },
      ADMIN
    );

    expect(db.data.get("globalRestrictedUids/maker")).toMatchObject({
      uid: "maker",
      lastActionedReport: "r1",
    });
    expect(db.data.has("segments/hill")).toBe(true);
    expect(db.data.has("users/runner/segmentEfforts/r9_hill_1")).toBe(true);
  });
});

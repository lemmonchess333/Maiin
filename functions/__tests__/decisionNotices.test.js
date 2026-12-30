/**
 * What a moderator's decision says to the person it is about, and to whoever
 * reported it (lib/decisionNotices.js), through the callables and the hourly job against
 * the in-memory database.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import fc from "fast-check";

const require = createRequire(import.meta.url);
process.env.GCLOUD_PROJECT ||= "demo-tropos";

const admin = require("../lib/adminSdk");
const rateLimiter = require("../rateLimiter");
const locks = require("../lib/accountDeletionLocks");
const hold = require("../lib/moderationHold");
const restrictedIdentities = require("../lib/restrictedIdentities");
const { SOCIAL_PUSH_TYPES } = require("../lib/socialPush");
const { URGENT_SUB_REASONS } = require("../lib/reportTargets");
const { LEFT_MS } = require("../lib/decisionFinish");
const notices = require("../lib/decisionNotices");
const { NOTIFICATION_MESSAGE_MAX } = require("../lib/identityResync");
const {
  fieldDelete,
  increment,
  memoryFirestore,
} = require("./helpers/memoryFirestore.cjs");
const { memoryBucket } = require("./helpers/memoryBucket.cjs");
const {
  decideHiddenContent,
  hourlyHeldPostSweep,
  liftRestriction,
  listHiddenContent,
  listPendingReports,
  listRestrictedUsers,
  removeProfileIdentity,
  resolveReport,
} = require("../index");

const DAY = 86_400_000;
const NOW = Date.UTC(2027, 2, 1, 12);
const as = (uid) => ({ auth: { uid, token: { email_verified: true } } });
const MOD = as("mod");
const ASK =
  "Think we got this wrong? Email support@troposfit.com within 30 days and we’ll look again.";

const KINDS = {
  activity: {
    id: "a1",
    path: "activities/a1",
    doc: { visibility: "public", caption: "the words" },
    theirs: "your post",
  },
  comment: {
    id: "a2:c1",
    path: "comments/a2/items/c1",
    doc: { text: "the words" },
    theirs: "your comment",
  },
  space_post: {
    id: "runners:p1",
    path: "spaces/runners/posts/p1",
    doc: { title: "the words", body: "more of them" },
    theirs: "your post",
  },
  space_post_comment: {
    id: "runners:p2:c1",
    path: "spaces/runners/posts/p2/comments/c1",
    doc: { text: "the words" },
    theirs: "your comment",
  },
  segment: {
    id: "hill",
    path: "segments/hill",
    doc: { name: "the words" },
    theirs: "your segment",
  },
};

const report = (id, targetType, more = {}) => {
  const target = {
    targetType,
    targetId: KINDS[targetType]?.id ?? "writer",
    targetUid: "writer",
  };
  return {
    [`reports/${id}`]: {
      reporterId: "reader",
      ...target,
      category: "harassment",
      subReason: "Targeted insults or threats",
      freeformNote: "a private note",
      status: "pending",
      createdAt: new Date(NOW),
      ...more,
    },
    [`reportAuthority/${id}`]: {
      version: 1,
      ...target,
      issuedAt: new Date(NOW),
      reported: { ...KINDS[targetType]?.doc, photos: [] },
    },
  };
};
const world = (...parts) =>
  Object.assign(
    {
      "users/owner": {},
      "users/mod": {},
      "users/reader": { displayName: "Robin" },
      "users/poster": {},
      "users/mod/_engine/moderator": { role: "moderator" },
      "users/writer": { displayName: "Sam", photoURL: "https://x/y.jpg" },
      "users/writer/public/profile": {
        displayName: "Sam",
        photoURL: "https://x/y.jpg",
      },
      "activities/a2": { authorId: "poster", commentCount: 1 },
      "spaces/runners/posts/p2": { authorId: "poster", commentCount: 1 },
      "segmentOwners/hill": { uid: "writer" },
      ...Object.fromEntries(
        Object.values(KINDS).map(({ path, doc }) => [
          path,
          { authorId: "writer", authorName: "Sam", ...doc },
        ])
      ),
    },
    ...parts
  );

const real = {
  isRateLimited: rateLimiter.isRateLimited,
  actorLock: locks.assertCallableActorNotDeleting,
  forget: restrictedIdentities.forgetRestrictedIdentities,
  storage: Object.getOwnPropertyDescriptor(admin, "storage"),
  auth: Object.getOwnPropertyDescriptor(admin, "auth"),
};
/** The handle index.js took when it was loaded, for its scheduled jobs. */
const handle = admin.firestore();
let db;
let clock;

function use(seed) {
  db = memoryFirestore(structuredClone(seed));
  for (const method of ["doc", "collection", "runTransaction"])
    vi.spyOn(handle, method).mockImplementation((...args) =>
      db[method](...args)
    );
  Object.defineProperty(admin, "firestore", {
    value: Object.assign(() => db, admin.firestore, {
      FieldValue: {
        serverTimestamp: () => new Date(clock),
        increment,
        delete: fieldDelete,
      },
    }),
    configurable: true,
    writable: true,
  });
}

beforeEach(() => {
  clock = NOW;
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  rateLimiter.isRateLimited = async () => false;
  locks.assertCallableActorNotDeleting = async () => {};
  restrictedIdentities.forgetRestrictedIdentities = async () => {};
  vi.stubEnv("ADMIN_UIDS", "owner");
  const bucket = memoryBucket("made-up.appspot.com", {});
  Object.defineProperty(admin, "storage", {
    value: () => ({ bucket: () => bucket }),
    configurable: true,
    writable: true,
  });
  Object.defineProperty(admin, "auth", {
    value: () => ({}),
    configurable: true,
    writable: true,
  });
});
afterEach(() => {
  vi.useRealTimers();
  delete admin.firestore;
  for (const name of ["storage", "auth"]) {
    delete admin[name];
    if (real[name]) Object.defineProperty(admin, name, real[name]);
  }
  rateLimiter.isRateLimited = real.isRateLimited;
  locks.assertCallableActorNotDeleting = real.actorLock;
  restrictedIdentities.forgetRestrictedIdentities = real.forget;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const pass = (ms) => {
  clock += ms;
  vi.setSystemTime(clock);
};
const get = (path) => db.data.get(path);
/** What a person's tray holds from a decision, by row. */
const tray = (uid = "writer") =>
  [...db.data]
    .filter(([path]) => path.startsWith(`notifications/${uid}/items/`))
    .map(([, row]) => row)
    .filter((row) => row.type === "moderation_decision");
const said = (uid) => tray(uid).map((row) => row.message);

const hide = (reportId = "r1") =>
  resolveReport.run({ reportId, hideActivity: true }, MOD);
const restrict = (reportId = "r1") =>
  resolveReport.run({ reportId, restrictUser: true }, MOD);
const decide = (decision, id = "r1") =>
  decideHiddenContent.run({ id, decision }, MOD);
const removeIdentity = (args = {}) =>
  removeProfileIdentity.run({ uid: "writer", ...args }, MOD);
const queue = async () => (await listPendingReports.run({}, MOD)).reports;

describe.each(Object.entries(KINDS))("a hidden %s", (targetType, kind) => {
  it("tells the person who wrote it what went, why, and how to ask again", async () => {
    use(world(report("r1", targetType)));
    await hide();
    expect(tray()).toEqual([
      expect.objectContaining({
        type: "moderation_decision",
        message: `We took down ${kind.theirs} “the words”. It broke our rules on harassment. ${ASK}`,
        read: false,
      }),
    ]);
    // From nobody, and nothing of who reported it or what they wrote.
    expect(tray()[0]).not.toHaveProperty("fromUserId");
    expect(JSON.stringify(tray())).not.toMatch(/reader|Robin|private note/);
  });

  it("says in the same row that it is back", async () => {
    use(world(report("r1", targetType)));
    await hide();
    await decide("put-back");
    await decide("put-back");
    expect(said()).toEqual([
      `We looked again, and ${kind.theirs} “the words” is back up. Sorry about that.`,
    ]);
  });

  it.each(URGENT_SUB_REASONS)(
    "says nothing about it for %s",
    async (reason) => {
      use(world(report("r1", targetType, { subReason: reason })));
      expect(await queue()).toMatchObject([{ writerTold: false }]);
      await hide();
      await decide("put-back").catch(() => {});
      expect(said()).toEqual([]);
    }
  );
});

describe("one decision, one row", () => {
  it("is not sent again by another report of the same thing, or by a retry", async () => {
    use(world(report("r1", "comment"), report("r2", "comment")));
    await hide("r1");
    const [first] = tray();
    pass(DAY);
    await restrict("r2");
    db.doc("reportAuthority/r1").update(hold.unfinished(clock - LEFT_MS));
    await hourlyHeldPostSweep.run({});
    expect(tray()).toContainEqual(first);
    expect(said().filter((words) => words.includes("comment “"))).toHaveLength(
      1
    );
    expect(get("reportAuthority/r1")).not.toHaveProperty("unfinishedSince");
  });

  it("is sent by the hourly job when the callable could not", async () => {
    use(world(report("r1", "comment")));
    const doc = db.doc;
    db.doc = (path) =>
      path.startsWith("reports/") && get("reportAuthority/r1").takenDown
        ? { ...doc(path), get: () => Promise.reject(new Error("offline")) }
        : doc(path);
    await expect(hide()).resolves.toEqual({ ok: true });
    expect(said()).toEqual([]);
    db.doc = doc;
    pass(LEFT_MS);
    await hourlyHeldPostSweep.run({});
    expect(said()).toHaveLength(1);
  });

  it("is told again when the same thing is taken down a second time", async () => {
    use(world(report("r1", "comment"), report("r2", "comment")));
    await hide("r1");
    await decide("put-back", "r1");
    await hide("r2");
    expect(said()).toEqual([
      expect.stringMatching(/^We took down your comment/),
    ]);
    // Finishing the first again, late, does not say it is back.
    db.doc("reportAuthority/r1").update(hold.unfinished(clock));
    pass(LEFT_MS);
    await hourlyHeldPostSweep.run({});
    expect(said()).toEqual([
      expect.stringMatching(/^We took down your comment/),
    ]);
  });

  it("says a feed post hidden through two reports is back, whichever is put back", async () => {
    use(world(report("r1", "activity"), report("r2", "activity")));
    await hide("r1");
    await hide("r2");
    await decide("put-back", "r2");
    expect(said()).toEqual([expect.stringMatching(/is back up/)]);
  });

  it("is never told when a dismissed report changed nothing", async () => {
    use(world(report("r1", "comment")));
    await resolveReport.run({ reportId: "r1", hideActivity: false }, MOD);
    expect(said()).toEqual([]);
  });

  it("does not push", () => {
    expect([...SOCIAL_PUSH_TYPES]).not.toContain(notices.DECISION_TYPE);
  });
});

describe("while something urgent is reported about the same thing", () => {
  const URGENT = { subReason: "Someone in danger" };
  const cases = [
    ["another report of it waits", report("r2", "comment", URGENT), false],
    ["their profile is reported", report("r2", "user", URGENT), false],
    [
      "that was acted on last week",
      report("r2", "comment", {
        ...URGENT,
        status: "resolved",
        restrictAppliedByAdmin: true,
        resolvedAt: new Date(NOW - 7 * DAY),
      }),
      false,
    ],
    [
      "that was dismissed",
      report("r2", "comment", {
        ...URGENT,
        status: "resolved",
        hideAppliedByAdmin: false,
        restrictAppliedByAdmin: false,
        resolvedAt: new Date(NOW),
      }),
      true,
    ],
    [
      "that was undone",
      report("r2", "comment", {
        ...URGENT,
        status: "resolved",
        hideAppliedByAdmin: true,
        hideUndoneBy: "owner",
        resolvedAt: new Date(NOW),
      }),
      true,
    ],
    ["something else of theirs is", report("r2", "space_post", URGENT), true],
  ];

  it.each(cases)("%s", async (_name, other, told) => {
    use(world(report("r1", "comment"), other));
    expect(
      (await queue()).find((row) => row.reportId === "r1").writerTold
    ).toBe(told);
    await resolveReport.run(
      { reportId: "r1", hideActivity: true, restrictUser: true },
      MOD
    );
    expect(said()).toHaveLength(told ? 2 : 0);
  });
});

describe("a restriction", () => {
  it("is told, and told again when it is lifted, in one row", async () => {
    use(world(report("r1", "comment")));
    await restrict();
    expect(said()).toEqual([
      `We’ve restricted your account for breaking our rules on harassment, so you can’t post or comment. ${ASK}`,
    ]);
    // What they wrote is still up.
    expect(get(KINDS.comment.path)).toBeTruthy();
    expect((await listRestrictedUsers.run({}, MOD)).restricted).toMatchObject([
      { uid: "writer", restrictionTold: true, identityTold: true },
    ]);

    await liftRestriction.run({ uid: "writer" }, MOD);
    await liftRestriction.run({ uid: "writer" }, MOD);
    expect(said()).toEqual([
      "We looked again and lifted the restriction on your account. You can post and comment as before.",
    ]);
  });

  it("is lifted without a word to someone who was never told of it", async () => {
    use(world(report("r1", "comment", { subReason: "Suicide or self-harm" })));
    await restrict();
    expect((await listRestrictedUsers.run({}, MOD)).restricted).toMatchObject([
      { restrictionTold: false, identityTold: false },
    ]);
    await liftRestriction.run({ uid: "writer" }, MOD);
    expect(said()).toEqual([]);
  });

  it("still lifts when the word cannot be sent", async () => {
    use(world(report("r1", "comment")));
    await restrict();
    const run = db.runTransaction;
    let steps = 0;
    db.runTransaction = (...args) =>
      ++steps === 1 ? run(...args) : Promise.reject(new Error("offline"));
    await expect(
      liftRestriction.run({ uid: "writer" }, MOD)
    ).resolves.toMatchObject({ lifted: true });
    db.runTransaction = run;
    await liftRestriction.run({ uid: "writer" }, MOD);
    expect(said()).toEqual([expect.stringMatching(/lifted the restriction/)]);
  });
});

describe("a photo and a name taken down", () => {
  it.each([
    [{}, "name and photo", "They"],
    [{ photoURL: "" }, "name", "It"],
    [{ displayName: "" }, "photo", "It"],
  ])("says what went (%j)", async (change, what, it) => {
    const seed = world(report("r1", "user", { category: "impersonation" }));
    for (const path of ["users/writer", "users/writer/public/profile"])
      seed[path] = { ...seed[path], ...change };
    use(seed);
    await removeIdentity({ reportId: "r1" });
    // Pressed again, there is nothing more to take down.
    await removeIdentity({ reportId: "r1" });
    expect(said()).toEqual([
      `We took down your ${what}. ${it} broke our rules on impersonation. ${ASK}`,
    ]);
  });

  it("goes by what the account was restricted for, from that list", async () => {
    use(world(report("r1", "comment")));
    await restrict();
    await removeIdentity();
    expect(said()).toContain(
      `We took down your name and photo. They broke our rules on harassment. ${ASK}`
    );
  });

  it("is told once when the first try stopped before saying so", async () => {
    use(world(report("r1", "user")));
    const run = db.runTransaction;
    let steps = 0;
    db.runTransaction = (...args) =>
      ++steps === 1 ? run(...args) : Promise.reject(new Error("offline"));
    await expect(removeIdentity({ reportId: "r1" })).rejects.toThrow();
    db.runTransaction = run;
    await removeIdentity({ reportId: "r1" });
    expect(said()).toEqual([
      expect.stringMatching(/^We took down your name and photo/),
    ]);
  });

  it.each(URGENT_SUB_REASONS)("is not told for %s", async (subReason) => {
    use(world(report("r1", "user", { subReason })));
    await removeIdentity({ reportId: "r1" });
    expect(said()).toEqual([]);
  });

  it("is not told either from the list, long after the restriction it follows", async () => {
    use(world(report("r1", "comment", { subReason: "Suicide or self-harm" })));
    await restrict();
    pass(60 * DAY);
    await removeIdentity();
    expect(said()).toEqual([]);
  });

  it("never takes its reason from a report about someone else", async () => {
    const other = report("r9", "user", { category: "spam" });
    other["reportAuthority/r9"].targetUid = "poster";
    use(world(other));
    await removeIdentity({ reportId: "r9" });
    expect(said()).toEqual([
      `We took down your name and photo. They broke our rules. ${ASK}`,
    ]);
  });
});

describe("a post the word filter holds", () => {
  const held = () => {
    const id = hold.filterRecordId("activity", "a1");
    const seed = world({
      "activities/a1": {
        authorId: "writer",
        visibility: "private",
        hiddenFrom: "public",
        caption: "the words",
        flagged: true,
        autoFlagged: true,
        flaggedField: "caption",
      },
    });
    use(seed);
    hold.recordFilterHold({
      firestore: db,
      tx: { set: (ref, data) => ref.set(data) },
      targetType: "activity",
      targetId: "a1",
      targetUid: "writer",
      field: "caption",
    });
    return id;
  };
  const listed = async () =>
    (await listHiddenContent.run({}, MOD)).hidden.map((row) => row.writerTold);

  it("is told when a moderator keeps it hidden, and when it is shared after all", async () => {
    const id = held();
    expect(await listed()).toEqual([true]);
    await decide("keep-hidden", id);
    await decide("keep-hidden", id);
    expect(said()).toEqual([
      `Your post “the words” wasn’t shared, because it has a word our rules don’t allow. ${ASK}`,
    ]);
    expect(await listed()).toEqual([true]);
    await decide("put-back", id);
    expect(said()).toEqual([
      "We looked again, and your post “the words” is shared now.",
    ]);
  });

  it("is shared without a word to someone who was told nothing", async () => {
    const id = held();
    await decide("put-back", id);
    expect(said()).toEqual([]);
  });
});

describe("whoever reported it", () => {
  const dismiss = (reportId = "r1") =>
    resolveReport.run({ reportId, hideActivity: false }, MOD);
  const heard = (uid = "reader") =>
    [...db.data]
      .filter(([path]) => path.startsWith(`notifications/${uid}/items/`))
      .map(([, row]) => row)
      .filter((row) => row.type === "report_outcome");
  const answers = (uid) => heard(uid).map((row) => row.message);
  const FINE = "We looked at it, and it doesn’t break our rules.";
  const BLOCK = "You can block them if you’d rather not see them.";
  const REPORTED = {
    activity: "a post",
    comment: "a comment",
    space_post: "a post",
    space_post_comment: "a comment",
    segment: "a segment",
    user: "a profile",
  };
  const HIDEABLE = Object.keys(KINDS);
  const all = Object.keys(REPORTED);

  it.each(HIDEABLE)("hears that %s was taken down", async (targetType) => {
    use(world(report("r1", targetType)));
    await hide();
    expect(heard()).toEqual([
      expect.objectContaining({
        message: `Thanks for reporting ${REPORTED[targetType]}. We looked at it and took it down.`,
      }),
    ]);
    // Nothing of what it said, or of who wrote it.
    expect(heard()[0]).not.toHaveProperty("fromUserId");
    expect(JSON.stringify(heard())).not.toMatch(
      /writer|Sam|the words|private note/
    );
    expect(heard("writer")).toEqual([]);
  });

  it.each(all)("hears that %s is within the rules", async (targetType) => {
    use(world(report("r1", targetType)));
    await dismiss();
    expect(answers()).toEqual([
      `Thanks for reporting ${REPORTED[targetType]}. ${FINE}${targetType === "segment" ? "" : ` ${BLOCK}`}`,
    ]);
    expect(said()).toEqual([]);
  });

  it("is not told to block someone they have blocked", async () => {
    use(
      world(report("r1", "comment"), {
        "blocks/reader/users/writer": { at: 1 },
      })
    );
    await dismiss();
    expect(answers()).toEqual([`Thanks for reporting a comment. ${FINE}`]);
  });

  it("hears that something was done when it was not taken down", async () => {
    use(world(report("r1", "comment"), report("r2", "user")));
    await restrict("r1");
    await removeIdentity({ reportId: "r2" });
    // Still open: nothing is said until it is settled.
    expect(answers()).toHaveLength(1);
    await dismiss("r2");
    expect(answers()).toEqual([
      "Thanks for reporting a comment. We looked at it and acted on it.",
      "Thanks for reporting a profile. We looked at it and acted on it.",
    ]);
  });

  it("hears nothing while their report is still open", async () => {
    // Its record is finished already: the photo is locked with it.
    use(world(report("r1", "user", { subReason: "Child safety" })));
    db.doc("reportAuthority/r1").update({ childSafety: true });
    await removeIdentity({ reportId: "r1" });
    expect(get("reportAuthority/r1").kept).toBeTruthy();
    expect(answers()).toEqual([]);
    await dismiss();
    expect(answers()).toEqual([
      "Thanks for reporting a profile. We looked at it and acted on it.",
    ]);
  });

  it("hears that it is not up any more, when whoever wrote it took it away", async () => {
    use(world(report("r1", "comment")));
    db.data.delete(KINDS.comment.path);
    await dismiss();
    expect(answers()).toEqual([
      "Thanks for reporting a comment. We looked at it, and it isn’t up any more.",
    ]);
  });

  it.each(
    URGENT_SUB_REASONS.flatMap((reason) => all.map((kind) => [reason, kind]))
  )("for %s, %s: only that it was looked at", async (subReason, targetType) => {
    const start = `Thanks for reporting ${REPORTED[targetType]}. We looked at it`;
    use(world(report("r1", targetType, { subReason })));
    await dismiss();
    expect(answers()).toEqual([`${start}.`]);

    use(world(report("r1", targetType, { subReason })));
    await (targetType === "user" ? restrict() : hide());
    expect(answers()).toEqual([`${start} and acted on it.`]);
  });

  describe("several reports of one thing", () => {
    const three = () =>
      world(
        report("r1", "activity"),
        report("r2", "activity", { category: "spam", subReason: undefined }),
        report("r3", "activity", { reporterId: "poster" })
      );

    it("tells each person once, and the same", async () => {
      use(three());
      await hide("r1");
      const [first] = heard();
      pass(DAY);
      // Settled after it went, whichever way: it is down.
      await dismiss("r2");
      await dismiss("r3");
      expect(heard()).toEqual([first]);
      expect(answers("poster")).toEqual([
        "Thanks for reporting a post. We looked at it and took it down.",
      ]);
    });

    it("says the last word in the same row", async () => {
      use(three());
      await dismiss("r1");
      expect(answers()).toEqual([expect.stringContaining(FINE)]);
      await hide("r2");
      expect(answers()).toEqual([expect.stringMatching(/took it down\.$/)]);
    });

    it("answers a report made after the last answer", async () => {
      use(three());
      await dismiss("r1");
      const [first] = heard();
      pass(DAY);
      for (const [path, data] of Object.entries(
        report("r9", "activity", { createdAt: new Date(clock) })
      ))
        db.data.set(path, data);
      pass(DAY);
      await dismiss("r9");
      expect(answers()).toEqual([first.message]);
      expect(heard()[0].createdAt).not.toEqual(first.createdAt);
    });
  });

  it("is told nothing more when it is put back", async () => {
    use(world(report("r1", "comment")));
    await hide();
    const before = heard();
    await decide("put-back");
    expect(heard()).toEqual(before);
  });

  it.each([
    ["the account that reported it is gone", { reporterId: null }],
    ["they reported their own", { reporterId: "writer" }],
  ])("is told nothing when %s", async (_name, more) => {
    use(world(report("r1", "comment", more)));
    await hide();
    expect(heard()).toEqual([]);
    expect(heard("writer")).toEqual([]);
    expect(get("reportAuthority/r1")).not.toHaveProperty("unfinishedSince");
  });

  it("does not push", () => {
    expect([...SOCIAL_PUSH_TYPES]).not.toContain(notices.OUTCOME_TYPE);
  });
});

describe("the words", () => {
  /** Every reason the report form offers. */
  const form = readFileSync(
    new URL("../../src/lib/reportCategories.ts", import.meta.url),
    "utf8"
  );
  const REASONS = [
    ...form.matchAll(/value: "(\w+)",[\s\S]*?subReasons: \[([\s\S]*?)\]/g),
  ].flatMap(([, category, list]) =>
    [undefined, ...[...list.matchAll(/"([^"]+)"/g)].map(([, words]) => words)]
      .filter((subReason) => !URGENT_SUB_REASONS.includes(subReason))
      .map((subReason) => ({ category, subReason }))
  );
  const targetTypes = Object.keys(KINDS);
  const messages = (words, report) => [
    ...targetTypes.flatMap((targetType) => [
      notices.takenDownMessage({ targetType, words, report }),
      notices.keptHiddenMessage({ targetType, words }),
      notices.putBackMessage({ targetType, words, neverShown: false }),
      notices.putBackMessage({ targetType, words, neverShown: true }),
    ]),
    notices.restrictedMessage({ report }),
    ...[
      { name: true, photo: true },
      { name: true, photo: false },
      { name: false, photo: true },
    ].map((had) => notices.identityMessage({ had, report })),
  ];

  it("fit in one row whatever was written and whatever it was for", () => {
    expect(REASONS.length).toBeGreaterThan(15);
    expect(notices.MESSAGE_MAX).toBe(NOTIFICATION_MESSAGE_MAX);
    fc.assert(
      fc.property(
        fc.oneof(
          fc.string({ unit: "grapheme", maxLength: 80 }),
          fc.string({ unit: "grapheme", minLength: 30, maxLength: 60 }),
          fc.constantFrom(undefined, "", "  ", "👩‍👩‍👧‍👦".repeat(9), "a".repeat(90))
        ),
        fc.constantFrom(...REASONS),
        (words, report) => {
          for (const message of messages(words, report)) {
            expect(message.length).toBeLessThanOrEqual(200);
            expect(message.isWellFormed()).toBe(true);
            expect(message).not.toMatch(/undefined|null|“”|—|‘/);
          }
        }
      ),
      { seed: 1, numRuns: 300 }
    );
  });

  it("repeat only the start of what the person wrote", () => {
    const words = "one two three four five six seven eight nine ten";
    const message = notices.takenDownMessage({
      targetType: "comment",
      words: `  ${words.replace("two", "two\n")}`,
      report: { category: "spam" },
    });
    const [, shown] = /“(.*)…”/.exec(message);
    expect(words.startsWith(`${shown} `)).toBe(true);
    expect(shown.length).toBeLessThanOrEqual(32);
  });

  it("never end half way through an emoji", () => {
    const family = "👩‍👩‍👧‍👦";
    for (let before = 0; before < family.length; before++) {
      const message = notices.takenDownMessage({
        targetType: "comment",
        words: "a".repeat(before) + family.repeat(9),
        report: { category: "spam" },
      });
      const [, shown] = /“a*(.*)…”/u.exec(message);
      expect(shown.replaceAll(family, "")).toBe("");
      expect(shown).not.toBe("");
    }
  });
});

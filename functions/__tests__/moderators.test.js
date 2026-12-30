/**
 * Who the moderators are (lib/moderators.js), through the callables the
 * moderation page uses:
 *
 *   - Only the owner, from ADMIN_UIDS, sees or changes the list. Every other
 *     moderation callable answers the owner and a moderator, and nobody else.
 *   - Finding an account saves nothing and says no more than its name and
 *     photo. Adding checks everything again. Removing works from their next
 *     call.
 *   - Restricting a moderator, or deleting the account, ends the role.
 *   - The owner cannot be restricted, and nobody can take down the owner's
 *     name, photo or posts.
 *   - A moderator neither sees nor decides a report about themselves, and is
 *     never told who made one.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";

const require = createRequire(import.meta.url);
process.env.GCLOUD_PROJECT = process.env.GCLOUD_PROJECT || "demo-tropos";

const admin = require("../lib/adminSdk");
const rateLimiter = require("../rateLimiter");
const locks = require("../lib/accountDeletionLocks");
const { deleteAccount } = require("../accountDeletion");
const {
  memoryFirestore,
  fieldDelete,
  increment,
} = require("./helpers/memoryFirestore.cjs");
const server = require("../index");

const OWNER = { auth: { uid: "owner" } };
const MOD = { auth: { uid: "mod" } };
const SOMEONE = { auth: { uid: "someone" } };
const PRIYA_PHOTO = "https://lh3.googleusercontent.com/a/priya";
const record = (uid) => `users/${uid}/_engine/moderator`;

const real = {
  isRateLimited: rateLimiter.isRateLimited,
  actorLock: locks.assertCallableActorNotDeleting,
};
let db;
let accounts;
let limited;

const account = (uid, more = {}) => ({
  uid,
  email: `${uid}@example.com`,
  emailVerified: true,
  providerData: [],
  ...more,
});

function world(docs = {}) {
  db = memoryFirestore({
    "users/priya": { displayName: "Priya private", weightKg: 61 },
    "users/priya/public/profile": {
      uid: "priya",
      displayName: "Priya Shah",
      photoURL: PRIYA_PHOTO,
      raceGoal: { raceDate: "2027-04-25" },
    },
    "users/mod": { displayName: "Mo" },
    "users/mod/public/profile": { displayName: "Mo Farrow" },
    [record("mod")]: { role: "moderator", addedBy: "owner", addedAt: 1_000 },
    ...docs,
  });
  Object.defineProperty(admin, "firestore", {
    value: Object.assign(() => db, admin.firestore, {
      FieldValue: {
        serverTimestamp: () => "SERVER_TS",
        increment,
        delete: fieldDelete,
      },
    }),
    configurable: true,
    writable: true,
  });
  return db;
}

beforeEach(() => {
  vi.stubEnv("ADMIN_UIDS", "owner");
  vi.stubEnv("BILLING_HMAC_SECRET", "test-secret-0123456789abcdef");
  limited = [];
  rateLimiter.isRateLimited = async (_db, uid, action, max, windowMs) => {
    limited.push({ uid, action, max, windowMs });
    return false;
  };
  locks.assertCallableActorNotDeleting = async () => {};
  accounts = ["owner", "mod", "priya", "someone"].map((uid) => account(uid));
  const find = async (test) => {
    const user = accounts.find(test);
    if (!user)
      throw Object.assign(new Error("There is no user record"), {
        code: "auth/user-not-found",
      });
    return user;
  };
  Object.defineProperty(admin, "auth", {
    value: () => ({
      getUser: (uid) => find((user) => user.uid === uid),
      getUserByEmail: (email) => find((user) => user.email === email),
    }),
    configurable: true,
    writable: true,
  });
  world();
});

afterEach(() => {
  // The own properties shadowed firebase-admin's prototype getters.
  delete admin.firestore;
  delete admin.auth;
  rateLimiter.isRateLimited = real.isRateLimited;
  locks.assertCallableActorNotDeleting = real.actorLock;
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

const find = (who, as = OWNER) =>
  server.setModerator.run({ action: "find", who }, as);
const add = (uid, as = OWNER) =>
  server.setModerator.run({ action: "add", uid }, as);
const remove = (uid, as = OWNER) =>
  server.setModerator.run({ action: "remove", uid }, as);
const list = async () =>
  (await server.listModerators.run({}, OWNER)).moderators;

/** What each callable needs to be past its own checks. */
const MODERATORS_MAY = {
  readReportedActivityMedia: { reportId: "r1", id: "a".repeat(20) },
  listPendingReports: {},
  resolveReport: { reportId: "r1" },
  listHiddenContent: {},
  decideHiddenContent: { id: "r1", decision: "put-back" },
  listRestrictedUsers: {},
  liftRestriction: { uid: "someone" },
  removeProfileIdentity: { uid: "someone" },
};
const OWNER_ONLY = {
  listModerators: {},
  setModerator: { action: "add", uid: "priya" },
};

/** Each callable in index.js that asks `gate`, by name. */
function gatedBy(gate) {
  const source = readFileSync(new URL("../index.js", import.meta.url), "utf8");
  return source
    .split(/^exports\./m)
    .slice(1)
    .filter((block) => block.includes(`adminAuth.${gate}(`))
    .map((block) => block.match(/^\w+/)[0])
    .sort();
}

describe("who may use the moderation page", () => {
  it("covers every callable that asks", () => {
    expect(gatedBy("assertModeratorCallable")).toEqual(
      Object.keys(MODERATORS_MAY).sort()
    );
    expect(gatedBy("assertOwnerCallable")).toEqual(
      Object.keys(OWNER_ONLY).sort()
    );
  });

  it.each(Object.entries({ ...MODERATORS_MAY, ...OWNER_ONLY }))(
    "%s refuses an ordinary account and someone signed out, and changes nothing",
    async (name, data) => {
      const before = structuredClone([...db.data]);
      await expect(server[name].run(data, SOMEONE)).rejects.toMatchObject({
        code: "permission-denied",
      });
      await expect(server[name].run(data, {})).rejects.toMatchObject({
        code: "unauthenticated",
      });
      expect([...db.data]).toEqual(before);
      expect(limited).toEqual([]);
    }
  );

  it.each(Object.entries(MODERATORS_MAY))(
    "%s lets a moderator past, until the owner removes them",
    async (name, data) => {
      // Past the gate: whatever it answers, it is not "you may not".
      const answered = await server[name].run(data, MOD).catch((err) => err);
      if (name !== "readReportedActivityMedia")
        expect(answered.code).not.toBe("permission-denied");
      else expect(answered.message).not.toMatch(/moderator/);

      await remove("mod");
      await expect(server[name].run(data, MOD)).rejects.toMatchObject({
        code: "permission-denied",
        message: "You’re not a moderator, so you can’t do this.",
      });
    }
  );

  it.each(Object.entries(OWNER_ONLY))(
    "%s refuses a moderator",
    async (name, data) => {
      await expect(server[name].run(data, MOD)).rejects.toMatchObject({
        code: "permission-denied",
        message: "Only the owner can see or change who the moderators are.",
      });
      expect(db.data.has(record("priya"))).toBe(false);
    }
  );
});

describe("finding who to add", () => {
  it("answers their public name and photo, and saves nothing", async () => {
    const before = structuredClone([...db.data]);
    await expect(find("priya@example.com")).resolves.toEqual({
      person: {
        uid: "priya",
        displayName: "Priya Shah",
        photoURL: PRIYA_PHOTO,
      },
    });
    expect([...db.data]).toEqual(before);
  });

  it.each([
    "  Priya@Example.COM ",
    "https://troposfit.com/user/priya",
    "Have a look: https://lemmonchess333.github.io/Maiin/user/priya?tab=x ",
  ])("reads %j as Priya's", async (who) => {
    expect((await find(who)).person.uid).toBe("priya");
  });

  it("says nothing of a name or photo the app would not show", async () => {
    world({
      "users/priya/public/profile": {
        displayName: "  ",
        photoURL: "https://tracker.example/p.png",
      },
    });
    expect((await find("priya@example.com")).person).toEqual({
      uid: "priya",
      displayName: null,
      photoURL: null,
    });
  });

  it("is limited, and so is adding; removing never waits", async () => {
    await find("priya@example.com");
    await add("priya");
    const asked = {
      uid: "owner",
      action: "setModerator",
      max: 30,
      windowMs: 600_000,
    };
    expect(limited).toEqual([asked, asked]);
    rateLimiter.isRateLimited = async () => true;
    for (const call of [find("priya@example.com"), add("someone")])
      await expect(call).rejects.toMatchObject({ code: "resource-exhausted" });
    await expect(remove("priya")).resolves.toEqual({ ok: true });
    expect(db.data.has(record("priya"))).toBe(false);
  });
});

describe("an account that cannot be a moderator", () => {
  const cases = [
    ["has no account", { who: "nobody@example.com" }, "No account uses"],
    ["has no profile", { who: "/user/nobody" }, "doesn’t open anyone’s"],
    [
      "never finished signing up",
      { drop: "users/priya" },
      "No account uses that email address.",
    ],
    [
      "has not verified their email",
      { user: { emailVerified: false } },
      "isn’t verified yet",
    ],
    [
      "is restricted",
      { docs: { "globalRestrictedUids/priya": { uid: "priya" } } },
      "is restricted. Lift the restriction first.",
    ],
    [
      "is being deleted",
      { docs: { "accountDeletionRequests/priya": { status: "running" } } },
      "is being deleted",
    ],
    ["is the owner", { who: "owner@example.com", uid: "owner" }, "the owner’s"],
  ];

  it.each(cases)(
    "one who %s is refused in its own words, asked and added",
    async (_what, { who, uid = "priya", docs, user, drop }, words) => {
      world(docs);
      db.data.set("users/owner", {});
      if (drop) db.data.delete(drop);
      Object.assign(accounts.find((a) => a.uid === "priya") ?? {}, user);
      await expect(find(who ?? "priya@example.com")).rejects.toMatchObject({
        message: expect.stringContaining(words),
      });
      if (who && uid === "priya") uid = "nobody";
      await expect(add(uid)).rejects.toMatchObject({
        message: expect.stringMatching(
          uid === "nobody" || drop ? /^That account isn’t here/ : words
        ),
      });
      expect(db.data.has(record(uid))).toBe(false);
    }
  );

  it("is not guessed at from words that are neither an address nor a link", async () => {
    for (const who of ["", "priya", "a b@example.com", "/user/", 7, null])
      await expect(find(who)).rejects.toMatchObject({
        code: "invalid-argument",
        message: "Enter an email address or a profile link.",
      });
    for (const uid of ["", "a/b", "__x__", 7, undefined])
      await expect(add(uid)).rejects.toMatchObject({
        code: "invalid-argument",
      });
  });
});

describe("adding and removing", () => {
  it("adds them with who did it and when, and lists the newest first", async () => {
    vi.useFakeTimers({ now: 5_000 });
    await expect(add("priya")).resolves.toEqual({
      moderator: {
        uid: "priya",
        displayName: "Priya Shah",
        photoURL: PRIYA_PHOTO,
        addedAt: 5_000,
      },
    });
    expect(db.data.get(record("priya"))).toEqual({
      role: "moderator",
      addedBy: "owner",
      addedAt: new Date(5_000),
    });
    expect(await list()).toEqual([
      {
        uid: "priya",
        displayName: "Priya Shah",
        photoURL: PRIYA_PHOTO,
        addedAt: 5_000,
      },
      {
        uid: "mod",
        displayName: "Mo Farrow",
        photoURL: null,
        addedAt: 1_000,
      },
    ]);
    // It works from their next call.
    await expect(
      server.listPendingReports.run({}, { auth: { uid: "priya" } })
    ).resolves.toMatchObject({ reports: [] });
  });

  it("says they are one already, and adding again leaves the record as it was", async () => {
    await expect(find("mod@example.com")).rejects.toMatchObject({
      message: "They’re already a moderator.",
    });
    const was = structuredClone(db.data.get(record("mod")));
    await expect(add("mod")).resolves.toMatchObject({
      moderator: { uid: "mod", addedAt: 1_000 },
    });
    expect(db.data.get(record("mod"))).toEqual(was);
  });

  it("adds one person once on two taps at once", async () => {
    const both = await Promise.all([add("priya"), add("priya")]);
    expect(both.map(({ moderator }) => moderator.uid)).toEqual([
      "priya",
      "priya",
    ]);
    expect((await list()).map(({ uid }) => uid)).toEqual(["priya", "mod"]);
  });

  it("removes them, and removing twice is fine", async () => {
    await expect(remove("mod")).resolves.toEqual({ ok: true });
    await expect(remove("mod")).resolves.toEqual({ ok: true });
    expect(await list()).toEqual([]);
  });

  it("lists moderators and none of the server's other records", async () => {
    world({
      "users/priya/_engine/identityRemoval": { startedAt: 1 },
      // The record of an account whose profile has gone.
      [record("gone")]: { role: "moderator", addedBy: "owner", addedAt: 500 },
    });
    expect(await list()).toEqual([
      expect.objectContaining({ uid: "mod" }),
      { uid: "gone", displayName: null, photoURL: null, addedAt: 500 },
    ]);
    await expect(remove("gone")).resolves.toEqual({ ok: true });
  });

  // The emulator answers the list without its index; production refuses it.
  it("has the index the list reads", () => {
    const { fieldOverrides } = require("../../firestore.indexes.json");
    expect(
      fieldOverrides.find(
        ({ collectionGroup, fieldPath }) =>
          collectionGroup === "_engine" && fieldPath === "role"
      )?.indexes
    ).toContainEqual({ order: "ASCENDING", queryScope: "COLLECTION_GROUP" });
  });
});

/** A pending report the server resolved to one account. */
const report = (targetUid, targetType = "user", targetId = targetUid) => ({
  "reports/r1": {
    reporterId: "reporter",
    targetType,
    targetId,
    targetUid,
    status: "pending",
    createdAt: 1,
  },
  "reportAuthority/r1": { version: 1, targetType, targetId, targetUid },
});
const restrict = (as) =>
  server.resolveReport.run(
    { reportId: "r1", hideActivity: false, restrictUser: true },
    as
  );

describe("what ends the role", () => {
  beforeEach(() => world(report("mod")));

  it("restricting a moderator does, in the same write", async () => {
    await restrict(OWNER);
    expect(db.data.has("globalRestrictedUids/mod")).toBe(true);
    expect(db.data.has(record("mod"))).toBe(false);
    await expect(server.listRestrictedUsers.run({}, MOD)).rejects.toMatchObject(
      { code: "permission-denied" }
    );
  });

  it("so another moderator cannot restrict one", async () => {
    world({ ...report("mod"), [record("priya")]: { role: "moderator" } });
    await expect(restrict({ auth: { uid: "priya" } })).rejects.toMatchObject({
      message: "Only the owner can restrict this account.",
    });
    expect(db.data.has("globalRestrictedUids/mod")).toBe(false);
    expect(db.data.has(record("mod"))).toBe(true);
    expect(db.data.get("reports/r1").status).toBe("pending");
  });

  it("a moderator restricts anyone else as before", async () => {
    world({ ...report("someone"), "users/someone/public/profile": {} });
    await restrict(MOD);
    expect(db.data.has("globalRestrictedUids/someone")).toBe(true);
  });

  it("deleting the account does, with the rest of what is theirs", async () => {
    await deleteAccount({
      firestore: db,
      auth: {
        getUser: async () => account("mod"),
        deleteUser: vi.fn().mockResolvedValue(undefined),
      },
      storageBucket: { deleteFiles: vi.fn().mockResolvedValue(undefined) },
      uid: "mod",
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      now: Date.UTC(2026, 11, 30),
    });
    expect(db.data.has("users/mod")).toBe(false);
    expect(db.data.has(record("mod"))).toBe(false);
    expect(await list()).toEqual([]);
  });
});

describe("the owner's own account", () => {
  const OWNERS_POST = {
    "users/owner/public/profile": {
      displayName: "Sam",
      photoURL: "https://lh3.googleusercontent.com/a/sam",
    },
    "activities/a1": { authorId: "owner", visibility: "public" },
  };
  const refused = {
    code: "failed-precondition",
    message:
      "That’s the owner’s account. It can’t be restricted, and only the owner can take down what’s on it.",
  };

  it.each([
    ["a moderator", MOD],
    ["the owner", OWNER],
  ])("cannot be restricted or stripped by %s", async (_who, as) => {
    world({ ...OWNERS_POST, ...report("owner", "activity", "a1") });
    const before = structuredClone([...db.data]);
    await expect(restrict(as)).rejects.toMatchObject(refused);
    await expect(
      server.resolveReport.run({ reportId: "r1", hideActivity: true }, as)
    ).rejects.toMatchObject(refused);
    await expect(
      server.removeProfileIdentity.run({ uid: "owner" }, as)
    ).rejects.toMatchObject(refused);
    expect([...db.data]).toEqual(before);

    // A report about it can still be read, and dismissed.
    const { reports } = await server.listPendingReports.run({}, as);
    expect(reports).toEqual([
      expect.objectContaining({ targetOwner: true, targetHideable: false }),
    ]);
    await server.resolveReport.run({ reportId: "r1", hideActivity: false }, as);
    expect(db.data.get("reports/r1").status).toBe("resolved");
    expect(db.data.get("activities/a1").visibility).toBe("public");
  });

  it("is the only one the queue marks so", async () => {
    world({
      ...report("someone", "activity", "a1"),
      "activities/a1": { authorId: "someone", visibility: "public" },
    });
    const { reports } = await server.listPendingReports.run({}, MOD);
    expect(reports).toEqual([
      expect.objectContaining({ targetOwner: false, targetHideable: true }),
    ]);
  });
});

describe("a moderator's own reports", () => {
  const HIDDEN = {
    "reports/r2": { status: "resolved", targetUid: "mod" },
    "reportAuthority/r2": {
      version: 1,
      targetType: "space_post",
      targetId: "s1:p1",
      targetUid: "mod",
      takenDown: {
        by: "admin",
        uid: "owner",
        at: new Date(),
        doc: { authorId: "mod", authorName: "Mo Farrow", body: "Hello" },
      },
      expiresAt: new Date(Date.now() + 86_400_000),
    },
  };
  const refused = {
    message: "This is about you, so someone else has to decide it.",
  };
  const decide = (decision, as) =>
    server.decideHiddenContent.run({ id: "r2", decision }, as);

  beforeEach(() => {
    world({
      ...report("mod"),
      ...HIDDEN,
      "users/mod2": {},
      [record("mod2")]: { role: "moderator", addedBy: "owner", addedAt: 2 },
    });
  });

  it("are neither listed to them nor counted", async () => {
    await expect(server.listPendingReports.run({}, MOD)).resolves.toMatchObject(
      { reports: [], waiting: 0 }
    );
    await expect(server.listHiddenContent.run({}, MOD)).resolves.toEqual({
      hidden: [],
    });
  });

  it("are refused when they decide one, and nothing is written", async () => {
    const before = structuredClone([...db.data]);
    await expect(
      server.resolveReport.run({ reportId: "r1", hideActivity: false }, MOD)
    ).rejects.toMatchObject({ code: "permission-denied", ...refused });
    for (const decision of ["put-back", "keep-hidden"])
      await expect(decide(decision, MOD)).rejects.toMatchObject(refused);
    expect([...db.data]).toEqual(before);
  });

  it("so is one filed with no record of the server's own", async () => {
    db.data.delete("reportAuthority/r1");
    await expect(server.listPendingReports.run({}, MOD)).resolves.toMatchObject(
      { reports: [] }
    );
    await expect(
      server.resolveReport.run({ reportId: "r1", hideActivity: false }, MOD)
    ).rejects.toMatchObject(refused);
  });

  it.each([
    ["another moderator", { auth: { uid: "mod2" } }, null],
    ["the owner", OWNER, "reporter"],
  ])("are %s's to decide", async (_who, as, reporterId) => {
    const { reports, waiting } = await server.listPendingReports.run({}, as);
    expect(waiting).toBe(1);
    // Who reported is told to the owner alone.
    expect(reports).toEqual([
      expect.objectContaining({ targetUid: "mod", reporterId }),
    ]);
    const { hidden } = await server.listHiddenContent.run({}, as);
    expect(hidden).toEqual([expect.objectContaining({ id: "r2" })]);
    await decide("put-back", as);
    expect(db.data.has("spaces/s1/posts/p1")).toBe(true);
    await server.resolveReport.run({ reportId: "r1", hideActivity: false }, as);
    expect(db.data.get("reports/r1").status).toBe("resolved");
  });

  it("the owner decides their own too", async () => {
    world(report("owner"));
    await server.resolveReport.run(
      { reportId: "r1", hideActivity: false },
      OWNER
    );
    expect(db.data.get("reports/r1").status).toBe("resolved");
  });
});

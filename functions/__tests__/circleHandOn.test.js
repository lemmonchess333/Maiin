/**
 * A Circle passes on when its owner goes (owner's call, 1 December 2026):
 * to the member still in it who joined earliest, instead of ending for
 * everyone else, as a WhatsApp group passes to another member when its
 * admin leaves.
 *
 * Pins: the earliest joiner who can take it on becomes the owner in the
 * leave's own transaction, skipping a restricted account and one being
 * deleted, ties broken by uid; with nobody who can, the Circle ends as it
 * did; an ended Circle stays ended; what only the owner may do (rename,
 * remove a member, a new invite code, resolving the finish line) follows
 * the new owner; the heir is told once, under the Circles switch, from
 * the Circle and not a person, naming nothing; and both ways an account
 * deletion reaches a Circle (the cross-user scan and the journeys
 * cleanup) hand it on too.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

process.env.GCLOUD_PROJECT = process.env.GCLOUD_PROJECT || "demo-tropos";

const admin = require("../lib/adminSdk");
const rateLimiter = require("../rateLimiter");
const accountDeletionLocks = require("../lib/accountDeletionLocks");
const { memoryFirestore } = require("./helpers/memoryFirestore.cjs");
const {
  leaveGoalSpace,
  removeGoalSpaceMember,
  renameGoalSpace,
  renewGoalSpaceInviteCode,
} = require("../lib/goalSpaceMembership");
const { resolveTarget } = require("../lib/goalSpaceLifecycle");
const {
  CIRCLE_HANDED_ON_TYPE,
  CIRCLE_SENDER,
  leaveCircle,
} = require("../lib/circleHandOn");
const { cleanupGoalSpacesForUser } = require("../lib/goalSpaceCleanup");
const { cleanupSocial } = require("../lib/accountDeletionSocial");
const { categoryFor } = require("../lib/notificationPreferences");
const { VALID_NOTIFICATION_TYPES } = require("../lib/socialFanout");
const { SOCIAL_PUSH_TYPES } = require("../lib/socialPush");
const index = require("../index");

const STAMP = () => "SERVER_TS";

/** A live Circle owned by Olive: Sam joined second, Maya third. */
function circle(extra = {}) {
  return {
    "goalSpaces/c1": {
      id: "c1",
      type: "race",
      title: "Spring half",
      ownerId: "olive",
      active: true,
      memberCount: 3,
      inviteCode: "K7P49M2H",
      inviteCodeExpiresAt: Date.now() + 86_400_000,
    },
    "goalSpaces/c1/members/olive": {
      uid: "olive",
      role: "owner",
      joinedAt: 100,
    },
    "goalSpaces/c1/members/sam": { uid: "sam", role: "member", joinedAt: 200 },
    "goalSpaces/c1/members/maya": {
      uid: "maya",
      role: "member",
      joinedAt: 300,
    },
    "users/olive/journeys/c1": { goalSpaceId: "c1", title: "Spring half" },
    "users/sam/journeys/c1": { goalSpaceId: "c1", title: "Spring half" },
    "users/maya/journeys/c1": { goalSpaceId: "c1", title: "Spring half" },
    ...extra,
  };
}

/** The Circle notices in someone's tray. */
function notices(firestore, uid) {
  return [...firestore.data]
    .filter(([path]) => path.startsWith(`notifications/${uid}/items/`))
    .map(([, value]) => value);
}

describe("the owner leaving hands the Circle on", () => {
  it("to the member who joined earliest, in the same leave, and it stays live", async () => {
    const firestore = memoryFirestore(circle());
    const out = await leaveGoalSpace({
      firestore,
      uid: "olive",
      spaceId: "c1",
    });
    expect(out).toEqual({ heirUid: "sam" });
    expect(firestore.data.get("goalSpaces/c1")).toMatchObject({
      ownerId: "sam",
      active: true,
      memberCount: 2,
      title: "Spring half",
      inviteCode: "K7P49M2H",
    });
    expect(firestore.data.get("goalSpaces/c1/members/sam").role).toBe("owner");
    expect(firestore.data.get("goalSpaces/c1/members/maya").role).toBe(
      "member"
    );
    expect(firestore.data.has("goalSpaces/c1/members/olive")).toBe(false);
    expect(firestore.data.has("users/olive/journeys/c1")).toBe(false);
  });

  it("goes by when they joined, not by the order the rows are stored in", async () => {
    const firestore = memoryFirestore(
      circle({
        "goalSpaces/c1/members/maya": {
          uid: "maya",
          role: "member",
          joinedAt: 150,
        },
      })
    );
    expect(
      await leaveGoalSpace({ firestore, uid: "olive", spaceId: "c1" })
    ).toEqual({ heirUid: "maya" });
  });

  it("breaks a tie by uid, and puts a member with no join time last", async () => {
    const tie = memoryFirestore(
      circle({
        "goalSpaces/c1/members/maya": {
          uid: "maya",
          role: "member",
          joinedAt: 200,
        },
      })
    );
    expect(
      await leaveGoalSpace({ firestore: tie, uid: "olive", spaceId: "c1" })
    ).toEqual({ heirUid: "maya" });

    const unknown = memoryFirestore(
      circle({
        "goalSpaces/c1/members/sam": { uid: "sam", role: "member" },
      })
    );
    expect(
      await leaveGoalSpace({ firestore: unknown, uid: "olive", spaceId: "c1" })
    ).toEqual({ heirUid: "maya" });
  });

  it("skips a restricted member and takes the next", async () => {
    const firestore = memoryFirestore(
      circle({ "globalRestrictedUids/sam": { at: 1 } })
    );
    expect(
      await leaveGoalSpace({ firestore, uid: "olive", spaceId: "c1" })
    ).toEqual({ heirUid: "maya" });
    expect(firestore.data.get("goalSpaces/c1").ownerId).toBe("maya");
    expect(firestore.data.get("goalSpaces/c1/members/sam").role).toBe("member");
  });

  it("skips a member whose account is being deleted", async () => {
    const firestore = memoryFirestore(
      circle({ "accountDeletionRequests/sam": { status: "running" } })
    );
    expect(
      await leaveGoalSpace({ firestore, uid: "olive", spaceId: "c1" })
    ).toEqual({ heirUid: "maya" });
  });

  it("ends the Circle when nobody else is in it", async () => {
    const firestore = memoryFirestore({
      "goalSpaces/c1": { ownerId: "olive", active: true, memberCount: 1 },
      "goalSpaces/c1/members/olive": { uid: "olive", joinedAt: 100 },
    });
    expect(
      await leaveGoalSpace({ firestore, uid: "olive", spaceId: "c1" })
    ).toEqual({ heirUid: null });
    expect(firestore.data.get("goalSpaces/c1")).toMatchObject({
      ownerId: "olive",
      active: false,
      memberCount: 0,
    });
  });

  it("ends the Circle when nobody left can take it on", async () => {
    const firestore = memoryFirestore(
      circle({
        "globalRestrictedUids/sam": { at: 1 },
        "deletedAccounts/maya": { at: 1 },
      })
    );
    expect(
      await leaveGoalSpace({ firestore, uid: "olive", spaceId: "c1" })
    ).toEqual({ heirUid: null });
    expect(firestore.data.get("goalSpaces/c1")).toMatchObject({
      ownerId: "olive",
      active: false,
    });
  });

  it("leaves an ended Circle ended", async () => {
    const firestore = memoryFirestore(
      circle({
        "goalSpaces/c1": {
          ownerId: "olive",
          active: false,
          endedAt: 5,
          memberCount: 3,
        },
      })
    );
    expect(
      await leaveGoalSpace({ firestore, uid: "olive", spaceId: "c1" })
    ).toEqual({ heirUid: null });
    expect(firestore.data.get("goalSpaces/c1")).toMatchObject({
      ownerId: "olive",
      active: false,
    });
  });

  it("hands nothing on when a member who is not the owner leaves", async () => {
    const firestore = memoryFirestore(circle());
    expect(
      await leaveGoalSpace({ firestore, uid: "maya", spaceId: "c1" })
    ).toEqual({ heirUid: null });
    expect(firestore.data.get("goalSpaces/c1")).toMatchObject({
      ownerId: "olive",
      active: true,
      memberCount: 2,
    });
  });

  it("gives the new owner what only the owner may do, and the old one none of it", async () => {
    const firestore = memoryFirestore(
      circle({
        "goalSpaces/c1/members/zoe": {
          uid: "zoe",
          role: "member",
          joinedAt: 400,
        },
      })
    );
    await leaveGoalSpace({ firestore, uid: "olive", spaceId: "c1" });

    await expect(
      renameGoalSpace({ firestore, uid: "olive", spaceId: "c1", title: "Old" })
    ).rejects.toMatchObject({ code: "permission-denied" });
    await expect(
      removeGoalSpaceMember({
        firestore,
        uid: "olive",
        spaceId: "c1",
        memberUid: "maya",
      })
    ).rejects.toMatchObject({ code: "permission-denied" });

    expect(
      await renameGoalSpace({
        firestore,
        uid: "sam",
        spaceId: "c1",
        title: "Autumn 10K",
      })
    ).toEqual({ title: "Autumn 10K", changed: true });
    await removeGoalSpaceMember({
      firestore,
      uid: "sam",
      spaceId: "c1",
      memberUid: "zoe",
    });
    expect(firestore.data.has("goalSpaces/c1/members/zoe")).toBe(false);
    const renewed = await renewGoalSpaceInviteCode({
      firestore,
      uid: "sam",
      spaceId: "c1",
      now: Date.now(),
      makeCode: () => "NEWC0DE1",
    });
    expect(renewed.inviteCode).toBe("NEWC0DE1");
    expect(
      await resolveTarget({
        firestore,
        uid: "sam",
        spaceId: "c1",
        action: "wrap",
        now: 10,
      })
    ).toMatchObject({ ok: true, action: "wrap" });
  });
});

describe("the heir is told", () => {
  it("is a notice type with the Circles switch, in the tray only", () => {
    expect(VALID_NOTIFICATION_TYPES).toContain(CIRCLE_HANDED_ON_TYPE);
    expect(categoryFor(CIRCLE_HANDED_ON_TYPE)).toBe("circles");
    expect(SOCIAL_PUSH_TYPES).not.toContain(CIRCLE_HANDED_ON_TYPE);
  });

  it("once, from the Circle and not a person, with no Circle's name and no one's words", async () => {
    const firestore = memoryFirestore(circle());
    await leaveCircle({
      firestore,
      uid: "olive",
      spaceId: "c1",
      serverTimestamp: STAMP,
    });
    const rows = notices(firestore, "sam");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      type: CIRCLE_HANDED_ON_TYPE,
      read: false,
      createdAt: "SERVER_TS",
    });
    expect(rows[0].fromUserId).toBeUndefined();
    expect(rows[0].fromName).toBeUndefined();
    expect(rows[0].message).not.toContain("Spring half");
    expect(rows[0].message.split(/\s+/).length).toBeLessThanOrEqual(12);
    // Nobody else hears about it.
    expect(notices(firestore, "maya")).toHaveLength(0);
    expect(notices(firestore, "olive")).toHaveLength(0);
    // A second leave is a no-op, and tells nobody again.
    await leaveCircle({
      firestore,
      uid: "olive",
      spaceId: "c1",
      serverTimestamp: STAMP,
    });
    expect(notices(firestore, "sam")).toHaveLength(1);
    expect(CIRCLE_SENDER).not.toBe("olive");
  });

  it("not with the Circles switch off, though the Circle is still theirs", async () => {
    const firestore = memoryFirestore(
      circle({
        "users/sam": { notificationPreferences: { circles: false } },
      })
    );
    const out = await leaveCircle({
      firestore,
      uid: "olive",
      spaceId: "c1",
      serverTimestamp: STAMP,
    });
    expect(out).toEqual({ heirUid: "sam" });
    expect(firestore.data.get("goalSpaces/c1").ownerId).toBe("sam");
    expect(notices(firestore, "sam")).toHaveLength(0);
  });

  it("by nobody when the Circle ends", async () => {
    const firestore = memoryFirestore({
      "goalSpaces/c1": { ownerId: "olive", active: true, memberCount: 1 },
      "goalSpaces/c1/members/olive": { uid: "olive", joinedAt: 100 },
    });
    await leaveCircle({
      firestore,
      uid: "olive",
      spaceId: "c1",
      serverTimestamp: STAMP,
    });
    expect(
      [...firestore.data.keys()].filter((p) => p.startsWith("notifications/"))
    ).toEqual([]);
  });
});

describe("the leaveGoalSpace callable", () => {
  const realIsRateLimited = rateLimiter.isRateLimited;
  const realActorLock = accountDeletionLocks.assertCallableActorNotDeleting;

  function useMemoryFirestore(seed) {
    const db = memoryFirestore(seed);
    const ns = Object.assign(() => db, admin.firestore, {
      FieldValue: { serverTimestamp: () => "SERVER_TS" },
    });
    Object.defineProperty(admin, "firestore", {
      value: ns,
      configurable: true,
      writable: true,
    });
    return db;
  }

  beforeEach(() => {
    accountDeletionLocks.assertCallableActorNotDeleting = async () => {};
    rateLimiter.isRateLimited = async () => false;
  });
  afterEach(() => {
    delete admin.firestore;
    rateLimiter.isRateLimited = realIsRateLimited;
    accountDeletionLocks.assertCallableActorNotDeleting = realActorLock;
  });

  it("hands the Circle on, tells the heir, and takes only the leaver's meet-ups", async () => {
    const db = useMemoryFirestore(
      circle({
        "goalSpaces/c1/meetups/hers": {
          organiserUid: "olive",
          going: ["olive", "sam"],
        },
        "goalSpaces/c1/meetups/his": {
          organiserUid: "sam",
          going: ["sam", "olive", "maya"],
        },
      })
    );
    expect(
      await index.leaveGoalSpace.run(
        { spaceId: "c1" },
        { auth: { uid: "olive" } }
      )
    ).toEqual({ ok: true });
    expect(db.data.get("goalSpaces/c1")).toMatchObject({
      ownerId: "sam",
      active: true,
    });
    expect(db.data.has("goalSpaces/c1/meetups/hers")).toBe(false);
    expect(db.data.get("goalSpaces/c1/meetups/his").going).toEqual([
      "sam",
      "maya",
    ]);
    expect(notices(db, "sam")).toHaveLength(1);
  });
});

describe("an owner's account being deleted hands the Circle on", () => {
  it("through the journeys cleanup", async () => {
    const firestore = memoryFirestore(
      circle({
        "accountDeletionRequests/olive": { status: "running" },
        "goalSpaces/c1/meetups/hers": {
          organiserUid: "olive",
          going: ["olive"],
        },
        "goalSpaces/c1/meetups/his": { organiserUid: "sam", going: ["sam"] },
      })
    );
    await cleanupGoalSpacesForUser({
      firestore,
      uid: "olive",
      logger: { warn: () => {} },
    });
    expect(firestore.data.get("goalSpaces/c1")).toMatchObject({
      ownerId: "sam",
      active: true,
      memberCount: 2,
    });
    expect(firestore.data.has("goalSpaces/c1/meetups/hers")).toBe(false);
    expect(firestore.data.has("goalSpaces/c1/meetups/his")).toBe(true);
    expect(notices(firestore, "sam")).toHaveLength(1);
  });

  it("through the cross-user scan, which runs first", async () => {
    const firestore = memoryFirestore(
      circle({
        "accountDeletionRequests/olive": { status: "running" },
        "goalSpaceInvites/K7P49M2H": { spaceId: "c1" },
      })
    );
    await cleanupSocial({
      firestore,
      uid: "olive",
      now: Date.now(),
      checkpoint: async () => {},
    });
    expect(firestore.data.get("goalSpaces/c1")).toMatchObject({
      ownerId: "sam",
      active: true,
      memberCount: 2,
      title: "Spring half",
      inviteCode: "K7P49M2H",
    });
    expect(firestore.data.get("goalSpaces/c1/members/sam").role).toBe("owner");
    expect(firestore.data.has("goalSpaces/c1/members/olive")).toBe(false);
    expect(firestore.data.has("goalSpaceInvites/K7P49M2H")).toBe(true);
    expect(notices(firestore, "sam")).toHaveLength(1);
  });

  it("and the cross-user scan still closes one nobody can take on", async () => {
    const firestore = memoryFirestore({
      "accountDeletionRequests/olive": { status: "running" },
      "goalSpaces/c1": {
        ownerId: "olive",
        title: "Spring half",
        active: true,
        memberCount: 2,
        inviteCode: "K7P49M2H",
      },
      "goalSpaces/c1/members/olive": { uid: "olive", joinedAt: 100 },
      "goalSpaces/c1/members/sam": { uid: "sam", joinedAt: 200 },
      "globalRestrictedUids/sam": { at: 1 },
      "goalSpaceInvites/K7P49M2H": { spaceId: "c1" },
      "goalSpaces/c1/meetups/his": { organiserUid: "sam", going: ["sam"] },
    });
    await cleanupSocial({
      firestore,
      uid: "olive",
      now: Date.now(),
      checkpoint: async () => {},
    });
    expect(firestore.data.get("goalSpaces/c1")).toMatchObject({
      ownerId: null,
      title: "Closed circle",
      active: false,
      memberCount: 1,
    });
    expect(firestore.data.has("goalSpaces/c1/meetups/his")).toBe(false);
    expect(firestore.data.has("goalSpaceInvites/K7P49M2H")).toBe(false);
    expect(notices(firestore, "sam")).toHaveLength(0);
  });
});

/**
 * GOALS-CORE-01 — account-deletion goal-space cleanup pins.
 *
 * cleanupGoalSpacesForUser must, for every circle the user is in:
 * delete their authored events (nobody else's), run the real
 * leaveGoalSpace semantics (member + journey gone, memberCount
 * decremented, the space handed to the member who joined earliest when
 * the owner deletes, or deactivated with nobody to take it), tolerate a
 * vanished space (stale journey dropped), and never let one bad space
 * block the rest of the deletion.
 *
 * The stub supports BOTH access styles the code under test mixes:
 * chained (collection().doc().collection()) used by the cleanup, and
 * path-string (firestore.doc("a/b"), firestore.collection("a/b/c"))
 * used inside goalSpaceMembership's transactions.
 */
import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { cleanupGoalSpacesForUser } = require("../lib/goalSpaceCleanup");

/* ── In-memory Firestore stub (docs keyed by full path) ─────────────── */

function applyData(existing, data) {
  return { ...(existing || {}), ...data };
}

function makeFirestore(initialDocs = {}) {
  const docs = new Map(Object.entries(initialDocs));

  function docRef(path) {
    return {
      __isDoc: true,
      path,
      id: path.split("/").pop(),
      collection: (sub) => collectionRef(`${path}/${sub}`),
      get: async () => snapshotOf(path),
      set: async (data) => docs.set(path, { ...data }),
      update: async (data) => docs.set(path, applyData(docs.get(path), data)),
      delete: async () => {
        docs.delete(path);
      },
    };
  }

  function snapshotOf(path) {
    return {
      exists: docs.has(path),
      id: path.split("/").pop(),
      ref: docRef(path),
      data: () => docs.get(path),
    };
  }

  function collectionRef(path, constraints = {}) {
    return {
      __isCollection: true,
      path,
      doc: (id) => docRef(`${path}/${id}`),
      where: (field, op, value) =>
        collectionRef(path, { ...constraints, where: [field, op, value] }),
      get: async () => {
        const depth = path.split("/").length;
        const rows = [...docs.keys()]
          .filter(
            (p) => p.startsWith(`${path}/`) && p.split("/").length === depth + 1
          )
          .map((p) => snapshotOf(p))
          .filter((s) => {
            if (!constraints.where) return true;
            const [field, op, value] = constraints.where;
            const data = s.data();
            if (op === "==") return data && data[field] === value;
            if (op === "array-contains") {
              return (
                data &&
                Array.isArray(data[field]) &&
                data[field].includes(value)
              );
            }
            throw new Error(`stub: unsupported op ${op}`);
          });
        return { empty: rows.length === 0, size: rows.length, docs: rows };
      },
    };
  }

  const firestore = {
    __docs: docs,
    // Path-string style (goalSpaceMembership) AND chained style (cleanup).
    doc: (path) => docRef(path),
    collection: (path) => collectionRef(path),
    batch: () => {
      const ops = [];
      return {
        set: (ref, data) => ops.push(() => docs.set(ref.path, { ...data })),
        delete: (ref) => ops.push(() => docs.delete(ref.path)),
        commit: async () => ops.forEach((f) => f()),
      };
    },
    runTransaction: async (fn) => {
      const writes = [];
      const tx = {
        get: async (refOrQuery) =>
          refOrQuery.__isDoc ? snapshotOf(refOrQuery.path) : refOrQuery.get(),
        set: (ref, data) => writes.push(() => docs.set(ref.path, { ...data })),
        update: (ref, data) =>
          writes.push(() =>
            docs.set(ref.path, applyData(docs.get(ref.path), data))
          ),
        delete: (ref) => writes.push(() => docs.delete(ref.path)),
      };
      const value = await fn(tx);
      writes.forEach((w) => w());
      return value;
    },
  };
  return firestore;
}

/* ── Fixtures matching goalSpaceMembership's doc shapes ─────────────── */

function seededCircle({
  ownerId = "owner",
  members = ["owner"],
  active = true,
} = {}) {
  const seed = {
    "goalSpaces/s1": {
      id: "s1",
      type: "strength_block",
      title: "8-week block",
      visibility: "invite_only",
      ownerId,
      memberCount: members.length,
      maxMembers: 8,
      targetDate: null,
      active,
      inviteCode: "code-1",
      createdAt: 1000,
    },
  };
  for (const uid of members) {
    seed[`goalSpaces/s1/members/${uid}`] = {
      uid,
      displayName: uid,
      photoURL: null,
      role: uid === ownerId ? "owner" : "member",
      joinedAt: 1000,
    };
    seed[`users/${uid}/journeys/s1`] = {
      id: "s1",
      type: "strength_block",
      title: "8-week block",
      goalSpaceId: "s1",
      targetDate: null,
      createdAt: 1000,
    };
  }
  return seed;
}

const silent = { warn: () => {} };

describe("cleanupGoalSpacesForUser", () => {
  it("member deletion: authored events gone, others kept, count decremented (unit::accountDeletion.goalSpaceMemberships, unit::accountDeletion.goalSpaceEvents)", async () => {
    const db = makeFirestore({
      ...seededCircle({ members: ["owner", "u2"] }),
      "goalSpaces/s1/events/e1": {
        uid: "u2",
        kind: "weekly_check_in",
        createdAt: 1,
      },
      "goalSpaces/s1/events/e2": {
        uid: "owner",
        kind: "milestone",
        createdAt: 2,
      },
    });
    await cleanupGoalSpacesForUser({
      firestore: db,
      uid: "u2",
      logger: silent,
    });

    expect(db.__docs.has("goalSpaces/s1/events/e1")).toBe(false); // theirs
    expect(db.__docs.has("goalSpaces/s1/events/e2")).toBe(true); // owner's kept
    expect(db.__docs.has("goalSpaces/s1/members/u2")).toBe(false);
    expect(db.__docs.has("users/u2/journeys/s1")).toBe(false);
    const space = db.__docs.get("goalSpaces/s1");
    expect(space.memberCount).toBe(1);
    expect(space.active).toBe(true); // non-owner leaving keeps it live
  });

  it("supporter sweep: the deleted user's uid leaves OTHER members' supporterIds (SOCIAL-FOCUS-01)", async () => {
    const db = makeFirestore({
      ...seededCircle({ members: ["owner", "u2"] }),
      // Owner's focus check-in that u2 (and someone else) backed —
      // authored by the owner, so u2's deletion must NOT delete it,
      // only pull u2's uid out of supporterIds.
      "goalSpaces/s1/events/owner_2026-07-12": {
        uid: "owner",
        kind: "weekly_check_in",
        weekKey: "2026-07-12",
        weeklyFocus: "running",
        supporterIds: ["u2", "u3"],
        createdAt: 5,
      },
    });
    await cleanupGoalSpacesForUser({
      firestore: db,
      uid: "u2",
      logger: silent,
    });

    const event = db.__docs.get("goalSpaces/s1/events/owner_2026-07-12");
    expect(event).toBeTruthy(); // authored by owner — survives
    expect(event.supporterIds).toEqual(["u3"]); // u2's uid swept
    expect(event.weeklyFocus).toBe("running"); // rest untouched
  });

  it("owner deletion hands the space to the member left in it", async () => {
    const db = makeFirestore(seededCircle({ members: ["owner", "u2"] }));
    await cleanupGoalSpacesForUser({
      firestore: db,
      uid: "owner",
      logger: silent,
    });

    expect(db.__docs.has("goalSpaces/s1/members/owner")).toBe(false);
    expect(db.__docs.has("users/owner/journeys/s1")).toBe(false);
    const space = db.__docs.get("goalSpaces/s1");
    expect(space.active).toBe(true);
    expect(space.ownerId).toBe("u2");
    expect(space.memberCount).toBe(1);
    // The surviving member stays, now as its owner.
    expect(db.__docs.get("goalSpaces/s1/members/u2").role).toBe("owner");
    expect(db.__docs.has("users/u2/journeys/s1")).toBe(true);
  });

  it("owner deletion deactivates a space nobody else is in", async () => {
    const db = makeFirestore(seededCircle({ members: ["owner"] }));
    await cleanupGoalSpacesForUser({
      firestore: db,
      uid: "owner",
      logger: silent,
    });
    const space = db.__docs.get("goalSpaces/s1");
    expect(space.active).toBe(false);
    expect(space.memberCount).toBe(0);
  });

  it("a vanished space just drops the stale journey pointer", async () => {
    const db = makeFirestore({
      "users/u9/journeys/ghost": { id: "ghost", goalSpaceId: "ghost" },
    });
    await cleanupGoalSpacesForUser({
      firestore: db,
      uid: "u9",
      logger: silent,
    });
    expect(db.__docs.has("users/u9/journeys/ghost")).toBe(false);
  });

  it("a failed space rejects after preserving completed cleanup for retry", async () => {
    const db = makeFirestore({
      ...seededCircle({ members: ["owner", "u2"] }),
      // Second membership whose space doc is corrupt enough to throw
      // inside leaveGoalSpace (memberCount missing → update still works
      // in the stub, so instead break the events query path by making
      // the journey point at a space with a poisoned events read).
      "users/u2/journeys/s2": { id: "s2", goalSpaceId: "s2" },
    });
    // Poison s2's events query.
    const realCollection = db.collection;
    db.collection = (path) => {
      const ref = realCollection(path);
      if (path === "goalSpaces") {
        const realDoc = ref.doc;
        ref.doc = (id) => {
          const d = realDoc(id);
          if (id === "s2") {
            d.collection = () => ({
              where: () => ({
                get: async () => {
                  throw new Error("boom");
                },
              }),
            });
          }
          return d;
        };
      }
      return ref;
    };
    const warnings = [];
    await expect(
      cleanupGoalSpacesForUser({
        firestore: db,
        uid: "u2",
        logger: { warn: (...a) => warnings.push(a.join(" ")) },
      })
    ).rejects.toThrow("boom");
    // s1 (healthy) fully cleaned despite s2 failing.
    expect(db.__docs.has("goalSpaces/s1/members/u2")).toBe(false);
    expect(db.__docs.has("users/u2/journeys/s1")).toBe(false);
    expect(warnings.some((w) => w.includes("s2"))).toBe(true);
  });

  it("meet-ups (Run26 call 4): the member's own go, their uid leaves the others' going lists (unit::accountDeletion.goalSpaceMeetups)", async () => {
    const db = makeFirestore({
      ...seededCircle({ members: ["owner", "u2", "u3"] }),
      "goalSpaces/s1/meetups/m1": {
        organiserUid: "u2",
        going: ["u2", "u3"],
        startsAt: 5,
      },
      "goalSpaces/s1/meetups/m2": {
        organiserUid: "owner",
        going: ["owner", "u2", "u3"],
        startsAt: 6,
      },
    });
    await cleanupGoalSpacesForUser({
      firestore: db,
      uid: "u2",
      logger: silent,
    });
    expect(db.__docs.has("goalSpaces/s1/meetups/m1")).toBe(false);
    expect(db.__docs.get("goalSpaces/s1/meetups/m2").going).toEqual([
      "owner",
      "u3",
    ]);
  });

  it("meet-ups (Run26 call 4): the owner's deletion that ends the Circle takes every meet-up", async () => {
    const db = makeFirestore({
      ...seededCircle({ members: ["owner", "u2"] }),
      // u2 cannot take the Circle on, so it ends.
      "globalRestrictedUids/u2": { at: 1 },
      "goalSpaces/s1/meetups/m1": {
        organiserUid: "u2",
        going: ["u2"],
        startsAt: 5,
      },
    });
    await cleanupGoalSpacesForUser({
      firestore: db,
      uid: "owner",
      logger: silent,
    });
    expect(db.__docs.get("goalSpaces/s1").active).toBe(false);
    expect(db.__docs.has("goalSpaces/s1/meetups/m1")).toBe(false);
  });

  it("meet-ups (Run26 call 4): the owner's deletion that hands the Circle on takes only theirs", async () => {
    const db = makeFirestore({
      ...seededCircle({ members: ["owner", "u2"] }),
      "goalSpaces/s1/meetups/m1": {
        organiserUid: "u2",
        going: ["u2", "owner"],
        startsAt: 5,
      },
      "goalSpaces/s1/meetups/m2": {
        organiserUid: "owner",
        going: ["owner", "u2"],
        startsAt: 6,
      },
    });
    await cleanupGoalSpacesForUser({
      firestore: db,
      uid: "owner",
      logger: silent,
    });
    expect(db.__docs.get("goalSpaces/s1").active).toBe(true);
    expect(db.__docs.get("goalSpaces/s1/meetups/m1").going).toEqual(["u2"]);
    expect(db.__docs.has("goalSpaces/s1/meetups/m2")).toBe(false);
  });

  it("no memberships is a clean no-op", async () => {
    const db = makeFirestore();
    await expect(
      cleanupGoalSpacesForUser({ firestore: db, uid: "nobody", logger: silent })
    ).resolves.toBeUndefined();
  });
});

/**
 * Tests for the moderation gate: the owner, from ADMIN_UIDS, and a
 * moderator the owner added. The gate is the trust boundary
 * for every moderation callable — a bug here would either lock
 * legitimate moderators out (false negative) or let regular
 * users hit privileged endpoints (false positive). Both are
 * tested.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const {
  isAdminUid,
  getAdminUidAllowlist,
  assertOwnerCallable,
  assertModeratorCallable,
} = require("../adminAuth");
const { memoryFirestore } = require("./helpers/memoryFirestore.cjs");

const originalEnv = { ...process.env };

beforeEach(() => {
  delete process.env.ADMIN_UIDS;
});

afterEach(() => {
  process.env = { ...originalEnv };
});

describe("getAdminUidAllowlist", () => {
  it("returns an empty Set when ADMIN_UIDS is unset (fail-closed)", () => {
    // The bedrock: no env → no admins. A deploy that forgot to
    // set the env should fail every moderator action, not
    // silently allow everyone.
    const list = getAdminUidAllowlist();
    expect(list).toBeInstanceOf(Set);
    expect(list.size).toBe(0);
  });

  it("returns an empty Set when ADMIN_UIDS is blank/whitespace", () => {
    process.env.ADMIN_UIDS = "   ";
    expect(getAdminUidAllowlist().size).toBe(0);
  });

  it("parses a single uid", () => {
    process.env.ADMIN_UIDS = "uid-alice";
    const list = getAdminUidAllowlist();
    expect(list.has("uid-alice")).toBe(true);
    expect(list.size).toBe(1);
  });

  it("parses comma-separated multiple uids", () => {
    process.env.ADMIN_UIDS = "uid-alice,uid-bob,uid-charlie";
    const list = getAdminUidAllowlist();
    expect(list.has("uid-alice")).toBe(true);
    expect(list.has("uid-bob")).toBe(true);
    expect(list.has("uid-charlie")).toBe(true);
    expect(list.size).toBe(3);
  });

  it("trims whitespace around each uid", () => {
    // Pin tolerance — operator pasting from a tracker often
    // leaves spaces in. Don't fail closed on that.
    process.env.ADMIN_UIDS = " uid-alice , uid-bob  , uid-charlie ";
    const list = getAdminUidAllowlist();
    expect(list.has("uid-alice")).toBe(true);
    expect(list.has("uid-bob")).toBe(true);
    expect(list.has("uid-charlie")).toBe(true);
    expect(list.size).toBe(3);
  });

  it("filters out empty entries from trailing commas", () => {
    process.env.ADMIN_UIDS = "uid-alice,,uid-bob,";
    const list = getAdminUidAllowlist();
    expect(list.size).toBe(2);
  });
});

describe("isAdminUid", () => {
  it("returns false when ADMIN_UIDS is unset (fail-closed)", () => {
    expect(isAdminUid("any-uid")).toBe(false);
  });

  it("returns true for a listed uid", () => {
    process.env.ADMIN_UIDS = "uid-alice,uid-bob";
    expect(isAdminUid("uid-alice")).toBe(true);
    expect(isAdminUid("uid-bob")).toBe(true);
  });

  it("returns false for an unlisted uid", () => {
    process.env.ADMIN_UIDS = "uid-alice";
    expect(isAdminUid("uid-bob")).toBe(false);
  });

  it("returns false for non-string inputs", () => {
    process.env.ADMIN_UIDS = "uid-alice";
    expect(isAdminUid(undefined)).toBe(false);
    expect(isAdminUid(null)).toBe(false);
    expect(isAdminUid(123)).toBe(false);
    expect(isAdminUid("")).toBe(false);
  });

  it("re-reads env on every call (no module-load capture)", () => {
    // Pin that the gate isn't cached at module load: whatever
    // process.env.ADMIN_UIDS holds at the call is the allowlist.
    // In production the value comes from functions/.env and changes
    // with a functions deploy (functions:config:set is gone under
    // firebase-functions v7); the env var is read on the next call.
    process.env.ADMIN_UIDS = "uid-alice";
    expect(isAdminUid("uid-alice")).toBe(true);
    process.env.ADMIN_UIDS = "uid-bob";
    expect(isAdminUid("uid-alice")).toBe(false);
    expect(isAdminUid("uid-bob")).toBe(true);
  });
});

const REFUSED = {
  // The error must be a firebase-functions HttpsError so the client SDK
  // surfaces it as a recognisable code, not a generic 500. Not
  // 'unauthenticated': that case has its own check in each callable.
  code: "permission-denied",
  httpErrorCode: expect.anything(),
};

describe("assertOwnerCallable", () => {
  it("lets the owner through and refuses anyone else", () => {
    process.env.ADMIN_UIDS = "uid-alice";
    expect(() => assertOwnerCallable("uid-alice")).not.toThrow();
    for (const uid of ["uid-bob", "", undefined, null])
      expect(() => assertOwnerCallable(uid)).toThrow(
        expect.objectContaining(REFUSED)
      );
  });

  it("refuses everyone when ADMIN_UIDS is unset (fail-closed)", () => {
    expect(() => assertOwnerCallable("uid-alice")).toThrow(
      expect.objectContaining(REFUSED)
    );
  });
});

describe("assertModeratorCallable", () => {
  const RECORD = "users/uid-bob/_engine/moderator";
  const added = () => memoryFirestore({ [RECORD]: { role: "moderator" } });

  it("lets the owner through without a read", async () => {
    process.env.ADMIN_UIDS = "uid-alice";
    const db = memoryFirestore({});
    db.failures.set("get:users/uid-alice/_engine/moderator", new Error("read"));
    await expect(
      assertModeratorCallable(db, "uid-alice")
    ).resolves.toBeUndefined();
  });

  it("lets a moderator through, and stops them from the call after they are removed", async () => {
    const db = added();
    await expect(
      assertModeratorCallable(db, "uid-bob")
    ).resolves.toBeUndefined();
    db.data.delete(RECORD);
    await expect(assertModeratorCallable(db, "uid-bob")).rejects.toMatchObject(
      REFUSED
    );
  });

  it("refuses anyone else, and a record that does not say moderator", async () => {
    process.env.ADMIN_UIDS = "uid-alice";
    for (const uid of ["uid-carol", "", undefined, null, 7])
      await expect(assertModeratorCallable(added(), uid)).rejects.toMatchObject(
        REFUSED
      );
    for (const record of [{}, { role: "owner" }, { role: true }])
      await expect(
        assertModeratorCallable(
          memoryFirestore({ [RECORD]: record }),
          "uid-bob"
        )
      ).rejects.toMatchObject(REFUSED);
  });

  it("lets nobody through on a read that failed", async () => {
    const db = {
      doc: () => ({
        get: async () => {
          throw new Error("unavailable");
        },
      }),
    };
    await expect(assertModeratorCallable(db, "uid-bob")).rejects.toThrow(
      "unavailable"
    );
  });

  it("reads with the transaction it is given", async () => {
    const tx = { get: async () => ({ exists: false, data: () => undefined }) };
    await expect(
      assertModeratorCallable(added(), "uid-bob", tx)
    ).rejects.toMatchObject(REFUSED);
  });
});

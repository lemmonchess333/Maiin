/**
 * A feed post held private until the server has read it
 * (lib/heldPosts.js), driven against the in-memory Firestore so each test
 * holds what other people could read afterwards.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
process.env.GCLOUD_PROJECT ||= "tropos-unit-test";
const {
  memoryFirestore,
  fieldDelete,
} = require("./helpers/memoryFirestore.cjs");
const {
  DELIVERY_TRIES,
  SWEEP_AFTER_MS,
  heldAudience,
  isShown,
  settleHeldPost,
  sweepHeldPosts,
} = require("../lib/heldPosts");

const POST = "activities/post-1";
const AUTHOR = "alice";
const NOW = Date.UTC(2026, 11, 29, 12);

function held(fields = {}) {
  return {
    authorId: AUTHOR,
    authorName: "Alice",
    type: "run",
    visibility: "private",
    requestedVisibility: "followers",
    runName: "Morning run",
    caption: "Cold out",
    ...fields,
  };
}

function settle(db, path = POST) {
  return settleHeldPost({
    firestore: db,
    ref: db.doc(path),
    deleteField: fieldDelete,
    serverTimestamp: () => "now",
  });
}

afterEach(() => vi.unstubAllEnvs());

describe("heldAudience and isShown", () => {
  it("names an audience only for a private post that asks for one", () => {
    expect(heldAudience(held())).toBe("followers");
    expect(heldAudience(held({ requestedVisibility: "public" }))).toBe(
      "public"
    );
    expect(heldAudience(held({ requestedVisibility: "everyone" }))).toBeNull();
    expect(heldAudience(held({ requestedVisibility: "private" }))).toBeNull();
    expect(heldAudience(held({ visibility: "public" }))).toBeNull();
    expect(heldAudience({ visibility: "private" })).toBeNull();
    expect(heldAudience(null)).toBeNull();
  });

  it("counts a post as shown only while others may read it", () => {
    expect(isShown({ visibility: "public" })).toBe(true);
    expect(isShown({ visibility: "followers" })).toBe(true);
    expect(isShown({ visibility: "public", flagged: true })).toBe(false);
    expect(isShown({ visibility: "private" })).toBe(false);
    expect(isShown({})).toBe(false);
    expect(isShown(null)).toBe(false);
  });
});

describe("settleHeldPost", () => {
  it.each(["public", "followers"])(
    "gives a clean post the audience it asked for (%s)",
    async (requestedVisibility) => {
      const db = memoryFirestore({ [POST]: held({ requestedVisibility }) });
      const { outcome, data } = await settle(db);
      expect(outcome).toBe("published");
      const stored = db.data.get(POST);
      expect(stored.visibility).toBe(requestedVisibility);
      expect(stored).not.toHaveProperty("requestedVisibility");
      // What the caller goes on with is what is stored.
      expect(data).toEqual(stored);
    }
  );

  it.each([
    ["caption", { caption: "what a sh1t\nrun" }],
    ["runName", { runName: "fuck! hills" }],
    ["authorName", { authorName: "shit head" }],
    ["exercises", { exercises: [{ name: "shit", summary: "3 × 8" }] }],
    ["size", { routePreview: Array(100).fill({ lat: 0, n: "y".repeat(900) }) }],
  ])("keeps a post private when its %s is refused", async (field, fields) => {
    const db = memoryFirestore({ [POST]: held(fields) });
    expect(await settle(db)).toMatchObject({ outcome: "flagged", field });
    const stored = db.data.get(POST);
    expect(stored).toMatchObject({
      visibility: "private",
      flagged: true,
      autoFlagged: true,
      flaggedField: field,
      flaggedAt: "now",
    });
    expect(stored).not.toHaveProperty("requestedVisibility");
  });

  // Food and training words a filter that reads parts of words would stop.
  it.each([
    "Cockles and mussels, then a tempo",
    "Power snatch day, butt kicks to warm up",
    "Chicken breast and Scotch bonnet",
    "Hardcore hill reps round Scunthorpe",
  ])("publishes ordinary words: %s", async (caption) => {
    const db = memoryFirestore({ [POST]: held({ caption }) });
    expect((await settle(db)).outcome).toBe("published");
  });

  it("leaves a post its author took back gone", async () => {
    const db = memoryFirestore({});
    expect(await settle(db)).toEqual({ outcome: "gone", data: null });
    expect(db.operations).toEqual([]);
  });

  it("decides once: a second run writes nothing and answers with the post", async () => {
    const db = memoryFirestore({ [POST]: held() });
    await settle(db);
    const writes = db.operations.length;
    const again = await settle(db);
    expect(again.outcome).toBe("none");
    expect(isShown(again.data)).toBe(true);
    expect(db.operations).toHaveLength(writes);
  });

  it.each([
    [
      "is restricted",
      { [`globalRestrictedUids/${AUTHOR}`]: { reason: "abuse" } },
    ],
    [
      "is being deleted",
      { [`accountDeletionRequests/${AUTHOR}`]: { status: "running" } },
    ],
  ])("publishes nothing for an account that %s", async (_label, extra) => {
    const db = memoryFirestore({ [POST]: held(), ...extra });
    const { outcome, data } = await settle(db);
    expect(outcome).toBe("withheld");
    expect(isShown(data)).toBe(false);
    expect(db.data.get(POST)).toMatchObject({ visibility: "private" });
    // Nor later, when the restriction is lifted.
    expect(db.data.get(POST)).not.toHaveProperty("requestedVisibility");
  });

  it("keeps App Review's account to its followers", async () => {
    vi.stubEnv("DISCOVERY_HIDDEN_UIDS", AUTHOR);
    const db = memoryFirestore({
      [POST]: held({ requestedVisibility: "public" }),
    });
    await settle(db);
    expect(db.data.get(POST)).toMatchObject({
      visibility: "followers",
      discoveryHidden: true,
    });
  });
});

describe("sweepHeldPosts", () => {
  const at = (ms) => ({ toMillis: () => ms });
  const OLD = NOW - SWEEP_AFTER_MS - 1;
  let logger;

  beforeEach(() => {
    logger = { error: vi.fn() };
  });

  // structuredClone in the fake cannot copy a timestamp's function, so the
  // posts are seeded, not written.
  function sweep(db, deliver) {
    return sweepHeldPosts({
      firestore: db,
      now: NOW,
      deliver,
      deleteField: fieldDelete,
      serverTimestamp: () => "now",
      logger,
    });
  }

  it("publishes the posts an outage left, and only those", async () => {
    const db = memoryFirestore({
      "activities/old": held({ createdAt: OLD }),
      "activities/rude": held({ createdAt: OLD, caption: "shit head" }),
      "activities/kept-private": {
        ...held({ createdAt: OLD }),
        requestedVisibility: undefined,
      },
    });
    const deliver = vi.fn();
    expect(await sweep(db, deliver)).toEqual({
      published: 1,
      flagged: 1,
      withheld: 0,
      over: 0,
      failed: 0,
    });
    expect(deliver).toHaveBeenCalledTimes(1);
    expect(deliver.mock.calls[0][0].path).toBe("activities/old");
    expect(deliver.mock.calls[0][1].visibility).toBe("followers");
    expect(db.data.get("activities/rude").visibility).toBe("private");
    expect(db.data.get("activities/kept-private").visibility).toBe("private");
  });

  it("leaves a new post to the trigger", async () => {
    const young = { ...held(), createdAt: at(NOW - SWEEP_AFTER_MS + 1) };
    const settled = vi.fn();
    const db = {
      collection: () => ({
        where: () => ({
          limit: () => ({
            get: async () => ({
              docs: [{ id: "young", ref: {}, data: () => young }],
            }),
          }),
        }),
      }),
      runTransaction: settled,
    };
    await sweep(db, vi.fn());
    expect(settled).not.toHaveBeenCalled();
  });

  it("goes on past a post that fails, which stays private for the next sweep", async () => {
    const db = memoryFirestore({
      "activities/a-broken": held({ createdAt: OLD }),
      "activities/b-fine": held({ createdAt: OLD }),
    });
    db.failures.set("update:activities/a-broken", new Error("unavailable"));
    const deliver = vi.fn();
    expect(await sweep(db, deliver)).toMatchObject({ published: 1, failed: 1 });
    expect(db.data.get("activities/a-broken")).toMatchObject({
      visibility: "private",
      requestedVisibility: "followers",
    });
    db.failures.clear();
    expect(await sweep(db, deliver)).toMatchObject({ published: 1, failed: 0 });
    expect(db.data.get("activities/a-broken").visibility).toBe("followers");
  });

  it("tries a post's feeds again before giving up on them", async () => {
    const db = memoryFirestore({ "activities/old": held({ createdAt: OLD }) });
    const deliver = vi
      .fn()
      .mockRejectedValueOnce(new Error("unavailable"))
      .mockResolvedValue(undefined);
    expect(await sweep(db, deliver)).toMatchObject({ failed: 0 });
    expect(deliver).toHaveBeenCalledTimes(2);

    const down = memoryFirestore({
      "activities/old": held({ createdAt: OLD }),
    });
    const never = vi.fn().mockRejectedValue(new Error("unavailable"));
    expect(await sweep(down, never)).toMatchObject({ failed: 1 });
    expect(never).toHaveBeenCalledTimes(DELIVERY_TRIES);
    expect(logger.error).toHaveBeenCalled();
  });
});

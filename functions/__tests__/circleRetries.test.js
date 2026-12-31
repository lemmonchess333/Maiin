/**
 * A Circle request sent again because its answer was lost on weak signal.
 *
 * The phone names a meet-up, or a new Circle, once per draft, so the second
 * request is the first one again: one meet-up, and each member told once;
 * one Circle, with one invite code. Without the phone's name for it the
 * server made a new one each time, and everybody was told twice.
 *
 * Driven through the callables against the in-memory database, with the
 * requests the app sends. What a repeat may and may not do is in
 * circleMeetups.test.js and goalSpaceMembership.test.js.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

process.env.GCLOUD_PROJECT = process.env.GCLOUD_PROJECT || "demo-tropos";

const admin = require("../lib/adminSdk");
const rateLimiter = require("../rateLimiter");
const { memoryFirestore, increment } = require("./helpers/memoryFirestore.cjs");
const { circleMeetup, createGoalSpace } = require("../index");
/* The handle index.js took as it loaded, which names the sender. */
const indexDb = admin.firestore();

const MAYA = { auth: { uid: "maya" } };

let clock;
function useMemoryFirestore(seed) {
  const db = memoryFirestore(seed);
  const ns = Object.assign(() => db, admin.firestore, {
    // Each write's time is its own, so a notice written again shows.
    FieldValue: { serverTimestamp: () => ({ at: ++clock }), increment },
  });
  Object.defineProperty(admin, "firestore", {
    value: ns,
    configurable: true,
    writable: true,
  });
  vi.spyOn(indexDb, "doc").mockImplementation((path) => db.doc(path));
  return db;
}

beforeEach(() => {
  clock = 0;
  vi.spyOn(rateLimiter, "isRateLimited").mockResolvedValue(false);
});
afterEach(() => {
  delete admin.firestore;
  vi.restoreAllMocks();
});

const under = (db, prefix) =>
  [...db.data.keys()].filter((path) => path.startsWith(prefix));

describe("a meet-up planned again", () => {
  const circle = () => ({
    "goalSpaces/c1": { ownerId: "owner", active: true, memberCount: 3 },
    ...Object.fromEntries(
      ["owner", "maya", "sam"].flatMap((uid) => [
        [`goalSpaces/c1/members/${uid}`, { uid, displayName: uid }],
        [`users/${uid}`, {}],
      ])
    ),
  });
  const plan = (more = {}) =>
    circleMeetup.run(
      {
        action: "plan",
        spaceId: "c1",
        meetup: {
          sport: "run",
          title: "Saturday long run",
          place: "Tooting Lido gate",
          startsAt: Date.now() + 46 * 3_600_000,
          timeZone: "Europe/London",
        },
        ...more,
      },
      MAYA
    );

  it("is the one meet-up, and each member is told once", async () => {
    const db = useMemoryFirestore(circle());
    const meetupId = "0b9d7c1e-5a55-4a53-9d0b-7d2f0c6b1a11";
    const first = await plan({ meetupId });
    const notices = under(db, "notifications/");
    expect(notices).toHaveLength(2);
    const told = notices.map((path) => db.data.get(path));

    const again = await plan({ meetupId });

    expect(first).toEqual({ ok: true, meetupId });
    expect(again).toEqual(first);
    expect(under(db, "goalSpaces/c1/meetups/")).toEqual([
      `goalSpaces/c1/meetups/${meetupId}`,
    ]);
    expect(under(db, "notifications/")).toEqual(notices);
    expect(notices.map((path) => db.data.get(path))).toEqual(told);
  });

  it("without a name for it, is planned under one the server makes", async () => {
    const db = useMemoryFirestore(circle());
    const { meetupId } = await plan();
    expect(under(db, "goalSpaces/c1/meetups/")).toEqual([
      `goalSpaces/c1/meetups/${meetupId}`,
    ]);
  });
});

describe("a Circle started again", () => {
  it("is the one Circle, with the invite code the first answer carried", async () => {
    const db = useMemoryFirestore({
      "users/maya": {},
      "users/maya/public/profile": { displayName: "Maya" },
    });
    const input = {
      type: "race",
      title: "Spring half",
      spaceId: "3c0f2f0e-7f0c-4a39-8f5b-0c1f6f3f2b22",
    };
    const first = await createGoalSpace.run(input, MAYA);
    const again = await createGoalSpace.run(input, MAYA);
    expect(first.spaceId).toBe(input.spaceId);
    expect(again).toEqual(first);
    expect(under(db, "goalSpaceInvites/")).toEqual([
      `goalSpaceInvites/${first.inviteCode}`,
    ]);
    expect(under(db, "users/maya/journeys/")).toHaveLength(1);
    expect(under(db, `goalSpaces/${input.spaceId}/events/`)).toHaveLength(1);
  });
});

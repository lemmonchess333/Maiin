/**
 * The follow notices, bounded and named by the server.
 *
 *   - One account can tell thirty people in a day that it followed them or
 *     asked to; past that the follow or the request stands and is not
 *     announced. A yes to a request, and a join from an invite, are never
 *     counted, nor is a notice nobody would have received.
 *   - A name the word filter refuses is never written into a notice: it
 *     says "Someone".
 *
 * Driven through the triggers against the in-memory database, with the real
 * rate limiter.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
process.env.GCLOUD_PROJECT ||= "tropos-unit-test";
const { memoryFirestore } = require("./helpers/memoryFirestore.cjs");
const { onFollowerCreated, onFollowRequestCreated } = require("../index");
const admin = require("../lib/adminSdk");
const db = admin.firestore();

const FROM = "sender";
const PER_DAY = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
/** A name the word filter refuses (objectionableText.test.js). */
const REFUSED = "shit";

let firestore;
let events = 0;

beforeEach(() => {
  firestore = memoryFirestore({
    [`users/${FROM}`]: {},
    [`users/${FROM}/public/profile`]: { displayName: "Maya" },
  });
  vi.spyOn(db, "doc").mockImplementation(firestore.doc);
  vi.spyOn(db, "collection").mockImplementation(firestore.collection);
  vi.spyOn(db, "runTransaction").mockImplementation(firestore.runTransaction);
  vi.spyOn(admin.firestore.FieldValue, "serverTimestamp").mockImplementation(
    () => ({ seconds: Math.floor(Date.now() / 1000), nanoseconds: 0 })
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function source(path, data) {
  firestore.data.set(path, data);
  return {
    exists: true,
    ref: firestore.doc(path),
    createTime: { seconds: Math.floor(Date.now() / 1000), nanoseconds: 0 },
    data: () => data,
  };
}

/** `to` turns New followers on; it is off by default. */
function person(to, preferences = { follows: true }) {
  firestore.data.set(`users/${to}`, { notificationPreferences: preferences });
}

const follow = (to, edge = {}, from = FROM) =>
  onFollowerCreated.run(source(`followers/${to}/users/${from}`, edge), {
    eventId: `follow-${++events}`,
    params: { uid: to, followerUid: from },
  });

const ask = (to, request = {}, from = FROM) =>
  onFollowRequestCreated.run(
    source(`followRequests/${to}/users/${from}`, request),
    { eventId: `ask-${++events}`, params: { uid: to, requesterUid: from } }
  );

const notice = (to, id) =>
  firestore.data.get(`notifications/${to}/items/${id}`);
const noticesSent = () =>
  [...firestore.data.keys()].filter((path) =>
    /^notifications\/[^/]+\/items\//.test(path)
  ).length;

describe("how many follow notices one account sends in a day", () => {
  it("announces the first thirty people, follows and requests together, and no more", async () => {
    for (let i = 0; i < PER_DAY + 5; i++) {
      person(`p${i}`);
      await (i % 2 ? ask(`p${i}`) : follow(`p${i}`));
    }
    expect(noticesSent()).toBe(PER_DAY);
    expect(notice("p0", `follow_${FROM}`)).toBeTruthy();
    expect(notice(`p${PER_DAY}`, `follow_${FROM}`)).toBeUndefined();
    // The request itself still waits in the other person's list.
    expect(
      firestore.data.has(`followRequests/p${PER_DAY + 1}/users/${FROM}`)
    ).toBe(true);
  });

  it("starts again a day later", async () => {
    for (let i = 0; i < PER_DAY; i++) {
      person(`p${i}`);
      await ask(`p${i}`);
    }
    person("next");
    await ask("next");
    expect(notice("next", `follow_request_${FROM}`)).toBeUndefined();

    vi.useFakeTimers({
      now: Date.now() + DAY_MS + 60_000,
      toFake: ["Date"],
    });
    person("tomorrow");
    await ask("tomorrow");
    expect(notice("tomorrow", `follow_request_${FROM}`)).toBeTruthy();
  });

  it("counts each account on its own", async () => {
    for (let i = 0; i < PER_DAY; i++) {
      person(`p${i}`);
      await ask(`p${i}`);
    }
    firestore.data.set("users/other", {});
    person("next");
    await ask("next", {}, "other");
    expect(notice("next", "follow_request_other")).toBeTruthy();
  });

  it("does not count a notice that is not written: off, blocked, or the same one again", async () => {
    for (let i = 0; i < PER_DAY; i++) {
      person(`off${i}`, { follows: false });
      await follow(`off${i}`);
      person(`blocker${i}`);
      firestore.data.set(`blocks/blocker${i}/users/${FROM}`, {});
      await ask(`blocker${i}`);
    }
    person("again");
    for (let i = 0; i < PER_DAY; i++) await ask("again");
    expect(noticesSent()).toBe(1);

    person("new");
    await ask("new");
    expect(notice("new", `follow_request_${FROM}`)).toBeTruthy();
  });

  it("still tells people about a yes to their request and a join from their invite", async () => {
    for (let i = 0; i < PER_DAY; i++) {
      person(`p${i}`);
      await ask(`p${i}`);
    }
    // FROM says yes to `asker`: the edge is asker's, following FROM.
    person("asker");
    await onFollowerCreated.run(
      source(`followers/${FROM}/users/asker`, { fromRequest: true }),
      { eventId: "yes", params: { uid: FROM, followerUid: "asker" } }
    );
    expect(notice("asker", `follow_accepted_${FROM}`)).toBeTruthy();

    person("inviter");
    await ask("inviter", { fromInvite: true });
    expect(notice("inviter", `follow_request_${FROM}`)).toMatchObject({
      message: "Maya joined from your invite and asked to follow you",
    });
  });
});

describe("a day's count that could not be read", () => {
  it("is tried again, and the notice is not lost", async () => {
    const counter = `get:rateLimits/${FROM}_followNotice`;
    person("reader");
    firestore.failures.set(counter, new Error("ABORTED"));
    await expect(ask("reader")).rejects.toThrow("ABORTED");
    expect(noticesSent()).toBe(0);

    // The platform delivers the event again.
    firestore.failures.delete(counter);
    await ask("reader");
    expect(notice("reader", `follow_request_${FROM}`)).toBeTruthy();
  });
});

describe("the name in a follow notice", () => {
  it.each([
    ["a follow", (to) => follow(to), `follow_${FROM}`, "started following you"],
    [
      "a request",
      (to) => ask(to),
      `follow_request_${FROM}`,
      "asked to follow you",
    ],
  ])(
    "is Someone in %s when the word filter refuses it",
    async (_, send, id, verb) => {
      firestore.data.set(`users/${FROM}/public/profile`, {
        displayName: REFUSED,
      });
      person("reader");
      await send("reader");
      expect(notice("reader", id)).toMatchObject({
        fromName: "Someone",
        message: `Someone ${verb}`,
      });
    }
  );

  it("is the person's own name otherwise", async () => {
    person("reader");
    await ask("reader");
    expect(notice("reader", `follow_request_${FROM}`)).toMatchObject({
      fromName: "Maya",
      message: "Maya asked to follow you",
    });
  });
});

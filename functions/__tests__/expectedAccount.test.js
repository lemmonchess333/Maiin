/**
 * A request made for one account and sent once another is signed in does
 * nothing (lib/expectedAccount.js): it is refused before the account is
 * read, the limiter is asked or anything is written. A request that names
 * the caller, or names nobody as a build from before the check does, goes on
 * as it did.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
process.env.GCLOUD_PROJECT ||= "demo-tropos";

const admin = require("../lib/adminSdk");
const locks = require("../lib/accountDeletionLocks");
const rateLimiter = require("../rateLimiter");
const handlers = require("../index");
const { SPACE_IDS } = require("../lib/spaceIds");
const { requestForAccount } = require("../lib/expectedAccount");

const spaceId = SPACE_IDS[0];
const post = { spaceId, postId: "p".repeat(20), body: "First parkrun done" };
/** Every callable that carries a person's own answers after a wait. */
const REQUESTS = {
  completeOnboarding: { profile: {} },
  configurePlan: { profileUpdates: {} },
  redeemInvite: { code: "K7P49M2H" },
  setEmailConsent: { weeklyReview: false },
  publishSpacePostCallable: post,
  editSpacePostCallable: { ...post, previousBody: "First parkrun" },
  uploadPhoto: { kind: "profile", base64: "/9j/" },
};
const bob = { auth: { uid: "bob", token: { email_verified: true } } };

let lock;
let limiter;
let firestore;
beforeEach(() => {
  // Stop a request that is let through at the first step past the check.
  lock = vi
    .spyOn(locks, "assertCallableActorNotDeleting")
    .mockRejectedValue(new Error("let through"));
  limiter = vi.spyOn(rateLimiter, "isRateLimited").mockResolvedValue(false);
  firestore = { doc: vi.fn(), collection: vi.fn(), runTransaction: vi.fn() };
  Object.defineProperty(admin, "firestore", {
    value: Object.assign(() => firestore, admin.firestore),
    configurable: true,
    writable: true,
  });
});
afterEach(() => {
  delete admin.firestore;
  vi.restoreAllMocks();
});

const untouched = () => {
  expect(lock).not.toHaveBeenCalled();
  expect(limiter).not.toHaveBeenCalled();
  for (const call of Object.values(firestore))
    expect(call).not.toHaveBeenCalled();
};

describe.each(Object.entries(REQUESTS))("%s", (name, request) => {
  it.each(["alice", null, "", 123, { uid: "bob" }])(
    "does nothing for bob when it was made for %j",
    async (expectedUid) => {
      await expect(
        handlers[name].run({ ...request, expectedUid }, bob)
      ).rejects.toMatchObject({
        code: "cancelled",
        details: { reason: "account-changed" },
      });
      untouched();
    }
  );

  it.each([
    ["names the caller", { expectedUid: "bob" }],
    ["names nobody", {}],
  ])("goes on when it %s", async (_, named) => {
    await expect(
      handlers[name].run({ ...request, ...named }, bob)
    ).rejects.not.toMatchObject({ code: "cancelled" });
    expect(lock).toHaveBeenCalledOnce();
  });

  it("asks for a sign-in before it looks at the name", async () => {
    await expect(
      handlers[name].run({ ...request, expectedUid: "alice" }, {})
    ).rejects.toMatchObject({ code: "unauthenticated" });
    untouched();
  });
});

it("hands on the request without the name, and leaves the sender's alone", () => {
  const sent = { weeklyReview: true, expectedUid: "bob" };
  expect(requestForAccount(sent, "bob", Error)).toEqual({ weeklyReview: true });
  expect(sent.expectedUid).toBe("bob");
  for (const other of [undefined, null, "text", { weeklyReview: true }])
    expect(requestForAccount(other, "bob", Error)).toBe(other);
});

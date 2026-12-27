/**
 * The app warns before deleting an account whose website subscription can
 * still charge, and the server tells the owner of one deleted anyway. Both
 * are the same question, asked by two copies of one rule.
 */
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { websiteCanCharge } from "@/lib/websiteSubscription";
import type { UserProfile } from "@/lib/auth";

const server = createRequire(import.meta.url)(
  "../../../functions/lib/webSubscription.js"
);
const DAY = 86_400_000;
const now = Date.parse("2027-12-28T12:00:00Z");
const web = (status: string, endsInDays: number) => ({
  subscriptionTier: "free",
  webSubscription: {
    status,
    endsAt: new Date(now + endsInDays * DAY).toISOString(),
  },
});
const entitled = (more = {}, profile = {}) => ({
  subscriptionTier: "pro",
  revenueCat: {
    entitlementActive: true,
    store: "paddle",
    willRenew: true,
    period: "year",
    ...more,
  },
  ...profile,
});

const CASES: [string, object | null, boolean][] = [
  ["a year that renews", web("renewing", 200), true],
  ["a renewal refused 3 days ago", web("billing", -3), true],
  ["a renewal that hasn't arrived", web("ended", -1), true],
  ["the last day it is tried", web("billing", -31), true],
  ["a renewal nobody tries any more", web("billing", -32), false],
  ["a year that ended long ago", web("ended", -60), false],
  ["one cancelled", web("cancelled", 100), false],
  ["one refunded", web("refunded", 100), false],
  [
    "a record with no day in it",
    { webSubscription: { status: "billing" } },
    false,
  ],
  ["an entitlement from another web store", entitled(), true],
  ["one that won't renew", entitled({ willRenew: false }), false],
  ["a lifetime purchase", entitled({ period: null }), false],
  ["the App Store's", entitled({ store: "app_store" }), false],
  [
    "a legacy Stripe one, which the deletion cancels",
    entitled({}, { stripeSubscriptionId: "sub_1" }),
    false,
  ],
  ["nothing", {}, false],
  ["no profile", null, false],
];

describe("whether the website can still charge an account being deleted", () => {
  it.each(CASES)("%s", (_, profile, charges) => {
    expect(websiteCanCharge(profile as Partial<UserProfile>, now)).toBe(
      charges
    );
    expect(server.storedCanCharge(profile, now)).toBe(charges);
  });
});

import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { assertProperty } from "@/test/property";
import {
  POLL_AT_SECONDS,
  checkoutState,
  isReturn,
  type CheckoutInputs,
  type WebAccount,
} from "@/website/account/webCheckoutState";

const free: WebAccount = { hasProfile: true, tier: "free", source: "none" };
const until = "2027-12-24T09:00:00.000Z";
const web: WebAccount = {
  hasProfile: true,
  tier: "pro",
  source: "web",
  period: "yearly",
  willRenew: true,
  expiresAt: until,
  portal: true,
};
const apple: WebAccount = { ...web, source: "app_store", portal: undefined };
const at = (over: Partial<CheckoutInputs>): CheckoutInputs => ({
  page: "buy",
  online: true,
  auth: "in",
  account: free,
  returned: false,
  polled: 0,
  leaving: false,
  onSale: true,
  ...over,
});
const back = { page: "account", returned: true } as const;
const done = POLL_AT_SECONDS.length;

describe("what the checkout shows", () => {
  it.each<[string, Partial<CheckoutInputs>, object]>([
    ["nothing known yet", { auth: "unknown" }, { s: "checking" }],
    ["the account being read", { account: "loading" }, { s: "checking" }],
    ["signed out", { auth: "out" }, { s: "signedOut", returning: false }],
    [
      "signed out, back from paying",
      { ...back, auth: "out" },
      { s: "signedOut", returning: true },
    ],
    [
      "an account with no profile",
      { account: { ...free, hasProfile: false } },
      { s: "noProfile" },
    ],
    ["free, on the buying page", {}, { s: "ready" }],
    ["free, on the account page", { page: "account" }, { s: "noPlan" }],
    [
      "Pro by the App Store",
      { account: apple },
      { s: "hasApple", renews: true, until, trial: false },
    ],
    [
      "Pro by the App Store, cancelled",
      { account: { ...apple, willRenew: false } },
      { s: "hasApple", renews: false, until, trial: false },
    ],
    [
      "Apple's free days",
      { account: { ...apple, trial: true } },
      { s: "hasApple", renews: true, until, trial: true },
    ],
    [
      "a renewal here refused, Pro still on",
      { account: { ...web, willRenew: false, payment: "failed" } },
      {
        s: "unpaid",
        by: "web",
        refused: true,
        proOn: true,
        portal: true,
        due: until,
      },
    ],
    [
      "a renewal here refused, Pro on from somewhere else",
      {
        account: {
          ...web,
          willRenew: false,
          payment: "failed",
          portal: undefined,
        },
      },
      {
        s: "unpaid",
        by: "web",
        refused: true,
        proOn: true,
        portal: false,
        due: until,
      },
    ],
    [
      "a renewal here refused, Pro off, about to pay again",
      {
        leaving: true,
        account: {
          ...web,
          tier: "free",
          willRenew: false,
          payment: "failed",
          portal: undefined,
        },
      },
      {
        s: "unpaid",
        by: "web",
        refused: true,
        proOn: false,
        portal: false,
        due: until,
      },
    ],
    [
      "a renewal here not arrived yet",
      {
        account: {
          ...web,
          tier: "free",
          willRenew: false,
          payment: "due",
          portal: undefined,
        },
      },
      {
        s: "unpaid",
        by: "web",
        refused: false,
        proOn: false,
        portal: false,
        due: until,
      },
    ],
    [
      "Pro bought here",
      { account: web },
      { s: "hasWeb", renews: true, until, period: "yearly", portal: true },
    ],
    [
      "Pro nobody here bills",
      { account: { ...web, source: "none" } },
      { s: "hasOther" },
    ],
    ["the payment page opening", { leaving: true }, { s: "leaving" }],
    [
      "the account read again on the press",
      { leaving: true, account: "loading" },
      { s: "leaving" },
    ],
    ["back, not seen yet", back, { s: "confirming" }],
    ["back, asked five times", { ...back, polled: done }, { s: "notSeen" }],
    ["back, and paid", { ...back, account: web }, { s: "paid", until }],
    [
      "back, one read failed",
      { ...back, account: "failed", polled: 1 },
      { s: "confirming" },
    ],
    [
      "back, every read failed",
      { ...back, account: "failed", polled: done },
      { s: "error", returning: true },
    ],
    [
      "the read failed",
      { account: "failed" },
      { s: "error", returning: false },
    ],
    ["offline", { online: false }, { s: "offline" }],
    ["sales stopped", { onSale: false }, { s: "notOnSale" }],
    [
      "two plans",
      {
        account: {
          ...web,
          second: true,
          other: { period: "yearly", expiresAt: "2027-03-01T09:00:00.000Z" },
        },
      },
      {
        s: "twoPlans",
        here: until,
        appStore: "2027-03-01T09:00:00.000Z",
        payment: null,
        portal: true,
      },
    ],
    [
      "two plans, the one here refused",
      {
        account: {
          ...web,
          willRenew: false,
          payment: "failed",
          portal: undefined,
          second: true,
          other: { period: "yearly", expiresAt: "2027-03-01T09:00:00.000Z" },
        },
      },
      {
        s: "twoPlans",
        here: null,
        appStore: "2027-03-01T09:00:00.000Z",
        payment: "failed",
        portal: false,
      },
    ],
  ])("%s", (_, over, state) => {
    expect(checkoutState(at(over))).toEqual(state);
  });

  it("keeps the way to cancel on screen without a signal, and with sales stopped", () => {
    const over = { page: "account", account: web, onSale: false } as const;
    expect(checkoutState(at(over)).s).toBe("hasWeb");
    expect(checkoutState(at({ ...over, online: false })).s).toBe("hasWeb");
  });
});

const account = fc.record<WebAccount>({
  hasProfile: fc.boolean(),
  tier: fc.constantFrom("free", "pro"),
  source: fc.constantFrom("none", "app_store", "web"),
  willRenew: fc.option(fc.boolean(), { nil: undefined }),
  expiresAt: fc.option(fc.constant(until), { nil: undefined }),
  payment: fc.constantFrom(undefined, "failed" as const, "due" as const),
  second: fc.boolean(),
});
const inputs = fc.record<CheckoutInputs>({
  page: fc.constantFrom("buy", "account"),
  online: fc.boolean(),
  auth: fc.constantFrom("unknown", "out", "in"),
  account: fc.oneof(
    account,
    fc.constantFrom("loading" as const, "failed" as const)
  ),
  returned: fc.boolean(),
  polled: fc.nat(6),
  leaving: fc.boolean(),
  onSale: fc.boolean(),
});

it("says Pro is on only when the server says this website bills it", () => {
  assertProperty(
    fc.property(inputs, (i) => {
      if (checkoutState(i).s !== "paid") return;
      expect(i.auth).toBe("in");
      expect(i.account).toMatchObject({ tier: "pro", source: "web" });
    })
  );
});

it("offers the price only to somebody online, on sale, set up and paying nobody", () => {
  assertProperty(
    fc.property(inputs, (i) => {
      if (checkoutState(i).s !== "ready") return;
      expect(i).toMatchObject({ page: "buy", online: true, onSale: true });
      expect(i.account).toMatchObject({
        hasProfile: true,
        tier: "free",
        second: false,
      });
      const has = i.account as WebAccount;
      if (has.source !== "none") expect(has.payment).toBeUndefined();
    })
  );
});

it("reads a return from the address", () => {
  expect(isReturn("?app_user_id=1&checkout=success")).toBe(true);
  expect(isReturn("?checkout=cancelled")).toBe(false);
});

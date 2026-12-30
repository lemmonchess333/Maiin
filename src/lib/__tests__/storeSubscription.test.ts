/**
 * What the RevenueCat record says about the plan behind Pro: its renewal or
 * its end, on the Pro page and Account, and a renewal it never heard of.
 */
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { assertProperty } from "@/test/property";
import { storePlanLine, unheardRenewal } from "../storeSubscription";

const NOW = new Date(2027, 2, 1, 9, 30);
/** Noon on a local day, so the day named is the reader's own. */
const noon = (year: number, month: number, day: number) =>
  new Date(year, month - 1, day, 12).toISOString();

type Profile = NonNullable<Parameters<typeof storePlanLine>[0]>;
type RecordFields = NonNullable<Profile["revenueCat"]>;

const pro = (
  record: RecordFields = {},
  over: Partial<Profile> = {}
): Profile => {
  const expiresAt = record.expiresAt ?? noon(2027, 3, 14);
  return {
    subscriptionTier: "pro",
    subscriptionExpiresAt: expiresAt,
    subscriptionTrial: null,
    revenueCat: {
      entitlementActive: true,
      store: "app_store",
      period: "year",
      willRenew: true,
      periodType: "normal",
      ...record,
      expiresAt,
    },
    ...over,
  };
};

describe("storePlanLine", () => {
  it.each([
    ["a yearly plan", {}, "Yearly plan · Renews 14 Mar"],
    ["a monthly plan", { period: "month" }, "Monthly plan · Renews 14 Mar"],
    [
      "one cancelled, until it ends",
      { willRenew: false },
      "Yearly plan · Pro until 14 Mar",
    ],
    ["a plan the server can't name", { period: null }, "Renews 14 Mar"],
    [
      "one bought on the website",
      { store: "rc_billing", period: "month" },
      "Monthly plan · Renews 14 Mar",
    ],
    [
      "a date in another year",
      { expiresAt: noon(2028, 2, 29) },
      "Yearly plan · Renews 29 Feb 2028",
    ],
  ] as [string, RecordFields, string][])("%s", (_name, record, line) => {
    expect(storePlanLine(pro(record), NOW)).toBe(line);
  });

  it.each([
    ["no account", null],
    ["no store purchase", { ...pro(), revenueCat: null }],
    ["Pro given from RevenueCat's dashboard", pro({ store: "promotional" })],
    [
      "a date gone by, its renewal unheard of",
      pro({ expiresAt: noon(2027, 2, 28) }),
    ],
    ["a date that can't be read", pro({ expiresAt: "soon" })],
    ["renewal not known", pro({ willRenew: null })],
    ["a free trial, which has its own words", pro({ periodType: "trial" })],
    [
      "a free trial the record only knows as one by its end",
      pro({}, {
        subscriptionTrial: { endsAt: noon(2027, 3, 14) },
      } as unknown as Partial<Profile>),
    ],
    ["an ended subscription", pro({ entitlementActive: false })],
    ["a free account", pro({}, { subscriptionTier: "free" })],
  ] as [string, Profile | null][])("says nothing for %s", (_name, profile) => {
    expect(storePlanLine(profile, NOW)).toBeNull();
  });

  it("says nothing with no date at all", () => {
    const profile = pro();
    profile.subscriptionExpiresAt = null;
    profile.revenueCat = { ...profile.revenueCat, expiresAt: null };
    expect(storePlanLine(profile, NOW)).toBeNull();
  });
});

const arbRecord = fc.record({
  entitlementActive: fc.constantFrom(true, false, undefined),
  willRenew: fc.constantFrom(true, false, null, undefined),
  store: fc.constantFrom("app_store", "rc_billing", "promotional", null),
  period: fc.constantFrom("month" as const, "year" as const, null),
  periodType: fc.constantFrom("normal", "trial", null),
  expiresAt: fc.option(
    fc
      .date({
        min: new Date(2026, 0, 1),
        max: new Date(2029, 0, 1),
        noInvalidDate: true,
      })
      .map((d) => d.toISOString())
  ),
});

describe("for every record", () => {
  it("never says a plan renews once renewal is off, and never names a day gone by", () => {
    assertProperty(
      fc.property(arbRecord, (record) => {
        const profile: Profile = {
          subscriptionTier: "pro",
          subscriptionExpiresAt: record.expiresAt,
          subscriptionTrial: null,
          revenueCat: record,
        };
        const line = storePlanLine(profile, NOW);
        if (line === null) return;
        expect(line.includes("Renews")).toBe(record.willRenew === true);
        expect(line.includes("Pro until")).toBe(record.willRenew === false);
        expect(Date.parse(record.expiresAt!)).toBeGreaterThan(NOW.getTime());
      })
    );
  });

  it("holds a line or a missed renewal, never both", () => {
    assertProperty(
      fc.property(arbRecord, (record) => {
        const profile: Profile = {
          subscriptionTier: "pro",
          subscriptionExpiresAt: record.expiresAt,
          subscriptionTrial: null,
          revenueCat: record,
        };
        const missed = unheardRenewal(profile, NOW);
        if (missed === null) return;
        expect(storePlanLine(profile, NOW)).toBeNull();
        expect(record.willRenew).toBe(true);
        expect(record.entitlementActive).toBe(true);
      })
    );
  });
});

describe("unheardRenewal", () => {
  it("is the end date a renewing record has run past", () => {
    const ended = noon(2027, 2, 28);
    expect(unheardRenewal(pro({ expiresAt: ended }), NOW)).toBe(ended);
  });

  it.each([
    ["still to come", {}],
    ["cancelled", { expiresAt: noon(2027, 2, 28), willRenew: false }],
    ["unknown", { expiresAt: noon(2027, 2, 28), willRenew: null }],
    ["ended", { expiresAt: noon(2027, 2, 28), entitlementActive: false }],
  ] as [string, RecordFields][])("is null for one %s", (_name, record) => {
    expect(unheardRenewal(pro(record), NOW)).toBeNull();
  });

  it("is null with no purchase", () => {
    expect(unheardRenewal(null, NOW)).toBeNull();
    expect(unheardRenewal({ revenueCat: null }, NOW)).toBeNull();
  });
});

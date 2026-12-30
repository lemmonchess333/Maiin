/**
 * What the server's RevenueCat record (`profile.revenueCat`) says of the
 * subscription behind Pro: the line the Pro page and Account carry, and
 * whether a renewal was due that the record never heard of.
 */
import type { UserProfile } from "@/lib/auth";
import { runningTrial } from "@/lib/subscriptionTrial";
import { formatDayMonth, formatDayMonthYear } from "@/utils/formatters";

/** The stores a subscription can be bought in. A grant from RevenueCat's
 *  dashboard has another name: nobody pays it and nothing renews. */
const PAID_STORES: ReadonlySet<string> = new Set([
  "app_store",
  "mac_app_store",
  "play_store",
  "rc_billing",
  "paddle",
  "stripe",
]);

type Subscriber = Pick<
  UserProfile,
  | "revenueCat"
  | "subscriptionTier"
  | "subscriptionExpiresAt"
  | "subscriptionTrial"
>;

/**
 * "Yearly plan · Renews 14 Mar", or "Monthly plan · Pro until 14 Mar" once
 * renewal is off; the year is said when it isn't this one. Null when the
 * record can't back the line: no store purchase, no date or one gone by (a
 * renewal's message can be missed), renewal unknown, or a free trial, which
 * has its own words.
 */
export function storePlanLine(
  profile: Subscriber | null | undefined,
  now: Date
): string | null {
  const record = profile?.revenueCat;
  if (profile?.subscriptionTier !== "pro" || !record) return null;
  if (record.entitlementActive !== true || !record.store) return null;
  if (!PAID_STORES.has(record.store)) return null;
  if (typeof record.willRenew !== "boolean") return null;
  if (
    record.periodType === "trial" ||
    runningTrial(profile.subscriptionTrial, now)
  )
    return null;
  const ends = new Date(
    profile.subscriptionExpiresAt ?? record.expiresAt ?? ""
  );
  // An unreadable date fails this too.
  if (!(ends.getTime() > now.getTime())) return null;
  const day =
    ends.getFullYear() === now.getFullYear()
      ? formatDayMonth(ends)
      : formatDayMonthYear(ends);
  const until = record.willRenew ? `Renews ${day}` : `Pro until ${day}`;
  if (record.period === "year") return `Yearly plan · ${until}`;
  if (record.period === "month") return `Monthly plan · ${until}`;
  return until;
}

/**
 * The end date a renewal should have moved on and didn't: the record still
 * says active and renewing, and its date has gone by. Null when nothing is
 * missing.
 */
export function unheardRenewal(
  profile: Pick<UserProfile, "revenueCat"> | null | undefined,
  now: Date
): string | null {
  const record = profile?.revenueCat;
  if (record?.entitlementActive !== true || record.willRenew !== true)
    return null;
  const { expiresAt } = record;
  if (!expiresAt) return null;
  return Date.parse(expiresAt) <= now.getTime() ? expiresAt : null;
}

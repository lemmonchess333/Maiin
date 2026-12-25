import { describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";
import {
  FIRST_REMINDER_DAYS,
  SECOND_REMINDER_BY_DAYS,
  isTodaysYear,
  yearOfPro,
} from "@/website/account/yearOfPro";
import { isJustMade } from "@/website/account/signedIn";
import { signInProblem } from "@/website/account/signInWords";
import {
  getManagementLink,
  getWebAccount,
  PORTAL_HOSTS,
  isPortalLink,
  readWebAccount,
} from "@/website/account/webAccountApi";

const day = (d: Date) => [d.getFullYear(), d.getMonth() + 1, d.getDate()];

describe("the year being bought", () => {
  it("names the last day for a refund, both reminders and the renewal", () => {
    const year = yearOfPro(new Date(2026, 11, 24, 23, 50));
    expect(day(year.refundUntil)).toEqual([2027, 1, 7]);
    expect(day(year.firstReminder)).toEqual([2027, 11, 24]);
    expect(day(year.secondReminderBy)).toEqual([2027, 12, 17]);
    expect(day(year.renewal)).toEqual([2027, 12, 24]);
  });

  it("started on 29 February, renews on the 28th", () => {
    expect(day(yearOfPro(new Date(2028, 1, 29)).renewal)).toEqual([
      2029, 2, 28,
    ]);
  });

  it("promises the reminders the server sends", () => {
    const server = createRequire(import.meta.url)(
      "../../../../functions/lib/webSubscription.js"
    );
    expect(FIRST_REMINDER_DAYS).toBe(server.EARLY_REMINDER_DAYS);
    expect(server.LATE_REMINDER_DAYS).toBeGreaterThan(SECOND_REMINDER_BY_DAYS);
  });

  it("says a payment was today's only for a year that ends in a year", () => {
    const today = new Date(2026, 11, 24, 12);
    expect(isTodaysYear(new Date(2027, 11, 24, 12), today)).toBe(true);
    expect(isTodaysYear(new Date(2027, 11, 1, 12), today)).toBe(false);
  });
});

describe("taking away an account a sign-in has just made", () => {
  const made = "Thu, 24 Dec 2026 10:00:00 GMT";
  const later = "Thu, 24 Dec 2026 10:00:01 GMT";
  const user = { createdAt: made, lastSignInAt: made };

  it("happens for one nobody has used", () => {
    expect(isJustMade({ isNew: true }, user, false)).toBe(true);
  });

  it.each([
    ["it has a profile", { isNew: true }, user, true],
    ["the sign-in did not make it", { isNew: false }, user, false],
    ["nobody signed in on this visit", null, user, false],
    [
      "it was signed in to before",
      { isNew: true },
      { createdAt: made, lastSignInAt: later },
      false,
    ],
    ["its times are not known", { isNew: true }, {}, false],
  ])("never when %s", (_, signedIn, who, hasProfile) => {
    expect(isJustMade(signedIn, who, hasProfile)).toBe(false);
  });
});

describe("the server's answers", () => {
  it("reads an account", () => {
    expect(
      readWebAccount({
        hasProfile: true,
        tier: "pro",
        source: "web",
        period: "yearly",
        willRenew: true,
        expiresAt: "2027-12-24T00:00:00Z",
      })
    ).toMatchObject({
      tier: "pro",
      source: "web",
      second: false,
      portal: false,
    });
    const account = { hasProfile: true, tier: "pro", source: "web" };
    expect(readWebAccount({ ...account, portal: true }).portal).toBe(true);
  });

  it.each([null, {}, { hasProfile: true, tier: "free" }, "pro"])(
    "refuses one it cannot read, so no price is shown on it (%j)",
    (raw) => {
      expect(() => readWebAccount(raw)).toThrow();
    }
  );

  it("shows the server's own sentence, and never the deletion lock's", async () => {
    const answer = (error: object) =>
      vi
        .spyOn(globalThis, "fetch")
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ error }), { status: 400 })
        );
    answer({ status: "RESOURCE_EXHAUSTED", message: "Too many checks." });
    await expect(getWebAccount("t")).rejects.toMatchObject({
      forPerson: "Too many checks.",
    });
    answer({
      status: "FAILED_PRECONDITION",
      message: "uid abc is being deleted",
      details: { errorCode: "x" },
    });
    await expect(getWebAccount("t")).rejects.toMatchObject({ forPerson: null });
    answer({ status: "INTERNAL", message: "INTERNAL" });
    await expect(getWebAccount("t")).rejects.toMatchObject({ forPerson: null });
  });

  it("follows a management link only to RevenueCat, over https", async () => {
    for (const portal of [
      // What management_url holds for a purchase here, and what an
      // authenticated link is (webAccountApi.ts, PORTAL_HOSTS).
      "https://api.revenuecat.com/rcbilling/v1/customerportal/tx_1/portal",
      "https://billing.revenuecat.com/app1/sub1?token=t",
    ])
      expect(isPortalLink(portal)).toBe(true);
    for (const wrong of [
      "http://billing.revenuecat.com/p/1",
      "https://billing.revenuecat.com.evil.example/",
      "https://billing.revenuecat.com@evil.example/",
      "https://u@pay.rev.cat/",
      "javascript:alert(1)",
      null,
    ])
      expect(isPortalLink(wrong)).toBe(false);
    // The server hands back a link on the same hosts and no other.
    const server = createRequire(import.meta.url)(
      "../../../../functions/lib/webSubscription.js"
    );
    expect([...server.PORTAL_HOSTS].sort()).toEqual([...PORTAL_HOSTS].sort());
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ result: { url: "https://evil.example" } }))
    );
    await expect(getManagementLink("t")).rejects.toThrow();
  });
});

describe("a sign-in that did not work", () => {
  it("says nothing when they closed the window themselves", () => {
    expect(signInProblem({ code: "auth/popup-closed-by-user" })).toBeNull();
  });
  it("never says which of the email and the password was wrong", () => {
    const say = (code: string) => signInProblem({ code: `auth/${code}` });
    expect(say("user-not-found")).toBe(say("wrong-password"));
    expect(say("something-new")).toBe("Couldn’t sign you in. Try again.");
  });
});

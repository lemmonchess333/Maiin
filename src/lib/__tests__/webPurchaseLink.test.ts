import { describe, expect, it } from "vitest";
import { isWebPurchaseToken, webPurchaseUrl } from "@/lib/webPurchaseLink";

describe("the link to RevenueCat's hosted checkout", () => {
  it("names the account, the plan and the address, and skips RevenueCat's own last step", () => {
    const url = new URL(webPurchaseUrl("yearly", "uid/1", "a@b.com", "tok_1"));
    expect(url.origin + url.pathname).toBe("https://pay.rev.cat/tok_1/uid%2F1");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      package_id: "$rc_annual",
      email: "a@b.com",
      skip_purchase_success: "true",
    });
  });

  it("leaves out an Apple Hide My Email address, which the buyer could not change there", () => {
    const url = webPurchaseUrl(
      "yearly",
      "u",
      "x1@privaterelay.appleid.com",
      "tok_1"
    );
    expect(new URL(url).searchParams.has("email")).toBe(false);
  });

  it("knows a token from the whole address the dashboard's Share button copies", () => {
    expect(isWebPurchaseToken("tok_prod-1")).toBe(true);
    for (const wrong of ["", "abc", "https://pay.rev.cat/tok_prod/", "a b c d"])
      expect(isWebPurchaseToken(wrong)).toBe(false);
  });
});

/**
 * The information about Pro bought on the website is said on the page before
 * paying and in the email after (functions/lib/webPlanInformation.js). The
 * law asks for the same information in both, so this holds them to the same
 * words, and both to the app's own price and its own list of what Pro adds.
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

import { PRO_INCLUDES } from "@/components/paywall/proIncludesCopy";
import {
  SELLER_NAME,
  WEB_ACCOUNT_URL,
  WEB_REFUND_DAYS,
  WEB_YEARLY_PRICE,
  webPlanInformation,
} from "@/lib/webPlanInformation";

const require = createRequire(import.meta.url);
const server = require("../../../functions/lib/webPlanInformation.js");
const {
  WEB_YEARLY_PRICE: serverPrice,
} = require("../../../functions/lib/webSubscription.js");

const ADDRESS = "1 Example Street, London, N1 1AA";

describe("the website plan's information", () => {
  it("is the same on the page and in the email", () => {
    for (const sellerAddress of ["", ADDRESS]) {
      expect(webPlanInformation({ sellerAddress })).toEqual(
        server.webPlanInformation({ yearly: WEB_YEARLY_PRICE, sellerAddress })
      );
    }
    expect(server.WEB_ACCOUNT_URL).toBe(WEB_ACCOUNT_URL);
    expect(server.SELLER_NAME).toBe(SELLER_NAME);
    expect(server.WEB_REFUND_DAYS).toBe(WEB_REFUND_DAYS);
  });

  it("names the price and the six things the app does", () => {
    expect(serverPrice).toEqual({
      amount: WEB_YEARLY_PRICE,
      currencyCode: "GBP",
    });
    expect(server.WEB_PRO_INCLUDES).toEqual(PRO_INCLUDES);
    const text = JSON.stringify(webPlanInformation({ sellerAddress: ADDRESS }));
    expect(text).toContain(
      `£${WEB_YEARLY_PRICE.toFixed(2)} when you subscribe`
    );
    expect(text).toContain(ADDRESS);
    expect(text).not.toMatch(/!|\u2014|VAT/);
  });

  it("says how to cancel when the account page has no button for it", () => {
    // The page shows one only where RevenueCat gives a link (`portal`,
    // webAccountAnswer): after a refused renewal there is none.
    const { paragraphs } = webPlanInformation().find(
      ({ id }) => id === "cancel"
    )!;
    const terms = readFileSync("src/pages/TermsOfService.tsx", "utf8").replace(
      /\s+/g,
      " "
    );
    for (const text of [paragraphs.join(" "), terms])
      expect(text).toMatch(
        /has no button to cancel.*link in the payment emails.*support@troposfit\.com and we’ll cancel it/
      );
  });

  it("gives every section its own id, for the page's links", () => {
    const ids = webPlanInformation().map((section) => section.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

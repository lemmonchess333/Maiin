/**
 * The website's checkout switches (docs/iap/revenuecat-setup.md, Part W):
 * selling with no page to cancel on, or without the seller's address, is
 * refused before the build.
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
// @ts-expect-error Standalone Node .mjs script is outside the TS app project.
import * as script from "./check-web-env.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const check = script.checkWebSales as (
  env: Record<string, string | undefined>
) => string[];

const FIREBASE = {
  VITE_FIREBASE_API_KEY: "x",
  VITE_FIREBASE_AUTH_DOMAIN: "x",
  VITE_FIREBASE_PROJECT_ID: "x",
  VITE_FIREBASE_APP_ID: "x",
};
const TOKEN = { VITE_REVENUECAT_WEB_PURCHASE_TOKEN: "abcdef123" };
const ON = { VITE_WEB_ACCOUNT: "on" };
const ADDRESS = { VITE_WEB_SELLER_ADDRESS: "1 Example Street, London" };

describe("the website's checkout settings", () => {
  it("allows no checkout, a whole one, and one that has stopped selling", () => {
    expect(check({})).toEqual([]);
    expect(check({ VITE_REVENUECAT_WEB_PURCHASE_TOKEN: " " })).toEqual([]);
    expect(check({ ...TOKEN, ...ON, ...ADDRESS })).toEqual([]);
    expect(check({ ...ON, ...ADDRESS })).toEqual([]);
  });

  it("refuses to sell with no way to cancel, or no address", () => {
    expect(check({ ...TOKEN, ...ADDRESS }).join()).toMatch(
      /WEB_ACCOUNT is not on/
    );
    expect(check({ ...TOKEN, ...ON }).join()).toMatch(
      /WEB_SELLER_ADDRESS is not/
    );
    expect(check({ ...TOKEN, VITE_WEB_ACCOUNT: "off" })).toHaveLength(1);
    // With sales stopped, the people who bought still need the address.
    expect(check(ON).join()).toMatch(/WEB_SELLER_ADDRESS is not/);
  });

  it("refuses to sell Pro for an app nobody can download yet", () => {
    const before = { VITE_BEFORE_RELEASE: "on" };
    expect(check({ ...before, ...ON, ...ADDRESS })).toEqual([]);
    expect(check({ ...before, ...TOKEN, ...ON, ...ADDRESS }).join()).toMatch(
      /APP_RELEASED is not on/
    );
  });

  it("refuses the whole link where its token goes", () => {
    const pasted = (token: string) =>
      check({
        ...ON,
        ...ADDRESS,
        VITE_REVENUECAT_WEB_PURCHASE_TOKEN: token,
      }).join();
    expect(pasted("https://pay.rev.cat/abcdef123")).toMatch(/not a token/);
    expect(pasted("abc")).toMatch(/not a token/);
    expect(pasted("abcdef123")).toBe("");
  });

  it("says when the switch is set to something it does not know", () => {
    expect(check({ VITE_WEB_ACCOUNT: "true" }).join()).toMatch(/"true"/);
  });

  it("stops the build, as the deploy runs it", () => {
    const run = (env: Record<string, string>) =>
      spawnSync(process.execPath, [join(root, "scripts/check-web-env.mjs")], {
        env: { PATH: process.env.PATH, ...FIREBASE, ...env },
        encoding: "utf8",
      });
    expect(run({}).status).toBe(0);
    const half = run(TOKEN);
    expect(half.status).toBe(1);
    expect(half.stderr).toContain("half set up");
  });

  it("the Hosting deploy gives the check and the build the same settings", () => {
    const workflow = readFileSync(
      join(root, ".github/workflows/deploy-hosting.yml"),
      "utf8"
    );
    for (const line of [
      "VITE_BEFORE_RELEASE: ${{ vars.APP_RELEASED != 'on' && 'on' || '' }}",
      "VITE_WEB_ACCOUNT: ${{ vars.VITE_WEB_ACCOUNT }}",
      "VITE_WEB_SELLER_ADDRESS: ${{ vars.WEB_SELLER_ADDRESS }}",
      "VITE_REVENUECAT_WEB_PURCHASE_TOKEN: ${{ vars.REVENUECAT_WEB_PURCHASE_TOKEN }}",
    ]) {
      expect(workflow.split(line), line).toHaveLength(3);
    }
  });
});

#!/usr/bin/env node
/**
 * Web build env guard — fail a PRODUCTION web build when the Firebase client
 * config is missing, instead of silently shipping a site where every sign-in
 * returns `auth/internal-error`.
 *
 * Root cause this prevents: `src/lib/firebase.ts` reads `VITE_FIREBASE_*` and
 * defaults each to `""`. If the GitHub Actions secrets behind those vars are
 * unset, the deploy succeeds but ships a blank Firebase config → blank apiKey →
 * the Identity Toolkit rejects every auth request → "Sign-in is temporarily
 * unavailable" for ALL users. (Sibling of the functions `secrets:check` /
 * "first-deploy secret trap", which only covered Secret Manager secrets.)
 *
 * Skipped for emulator builds (VITE_USE_EMULATORS=true) — those point Firebase
 * at the local emulators and don't need real config.
 *
 * It also refuses half a checkout on the website (`checkWebSales`): a price
 * with no way to cancel, or no address for the seller.
 *
 * Run in the deploy workflow BEFORE `npm run build`, with the same env block.
 */

import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Fatal for auth: without these the client can't talk to Firebase Auth at all.
const REQUIRED = [
  "VITE_FIREBASE_API_KEY",
  "VITE_FIREBASE_AUTH_DOMAIN",
  "VITE_FIREBASE_PROJECT_ID",
  "VITE_FIREBASE_APP_ID",
];

/**
 * What is wrong with the website's checkout settings, one line each; empty
 * when it sells nothing or everything it needs is there. The token is the
 * switch for selling (docs/iap/revenuecat-setup.md, Part W).
 */
export function checkWebSales(env) {
  const value = (name) => String(env[name] ?? "").trim();
  const problems = [];
  const account = value("VITE_WEB_ACCOUNT");
  if (account && account !== "on" && account !== "off") {
    problems.push(
      `VITE_WEB_ACCOUNT is "${account}". Set it to on, or to off, or remove it.`
    );
  }
  // The information page and the way to a refund name the seller's address
  // with sales off too, for the people who bought before.
  if (account === "on" && !value("VITE_WEB_SELLER_ADDRESS")) {
    problems.push(
      "VITE_WEB_ACCOUNT is on and WEB_SELLER_ADDRESS is not set. A seller has to show a business address to its buyers. Set the repository variable WEB_SELLER_ADDRESS, one line with commas."
    );
  }
  const token = value("VITE_REVENUECAT_WEB_PURCHASE_TOKEN");
  if (!token) return problems;
  // As src/lib/webPurchaseLink.ts reads it: with any other shape the site
  // would build, and say Pro is not on sale.
  if (!/^[A-Za-z0-9_-]{6,80}$/.test(token)) {
    problems.push(
      "REVENUECAT_WEB_PURCHASE_TOKEN is not a token. It is the last part of the Web Purchase Link, letters and digits, not the whole address."
    );
  }
  if (value("VITE_BEFORE_RELEASE") === "on") {
    problems.push(
      "REVENUECAT_WEB_PURCHASE_TOKEN is set and APP_RELEASED is not on: the site would sell Pro for an app nobody can download yet. Set the repository variable APP_RELEASED to on once the app is on the App Store."
    );
  }
  if (account !== "on") {
    problems.push(
      "REVENUECAT_WEB_PURCHASE_TOKEN is set and VITE_WEB_ACCOUNT is not on, so the site would sell Pro with no page to cancel it on. Set the repository variable VITE_WEB_ACCOUNT to on."
    );
  }
  return problems;
}

function main() {
  if (process.env.VITE_USE_EMULATORS === "true") {
    console.log(
      "[check-web-env] Emulator build — skipping Firebase config check."
    );
    process.exit(0);
  }

  const missing = REQUIRED.filter(
    (k) => !process.env[k] || !process.env[k].trim()
  );

  if (missing.length > 0) {
    console.error(
      "\n[check-web-env] ✗ Refusing to build — missing Firebase web config:\n" +
        missing.map((k) => `    ${k}`).join("\n") +
        "\n\nThese come from GitHub Actions secrets (Settings → Secrets and " +
        "variables → Actions). Without them the build ships a blank Firebase " +
        "config and EVERY sign-in fails with auth/internal-error.\n" +
        "Set the secret(s), then re-run the deploy.\n"
    );
    process.exit(1);
  }

  const sales = checkWebSales(process.env);
  if (sales.length > 0) {
    console.error(
      "\n[check-web-env] ✗ Refusing to build — the website's checkout is half set up:\n" +
        sales.map((line) => `    ${line}`).join("\n") +
        "\n"
    );
    process.exit(1);
  }

  console.log("[check-web-env] ✓ Firebase web config present.");
}

const here = fileURLToPath(import.meta.url);
if (process.argv[1] && resolve(process.argv[1]) === here) main();

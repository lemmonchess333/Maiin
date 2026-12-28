import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import type { Plugin } from "vite";
import { FORM_ART_CUTOUTS } from "../../src/lib/formArtCutouts.data.ts";

/**
 * The Firebase Hosting build is the website, not the app (App1 Q52, owner
 * 15 November 2026): troposfit.com points to the App Store, and the
 * browser app stays on the GitHub Pages preview, whose build is unchanged.
 *
 * `website.html` (src/website/main.tsx) is the Hosting build's one page.
 * Hosting answers `/` and every rewrite with `index.html`
 * (firebase.json), and `publicPostPage` fetches `/index.html` as a shared
 * post's page (functions/lib/publicPost.js), so the page is written out
 * under that name. No app page is built, so nothing on troposfit.com
 * loads the app.
 *
 * Nor does the app's `public/` folder ship whole: only what the website
 * and its kept addresses use (`WEBSITE_PUBLIC_DIRS`, `WEBSITE_PUBLIC_ART`),
 * the exercise cut-outs a shared card's page draws (`CARD_ART_FILES`),
 * and the worker
 * that retires the app's service worker at both of its addresses
 * (`RETIRED_WORKER_PATHS`, scripts/website/retired-sw.js). The form
 * guide's frames, badges, medals and the rest stay with the app.
 */
export const WEBSITE_HTML = "website.html";

/** The page's first script, where the website's own code starts. */
export const WEBSITE_ENTRY = "src/website/main.tsx";

/** The page's name in the Hosting build's output. */
export const WEBSITE_OUTPUT = "index.html";

/** The folders of `public/` the website serves: its icons (the tab's
 *  icon, and the preview picture a page and a post's link name) and the
 *  static copies of the legal pages (docs/public-legal-pages.md). */
export const WEBSITE_PUBLIC_DIRS = ["icons", "legal"] as const;

/** Where the app's service workers were registered from on this origin:
 *  the current one, and the one before it (firebase-messaging-sw.js, which
 *  the app no longer has), which an older registration may still name. */
export const RETIRED_WORKER_PATHS = [
  "sw.js",
  "firebase-messaging-sw.js",
] as const;

/** The retiring worker's source, beside this file. */
export const RETIRED_WORKER_SOURCE = "scripts/website/retired-sw.js";

/** The six drawings of a rep the website plays, a squat's. */
const SQUAT_FRAMES = [1, 2, 3, 4, 5, 6] as const;

/** Single files of `public/` the website's own pages draw: the app's
 *  drawings of a lift, a runner and food, one lift's frames and some of
 *  the challenges' medals. Their folders stay with the app (form-art alone
 *  is 20 MB, its motion frames among it); prerender.test.tsx holds every
 *  picture a page names to this list. */
export const WEBSITE_PUBLIC_ART: readonly string[] = [
  "form-art/overhead-press.webp",
  "form-art/run-fast.webp",
  "form-art/run-easy.webp",
  "form-art/rest-walk.webp",
  "form-art/squat.webp",
  "form-art/bench-press.webp",
  "form-art/deadlift.webp",
  "form-art/pull-ups.webp",
  "form-art/romanian-deadlift.webp",
  "form-art/lateral-raise.webp",
  "form-art/barbell-row.webp",
  "form-art/db-curl.webp",
  ...SQUAT_FRAMES.map((n) => `form-frames/squat/${n}.webp`),
  "food-art/bowl.webp",
  "food-art/eggs.webp",
  "food-art/salad.webp",
  "food-art/protein.webp",
  "food-art/fruit.webp",
  "food-art/bread.webp",
  "food-art/plate.webp",
  "food-art/drink.webp",
  "food-art/grains.webp",
  "medals/active-days-bronze.webp",
  "medals/active-days-silver.webp",
  "medals/active-days-gold.webp",
  "medals/fastest-5k-gold.webp",
  "medals/monthly-mileage-gold.webp",
  "medals/strength-builder-silver.webp",
  "medals/training-minutes-silver.webp",
  "medals/weekly-warrior-bronze.webp",
];

/** Every drawing a shared card's page can draw (Soc17): the released
 *  exercise cut-outs, about 3 MB in all, one fetched per page. A card
 *  names its drawing by exercise id, which the server checks against the
 *  same list (functions/lib/cardArt.js, pinned to FORM_ART_CUTOUTS by
 *  sharedCards.cross.test.ts), so each id a card can carry is shipped. */
export const CARD_ART_FILES: readonly string[] = [
  ...new Set(Object.values(FORM_ART_CUTOUTS).map((cutout) => cutout.src)),
].sort();

/** The files of `public/` the website ships, relative to it. */
export function websitePublicFiles(publicDir: string): string[] {
  const files: string[] = [];
  const walk = (dir: string, rel: string) => {
    for (const name of readdirSync(dir).sort()) {
      const full = path.join(dir, name);
      const relative = `${rel}/${name}`;
      if (statSync(full).isDirectory()) walk(full, relative);
      else files.push(relative);
    }
  };
  for (const dir of WEBSITE_PUBLIC_DIRS) walk(path.join(publicDir, dir), dir);
  for (const file of new Set<string>([
    ...WEBSITE_PUBLIC_ART,
    ...CARD_ART_FILES,
  ])) {
    statSync(path.join(publicDir, file));
    files.push(file);
  }
  return files;
}

/**
 * A token to take payments with the account pages switched off would sell
 * to people who could then not see or cancel what they bought, so the
 * build stops (`src/website/switches.ts`).
 */
export function refuseHalfASwitch(env: Record<string, unknown>): void {
  const on = env.VITE_WEB_ACCOUNT === "on";
  const token = env.VITE_REVENUECAT_WEB_PURCHASE_TOKEN;
  if (!on && typeof token === "string" && token.trim() !== "") {
    throw new Error(
      "VITE_REVENUECAT_WEB_PURCHASE_TOKEN is set and VITE_WEB_ACCOUNT is not on: the website would sell Pro with no page to cancel it on. Turn VITE_WEB_ACCOUNT on, or clear the token."
    );
  }
}

/** Builds `website.html` as the output's index.html when `enabled` (a
 *  Firebase Hosting build), with only the website's public files, and
 *  does nothing otherwise. */
export function websiteEntryPlugin(root: string, enabled: boolean): Plugin {
  let ssr = false;
  return {
    name: "tropos-website-entry",
    apply: "build",
    // After Vite's own HTML plugin, which adds the page to the bundle.
    enforce: "post",
    config(_config, env) {
      // The build that draws each page at build time (prerender.ts) is a
      // server build of its own entry, not the page.
      ssr = env?.isSsrBuild === true;
      if (!enabled || ssr) return;
      return {
        build: {
          copyPublicDir: false,
          // Which styles and scripts each page needs, for its own HTML
          // (`pageChunks.ts`); prerender.ts takes the file away again.
          manifest: true,
          rolldownOptions: {
            input: { website: path.resolve(root, WEBSITE_HTML) },
          },
        },
      };
    },
    configResolved(config) {
      if (enabled) refuseHalfASwitch(config.env);
    },
    generateBundle(_options, bundle) {
      if (!enabled || ssr) return;
      const page = bundle[WEBSITE_HTML];
      if (!page || page.type !== "asset") {
        this.error(`the Hosting build made no ${WEBSITE_HTML}`);
      }
      if (bundle[WEBSITE_OUTPUT]) {
        this.error(
          `the Hosting build made an app ${WEBSITE_OUTPUT} beside the website`
        );
      }
      delete bundle[WEBSITE_HTML];
      this.emitFile({
        type: "asset",
        fileName: WEBSITE_OUTPUT,
        source: page.source,
      });
      const publicDir = path.resolve(root, "public");
      for (const fileName of websitePublicFiles(publicDir)) {
        this.emitFile({
          type: "asset",
          fileName,
          source: readFileSync(path.join(publicDir, fileName)),
        });
      }
      const worker = readFileSync(
        path.resolve(root, RETIRED_WORKER_SOURCE),
        "utf8"
      );
      for (const fileName of RETIRED_WORKER_PATHS) {
        this.emitFile({ type: "asset", fileName, source: worker });
      }
    },
  };
}

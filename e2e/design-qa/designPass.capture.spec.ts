/**
 * The main screens as they stand, for a design pass's before and after:
 * each one's first screen in both themes at 393 and 320 px, and the page
 * whole where it scrolls (DESIGN_GUIDE §0 rule 13).
 *
 * Opt-in, like the screen scores beside it: it runs only with
 * TROPOS_DESIGN_PASS set to the folder name the frames go in
 * (`TROPOS_DESIGN_PASS=before npm run design:frames`), under
 * `screenshots/design-pass/`. Against the emulator rig with the full seed
 * chain (docs/agents/capture-rig.md).
 *
 * TROPOS_DESIGN_CSS, when set, is a stylesheet's path, added to every
 * page: a token or a rule can be tried against every screen before it is
 * written into the app.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { test, type Page } from "@playwright/test";
import { signInAsTestUser } from "../helpers/auth";
import { emulatorActive } from "../helpers/emulator";
import { settleFullPageHeight } from "../helpers/settleHeight";
import { settleImages } from "../helpers/settleImages";

test.use({
  ...(process.env.PW_CHROMIUM
    ? { launchOptions: { executablePath: process.env.PW_CHROMIUM } }
    : {}),
});

const SCREENS: { name: string; path: string; whole?: boolean }[] = [
  { name: "home", path: "/Maiin/", whole: true },
  { name: "train", path: "/Maiin/program", whole: true },
  { name: "train-run", path: "/Maiin/program?tab=run" },
  { name: "food", path: "/Maiin/food", whole: true },
  { name: "progress", path: "/Maiin/history", whole: true },
  { name: "together", path: "/Maiin/social?tab=together", whole: true },
  { name: "feed", path: "/Maiin/social?tab=feed" },
  { name: "review", path: "/Maiin/review" },
  { name: "league", path: "/Maiin/league" },
  { name: "settings", path: "/Maiin/settings" },
];

const RUN = process.env.TROPOS_DESIGN_PASS ?? "";
const OUT = `screenshots/design-pass/${RUN}`;
const TRIAL_CSS = process.env.TROPOS_DESIGN_CSS
  ? readFileSync(process.env.TROPOS_DESIGN_CSS, "utf8")
  : "";

async function prepare(page: Page) {
  await page.addInitScript((css: string) => {
    document.addEventListener("DOMContentLoaded", () => {
      const style = document.createElement("style");
      style.textContent = `.firebase-emulator-warning{display:none !important}${css}`;
      document.head.appendChild(style);
    });
  }, TRIAL_CSS);
}

test.describe("design pass frames", () => {
  test.skip(
    !emulatorActive || !RUN,
    "opt-in: TROPOS_DESIGN_PASS=<name> against the emulator rig"
  );

  for (const width of [393, 320]) {
    test(`the main screens at ${width}`, async ({ page }) => {
      test.setTimeout(300_000);
      mkdirSync(OUT, { recursive: true });
      await prepare(page);
      await page.setViewportSize({ width, height: 852 });
      await signInAsTestUser(page, {
        email: "e2e-test@tropos.test",
        password: "test-password-123",
      });
      for (const screen of SCREENS) {
        await page.goto(screen.path);
        // The page reads several collections; give its cards a moment.
        await page.waitForTimeout(2_500);
        await settleImages(page).catch(() => {});
        for (const theme of ["dark", "light"] as const) {
          await page.evaluate((dark) => {
            document.documentElement.classList.toggle("dark", dark);
            window.scrollTo(0, 0);
          }, theme === "dark");
          await page.waitForTimeout(300);
          const file = `${OUT}/${screen.name}-${width}-${theme}`;
          await page.screenshot({
            animations: "disabled",
            path: `${file}.png`,
          });
          if (screen.whole && width === 393) {
            await settleFullPageHeight(page);
            await page.screenshot({
              animations: "disabled",
              fullPage: true,
              path: `${file}-whole.png`,
            });
          }
        }
      }
    });
  }
});

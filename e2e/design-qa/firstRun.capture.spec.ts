/**
 * The first run as a new person meets it, for a design pass: the welcome,
 * sign-in, every one of setup's questions, Save your plan, the trial
 * offer, then the new account's Home and each tab with nothing in them
 * yet. Each screen in both themes, in the order a person sees them.
 *
 * Opt-in, beside `designPass.capture.spec.ts`: it runs only with
 * TROPOS_DESIGN_PASS set to the folder name the frames go in, under
 * `screenshots/design-pass/<name>/first-run/`. The account is a new one
 * each run, made on Save your plan as a person makes it, its plan built by
 * the real `completeOnboarding` (`routeRealCallables`); it is deleted at
 * the end. TROPOS_DESIGN_CSS adds a trial stylesheet, as the other spec's
 * does.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { test, expect, type Page } from "@playwright/test";
import { openSetup, saveYourPlanWithEmail } from "../helpers/auth";
import { emulatorActive } from "../helpers/emulator";
import { emulatorAdmin, routeRealCallables } from "../helpers/realCallables";
import { settleFullPageHeight } from "../helpers/settleHeight";
import { settleImages } from "../helpers/settleImages";
import { verifySignupEmail } from "../helpers/verifySignupEmail";
import {
  HOME,
  SAVE_PLAN,
  SETUP,
  TRIAL_OFFER,
} from "../../src/test/journeyScreens";

test.use({
  ...(process.env.PW_CHROMIUM
    ? { launchOptions: { executablePath: process.env.PW_CHROMIUM } }
    : {}),
});

const RUN = process.env.TROPOS_DESIGN_PASS ?? "";
const OUT = `screenshots/design-pass/${RUN}/first-run`;
const TRIAL_CSS = process.env.TROPOS_DESIGN_CSS
  ? readFileSync(process.env.TROPOS_DESIGN_CSS, "utf8")
  : "";
const PASSWORD = "test-password-123";

async function prepare(page: Page) {
  await routeRealCallables(page);
  await page.addInitScript((css: string) => {
    document.addEventListener("DOMContentLoaded", () => {
      const style = document.createElement("style");
      style.textContent = `.firebase-emulator-warning{display:none !important}${css}`;
      document.head.appendChild(style);
    });
  }, TRIAL_CSS);
}

const button = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name, exact: typeof name === "string" });

test.describe("the first run, as a new person meets it", () => {
  test.skip(
    !emulatorActive || !RUN,
    "opt-in: TROPOS_DESIGN_PASS=<name> against the emulator rig"
  );

  for (const width of [393, 320]) {
    test(`welcome to an empty app at ${width}`, async ({ page }) => {
      test.setTimeout(420_000);
      mkdirSync(OUT, { recursive: true });
      await prepare(page);
      await page.setViewportSize({ width, height: 852 });

      let step = 0;
      /** Both themes of the screen as it stands, numbered in the order a
       *  person meets them; `whole` adds the page to its foot. */
      const shoot = async (name: string, whole = false) => {
        step += 1;
        const file = `${OUT}/${String(step).padStart(2, "0")}-${name}-${width}`;
        // The pointer rests where the last tap was, and a button that
        // has come under it would be drawn hovered, which no phone shows.
        await page.mouse.move(0, 0);
        await page.waitForTimeout(700);
        await settleImages(page).catch(() => {});
        for (const theme of ["dark", "light"] as const) {
          await page.evaluate((dark) => {
            document.documentElement.classList.toggle("dark", dark);
          }, theme === "dark");
          await page.waitForTimeout(250);
          await page.screenshot({
            animations: "disabled",
            path: `${file}-${theme}.png`,
          });
          if (whole && width === 393) {
            await settleFullPageHeight(page);
            await page.screenshot({
              animations: "disabled",
              fullPage: true,
              path: `${file}-${theme}-whole.png`,
            });
          }
        }
      };
      const next = () => button(page, SETUP.continue).click();

      // The welcome, then the way back in for someone with an account.
      await page.goto("/Maiin/");
      await expect(button(page, "Get started").first()).toBeVisible({
        timeout: 20_000,
      });
      await shoot("welcome");
      await button(page, "Sign in").first().click();
      await page.locator("#login-email").waitFor({ state: "visible" });
      await shoot("sign-in", true);
      const forgot = page.getByRole("button", { name: /forgot/i }).first();
      if (await forgot.isVisible().catch(() => false)) {
        await forgot.click();
        await shoot("forgot-password");
      }

      // Setup, as someone who runs and lifts answers it: the longest way
      // through.
      await page.goto("/Maiin/");
      await openSetup(page);
      await shoot("setup-sport");
      await page
        .getByRole("radiogroup", { name: SETUP.activities })
        .getByRole("radio", { name: "Run + strength", exact: true })
        .click();
      await shoot("setup-sport-chosen");
      await next();
      await page
        .getByRole("radiogroup", { name: SETUP.goals })
        .waitFor({ state: "visible" });
      await shoot("setup-goal", true);
      await page
        .getByRole("radiogroup", { name: SETUP.goals })
        .getByRole("radio", { name: "General fitness", exact: true })
        .click();
      await next();
      await page
        .getByRole("radiogroup", { name: SETUP.liftDays })
        .getByRole("radio", { name: "3", exact: true })
        .click();
      await page
        .getByRole("radiogroup", { name: SETUP.liftMinutes })
        .getByRole("radio", { name: "45 min", exact: true })
        .click();
      await shoot("setup-lift-week", true);
      await next();
      await page.waitForTimeout(500);
      await shoot("setup-running", true);
      await button(page, /^Regular runner/).click();
      await shoot("setup-running-chosen", true);
      await next();
      // The ongoing plan, where someone who runs already starts.
      await page.waitForTimeout(500);
      await shoot("setup-running-plan", true);
      await next();
      await page.waitForTimeout(500);
      await shoot("setup-kit", true);
      await button(page, /^Full gym/).click();
      await button(page, /^Some experience/).click();
      await next();
      await expect(
        page.getByRole("heading", { name: SETUP.healthDetails, level: 1 })
      ).toBeVisible();
      await shoot("setup-health-agreement", true);
      await button(page, SETUP.agreeHealth).click();
      await page.waitForTimeout(500);
      await shoot("setup-limitations", true);
      await button(page, SETUP.noInjuries).click();
      await next();
      await page
        .getByRole("textbox", { name: SETUP.weight, exact: true })
        .waitFor({ state: "visible" });
      await shoot("setup-about-you-empty", true);
      await page
        .getByRole("textbox", { name: SETUP.name, exact: true })
        .fill("Sam");
      await page
        .getByRole("textbox", { name: SETUP.weight, exact: true })
        .fill("72");
      await page
        .getByRole("textbox", { name: SETUP.height, exact: true })
        .fill("176");
      await page
        .getByRole("radiogroup", { name: SETUP.sex })
        .getByRole("radio", { name: "Female", exact: true })
        .click();
      await page
        .getByRole("textbox", { name: SETUP.birthYear, exact: true })
        .fill("1994");
      await shoot("setup-about-you", true);
      await next();
      await button(page, SETUP.saveNext).waitFor({ state: "visible" });
      await shoot("setup-review", true);
      await button(page, SETUP.saveNext).click();

      // Save your plan: the account is made here.
      await expect(
        page.getByRole("heading", { name: SAVE_PLAN.heading, level: 1 })
      ).toBeVisible({ timeout: 20_000 });
      await shoot("save-your-plan", true);
      const email = `design-pass-${width}-${Date.now()}@tropos.test`;
      await page.fill("#login-email", email);
      await page.fill("#login-password", "short");
      await shoot("save-your-plan-typing", true);
      await saveYourPlanWithEmail(page, email, PASSWORD);

      // The trial offer, then Home with the address still unverified.
      const notNow = button(page, TRIAL_OFFER.notNow);
      await expect(notNow).toBeVisible({ timeout: 40_000 });
      await shoot("trial-offer", true);
      await notNow.click();
      const today = page.getByRole("heading", { name: HOME.heading, level: 1 });
      await expect(today).toBeVisible({ timeout: 30_000 });
      await page.waitForTimeout(2_500);
      await shoot("home-new-unverified", true);

      // The link in the email tapped, as a person does, then the app with
      // nothing in it yet.
      await verifySignupEmail(page, email, today);
      const tabs: [string, string][] = [
        ["home-new", "/Maiin/"],
        ["train-new", "/Maiin/program"],
        ["train-run-new", "/Maiin/program?tab=run"],
        ["food-new", "/Maiin/food"],
        ["social-feed-new", "/Maiin/social?tab=feed"],
        ["social-together-new", "/Maiin/social?tab=together"],
        ["progress-new", "/Maiin/history"],
        ["league-new", "/Maiin/league"],
        ["settings-new", "/Maiin/settings"],
        ["upgrade-new", "/Maiin/upgrade"],
      ];
      for (const [name, path] of tabs) {
        await page.goto(path);
        // Social reads the feed, the league and the Spaces before it draws
        // anything but placeholders, so it is given longer than the rest.
        await page.waitForTimeout(name.startsWith("social") ? 7_000 : 2_500);
        await shoot(name, true);
      }

      const { auth, db } = emulatorAdmin();
      await page.goto("about:blank");
      const { uid } = await auth.getUserByEmail(email);
      await db.recursiveDelete(db.doc(`users/${uid}`));
      await auth.deleteUser(uid);
    });
  }
});

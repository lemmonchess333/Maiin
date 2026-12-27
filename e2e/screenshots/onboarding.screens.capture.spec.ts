import { openSetup } from "../helpers/auth";
/**
 * Onboarding capture — the first-run flow, filmed step by step.
 *
 * Onboarding had NO capture spec despite being the one surface EVERY new
 * user sees (CLAUDE.md's cold-start rule: across a user base, the
 * cold-start states are among the most-seen in the app). This walks the
 * real flow as a brand-new account and shoots each step light + dark,
 * including the race-runway advisory (Run15 voice packet): a marathon
 * dated a few weeks out must show the engine's mostly-easy/compressed
 * line at DATE ENTRY, not after onboarding commits the plan.
 *
 * Setup is walked signed out, as a new person walks it since A6, so no
 * account or seed script is involved and the captured state is exactly
 * what a new user gets. It ends on Save your plan, where the account
 * would be made.
 * The walk stops at the confirmation step WITHOUT submitting — the
 * final save calls the completeOnboarding Cloud Function, which the
 * capture rig's emulator set doesn't run.
 *
 * Rig conventions: fresh context, short best-effort clicks, emulator
 * banner hidden, 393px viewport.
 */
import { test, expect, type Page } from "@playwright/test";
import { emulatorActive } from "../helpers/emulator";
import { SAVE_PLAN, SETUP } from "../../src/test/journeyScreens";

test.use({
  viewport: { width: 393, height: 852 },
  ...(process.env.PW_CHROMIUM
    ? { launchOptions: { executablePath: process.env.PW_CHROMIUM } }
    : {}),
});

test.describe("onboarding screenshots", () => {
  test.skip(
    !emulatorActive,
    "needs the Firebase emulator (auth-emulator project)"
  );

  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      document.addEventListener("DOMContentLoaded", () => {
        const style = document.createElement("style");
        style.textContent =
          ".firebase-emulator-warning{display:none !important}";
        document.head.appendChild(style);
      });
    });
  });

  async function shootBoth(page: Page, name: string) {
    await page.evaluate(() =>
      document.documentElement.classList.remove("dark")
    );
    await page.waitForTimeout(250);
    await page.screenshot({
      animations: "disabled",
      path: `screenshots/${name}-light.png`,
      fullPage: true,
    });
    await page.evaluate(() => document.documentElement.classList.add("dark"));
    await page.waitForTimeout(250);
    await page.screenshot({
      animations: "disabled",
      path: `screenshots/${name}-dark.png`,
      fullPage: true,
    });
  }

  /** Best-effort tap — a missed optional control costs seconds, not 30s. */
  async function tap(page: Page, name: RegExp, timeout = 4000) {
    try {
      await page.getByRole("button", { name }).first().click({ timeout });
      return true;
    } catch {
      return false;
    }
  }

  async function next(page: Page) {
    await page
      .getByRole("button", { name: /continue/i })
      .first()
      .click({ timeout: 8000 });
    await page.waitForTimeout(400);
  }

  test("full first-run walk incl. race-runway advisory", async ({ page }) => {
    test.setTimeout(300_000);

    // ── Mint a brand-new account through the real signup form.
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    // A first visit opens on the welcome screen, not on "Welcome back".
    await expect(
      page.getByRole("heading", {
        name: "Your training and food, planned together",
      })
    ).toBeVisible({ timeout: 20_000 });
    await shootBoth(page, "onboarding-0-welcome");
    // Setup comes before the account (A6): Get started opens its first
    // question, and Save your plan at its end makes the account.
    await openSetup(page);

    // The sport (DS12 call 2), signed out at /setup: both, for the race +
    // lifting walkthrough.
    await page
      .getByRole("radio", { name: "Run + strength", exact: true })
      .waitFor({ state: "visible", timeout: 30_000 });
    await shootBoth(page, "onboarding-0-sport");
    await page
      .getByRole("radio", { name: "Run + strength", exact: true })
      .click();
    await next(page);

    // Step 0 (goal).
    await shootBoth(page, "onboarding-0-goal");
    await page.getByRole("radio", { name: /build muscle/i }).click();
    await next(page);

    // Step 1 — days per week (a default may already be selected).
    await shootBoth(page, "onboarding-1-days");
    await next(page);

    // Step 3 — run frequency + mode → Race Prep → distance + date.
    await tap(page, /regular runner/i);
    await page.getByRole("radio", { name: /race plan/i }).click();
    // The race has a screen of its own.
    await next(page);
    /* Race distance is a `SegmentedControl` now, so its options carry an
       explicit role="radio" — which OVERRIDES the implicit button role, so
       the `tap` helper's getByRole("button") stops matching. And `tap` is
       best-effort by design: it would swallow the miss, leave the distance
       at its "10k" default, and the two assertions below would then fail
       against a scenario nobody wrote — 9 weeks out is compressed for a
       marathon (minWeeks 12) but healthy for a 10K (minWeeks 6), and the
       frames would quietly start filming the wrong race. A hard click on
       the radio role, because a silent miss here is the whole failure. */
    await page.getByRole("radio", { name: /^full$/i }).click({ timeout: 4000 });
    // Run9: a race entered or one on your own. Nothing is chosen for a new
    // goal and the step holds until it is, so this is a hard click too.
    await page
      .getByRole("radiogroup", { name: SETUP.raceEntry })
      .getByRole("radio", { name: SETUP.raceEntered, exact: true })
      .click({ timeout: 4000 });

    // The Run15 advisory: a marathon two weeks out is under the taper
    // floor → the ENGINE's mostly-easy line must appear at date entry.
    // (The status is the engine's own belowFloor boolean, not raw
    // weeks-vs-floor arithmetic — 25 days still reads as compressed.)
    const soon = new Date(Date.now() + 14 * 86_400_000)
      .toISOString()
      .slice(0, 10);
    const dateInput = page.getByLabel(/race target date/i);
    await dateInput.fill(soon);
    // "mostly-easy plan", NOT "finish-safely". RUN-EV-05 (owner decision,
    // 2026-08-09) renamed the below-floor label the day after this spec was
    // written: "finish-safely implied a safety promise the product cannot
    // make". The internal `finish_safely` state keys are unchanged, which is
    // why the phrase still appears in comments and persisted vocabulary —
    // but it is no longer USER-VISIBLE copy, so this locator matched
    // nothing. See raceGoalPlanner.ts's statusDescription.
    await expect(page.getByText(/mostly-easy plan/i)).toBeVisible({
      timeout: 5000,
    });
    // The 3-line advisory sits at the step's bottom edge — scroll it fully
    // clear of the footer row before shooting.
    await page.getByText(/mostly-easy plan/i).scrollIntoViewIfNeeded();
    await page.waitForTimeout(200);
    await shootBoth(page, "onboarding-3-race-advisory-tight");

    // Same step, ~9 weeks out → the compressed runway. Its line says what
    // the plan's weeks hold (deep dive D8), so the status title is what
    // names the state.
    const nearer = new Date(Date.now() + 63 * 86_400_000)
      .toISOString()
      .slice(0, 10);
    await dateInput.fill(nearer);
    await expect(page.getByText("Short runway").first()).toBeVisible({
      timeout: 5000,
    });
    await shootBoth(page, "onboarding-3-race-advisory-compressed");
    // R5: a race asks a regular runner for the running the plan starts
    // from, and the step holds until both numbers are in.
    await page.getByRole("textbox", { name: SETUP.weekMinutes }).fill("180");
    await page.getByRole("textbox", { name: SETUP.longestRun }).fill("70");
    await next(page);

    // Step 2 — equipment AND lifting experience. Neither arrives chosen,
    // and the step holds until both are, so these are hard clicks: `tap`
    // swallows a miss and the failure would surface as a dead Continue
    // several steps later, exactly as the race-distance note above warns.
    await shootBoth(page, "onboarding-2-equipment");
    await page.getByRole("button", { name: /full gym/i }).click();
    await page.getByRole("button", { name: /some experience/i }).click();
    await next(page);

    // The agreement to store health details (Priv1 call 1), before the
    // first body question: shot as asked, and as Not now leaves it, then
    // agreed to.
    await expect(
      page.getByRole("heading", { name: SETUP.healthDetails, level: 1 })
    ).toBeVisible();
    await shootBoth(page, "onboarding-8-health");
    await page.getByRole("button", { name: "Not now", exact: true }).click();
    await shootBoth(page, "onboarding-8-health-declined");
    await page.getByRole("button", { name: "Go back", exact: true }).click();
    await page
      .getByRole("button", { name: SETUP.agreeHealth, exact: true })
      .click();

    // Step 4 — limitations require an explicit answer.
    await shootBoth(page, "onboarding-4-injuries");
    await expect(
      page.getByRole("button", { name: /continue/i })
    ).toBeDisabled();
    await page.getByRole("button", { name: "None", exact: true }).click();
    await next(page);

    // Step 5 — about you. Nothing here arrives filled in: height, weight
    // and the year of birth are the whole calorie estimate, so the step will
    // not advance on figures nobody entered. The frame is shot in that
    // as-arrived state, which is what a new account actually sees.
    await shootBoth(page, "onboarding-5-about-you");
    await page
      .getByRole("textbox", { name: SETUP.name, exact: true })
      .fill("Capture tester");
    await page.getByLabel("Weight (kg)", { exact: true }).fill("81.5");
    await page.getByLabel("Height (cm)", { exact: true }).fill("175");
    await page
      .getByRole("textbox", { name: SETUP.birthYear, exact: true })
      .fill("1995");
    await next(page);

    // Step 7 — confirmation, then Save your plan in its place, where the
    // account would be made. Shot but NOT submitted (completeOnboarding is
    // a Cloud Function the capture emulators don't run).
    await shootBoth(page, "onboarding-7-confirm");
    await page
      .getByRole("button", { name: SETUP.saveNext, exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: SAVE_PLAN.heading, level: 1 })
    ).toBeVisible();
    await shootBoth(page, "onboarding-8-save-your-plan");
  });
});

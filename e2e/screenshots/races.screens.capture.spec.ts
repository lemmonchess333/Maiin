/**
 * Races & Events directory capture (races plan PR2 — the 393px
 * light+dark visual QA for the new directory section).
 *
 * Signs in as the shared e2e user and opens Social → Together, where
 * CommunityView renders the FULL SpacesDirectory: interest carousel +
 * the new Races & Events row (race cards with RACE chip, race date +
 * city, soonest first). Same rig conventions as
 * home.screens.capture.spec.ts: mobile viewport, best-effort waits
 * with SHORT timeouts, one spec file = fresh browser context.
 */
import { test, type Page } from "@playwright/test";
import { signInAsTestUser } from "../helpers/auth";
import { settleImages } from "../helpers/settleImages";
import { emulatorActive } from "../helpers/emulator";
import { settleCommunity } from "../helpers/settleCommunity";

test.use({
  viewport: { width: 393, height: 852 },
  ...(process.env.PW_CHROMIUM
    ? { launchOptions: { executablePath: process.env.PW_CHROMIUM } }
    : {}),
});

test.describe("races & events directory screenshots", () => {
  test.skip(
    !emulatorActive,
    "needs the Firebase emulator (auth-emulator project)"
  );

  test.beforeEach(async ({ page }) => {
    // Pinned like the races-cta sibling: the directory hides a race once
    // its date passes, so an unpinned clock lets the row thin out — and
    // the first card change — every time the calendar overtakes an entry.
    await page.clock.setFixedTime(new Date("2026-06-01T12:00:00Z"));
    await page.addInitScript(() => {
      document.addEventListener("DOMContentLoaded", () => {
        const style = document.createElement("style");
        style.textContent =
          ".firebase-emulator-warning{display:none !important}";
        document.head.appendChild(style);
      });
    });
    await signInAsTestUser(page);
  });

  /**
   * D25 probe — deliberately scoped to THIS spec, not swept across all 27.
   *
   * After D22 (frozen animations) and D23 (settled theme toggles), most
   * frames stopped churning between runs. `races-directory-light` did not:
   * it went 7.4% → 10.9%. Reading the diff mask rather than guessing put
   * every changed pixel in one band, y 680-839, covering the challenge
   * card's PHOTOGRAPH — not the "20 DAYS LEFT" countdown beside it, which
   * would have diffed as a thin strip. So the hypothesis is remote imagery
   * unfinished at shutter time, which `animations: "disabled"` does nothing
   * about.
   *
   * `decode()` rather than polling `.complete`, because complete is true
   * for a failed load too and false only until the bytes arrive — decode
   * resolves when the frame is actually paintable. Failures are swallowed:
   * a broken image should not fail a capture, and it will show up in the
   * frame anyway.
   *
   * If the next diff shows this frame quiet, the same three lines belong in
   * the other helpers. If it does not, the hypothesis was wrong and the
   * cost was one file.
   */
  async function shoot(page: Page, name: string) {
    await settleImages(page);
    await page.screenshot({
      animations: "disabled",
      path: `screenshots/${name}.png`,
    });
  }

  /* Re-anchor on the races row before every shot — late-settling
     sections above (the Circles selector) can reflow the page between
     theme flips and silently scroll the target out of frame. */
  async function shootLightDark(page: Page, name: string) {
    const anchor = page.getByText("Races & events");
    await page.evaluate(() =>
      document.documentElement.classList.remove("dark")
    );
    await anchor.scrollIntoViewIfNeeded();
    await page.waitForTimeout(250);
    await shoot(page, `${name}-light`);
    await page.evaluate(() => document.documentElement.classList.add("dark"));
    await page.waitForTimeout(350);
    await anchor.scrollIntoViewIfNeeded();
    await page.waitForTimeout(250);
    await shoot(page, `${name}-dark`);
    await page.evaluate(() =>
      document.documentElement.classList.remove("dark")
    );
  }

  test("together tab — races & events row, light + dark", async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto("social?tab=together");
    await page
      .getByRole("navigation", { name: /main navigation/i })
      .waitFor({ state: "visible", timeout: 20000 });

    // The full directory's second row is the surface under review.
    const racesLabel = page.getByText("Races & events");
    await racesLabel.waitFor({ state: "visible", timeout: 15000 });
    await racesLabel.scrollIntoViewIfNeeded();
    // The first race card settles once its date line paints. Matched by
    // SHAPE, not a literal: the soonest race moves whenever a date is
    // pasted forward, and a literal here only ever fails silently (the
    // catch below) — it had been matching nothing since the Big Half's
    // 2026 date passed.
    await page
      .getByText(/\b\d{1,2} [A-Z][a-z]{2} 20\d{2}\b/)
      .first()
      .waitFor({ state: "visible", timeout: 8000 })
      .catch(() =>
        console.log("[capture] race date line not visible — capturing as-is")
      );
    // The Challenges card above the row, not the two skeleton cards that
    // stand in for it while it reads.
    await settleCommunity(page);
    await shootLightDark(page, "races-directory");
  });
});

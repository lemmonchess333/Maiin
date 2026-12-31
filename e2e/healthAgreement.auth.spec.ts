import { test as base, expect } from "@playwright/test";
import { openSetup } from "./helpers/auth";
import { emulatorActive } from "./helpers/emulator";
import { HEALTH_CONSENT_COPY } from "../src/lib/healthConsent";
import { USAGE_ANALYTICS_TURN_OFF } from "../src/lib/usageAnalytics";
import { SETUP } from "../src/test/journeyScreens";

/**
 * What setup's health agreement shows before any scrolling.
 *
 * Agreeing has to be as informed as it is easy: where to read more and how
 * to take it back are on the screen above I agree, not under its edge. jsdom
 * has no layout, so the unit tests can pin the words and not where they
 * land. On a narrower phone the words end a line or more further down, so
 * there only the policy is held to it; larger text scrolls.
 */
const PHONES = [
  { width: 375, height: 667, top: 20, bottom: 0, withdraws: false },
  { width: 375, height: 812, top: 50, bottom: 34, withdraws: false },
  { width: 390, height: 844, top: 47, bottom: 34, withdraws: true },
  { width: 393, height: 852, top: 59, bottom: 34, withdraws: true },
  { width: 402, height: 874, top: 62, bottom: 34, withdraws: true },
];

/**
 * An iPhone never fits letters to its pixels. The browser Playwright downloads
 * does, which made the same words 3% wider on CI than on a phone and cost the
 * agreement a line it does not take there.
 */
const test = base.extend<object, object>({
  launchOptions: [
    async ({ launchOptions }, use) => {
      await use({
        ...launchOptions,
        args: [...(launchOptions.args ?? []), "--font-render-hinting=none"],
      });
    },
    { scope: "worker" },
  ],
});

test.describe("setup's health agreement", () => {
  test.skip(!emulatorActive, "Requires the local Auth/Firestore emulators");
  test.use({ viewport: { width: 393, height: 852 } });

  test("shows the policy and how to withdraw above I agree", async ({
    page,
  }) => {
    await page.addInitScript(() =>
      document.addEventListener("DOMContentLoaded", () => {
        const style = document.createElement("style");
        style.textContent =
          ".firebase-emulator-warning{display:none!important}";
        document.head.append(style);
      })
    );
    await page.goto("./");
    await openSetup(page);
    const next = () =>
      page.getByRole("button", { name: "Continue", exact: true }).click();
    await page.getByRole("radio", { name: "Running first" }).click();
    await next();
    await page.getByRole("button", { name: /New to running/ }).click();
    await next();
    await expect(
      page.getByRole("heading", { name: SETUP.healthDetails, level: 1 })
    ).toBeVisible();

    const words = page.locator(".setup-scroll");
    const policy = page.getByRole("link", { name: HEALTH_CONSENT_COPY.policy });
    // The way to Account is held together by a no-break space before its ›.
    const withdraw = page.getByText(/^You can delete all of it/);
    const turnOff = page.getByRole("button", {
      name: USAGE_ANALYTICS_TURN_OFF,
      exact: true,
    });
    const agree = page.getByRole("button", {
      name: HEALTH_CONSENT_COPY.agree,
      exact: true,
    });
    const box = async (part: typeof words) => {
      const found = await part.boundingBox();
      if (!found) throw new Error("not on the page");
      return { top: found.y, bottom: found.y + found.height };
    };

    for (const phone of PHONES) {
      await test.step(`${phone.width} by ${phone.height}`, async () => {
        await page.setViewportSize({
          width: phone.width,
          height: phone.height,
        });
        await page.evaluate(({ top, bottom }) => {
          const root = document.documentElement.style;
          root.setProperty("--safe-top", `${top}px`);
          root.setProperty("--safe-bottom", `${bottom}px`);
        }, phone);
        const shown = (await box(words)).bottom;
        expect((await box(policy)).bottom).toBeLessThanOrEqual(shown);
        if (phone.withdraws)
          expect((await box(withdraw)).bottom).toBeLessThanOrEqual(shown);
        // A tap on I agree must not turn analytics off.
        expect((await box(turnOff)).bottom).toBeLessThanOrEqual(
          (await box(agree)).top + 0.5
        );
      });
    }
  });
});

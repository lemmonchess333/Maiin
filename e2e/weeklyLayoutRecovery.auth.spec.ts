import { test, expect } from "@playwright/test";
import { signInAsTestUser } from "./helpers/auth";
import { settleImages } from "./helpers/settleImages";
import { emulatorActive } from "./helpers/emulator";

test.use({ viewport: { width: 393, height: 852 } });
test.describe("weekly layout confirmation on mobile", () => {
  test.skip(!emulatorActive, "Requires the local Firebase emulators.");
  for (const colorScheme of ["dark", "light"] as const) {
    test(`confirmation stays open and cancellation preserves the draft — ${colorScheme}`, async ({
      page,
    }, testInfo) => {
      await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
      await signInAsTestUser(page);
      // Firebase's test-only banner covers the mobile bottom navigation.
      await page.addStyleTag({
        content: ".firebase-emulator-warning { display: none !important; }",
      });
      await page.getByRole("link", { name: "Train", exact: true }).click();
      // The usual week is one of Your plan's settings.
      await page.getByRole("link", { name: "Your plan", exact: true }).click();
      await page.getByRole("button", { name: "Usual weekly layout" }).click();
      await page.evaluate(
        (dark) => document.documentElement.classList.toggle("dark", dark),
        colorScheme === "dark"
      );
      await expect(page.locator("html")).toHaveClass(
        colorScheme === "dark" ? /dark/ : /^(?!.*dark)/
      );
      const sheet = page.getByRole("dialog", {
        name: "Your week",
        exact: true,
      });
      const days = sheet.getByRole("group", { name: "Days of the week" });
      const lift = days.getByRole("button", { name: /: Lift$/ }).first();
      const originalLabel = await lift.getAttribute("aria-label");
      expect(originalLabel).toBeTruthy();
      const newLabel = originalLabel!.replace(": Lift", ": Run");
      await lift.click();
      await sheet.getByRole("radio", { name: "Run", exact: true }).click();
      await sheet
        .getByRole("button", { name: "Review changes", exact: true })
        .click();
      const review = page.getByRole("dialog", {
        name: "Your new week",
        exact: true,
      });
      await expect(review).toBeVisible();
      await expect(
        review.getByText("Rebuilding can’t be undone.")
      ).toBeVisible();
      await expect(
        review.getByRole("button", { name: "Save and rebuild", exact: true })
      ).toBeEnabled();
      await settleImages(page);
      await testInfo.attach(`layout-confirmation-${colorScheme}`, {
        body: await page.screenshot({
          path: testInfo.outputPath(`layout-confirmation-${colorScheme}.png`),
          animations: "disabled",
        }),
        contentType: "image/png",
      });
      await review
        .getByRole("button", { name: "Back to your week", exact: true })
        .click();
      await expect(review).not.toBeVisible();
      await expect(
        days.getByRole("button", { name: newLabel, exact: true })
      ).toBeVisible();
      // The draft is asked about before it is dropped.
      await sheet.getByRole("button", { name: "Close sheet" }).click();
      await page
        .getByRole("alertdialog", { name: "Discard your changes?" })
        .getByRole("button", { name: "Discard changes", exact: true })
        .click();
      await expect(sheet).not.toBeVisible();
      await page.getByRole("button", { name: "Usual weekly layout" }).click();
      await expect(
        days.getByRole("button", { name: originalLabel!, exact: true })
      ).toBeVisible();
    });
  }
});

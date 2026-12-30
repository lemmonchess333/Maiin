/**
 * A moderator is made and unmade with their app open, and with no new build
 * of it: the owner's record puts "Moderation queue" in their Settings and
 * opens the page, and its going closes the page with a plain word for it.
 * The real rules and the server's own handlers answer.
 */
import { expect, test } from "@playwright/test";
import { signInAsTestUser, TEST_USER } from "./helpers/auth";
import { emulatorActive } from "./helpers/emulator";
import { emulatorAdmin, routeRealCallables } from "./helpers/realCallables";

test.use({ viewport: { width: 393, height: 852 }, timezoneId: "UTC" });

test.describe("a moderator the owner adds", () => {
  test.setTimeout(90_000);
  test.skip(!emulatorActive, "Requires local Firebase emulators.");

  test("sees the page while they are one, and is told when they are not", async ({
    page,
  }) => {
    const { auth, db } = emulatorAdmin();
    const email = `moderator-${Date.now()}@tropos.test`;
    const { uid } = await auth.createUser({
      email,
      password: TEST_USER.password,
      emailVerified: true,
    });
    const record = db.doc(`users/${uid}/_engine/moderator`);
    try {
      const seed = await auth.getUserByEmail(TEST_USER.email);
      const profile = (await db.doc(`users/${seed.uid}`).get()).data();
      await db.doc(`users/${uid}`).set({ ...profile, uid });
      await routeRealCallables(page, [
        "listPendingReports",
        "listHiddenContent",
        "listRestrictedUsers",
      ]);
      await signInAsTestUser(page, { email, password: TEST_USER.password });

      await page.goto("/Maiin/admin/moderation");
      await expect(
        page.getByText("This page is for Tropos moderators only.")
      ).toBeVisible();

      await page.goto("/Maiin/settings/support-legal");
      await expect(page.getByRole("link", { name: "Help" })).toBeVisible();
      const row = page.getByRole("link", { name: "Moderation queue" });
      await expect(row).toHaveCount(0);

      await record.set({
        role: "moderator",
        addedBy: "owner",
        addedAt: new Date(),
      });
      await row.click();
      await expect(
        page.getByRole("heading", { name: "Restricted accounts" })
      ).toBeVisible();
      await expect(page.getByText("Loading")).toHaveCount(0);
      await expect(page.getByRole("alert")).toHaveCount(0);
      // Who the moderators are is the owner's to see.
      await expect(
        page.getByRole("heading", { name: "Moderators" })
      ).toHaveCount(0);

      await record.delete();
      await expect(
        page.getByRole("heading", { name: "You’re no longer a moderator" })
      ).toBeVisible();
      await expect(
        page.getByRole("heading", { name: "Restricted accounts" })
      ).toHaveCount(0);
    } finally {
      await db.recursiveDelete(db.doc(`users/${uid}`));
      await auth.deleteUser(uid);
    }
  });
});

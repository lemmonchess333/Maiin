/**
 * Focus follows what opens, by keyboard, which VoiceOver follows too.
 *
 * A sheet takes focus as it opens, keeps Tab inside, closes on Escape and
 * gives focus back to what opened it. A page that opens takes it to its
 * heading, and the page gone back to gives it to the row it was left by.
 * The feed is read post by post, by its headings. jsdom moves no focus on
 * Tab and draws no sheet's way out, so this is held on the real app.
 */
import { expect, test, type Locator, type Page } from "@playwright/test";
import { signInAsTestUser, TEST_USER } from "./helpers/auth";
import { emulatorActive } from "./helpers/emulator";
import { emulatorAdmin } from "./helpers/realCallables";

test.use({ viewport: { width: 393, height: 852 }, timezoneId: "UTC" });

/** Each page, and the buttons on it that open a sheet. */
const SHEETS: [string, RegExp[]][] = [
  [
    "food",
    [
      /view nutrition breakdown$/,
      /^Enter manually$/,
      /^Water /,
      /^My foods and recipes$/,
      /^Weigh in$/,
    ],
  ],
  ["program", [/^Quick start$/, /^More options$/]],
  ["social", [/^Search$/, /^Notifications/]],
  ["settings/account", [/^Change password/, /^Change email/]],
];

const main = (page: Page) => page.locator("#main-content");
const heading = (page: Page, name: string | RegExp) =>
  main(page).getByRole("heading", { level: 1, name });

const holdsFocus = (el: Locator) =>
  el.evaluate((node) => node.contains(document.activeElement));

/** Runs `body` with no weigh-in today, which Food offers Weigh in for. The
 *  account is shared, and another spec may have logged one: it goes back. */
async function beforeWeighingIn(body: () => Promise<void>) {
  const { auth, db } = emulatorAdmin();
  const { uid } = await auth.getUserByEmail(TEST_USER.email);
  const today = db.doc(
    `users/${uid}/bodyweightLogs/${new Date().toISOString().slice(0, 10)}`
  );
  const logged = (await today.get()).data();
  if (logged) await today.delete();
  try {
    await body();
  } finally {
    if (logged) await today.set(logged);
  }
}

/** What code focuses to be read out, a heading or a whole sheet, draws no
 *  ring. A control does. */
const ringed = (page: Page) =>
  page.evaluate(() => {
    const at = document.activeElement!;
    return (
      at.getAttribute("tabindex") === "-1" &&
      getComputedStyle(at).outlineStyle !== "none"
    );
  });

test.describe("focus follows what opens", () => {
  test.setTimeout(120_000);
  test.skip(!emulatorActive, "Requires local Firebase emulators.");

  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await signInAsTestUser(page);
  });

  test("a sheet takes focus, keeps it, and gives it back", async ({ page }) => {
    await beforeWeighingIn(async () => {
      for (const [path, openers] of SHEETS) {
        await page.goto(path);
        for (const name of openers) {
          await test.step(`${path}: ${name.source}`, async () => {
            const opener = main(page).getByRole("button", { name }).first();
            const sheet = page.getByRole("dialog");
            // Pressed again if the page was still loading round the button.
            await expect(async () => {
              await opener.focus({ timeout: 2000 });
              await page.keyboard.press("Enter");
              await expect(sheet).toBeVisible({ timeout: 2000 });
            }).toPass();
            await expect.poll(() => holdsFocus(sheet)).toBe(true);
            expect(await ringed(page)).toBe(false);
            for (let i = 0; i < 15; i++) {
              await page.keyboard.press("Tab");
              expect(await holdsFocus(sheet), `after Tab ${i + 1}`).toBe(true);
            }
            await page.keyboard.press("Escape");
            await expect(sheet).toHaveCount(0);
            await expect(opener).toBeFocused();
          });
        }
      }
    });
  });

  test("a page takes focus to its heading, and going back to its row", async ({
    page,
  }) => {
    await page.goto("settings");
    const row = main(page).getByRole("link", { name: /^Units & appearance/ });
    await row.focus();
    await page.keyboard.press("Enter");
    await expect(heading(page, "Units & appearance")).toBeFocused();
    expect(await ringed(page)).toBe(false);

    // The browser's own back, then the page's back button.
    await page.goBack();
    await expect(row).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(heading(page, "Units & appearance")).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(
      main(page).getByRole("button", { name: "Back to settings" })
    ).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(row).toBeFocused();
  });

  test("a workout takes focus to its name, and gives it back to Start", async ({
    page,
  }) => {
    await page.goto("program");
    const start = main(page)
      .getByRole("button", { name: /^Start workout/ })
      .first();
    const workout = page.locator("[data-workout-rise]");
    // Pressed again if the page was still loading round the button.
    await expect(async () => {
      await start.focus({ timeout: 2000 });
      await page.keyboard.press("Enter");
      await expect(workout).toBeVisible({ timeout: 2000 });
    }).toPass();
    const name = workout.getByRole("heading", { level: 1 });
    await expect(name).toBeFocused();
    expect(await ringed(page)).toBe(false);
    await workout.getByRole("button", { name: "Close workout" }).focus();
    await page.keyboard.press("Enter");
    await expect(workout).toHaveCount(0);
    await expect(start).toBeFocused();
  });

  test("the feed is read by its headings", async ({ page }) => {
    const { db } = emulatorAdmin();
    const stamp = Date.now();
    const authors = ["Maya Chen", "Sam Lee", "Jo Park"];
    const posts = authors.map((_, i) =>
      db.doc(`activities/focus-${stamp}-${i}`)
    );
    try {
      await Promise.all(
        posts.map((post, i) =>
          post.set({
            // Someone else's: Explore leaves out the reader's own.
            authorId: `focus-author-${i}`,
            authorName: authors[i],
            type: "workout",
            workoutName: "Push day",
            totalVolume: 4200,
            duration: 3000,
            visibility: "public",
            createdAt: new Date(stamp - i * 1000),
          })
        )
      );
      await page.goto("social?tab=feed");
      await main(page)
        .getByRole("radio", { name: /^Explore/ })
        .click();
      for (const name of authors) {
        const post = main(page).getByRole("article", { name });
        await expect(
          post.getByRole("heading", { level: 2, name })
        ).toBeVisible();
      }
      await expect(heading(page, "Social")).toHaveCount(1);
    } finally {
      await Promise.all(posts.map((post) => post.delete()));
    }
  });
});

/**
 * A member writes a Space post, then changes its words (owner, 29 December
 * 2026), with the server's own handlers answering.
 *
 * A post goes up through publishSpacePostCallable and an edit through
 * editSpacePostCallable, so what is held here is the whole way round: the
 * post is there under the author's public name, an edit keeps everything but
 * the words and says "Edited", and an edit the filter refuses leaves the last
 * words up, on the page and in the database.
 */
import { expect, test } from "@playwright/test";
import { signInAsTestUser, TEST_USER } from "./helpers/auth";
import { emulatorActive } from "./helpers/emulator";
import { emulatorAdmin, routeRealCallables } from "./helpers/realCallables";
import { settleImages } from "./helpers/settleImages";

test.use({ viewport: { width: 393, height: 852 }, timezoneId: "UTC" });

const SPACE = "runners";
const FIRST = "Ten kilometres along the canal.";
const SECOND = "Twelve kilometres along the canal.";

test.describe("a Space post and its edit", () => {
  test.setTimeout(90_000);
  test.skip(!emulatorActive, "Requires local Firebase emulators.");

  test("the author changes the words and nothing else", async ({
    page,
  }, testInfo) => {
    const { auth, db } = emulatorAdmin();
    const email = `space-edit-${Date.now()}@tropos.test`;
    const user = await auth.createUser({
      email,
      password: TEST_USER.password,
      emailVerified: true,
    });
    const posts = db.collection(`spaces/${SPACE}/posts`);
    const mine = async () =>
      (await posts.where("authorId", "==", user.uid).get()).docs;
    try {
      const seed = await auth.getUserByEmail(TEST_USER.email);
      const profile = (await db.doc(`users/${seed.uid}`).get()).data();
      await db.doc(`users/${user.uid}`).set({ ...profile, uid: user.uid });
      await db
        .doc(`users/${user.uid}/public/profile`)
        .set({ uid: user.uid, displayName: "Sam Lee" });
      await db
        .doc(`spaces/${SPACE}/members/${user.uid}`)
        .set({ uid: user.uid, joinedAt: new Date() });

      await routeRealCallables(page, [
        "publishSpacePostCallable",
        "editSpacePostCallable",
      ]);
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.addInitScript(() => {
        document.addEventListener("DOMContentLoaded", () => {
          const style = document.createElement("style");
          style.textContent =
            ".firebase-emulator-warning{display:none !important}";
          document.head.appendChild(style);
        });
      });
      await signInAsTestUser(page, { email, password: TEST_USER.password });
      await page.goto(`/Maiin/space/${SPACE}`);

      // Write it.
      await page.getByRole("button", { name: "Write a post" }).first().click();
      let sheet = page.getByRole("dialog", { name: "New post" });
      await sheet.getByLabel("Post title").fill("Sunday");
      await sheet.getByLabel("Post body").fill(FIRST);
      await sheet.getByRole("button", { name: "Post to Runners" }).click();
      // By tag: an open sheet takes the page behind it out of the roles.
      const card = page.locator("article").filter({ hasText: "Sunday" });
      await expect(card).toContainText(FIRST);
      await expect(card).toContainText("Sam Lee");
      // The author's name is 21px tall, with a finger's 44 around it.
      const tall = await card
        .getByRole("link", { name: "Sam Lee", exact: true })
        .evaluate((link) => {
          link.scrollIntoView({ block: "center", behavior: "instant" });
          const { left, top, bottom } = link.getBoundingClientRect();
          const isLink = (y: number) =>
            link.contains(document.elementFromPoint(left + 4, y));
          let [from, to] = [top, bottom];
          while (isLink(from - 1)) from--;
          while (isLink(to + 1)) to++;
          return to - from;
        });
      expect(tall).toBeGreaterThanOrEqual(44);
      const [posted] = await mine();
      // As others leave it: props and a comment the edit must not touch.
      await posted.ref.update({ likeCount: 3, commentCount: 1 });

      // Change it.
      const openEditor = async () => {
        await card.getByRole("button", { name: "Post options" }).click();
        await page.getByRole("menuitem", { name: "Edit post" }).click();
        return page.getByRole("dialog", { name: "Edit post" });
      };
      const shoot = async (name: string) => {
        await expect(page.locator("[data-sonner-toast]")).toHaveCount(0);
        await settleImages(page);
        await page.screenshot({
          animations: "disabled",
          path: testInfo.outputPath(`${name}.png`),
        });
      };
      await card.getByRole("button", { name: "Post options" }).click();
      await expect(
        page.getByRole("menuitem", { name: "Edit post" })
      ).toBeVisible();
      await shoot("menu");
      await page.keyboard.press("Escape");
      sheet = await openEditor();
      await expect(sheet.getByLabel("Post body")).toHaveValue(FIRST);
      await expect(sheet.getByRole("button", { name: "Save" })).toBeDisabled();
      await shoot("editor");
      await sheet.getByLabel("Post body").fill(SECOND);
      await sheet.getByRole("button", { name: "Save" }).click();
      await expect(sheet).toBeHidden();
      await expect(card).toContainText(SECOND);
      await expect(card).toContainText("· Edited");
      await shoot("edited");

      const before = posted.data();
      const after = (await posted.ref.get()).data()!;
      expect(after.editedAt).toBeTruthy();
      expect({ ...after, editedAt: undefined }).toEqual({
        ...before,
        body: SECOND,
        likeCount: 3,
        commentCount: 1,
        editedAt: undefined,
      });

      // Refused, on the screen and by the server behind it.
      sheet = await openEditor();
      await sheet.getByLabel("Post body").fill("sh1t canal");
      await expect(
        sheet.getByText("This post contains objectionable language.")
      ).toBeVisible();
      await expect(sheet.getByRole("button", { name: "Save" })).toBeDisabled();
      await page.keyboard.press("Escape");

      // Changed on another device since the page read it.
      await posted.ref.update({ body: "From the iPad." });
      sheet = await openEditor();
      await expect(sheet.getByLabel("Post body")).toHaveValue(SECOND);
      await sheet.getByLabel("Post body").fill("From the phone.");
      await sheet.getByRole("button", { name: "Save" }).click();
      await expect(
        page.getByText("This post has changed since you opened it.")
      ).toBeVisible();
      await expect(card).toContainText("From the iPad.");
      expect((await posted.ref.get()).data()!.body).toBe("From the iPad.");

      // The post's own page says the same.
      await page.goto(`/Maiin/space/${SPACE}/post/${posted.id}`);
      await expect(page.getByRole("article")).toContainText("· Edited");
    } finally {
      for (const post of await mine()) await db.recursiveDelete(post.ref);
      await db.doc(`spaces/${SPACE}/members/${user.uid}`).delete();
      await db.recursiveDelete(db.doc(`users/${user.uid}`));
      await auth.deleteUser(user.uid);
    }
  });
});

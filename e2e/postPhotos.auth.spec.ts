/**
 * A photo on a followers-only post, from the author's phone to a
 * follower's, with the server's own handlers answering
 * (functions/lib/photoUpload.js and activityMedia.js).
 *
 * Held here: the photo is checked and kept with no link to it, the follower
 * sees it, a refused photo is kept nowhere and the sheet says why, and once
 * the follower is removed the photo stops coming, on the device that had
 * just shown it too. No page ever asks Storage for the file.
 */
import { expect, test, type Page } from "@playwright/test";
import { signInAsTestUser, TEST_USER } from "./helpers/auth";
import { emulatorActive } from "./helpers/emulator";
import { servePhotosInMemory } from "./helpers/photoServer";
import { emulatorAdmin, routeRealCallables } from "./helpers/realCallables";

test.use({ viewport: { width: 393, height: 852 }, timezoneId: "UTC" });

/** A small photo, drawn by the browser so it is a real JPEG. */
async function aPhoto(page: Page): Promise<Buffer> {
  const dataUrl = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 800;
    canvas.height = 600;
    const ink = canvas.getContext("2d")!;
    const sky = ink.createLinearGradient(0, 0, 0, 600);
    sky.addColorStop(0, "#f7b267");
    sky.addColorStop(1, "#4d7ea8");
    ink.fillStyle = sky;
    ink.fillRect(0, 0, 800, 600);
    return canvas.toDataURL("image/jpeg", 0.9);
  });
  return Buffer.from(dataUrl.split(",")[1], "base64");
}

test.describe("a photo on a post", () => {
  test.setTimeout(120_000);
  test.skip(!emulatorActive, "Requires local Firebase emulators.");

  test("reaches a follower through the server, and stops when they are removed", async ({
    browser,
  }, testInfo) => {
    const { auth, db } = emulatorAdmin();
    const photos = servePhotosInMemory();
    const stamp = Date.now();
    const seed = await auth.getUserByEmail(TEST_USER.email);
    const profile = (await db.doc(`users/${seed.uid}`).get()).data();
    const people = await Promise.all(
      ["author", "follower"].map(async (role) => {
        const email = `photo-${role}-${stamp}@tropos.test`;
        const { uid } = await auth.createUser({
          email,
          password: TEST_USER.password,
          emailVerified: true,
        });
        await db.doc(`users/${uid}`).set({ ...profile, uid });
        await db
          .doc(`users/${uid}/public/profile`)
          .set({ uid, displayName: role === "author" ? "Sam Lee" : "Jo Park" });
        return { uid, email };
      })
    );
    const [author, follower] = people;
    const post = db.doc(`activities/photo-post-${stamp}`);
    const follows = db.doc(`followers/${author.uid}/users/${follower.uid}`);
    await post.set({
      authorId: author.uid,
      authorName: "Sam Lee",
      type: "workout",
      workoutName: "Push day",
      totalVolume: 4200,
      duration: 3000,
      visibility: "followers",
      createdAt: new Date(),
    });
    await follows.set({ createdAt: new Date() });

    /** Any address of Storage's a page asked for. */
    const asked: string[] = [];
    const open = async ({ email }: { email: string }) => {
      const context = await browser.newContext({
        viewport: { width: 393, height: 852 },
        timezoneId: "UTC",
        reducedMotion: "reduce",
      });
      const page = await context.newPage();
      page.on("request", (request) => {
        if (request.url().includes("firebasestorage.googleapis.com"))
          asked.push(request.url());
      });
      await routeRealCallables(page, ["uploadPhoto", "readActivityMedia"]);
      await signInAsTestUser(page, { email, password: TEST_USER.password });
      await page.goto(`/Maiin/activity/${post.id}`);
      return page;
    };
    const card = (page: Page) => page.locator("[data-post-photos]");
    const drawn = (page: Page) =>
      card(page)
        .locator("img")
        .evaluateAll((images) =>
          (images as HTMLImageElement[]).map(
            (image) => image.src.startsWith("blob:") && image.naturalWidth > 0
          )
        );

    try {
      const sam = await open(author);
      await sam.getByRole("button", { name: "Add photos" }).click();
      const input = sam.getByTestId("post-photos-input");
      const file = {
        name: "photo.jpg",
        mimeType: "image/jpeg",
        buffer: await aPhoto(sam),
      };

      // Refused: said, and kept nowhere.
      photos.verdict = "VERY_LIKELY";
      await input.setInputFiles(file);
      await expect(sam.getByText(/Photos with nudity/)).toBeVisible();
      expect(photos.files.size).toBe(0);

      photos.verdict = "UNLIKELY";
      await input.setInputFiles(file);
      await expect(sam.getByText("Added 1 photo.")).toBeVisible();
      await sam.getByRole("button", { name: "Done" }).click();
      await expect.poll(() => drawn(sam)).toEqual([true]);

      // One file, no token on it or on what the post names.
      const [[path, stored]] = [...photos.files];
      expect(path).toContain(`post-photos/${author.uid}/${post.id}/`);
      expect(stored.custom).toBeUndefined();
      const [named] = (await post.get()).data()!.photos;
      expect(named.url).not.toContain("?");

      const jo = await open(follower);
      await expect.poll(() => drawn(jo)).toEqual([true]);
      await jo.screenshot({
        animations: "disabled",
        path: testInfo.outputPath("follower.png"),
      });
      await card(jo).getByRole("button").click();
      const viewer = jo.getByRole("dialog", { name: /^Photos from/ });
      await expect(viewer.locator("img")).toBeVisible();
      await jo.screenshot({
        animations: "disabled",
        path: testInfo.outputPath("viewer.png"),
      });
      await viewer.getByRole("button", { name: "Close photos" }).click();

      // Removed, the post still on the phone: its photo is asked for again
      // the next time it is shown, and refused.
      await follows.delete();
      await jo.goto(`/Maiin/activity/${post.id}`);
      await expect
        .poll(async () => (await card(jo).locator("img").count()) === 0)
        .toBe(true);
      expect(asked).toEqual([]);
    } finally {
      photos.restore();
      await db.recursiveDelete(post);
      await follows.delete();
      for (const { uid } of people) {
        await db.recursiveDelete(db.doc(`users/${uid}`));
        await auth.deleteUser(uid);
      }
    }
  });
});

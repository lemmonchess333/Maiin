/**
 * What a moderator's decision does past the moderation page, with the real
 * rules and the server's own handlers answering.
 *
 * A Space post reported for child safety is taken down: its photo is locked,
 * its link opens nothing, the page keeps its words and shows no picture, and
 * the person who posted it is not told. An ordinary comment is hidden and
 * put back: the person who wrote it is told each time, in one row, and
 * whoever reported it hears once.
 */
import { expect, test, type Browser, type Page } from "@playwright/test";
import { FieldValue } from "firebase-admin/firestore";
import { createRequire } from "node:module";
import { signInAsTestUser, TEST_USER } from "./helpers/auth";
import { emulatorActive } from "./helpers/emulator";
import { servePhotosInMemory, type PhotoServer } from "./helpers/photoServer";
import { emulatorAdmin, routeRealCallables } from "./helpers/realCallables";

const require = createRequire(import.meta.url);
const { fileReport } = require("../functions/lib/reportFiling.js");
const {
  normalizeCreateReportInput,
} = require("../functions/lib/reportTargets.js");

test.use({ viewport: { width: 393, height: 852 }, timezoneId: "UTC" });

const BUCKET = "adaptive-fitness-af8bb.firebasestorage.app";
const STORAGE = "https://firebasestorage.googleapis.com/v0/b";
const POST_WORDS = "Finish line on Sunday";
const COMMENT_WORDS = "Nice try, slowcoach";
/** One grey pixel. */
const JPEG = Buffer.from(
  "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAA//EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AN//Z",
  "base64"
);

/** Storage, as it answers a download link: the file for its own token. */
async function serveLinks(page: Page, { files }: PhotoServer) {
  await page.route(`${STORAGE}/**`, (route) => {
    const url = new URL(route.request().url());
    const file = files.get(decodeURIComponent(url.pathname.split("/o/")[1]));
    const token = file?.custom?.firebaseStorageDownloadTokens;
    return token && token === url.searchParams.get("token")
      ? route.fulfill({ contentType: "image/jpeg", body: file.bytes })
      : route.fulfill({ status: 403 });
  });
}

async function open(browser: Browser, email: string, photos: PhotoServer) {
  const context = await browser.newContext({
    viewport: { width: 393, height: 852 },
    timezoneId: "UTC",
    reducedMotion: "reduce",
  });
  const page = await context.newPage();
  await routeRealCallables(page, [
    "listPendingReports",
    "listHiddenContent",
    "listRestrictedUsers",
    "resolveReport",
    "decideHiddenContent",
  ]);
  await serveLinks(page, photos);
  await signInAsTestUser(page, { email, password: TEST_USER.password });
  return page;
}

/** Opens the page's notifications; its rows, newest first. */
async function tray(page: Page) {
  await page.goto("/Maiin/social");
  await page.getByRole("button", { name: /^Notifications/ }).click();
  return page
    .getByRole("dialog", { name: "Notifications" })
    .getByRole("listitem");
}

test.describe("a moderator's decision", () => {
  test.setTimeout(150_000);
  test.skip(!emulatorActive, "Requires local Firebase emulators.");

  test("locks what is reported for child safety, and tells people about the rest", async ({
    browser,
  }) => {
    const { auth, db } = emulatorAdmin();
    const photos = servePhotosInMemory();
    const stamp = Date.now();
    const seed = await auth.getUserByEmail(TEST_USER.email);
    const profile = (await db.doc(`users/${seed.uid}`).get()).data();
    const names = { writer: "Sam Lee", reporter: "Jo Park", mod: "Mo Shah" };
    const [writer, reporter, mod] = await Promise.all(
      Object.entries(names).map(async ([role, displayName]) => {
        const email = `decision-${role}-${stamp}@tropos.test`;
        const { uid } = await auth.createUser({
          email,
          password: TEST_USER.password,
          emailVerified: true,
        });
        await db.doc(`users/${uid}`).set({ ...profile, uid, displayName });
        await db.doc(`users/${uid}/public/profile`).set({ uid, displayName });
        return { uid, email };
      })
    );
    await db.doc(`users/${mod.uid}/_engine/moderator`).set({
      role: "moderator",
      addedBy: "owner",
      addedAt: new Date(),
    });

    const file = `space-photos/${writer.uid}/finish.jpg`;
    photos.files.set(file, {
      bytes: JPEG,
      custom: { firebaseStorageDownloadTokens: "t0ken" },
    });
    const link = `${STORAGE}/${BUCKET}/o/${encodeURIComponent(file)}?alt=media&token=t0ken`;
    const post = db.doc(`spaces/runners/posts/decision-${stamp}`);
    await post.set({
      authorId: writer.uid,
      authorName: names.writer,
      title: POST_WORDS,
      body: "",
      photoUrl: link,
      likeCount: 0,
      commentCount: 0,
      createdAt: new Date(),
    });
    const session = db.doc(`activities/decision-${stamp}`);
    await session.set({
      authorId: reporter.uid,
      authorName: names.reporter,
      type: "workout",
      workoutName: "Push day",
      visibility: "public",
      commentCount: 1,
      createdAt: new Date(),
    });
    const comment = db.doc(`comments/${session.id}/items/c1`);
    await comment.set({
      authorId: writer.uid,
      authorName: names.writer,
      text: COMMENT_WORDS,
      createdAt: new Date(),
    });
    const report = async (input: Record<string, unknown>) =>
      (
        await fileReport({
          firestore: db,
          uid: reporter.uid,
          input: normalizeCreateReportInput({
            hideFromFeed: false,
            blockAuthor: false,
            ...input,
          }),
          serverTimestamp: FieldValue.serverTimestamp,
        })
      ).reportId as string;
    const reports = [
      await report({
        targetType: "space_post",
        targetId: `runners:${post.id}`,
        category: "inappropriate",
        subReason: "Child safety",
      }),
      await report({
        targetType: "comment",
        targetId: `${session.id}:c1`,
        category: "harassment",
        subReason: "Targeted insults or threats",
      }),
    ];

    try {
      const page = await open(browser, mod.email, photos);
      await page.goto("/Maiin/admin/moderation");
      const card = (words: string) =>
        page.getByRole("listitem").filter({ hasText: words });
      const opens = (url: string) =>
        page.evaluate((src) => fetch(src).then((r) => r.status), url);

      const urgent = card(POST_WORDS);
      await expect(urgent).toContainText("Don’t download or share it.");
      await expect(urgent).toContainText("They are not told if you act.");
      expect(await opens(link)).toBe(200);
      await urgent.getByRole("button", { name: "Hide content" }).click();
      const locked = page.getByRole("region", {
        name: "Locked for child safety",
      });
      await expect(locked).toContainText(POST_WORDS);
      await expect(locked).toContainText("Its picture is locked");
      await expect(locked.getByRole("img")).toHaveCount(0);
      await expect(
        locked.getByRole("button", { name: "Put back" })
      ).toHaveCount(0);
      expect(await opens(link)).toBe(403);
      expect(
        [...photos.files.keys()].filter((path) => path.endsWith(".jpg"))
      ).toEqual([`kept-reports/${reports[0]}/${file}`]);
      expect((await post.get()).exists).toBe(false);

      const ordinary = card(COMMENT_WORDS);
      await expect(ordinary).toContainText("They are told if you act");
      await ordinary.getByRole("button", { name: "Hide content" }).click();
      const hidden = page.getByRole("region", {
        name: "Hidden in the last 30 days",
      });
      await expect(hidden).toContainText(COMMENT_WORDS);

      const sam = await open(browser, writer.email, photos);
      await expect(await tray(sam)).toContainText([
        `We took down your comment “${COMMENT_WORDS}”. It broke our rules on harassment.`,
      ]);
      const jo = await open(browser, reporter.email, photos);
      const heard = [
        "Thanks for reporting a comment. We looked at it and took it down.",
        "Thanks for reporting a post. We looked at it and acted on it.",
      ];
      await expect(await tray(jo)).toContainText(heard);

      await hidden.getByRole("button", { name: "Put back" }).click();
      const question = page.getByRole("alertdialog");
      await expect(question).toContainText("Its writer is told");
      await question.getByRole("button", { name: "Put back" }).click();
      await expect(hidden).toContainText("Nothing is hidden.");
      expect((await comment.get()).get("text")).toBe(COMMENT_WORDS);
      await expect(await tray(sam)).toContainText([
        `We looked again, and your comment “${COMMENT_WORDS}” is back up.`,
      ]);
      await expect(await tray(jo)).toContainText(heard);
    } finally {
      await Promise.all(browser.contexts().map((context) => context.close()));
      photos.restore();
      await Promise.all([
        post.delete(),
        session.delete(),
        comment.delete(),
        ...reports.flatMap((id) => [
          db.doc(`reports/${id}`).delete(),
          db.doc(`reportAuthority/${id}`).delete(),
        ]),
        ...[writer, reporter, mod].flatMap(({ uid }) => [
          db.recursiveDelete(db.doc(`users/${uid}`)),
          db.recursiveDelete(db.doc(`notifications/${uid}`)),
          auth.deleteUser(uid),
        ]),
      ]);
    }
  });
});

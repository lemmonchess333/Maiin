/**
 * docs/ops/take-down-an-image.md is followed once in a while, by someone
 * with 48 hours and no developer. A folder, field or button it gets wrong
 * leaves the picture up while the page says it is gone, so each is held to
 * the code here, and so is which button to use on a feed post.
 */
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { publicPostUrl } from "@/lib/publicLinks";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const read = (path: string) =>
  readFileSync(resolve(root, path), "utf8").replace(/\s+/g, " ");
const requireModule = createRequire(import.meta.url);

const page = read("docs/ops/take-down-an-image.md");
const serverIndex = read("functions/index.js");
const terms = read("src/pages/TermsOfService.tsx");
const support = read("src/pages/Support.tsx");
const moderation = read("src/pages/AdminModeration.tsx");

const { CHILD_SAFETY, INTIMATE_IMAGE, queueContentHide } = requireModule(
  "../../../functions/lib/reportTargets.js"
) as {
  CHILD_SAFETY: string;
  INTIMATE_IMAGE: string;
  queueContentHide: (args: Record<string, unknown>) => string;
};
const { postPhotoPrefix } = requireModule(
  "../../../functions/lib/postPhotos.js"
) as { postPhotoPrefix: (uid: string, id: string) => string };

/** What Hide content does to a reported item, by the real rule. */
const hide = (targetType: string) => {
  const transaction = { update: vi.fn(), delete: vi.fn() };
  const done = queueContentHide({
    transaction,
    target: { targetType, targetRef: {}, stored: {} },
    adminUid: "admin",
    serverTimestamp: () => "now",
    increment: (n: number) => n,
    deleteField: () => "gone",
  });
  return { done, deleted: transaction.delete.mock.calls.length === 1 };
};

describe("the page on taking an image down", () => {
  it("promises what the Terms and Support promise", () => {
    expect(page).toContain("**48 hours from their first message**");
    expect(terms).toContain("no later than 48 hours after the report");
    expect(support).toMatch(/no later than 48 hours after\s+your report/);
    // The one case where taking it down first is wrong comes before any step.
    expect(page.indexOf("may be under 18, stop here")).toBeGreaterThan(-1);
    expect(page.indexOf("may be under 18, stop here")).toBeLessThan(
      page.indexOf("## 1.")
    );
  });

  it("names every folder of pictures other people can see", () => {
    const folders = [
      ...read("storage.rules").matchAll(/match \/([\w-]+)\/\{uid\}/g),
    ].map((match) => match[1]);
    // One is its owner's alone; the other holds maps the app draws.
    const seen = folders.filter(
      (name) => !["progress-photos", "route-maps"].includes(name)
    );
    expect(seen.length).toBeGreaterThan(2);
    for (const name of seen) expect(page, name).toContain(`\`${name}/UID/\``);
    // "A folder inside the first is named after its post."
    expect(postPhotoPrefix("UID", "ID")).toBe("post-photos/UID/ID/");
  });

  it("deletes a feed post's document, because Hide content keeps its photos", () => {
    expect(hide("activity")).toEqual({
      done: "flagged-private",
      deleted: false,
    });
    expect(page).toContain(
      "Use this and not Hide content, which hides the post, closes the links to its photos and maps, and keeps the files."
    );
    const trigger = serverIndex
      .split("exports.onActivityDeleted =")[1]
      .split("exports.")[0];
    expect(trigger).toContain(
      '.document("activities/{activityId}") .onDelete('
    );
    expect(trigger).toContain("removeActivityFromFeeds(");
    expect(trigger).toContain("deletePostPhotoFiles(");
  });

  it("deletes a Space post's document, or hides it under the reason whose photo goes at once", () => {
    expect(hide("space_post")).toEqual({ done: "deleted", deleted: true });
    expect(page).toMatch(
      /\*\*In a Space post:\*\* [^*]*\*\*Delete document\*\*/
    );
    const { PUT_BACK_DAYS, hiddenByModerator } = requireModule(
      "../../../functions/lib/moderationHold.js"
    ) as {
      PUT_BACK_DAYS: number;
      hiddenByModerator: (args: Record<string, unknown>) => {
        takenDown: { photoDeleted?: boolean };
      };
    };
    const deletesPhoto = (subReason: string, keep = false) =>
      hiddenByModerator({
        target: { targetType: "space_post", targetUid: "UID", stored: {} },
        record: {},
        report: { subReason },
        adminUid: "admin",
        now: 0,
        keep,
      }).takenDown.photoDeleted === true;
    expect(deletesPhoto(INTIMATE_IMAGE)).toBe(true);
    expect(page).toContain(
      `only on a report whose reason is "${INTIMATE_IMAGE}"`
    );
    expect(deletesPhoto(CHILD_SAFETY, true)).toBe(false);
    expect(page).toContain(
      `Under "${CHILD_SAFETY}" it locks the photo instead`
    );
    expect(page).toContain(`keeps the file for ${PUT_BACK_DAYS} days`);
    const trigger = serverIndex
      .split("exports.onSpacePostWritten =")[1]
      .split("exports.")[0];
    expect(trigger).toContain('.document("spaces/{spaceId}/posts/{postId}")');
    expect(trigger).toContain("deleteOrphanedPhoto(");
  });

  it("takes a profile photo down with Remove photo and name, for Hide content cannot", () => {
    expect(() => hide("user")).toThrow("not a hideable target");
    expect(page).toMatch(
      /\*\*As a profile photo:\*\* [^*]*\*\*Remove photo and name\*\*/
    );
    const removal = read("functions/lib/profileRemoval.js");
    expect(removal).toContain("deleteFiles({ prefix: `profile-photos/${uid}/`");
    expect(removal).toContain("resyncAuthorIdentity({");
    expect(moderation).toContain("Remove again to finish");
    const days = /RECENT_DAYS = (\d+)/.exec(
      read("functions/lib/identityResync.js")
    )?.[1];
    expect(page).toContain(`of the last ${days} days`);
  });

  it("uses the addresses and buttons that are there", () => {
    expect(page).toContain(`\`${publicPostUrl("ID")}\``);
    const app = read("src/App.tsx");
    expect(app).toContain('path="/activity/:activityId"');
    expect(app).toContain('path="/space/:spaceId/post/:postId"');
    for (const button of [
      "Hide content",
      "Remove photo and name",
      "Restrict user",
    ]) {
      expect(page).toContain(`**${button}**`);
      expect(moderation).toContain(button);
    }
    expect(read("src/pages/UserProfile.tsx")).toContain("> Report user <");
  });

  it("is where the README and the undo page send people", () => {
    expect(read("README.md")).toContain("(docs/ops/take-down-an-image.md)");
    expect(read("docs/ops/undo-a-release.md")).toContain(
      "(take-down-an-image.md)"
    );
    expect(existsSync(resolve(root, "docs/ops/take-down-an-image.md"))).toBe(
      true
    );
  });
});

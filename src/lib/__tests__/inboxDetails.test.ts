/**
 * What a row of the inbox is about, read from the post itself: the
 * notification carries neither the session's name nor the comment's words,
 * and what has been deleted is simply not there.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {} }));

import { notificationTarget } from "../notificationTarget";
import type { NotificationItem } from "@/hooks/useNotifications";
import {
  deferReads,
  failNextFirestore,
  releaseAllReads,
  resetFirestore,
  resumeReads,
  seedFirestore,
} from "@/test/firestoreHarness";
import {
  forgetInboxDetails,
  hasInboxDetail,
  inboxDetail,
  inboxPhoto,
} from "../inboxDetails";

const TOLD = new Date(2026, 11, 20, 18, 0, 5);
const item = (more: Partial<NotificationItem> = {}): NotificationItem => ({
  id: "n1",
  type: "comment",
  fromUserId: "alex",
  activityId: "p1",
  createdAt: TOLD,
  ...more,
});
/** A comment written this long before the notice of it. */
const comment = (text: string, authorId = "alex", ms = 300) => ({
  text,
  authorId,
  createdAt: new Date(TOLD.getTime() - ms),
});
const RUN = {
  "activities/p1": {
    authorId: "me",
    type: "run",
    activityTitle: "Evening run",
  },
};

beforeEach(() => {
  resetFirestore();
  forgetInboxDetails();
});
afterEach(() => {
  resumeReads();
  releaseAllReads();
  vi.useRealTimers();
});

describe("inboxDetail", () => {
  it("resolves the exact comment and does not substitute a more recent one after deletion", async () => {
    const notice = item({ commentId: "target" });
    seedFirestore({
      ...RUN,
      "comments/p1/items/target": comment("Older", "alex", 90000),
      "comments/p1/items/newer": comment("Newer"),
    });
    expect(notificationTarget(notice)?.to).toBe(
      "/activity/p1?comments=1&comment=target"
    );
    expect((await inboxDetail("me", notice)).comment).toBe("Older");
    resetFirestore();
    seedFirestore({ ...RUN, "comments/p1/items/newer": comment("Newer") });
    expect((await inboxDetail("me", notice)).comment).toBeUndefined();
  });
  it("names the run or the workout someone gave props for", async () => {
    seedFirestore({
      ...RUN,
      "activities/p2": { type: "workout", workoutName: "Push day" },
    });
    expect(await inboxDetail("me", item({ type: "kudos" }))).toMatchObject({
      sport: "run",
      title: "Evening run",
    });
    expect(
      await inboxDetail("me", item({ type: "kudos", activityId: "p2" }))
    ).toMatchObject({ sport: "lift", title: "Push day" });
  });

  it("names the reader's own session that stayed private to them", async () => {
    seedFirestore(RUN);
    const kept = item({ type: "post_kept_private", fromUserId: "" });
    expect(hasInboxDetail(kept)).toBe(true);
    expect(await inboxDetail("me", kept)).toEqual({
      sport: "run",
      title: "Evening run",
      comment: undefined,
    });
  });

  it("gives the comment the notice was sent for, and no other", async () => {
    seedFirestore({
      ...RUN,
      "comments/p1/items/before": comment("First!", "alex", 3_600_000),
      "comments/p1/items/theirs": comment("How did\n those hills feel?"),
      "comments/p1/items/other": comment("Not Alex", "sam", 100),
      "comments/p1/items/after": comment("Again", "alex", -900_000),
    });
    expect((await inboxDetail("me", item())).comment).toBe(
      "How did those hills feel?"
    );
  });

  it("does not hold old comment text across visits or guess between two possible replies", async () => {
    seedFirestore({ ...RUN, "comments/p1/items/c1": comment("First") });
    expect((await inboxDetail("me", item())).comment).toBe("First");
    seedFirestore({
      ...RUN,
      "comments/p1/items/c1": comment("First"),
      "comments/p1/items/c2": comment("Next"),
    });
    expect((await inboxDetail("me", item())).comment).toBeUndefined();
    resetFirestore();
    seedFirestore(RUN);
    expect((await inboxDetail("me", item())).comment).toBeUndefined();
  });

  it("reads the exact space comment when available and removes its preview after deletion", async () => {
    const notice = item({
      type: "space_post_comment",
      spaceId: "london-marathon",
      postId: "s1",
      commentId: "c1",
    });
    seedFirestore({
      "spaces/london-marathon/posts/s1/comments/c1": comment(
        "First",
        "alex",
        90000
      ),
      "spaces/london-marathon/posts/s1/comments/c2": comment("New"),
    });
    expect((await inboxDetail("me", notice)).comment).toBe("First");
    resetFirestore();
    seedFirestore({
      "spaces/london-marathon/posts/s1/comments/c2": comment("New"),
    });
    expect((await inboxDetail("me", notice)).comment).toBeUndefined();
  });

  it("a deleted comment is not there, nor is another in its place", async () => {
    seedFirestore({
      ...RUN,
      "comments/p1/items/before": comment("First!", "alex", 3_600_000),
    });
    expect(await inboxDetail("me", item())).toEqual({
      sport: "run",
      title: "Evening run",
      comment: undefined,
    });
  });

  it("a post that has gone, or cannot be read, leaves nothing to say", async () => {
    expect((await inboxDetail("me", item({ type: "kudos" }))).title).toBe(
      undefined
    );
    forgetInboxDetails();
    seedFirestore(RUN);
    failNextFirestore("getDoc", {
      path: "activities/p1",
      code: "permission-denied",
    });
    const refused = await inboxDetail("me", item({ type: "kudos" }));
    expect(refused.title).toBeUndefined();
    // A refusal is not kept: the next opening asks again.
    expect((await inboxDetail("me", item({ type: "kudos" }))).title).toBe(
      "Evening run"
    );
  });

  it("cuts a very long comment, which a reader would hear whole", async () => {
    seedFirestore({ "comments/p1/items/c": comment("word ".repeat(100)) });
    const { comment: said } = await inboxDetail("me", item());
    expect(said).toMatch(/word…$/);
    expect(said!.length).toBeLessThanOrEqual(141);
  });

  it("reads a Space post's comment there, and names the Space for props", async () => {
    seedFirestore({
      "spaces/london-marathon/posts/s1/comments/c": comment("Same here!"),
    });
    const post = { spaceId: "london-marathon", postId: "s1" };
    expect(
      await inboxDetail("me", item({ type: "space_post_comment", ...post }))
    ).toEqual({ title: "London Marathon", comment: "Same here!" });
    expect(
      await inboxDetail("me", item({ type: "space_post_like", ...post }))
    ).toEqual({ title: "London Marathon" });
  });

  it("does not hold a row's place for a read that never answers", async () => {
    vi.useFakeTimers();
    seedFirestore(RUN);
    deferReads();
    const read = inboxDetail("me", item({ type: "kudos" }));
    await vi.advanceTimersByTimeAsync(5_100);
    expect((await read).title).toBeUndefined();
  });

  it("asks once for a post many people gave props for", async () => {
    seedFirestore(RUN);
    await inboxDetail("me", item({ type: "kudos" }));
    // Gone since: what was read a moment ago still answers.
    resetFirestore();
    expect(
      (await inboxDetail("me", item({ id: "n2", type: "kudos" }))).title
    ).toBe("Evening run");
    // Another account on this phone is asked for itself.
    expect(
      (await inboxDetail("you", item({ type: "kudos" }))).title
    ).toBeUndefined();
  });

  it("has nothing to read for the rest", () => {
    expect(hasInboxDetail(item())).toBe(true);
    expect(hasInboxDetail(item({ type: "follow" }))).toBe(false);
    expect(hasInboxDetail(item({ activityId: undefined }))).toBe(false);
  });
});

describe("inboxPhoto", () => {
  it("is the photo on their public profile, or none", async () => {
    seedFirestore({
      "users/alex/public/profile": { photoURL: "https://x/alex.jpg" },
      "users/sam/public/profile": { displayName: "Sam" },
    });
    expect(await inboxPhoto("me", "alex")).toBe("https://x/alex.jpg");
    expect(await inboxPhoto("me", "sam")).toBeUndefined();
    expect(await inboxPhoto("me", "ghost")).toBeUndefined();
  });
});

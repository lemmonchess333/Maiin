/** The Feed's Spaces as drawn: whose post is on which card, the cards'
 *  order, and what is left for "More from your Spaces". */
import { describe, expect, it } from "vitest";
import type { SpacePostDoc } from "../spaceTypes";
import { SPACE_POSTS_SHOWN_MAX, splitSpacePosts } from "../splitSpacePosts";

const post = (spaceId: string, postId: string, authorId = "maya") => ({
  spaceId,
  postId,
  post: { authorId } as SpacePostDoc,
});
const ids = (items: { postId: string }[]) => items.map((i) => i.postId);

describe("splitSpacePosts", () => {
  it("puts each Space's newest on its card and the others after, newest first", () => {
    const { newest, rest } = splitSpacePosts(
      [
        post("lifters", "l2"),
        post("runners", "r2"),
        post("lifters", "l1"),
        post("runners", "r1"),
      ],
      ["runners", "lifters"],
      "me"
    );
    expect(newest.get("lifters")?.postId).toBe("l2");
    expect(newest.get("runners")?.postId).toBe("r2");
    expect(ids(rest)).toEqual(["l1", "r1"]);
  });

  it("orders the cards by what others posted, the quiet ones last in their own order", () => {
    const { order } = splitSpacePosts(
      [post("lifters", "l1"), post("runners", "r1")],
      ["new-to-tropos", "runners", "hybrid-training", "lifters"],
      "me"
    );
    expect(order).toEqual([
      "lifters",
      "runners",
      "new-to-tropos",
      "hybrid-training",
    ]);
  });

  it("the reader's own post goes on its card and leaves the card where it was", () => {
    const { order, newest } = splitSpacePosts(
      [post("runners", "mine", "me"), post("lifters", "l1")],
      ["runners", "lifters"],
      "me"
    );
    expect(newest.get("runners")?.postId).toBe("mine");
    expect(order).toEqual(["lifters", "runners"]);
  });

  it("a busy Space never costs a quiet one its post, and thirty are drawn at most", () => {
    const busy = Array.from({ length: 40 }, (_, i) => post("runners", `r${i}`));
    const { newest, rest } = splitSpacePosts(
      [...busy, post("lifters", "last-year")],
      ["runners", "lifters"],
      "me"
    );
    expect(newest.get("lifters")?.postId).toBe("last-year");
    expect(newest.size + rest.length).toBe(SPACE_POSTS_SHOWN_MAX);
  });
});

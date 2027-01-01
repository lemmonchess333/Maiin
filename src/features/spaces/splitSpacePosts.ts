import type { CommunityFeedItem } from "./useCommunitiesFeed";

/** Tropos heuristic: as many posts as the Feed's Spaces draw at once, the
 *  cards' own included. */
export const SPACE_POSTS_SHOWN_MAX = 30;

/**
 * The Feed's Spaces as they are drawn: each Space's newest post for its
 * card, the cards' order, and the posts left for "More from your Spaces".
 *
 * `posts` are the ones the viewer may see, newest first. The cards follow
 * what other people posted: the viewer's own post does not count, so
 * writing one from a card, or deleting it, leaves that card where it is.
 * Spaces with nothing from anyone else keep the directory's order, last.
 */
export function splitSpacePosts(
  posts: CommunityFeedItem[],
  spaceIds: string[],
  viewerUid: string | null
): {
  order: string[];
  newest: Map<string, CommunityFeedItem>;
  rest: CommunityFeedItem[];
} {
  const newest = new Map<string, CommunityFeedItem>();
  const place = new Map<string, number>();
  posts.forEach((item, i) => {
    if (!newest.has(item.spaceId)) newest.set(item.spaceId, item);
    if (item.post.authorId !== viewerUid && !place.has(item.spaceId))
      place.set(item.spaceId, i);
  });
  const placeOf = (id: string) => place.get(id) ?? posts.length;
  return {
    order: [...spaceIds].sort((a, b) => placeOf(a) - placeOf(b)),
    newest,
    rest: posts
      .filter((item) => newest.get(item.spaceId) !== item)
      .slice(0, SPACE_POSTS_SHOWN_MAX - newest.size),
  };
}

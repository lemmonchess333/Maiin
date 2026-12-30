/**
 * What the moderation page's parts share: how a thing under review is
 * described by the server, what each kind is called, and what a call that
 * failed says.
 */
import type { ReportTargetType } from "@/lib/socialApi";

export interface ReportTarget {
  authorId?: string;
  authorName?: string | null;
  type?: string | null;
  caption?: string | null;
  workoutName?: string | null;
  runName?: string | null;
  text?: string | null;
  uid?: string;
  displayName?: string | null;
  activityId?: string;
  visibility?: string | null;
  flagged?: boolean;
  title?: string | null;
  body?: string | null;
  spaceId?: string;
  postId?: string;
  /** A reported segment's name, and its id for the link to its page. */
  name?: string | null;
  segmentId?: string;
  /** A reported post's photos (Soc15 call 2): the addresses of its own
   *  uploads only, resolved by the server (functions/lib/postPhotos.js, and
   *  for a Space post functions/lib/spacePostPhoto.js). A reported
   *  profile's photo, when it has one. */
  photos?: string[];
}

/** What was reported, for the card header. The target type is a storage
 *  key, not a label. */
export const TARGET_LABEL: Record<ReportTargetType, string> = {
  activity: "Activity",
  comment: "Comment",
  user: "Profile",
  space_post: "Space post",
  space_post_comment: "Space comment",
  segment: "Segment",
};

/** A post's photos the page shows: strings from the server's own list,
 *  which takes only the post's own uploads, at most four. */
export function targetPhotos(target: ReportTarget | null): string[] {
  const photos = target?.photos;
  if (!Array.isArray(photos)) return [];
  return photos
    .filter(
      (url): url is string =>
        typeof url === "string" && url.startsWith("https://")
    )
    .slice(0, 4);
}

/** "1 photo", "3 photos". */
export const photoCount = (n: number) => `${n} ${n === 1 ? "photo" : "photos"}`;

/** Codes that mean no answer came, whose message is a word like
 *  "internal". Firebase gives a phone with no connection the first. */
const NO_ANSWER = /^functions\/(internal|unavailable|deadline-exceeded)$/;

/** What a failed call says: the server's own sentence when it refused. */
export function moderationError(err: unknown, otherwise: string): string {
  const { code, message } = (err ?? {}) as {
    code?: unknown;
    message?: unknown;
  };
  if (NO_ANSWER.test(String(code)))
    return "That didn’t go through. Check your connection and try again.";
  return typeof message === "string" && message ? message : otherwise;
}

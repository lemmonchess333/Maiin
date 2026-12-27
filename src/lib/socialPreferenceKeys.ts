/**
 * SOCIAL-ATTENTION-01 — uid-scoped localStorage keys for Social
 * "attention" preferences (unread-badge last-seen, per-sub-tab
 * new-content pointers).
 *
 * Why this exists: under GLOBAL keys, account B on a shared browser
 * inherited account A's pointers, so B's unread badge could read as
 * "all seen" the instant it signed in. Scoping every key by uid closes
 * that cross-account bleed, mirroring the notification tray fix
 * (NOTIFICATION-TRUST-01) and the offline/share-queue uid-scoping
 * (PR #820).
 */

/** The uid-scoped key family. Value shape is owned by each hook. */
export type SocialPrefFamily =
  | "saved-posts"
  | "unread-last-seen"
  | "feed-following-last-viewed"
  | "feed-explore-last-viewed";

const PREFIX = "tropos-social";

/** The uid-scoped storage key for a given preference family. */
export function socialPreferenceKey(
  uid: string,
  family: SocialPrefFamily
): string {
  return `${PREFIX}:${family}:${uid}`;
}

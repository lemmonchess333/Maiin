/**
 * Social page tab vocabulary (SOCIAL-HOME-01) — its own module so the
 * views can type against it without importing the page (which imports
 * the views: that was a madge-flagged import cycle, type-only but
 * still a cycle in the module graph).
 *
 * ?tab=find is ACCEPTED in URLs (it opens the People overlay) but is
 * not a representable state — SocialTab is only what the tab bar can
 * show.
 */
export type SocialTab = "together" | "feed";
// SOC-P3a adds "communities" — posts from joined Spaces as a source.
export type FeedSubTab = "following" | "explore" | "communities";

/**
 * Social page analytics — thin event-tracking shim.
 *
 * Same pattern as `paywallAnalytics.ts` and `foodAnalytics.ts`.
 * Tropos has no analytics provider wired today, so this module is a
 * no-op-safe wrapper: call sites emit structured events from day
 * one, and when a provider lands, swap the body of `track()` to
 * forward through it without touching the call sites.
 *
 * The closed event set lets dashboards key off known dimensions
 * (tab, subTab, durationMs) once a provider is connected, instead
 * of grepping free-form log strings.
 */

import { emit } from "./analyticsClient";
import type { GoalSpaceType } from "@/features/goalSpace/goalSpaceTypes";

export type SocialEvent =
  | "social_tab_selected"
  | "social_feed_subtab_changed"
  | "social_initial_render_ms"
  /** S4e-P13: Fires when the Find tab renders with the restricted-
   *  user gate visible (search input disabled + restriction banner
   *  shown). One event per Find-tab mount; tracks how often the
   *  gate actually surfaces in production. */
  | "social_restricted_gate_shown"
  /** SOCIAL S1: share-card sheet opened (top of the share funnel). */
  | "share_card_opened"
  /** SOCIAL S1: a share card was exported (shared or downloaded) — the
   *  funnel's conversion event for the >10% share-rate benchmark. */
  | "share_card_exported"
  /** A follow from the feed: a post's Follow link, or the People to
   *  follow row. People search and profiles are not counted
   *  here; this measures whether following from content gets used. */
  | "social_follow"
  /** Together pass: the page's conversions. A challenge joined, a Circle
   *  started or joined, and an invite sent (shared through the system
   *  sheet or copied). Join rate and invite rate are what a change to
   *  the Together page is judged by after release. */
  | "challenge_joined"
  | "circle_created"
  | "circle_joined"
  | "circle_invite_sent";

/* SOCIAL-HOME-01: "together" + "feed" are the live tabs; "find"
   remains as a legacy value so historical events stay queryable
   (the People overlay still reports as "find"). */
export type SocialTab = "together" | "feed" | "find";
export type SocialFeedSubTab = "following" | "explore" | "communities";
export type ShareCardTemplate =
  "run" | "lift" | "hybrid" | "nutrition" | "recap" | "anniversary";
export type ShareCardFormat = "story" | "square";
export type ShareCardBackground = "brand" | "colour" | "transparent" | "photo";

export interface SocialEventMetadata {
  /** social_tab_selected: which top-level tab. */
  tab?: SocialTab;
  /** social_feed_subtab_changed: which feed sub-tab. */
  subTab?: SocialFeedSubTab;
  /** social_initial_render_ms: rounded ms from mount to first
   *  non-loading render (target: <500ms p95 per Soc5 cross-cutting
   *  performance pin). */
  durationMs?: number;
  /** share_card_*: which template / format / background. `exported`
   *  also carries the dispatch outcome. */
  template?: ShareCardTemplate;
  format?: ShareCardFormat;
  background?: ShareCardBackground;
  outcome?: "shared" | "downloaded" | "cancelled" | "failed";
  /** share_card_exported (S2): where the card went — a direct Instagram
   *  Stories handoff, or the generic OS share sheet (incl. download). */
  destination?: "instagram" | "sheet";
  /** social_follow: where in the feed the follow came from. */
  followSource?: "post" | "people_row";
  /** challenge_joined: the challenge's id, whose prefix ("weekly-",
   *  "monthly-") names its kind. */
  challengeId?: string;
  /** circle_created: the Circle's template, never its typed title. */
  circleType?: GoalSpaceType;
  /** circle_invite_sent: how the invite left the app. */
  inviteMethod?: "share" | "copy";
}

export function track(
  event: SocialEvent,
  metadata: SocialEventMetadata = {}
): void {
  emit("social", event, metadata as Record<string, unknown>);
}

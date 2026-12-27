/**
 * Settings page analytics — thin event-tracking shim.
 *
 * Same pattern as the other Page-IA analytics modules
 * (paywallAnalytics, foodAnalytics, socialAnalytics,
 * historyAnalytics, homeAnalytics, programmeAnalytics). Tropos has
 * no analytics provider wired today, so this module is a no-op-safe
 * wrapper: call sites emit structured events from day one, and when
 * a provider lands swap the body of `track()` to forward through it
 * without touching the call sites.
 */

import { emit } from "./analyticsClient";

export type SettingsEvent =
  "settings_section_viewed" | "settings_toggle_changed";

/** Top-level accordion sections on the Settings page. Pinned so
 *  dashboards can key off a closed vocabulary rather than free-form
 *  strings. */
export type SettingsSection =
  | "profile_info"
  | "training"
  | "nutrition"
  | "workout_prefs"
  | "coach_voice"
  | "units_appearance"
  | "privacy"
  | "shoes"
  | "notifications"
  | "health"
  | "subscription"
  | "ai_usage"
  | "data_storage"
  | "account";

/** Toggles / switches a user can flip on Settings. Closed vocab so a
 *  dashboard can map each event to a known control without parsing
 *  free-form keys. */
export type SettingsToggle =
  | "auto_rest_timer"
  /** Whether the coach speaks on a run, and in a workout. */
  | "run_cues"
  | "lift_cues"
  /** How much is felt on this phone: `"off"`, `"key"` or `"all"`. */
  | "haptics"
  /** Sends the share TYPE ("run" | "workout") as `value`, like `theme`
   *  does. Replaces the retired `auto_post_runs` / `auto_post_workouts`
   *  toggles, whose profile fields nothing ever read (#1416 moved
   *  auto-posting to the share composer's saved default). */
  | "share_default_cleared"
  /** The other direction — a default PICKED in Settings rather than in the
   *  post-session sheet. Sends `"{type}:{visibility}"` (e.g.
   *  `"workout:never"`) because the choice is only meaningful paired with
   *  the type it applies to; `share_default_cleared` needs no visibility. */
  | "share_default_set"
  | "weekly_summary_email"
  | "default_visibility"
  | "weight_unit"
  /** Lifting loads (kg ↔ lb, Lift18): its own control, not body weight's,
   *  so it has its own name in the stream. */
  | "lifting_unit"
  /** HEIGHT (cm ↔ ft). It emitted `distance_unit` from the day it was
   *  written, which was harmless only while nothing else could claim that
   *  name. A real run-distance toggle now can, and the two would have been
   *  indistinguishable in one stream — so height says height. */
  | "height_unit"
  /** RUN distance + pace (km ↔ mi). Named `run_` rather than taking the
   *  old `distance_unit` key so a dashboard reading historical events
   *  cannot silently mix the height toggle's rows in with these. */
  | "run_distance_unit"
  | "theme"
  | "hide_weight_number"
  | "meal_reminders"
  | "workout_reminders"
  | "streak_reminder"
  | "review_reminder"
  | "ai_analysis_enabled"
  | "hide_shared_route_ends"
  | "show_streak_on_profile"
  | "approve_followers"
  | "push_notifications"
  | "push_streak"
  | "push_recap"
  | "push_badge"
  | "push_challenges"
  | "push_challengeReminders"
  /** One of the activity notification switches (S3). Sends
   *  `"{category}:{on|off}"` (e.g. `"follows:on"`), like
   *  `share_default_set` pairs its value with the type it applies to. */
  | "activity_notification"
  /** Use Watch for runs (connected training): `"on"`, `"off"`, or
   *  `"on:failed"` when the paired Watch could not be switched on, so the
   *  stream counts connection attempts as well as connections. */
  | "watch_runs"
  /** Add runs from Apple Health (Run31): `"on"`, `"off"`, or `"on:failed"`
   *  when Health could not be read, as `watch_runs` counts attempts. */
  | "health_runs"
  /** The Live Activities switch (Wid2 call 6): `"on"` or `"off"`. */
  | "live_activities"
  /** One of the two email switches (App1 Q55). Sends `"{kind}:{on|off}"`
   *  (e.g. `"weeklyReview:on"`), like `activity_notification`. */
  | "email";

export interface SettingsEventMetadata {
  /** settings_section_viewed: which accordion section the user
   *  expanded (counts as "viewed" — the body content only renders
   *  on expand, so a closed accordion isn't really viewed). */
  section?: SettingsSection;
  /** settings_toggle_changed: which control the user flipped. */
  toggle?: SettingsToggle;
  /** settings_toggle_changed: the new value (boolean toggles flip
   *  on/off; enum toggles like theme send the picked variant as
   *  a string). */
  value?: boolean | string;
}

export function track(
  event: SettingsEvent,
  metadata: SettingsEventMetadata = {}
): void {
  emit("settings", event, metadata as Record<string, unknown>);
}

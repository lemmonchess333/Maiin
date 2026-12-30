/**
 * Which activity notifications a person gets: the switches under Settings →
 * Notifications → Activity (S3).
 *
 * S3 locked one switch per kind, calm by default: props and comments on,
 * new followers off, and no prompt nudging anyone to turn more on. Crews,
 * which S3 also named, were retired before this was built; their place went
 * to Circles and Spaces, both on by default, as every notification was
 * before the switches existed. Follow requests (Polish2) are on by default:
 * an account approves each follower unless it turns that off, and a
 * request nobody hears about just waits. The same switch carries the
 * answer to a request the person made: one switch for the request, both
 * ways. Invites (Soc15) are on by default: someone joining from your link
 * or code is what sharing it asked for. Leagues (Soc15 call 3) are on by
 * default: one line on a Monday to say how the week went, for someone who
 * joined a league, and nothing in the week.
 *
 * `createNotification` (socialFanout.js) reads `users/{uid}.
 * notificationPreferences` and writes nothing for a kind that is off: a
 * switch that only hid the row would still let the row arrive. The same
 * switch decides the push (App1 Q18, socialPush.js): comments, follow
 * requests, invites, league results and a meet-up's reminder (Run27 call
 * 10) push as their row is written, and props come together once a day;
 * the other kinds stay in the tray.
 *
 * The client keeps a copy of the switches and their defaults in
 * src/lib/notificationPreferences.ts so Settings shows what this file will
 * do; notificationPreferences.cross.test.ts pins the two equal, and pins
 * the value gate in firestore.rules to the same keys.
 */

/** The stored keys, in the order Settings lists them. `kudos` is the name
 *  of the notification type; the app calls the action props. */
const NOTIFICATION_CATEGORIES = Object.freeze([
  "kudos",
  "comments",
  "follows",
  "followRequests",
  "circles",
  "spaces",
  "invites",
  "leagues",
]);

/** What a switch is when the person has never touched it. */
const NOTIFICATION_DEFAULTS = Object.freeze({
  kudos: true,
  comments: true,
  follows: false,
  followRequests: true,
  circles: true,
  spaces: true,
  invites: true,
  leagues: true,
});

/**
 * Every notification type, and the switch that controls it. `null` means no
 * switch: the type is always sent. Total over VALID_NOTIFICATION_TYPES (a
 * test holds it there), so a new type has to be given a switch, or null on
 * purpose, here.
 *
 * `challenge_milestone` has no sender today. When one is built, decide its
 * switch then; until then it would arrive unconditionally, like a type with
 * no switch.
 */
const CATEGORY_BY_TYPE = Object.freeze({
  kudos: "kudos",
  comment: "comments",
  follow: "follows",
  follow_request: "followRequests",
  follow_accepted: "followRequests",
  challenge_milestone: null,
  circle_focus_backed: "circles",
  circle_milestone: "circles",
  circle_needs_support: "circles",
  circle_joined: "circles",
  circle_routine_shared: "circles",
  // Run26 call 4: a meet-up planned in your Circle, or one you were in for
  // called off. News from a Circle, so the Circles switch carries it.
  circle_meetup: "circles",
  circle_meetup_cancelled: "circles",
  // Run27 call 10: a meet-up you're in starts in about 24 hours. The same
  // switch, so turning Circles off stops it and its push.
  circle_meetup_reminder: "circles",
  // A Circle passed to you when its owner left. News from a Circle, so the
  // Circles switch carries it; it stays in the tray and does not push.
  circle_handed_on: "circles",
  space_post_like: "spaces",
  space_post_comment: "spaces",
  invite_joined: "invites",
  league_result: "leagues",
  // What became of the person's own post: they are always told.
  post_kept_private: null,
  // What a moderator did about something of theirs: they are always told.
  moderation_decision: null,
  // The answer to a report they made: one quiet row, and no push.
  report_outcome: null,
});

/** The switch for a notification type, or null when it has none. */
function categoryFor(type) {
  return Object.prototype.hasOwnProperty.call(CATEGORY_BY_TYPE, type)
    ? CATEGORY_BY_TYPE[type]
    : null;
}

/**
 * Whether a notification of `type` should be written for someone whose
 * stored preferences are `prefs` (the profile field, which may be absent,
 * null or malformed). A stored boolean decides; anything else falls back to
 * the default, so a bad value can never silence a kind for good.
 */
function wantsNotification(prefs, type) {
  const category = categoryFor(type);
  if (category === null) return true;
  const stored =
    prefs && typeof prefs === "object" && !Array.isArray(prefs)
      ? prefs[category]
      : undefined;
  return typeof stored === "boolean" ? stored : NOTIFICATION_DEFAULTS[category];
}

module.exports = {
  NOTIFICATION_CATEGORIES,
  NOTIFICATION_DEFAULTS,
  CATEGORY_BY_TYPE,
  categoryFor,
  wantsNotification,
};

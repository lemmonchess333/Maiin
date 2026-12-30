// The app's addresses, as the seeded fixture account can open them.
// Every `path=` in src/App.tsx should have one here, with an id the seed
// chain makes (seed:rich's "rich-*" documents, the starter Spaces).
const fs = require("fs");
const { uidFile, daysAhead } = require("./common.cjs");

const at = (path) => "/Maiin/" + path;
const uid = fs.existsSync(uidFile)
  ? fs.readFileSync(uidFile, "utf8").trim()
  : "";
const day = new Date(Date.now() + daysAhead * 86400000);
const dayKey = [day.getFullYear(), day.getMonth() + 1, day.getDate()]
  .map((n) => String(n).padStart(2, "0"))
  .join("-");

const signedIn = [
  "",
  "food",
  "history",
  "history?view=lifting",
  "history?view=running",
  "history?view=body",
  "history?view=food",
  "history/sessions",
  "history/exercise/Bench%20Press",
  "program",
  "program?tab=run",
  "program/plan",
  "program/lift/0",
  `program/run/${dayKey}`,
  "empty-workout",
  "routine/rich-routine-push",
  "workout/rich-w10",
  "run/rich-r0",
  "circuit",
  "review",
  "social",
  "social?tab=together",
  "social?tab=feed",
  "space/hybrid-training",
  "space/hybrid-training/post/seed-team-intro",
  "space/london-marathon",
  "user/rich-feed-author",
  ...(uid ? [`user/${uid}`] : []),
  "followers",
  "following",
  "league",
  "activity/rich-feed-push",
  "upgrade",
  "trial-offer",
  "run",
  "settings",
  "settings/profile",
  "settings/account",
  "settings/lift-plan",
  "settings/run-plan",
  "settings/nutrition",
  "settings/pantry",
  "settings/recently-deleted-meals",
  "settings/health",
  "settings/shoes",
  "settings/notifications",
  "settings/privacy",
  "settings/hidden-posts",
  "settings/coach-voice",
  "settings/units-appearance",
  "settings/support-legal",
  "settings/credits",
].map(at);

module.exports = {
  signedIn,
  signedOut: [
    "",
    "setup",
    "privacy",
    "terms",
    "support",
    "activity/rich-feed-push",
  ].map(at),
  // The five tabs and Settings, for the desktop width.
  main: [
    "",
    "food",
    "history",
    "program",
    "social",
    "social?tab=feed",
    "settings",
  ].map(at),
};

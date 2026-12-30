/**
 * Trigger metadata snapshot (2026-07-11 repo audit batch 6 — the safety
 * net REQUIRED before any functions/index.js extraction).
 *
 * Pins, for every exported trigger: its kind, its maxInstances cap (the
 * cost-runaway guard CLAUDE.md makes mandatory), its Secret Manager
 * bindings, and its schedule / event source. A domain-extraction PR that
 * accidentally drops a cap, loses a secret binding, renames an export,
 * or shifts a schedule fails HERE, loudly, before deploy.
 *
 * When a change to this table is INTENTIONAL (a new function, a
 * deliberate cap change), update the literal in the same PR — the diff
 * is the review surface. Never regenerate it blindly.
 *
 * STATUS 2026-07-25 — the extraction this was built for has NOT happened;
 * index.js is still ~6.3k lines / 69 exports. That is a deliberate hold,
 * not an oversight: ADR-0001 settled that file size is not a depth signal
 * here, and the invariant size might threaten — the mandatory cap — is
 * pinned by this very file. Size alone is not a reason to refactor the
 * riskiest deploy surface in the repo.
 *
 * The net itself was verified rather than assumed, by mutating index.js
 * and confirming each failure mode is caught:
 *
 *   dropped maxInstances cap  → "kind / cap / secrets / schedule" fails
 *   lost secret binding       → same assertion fails
 *   renamed export            → "exports exactly the expected trigger set"
 *                               AND the metadata assertion fail
 *   shifted pubsub schedule   → metadata assertion fails
 *
 * So whenever the extraction IS taken up, it is an appetite question, not
 * a risk question — this net demonstrably catches the four ways a move
 * goes wrong. Do it as one domain per PR, and spot-check the deployed
 * source afterwards (CI green does not prove an upload happened — see the
 * dedup/bundle-hash gotcha in CLAUDE.md).
 *
 * STATUS 2026-08-02 — hold RE-EXAMINED and it STANDS. The prompt this time
 * was a knowledge-graph clustering run that flagged index.js as the
 * weakest-cohesion community in the whole codebase (89 nodes, cohesion
 * 0.023) and asked whether it should be split. It should not, and the score
 * is not evidence that it should: an entrypoint that MUST export every
 * deployed function is low-cohesion by construction, and a clustering
 * algorithm cannot tell that apart from tangled logic. The audit that
 * followed found no export earning extraction on testability grounds — the
 * inline race-reconciliation decisions are already test-reachable, and
 * ADR-0008 classifies them as deliberate non-mirrors.
 *
 * Recording it here because this is at least the FOURTH time the question
 * has been asked, and each round re-derives the same answer from scratch.
 * If you are reading this while considering a split: the answer is no
 * unless something other than size or a graph metric has changed.
 *
 * A fifth-time note: `timeoutSeconds` was added to the schedule rows below
 * on the same date. Until then SCHEDULED_CAP's timeout half was unpinned,
 * so "the mandatory cap is pinned by this very file" — the sentence this
 * hold rests on — was only three-quarters true.
 */
import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);

/* firebase-functions/v1 refuses to construct triggers without a project
   id; unit runs have no emulator env, so mirror the suite convention
   (performanceEngine.test.js) BEFORE ../index is required. */
process.env.GCLOUD_PROJECT = process.env.GCLOUD_PROJECT || "tropos-unit-test";

const EXPECTED = {
  resumeAccountDeletions: {
    kind: "schedule",
    maxInstances: 1,
    timeoutSeconds: 540,
    secrets: ["BILLING_HMAC_SECRET", "RESEND_API_KEY", "STRIPE_SECRET_KEY"],
    schedule: "every 5 minutes",
  },
  applyProgramCommand: {
    kind: "callable",
    maxInstances: 100,
    secrets: [],
  },
  claimPushDeviceToken: {
    kind: "callable",
    maxInstances: 100,
    secrets: [],
  },
  // The pre-run weather strip, from MET Norway (currentWeather.js). MET needs no
  // key, so nothing to provision: its terms ask for a User-Agent instead.
  getCurrentWeather: {
    kind: "callable",
    maxInstances: 100,
    secrets: [],
  },
  releasePushDeviceToken: {
    kind: "callable",
    maxInstances: 100,
    secrets: [],
  },
  revenueCatWebhook: {
    kind: "http",
    maxInstances: 100,
    secrets: ["REVENUECAT_REST_KEY", "REVENUECAT_WEBHOOK_AUTH"],
  },
  syncRevenueCatEntitlement: {
    kind: "callable",
    maxInstances: 100,
    secrets: ["REVENUECAT_REST_KEY"],
  },
  getSubscriptionManagementUrl: {
    kind: "callable",
    maxInstances: 100,
    secrets: ["REVENUECAT_REST_KEY"],
  },
  trialReminderSweep: {
    kind: "schedule",
    maxInstances: 1,
    secrets: ["RESEND_API_KEY", "REVENUECAT_REST_KEY"],
    schedule: "0 * * * *",
    timeoutSeconds: 540,
  },
  // The morning email when a scheduled job failed or stopped
  // (lib/jobWatch.js), clear of the jobs it watches.
  dailyJobWatch: {
    kind: "schedule",
    maxInstances: 1,
    secrets: ["RESEND_API_KEY"],
    schedule: "20 6 * * *",
    timeoutSeconds: 540,
  },
  deleteMyAccount: {
    kind: "callable",
    maxInstances: 100,
    secrets: ["BILLING_HMAC_SECRET", "STRIPE_SECRET_KEY"],
    timeoutSeconds: 540,
  },
  completeOnboarding: {
    kind: "callable",
    maxInstances: 100,
    secrets: [],
  },
  configurePlan: {
    kind: "callable",
    maxInstances: 100,
    secrets: [],
  },
  analyzeFood: {
    kind: "http",
    maxInstances: 100,
    secrets: [],
    timeoutSeconds: 60,
  },
  // A shared post's public page behind Hosting's /activity/** rewrite
  // (App1 Q51). No key: it reads with the Admin SDK and needs no sign-in.
  // Setup counts (owner, 23 November 2026): a day's anonymous totals,
  // sent signed out, on the ten-instance tier (lib/setupCounts.js).
  countSetupStep: {
    kind: "http",
    maxInstances: 10,
    secrets: [],
  },
  publicPostPage: {
    kind: "http",
    maxInstances: 100,
    secrets: [],
  },
  // A shared card's page behind Hosting's /card/** rewrite (Soc17 call 1),
  // and the share sheet's callable that keeps and takes back its copy.
  sharedCardPage: {
    kind: "http",
    maxInstances: 100,
    secrets: [],
  },
  sharedCard: {
    kind: "callable",
    maxInstances: 100,
    secrets: [],
  },
  analyzeFoodText: {
    kind: "http",
    maxInstances: 100,
    secrets: [],
  },
  createCheckoutSession: {
    kind: "http",
    maxInstances: 100,
    secrets: ["STRIPE_SECRET_KEY"],
  },
  stripeWebhook: {
    kind: "http",
    maxInstances: 100,
    secrets: ["STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET"],
  },
  computePerformanceWeek: {
    kind: "callable",
    maxInstances: 100,
    secrets: [],
  },
  weeklyPerformanceRollup: {
    kind: "schedule",
    maxInstances: 1,
    secrets: [],
    schedule: "15 23 * * 0",
    timeoutSeconds: 540,
  },
  dailyPerformanceRefresh: {
    kind: "schedule",
    maxInstances: 1,
    secrets: [],
    schedule: "10 2 * * *",
    timeoutSeconds: 540,
  },
  discoveryHiddenSweep: {
    kind: "schedule",
    maxInstances: 1,
    secrets: [],
    schedule: "40 3 * * *",
    timeoutSeconds: 540,
  },
  rolloverChallenges: {
    kind: "schedule",
    maxInstances: 1,
    secrets: [],
    schedule: "5 0 * * *",
    timeoutSeconds: 540,
  },
  hourlyStreakNudge: {
    kind: "schedule",
    maxInstances: 1,
    secrets: [],
    schedule: "0 * * * *",
    timeoutSeconds: 540,
  },
  hourlyChallengeAnnouncements: {
    kind: "schedule",
    maxInstances: 1,
    secrets: [],
    schedule: "0 * * * *",
    timeoutSeconds: 540,
  },
  sendTestPush: {
    kind: "callable",
    maxInstances: 100,
    secrets: [],
  },
  // App1 Q18: a comment, a follow request, an invite joined and a league
  // result push as their tray row is written; props once a day at 19:00
  // local (lib/socialPush.js).
  onNotificationItemWritten: {
    kind: "event",
    maxInstances: 50,
    secrets: [],
    eventType: "providers/cloud.firestore/eventTypes/document.write",
    resource:
      "projects/{project}/databases/(default)/documents/notifications/{uid}/items/{itemId}",
  },
  hourlyPropsBundle: {
    kind: "schedule",
    maxInstances: 1,
    secrets: [],
    schedule: "0 * * * *",
    timeoutSeconds: 540,
  },
  dailyRaceReconciliationSweep: {
    kind: "schedule",
    maxInstances: 1,
    secrets: [],
    schedule: "0 4 * * *",
    timeoutSeconds: 540,
  },
  // Soc15 plan groups: a race goal set, moved or cleared recounts its race
  // (the old one and the new one), and every race still ahead is recounted
  // at 04:30 UTC, after the reconciliation sweep has cleared finished goals.
  onRaceGoalWritten: {
    kind: "event",
    maxInstances: 50,
    secrets: [],
    eventType: "providers/cloud.firestore/eventTypes/document.write",
    resource: "projects/{project}/databases/(default)/documents/users/{uid}",
  },
  dailyRaceCohortRecount: {
    kind: "schedule",
    maxInstances: 1,
    secrets: [],
    schedule: "30 4 * * *",
    timeoutSeconds: 540,
  },
  onChallengeParticipantCreated: {
    kind: "event",
    maxInstances: 50,
    secrets: [],
    eventType: "providers/cloud.firestore/eventTypes/document.create",
    resource:
      "projects/{project}/databases/(default)/documents/challenges/{challengeId}/participants/{uid}",
  },
  onChallengeParticipantDeleted: {
    kind: "event",
    maxInstances: 50,
    secrets: [],
    eventType: "providers/cloud.firestore/eventTypes/document.delete",
    resource:
      "projects/{project}/databases/(default)/documents/challenges/{challengeId}/participants/{uid}",
  },
  // Soc15: the one writer of medals and the public trophy case
  // (lib/medals.js). onWrite, so a rise, a reversal and a leave all reach it.
  onChallengeParticipantWritten: {
    kind: "event",
    maxInstances: 50,
    secrets: [],
    eventType: "providers/cloud.firestore/eventTypes/document.write",
    resource:
      "projects/{project}/databases/(default)/documents/challenges/{challengeId}/participants/{uid}",
  },
  onWorkoutCreated: {
    kind: "event",
    maxInstances: 50,
    secrets: [],
    eventType: "providers/cloud.firestore/eventTypes/document.create",
    resource:
      "projects/{project}/databases/(default)/documents/users/{uid}/workouts/{workoutId}",
  },
  onWorkoutUpdated: {
    kind: "event",
    maxInstances: 50,
    secrets: [],
    eventType: "providers/cloud.firestore/eventTypes/document.update",
    resource:
      "projects/{project}/databases/(default)/documents/users/{uid}/workouts/{workoutId}",
  },
  onRunCreated: {
    kind: "event",
    maxInstances: 50,
    secrets: [],
    eventType: "providers/cloud.firestore/eventTypes/document.create",
    resource:
      "projects/{project}/databases/(default)/documents/users/{uid}/runs/{runId}",
  },
  onRunUpdated: {
    kind: "event",
    maxInstances: 50,
    secrets: [],
    eventType: "providers/cloud.firestore/eventTypes/document.update",
    resource:
      "projects/{project}/databases/(default)/documents/users/{uid}/runs/{runId}",
  },
  // App1 Q33 — the badges no session trigger sees (lib/badgeAwards). A
  // delete reaches the four write triggers too, during an account sweep,
  // and each returns before reading anything.
  onMealWritten: {
    kind: "event",
    maxInstances: 50,
    secrets: [],
    eventType: "providers/cloud.firestore/eventTypes/document.write",
    resource:
      "projects/{project}/databases/(default)/documents/users/{uid}/meals/{mealId}",
  },
  onWaterLogWritten: {
    kind: "event",
    maxInstances: 50,
    secrets: [],
    eventType: "providers/cloud.firestore/eventTypes/document.write",
    resource:
      "projects/{project}/databases/(default)/documents/users/{uid}/waterLog/{day}",
  },
  onDailyNutritionWritten: {
    kind: "event",
    maxInstances: 50,
    secrets: [],
    eventType: "providers/cloud.firestore/eventTypes/document.write",
    resource:
      "projects/{project}/databases/(default)/documents/users/{uid}/dailyNutrition/{day}",
  },
  onStreakWritten: {
    kind: "event",
    maxInstances: 50,
    secrets: [],
    eventType: "providers/cloud.firestore/eventTypes/document.write",
    resource:
      "projects/{project}/databases/(default)/documents/users/{uid}/streaks/data",
  },
  onProgramStateWritten: {
    kind: "event",
    maxInstances: 50,
    secrets: [],
    eventType: "providers/cloud.firestore/eventTypes/document.update",
    resource:
      "projects/{project}/databases/(default)/documents/users/{uid}/programState/current",
  },
  // ADR-0012 — the delete halves. Same collections, same cap: they fire
  // once per document during an account deletion sweep, so an uncapped
  // pair would fan out across a user's entire logged history.
  onWorkoutDeleted: {
    kind: "event",
    maxInstances: 50,
    secrets: [],
    eventType: "providers/cloud.firestore/eventTypes/document.delete",
    resource:
      "projects/{project}/databases/(default)/documents/users/{uid}/workouts/{workoutId}",
  },
  onRunDeleted: {
    kind: "event",
    maxInstances: 50,
    secrets: [],
    eventType: "providers/cloud.firestore/eventTypes/document.delete",
    resource:
      "projects/{project}/databases/(default)/documents/users/{uid}/runs/{runId}",
  },
  backfillMyActivityCategories: {
    kind: "callable",
    maxInstances: 100,
    secrets: [],
  },
  // One-shot re-credit for the lift volume that `totalVolume`'s absence
  // from the workout doc never counted. Self-service, no secrets.
  recreditMyLiftVolume: {
    kind: "callable",
    maxInstances: 100,
    secrets: [],
  },
  onActivityCreated: {
    kind: "event",
    maxInstances: 50,
    secrets: [],
    timeoutSeconds: 300,
    eventType: "providers/cloud.firestore/eventTypes/document.create",
    resource:
      "projects/{project}/databases/(default)/documents/activities/{activityId}",
  },
  // Run27 call 11: a post created public, made public, narrowed, flagged or
  // deleted moves its rows in the Spaces its author is in (lib/spaceFeed.js).
  onActivitySpaceRows: {
    kind: "event",
    maxInstances: 50,
    secrets: [],
    eventType: "providers/cloud.firestore/eventTypes/document.write",
    resource:
      "projects/{project}/databases/(default)/documents/activities/{activityId}",
  },
  // Run27 call 11: a join or a leave brings the member's public posts and
  // their week into a Space or takes them out (lib/spaceFeed.js,
  // lib/spaceWeeks.js).
  onSpaceMemberWritten: {
    kind: "event",
    maxInstances: 50,
    secrets: [],
    eventType: "providers/cloud.firestore/eventTypes/document.write",
    resource:
      "projects/{project}/databases/(default)/documents/spaces/{spaceId}/members/{uid}",
  },
  // Run27 call 11: a restriction set or lifted takes a member out of every
  // Space's sessions and weeks, or brings them back.
  onRestrictionWritten: {
    kind: "event",
    maxInstances: 50,
    secrets: [],
    eventType: "providers/cloud.firestore/eventTypes/document.write",
    resource:
      "projects/{project}/databases/(default)/documents/globalRestrictedUids/{uid}",
  },
  onActivityDeleted: {
    kind: "event",
    maxInstances: 50,
    secrets: [],
    eventType: "providers/cloud.firestore/eventTypes/document.delete",
    resource:
      "projects/{project}/databases/(default)/documents/activities/{activityId}",
  },
  onCommentCreated: {
    kind: "event",
    maxInstances: 50,
    secrets: [],
    eventType: "providers/cloud.firestore/eventTypes/document.create",
    resource:
      "projects/{project}/databases/(default)/documents/comments/{activityId}/items/{commentId}",
  },
  // The word filter over space posts. On every write, not only creates:
  // an author can edit a post's title and body.
  onSpacePostWritten: {
    kind: "event",
    maxInstances: 50,
    secrets: [],
    eventType: "providers/cloud.firestore/eventTypes/document.write",
    resource:
      "projects/{project}/databases/(default)/documents/spaces/{spaceId}/posts/{postId}",
  },
  // RESEND_API_KEY for the email that tells the owner a report came in.
  createReport: {
    kind: "callable",
    maxInstances: 100,
    secrets: ["RESEND_API_KEY"],
  },
  // Ship1: the photos other people see, screened for nudity
  // (lib/photoScreen.js). The callable is what the app waits on; the
  // Storage trigger is the backstop for a client that skips it.
  screenPhoto: {
    kind: "callable",
    maxInstances: 100,
    secrets: [],
  },
  // The same photos, checked before they are kept (lib/photoUpload.js), and
  // a post's handed only to someone who may see it (lib/activityMedia.js).
  uploadPhoto: {
    kind: "callable",
    maxInstances: 100,
    secrets: [],
  },
  readActivityMedia: {
    kind: "callable",
    maxInstances: 100,
    secrets: [],
  },
  readReportedActivityMedia: {
    kind: "callable",
    maxInstances: 10,
    secrets: [],
  },
  screenUploadedPhoto: {
    kind: "event",
    maxInstances: 50,
    secrets: [],
    eventType: "google.storage.object.finalize",
    resource: "projects/{project}/buckets/{default}",
  },
  listPendingReports: {
    kind: "callable",
    maxInstances: 10,
    secrets: [],
  },
  resolveReport: {
    kind: "callable",
    maxInstances: 10,
    secrets: [],
  },
  // S4e: the moderation page's restricted accounts and its Lift.
  listRestrictedUsers: {
    kind: "callable",
    maxInstances: 10,
    secrets: [],
  },
  // The moderation page's hidden posts and comments, and its Put back.
  listHiddenContent: {
    kind: "callable",
    maxInstances: 10,
    secrets: [],
  },
  decideHiddenContent: {
    kind: "callable",
    maxInstances: 10,
    secrets: [],
  },
  onReportAuthorityDeleted: {
    kind: "event",
    maxInstances: 50,
    secrets: [],
    eventType: "providers/cloud.firestore/eventTypes/document.delete",
    resource:
      "projects/{project}/databases/(default)/documents/reportAuthority/{reportId}",
  },
  liftRestriction: {
    kind: "callable",
    maxInstances: 10,
    // S4e, STATUS 2026-10-20: forgets the hashed identities a deleted
    // restricted account left, under the active key and the one before a
    // rotation (2026-10-25: it read the active key only).
    secrets: ["BILLING_HMAC_SECRET", "BILLING_PREVIOUS_HMAC_SECRET"],
  },
  // The moderation page's Remove photo and name.
  removeProfileIdentity: {
    kind: "callable",
    maxInstances: 10,
    secrets: [],
    timeoutSeconds: 120,
  },
  // The owner's: who the moderators are, and adding or removing one.
  listModerators: { kind: "callable", maxInstances: 10, secrets: [] },
  setModerator: { kind: "callable", maxInstances: 10, secrets: [] },
  // Survey item 18: the public name held to the word filter on the server.
  // A name, published once the word filter has read it.
  onUserNameWritten: {
    kind: "event",
    maxInstances: 50,
    secrets: [],
    eventType: "providers/cloud.firestore/eventTypes/document.write",
    resource: "projects/{project}/databases/(default)/documents/users/{uid}",
  },
  // Route start and finish hidden again: off what is already shared.
  onRouteEndsHidden: {
    kind: "event",
    maxInstances: 50,
    secrets: [],
    timeoutSeconds: 300,
    eventType: "providers/cloud.firestore/eventTypes/document.update",
    resource: "projects/{project}/databases/(default)/documents/users/{uid}",
  },
  onPublicProfileWritten: {
    kind: "event",
    maxInstances: 50,
    secrets: [],
    eventType: "providers/cloud.firestore/eventTypes/document.write",
    resource:
      "projects/{project}/databases/(default)/documents/users/{uid}/public/{docId}",
  },
  // A new public name or photo, carried to the person's recent copies.
  onPublicProfileIdentityChanged: {
    kind: "event",
    maxInstances: 50,
    secrets: [],
    timeoutSeconds: 120,
    eventType: "providers/cloud.firestore/eventTypes/document.write",
    resource:
      "projects/{project}/databases/(default)/documents/users/{uid}/public/{docId}",
  },
  // S4e, STATUS 2026-10-20: a new account carrying a deleted restricted
  // account's email or sign-in id is restricted as it is created.
  onAuthUserCreated: {
    kind: "event",
    maxInstances: 50,
    // Both keys, as liftRestriction: the lookup tries the previous one.
    secrets: ["BILLING_HMAC_SECRET", "BILLING_PREVIOUS_HMAC_SECRET"],
    eventType: "providers/firebase.auth/eventTypes/user.create",
    resource: "projects/{project}",
  },
  toggleKudosCallable: {
    kind: "callable",
    maxInstances: 100,
    secrets: [],
  },
  addCommentCallable: {
    kind: "callable",
    maxInstances: 100,
    secrets: [],
  },
  deleteCommentCallable: {
    kind: "callable",
    maxInstances: 100,
    secrets: [],
  },
  // SOC-P2g — space-post comments (server-owned counter + author-only delete).
  addSpacePostCommentCallable: {
    kind: "callable",
    maxInstances: 100,
    secrets: [],
  },
  deleteSpacePostCommentCallable: {
    kind: "callable",
    maxInstances: 100,
    secrets: [],
  },
  // SOC-P2c — space-post like toggle (server-owned counter).
  // A Space post, read before it is written.
  publishSpacePostCallable: {
    kind: "callable",
    maxInstances: 100,
    secrets: [],
  },
  // An author's edit of one, read before it is written.
  editSpacePostCallable: {
    kind: "callable",
    maxInstances: 100,
    secrets: [],
  },
  toggleSpacePostLikeCallable: {
    kind: "callable",
    maxInstances: 100,
    secrets: [],
  },
  toggleCommentReactionCallable: {
    kind: "callable",
    maxInstances: 100,
    secrets: [],
  },
  sendPasswordResetLinkCallable: {
    kind: "callable",
    maxInstances: 100,
    secrets: ["RESEND_API_KEY"],
  },
  sendVerificationEmailCallable: {
    kind: "callable",
    maxInstances: 100,
    secrets: ["RESEND_API_KEY"],
  },
  setEmailConsent: {
    kind: "callable",
    maxInstances: 100,
    secrets: [],
  },
  hourlyEmailSweep: {
    kind: "schedule",
    maxInstances: 1,
    secrets: ["RESEND_API_KEY"],
    schedule: "0 * * * *",
    timeoutSeconds: 540,
  },
  emailUnsubscribe: {
    kind: "http",
    maxInstances: 100,
    secrets: [],
  },
  weeklyFellBehindCheck: {
    kind: "schedule",
    maxInstances: 1,
    secrets: [],
    schedule: "0 * * * 0,1",
    timeoutSeconds: 540,
  },
  createGoalSpace: {
    kind: "callable",
    maxInstances: 100,
    secrets: [],
  },
  joinGoalSpace: {
    kind: "callable",
    maxInstances: 100,
    secrets: [],
  },
  renewGoalSpaceInviteCode: {
    kind: "callable",
    maxInstances: 100,
    secrets: [],
  },
  leaveGoalSpace: {
    kind: "callable",
    maxInstances: 100,
    secrets: [],
  },
  goalSpaceWeeklyCheckIn: {
    kind: "callable",
    maxInstances: 100,
    secrets: [],
  },
  backGoalSpaceCheckIn: {
    kind: "callable",
    maxInstances: 100,
    secrets: [],
  },
  removeGoalSpaceMember: {
    kind: "callable",
    maxInstances: 100,
    secrets: [],
  },
  resolveGoalSpaceTarget: {
    kind: "callable",
    maxInstances: 100,
    secrets: [],
  },
  // Run26 call 4: a Circle's meet-ups (plan, in, out, call off).
  circleMeetup: {
    kind: "callable",
    maxInstances: 100,
    secrets: [],
  },
  // Run27 call 10: a meet-up's reminder and its weekly repeat, each hour.
  // Posts still held after the create trigger's day of retries.
  hourlyHeldPostSweep: {
    kind: "schedule",
    maxInstances: 1,
    secrets: [],
    schedule: "10 * * * *",
    timeoutSeconds: 540,
  },
  hourlyMeetupSweep: {
    kind: "schedule",
    maxInstances: 1,
    secrets: [],
    schedule: "30 * * * *",
    timeoutSeconds: 540,
  },
  // F5c (STATUS 2026-11-21): a soft-deleted meal is removed for good 30
  // days after it was deleted (lib/mealPurge.js). At quarter to, clear of
  // the jobs on the hour and the meet-up sweep at half past.
  purgeSoftDeletedMeals: {
    kind: "schedule",
    maxInstances: 1,
    secrets: [],
    schedule: "45 * * * *",
    timeoutSeconds: 540,
  },
  // Run27 call 11: the owner renames a Circle.
  renameGoalSpace: {
    kind: "callable",
    maxInstances: 100,
    secrets: [],
  },
  onGoalSpaceEventCreated: {
    kind: "event",
    maxInstances: 50,
    secrets: [],
    eventType: "providers/cloud.firestore/eventTypes/document.create",
    resource:
      "projects/{project}/databases/(default)/documents/goalSpaces/{spaceId}/events/{eventId}",
  },
  onFollowerCreated: {
    kind: "event",
    maxInstances: 50,
    secrets: [],
    eventType: "providers/cloud.firestore/eventTypes/document.create",
    resource:
      "projects/{project}/databases/(default)/documents/followers/{uid}/users/{followerUid}",
  },
  // Soc15 call 3: weekly leagues. Joining or leaving, and the week's turn,
  // Monday 12:15 UTC, after every timezone's Sunday has ended.
  setLeagueSharing: {
    kind: "callable",
    maxInstances: 100,
    secrets: [],
  },
  // Segments (Run26 call 3, lib/segments.js). Making and deleting one match
  // or sweep a run's worth of documents, past the 60 s default.
  createSegment: {
    kind: "callable",
    maxInstances: 100,
    secrets: [],
    timeoutSeconds: 120,
  },
  deleteSegment: {
    kind: "callable",
    maxInstances: 100,
    secrets: [],
    timeoutSeconds: 120,
  },
  getSegmentBoard: {
    kind: "callable",
    maxInstances: 100,
    secrets: [],
  },
  // A zone drawn or removed recomputes every board entry its owner has.
  onPrivacyZoneWritten: {
    kind: "event",
    maxInstances: 50,
    secrets: [],
    timeoutSeconds: 300,
    eventType: "providers/cloud.firestore/eventTypes/document.write",
    resource:
      "projects/{project}/databases/(default)/documents/users/{uid}/privacyZones/{zoneId}",
  },
  // Lift boards (Run30 call 3, lib/liftBoards.js).
  getLiftBoard: {
    kind: "callable",
    maxInstances: 100,
    secrets: [],
  },
  // A lift post made, deleted or seen by different people recomputes the
  // entries of the workouts linked to it.
  onLiftPostWritten: {
    kind: "event",
    maxInstances: 50,
    secrets: [],
    eventType: "providers/cloud.firestore/eventTypes/document.write",
    resource:
      "projects/{project}/databases/(default)/documents/activities/{activityId}",
  },
  weeklyLeagueTurn: {
    kind: "schedule",
    maxInstances: 1,
    secrets: [],
    // 12:15 UTC, then each hour until the turn has finished.
    schedule: "15 12-23 * * 1",
    timeoutSeconds: 540,
  },
  // Mob2 call 7: Remove follower, both edges of one follow of the caller.
  removeFollower: {
    kind: "callable",
    maxInstances: 100,
    secrets: [],
  },
  onFollowRequestCreated: {
    kind: "event",
    maxInstances: 50,
    secrets: [],
    eventType: "providers/cloud.firestore/eventTypes/document.create",
    resource:
      "projects/{project}/databases/(default)/documents/followRequests/{uid}/users/{requesterUid}",
  },
  // Soc15 invites: a person's code, whose a code is (signed out), and a
  // new account using one, which follows both ways.
  getInviteCode: {
    kind: "callable",
    maxInstances: 100,
    secrets: [],
  },
  lookupInvite: {
    kind: "callable",
    maxInstances: 100,
    secrets: [],
  },
  // Soc15 STATUS 2026-11-10: the owner's New code.
  renewInviteCode: {
    kind: "callable",
    maxInstances: 100,
    secrets: [],
  },
  redeemInvite: {
    kind: "callable",
    maxInstances: 100,
    secrets: [],
  },
  // Follow counts: an edge made or removed recounts its list for the
  // account that owns it (lib/followCounts.js).
  onFollowerEdgeWritten: {
    kind: "event",
    maxInstances: 50,
    secrets: [],
    eventType: "providers/cloud.firestore/eventTypes/document.write",
    resource:
      "projects/{project}/databases/(default)/documents/followers/{uid}/users/{followerUid}",
  },
  onFollowingEdgeWritten: {
    kind: "event",
    maxInstances: 50,
    secrets: [],
    eventType: "providers/cloud.firestore/eventTypes/document.write",
    resource:
      "projects/{project}/databases/(default)/documents/following/{uid}/users/{targetUid}",
  },
  // Polish3 call 1: the person blocked's copy of a block, on every write.
  onBlockWritten: {
    kind: "event",
    maxInstances: 50,
    secrets: [],
    eventType: "providers/cloud.firestore/eventTypes/document.write",
    resource:
      "projects/{project}/databases/(default)/documents/blocks/{blockerUid}/users/{blockedUid}",
  },
};

function endpointSummary(fn) {
  const ep = fn && fn.__endpoint;
  if (!ep) return null;
  const kind = ep.callableTrigger
    ? "callable"
    : ep.scheduleTrigger
      ? "schedule"
      : ep.eventTrigger
        ? "event"
        : ep.httpsTrigger
          ? "http"
          : "other";
  return {
    kind,
    maxInstances: ep.maxInstances ?? null,
    secrets: (ep.secretEnvironmentVariables || []).map((s) => s.key).sort(),
    /* `timeoutSeconds` is pinned for schedules only: SCHEDULED_CAP is the one
       tier that sets it ({ maxInstances: 1, timeoutSeconds: 540 }), and until
       2026-08-02 the snapshot pinned only the maxInstances half — so dropping
       the timeout from a cron passed this table unchanged, and a long rollup
       would start being killed at the 60s default with nothing failing here. */
    ...(ep.scheduleTrigger
      ? {
          schedule: ep.scheduleTrigger.schedule,
          timeoutSeconds: ep.timeoutSeconds ?? null,
        }
      : {}),
    /* Any other function that sets its own timeout is pinned too: the
       fan-out trigger and account deletion each need longer than the 60 s
       default, and losing either timeout fails nothing else. An unset
       timeout reads as firebase-functions' reset marker, not a number. */
    ...(!ep.scheduleTrigger && typeof ep.timeoutSeconds === "number"
      ? { timeoutSeconds: ep.timeoutSeconds }
      : {}),
    ...(ep.eventTrigger
      ? {
          eventType: ep.eventTrigger.eventType,
          /* The resource path embeds the ambient GCLOUD_PROJECT (unit
             runs use tropos-unit-test, the emulator lane demo-tropos) —
             normalize it so the pin is project-agnostic and asserts the
             part that matters: the document path. */
          resource:
            (
              (ep.eventTrigger.eventFilters &&
                ep.eventTrigger.eventFilters.resource) ||
              ""
            )
              .replace(/^projects\/[^/]+\//, "projects/{project}/")
              // An Auth trigger's resource is the project alone.
              .replace(/^projects\/[^/]+$/, "projects/{project}")
              // A Storage trigger's default bucket is named after the
              // project too.
              .replace(/\/buckets\/[^/]+$/, "/buckets/{default}") || null,
        }
      : {}),
  };
}

describe("functions trigger metadata snapshot", () => {
  const fns = require("../index");
  const actual = {};
  for (const [name, fn] of Object.entries(fns)) {
    const summary = endpointSummary(fn);
    if (summary) actual[name] = summary;
  }

  it("exports exactly the expected trigger set", () => {
    expect(Object.keys(actual).sort()).toEqual(Object.keys(EXPECTED).sort());
  });

  it("every trigger's kind / cap / secrets / schedule matches the pinned table", () => {
    for (const [name, expected] of Object.entries(EXPECTED)) {
      expect({ [name]: actual[name] }).toEqual({ [name]: expected });
    }
  });

  /* App Store purchases and restores go through RevenueCat (ADR-0006),
     which knows which account bought what. A function that takes a
     transaction id from any signed-in caller and grants Pro for it lets
     one account claim another's subscription, so none is exported, and no
     function holds an App Store Server API key. */
  it("exports no Apple purchase function and binds no App Store API key", () => {
    const apple = [
      "verifyApplePurchase",
      "restoreApplePurchases",
      "appleIAPWebhook",
    ];
    expect(Object.keys(fns).filter((name) => apple.includes(name))).toEqual([]);
    const appleSecrets = Object.entries(actual).flatMap(([name, meta]) =>
      meta.secrets
        .filter((s) => s.startsWith("APPLE_"))
        .map((s) => `${name}: ${s}`)
    );
    expect(appleSecrets).toEqual([]);
  });

  it("no trigger is missing a maxInstances cap (CLAUDE.md cost guard)", () => {
    for (const [name, meta] of Object.entries(actual)) {
      expect({ [name]: meta.maxInstances }).not.toEqual({ [name]: null });
    }
  });

  /* Every event trigger is delivered again when it throws
     (failurePolicy), and its header says why a second delivery is safe.
     Until 2026-10-20 the six social triggers and the participant recount
     had no retry, and the session triggers caught their own failures, so
     a transient error lost the work for good (lib/triggerRetry.js). A
     trigger that cannot safely run twice goes here, with its reason.

     Every event trigger, not only Firestore's: the Storage trigger
     `screenUploadedPhoto` throws on a failed screen so that it is
     delivered again, and only a retried delivery past the window marks
     the file and logs `keptUnscreened`. Without its policy a thrown
     screen is dropped, the file kept and never marked, and until
     2026-11-21 nothing here noticed, since this read Firestore triggers
     alone. `onAuthUserCreated` is held the same way. */
  const NO_RETRY = {};

  it("every event trigger is retried unless listed with a reason", () => {
    const noRetry = Object.entries(fns)
      .filter(([, fn]) => {
        const trigger = fn && fn.__endpoint && fn.__endpoint.eventTrigger;
        return trigger && trigger.retry !== true;
      })
      .map(([name]) => name)
      .sort();
    expect(noRetry).toEqual(Object.keys(NO_RETRY).sort());
  });

  /* The two event triggers that are not Firestore's, named, so that
     widening the rule above cannot pass by finding none of them. */
  it("the Storage and Auth triggers are retried", () => {
    const retryOf = (name) =>
      fns[name] &&
      fns[name].__endpoint &&
      fns[name].__endpoint.eventTrigger &&
      fns[name].__endpoint.eventTrigger.retry;
    expect({
      screenUploadedPhoto: retryOf("screenUploadedPhoto"),
      onAuthUserCreated: retryOf("onAuthUserCreated"),
    }).toEqual({ screenUploadedPhoto: true, onAuthUserCreated: true });
  });

  /* A retried trigger that throws on a bug is delivered again, with
     backoff, for seven days; `pastRetryWindow` drops it after one
     (lib/triggerRetry.js). The two session updates and the two session
     deletes had no window until 2026-10-25. Read from the source, because
     the window is a call inside the handler that no endpoint metadata can
     show. A trigger that keeps the platform's full retry goes here, with
     its reason. */
  const NO_RETRY_WINDOW = {
    // The join backfill credits a mid-period joiner's history from the
    // join's commit time (`context.timestamp`), and nothing else ever
    // runs it: one dropped after a day leaves them at zero for the whole
    // period (integration/challengeRejoinCredit.test.js delivers joins
    // inside fixed past windows for exactly that reason).
    onChallengeParticipantCreated:
      "the join backfill has no other path, and its join time is the event's",
  };

  it("every retried event trigger drops an event past the retry window", () => {
    const source = readFileSync(
      fileURLToPath(new URL("../index.js", import.meta.url)),
      "utf8"
    );
    const starts = [...source.matchAll(/^exports\.([A-Za-z0-9_]+)\s*=/gm)];
    const bodyOf = (name) => {
      const i = starts.findIndex((m) => m[1] === name);
      expect(i, `${name} is exported from index.js`).toBeGreaterThan(-1);
      const end = i + 1 < starts.length ? starts[i + 1].index : source.length;
      return source.slice(starts[i].index, end);
    };
    const retried = Object.entries(fns)
      .filter(([, fn]) => {
        const trigger = fn && fn.__endpoint && fn.__endpoint.eventTrigger;
        return trigger && trigger.retry === true;
      })
      .map(([name]) => name);
    expect(retried.length).toBeGreaterThan(10);
    const unwindowed = retried
      .filter((name) => !/pastRetryWindow\(context\)/.test(bodyOf(name)))
      .sort();
    expect(unwindowed).toEqual(Object.keys(NO_RETRY_WINDOW).sort());
  });

  it("monthly announcements keep a UTC hourly schedule", () => {
    expect(
      fns.hourlyChallengeAnnouncements.__endpoint.scheduleTrigger.timeZone
    ).toBe("Etc/UTC");
  });

  /* The league turn's 12:15 is a UTC time: it is the first quarter hour
     after the last timezone's Sunday ends (UTC-12, at 12:00 UTC). In a
     local zone it would move with that zone's clock changes, and in
     British summer time land at 11:15 UTC, before Sunday had ended
     everywhere. */
  it("the league turn keeps a UTC schedule", () => {
    expect(fns.weeklyLeagueTurn.__endpoint.scheduleTrigger.timeZone).toBe(
      "Etc/UTC"
    );
  });

  it("analyzeFood allocates 512MB for base64 image handling", () => {
    expect(fns.analyzeFood.__endpoint.availableMemoryMb).toBe(512);
  });

  it.each([
    "weeklyPerformanceRollup",
    "dailyPerformanceRefresh",
    "hourlyStreakNudge",
  ])("%s has 1 GB, for ten people's sessions at once", (name) => {
    expect(fns[name].__endpoint.availableMemoryMb).toBe(1024);
  });
});

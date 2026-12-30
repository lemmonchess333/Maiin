// Bound Secret Manager secrets: `npm run secrets:check` lists every one and
// the files that bind it. Each must be provisioned, and the runtime account
// (appspot.gserviceaccount.com) granted Secret Accessor on it, before the
// first deploy that binds it: the deploy account cannot setIamPolicy. See
// docs/agents/functions-deploy.md.
//
// firebase-functions v6+ repointed the bare `require("firebase-functions")`
// at the 2nd-gen API. Every export in this file is 1st-gen
// (runWith().https.onCall/onRequest, .pubsub.schedule,
// .firestore.document().onCreate, https.HttpsError, logger), which now
// lives under /v1. Importing /v1 keeps the entire trigger surface intact.
const functions = require("firebase-functions/v1");
const { defineSecret } = require("firebase-functions/params");
const admin = require("./lib/adminSdk");

// Idempotent — admin keeps an app registry as module-level state
// that survives Vitest's per-file module-cache reset. Without this
// guard, a second test file that requires `../index` (e.g.
// __tests__/integration/configurePlan.test.js after
// __tests__/planWriteCallables.test.js) re-evaluates this module
// and trips "The default Firebase app already exists". In production
// the module is only loaded once per Cloud Function instance, so
// this no-ops on the warm path.
if (!admin.apps.length) {
  admin.initializeApp();
}

// Defer handler-only helper modules until a specific Cloud Function invokes
// them, trimming cold-start parse/init cost across all 136 Gen-1 exports.
const { lazyRequire } = require("./lib/lazyRequire");
const lazyMod = (id) => lazyRequire(require, id);

// R1A-Deletion Chunk 2 — lock helpers. The actor lock fires at
// callable entry; the system-writer guard fires immediately before
// each per-uid write commit in webhooks / scheduled / triggered
// functions.
const accountDeletionAuth = lazyMod("./lib/accountDeletionAuth");
const accountDeletionLocks = lazyMod("./lib/accountDeletionLocks");
const healthWorkoutLedger = lazyMod("./lib/healthWorkoutLedger");
const weeklyRecap = lazyMod("./lib/weeklyRecap");
const reminderChoices = lazyMod("./lib/reminderChoices");
const reminderReach = lazyMod("./lib/reminderReach");
const boundedReads = lazyMod("./lib/boundedReads");
const activationBilling = lazyMod("./lib/activationBilling");
const emailConsent = lazyMod("./lib/emailConsent");
const { activationSport } = require("./lib/firstWeekActivation");
// App1 Q17: the first session and week-4 return, kept once per account.
const launchMilestones = lazyMod("./lib/launchMilestones");
// Packet 18 — programState command boundary (applyProgramCommand callable).
const programCommands = lazyMod("./lib/programCommands");
const { reconcileWorkoutMetrics } = require("./lib/workoutCorrections");
const runRename = lazyMod("./lib/runRename");
const runCorrections = lazyMod("./lib/runCorrections");
const followRemoval = lazyMod("./lib/followRemoval");
const followBackfill = lazyMod("./lib/followBackfill");
const unfollowedPosts = lazyMod("./lib/unfollowedPosts");
const discoveryHidden = lazyMod("./lib/discoveryHidden");
const sharedPosts = lazyMod("./lib/sharedPosts");
const heldPosts = lazyMod("./lib/heldPosts");
const sharedRoutePosts = lazyMod("./lib/sharedRoutePosts");
const publicName = lazyMod("./lib/publicName");
const spacePostPublish = lazyMod("./lib/spacePostPublish");
const spacePostEdit = lazyMod("./lib/spacePostEdit");
const challengeParticipation = lazyMod("./lib/challengeParticipationProgress");
// Soc15 call 3: weekly leagues, scored against each person's own plan.
const leagues = lazyMod("./lib/leagues");
const leagueRules = lazyMod("./lib/leagueRules");
// Soc15: a medal per challenge edition, and the public trophy case.
const medals = lazyMod("./lib/medals");
// Soc15: plan groups, how many people are training for each race.
const raceCohorts = lazyMod("./lib/raceCohorts");
const spaceFeed = lazyMod("./lib/spaceFeed");
const spaceWeeks = lazyMod("./lib/spaceWeeks");
const restrictedIdentities = lazyMod("./lib/restrictedIdentities");
const {
  mergeChangedFields,
  ProgrammeConflictError,
  sameStoredValue,
} = require("./lib/stateTransition");
const {
  wholeRaceGoal,
  wholeStarterGoal,
  raceIdentityIsStale,
} = require("./lib/raceGoalWrite");
const programCommandTransaction = lazyMod("./lib/programCommandTransaction");
const { utcDateString, parseUtcDate } = require("./lib/dateUtils");
const {
  isVolumeEligibleRun,
  isSharedEligibleRun,
} = require("./lib/runEligibility");
const blockGuard = lazyMod("./lib/blockGuard");
const blockMirror = lazyMod("./lib/blockMirror");
const followCounts = lazyMod("./lib/followCounts");
const identityResync = lazyMod("./lib/identityResync");
// S4e: a restricted account is refused anything that reaches another person.
const restriction = lazyMod("./lib/restriction");
const { lifetimeMilestoneBadges } = require("./lib/badgeRules");
// App1 Q33: every badge is awarded here, from the triggers that see its
// facts (lib/badgeAwards.js has which trigger decides which badge).
const badgeAwards = lazyMod("./lib/badgeAwards");
const checkoutTrial = lazyMod("./lib/checkoutTrial");
const subscriptionReconciliation = lazyMod("./lib/subscriptionReconciliation");
const {
  shouldIgnoreSubscriptionDeleted,
  shouldIgnoreSubscriptionUpdated,
} = require("./lib/stripeSubscriptionDeleted");
const aiScanQuota = lazyMod("./lib/aiScanQuota");
const socialCounters = lazyMod("./lib/socialCounters");
const commentReactions = lazyMod("./lib/commentReactions");
const reportTargets = lazyMod("./lib/reportTargets");
const photoScreen = lazyMod("./lib/photoScreen");
const { requestForAccount } = require("./lib/expectedAccount");
const photoUpload = lazyMod("./lib/photoUpload");
const activityMedia = lazyMod("./lib/activityMedia");
const socialFanout = lazyMod("./lib/socialFanout");
// Push (FCM) — epic #961. Pure decision helpers; the cron below is the I/O shell.
const {
  savableStreak,
  keptToday,
  shouldSendStreakNudge,
  shouldSendFirstWeekNudge,
  localDateKeyInTz,
  STREAK_NUDGE_MIN_STREAK,
} = require("./lib/streakNudge");
const {
  isLocalSendHour,
  withinQuietHours,
  localHourInTz,
  localWeekdayInTz,
} = require("./lib/pushSchedule");
const { activeDateKeysFromLogs } = require("./lib/activeDates");
const {
  withNativePushAlert,
  tokensToPrune,
  buildStreakNudgeMessage,
  buildFirstWeekNudgeMessage,
  buildBadgeNudgeMessage,
  buildWeeklyRecapMessage,
  buildFellBehindRecapMessage,
} = require("./lib/pushSend");
// Packet 19 — server-owned FCM token ownership (claim/release + send leases).
const pushTokenOwnership = lazyMod("./lib/pushTokenOwnership");
const challengeAnnouncements = lazyMod("./lib/challengeAnnouncements");
const { pushableBadgeIds } = require("./lib/badgeNudge");
// App1 Q60: one budget for every push not from a person.
const pushBudget = lazyMod("./lib/pushBudget");
// App1 Q18: pushes from people, and props once a day.
const socialPush = lazyMod("./lib/socialPush");
const { wantsNotification } = require("./lib/notificationPreferences");

// RevenueCat (ADR-0006): the entitlement source for in-app purchases.
const revenueCat = require("./revenueCat");
exports.revenueCatWebhook = revenueCat.revenueCatWebhook;
exports.syncRevenueCatEntitlement = revenueCat.syncRevenueCatEntitlement;
exports.getSubscriptionManagementUrl = revenueCat.getSubscriptionManagementUrl;

// The reminder before a free trial is charged (Sub1, STATUS 2026-10-06).
exports.trialReminderSweep = require("./trialReminders").trialReminderSweep;

// The morning email when a scheduled job failed or stopped (jobWatch.js).
exports.dailyJobWatch = require("./jobWatch").dailyJobWatch;

// The pre-run weather strip, from MET Norway through this server (currentWeather.js).
exports.getCurrentWeather = require("./currentWeather").getCurrentWeather;

// PR Q (audit P0 #1/#2/#3 follow-up): pure helpers live in
// ./helpers.js so the test runner can import them without booting
// firebase-admin. The underscore-prefixed names below are kept as
// the historical test surface (exports._foo) — they now delegate to
// helpers.js so there's a single source of truth.
const helpers = require("./helpers");
// Rate limiter + quota live in their own module so integration
// tests can drive them against the emulator with a test-controlled
// firestore handle (see functions/__tests__/integration/).
const rateLimiter = lazyMod("./rateLimiter");
// Audit-log writes for successful Stripe Checkout creations. Pulled
// out for test isolation — buildCheckoutAuditEntry is unit-testable
// pure shape-builder, recordCheckoutAuditEntry runs against the
// emulator in the integration suite.
const auditLog = lazyMod("./auditLog");
// Profile-field allow-list sanitiser for completeOnboarding. Closes
// the stored-data surface where a malicious client could write
// arbitrary extra fields (photoURL pixel trackers, etc.) via the
// {merge: true} write. See functions/profileSanitizer.js for the
// allow-list and per-field validators.
const profileSanitizer = lazyMod("./profileSanitizer");
// Challenge tier resolution — shared with the client
// (src/features/challenges/challengeTiers.ts), pinned by challengeTiers.cross.test.ts.
const challengeTiers = lazyMod("./lib/challengeTiers");
// Global challenge definitions — SERVER-OWNED. The pure rolling-period
// definition layer consumed by the rolloverChallenges scheduled function;
// the client no longer seeds /challenges (create is denied by rules).
const challengeDefs = lazyMod("./lib/challengeDefs");
// Challenge activity-window predicate — a session credits a challenge only
// when the SOURCE ACTIVITY DAY is inside the challenge's [start, end) range,
// never function-execution/delivery time.
const {
  sourceActivityDateKey,
  challengeContainsActivityDate,
  openOnDayBound,
  isValidDateKey,
} = require("./lib/challengeActivityWindow");
// Source-doc → challenge-increment mapping, shared by the live activity
// triggers and the join-time backfill so the crediting VALUES have one
// source of truth (the backfill replays history through the same apply
// path the triggers use).
const challengeBackfill = lazyMod("./lib/challengeBackfill");
const challengeMarkers = lazyMod("./lib/challengeMarkers");
const lifetimeAccrual = lazyMod("./lib/lifetimeAccrual");
const workoutVolume = lazyMod("./lib/workoutVolume");
const activityReversal = lazyMod("./lib/activityReversal");
// The community goal: a total every saved run adds to, joined or not.
const communityGoal = lazyMod("./lib/communityGoal");
// The live pulse: each day's count of sessions across Tropos (Soc15).
const pulse = lazyMod("./lib/pulse");
// Run26 call 3: segments, their efforts and the boards of who you follow.
const segments = lazyMod("./lib/segments");
// Run30 call 3: each barbell lift's board of the people you follow.
const liftBoards = lazyMod("./lib/liftBoards");
const spacePostPhoto = lazyMod("./lib/spacePostPhoto");
// A run post's map images, deleted with the post (Soc15 call 5).
const routeMapFiles = lazyMod("./lib/routeMapFiles");
// A shared session's photos, deleted with the post (Soc15 call 2).
const postPhotos = lazyMod("./lib/postPhotos");
// A shared card's stored copy, deleted with the post or session it shows
// (Soc17 call 1).
const sharedCards = lazyMod("./lib/sharedCards");
// Account deletion logic. Extracted so the call-ordering invariant
// (Firestore + Storage before Auth-user delete; pre-W1f had the
// inverse, leaving orphans) is unit-testable with stub handles —
// see functions/__tests__/accountDeletion.test.js.
const accountDeletion = lazyMod("./accountDeletion");
// UGC profanity gate. Used by the onActivityCreated /
// onCommentCreated triggers below to auto-flag or auto-delete
// objectionable content (App Store Guideline 1.2 requirement).
const profanityFilter = lazyMod("./profanityFilter");
// The same filter's decisions for the callables that write public text
// (comments, display names) and the sentences a refused person reads.
const objectionableText = lazyMod("./lib/objectionableText");
const { commentRejection } = require("./lib/commentRejection");
const { engagementRejection } = require("./lib/engagementRejection");
const { isDocumentId } = require("./lib/documentId");
// The same filter over Community Space posts (onSpacePostWritten).
const spacePostModeration = lazyMod("./lib/spacePostModeration");
// The same filter over every text a feed post shows (onActivityCreated).
const activityModeration = lazyMod("./lib/activityModeration");
// The email that tells the owner a report has come in (createReport).
const reportAlert = lazyMod("./lib/reportAlert");
const reportedCopy = lazyMod("./lib/reportedCopy");
const moderationHold = lazyMod("./lib/moderationHold");
const keptReports = lazyMod("./lib/keptReports");
const decisionFinish = lazyMod("./lib/decisionFinish");
const decisionNotices = lazyMod("./lib/decisionNotices");
const profileRemoval = lazyMod("./lib/profileRemoval");
const reportFiling = lazyMod("./lib/reportFiling");
// Retried triggers: the window an event is retried in, and the side
// effects run as steps that throw together (the session and social
// triggers).
const { pastRetryWindow, triggerSteps } = require("./lib/triggerRetry");
// Each scheduled job's last run, in jobRuns/{name} (lib/jobRuns.js).
const jobRuns = lazyMod("./lib/jobRuns");
const { sendViaResend } = require("./email/accountEmails");
// Who may use the moderation page: the owner, from ADMIN_UIDS, and the
// moderators the owner added. Trust boundary for every moderation callable.
const adminAuth = lazyMod("./adminAuth");
const moderators = lazyMod("./lib/moderators");

// Payment endpoints use a tighter cors config keyed off the same
// origin allowlist as Stripe return URLs. See helpers.getAppCorsOptions
// for the rejection-via-Error short-circuit semantics.
const corsForPayments = require("cors")(helpers.getAppCorsOptions());

// AI / food-analysis endpoints use the client-app allow-list: every
// web deploy plus the Capacitor shells, which the payment list must
// exclude. cors reports a disallowed origin as the handler's first
// argument, so each wrapped handler checks it and answers 403 before
// touching auth — see helpers.getClientAppCorsOptions.
const corsForAiEndpoints = require("cors")(helpers.getClientAppCorsOptions());
const {
  buildFoodTextRequest,
  FOOD_TEXT_MAX_CHARS,
} = require("./lib/foodTextRequest");
const {
  foodModelUrl,
  foodGenerationConfig,
  foodResponseText,
  sanitizeFoodAnalysisResponse,
} = require("./lib/foodModel");

// Module-load self-check: in deployed (non-emulator) functions,
// the final resolved Stripe return-URL allowlist MUST include the
// canonical prod origin. If a deploy sets STRIPE_RETURN_URL_ORIGINS
// (override semantics: replaces defaults, doesn't extend) and
// forgets to include https://troposfit.com, every Checkout call
// would 400 silently — this surfaces the misconfiguration at
// boot in Cloud Logging instead. Log, don't throw, so a startup
// failure doesn't take the function down completely.
if (process.env.FUNCTIONS_EMULATOR !== "true") {
  const allowed = helpers.getAllowedStripeReturnUrlOrigins();
  if (!allowed.includes("https://troposfit.com")) {
    functions.logger.error(
      "stripe.allowlist.misconfigured: production origin missing",
      { allowed }
    );
  }
}

// ══════════════════════════════════════════════
// COST-RUNAWAY CAPS — maxInstances on every function
// ══════════════════════════════════════════════
//
// Firebase Cloud Functions v1 has NO default cap on concurrent
// instances — a misbehaving client (or DDoS, or accidental loop)
// can fan out to thousands of containers and burn hundreds of
// pounds in hours. These three tiers cap that blast radius.
//
// Numbers picked for current scale (pre-launch through ~1000
// active users). At 1000 users:
//   - HTTP callables peak ~10-20 concurrent across all functions
//   - Firestore triggers fan out per write (cap protects against
//     a runaway write loop, not normal usage)
//   - Admin endpoints are operator-only, almost never invoked
//
// Re-tune at scale once real cost-per-user data is available.
const DEFAULT_HTTP_CAP = { maxInstances: 100 };
const ADMIN_HTTP_CAP = { maxInstances: 10 };

/* PAGE size for the one-shot lift-volume re-credit's history scan. 500 keeps
   a single invocation inside the callable timeout; a longer history is
   covered by re-calling with the returned `cursor`.

   It was a bare `.limit()` with no ordering and no cursor, above a comment
   claiming "a longer history simply re-runs". That was false, and provably
   so: an unordered Firestore query is document-ID ascending, deterministic,
   and repeatable — so every re-run scanned the IDENTICAL first 500 docs and
   the rest of the history was unreachable no matter how many times it ran.
   Workout ids are `programme-<completionId>` / `routine-<completionId>`, so
   that subset is not even the oldest 500; it is an arbitrary slice. The
   idempotency markers made the re-runs safe, which is exactly what made the
   dead end quiet. */
const RECREDIT_PAGE_SIZE = 500;
const TRIGGER_CAP = { maxInstances: 50 };

// ══════════════════════════════════════════════
// SECRETS — Secret Manager bindings (replaces functions.config)
// ══════════════════════════════════════════════
//
// firebase-functions v7 removed functions.config() (the Cloud Runtime
// Configuration API was shut down 2025-12-31). The canonical
// replacement is firebase-functions/params `defineSecret`: declare the
// secret here, list it in a function's runWith({ secrets: [...] }), and
// Firebase mounts the Secret Manager value into process.env at runtime.
// Read sites stay as `process.env.STRIPE_SECRET_KEY`. Provision with:
//   firebase functions:secrets:set STRIPE_SECRET_KEY
//   firebase functions:secrets:set STRIPE_WEBHOOK_SECRET
const STRIPE_SECRET_KEY = defineSecret("STRIPE_SECRET_KEY");
const STRIPE_WEBHOOK_SECRET = defineSecret("STRIPE_WEBHOOK_SECRET");
// RESEND_API_KEY now lives in email/accountEmails.js with its callables.
// (a deploy referencing an unprovisioned bound secret FAILS — the safety gate).
// createReport binds it too, for the moderation alert. defineSecret registers
// by name, so this is the same secret, already provisioned; and the functions
// share one runtime account, which can already read it, so binding it here
// needs no new accessor grant.
const RESEND_API_KEY = defineSecret("RESEND_API_KEY");
// Money-path audit F8: deleteMyAccount tombstones Apple billing
// identities before sweeping their bindings, each hash keyed with
// BILLING_HMAC_SECRET. lib/restrictedIdentities keys a restricted
// account's kept identities with the same secret.
const BILLING_HMAC_SECRET = defineSecret("BILLING_HMAC_SECRET");
// The key before a rotation. lib/restrictedIdentities looks a restricted
// identity up under the active AND the previous key, so a function that
// reads or forgets them must be able to read both: bound on
// onAuthUserCreated and liftRestriction for that. Without it a restricted
// person who deleted and signed up again during a rotation would not be
// restricted again.
const BILLING_PREVIOUS_HMAC_SECRET = defineSecret(
  "BILLING_PREVIOUS_HMAC_SECRET"
);

// Scheduled (pubsub cron) sweeps iterate EVERY active user via
// sweepActiveUsers. The Cloud Functions v1 default timeout is
// 60s — at ~1000 users a full sweep blows past that and is HARD-KILLED
// mid-run (the function's own try/catch never fires on a timeout kill), so a
// prefix of users gets processed and the rest are silently left stale with a
// green-looking schedule. 540s is the v1 maximum. maxInstances:1 is correct
// for a cron singleton: no parallelism is needed and it prevents a slow run
// from overlapping the next tick. Re-tune (or shard the sweep) if 540s is ever
// approached at higher scale.
const SCHEDULED_CAP = { maxInstances: 1, timeoutSeconds: 540 };
/** The sweeps that read people's workouts or meals, a few documents at a
 *  time (lib/boundedReads.js). A person may save one large enough that the
 *  256 MB default is too small. */
const SESSION_SWEEP_CAP = { ...SCHEDULED_CAP, memory: "1GB" };

// 2026-05-26 audit PR 4 (finding #10) — Vertex AI response redactor.
// Logs structural metadata only; never the actual user-facing text /
// inputs. See functions/lib/vertexLogRedaction.js for the contract.
const {
  redactVertexResponse,
  vertexUsage,
} = require("./lib/vertexLogRedaction");

// ══════════════════════════════════════════════
// ACCOUNT DELETION — server-side, auth-user last
// ══════════════════════════════════════════════
//
// Redeploy marker: forces firebase-tools to rebuild this function's
// bundle so the R1A kill-switch (#648), Chunk 1 foundation (#652),
// and Chunk 2 runtime (#653) actually ship to production. Run #58
// went green but skipped the function upload because the Chunk 3
// docs PR didn't touch any .js files, so firebase-tools deduped
// against the stale (pre-#648) deployed bundle from Run #51. This
// comment forces the bundle hash to differ from production.
//
// Pre-W1f deletion ran client-side and deleted the Firebase Auth
// user FIRST, then tried to clean up Firestore subcollections. As
// soon as the auth user was gone, subsequent Firestore writes ran
// as an unauthenticated client and either (a) hit permission denied
// if rules required auth, or (b) succeeded partially, leaving the
// account in an inconsistent "ghost user with orphan data" state.
//
// Now a callable Cloud Function runs with Admin SDK (bypasses
// Firestore rules), deletes the data first across every known
// subcollection + author-keyed top-level collection, then deletes
// the Auth user as the final step. Partial failure leaves the user
// logged in and retryable rather than stranded.
exports.deleteMyAccount = functions
  // STRIPE_SECRET_KEY: cancels the user's active Stripe sub before purge.
  // BILLING_HMAC_SECRET: tombstones Apple billing identities during the
  // appleSubscriptions sweep (audit F8) — fail-safe if absent.
  .runWith({
    ...DEFAULT_HTTP_CAP,
    // Match the deletion ledger's nine-minute lease for larger accounts.
    timeoutSeconds: 540,
    secrets: [STRIPE_SECRET_KEY, BILLING_HMAC_SECRET],
  })
  .https.onCall(async (data, context) => {
    if (!context.auth) {
      throw new functions.https.HttpsError(
        "unauthenticated",
        "Sign-in required."
      );
    }
    // R1A-Deletion Chunk 2 — server-side recent-auth check. Closes the
    // security gap where Admin SDK Auth deletion bypasses the client
    // requires-recent-login check; getIdToken(true) refreshes the token
    // but does NOT update auth_time. A stale session token must be
    // rejected here before any deletion work begins.
    try {
      accountDeletionAuth.assertRecentAuth(context);
    } catch (err) {
      throw new functions.https.HttpsError("failed-precondition", err.message, {
        errorCode: err.errorCode || "requires-recent-auth",
      });
    }
    // Security audit 2026-05-25 finding #3 follow-up — revocation-aware
    // re-verification. Callable framework verifies the token signature
    // + audience but skips `tokensValidAfterTime`, so a revoked-session
    // user still has a working context.auth until natural expiry. For
    // an irreversible Admin-SDK delete that's an unacceptable gap;
    // we extract the raw token and run verifyIdToken(token, true) to
    // catch the revocation case explicitly.
    try {
      await accountDeletionAuth.assertTokenNotRevoked({
        rawRequest: context.rawRequest,
        verifyIdToken: (token, checkRevoked) =>
          admin.auth().verifyIdToken(token, checkRevoked),
      });
    } catch (err) {
      const httpsCode = err.httpsErrorCode || "failed-precondition";
      throw new functions.https.HttpsError(httpsCode, err.message, {
        errorCode: err.errorCode || "token-revoked",
      });
    }
    const uid = context.auth.uid;

    try {
      await accountDeletion.deleteAccount({
        firestore: admin.firestore(),
        auth: admin.auth(),
        storageBucket: admin.storage().bucket(),
        uid,
        // functions.logger emits structured Cloud Logging payloads so
        // the dotted event names (`deleteAccount.kill_switch_*`)
        // become queryable jsonPayload fields, not opaque textPayload.
        logger: functions.logger,
        // Sub1 R1A pin (b) — cancel active Stripe sub before purge.
        // Apple IAP has no admin-cancellation API (verified
        // 2026-05-24); that path is handled client-side via the
        // warn-and-deep-link modal in AccountSection.tsx.
        // Errors are absorbed inside deleteAccount — this fn must
        // throw to signal failure, the executor logs + proceeds.
        cancelStripeSubscription: async ({
          stripeSubscriptionId,
          logger: log,
        }) => {
          // From Secret Manager via the STRIPE_SECRET_KEY defineSecret
          // binding on this function. (functions.config() fallback
          // removed — it throws under firebase-functions v7.)
          const stripeKey = process.env.STRIPE_SECRET_KEY;
          if (!stripeKey) {
            // Missing key is operator misconfiguration, not user
            // error — let the executor log + proceed; an operator
            // alert via Cloud Logging gets the human attention.
            throw new Error(
              "cancelStripeSubscription: STRIPE_SECRET_KEY not configured"
            );
          }
          const stripe = require("stripe")(stripeKey);
          try {
            await stripe.subscriptions.cancel(stripeSubscriptionId);
            log.info("deleteAccount.subscription_canceled", {
              uid,
              stripeSubscriptionId,
            });
          } catch (err) {
            // Stripe returns 404 (resource_missing) when the sub
            // is already cancelled or never existed — that's our
            // desired end state, not a failure. Surface other
            // errors so the executor's catch can absorb + log.
            if (err && err.code === "resource_missing") {
              log.info("deleteAccount.subscription_already_gone", {
                uid,
                stripeSubscriptionId,
              });
              return;
            }
            throw err;
          }
        },
      });
      return { ok: true, status: "completed" };
    } catch (err) {
      // Kill-switch trip is an intentional operator-controlled abort,
      // not an internal failure. Surface as `failed-precondition` with
      // a structured `details.reason` so the client can branch on a
      // typed code instead of substring-matching the message.
      if (err && err.code === "executor-disabled") {
        functions.logger.warn("deleteMyAccount.kill_switch_trip", { uid });
        throw new functions.https.HttpsError(
          "failed-precondition",
          "Account deletion is temporarily paused. Try again later.",
          { reason: "executor-disabled" }
        );
      }
      // Report pending only after confirming the durable, authorised request.
      const request = await admin
        .firestore()
        .doc(`accountDeletionRequests/${uid}`)
        .get();
      if (
        request.exists &&
        request.data().resumeVersion === 2 &&
        ["running", "failed_cleanup", "pending_cleanup"].includes(
          request.data().status
        )
      ) {
        return {
          ok: false,
          status: "pending",
          supportCode: request.data().supportCode,
        };
      }
      functions.logger.error("deleteMyAccount.error", {
        uid,
        message: err && err.message,
      });
      throw new functions.https.HttpsError(
        "internal",
        "Account cleanup couldn't finish. Try deleting your account again.",
        { reason: "cleanup-incomplete" }
      );
    }
  });

// Durable retries continue an already-authorised request when the phone closes
// or a provider is temporarily unavailable. No historical records are enrolled.
exports.resumeAccountDeletions = functions
  .runWith({
    ...SCHEDULED_CAP,
    // RESEND_API_KEY: the email that tells the owner a deletion is stuck.
    secrets: [STRIPE_SECRET_KEY, BILLING_HMAC_SECRET, RESEND_API_KEY],
  })
  .pubsub.schedule("every 5 minutes")
  .timeZone("UTC")
  .onRun(() =>
    jobRuns.recordJobRun(db, "resumeAccountDeletions", async () => {
      const retry = require("./lib/accountDeletionRetry");
      const firestore = admin.firestore();
      const deadline = Date.now() + 450000;
      try {
        await retry.retryBilling({ firestore, logger: functions.logger });
      } catch (error) {
        functions.logger.error("deleteAccount.billing_retry_failed", {
          code: error.code || "unavailable",
        });
      }
      await retry.resumeDeletions({
        firestore,
        deleteAccount: accountDeletion.deleteAccount,
        auth: admin.auth(),
        storageBucket: admin.storage().bucket(),
        logger: functions.logger,
        sendAlert: (request) =>
          require("./lib/deletionAlert").sendStuckDeletionAlert({
            sendEmail: sendViaResend,
            request,
            logger: functions.logger,
          }),
        deadline,
      });
      return null;
    })
  );

// ══════════════════════════════════════════════
// RATE LIMITER — per-user, Firestore-backed
// ══════════════════════════════════════════════

/** Delegates to helpers.pruneOldTimestamps — see helpers.js for docs. */
const _pruneOldTimestamps = helpers.pruneOldTimestamps;

/**
 * Checks if a user has exceeded the allowed number of calls within a window.
 * Uses a Firestore transaction to make the read-prune-write atomic so two
 * concurrent requests cannot both observe `recent.length === maxCalls - 1`
 * and both succeed (the pre-PR-C race window).
 *
 * Fail-closed: PR C (audit follow-up) changed the catch behaviour. The
 * rate limiter gates cost-sensitive AI invocations (analyzeFood / Text /
 * askGemini); a transient Firestore error must not silently grant
 * unlimited paid calls. Pre-PR-C this returned `false` (fail open) on
 * any error. Now returns `true` (treat as rate-limited) so the caller
 * surfaces a transient-error response instead of consuming Vertex
 * quota that the user has no record of.
 *
 * @param {string} uid - User ID
 * @param {string} action - Action name (e.g., "askGemini", "analyzeFood")
 * @param {number} maxCalls - Maximum calls allowed in the window
 * @param {number} windowMs - Time window in milliseconds
 * @returns {Promise<boolean>} true if rate limited (should block)
 */
/** Delegates to rateLimiter.isRateLimited — see rateLimiter.js for docs. */
async function isRateLimited(uid, action, maxCalls, windowMs, options) {
  return rateLimiter.isRateLimited(
    admin.firestore(),
    uid,
    action,
    maxCalls,
    windowMs,
    options
  );
}

// The MONTHLY SCAN QUOTA block stood here: a `SCAN_LIMITS` table, a
// `checkMonthlyQuota` wrapper, and their test exports. All of it was dead —
// superseded by the daily per-action quota in `lib/aiScanQuota.js` (F1b),
// which is what the AI endpoints actually call. See that module's header:
// it reads the old `{ count, month }` shape as zero precisely because this
// one stopped running.

/** Delegates to helpers.computeEffectiveTier — see helpers.js for docs. */
const _computeEffectiveTier = helpers.computeEffectiveTier;

/** Delegates to helpers.safeOriginForLog — origin-only redaction so
 *  structured logs never capture raw client-supplied URLs. */
const safeOriginForLog = helpers.safeOriginForLog;

/**
 * Checks and increments the user's monthly AI scan counter atomically.
 *
 * PR C (audit follow-up): pre-fix this function did read → calculate →
 * write across two RTTs (race window), AND the catch block returned
 * `{ allowed: true, remaining: 999, limit: 999 }` — a literal fail-open
 * on the cost-control boundary. Two breaks fixed here:
 *
 *   1. Wrapped in `runTransaction` so the read+write happens inside one
 *      Firestore lock. Concurrent requests serialise and cannot both
 *      observe `count === limit - 1` then both increment.
 *   2. Catch now returns `{ allowed: false, remaining: 0, ... }` —
 *      fail-closed. A transient Firestore error surfaces as a 429 to
 *      the client (with a translated "temporary limit" message in the
 *      caller). Better the user retries than we silently grant
 *      unlimited Vertex calls during a Firestore incident.
 *
 * The legacy fail-open behaviour is preserved as a configurable
 * `failOpen` parameter only for the test surface — production callers
 * never set it. Documented at function-level so audit reviewers can
 * see the override is for tests only.
 *
 * @param {string} uid - User ID
 * @returns {Promise<{allowed: boolean, remaining: number, limit: number, error?: string}>}
 */
// Pure helpers exported for unit-testability. Not part of the public
// Cloud Functions API; the underscore prefix marks them as
// implementation detail. When a functions/ test runner is wired
// (audit P0 #1 follow-up), tests should import these via
// `require("./index")` and exercise the predicates without booting
// Firestore.
exports._shouldApplyParticipantCount = _shouldApplyParticipantCount;
exports._pruneOldTimestamps = _pruneOldTimestamps;
exports._computeEffectiveTier = _computeEffectiveTier;

/**
 * Verifies a Firebase ID token from an Authorization header.
 *
 * Pass `{ checkRevoked: true }` for sensitive endpoints (account
 * deletion, payment write paths). Revocation check adds a
 * Firestore read per call (Firebase Admin SDK checks
 * `tokensValidAfterTime` on the user record), so it's gated to
 * the high-value endpoints rather than hot paths like
 * `analyzeFoodText`. Per security audit 2026-05-25 finding #3.
 *
 * @param {string} authHeader
 * @param {{ checkRevoked?: boolean }} [options]
 * @returns {Promise<{uid: string, email: string}>}
 */
async function verifyAuth(authHeader, options = {}) {
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    throw new Error("Unauthorized");
  }
  const token = authHeader.split("Bearer ")[1];
  const decoded = await admin
    .auth()
    .verifyIdToken(token, Boolean(options.checkRevoked));
  return { uid: decoded.uid, email: decoded.email || "" };
}

// ══════════════════════════════════════════════
// REMOTE KILL SWITCHES — Firestore-backed feature flags
// ══════════════════════════════════════════════

/**
 * Reads a boolean feature flag from `config/flags`. Flags default to ON —
 * missing doc or missing key returns `true` — so a freshly deployed
 * project without the doc still works. Operators disable a flag by writing
 * `{ [key]: false }` via Admin SDK or the Firebase Console, and the next
 * Cloud Function invocation sees the change without a redeploy.
 *
 * Cached for 60s per process to keep the Firestore read off the hot path
 * while still letting an incident responder flip a switch and see effect
 * within a minute.
 *
 * Per-flag failure policy (security audit 2026-05-25 finding #2):
 * a transient Firestore read failure has to pick between fail-open
 * (keep serving) and fail-closed (block to honour the kill-switch).
 * The right choice depends on the flag's purpose:
 *   - `fail-open` (default) — availability / performance toggles.
 *     A Firestore blip mustn't take down food scan because the
 *     flag itself is just a degrade-gracefully knob.
 *   - `fail-closed` — true kill-switches. An ops "disable feature X"
 *     incident response must NOT silently re-enable on a read blip.
 * `FLAG_POLICIES` declares the policy per known flag; unknown keys
 * default to `fail-open` (matches pre-audit behaviour for legacy
 * callers).
 *
 * @param {string} key
 * @returns {Promise<boolean>}
 */
const flagPolicies = lazyMod("./lib/flagPolicies");

const _flagCache = { value: null, at: 0 };
const FLAG_CACHE_MS = 60_000;
async function isFlagEnabled(key) {
  const now = Date.now();
  if (!_flagCache.value || now - _flagCache.at > FLAG_CACHE_MS) {
    try {
      const snap = await admin.firestore().doc("config/flags").get();
      _flagCache.value = snap.exists ? snap.data() : {};
      _flagCache.at = now;
    } catch (err) {
      const policy = flagPolicies.flagPolicyFor(key);
      console.error(
        `isFlagEnabled read failed (key=${key}, policy=${policy}):`,
        err.message
      );
      // Per-flag failure policy — see lib/flagPolicies.js for the
      // policy map and the audit rationale.
      return flagPolicies.fallbackForReadFailure(key);
    }
  }
  const v = _flagCache.value[key];
  return v === undefined ? true : Boolean(v);
}

// ══════════════════════════════════════════════
// ONBOARDING — bypasses security rules via Admin SDK
// ══════════════════════════════════════════════

const { validatePlanPayload } = require("./lib/validatePlanPayload");
const {
  sanitizeProgramState,
  programStateTooLarge,
} = require("./lib/programStateSanitizer");
const healthConsent = lazyMod("./lib/healthConsent");

/* A display name that trips the word filter is refused, as
   failed-precondition so the client can show the sentence
   (lib/objectionableText.js). The client refuses it first
   (src/lib/displayName.ts); this is the boundary a direct call meets. */
function assertDisplayNameAllowed(displayName) {
  const refusal = objectionableText.displayNameRefusal(displayName);
  if (refusal) {
    throw new functions.https.HttpsError("failed-precondition", refusal);
  }
}

/* The first-week journey every account is stamped with (App1, whole-app
   grill Q27). It was XB1's version 2 beside a comparison group stamped 1;
   the group, its share and its switch went with App1, and every account,
   older ones included, now takes this journey in the app. The stamp stays
   for the activation report (scripts/report-first-week-activation.js),
   which counts accounts stamped 2 apart from those set up before. */
const ONE_ACTIVATION_JOURNEY_VERSION = 2;

// Share usage analytics carried from setup (lib/setupAnalyticsChoice.js).
const setupAnalyticsChoice = lazyMod("./lib/setupAnalyticsChoice");
exports.completeOnboarding = functions
  .runWith(DEFAULT_HTTP_CAP)
  .https.onCall(async (data, context) => {
    if (!context.auth) {
      throw new functions.https.HttpsError("unauthenticated", "Auth required.");
    }
    const uid = context.auth.uid;
    // Setup's answers and agreements are one person's: a request sent after
    // someone else signed in on the phone names the first, and is refused.
    data = requestForAccount(data, uid, functions.https.HttpsError);
    // R1A-Deletion: callable-actor lock — deleting accounts cannot
    // (re-)onboard. The user doc would otherwise be recreated mid-cascade.
    await accountDeletionLocks.assertCallableActorNotDeleting(
      admin.firestore(),
      uid
    );

    // No verified-email check here: email accounts set up their plan first
    // and verify after. What a verified address protects is public content,
    // and that keeps its own checks (firestore.rules isEmailVerified() on
    // activities and space posts, and assertCallerEmailVerified in the
    // comment callables).

    // Rate limit: 5 onboarding attempts per 10 minutes
    const limited = await isRateLimited(uid, "onboarding", 5, 600_000);
    if (limited) {
      throw new functions.https.HttpsError(
        "resource-exhausted",
        "Too many attempts. Try again in a few minutes."
      );
    }

    try {
      // Validate required fields
      const {
        profileData: rawProfileData,
        programState,
        weekSchedule: rawWeekSchedule,
        onboardingPlatform,
        healthDataConsent: setupHealthConsent,
      } = data;
      // App1 Q55: setup's email opt-in, outside profileData so the profile
      // sanitiser never carries consent. Ticked, it is a yes to both emails
      // the toggle names, recorded below with the server's time; unticked,
      // nothing is recorded (absent already means no).
      const emailOptIn = emailConsent.readSetupEmailOptIn(data);
      if (emailOptIn.error) {
        throw new functions.https.HttpsError(
          "invalid-argument",
          emailOptIn.error
        );
      }
      // Share usage analytics turned off in setup, before the account
      // (the agreement's Turn off), outside profileData as the email
      // opt-in is (lib/setupAnalyticsChoice.js).
      const setupAnalytics = setupAnalyticsChoice.readSetupUsageAnalytics(data);
      if (setupAnalytics.error) {
        throw new functions.https.HttpsError(
          "invalid-argument",
          setupAnalytics.error
        );
      }
      if (
        onboardingPlatform !== undefined &&
        !activationBilling.validOnboardingPlatform(onboardingPlatform)
      ) {
        throw new functions.https.HttpsError(
          "invalid-argument",
          "Unsupported onboarding platform."
        );
      }
      if (
        !rawProfileData ||
        typeof rawProfileData !== "object" ||
        Array.isArray(rawProfileData)
      ) {
        throw new functions.https.HttpsError(
          "invalid-argument",
          "profileData is required."
        );
      }
      if (!programState || typeof programState !== "object") {
        throw new functions.https.HttpsError(
          "invalid-argument",
          "programState is required."
        );
      }
      // Priv1 call 1: setup asks for the agreement to store health details
      // before its first body question, and the plan is not saved without
      // it. The app cannot send a plan without it; a build from before the
      // question is told to update (lib/healthConsent.js). Checked once the
      // request's shape is, and before anything is read or written.
      healthConsent.assertSetupHealthConsent(
        setupHealthConsent,
        functions.https.HttpsError
      );

      // Allow-list + per-field sanitise. Unknown fields, off-allowlist
      // photoURL schemes, out-of-range numbers etc. are dropped to
      // undefined and never reach the Firestore write — closes the
      // stored-data surface from PR audit. The returned object is a
      // *new* object; we use it instead of mutating rawProfileData so
      // any later reads of `rawProfileData` see the original shape.
      const profileData = profileSanitizer.sanitizeProfileData(rawProfileData);

      // Loud-drop: a field the client sent that is neither allow-listed nor
      // server-managed was SILENTLY dropped — almost always a new profile
      // field someone forgot to add to profileSanitizer's allow-list. Surface
      // it in logs instead of losing the write quietly (ADR-0005).
      const droppedOnboardingFields =
        profileSanitizer.findUnexpectedProfileFields(rawProfileData);
      if (droppedOnboardingFields.length > 0) {
        console.warn("completeOnboarding.unexpected_dropped_fields", {
          uid,
          fields: droppedOnboardingFields,
        });
      }

      // The display name is public (profile, feed, spaces, leaderboards), so
      // the word filter that covers posts and comments covers it too.
      assertDisplayNameAllowed(profileData.displayName);

      // Required-field gate runs AFTER sanitise — a value that failed
      // its validator is now `undefined` here, which surfaces as
      // "Missing required field" rather than a more specific error.
      // That's deliberate: the client's required-field UI already
      // prevented the empty case, so a request that hits this branch
      // is either an out-of-range value (which we want to reject) or
      // a malicious caller (who shouldn't get diagnostic detail).
      //
      // The age comes as a year of birth (App1, grill Q57), from which it is
      // worked out when it is read. A year the sanitiser refused (under 18)
      // fails here as a missing year. Nothing derived from it is stored: the
      // year is the one copy of the fact (Q21).
      //
      // `sex` is not required: setup sends it only for an answer of female
      // or male, and "Prefer not to say" sends none (owner, 22 November
      // 2026). The app's maths take the midpoint of the two figures for
      // an account without one (`src/lib/sex.ts`).
      const requiredFields = [
        "weightKg",
        "heightCm",
        "birthYear",
        "activityLevel",
      ];
      for (const field of requiredFields) {
        if (
          profileData[field] === undefined ||
          profileData[field] === null ||
          profileData[field] === ""
        ) {
          throw new functions.https.HttpsError(
            "invalid-argument",
            `Missing required field: ${field}`
          );
        }
      }

      // P0-4: v7 plan-payload gate, on every setup as on every plan
      // save (configurePlan). The sanitiser already validates structural
      // shape of weekSchedule; this layer pins the cross-document
      // invariants the sanitiser can't see (schema versions present,
      // runMode/raceGoal consistency, runDay status enum, no UTC ISO
      // leaks). A payload without a week schedule, which only a client
      // from before v7 sent, is refused here (Compat1).
      const effectiveWeekSchedule = Array.isArray(rawWeekSchedule)
        ? rawWeekSchedule
        : profileData.weekSchedule;
      const errors = validatePlanPayload({
        profileData,
        programState,
        weekSchedule: effectiveWeekSchedule,
      });
      if (errors.length > 0) {
        throw new functions.https.HttpsError(
          "invalid-argument",
          `Invalid plan payload: ${errors.join("; ")}`
        );
      }

      // Force correct ownership + subscription tier. These overwrite
      // any sanitiser-passing values from the input — they're
      // server-managed regardless of what the client sent. The tier is
      // "free" for an account that has none yet; one billing has already
      // set is left alone below, as configurePlan leaves it, so setup
      // cannot downgrade a Pro account until the next store sync.
      profileData.uid = uid;
      profileData.subscriptionTier = "free";
      profileData.onboardingComplete = true;

      const db = admin.firestore();

      // Check if profile already exists (preserve createdAt on update).
      //
      // No trial is granted here. Sub1a pin 3, as written and as the owner
      // confirmed: the 7-day trial starts ONLY when the user taps Start
      // Pro trial on the offer page — the App Store introductory offer or
      // Stripe `trial_period_days`, with a payment method captured up
      // front — and it converts unless they cancel. New accounts start on
      // the free tier. A client-sent `trialExpiresAt` is stripped either way
      // (firestore.rules pins it null on create). Profiles that still
      // carry an expiry from the earlier onboarding grant keep their Pro
      // until it lapses (`computeEffectiveTier`) and are refused a second
      // trial at checkout (`checkoutTrial.js`).
      const userRef = db.collection("users").doc(uid);
      delete profileData.trialExpiresAt;

      // P0-4: atomic write so profile + programState land
      // together. Pre-P0-4 wrote them sequentially; if the second
      // write failed, the user was left with a hydrated profile but no
      // programState — onboarding completed flag set, but Programme
      // tab crashed on its first render. A transaction commits both or
      // neither and protects the first-commit cohort marker from retries.
      const programRef = userRef.collection("programState").doc("current");
      // The public profile carries the name every other person sees. The
      // app writes it too (Onboarding.tsx), best-effort, and a copy that
      // failed left "Athlete" in every feed, space and board; written here,
      // it lands with the profile. Merged, so sign-up's photo and the
      // streak mirror stay, and the name only when one was sent.
      const publicRef = userRef.collection("public").doc("profile");
      const publicName =
        typeof profileData.displayName === "string" && profileData.displayName
          ? profileData.displayName
          : null;
      // Allow-list the programState doc before persisting. validatePlanPayload
      // gates SHAPE; this strips arbitrary
      // top-level fields a client could inject into its own programState doc.
      const onbProgram = sanitizeProgramState(programState);
      healthConsent.assertPlanHealthConsent(
        onbProgram.value,
        setupHealthConsent,
        functions.https.HttpsError
      );
      if (onbProgram.dropped.length > 0) {
        functions.logger.warn(
          "completeOnboarding.programState_dropped_fields",
          {
            uid,
            dropped: onbProgram.dropped,
          }
        );
      }
      if (programStateTooLarge(onbProgram.value)) {
        throw new functions.https.HttpsError(
          "invalid-argument",
          "programState is too large."
        );
      }
      await db.runTransaction(async (transaction) => {
        const existing = await transaction.get(userRef);
        const publicSnap = await transaction.get(publicRef);
        const existingData = existing.exists ? existing.data() : {};
        // Setup builds a plan only for an account whose setup is not
        // finished (A6). The app reads the account before it sends, and
        // keeps a plan it finds; this holds the rule for a profile copy from
        // before the plan (made on another phone, or kept in a cache) and
        // for two phones finishing at once. Read in the transaction, so only
        // one of two can build. A programme stored beside a profile that
        // does not say setup finished is rebuilt here, with the flag, so
        // that account reaches Home instead of being sent back to setup.
        if (existingData.onboardingComplete === true) {
          throw new functions.https.HttpsError(
            "already-exists",
            "This account already has a plan."
          );
        }
        const nextProfileData = { ...profileData };
        // Another device can accept newer wording while setup is open.
        // The transaction preserves that answer and its original date.
        const agreed = existingData.healthDataConsent;
        if (
          !healthConsent.hasCurrentHealthConsent(agreed) ||
          agreed.version <= setupHealthConsent.version
        ) {
          nextProfileData.healthDataConsent = healthConsent.healthConsentRecord(
            admin.firestore.FieldValue.serverTimestamp(),
            setupHealthConsent
          );
        }

        // The account's first and only setup: when it finished, the sport
        // it began with and the journey, which stays stamped, always 2, for
        // the activation report.
        nextProfileData.onboardingCompletedAt =
          admin.firestore.FieldValue.serverTimestamp();
        nextProfileData.onboardingSport = activationSport(
          nextProfileData.athleteType
        );
        // App1 Q17: an account set up from here on has its launch numbers
        // kept (lib/launchMilestones). Empty until its first counted
        // session; an older account never gets one, so its next session is
        // not taken for its first.
        nextProfileData.launchMilestones = {};
        nextProfileData.activationJourneyVersion =
          ONE_ACTIVATION_JOURNEY_VERSION;
        if (onboardingPlatform) {
          nextProfileData.onboardingPlatform = onboardingPlatform;
        }
        // The account's own answer, if it has one, stands.
        const usageAnalytics = setupAnalyticsChoice.usageAnalyticsToWrite(
          setupAnalytics.answer,
          existingData
        );
        if (usageAnalytics !== undefined) {
          nextProfileData.usageAnalytics = usageAnalytics;
        }
        if (emailOptIn.optIn) {
          const consent = emailConsent.applyEmailConsent(
            existingData.emailConsent,
            { weeklyReview: true, winBack: true },
            {
              via: "setup",
              wording: emailOptIn.wording,
              at: admin.firestore.FieldValue.serverTimestamp(),
            }
          );
          if (consent.changed.length > 0) {
            nextProfileData.emailConsent = consent.next;
          }
        }
        if (existing.exists) {
          delete nextProfileData.createdAt;
          if (existingData.subscriptionTier !== undefined) {
            delete nextProfileData.subscriptionTier;
          }
        } else {
          nextProfileData.createdAt =
            admin.firestore.FieldValue.serverTimestamp();
        }

        // The starter goal is sent whole too (raceGoalWrite.js).
        if (nextProfileData.starterGoal !== undefined) {
          nextProfileData.starterGoal = wholeStarterGoal(
            nextProfileData.starterGoal,
            existingData.starterGoal,
            admin.firestore.FieldValue.delete()
          );
        }
        const storedRaceGoal = existingData.raceGoal;
        const raceGoalAfter =
          nextProfileData.raceGoal !== undefined
            ? nextProfileData.raceGoal
            : storedRaceGoal;
        if (existing.exists) {
          transaction.set(
            userRef,
            nextProfileData.raceGoal !== undefined
              ? {
                  ...nextProfileData,
                  raceGoal: wholeRaceGoal(
                    nextProfileData.raceGoal,
                    storedRaceGoal,
                    admin.firestore.FieldValue.delete()
                  ),
                }
              : nextProfileData,
            { merge: true }
          );
        } else {
          transaction.set(userRef, nextProfileData);
        }
        transaction.set(
          publicRef,
          {
            uid,
            ...(publicSnap.exists &&
              raceIdentityIsStale(
                publicSnap.data().trainingForSpaceId,
                raceGoalAfter
              ) && { trainingForSpaceId: null }),
            ...(publicName && {
              displayName: publicName,
              // searchUsers matches on this; the app's onboarding copy left
              // it out, so a new account was not found by name.
              displayNameLower: publicName.toLowerCase(),
            }),
            ...(typeof nextProfileData.athleteType === "string" && {
              athleteType: nextProfileData.athleteType,
            }),
            ...(!publicSnap.exists && {
              currentStreak: 0,
              longestStreak: 0,
              createdAt: admin.firestore.FieldValue.serverTimestamp(),
            }),
          },
          { merge: true }
        );
        transaction.set(programRef, onbProgram.value);
      });

      return { success: true };
    } catch (err) {
      // Re-throw HttpsError as-is (validation errors, etc.)
      if (err instanceof functions.https.HttpsError) {
        throw err;
      }
      console.error("completeOnboarding error:", {
        uid,
        message: err.message,
        stack: err.stack,
      });
      throw new functions.https.HttpsError(
        "internal",
        "Failed to complete onboarding."
      );
    }
  });

// ══════════════════════════════════════════════
// CONFIGURE PLAN — atomic plan rebuild for existing users (P0-4)
// ══════════════════════════════════════════════
//
// Backend half of the Configure Plan wizard (P0-9). The client runs
// `planBuilder(draft)` locally on Confirm, then sends the result
// here; this CF validates it via the same `validatePlanPayload`
// gate used by completeOnboarding and atomically writes both
// documents.
//
// Why a Cloud Function instead of a client batch write:
//   - Same Firestore-rules-bypass rationale as completeOnboarding —
//     `weekSchedule`, `programSchemaVersion`, and `runDays` may all
//     end up rule-restricted to server writes.
//   - The validator MUST run on the trusted side. Client preflight
//     gives fast UX errors; the CF is the authoritative gate.
//   - Atomic commit matches onboarding's contract — a partial
//     write would leave the user with mismatched profile + program
//     state, which is exactly the corruption the v7 spec exists to
//     prevent.
//
// Payload shape: `{ profileUpdates, programState, weekSchedule,
// baseProgramState, baseProfile }`, the last two being the plan and
// profile the save was built on.
// `profileUpdates` is a PARTIAL profile patch (the output of
// `planBuilder().profileUpdates`), not a full profile — Configure
// Plan is an edit operation, not a create. Existing fields on
// `users/{uid}` outside the patch are preserved via `merge: true`.
exports.configurePlan = functions
  .runWith(DEFAULT_HTTP_CAP)
  .https.onCall(async (data, context) => {
    if (!context.auth) {
      throw new functions.https.HttpsError("unauthenticated", "Auth required.");
    }
    const uid = context.auth.uid;
    // A plan is built for one account, sometimes while its last sets are
    // still being read: never saved to another that signed in meanwhile.
    data = requestForAccount(data, uid, functions.https.HttpsError);

    // R1A-Deletion: callable-actor lock. A completed deletion can leave an
    // already-issued ID token valid for up to ~1h, and the Admin batch
    // below bypasses Firestore rules — so without this a deleting or
    // tombstoned account could recreate users/{uid} + programState/current.
    // Reject BEFORE the rate-limit write and before any Admin write, and
    // OUTSIDE the try so the structured deletion error (account-deleting /
    // account-deleted) reaches the client unchanged instead of being
    // remapped to "internal" (matches completeOnboarding).
    await accountDeletionLocks.assertCallableActorNotDeleting(
      admin.firestore(),
      uid
    );

    // Every Lift plan and Run plan save comes through here, not only the
    // setup wizard it was first written for, so the onboarding envelope
    // (5 in 10 minutes) refused a person's sixth settings change in a
    // row. 30 in 10 minutes is more than a person makes and still bounds
    // a scripted client.
    const limited = await isRateLimited(uid, "configurePlan", 30, 600_000);
    if (limited) {
      throw new functions.https.HttpsError(
        "resource-exhausted",
        "Too many attempts. Try again in a few minutes."
      );
    }

    try {
      const {
        profileUpdates: rawProfileUpdates,
        programState,
        weekSchedule: rawWeekSchedule,
      } = data;

      if (
        !rawProfileUpdates ||
        typeof rawProfileUpdates !== "object" ||
        Array.isArray(rawProfileUpdates)
      ) {
        throw new functions.https.HttpsError(
          "invalid-argument",
          "profileUpdates is required."
        );
      }
      if (!programState || typeof programState !== "object") {
        throw new functions.https.HttpsError(
          "invalid-argument",
          "programState is required."
        );
      }

      // Reuse the onboarding sanitiser — the field set is a subset of
      // what onboarding accepts, so anything that's safe to write on
      // first-time onboarding is safe to write on a plan rebuild.
      // Unknown fields drop to undefined; the resulting object is the
      // patch that lands on Firestore via merge: true.
      const profileUpdates =
        profileSanitizer.sanitizeProfileData(rawProfileUpdates);

      // Loud-drop: same forgotten-field guard as onboarding (ADR-0005).
      const droppedPlanFields =
        profileSanitizer.findUnexpectedProfileFields(rawProfileUpdates);
      if (droppedPlanFields.length > 0) {
        console.warn("configurePlan.unexpected_dropped_fields", {
          uid,
          fields: droppedPlanFields,
        });
      }

      // The sanitiser lets displayName through here as on onboarding, so a
      // patch carrying one meets the same word filter.
      assertDisplayNameAllowed(profileUpdates.displayName);

      // Configure Plan is always a v7 path — no legacy bypass. The
      // client must send a valid plan; nothing else makes sense for
      // this endpoint. weekSchedule may arrive top-level or inside
      // profileUpdates, same as onboarding.
      const effectiveWeekSchedule = Array.isArray(rawWeekSchedule)
        ? rawWeekSchedule
        : profileUpdates.weekSchedule;
      const errors = validatePlanPayload({
        profileData: profileUpdates,
        programState,
        weekSchedule: effectiveWeekSchedule,
      });
      if (errors.length > 0) {
        throw new functions.https.HttpsError(
          "invalid-argument",
          `Invalid plan payload: ${errors.join("; ")}`
        );
      }

      // Server-managed fields — Configure Plan must never let the
      // client rewrite ownership, subscription, or onboarding state.
      delete profileUpdates.uid;
      delete profileUpdates.subscriptionTier;
      delete profileUpdates.onboardingComplete;
      delete profileUpdates.trialExpiresAt;
      delete profileUpdates.createdAt;

      const db = admin.firestore();
      const userRef = db.collection("users").doc(uid);
      const programRef = userRef.collection("programState").doc("current");
      const publicRef = userRef.collection("public").doc("profile");
      // The race goal is sent whole, and the chip naming it goes with it
      // (raceGoalWrite.js).
      const withRaceGoal = (patch, storedProfile, publicSnap, write) => {
        const stored = storedProfile.raceGoal;
        const after = "raceGoal" in patch ? patch.raceGoal : stored;
        write(userRef, {
          ...patch,
          ...("raceGoal" in patch && {
            raceGoal: wholeRaceGoal(
              patch.raceGoal,
              stored,
              admin.firestore.FieldValue.delete()
            ),
          }),
          // The starter goal is sent whole too (raceGoalWrite.js).
          ...("starterGoal" in patch && {
            starterGoal: wholeStarterGoal(
              patch.starterGoal,
              storedProfile.starterGoal,
              admin.firestore.FieldValue.delete()
            ),
          }),
        });
        if (
          publicSnap.exists &&
          raceIdentityIsStale(publicSnap.data().trainingForSpaceId, after)
        ) {
          write(publicRef, { trainingForSpaceId: null });
        }
      };

      // Allow-list the programState doc before persisting (same rationale as
      // completeOnboarding) — validatePlanPayload above gates shape but never
      // strips unknown top-level keys.
      const cfgProgram = sanitizeProgramState(programState);
      if (cfgProgram.dropped.length > 0) {
        functions.logger.warn("configurePlan.programState_dropped_fields", {
          uid,
          dropped: cfgProgram.dropped,
        });
      }
      if (programStateTooLarge(cfgProgram.value)) {
        throw new functions.https.HttpsError(
          "invalid-argument",
          "programState is too large."
        );
      }

      // Atomic — same rationale as completeOnboarding above. The
      // profile patch and programState rebuild commit together or
      // not at all, against the plan and profile the save was built on:
      // `baseProgramState` (null when there was no plan) and
      // `baseProfile`. Every save the app makes sends both; one without,
      // which only a client from before the baseline sent, is refused
      // (Compat1, 19 December 2026).
      const base = Object.prototype.hasOwnProperty.call(
        data,
        "baseProgramState"
      )
        ? data.baseProgramState
        : undefined;
      if (
        base === undefined ||
        (base !== null &&
          (!base ||
            typeof base !== "object" ||
            Array.isArray(base) ||
            programStateTooLarge(base))) ||
        !data.baseProfile ||
        typeof data.baseProfile !== "object" ||
        Array.isArray(data.baseProfile)
      ) {
        throw new functions.https.HttpsError(
          "invalid-argument",
          "A valid plan baseline is required."
        );
      }
      try {
        await db.runTransaction(async (transaction) => {
          const [currentPlan, currentProfile, currentPublic] =
            await Promise.all([
              transaction.get(programRef),
              transaction.get(userRef),
              transaction.get(publicRef),
            ]);
          if (!!base !== currentPlan.exists) throw new ProgrammeConflictError();
          // The direct-write transition stamp is a Firestore Timestamp.
          // Its callable JSON representation differs from the live object.
          // It describes that earlier write and is not a plan field.
          const baseline = { ...base };
          const live = currentPlan.data() || {};
          delete baseline.planTransitionAt;
          delete live.planTransitionAt;
          const next = base
            ? mergeChangedFields(baseline, cfgProgram.value, live)
            : cfgProgram.value;
          // An earlier app rebuilds the week without the pause. Never
          // replace a paused week with its full workouts in that case.
          // This capability flag cannot grant the health agreement.
          if (
            live.runPlan?.pause &&
            data.supportsTrainingPause !== true &&
            !sameStoredValue(live.runPlan.pause, next.runPlan?.pause)
          ) {
            throw new functions.https.HttpsError(
              "failed-precondition",
              "Update Tropos before editing a plan with training on hold."
            );
          }
          // A legacy rebuild omits the past days on hold. They remain
          // part of the streak even after the active pause has ended.
          if (
            Array.isArray(live.runsOff) &&
            live.runsOff.length &&
            (!Array.isArray(next.runsOff) || !next.runsOff.length)
          )
            next.runsOff = live.runsOff;
          healthConsent.assertPlanHealthConsent(
            next,
            currentProfile.data()?.healthDataConsent,
            functions.https.HttpsError
          );
          const before = Object.fromEntries(
            Object.keys(profileUpdates).map((key) => [
              key,
              data.baseProfile[key],
            ])
          );
          const merged = mergeChangedFields(
            before,
            profileUpdates,
            currentProfile.data() || {}
          );
          const patch = Object.fromEntries(
            Object.keys(profileUpdates).map((key) => [key, merged[key]])
          );
          withRaceGoal(
            patch,
            currentProfile.data() || {},
            currentPublic,
            (ref, value) => transaction.set(ref, value, { merge: true })
          );
          transaction.set(programRef, { ...next, updatedAt: Date.now() });
        });
      } catch (error) {
        if (error instanceof ProgrammeConflictError)
          throw new functions.https.HttpsError(
            "failed-precondition",
            error.message
          );
        throw error;
      }

      return { success: true };
    } catch (err) {
      if (err instanceof functions.https.HttpsError) {
        throw err;
      }
      console.error("configurePlan error:", {
        uid,
        message: err.message,
        stack: err.stack,
      });
      throw new functions.https.HttpsError(
        "internal",
        "Failed to configure plan."
      );
    }
  });

// ══════════════════════════════════════════════
// PROGRAMME COMMAND BOUNDARY (packet 18)
// One server transaction is the authority for every mutation of
// users/{uid}/programState/current. The client sends a small, validated intent
// (a command) — never a whole ProgramState or a generic patch. The transaction
// reads receipt + ProgramState + profile + deletion ledger + tombstone BEFORE
// any write, so two concurrent commands (each retried against the latest
// committed state) both survive, and a deletion that begins mid-flight leaves
// no partial write. commandId is the idempotency key: a durable receipt makes a
// retried offline / timed-out command a no-op.
// ══════════════════════════════════════════════

exports.applyProgramCommand = functions
  .runWith(DEFAULT_HTTP_CAP)
  .https.onCall(async (data, context) => {
    if (!context.auth) {
      throw new functions.https.HttpsError("unauthenticated", "Auth required.");
    }
    const uid = context.auth.uid;
    // A callable obtains its token asynchronously on the client. A queued
    // command must never execute under an account switched in during that
    // await, so every command comes as `{ command, expectedUid }` and runs
    // only for that account. A bare command, which only a client from before
    // the account check sent, is refused (Compat1, 19 December 2026).
    if (
      !data ||
      typeof data !== "object" ||
      Array.isArray(data) ||
      !Object.prototype.hasOwnProperty.call(data, "expectedUid")
    ) {
      throw new functions.https.HttpsError(
        "invalid-argument",
        "A programme command must name its account."
      );
    }
    if (data.expectedUid !== uid) {
      throw new functions.https.HttpsError(
        "cancelled",
        "Programme command belongs to another account."
      );
    }
    const firestore = admin.firestore();

    // R1A-Deletion: callable-actor lock OUTSIDE the try so its structured
    // account-deleting / account-deleted HttpsError reaches the client intact.
    await accountDeletionLocks.assertCallableActorNotDeleting(firestore, uid);

    // After the deletion lock — the limiter WRITES rateLimits/{uid}_…, and a
    // deleting account must receive no new server writes. Before the
    // transaction, so a flood never opens one. The ceiling is an abuse
    // bound, not a pacing rule: one command every five seconds for ten
    // minutes, against a client whose offline outbox replays at most 50.
    if (await isRateLimited(uid, "applyProgramCommand", 120, 600_000)) {
      throw new functions.https.HttpsError(
        "resource-exhausted",
        "Too many programme changes at once. Wait a moment and try again."
      );
    }

    try {
      // The command inside the account-bound wrapper checked above. The
      // outbox keeps commands bare and wraps each one as it is sent, so a
      // command queued offline lands in the same shape.
      //
      // Once this read was `data.command` while every client sent the
      // command bare, so every command failed `invalid-argument`, from
      // 314f9c61 until #127ac38 surfaced it as "Couldn't save that set."
      // programCommandEnvelope.cross runs the real sender into this read so
      // the two cannot part again.
      const command = programCommands.assertClientProgramCommand(data.command);

      // Computed once (not inside the transaction) so a contention retry
      // re-applies the SAME timestamp — the receipt, updatedAt, and any
      // date-derived workout field are identical across retries.
      const now = Date.now();
      const { duplicate, committedUpdatedAt } =
        await programCommandTransaction.runProgramCommandTransaction({
          firestore,
          uid,
          command,
          now,
        });

      return {
        commandId: command.commandId,
        duplicate,
        updatedAt: committedUpdatedAt,
      };
    } catch (error) {
      // Preserve structured HttpsError (unauthenticated / failed-precondition /
      // invalid-argument / account-deleting|deleted); map the pure reducer's
      // ProgramCommandError via its own httpsCode; only then fall back to
      // internal. Never flatten a known HttpsError.
      if (error instanceof functions.https.HttpsError) {
        throw error;
      }
      if (programCommands.isProgramCommandError(error)) {
        throw new functions.https.HttpsError(error.httpsCode, error.message);
      }
      functions.logger.error("applyProgramCommand error", {
        uid,
        message: error && error.message,
      });
      throw new functions.https.HttpsError(
        "internal",
        "Failed to apply programme command."
      );
    }
  });

// ══════════════════════════════════════════════
// EXISTING — analyzeFood
// ══════════════════════════════════════════════

// Permission before food goes to AI — shared by analyzeFood and
// analyzeFoodText. See lib/aiConsent.js.
const aiConsent = lazyMod("./lib/aiConsent");
// The optional detail typed on a photo's result (Mob2, call 3).
const foodPhotoDetail = lazyMod("./lib/foodPhotoDetail");

exports.analyzeFood = functions
  .runWith({ ...DEFAULT_HTTP_CAP, memory: "512MB", timeoutSeconds: 60 })
  .https.onRequest((req, res) => {
    corsForAiEndpoints(req, res, async (corsError) => {
      if (corsError) {
        res.status(403).json({ error: "Origin not allowed" });
        return;
      }
      // The scan this request was counted as, once it has been: a failure
      // on the service's side after that gives it back (aiScanQuota).
      let charge = null;
      const failScan = async (modelStatus) => {
        // Nothing charged yet is nothing used; a charge is used unless it
        // is given back.
        const refunded =
          !charge ||
          (aiScanQuota.isServiceFailure(modelStatus) &&
            (await aiScanQuota.refundDailyAiQuota(admin.firestore(), charge)));
        const failed = aiScanQuota.failedScanResponse(modelStatus, {
          refunded,
        });
        res.status(failed.status).json(failed.body);
      };
      try {
        if (req.method !== "POST") {
          res.status(405).json({ error: "Method not allowed" });
          return;
        }

        let authUser;
        try {
          authUser = await verifyAuth(req.headers.authorization);
        } catch (_) {
          res.status(401).json({ error: "Unauthorized" });
          return;
        }

        // R1A-Deletion: actor lock. analyzeFood writes scanUsage/{uid}
        // and rateLimits/{uid}_analyzeFood (server-only, system-writer
        // class), so a deleting account must be rejected before any
        // write. HTTPS response uses 409 Conflict to distinguish from
        // auth/quota errors.
        try {
          await accountDeletionLocks.assertCallableActorNotDeleting(
            admin.firestore(),
            authUser.uid
          );
        } catch (err) {
          if (err.details && err.details.errorCode) {
            res
              .status(409)
              .json({ error: err.message, errorCode: err.details.errorCode });
          } else {
            throw err;
          }
          return;
        }

        // Permission before food goes to AI: an account that has turned
        // AI analysis off is refused here (failed-precondition, reason
        // "ai-analysis-disabled"), ahead of the kill switch, the rate
        // limit and the quota, so a refusal costs it nothing.
        if (
          await aiConsent.refuseUnlessAiAllowed(
            admin.firestore(),
            authUser.uid,
            res
          )
        ) {
          return;
        }

        // Remote kill switch — operators flip `geminiEnabled=false` in
        // config/flags to cut off scans instantly if costs spike or
        // Vertex AI is returning bad data. Checked before rate limit so
        // disabled-state requests don't eat a user's quota window.
        if (!(await isFlagEnabled("geminiEnabled"))) {
          res.status(503).json({
            error:
              "AI food scan is temporarily unavailable. Use manual entry instead.",
          });
          return;
        }

        // Rate limit: 10 image analyses per 10 minutes
        const limited = await isRateLimited(
          authUser.uid,
          "analyzeFood",
          10,
          600_000
        );
        if (limited) {
          res.status(429).json({
            error:
              "Rate limit reached. Wait a few minutes before analysing more food.",
          });
          return;
        }

        // The request is checked BEFORE the quota, because the quota check
        // spends a scan (checkDailyAiQuota increments as it checks), and a
        // malformed request would otherwise cost one of the day's scans and
        // then be refused.
        const { imageBase64 } = req.body || {};
        if (!imageBase64) {
          res.status(400).json({ error: "No image provided" });
          return;
        }
        // Cap input size to prevent token-cost inflation. A normal
        // compressed food photo is well under this ceiling; the limit
        // blocks padding the payload toward the 10MB request size purely
        // to inflate Vertex token cost within an otherwise-legitimate
        // quota.
        if (typeof imageBase64 !== "string" || imageBase64.length > 5000000) {
          res.status(400).json({ error: "Image too large" });
          return;
        }
        // An optional few words typed on the photo's result, sent with
        // the same photo: checked here, before the quota, like the image.
        // See lib/foodPhotoDetail.js for how it reaches the model.
        const photoDetail = foodPhotoDetail.readFoodDetail(
          (req.body || {}).detail
        );
        if ("error" in photoDetail) {
          res.status(400).json({ error: photoDetail.error });
          return;
        }

        // The day's AI reads: one allowance for photos and typed meals,
        // DAILY_LIMITS in lib/aiScanQuota.js (free 0). Fails closed, with
        // an answer that says to try again rather than that the reads are
        // used up.
        const quota = await aiScanQuota.checkDailyAiQuota(admin.firestore(), {
          uid: authUser.uid,
        });
        if (!quota.allowed) {
          const refused = aiScanQuota.refusedQuotaResponse(quota);
          res.status(refused.status).json(refused.body);
          return;
        }

        charge = { uid: authUser.uid, dayKey: quota.dayKey };

        const projectId = process.env.GCLOUD_PROJECT;
        const accessToken = await admin.credential
          .applicationDefault()
          .getAccessToken();

        // The no-food sentence is a CONTRACT with the client: the exact
        // foodName "No food detected" is in the client's GENERIC_AI_NAMES
        // filter (src/lib/aiFoodIdentification.ts), and empty items make
        // isEmptyAiFoodResult true — either signal routes the scan into
        // the modal's "No food detected" failure beat. Without this
        // sentence the model improvises on non-food photos ("Two people",
        // "A desk") with hallucinated macros that sail through the name
        // filter and render as a real result. Pinned by
        // aiFoodIdentification.test.ts (promptContract) — reword BOTH
        // ends together or the pin fails.
        const prompt =
          'Analyze this food image and provide nutritional estimates. Return ONLY a valid JSON object with this exact format, no other text: {"foodName": "name of the food/meal", "items": [{"name": "item name", "portionSize": "estimated portion", "calories": 0, "protein": 0, "carbs": 0, "fat": 0}], "totalCalories": 0, "totalProtein": 0, "totalCarbs": 0, "totalFat": 0, "confidence": "high/medium/low"}' +
          ' If the image shows food packaging or a nutrition label, estimate from the label instead. If the image does not contain any food, drink, or food packaging, return exactly: {"foodName": "No food detected", "items": [], "totalCalories": 0, "totalProtein": 0, "totalCarbs": 0, "totalFat": 0, "confidence": "high"}';

        const url = foodModelUrl(projectId);

        const response = await fetch(url, {
          method: "POST",
          signal: AbortSignal.timeout(45_000),
          headers: {
            Authorization: "Bearer " + accessToken.access_token,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(
            foodPhotoDetail.withFoodDetail(
              {
                contents: [
                  {
                    role: "user",
                    parts: [
                      { text: prompt },
                      {
                        inlineData: {
                          mimeType: "image/jpeg",
                          data: imageBase64,
                        },
                      },
                    ],
                  },
                ],
                // The model and its settings: lib/foodModel.js. A busy
                // multi-item plate costs ~60 output tokens per item, and
                // the model's thinking counts against the same cap, so the
                // cap has headroom: a response cut off mid-JSON fails the
                // parse below and charges the user's rate-limit slot for a
                // 500.
                generationConfig: foodGenerationConfig(),
              },
              photoDetail.detail
            )
          ),
        });

        // A refusal can come back as a page rather than JSON (a wrong host
        // answers with Google's HTML 404), so the body is read leniently:
        // the status is what says who refused, and it must survive a body
        // that is not JSON. A 200 that is not JSON fails as unreadable.
        const data = await response.json().catch(() => null);
        // 2026-05-26 audit PR 4 (finding #10) — success-path full-body
        // log dropped; structural-metadata log on the error path only.
        if (!response.ok) {
          console.error(
            "Vertex AI error:",
            redactVertexResponse(data, { httpStatus: response.status })
          );
          await failScan(response.status);
          return;
        }
        functions.logger.info("analyzeFood.usage", vertexUsage(data));

        // The answer's text parts, the model's thinking left out.
        const responseText = foodResponseText(data);
        if (responseText === null) {
          console.error(
            "Unexpected response format:",
            redactVertexResponse(data, { httpStatus: response.status })
          );
          await failScan();
          return;
        }

        const cleaned = responseText
          .replace(/```json\n?/g, "")
          .replace(/```\n?/g, "")
          .trim();
        // The fence-strip handles ```json wrappers but not leading
        // prose ("Here is the analysis: {…}"). Fall back to the
        // outermost {...} span before giving up — a real truncation
        // (no closing brace) still fails, as it should.
        let nutrition;
        try {
          nutrition = JSON.parse(cleaned);
        } catch (parseErr) {
          const braced = cleaned.match(/\{[\s\S]*\}/);
          if (!braced) throw parseErr;
          nutrition = JSON.parse(braced[0]);
        }

        const sanitized = sanitizeFoodAnalysisResponse(nutrition);
        if (!sanitized) {
          console.error("Invalid food image analysis payload shape");
          await failScan();
          return;
        }

        res.status(200).json(sanitized);
      } catch (error) {
        console.error("Error analyzing food:", error);
        // An answer that would not parse is the service's failure too.
        if (charge) await failScan();
        else res.status(500).json({ error: "Failed to analyze food image" });
      }
    });
  });

// ══════════════════════════════════════════════
// AI TEXT FOOD PARSING (Pro feature)
// ══════════════════════════════════════════════

exports.analyzeFoodText = functions
  .runWith(DEFAULT_HTTP_CAP)
  .https.onRequest((req, res) => {
    corsForAiEndpoints(req, res, async (corsError) => {
      if (corsError) {
        res.status(403).json({ error: "Origin not allowed" });
        return;
      }
      // As in analyzeFood: a service failure after the scan was counted
      // gives it back.
      let charge = null;
      const failScan = async (modelStatus) => {
        // Nothing charged yet is nothing used; a charge is used unless it
        // is given back.
        const refunded =
          !charge ||
          (aiScanQuota.isServiceFailure(modelStatus) &&
            (await aiScanQuota.refundDailyAiQuota(admin.firestore(), charge)));
        const failed = aiScanQuota.failedScanResponse(modelStatus, {
          refunded,
        });
        res.status(failed.status).json(failed.body);
      };
      try {
        if (req.method !== "POST") {
          res.status(405).json({ error: "Method not allowed" });
          return;
        }

        let authUser;
        try {
          authUser = await verifyAuth(req.headers.authorization);
        } catch (_) {
          res.status(401).json({ error: "Unauthorized" });
          return;
        }

        // R1A-Deletion: actor lock. analyzeFoodText writes the same
        // per-uid quota/rate-limit docs as analyzeFood.
        try {
          await accountDeletionLocks.assertCallableActorNotDeleting(
            admin.firestore(),
            authUser.uid
          );
        } catch (err) {
          if (err.details && err.details.errorCode) {
            res
              .status(409)
              .json({ error: err.message, errorCode: err.details.errorCode });
          } else {
            throw err;
          }
          return;
        }

        // Permission before food goes to AI, as in analyzeFood: refused
        // for an account that has turned AI analysis off, before anything
        // is counted against it.
        if (
          await aiConsent.refuseUnlessAiAllowed(
            admin.firestore(),
            authUser.uid,
            res
          )
        ) {
          return;
        }

        // Remote kill switch — shared flag with analyzeFood. One toggle
        // disables both modalities so scan pricing stays predictable.
        if (!(await isFlagEnabled("geminiEnabled"))) {
          res.status(503).json({
            error:
              "AI food scan is temporarily unavailable. Use manual entry instead.",
          });
          return;
        }

        // Rate limit: 15 text analyses per 10 minutes
        const limited = await isRateLimited(
          authUser.uid,
          "analyzeFoodText",
          15,
          600_000
        );
        if (limited) {
          res.status(429).json({
            error:
              "Rate limit reached. Wait a few minutes before analysing more food.",
          });
          return;
        }

        // Checked before the quota, which spends a scan; see analyzeFood.
        // The type check comes first: `text.trim()` on a number throws,
        // which would answer 500 instead of 400.
        const { text } = req.body || {};
        if (typeof text !== "string" || !text.trim()) {
          res.status(400).json({ error: "No text provided" });
          return;
        }
        // Input cap — the reasoning lives with the constant in
        // lib/foodTextRequest.js.
        if (text.length > FOOD_TEXT_MAX_CHARS) {
          res.status(400).json({
            error: `Text too long (max ${FOOD_TEXT_MAX_CHARS} characters)`,
          });
          return;
        }

        // The day's AI reads, the same count a photo uses; see
        // analyzeFood.
        const quota = await aiScanQuota.checkDailyAiQuota(admin.firestore(), {
          uid: authUser.uid,
        });
        if (!quota.allowed) {
          const refused = aiScanQuota.refusedQuotaResponse(quota);
          res.status(refused.status).json(refused.body);
          return;
        }

        charge = { uid: authUser.uid, dayKey: quota.dayKey };

        const projectId = process.env.GCLOUD_PROJECT;
        const accessToken = await admin.credential
          .applicationDefault()
          .getAccessToken();

        const url = foodModelUrl(projectId);

        // Instructions ride in systemInstruction; the description is the
        // sole user part, verbatim — the user text can never reach the
        // instruction segment. See lib/foodTextRequest.js.
        const response = await fetch(url, {
          method: "POST",
          signal: AbortSignal.timeout(45_000),
          headers: {
            Authorization: "Bearer " + accessToken.access_token,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(buildFoodTextRequest(text)),
        });

        // Read leniently, as in analyzeFood: a refusal's status must
        // survive a body that is not JSON.
        const data = await response.json().catch(() => null);

        if (!response.ok) {
          console.error(
            "Vertex AI error:",
            redactVertexResponse(data, { httpStatus: response.status })
          );
          await failScan(response.status);
          return;
        }
        functions.logger.info("analyzeFoodText.usage", vertexUsage(data));

        const responseText = foodResponseText(data);
        if (responseText === null) {
          console.error(
            "Unexpected response format:",
            redactVertexResponse(data, { httpStatus: response.status })
          );
          await failScan();
          return;
        }

        const cleaned = responseText
          .replace(/```json\n?/g, "")
          .replace(/```\n?/g, "")
          .trim();
        // The fence-strip handles ```json wrappers but not leading
        // prose ("Here is the analysis: {…}"). Fall back to the
        // outermost {...} span before giving up — a real truncation
        // (no closing brace) still fails, as it should.
        let nutrition;
        try {
          nutrition = JSON.parse(cleaned);
        } catch (parseErr) {
          const braced = cleaned.match(/\{[\s\S]*\}/);
          if (!braced) throw parseErr;
          nutrition = JSON.parse(braced[0]);
        }

        const sanitized = sanitizeFoodAnalysisResponse(nutrition);
        if (!sanitized) {
          console.error("Invalid food text analysis payload shape");
          await failScan();
          return;
        }

        res.status(200).json(sanitized);
      } catch (error) {
        console.error("Error analyzing food text:", error);
        if (charge) await failScan();
        else
          res.status(500).json({ error: "Failed to analyze food description" });
      }
    });
  });

// ══════════════════════════════════════════════
// STRIPE CHECKOUT SESSION
// ══════════════════════════════════════════════

// PR D (audit follow-up): server-side Stripe price allowlist. Pre-PR-D
// the client passed `priceId` in the request body and the function
// forwarded it straight to Stripe — meaning any active price in the
// connected Stripe account could be attached. Now we accept only the
// price IDs we explicitly know about, deterministically derive the
// checkout `mode`, and reject unknowns with a 400.
//
// The actual price IDs live in env vars so deploys can point at
// staging vs production prices without code edits. If the env var is
// missing we fail closed (price not in allowlist).
/** Delegates to helpers.getStripePriceAllowlist — see helpers.js for docs. */
const _getStripePriceAllowlist = helpers.getStripePriceAllowlist;
/** Delegates to helpers.isAllowedStripeReturnUrl — see helpers.js for docs. */
const _isAllowedStripeReturnUrl = helpers.isAllowedStripeReturnUrl;
/** Delegates to helpers.buildStripeReturnUrl — see helpers.js for docs. */
const _buildStripeReturnUrl = helpers.buildStripeReturnUrl;

exports.createCheckoutSession = functions
  // STRIPE_SECRET_KEY: creates the Stripe Checkout session.
  .runWith({ ...DEFAULT_HTTP_CAP, secrets: [STRIPE_SECRET_KEY] })
  .https.onRequest((req, res) => {
    corsForPayments(req, res, async (corsError) => {
      if (corsError) {
        res.status(403).json({ error: "Origin not allowed." });
        return;
      }
      try {
        if (req.method !== "POST") {
          res.status(405).json({ error: "Method not allowed" });
          return;
        }

        // Auth runs BEFORE any body validation. An unauthenticated
        // POST with bad checkout fields must surface as 401, not 400 —
        // otherwise the response shape leaks which validation layer
        // ran and how the handler is ordered. See the auth-ordering
        // test in __tests__/createCheckoutSession.test.js.
        // Security audit 2026-05-25 finding #3: checkout is a
        // sensitive write path (creates Stripe customers, mutates
        // billing state) — opt into revocation-aware verification so
        // a token from a session-revoked credential can't initiate
        // a payment. Cost: one extra Firebase Admin SDK read per
        // call; payment flow is not a hot path so the latency hit
        // is acceptable.
        let authUser;
        try {
          authUser = await verifyAuth(req.headers.authorization, {
            checkRevoked: true,
          });
        } catch (_) {
          res.status(401).json({ error: "Unauthorized" });
          return;
        }

        // Shape guard — req.body can be null / string / array on
        // malformed requests; destructuring those would throw and
        // surface as a 500.
        if (
          !req.body ||
          typeof req.body !== "object" ||
          Array.isArray(req.body)
        ) {
          res.status(400).json({ error: "Invalid request body." });
          return;
        }

        const { uid, email, priceId, successPath, cancelPath, withTrial } =
          req.body;

        // Ownership check before field-presence so a client passing a
        // mismatched uid gets 403 (not a generic 400). authUser.uid is
        // the source of truth for everything downstream.
        if (uid && authUser.uid !== uid) {
          res.status(403).json({ error: "Forbidden" });
          return;
        }

        if (!priceId || !successPath || !cancelPath) {
          res.status(400).json({
            error: "Missing required fields: priceId, successPath, cancelPath",
          });
          return;
        }

        // Server-synthesized return URLs from a closed set of path
        // tokens. The client only chooses *which app page* to land
        // on; the function builds the full URL itself from a
        // deploy-resolved base origin. Closes the client-controlled
        // URL surface entirely.
        const successUrl = _buildStripeReturnUrl(successPath, "success");
        const cancelUrl = _buildStripeReturnUrl(cancelPath, "cancelled");

        if (!successUrl || !cancelUrl) {
          functions.logger.warn("createCheckoutSession.rejected_return_path", {
            uid: authUser.uid,
            invalidField: !successUrl ? "successPath" : "cancelPath",
          });
          res.status(400).json({
            error: "Invalid checkout return path.",
            code: "INVALID_RETURN_PATH",
            field: !successUrl ? "successPath" : "cancelPath",
          });
          return;
        }

        // Defence-in-depth: even though the URL was built server-side,
        // run it through the existing allowlist. A misconfigured
        // PUBLIC_APP_BASE_URL env var (e.g. accidentally pointing at a
        // non-allowlisted origin) would produce a URL that fails this
        // check — better to refuse to create the session than to send
        // the user to an unlisted destination. The module-load
        // self-check above this handler logs that misconfig at boot
        // time too, so an operator sees it in Cloud Logging.
        const successAllowed = _isAllowedStripeReturnUrl(successUrl);
        const cancelAllowed = _isAllowedStripeReturnUrl(cancelUrl);

        if (!successAllowed || !cancelAllowed) {
          functions.logger.error(
            "createCheckoutSession.built_url_off_allowlist",
            {
              uid: authUser.uid,
              successOrigin: safeOriginForLog(successUrl),
              cancelOrigin: safeOriginForLog(cancelUrl),
              invalidField: !successAllowed ? "successUrl" : "cancelUrl",
            }
          );
          res.status(500).json({
            error: "Payment service misconfigured.",
            code: "RETURN_URL_MISCONFIGURED",
          });
          return;
        }

        // PR D: price allowlist. Mode is derived from the allowlist entry,
        // not from substring-matching the client-supplied price ID.
        const allowlist = _getStripePriceAllowlist();
        const priceConfig =
          typeof priceId === "string" &&
          Object.prototype.hasOwnProperty.call(allowlist, priceId)
            ? allowlist[priceId]
            : null;
        if (!priceConfig) {
          functions.logger.warn("createCheckoutSession.rejected_price", {
            uid: authUser.uid,
          });
          res.status(400).json({ error: "Unknown plan." });
          return;
        }
        // R1A-Deletion: actor lock. createCheckoutSession writes
        // users/{uid}.stripeCustomerId — deleting accounts cannot start
        // a new checkout that would recreate the user doc. Key on
        // authUser.uid, not the client-supplied body `uid`: the latter
        // is optional (the ownership check above only fires when it's
        // present), so passing it here let a deleting account bypass the
        // lock entirely by omitting `uid` — isAccountDeleting(db,
        // undefined) reads users/undefined, never exists, returns false.
        try {
          await accountDeletionLocks.assertCallableActorNotDeleting(
            admin.firestore(),
            authUser.uid
          );
        } catch (err) {
          if (err.details && err.details.errorCode) {
            res
              .status(409)
              .json({ error: err.message, errorCode: err.details.errorCode });
            return;
          }
          throw err;
        }

        // Rate limit: 5 checkout attempts per 10 minutes
        const limited = await isRateLimited(
          authUser.uid,
          "checkout",
          5,
          600_000
        );
        if (limited) {
          res.status(429).json({
            error: "Too many checkout attempts. Try again in a few minutes.",
          });
          return;
        }

        // Stripe secret key from Secret Manager (STRIPE_SECRET_KEY
        // defineSecret binding on this function). functions.config()
        // fallback removed — it throws under firebase-functions v7.
        const stripeKey = process.env.STRIPE_SECRET_KEY;

        if (!stripeKey) {
          functions.logger.error("createCheckoutSession.stripe_key_missing");
          res.status(500).json({ error: "Payment service not configured" });
          return;
        }

        const stripe = require("stripe")(stripeKey);

        // Look up or create Stripe customer
        const userDoc = await admin
          .firestore()
          .collection("users")
          .doc(authUser.uid)
          .get();
        const userData = userDoc.exists ? userDoc.data() : {};
        let customerId = userData.stripeCustomerId;

        if (!customerId) {
          const customer = await stripe.customers.create({
            email: authUser.email || email,
            metadata: { firebaseUid: authUser.uid },
          });
          customerId = customer.id;
          await admin
            .firestore()
            .collection("users")
            .doc(authUser.uid)
            .set({ stripeCustomerId: customerId }, { merge: true });
        }

        // Sub1a P1: trial decision + `hasUsedTrial` atomic write live
        // in lib/checkoutTrial.js so they're testable against stub
        // Stripe / Firestore handles. The helper enforces:
        //   - withTrial=true + hasUsedTrial=false → trial_period_days=7
        //   - withTrial=true + hasUsedTrial=true  → no trial (no second use)
        //   - withTrial=false (or undefined)      → no trial
        // The hasUsedTrial write is in the same Firestore transaction
        // as the read so two parallel checkout attempts can't both
        // consume the trial slot. Subscription checkouts only —
        // one-off `payment` mode plans don't support trials.
        const { session } =
          priceConfig.mode === "subscription"
            ? await checkoutTrial.createTrialCheckoutSession({
                stripe,
                firestore: admin.firestore(),
                uid: authUser.uid,
                priceId,
                mode: priceConfig.mode,
                withTrial: Boolean(withTrial),
                successUrl,
                cancelUrl,
                customerId,
                metadata: {
                  firebaseUid: authUser.uid,
                  planKind: priceConfig.kind,
                },
              })
            : {
                session: await stripe.checkout.sessions.create({
                  customer: customerId,
                  payment_method_types: ["card"],
                  line_items: [{ price: priceId, quantity: 1 }],
                  mode: priceConfig.mode,
                  success_url: successUrl,
                  cancel_url: cancelUrl,
                  metadata: {
                    firebaseUid: authUser.uid,
                    planKind: priceConfig.kind,
                  },
                }),
              };

        // Audit-log the successful session creation. Fire-and-forget
        // semantics: an audit-write failure must NOT block the user's
        // checkout — the Stripe session already exists, and the user
        // has been served the redirect URL by the time this log lands.
        // A logger.error here is enough signal for an operator to spot
        // a persistent audit-pipeline outage in Cloud Logging without
        // taking the payment flow down.
        try {
          await auditLog.recordCheckoutAuditEntry(admin.firestore(), {
            uid: authUser.uid,
            stripeSessionId: session.id,
            priceId,
            planKind: priceConfig.kind,
            mode: priceConfig.mode,
            successOrigin: safeOriginForLog(successUrl),
            cancelOrigin: safeOriginForLog(cancelUrl),
          });
        } catch (auditErr) {
          functions.logger.error("createCheckoutSession.audit_failed", {
            uid: authUser.uid,
            stripeSessionId: session.id,
            message: auditErr.message,
          });
        }

        res.status(200).json({ url: session.url });
      } catch (error) {
        functions.logger.error("createCheckoutSession.error", {
          message: error.message,
        });
        res.status(500).json({ error: "Failed to create checkout session" });
      }
    });
  });

exports._getStripePriceAllowlist = _getStripePriceAllowlist;
exports._isAllowedStripeReturnUrl = _isAllowedStripeReturnUrl;

// ══════════════════════════════════════════════
// STRIPE WEBHOOK — subscription lifecycle events
// ══════════════════════════════════════════════

/** A measurement, never billing: a failure is logged and the delivery goes
 *  on, rather than answering Stripe 500 for a subscription already saved. */
async function recordActivationBillingFirst(db, uid, observation) {
  if (!observation) return;
  const userRef = db.collection("users").doc(uid);
  try {
    await db.runTransaction(async (txn) => {
      const snap = await txn.get(userRef);
      if (!snap.exists) return;
      const firsts = activationBilling.nextBillingFirsts(
        snap.data().activationBillingFirsts,
        observation
      );
      if (firsts) txn.update(userRef, { activationBillingFirsts: firsts });
    });
  } catch (error) {
    console.error("activationBilling.record_failed", {
      uid,
      kind: observation.kind,
      source: observation.source,
      message: error?.message,
    });
  }
}

exports.stripeWebhook = functions
  // ⛔ NEVER add `enforceAppCheck: true` here. This is an EXTERNAL webhook —
  // Stripe's servers call it and cannot send a Firebase App Check token, so
  // enforcement would 403 every webhook and silently break all subscription
  // billing/reconciliation. Auth is the Stripe signature (STRIPE_WEBHOOK_SECRET)
  // below, not App Check. See docs/app-check-rollout.md → "Never enforce".
  // Both secrets from Secret Manager via defineSecret bindings:
  // STRIPE_SECRET_KEY (Stripe client) + STRIPE_WEBHOOK_SECRET
  // (signature verification).
  .runWith({
    ...DEFAULT_HTTP_CAP,
    secrets: [STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET],
  })
  .https.onRequest(async (req, res) => {
    if (req.method !== "POST") {
      res.status(405).json({ error: "Method not allowed" });
      return;
    }

    // functions.config() fallbacks removed — throws under
    // firebase-functions v7. Values arrive via process.env from the
    // bound Secret Manager secrets above.
    const stripeKey = process.env.STRIPE_SECRET_KEY;
    const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

    if (!stripeKey || !webhookSecret) {
      console.error("stripeWebhook: Stripe keys not configured");
      res.status(500).json({ error: "Webhook not configured" });
      return;
    }

    const stripe = require("stripe")(stripeKey);

    let event;
    try {
      const sig = req.headers["stripe-signature"];
      event = stripe.webhooks.constructEvent(req.rawBody, sig, webhookSecret);
    } catch (err) {
      console.error(
        "stripeWebhook: signature verification failed:",
        err.message
      );
      res.status(400).json({ error: "Invalid signature" });
      return;
    }

    const dbRef = admin.firestore();

    // PR D (audit P0 #2): idempotency via stripeEvents/{event.id}.
    // Stripe retries every webhook on 5xx; without a dedup record a
    // duplicate delivery re-runs the same write.
    //
    // Atomic claim via Firestore transaction: read + claim happen
    // in one logical unit so two parallel retries can't both pass
    // the "doesn't exist" check (the previous get-then-set shape
    // left a multi-second race window between the read at the top
    // and the finalise write after the switch — both invocations
    // would see exists=false, both would process, both would
    // commit the same idempotent write twice).
    const eventRef = dbRef.collection("stripeEvents").doc(event.id);
    let isDuplicate = false;
    try {
      await dbRef.runTransaction(async (txn) => {
        const snap = await txn.get(eventRef);
        if (snap.exists) {
          isDuplicate = true;
          return;
        }
        txn.set(eventRef, {
          type: event.type,
          created: event.created || null,
          claimedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      });
    } catch (err) {
      // Failure to claim shouldn't be papered over — Stripe should
      // retry. 500 triggers a retry; the next attempt will either
      // see our partial write (treated as duplicate, safe) or
      // succeed the claim cleanly.
      console.error(
        `stripeWebhook: idempotency claim failed for ${event.id}:`,
        err.message
      );
      res
        .status(500)
        .json({ error: "Idempotency claim failed; retrying recommended" });
      return;
    }

    if (isDuplicate) {
      console.log(
        `stripeWebhook: duplicate delivery for ${event.id}, skipping`
      );
      res.status(200).json({ received: true, duplicate: true });
      return;
    }

    try {
      switch (event.type) {
        case "checkout.session.completed": {
          const session = event.data.object;
          const firebaseUid = session.metadata?.firebaseUid;
          if (!firebaseUid) {
            console.warn(
              "stripeWebhook: checkout.session.completed missing firebaseUid metadata"
            );
            break;
          }

          // R1A-Deletion: system-writer guard. If the uid is mid-deletion
          // or tombstoned, do NOT recreate users/{uid} — log a minimised
          // event to paymentEventsPostDeletion for operator review.
          if (
            !(await accountDeletionLocks.shouldSystemWriteProceed(
              dbRef,
              firebaseUid,
              "stripeWebhook:checkout.session.completed"
            ))
          ) {
            await accountDeletionLocks.recordPaymentEventPostDeletion(dbRef, {
              provider: "stripe",
              externalTxnId: session.id,
              providerEventId: event.id, // Stripe-native idempotency key
              eventType: "checkout.session.completed",
              uid: firebaseUid,
            });
            break;
          }

          // Sub1 P2 — read current state for cross-platform overlap
          // detection. Same lookup the customer.subscription.* cases
          // already perform; activation here mirrors the contract.
          const existingDoc = await dbRef
            .collection("users")
            .doc(firebaseUid)
            .get();
          const existingData = existingDoc.exists ? existingDoc.data() : {};
          const completedDecision =
            subscriptionReconciliation.resolveSubscriptionUpdate({
              currentTier: existingData.subscriptionTier,
              currentSource: existingData.subscriptionSource,
              incomingTier: "pro",
              incomingSource: subscriptionReconciliation.SOURCE_STRIPE,
            });
          if (completedDecision.conflict) {
            functions.logger.warn(
              "stripeWebhook.checkout.session.completed.cross_platform_conflict",
              {
                uid: firebaseUid,
                conflictReason: completedDecision.conflictReason,
                newSource: completedDecision.writeSource,
              }
            );
          }

          const update = {
            subscriptionTier: completedDecision.writeTier,
            subscriptionSource: completedDecision.writeSource,
            stripeCustomerId: session.customer,
            subscriptionUpdatedAt:
              event.created || Math.floor(Date.now() / 1000),
          };

          // For subscription mode, store the subscription ID
          if (session.subscription) {
            update.stripeSubscriptionId = session.subscription;
          }

          // Lifetime kind comes from server-side allowlist via
          // metadata.planKind — recorded so subsequent subscription
          // events can't downgrade a lifetime entitlement.
          if (session.metadata?.planKind === "lifetime") {
            update.planKind = "lifetime";
          }

          await dbRef
            .collection("users")
            .doc(firebaseUid)
            .set(update, { merge: true });
          if (!completedDecision.conflict) {
            if (
              event.livemode === true &&
              session.mode === "subscription" &&
              session.subscription &&
              session.payment_status === "no_payment_required" &&
              session.metadata?.activationTrial === "true"
            ) {
              await recordActivationBillingFirst(dbRef, firebaseUid, {
                kind: "trial",
                source: "stripe",
                atMs: event.created * 1000,
              });
            }
            await recordActivationBillingFirst(
              dbRef,
              firebaseUid,
              activationBilling.stripePaidObservation(event)
            );
          }
          console.log(`stripeWebhook: activated pro for ${firebaseUid}`);
          break;
        }

        case "customer.subscription.updated": {
          const subscription = event.data.object;
          const customerId = subscription.customer;

          // Look up user by stripeCustomerId
          const usersSnap = await dbRef
            .collection("users")
            .where("stripeCustomerId", "==", customerId)
            .limit(1)
            .get();

          if (usersSnap.empty) {
            console.warn(
              `stripeWebhook: no user found for customer ${customerId}`
            );
            break;
          }

          const userDoc = usersSnap.docs[0];

          // R1A-Deletion: per-write tombstone guard runs FIRST. If the
          // resolved uid is mid-deletion or tombstoned, log the event
          // to paymentEventsPostDeletion and stop — no further checks
          // are meaningful for an account that no longer exists.
          if (
            !(await accountDeletionLocks.shouldSystemWriteProceed(
              dbRef,
              userDoc.id,
              "stripeWebhook:subscription.updated"
            ))
          ) {
            await accountDeletionLocks.recordPaymentEventPostDeletion(dbRef, {
              provider: "stripe",
              externalTxnId: subscription.id,
              providerEventId: event.id,
              eventType: "customer.subscription.updated",
              uid: userDoc.id,
            });
            break;
          }

          const status = subscription.status;

          // Sub1a P1: status→tier mapping lives in lib/checkoutTrial.js
          // so the `trialing → active` transition contract is pinned by
          // a unit test (checkoutTrial.test.js cycle 4). Both `active`
          // and `trialing` resolve to "pro" — trial conversion is
          // invisible to the user.
          const tier = checkoutTrial.mapSubscriptionStatusToTier(status);

          // Transactionally re-read the user doc, apply staleness / lifetime /
          // F3 source-ownership + sub-id-mismatch downgrade guards, and merge
          // the update so a concurrent Apple IAP grant cannot be clobbered.
          const updatedResult = await dbRef.runTransaction(async (tx) => {
            const freshSnap = await tx.get(userDoc.ref);
            const freshData = freshSnap.exists ? freshSnap.data() : null;
            const guard = shouldIgnoreSubscriptionUpdated({
              userData: freshData,
              subscriptionId: subscription.id,
              eventCreated: event.created,
              incomingTier: tier,
            });
            if (guard.ignore) {
              return { ignored: true, reason: guard.reason };
            }

            // Sub1 P2 — write both tier + source atomically. Helper
            // detects cross-platform overlap (Pro/stripe overwriting
            // Pro/ios_iap) and surfaces a forensic alert.
            const updateDecision =
              subscriptionReconciliation.resolveSubscriptionUpdate({
                currentTier: freshData.subscriptionTier,
                currentSource: freshData.subscriptionSource,
                incomingTier: tier,
                incomingSource: subscriptionReconciliation.SOURCE_STRIPE,
              });
            tx.set(
              userDoc.ref,
              {
                subscriptionTier: updateDecision.writeTier,
                subscriptionSource: updateDecision.writeSource,
                stripeSubscriptionId: subscription.id,
                subscriptionUpdatedAt:
                  event.created || Math.floor(Date.now() / 1000),
              },
              { merge: true }
            );
            return { ignored: false, updateDecision };
          });

          if (updatedResult.ignored) {
            console.log(
              `stripeWebhook: ignoring subscription.updated for ${userDoc.id} — ${updatedResult.reason}`
            );
            break;
          }

          const { updateDecision } = updatedResult;
          if (updateDecision.conflict) {
            functions.logger.warn(
              "stripeWebhook.customer.subscription.updated.cross_platform_conflict",
              {
                uid: userDoc.id,
                conflictReason: updateDecision.conflictReason,
                newSource: updateDecision.writeSource,
              }
            );
          }

          if (
            event.livemode === true &&
            !updateDecision.conflict &&
            tier === "pro"
          ) {
            await recordActivationBillingFirst(
              dbRef,
              userDoc.id,
              activationBilling.stripeTrialObservation(subscription)
            );
          }

          console.log(
            `stripeWebhook: updated ${userDoc.id} to ${tier} (status: ${status})`
          );
          break;
        }

        case "invoice.paid": {
          const invoice = event.data.object;
          const paid = activationBilling.stripePaidObservation(event);
          if (!paid || !invoice.customer) break;
          const usersSnap = await dbRef
            .collection("users")
            .where("stripeCustomerId", "==", invoice.customer)
            .limit(1)
            .get();
          if (usersSnap.empty) break;
          const userDoc = usersSnap.docs[0];
          if (
            !(await accountDeletionLocks.shouldSystemWriteProceed(
              dbRef,
              userDoc.id,
              "stripeWebhook:invoice.paid"
            ))
          ) {
            await accountDeletionLocks.recordPaymentEventPostDeletion(dbRef, {
              provider: "stripe",
              externalTxnId: invoice.id || null,
              providerEventId: event.id,
              eventType: "invoice.paid",
              uid: userDoc.id,
            });
            break;
          }
          const invoiceSubscription =
            invoice.subscription ||
            invoice.parent?.subscription_details?.subscription;
          if (
            userDoc.data().subscriptionSource !== "stripe" ||
            !invoiceSubscription ||
            invoiceSubscription !== userDoc.data().stripeSubscriptionId
          )
            break;
          await recordActivationBillingFirst(dbRef, userDoc.id, paid);
          break;
        }

        case "customer.subscription.deleted": {
          const subscription = event.data.object;
          const customerId = subscription.customer;

          const usersSnap = await dbRef
            .collection("users")
            .where("stripeCustomerId", "==", customerId)
            .limit(1)
            .get();

          if (usersSnap.empty) {
            console.warn(
              `stripeWebhook: no user found for customer ${customerId}`
            );
            break;
          }

          const userDoc = usersSnap.docs[0];

          // R1A-Deletion: per-write tombstone guard runs FIRST.
          if (
            !(await accountDeletionLocks.shouldSystemWriteProceed(
              dbRef,
              userDoc.id,
              "stripeWebhook:subscription.deleted"
            ))
          ) {
            await accountDeletionLocks.recordPaymentEventPostDeletion(dbRef, {
              provider: "stripe",
              externalTxnId: subscription.id,
              providerEventId: event.id,
              eventType: "customer.subscription.deleted",
              uid: userDoc.id,
            });
            break;
          }

          // Reasons to IGNORE a `deleted` event (no downgrade):
          //   (a) lifetime entitlement — never downgraded by sub events.
          //   (b) source-ownership (audit F3) — the live entitlement is owned
          //       by a NON-Stripe source, i.e. the user migrated to Apple and
          //       this is the displaced Stripe sub being auto-cancelled;
          //       downgrading would strip the freshly-purchased Apple Pro.
          //   (c) the stored subscription ID doesn't match — a different
          //       subscription was deleted, ours is still active.
          //   (d) staleness — a newer update already happened.
          // Extracted to lib/stripeSubscriptionDeleted.js so the guard set is
          // unit-testable and the F3 fix is pinned.
          const del = await dbRef.runTransaction(async (tx) => {
            const freshSnap = await tx.get(userDoc.ref);
            const freshData = freshSnap.exists ? freshSnap.data() : null;
            const check = shouldIgnoreSubscriptionDeleted({
              userData: freshData,
              subscriptionId: subscription.id,
              eventCreated: event.created,
            });
            if (check.ignore) return check;
            // Sub1 P2 — downgrade nulls the source field per the
            // reconciliation contract. Helper returns conflict=false
            // unconditionally for free writes.
            tx.set(
              userDoc.ref,
              {
                subscriptionTier: "free",
                subscriptionSource: null,
                stripeSubscriptionId: admin.firestore.FieldValue.delete(),
                subscriptionUpdatedAt:
                  event.created || Math.floor(Date.now() / 1000),
              },
              { merge: true }
            );
            return check;
          });
          if (del.ignore) {
            console.log(
              `stripeWebhook: ignoring subscription.deleted for ${userDoc.id} — ${del.reason}`
            );
            break;
          }

          console.log(`stripeWebhook: deactivated pro for ${userDoc.id}`);
          break;
        }

        default:
          console.log(`stripeWebhook: unhandled event type ${event.type}`);
      }

      // PR D: finalise idempotency record AFTER successful processing.
      // Merge over the claim doc so `claimedAt` is preserved (useful
      // for ops post-mortem on duplicate-retry windows).
      try {
        await eventRef.set(
          {
            processedAt: admin.firestore.FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
      } catch (err) {
        // The claim doc still exists with claimedAt set, so Stripe
        // retries will be treated as duplicate and skipped. The
        // handlers above are idempotent on retry, so worst-case
        // a retry re-runs the same write before being skipped.
        console.error(
          `stripeWebhook: failed to record processed event ${event.id}:`,
          err.message
        );
      }

      res.status(200).json({ received: true });
    } catch (err) {
      console.error("stripeWebhook: processing error:", err.message);
      // Release the claim so Stripe's retry can re-attempt this
      // event. Without this, the claim doc would persist and the
      // retry would be silently skipped as a duplicate, stranding
      // the unprocessed event. Best-effort — if the delete fails,
      // the handler stays idempotent as a fallback.
      try {
        await eventRef.delete();
      } catch (deleteErr) {
        console.error(
          `stripeWebhook: failed to release claim for ${event.id} after error:`,
          deleteErr.message
        );
      }
      res.status(500).json({ error: "Webhook processing failed" });
    }
  });

// ══════════════════════════════════════════════
// PERFORMANCE ENGINE
// ══════════════════════════════════════════════

const {
  computeAndWritePerformanceForUser,
  acquireCooldownLock,
  releaseLock,
  getWeekKey,
  inTriggerReach,
  runDayKey,
} = require("./performanceEngine");

const db = admin.firestore();

// ── 1) Callable: manual / on-demand compute ──

exports.computePerformanceWeek = functions
  .runWith(DEFAULT_HTTP_CAP)
  .https.onCall(async (data, context) => {
    if (!context.auth) {
      throw new functions.https.HttpsError("unauthenticated", "Auth required.");
    }
    const uid = context.auth.uid;
    // R1A-Deletion: actor lock. Writes users/{uid}/performance.
    await accountDeletionLocks.assertCallableActorNotDeleting(
      admin.firestore(),
      uid
    );

    // Rate limit: 10 manual computes per 10 minutes
    const limited = await isRateLimited(uid, "computePerformance", 10, 600_000);
    if (limited) {
      throw new functions.https.HttpsError(
        "resource-exhausted",
        "Too many requests. Try again in a few minutes."
      );
    }

    // `weekKey` becomes the id of the performance document this writes, so
    // it has to be a real day (and `data` may be absent altogether).
    const weekKey = (data && data.weekKey) || null;
    if (weekKey !== null && !isValidDateKey(weekKey)) {
      throw new functions.https.HttpsError(
        "invalid-argument",
        "weekKey must be a YYYY-MM-DD date."
      );
    }

    try {
      const result = await computeAndWritePerformanceForUser(uid, weekKey);
      return result;
    } catch (err) {
      console.error("computePerformanceWeek error:", err);
      // A fixed sentence: the error's own text names internals.
      throw new functions.https.HttpsError(
        "internal",
        "Couldn't work out this week. Try again later."
      );
    }
  });

// ══════════════════════════════════════════════
// SHARED ACTIVE-USERS SWEEP SCAFFOLD
// ══════════════════════════════════════════════
//
// Five scheduled functions iterate active users in lockstep:
// weeklyPerformanceRollup, dailyPerformanceRefresh, hourlyStreakNudge,
// dailyRaceReconciliationSweep, weeklyFellBehindCheck. All share
// the same shape:
//
//   1. Query `users` filtered by `lastActiveAt >= cutoff` (fail
//      loud — never fall back to a full scan, runaway-cost risk),
//      most recently active first, a page at a time. The hourly
//      reminders are the exception: they page through every account by id,
//      because food alone stamps no `lastActiveAt`.
//   2. Chunk each page into batches of 10 and run each batch
//      with `Promise.all` for bounded concurrency, stopping before
//      the time limit.
//   3. Per-uid try/catch so one bad user doesn't break the sweep.
//   4. Outer try/catch on the function body so an unexpected
//      throw can't crash the pubsub container without a log.
//
// `sweepActiveUsers` centralises that scaffold. The R1A
// `shouldSystemWriteProceed` guard placement varies per caller (some
// place it in their per-user worker, some at the top of the callback)
// so it stays caller-owned rather than baked into this helper.

/**
 * Shared read scaffold for per-user worker functions that need both
 * the user's profile doc and their current programState. Three
 * workers use it (PR-L L1+L3 sweep, L2 recovery-entry on
 * onRunCreated, L4 weekly fell-behind check) — all read in parallel
 * and early-return when either doc is missing. Returns null in that
 * case so callers can `if (!ctx) return ...` cleanly.
 */
async function readUserProgramContext(uid) {
  const userRef = db.collection("users").doc(uid);
  const programRef = userRef.collection("programState").doc("current");
  const [userSnap, programSnap] = await Promise.all([
    userRef.get(),
    programRef.get(),
  ]);
  if (!userSnap.exists || !programSnap.exists) {
    return null;
  }
  return {
    userRef,
    programRef,
    profile: userSnap.data() || {},
    programState: programSnap.data() || {},
    // CF3: read-time version of the programState doc so a whole-array write
    // built from this snapshot can be compare-and-swap guarded against a
    // concurrent edit between the read and the write.
    programUpdateTime: programSnap.updateTime,
  };
}

/** Users read per page of a sweep, and worked on at once. */
const SWEEP_PAGE_SIZE = 500;
const SWEEP_CONCURRENCY = 10;
/** When a sweep stops starting new users: a minute short of
 *  SCHEDULED_CAP's 540 s, so the run finishes and is recorded. */
const SWEEP_TIME_LIMIT_MS = 480_000;

/**
 * Every user active within `cutoffDays`, most recently active first, a page
 * at a time. `perUser(uid, userData)` gets the user's own document from the
 * page, so a worker that needs only its fields reads nothing more. A sweep
 * that reaches its time limit stops starting new users and says so in its
 * run record; newest first, the people it leaves out are the ones who have
 * been away longest, not the ones it matters most for.
 *
 * With no `cutoffDays` it is every account, in id order: for a job that also
 * owes something to people who train nothing (`lib/reminderReach.js`).
 */
async function sweepActiveUsers({
  name,
  cutoffDays,
  perUser,
  timeLimitMs = SWEEP_TIME_LIMIT_MS,
}) {
  const started = Date.now();
  let people = db.collection("users");
  if (cutoffDays === undefined) {
    people = people.orderBy(admin.firestore.FieldPath.documentId());
  } else {
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - cutoffDays);
    people = people
      .where("lastActiveAt", ">=", admin.firestore.Timestamp.fromDate(cutoff))
      .orderBy("lastActiveAt", "desc");
  }
  const query = people.limit(SWEEP_PAGE_SIZE);

  let users = 0;
  let failed = 0;
  let stoppedAtTimeLimit = false;
  let cursor = null;
  for (;;) {
    let page;
    try {
      page = await (cursor ? query.startAfter(cursor) : query).get();
    } catch (err) {
      // A run that could not find its users failed, and is recorded so;
      // returning here once made it a success that did nothing.
      console.error(`${name}: users query failed:`, err.message);
      throw err;
    }
    for (let i = 0; i < page.docs.length; i += SWEEP_CONCURRENCY) {
      if (Date.now() - started > timeLimitMs) {
        stoppedAtTimeLimit = true;
        break;
      }
      const batch = page.docs.slice(i, i + SWEEP_CONCURRENCY);
      users += batch.length;
      await Promise.all(
        batch.map(async (userDoc) => {
          try {
            await perUser(userDoc.id, userDoc.data() || {});
          } catch (err) {
            failed += 1;
            console.error(`${name}: failed for ${userDoc.id}:`, err.message);
          }
        })
      );
    }
    if (stoppedAtTimeLimit || page.docs.length < SWEEP_PAGE_SIZE) break;
    cursor = page.docs[page.docs.length - 1];
  }
  console.log(`${name}: processed ${users} users`);
  if (stoppedAtTimeLimit) {
    console.warn(`${name}: stopped at the time limit after ${users} users`);
  }
  // Stored with the run: one person's failure does not fail the sweep, but
  // the count says how many there were, and a sweep cut short says so. The
  // flag is written either way: the run record merges, so a run that left
  // it out would keep the last cut-short run's true.
  return { users, failed, stoppedAtTimeLimit };
}

// Exported for the sweep's own order and time-limit test.
exports._sweepActiveUsers = sweepActiveUsers;

// ── 2) Scheduled: weekly rollup (Sundays 23:15 UTC) ──

exports.weeklyPerformanceRollup = functions
  .runWith(SESSION_SWEEP_CAP)
  .pubsub.schedule("15 23 * * 0")
  .timeZone("Etc/UTC")
  .onRun(() =>
    jobRuns.recordJobRun(db, "weeklyPerformanceRollup", async () => {
      let summary = null;
      try {
        console.log("weeklyPerformanceRollup: starting");
        summary = await sweepActiveUsers({
          name: "weeklyPerformanceRollup",
          cutoffDays: 30,
          perUser: async (uid) => {
            // R1A-Deletion: per-uid tombstone guard. The function read
            // the active-users list seconds-to-minutes ago; a user may
            // have started deletion since.
            if (
              !(await accountDeletionLocks.shouldSystemWriteProceed(
                db,
                uid,
                "weeklyPerformanceRollup"
              ))
            ) {
              return;
            }
            await computeAndWritePerformanceForUser(uid, null);
          },
        });
        console.log("weeklyPerformanceRollup: done");
      } catch (err) {
        console.error("weeklyPerformanceRollup: fatal error:", {
          message: err.message,
          stack: err.stack,
        });
        // Recorded as failed (lib/jobRuns.js), not as a success.
        throw err;
      }
      return summary;
    })
  );

// ── 3) Scheduled: daily refresh (02:10 UTC) ──

/**
 * discoveryHiddenSweep — the accounts in DISCOVERY_HIDDEN_UIDS (App
 * Review's demo account) share with their followers only (Soc15). New posts
 * are made followers-only in onActivityCreated; this makes any public post
 * such an account already has followers-only too, so adding a uid to the
 * list clears its past posts from Explore and suggestions within a day
 * (lib/discoveryHidden.js). With the list empty it reads nothing.
 */
exports.discoveryHiddenSweep = functions
  .runWith(SCHEDULED_CAP)
  .pubsub.schedule("40 3 * * *")
  .timeZone("Etc/UTC")
  .onRun(() =>
    jobRuns.recordJobRun(db, "discoveryHiddenSweep", async () => {
      const { hidden } = await discoveryHidden.sweepDiscoveryHidden({
        firestore: db,
      });
      functions.logger.info("discoveryHiddenSweep.done", { hidden });
      return { hidden };
    })
  );

exports.dailyPerformanceRefresh = functions
  .runWith(SESSION_SWEEP_CAP)
  .pubsub.schedule("10 2 * * *")
  .timeZone("Etc/UTC")
  .onRun(() =>
    jobRuns.recordJobRun(db, "dailyPerformanceRefresh", async () => {
      let summary = null;
      try {
        console.log("dailyPerformanceRefresh: starting");
        summary = await sweepActiveUsers({
          name: "dailyPerformanceRefresh",
          cutoffDays: 14,
          perUser: async (uid) => {
            if (
              !(await accountDeletionLocks.shouldSystemWriteProceed(
                db,
                uid,
                "dailyPerformanceRefresh"
              ))
            ) {
              return;
            }
            await computeAndWritePerformanceForUser(uid, null);
          },
        });
        console.log("dailyPerformanceRefresh: done");
      } catch (err) {
        console.error("dailyPerformanceRefresh: fatal error:", {
          message: err.message,
          stack: err.stack,
        });
        // Recorded as failed (lib/jobRuns.js), not as a success.
        throw err;
      }
      return summary;
    })
  );

// ── 4) Scheduled: challenge rollover (00:05 UTC daily) ──
//
// Server-owned replacement for the retired client-side seedChallenges().
// Global challenge definitions are app metadata, not user content; the client
// create path on /challenges is now denied by rules. Because the challenge IDs
// are time-windowed (weekly-/monthly-/seasonal-/fastest-5k-/group-goal-), a
// one-time seed script would expire within a period — so this runs DAILY and
// idempotently materialises the CURRENT period's docs (create-if-missing,
// never overwrite, so participantCount and any drift are preserved). Pinned to
// UTC so the period boundary doesn't shift under DST (see CLAUDE.md). Running
// daily (not only at boundaries) self-heals a missed run and backfills on first
// deploy; the ≤5-min gap at a week boundary before the cron fires is acceptable
// pre-launch. SCHEDULED_CAP (maxInstances:1).
exports.rolloverChallenges = functions
  .runWith(SCHEDULED_CAP)
  .pubsub.schedule("5 0 * * *")
  .timeZone("Etc/UTC")
  .onRun(() =>
    jobRuns.recordJobRun(db, "rolloverChallenges", async () => {
      try {
        console.log("rolloverChallenges: starting");
        // Current period + one UTC day of lookahead: a UTC-positive user's
        // local new-period activity lands hours before the UTC boundary, and
        // the doc must already exist for syncChallengeProgress to credit it.
        // The window predicate keeps early docs inert until their day arrives;
        // the client hides not-yet-started challenges by local day. See
        // buildUpcomingChallenges for the full seam.
        const defs = challengeDefs.buildUpcomingChallenges(new Date());
        let created = 0;
        let failed = 0;
        for (const def of defs) {
          try {
            const ref = db.collection("challenges").doc(def.id);
            const snap = await ref.get();
            if (snap.exists) {
              // Words only: a description rewritten here reaches a challenge
              // already running (the Together pass rewrote "Hybrid score:
              // km x 100 + …" while Autumn Push was live). Nothing else on an
              // existing challenge changes.
              if (snap.get("description") !== def.description) {
                await ref.update({ description: def.description });
              }
              continue;
            }
            const { id: _id, startDate, endDate, ...rest } = def;
            await ref.set({
              ...rest,
              startDate: admin.firestore.Timestamp.fromDate(startDate),
              endDate: admin.firestore.Timestamp.fromDate(endDate),
              participantCount: 0,
              createdAt: admin.firestore.FieldValue.serverTimestamp(),
            });
            created++;
          } catch (err) {
            failed++;
            console.error(
              `rolloverChallenges: failed for ${def.id}:`,
              err.message
            );
          }
        }
        console.log(
          `rolloverChallenges: done — ensured ${defs.length}, created ${created}`
        );
        // Counted, so the morning check says a challenge did not open.
        return { created, failed };
      } catch (err) {
        console.error("rolloverChallenges: fatal error:", {
          message: err.message,
          stack: err.stack,
        });
        // Recorded as failed (lib/jobRuns.js), not as a success.
        throw err;
      }
    })
  );

// ══════════════════════════════════════════════
// Push #961 — hourly streak-at-risk nudge sender (web)
// ══════════════════════════════════════════════
//
// Composes the pure decision helpers — shouldSendStreakNudge (#964) plus the
// once-ever shouldSendFirstWeekNudge below the `>= 2` floor (D-1 day-1→day-2
// fix), isLocalSendHour (#1001), the person's one switch and time for the
// evening reminder (lib/reminderChoices.js, App1 Q26), and the server-side
// active-date derivation (#activeDates / Option A) — with the FCM I/O. Fires
// hourly; each eligible user is sent at most once/day, at the LOCAL hour they
// chose (it was 19:00 for everyone, whatever the app's time said), outside
// quiet hours, only when push carries the reminder (otherwise the phone
// schedules it, never both). SCHEDULED_CAP (maxInstances:1);
// admin.messaging() uses the default service-account creds (no bound
// secret). Only targets users with a registered device token.

// Consent gate — see functions/lib/pushConsent.js. It was inlined here under
// a comment claiming it mirrored src/lib/pushConsent.mayTargetUser, which had
// no callers: the tested copy was the dead one. Now extracted and tested where
// it runs.
const { mayTargetUserConsent } = require("./lib/pushConsent");

// ══════════════════════════════════════════════
// PUSH TOKEN OWNERSHIP (packet 19) — claim/release callables + sender leasing
// The client no longer writes users/{uid}/devices directly. A callable claims
// the token (retiring any prior owner) and a matching callable releases it.
// Senders load only canonically-claimed registrations and hold a short send
// lease so an ownership transfer can't race an in-flight FCM send.
// ══════════════════════════════════════════════

function pushTokenInput(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new functions.https.HttpsError("invalid-argument", "Invalid token.");
  }
  if (
    Object.keys(data).some(
      (key) =>
        key !== "ownerUid" &&
        key !== "token" &&
        key !== "platform" &&
        key !== "bindingId"
    )
  ) {
    throw new functions.https.HttpsError("invalid-argument", "Invalid token.");
  }
  try {
    return {
      ownerUid: typeof data.ownerUid === "string" ? data.ownerUid : "",
      token: pushTokenOwnership.assertToken(data.token),
      platform: data.platform,
      bindingId: pushTokenOwnership.assertBindingId(data.bindingId),
    };
  } catch (_) {
    throw new functions.https.HttpsError("invalid-argument", "Invalid token.");
  }
}

function assertPushTokenOwner(context, input) {
  if (input.ownerUid !== context.auth.uid) {
    // `ownerUid` is an intent fence, not an authorization claim. It stops an
    // A-originated browser continuation from executing under B's credential
    // after Firebase Auth has switched accounts.
    throw new functions.https.HttpsError(
      "permission-denied",
      "Account changed."
    );
  }
}

function pushRevocationExpiresAt() {
  return admin.firestore.Timestamp.fromMillis(
    Date.now() + pushTokenOwnership.REVOCATION_WINDOW_MS
  );
}

function rethrowPushTokenError(error) {
  const wrapped = accountDeletionLocks.wrapAsHttpsError(error);
  if (wrapped !== error) throw wrapped;
  if (error instanceof pushTokenOwnership.PushTokenOwnershipError) {
    throw new functions.https.HttpsError(
      "aborted",
      "Push-token operation was superseded. Retry the action.",
      { reason: error.code }
    );
  }
  throw error;
}

exports.claimPushDeviceToken = functions
  .runWith(DEFAULT_HTTP_CAP)
  .https.onCall(async (data, context) => {
    if (!context.auth) {
      throw new functions.https.HttpsError("unauthenticated", "Auth required.");
    }
    const input = pushTokenInput(data);
    if (input.platform !== "web" && input.platform !== "ios") {
      throw new functions.https.HttpsError(
        "invalid-argument",
        "Invalid token."
      );
    }
    assertPushTokenOwner(context, input);

    const firestore = admin.firestore();
    await accountDeletionLocks.assertCallableActorNotDeleting(
      firestore,
      context.auth.uid
    );
    if (
      await isRateLimited(context.auth.uid, "claimPushDeviceToken", 30, 600_000)
    ) {
      throw new functions.https.HttpsError(
        "resource-exhausted",
        "Too many device registrations."
      );
    }

    try {
      await pushTokenOwnership.claimToken({
        firestore,
        uid: context.auth.uid,
        token: input.token,
        platform: input.platform,
        bindingId: input.bindingId,
        serverTimestamp: admin.firestore.FieldValue.serverTimestamp(),
      });
    } catch (error) {
      // The helper re-reads deletion/tombstone state inside its transaction.
      rethrowPushTokenError(error);
    }
    return { claimed: true };
  });

exports.releasePushDeviceToken = functions
  .runWith(DEFAULT_HTTP_CAP)
  .https.onCall(async (data, context) => {
    if (!context.auth) {
      throw new functions.https.HttpsError("unauthenticated", "Auth required.");
    }
    const input = pushTokenInput(data);
    if (input.platform !== "web" && input.platform !== "ios") {
      throw new functions.https.HttpsError(
        "invalid-argument",
        "Invalid token."
      );
    }
    assertPushTokenOwner(context, input);
    const firestore = admin.firestore();
    await accountDeletionLocks.assertCallableActorNotDeleting(
      firestore,
      context.auth.uid
    );
    if (
      await isRateLimited(
        context.auth.uid,
        "releasePushDeviceToken",
        60,
        600_000
      )
    ) {
      throw new functions.https.HttpsError(
        "resource-exhausted",
        "Too many device releases."
      );
    }
    try {
      await pushTokenOwnership.releaseTokenIfOwned({
        firestore,
        uid: context.auth.uid,
        token: input.token,
        bindingId: input.bindingId,
        serverTimestamp: admin.firestore.FieldValue.serverTimestamp(),
        revocationExpiresAt: pushRevocationExpiresAt(),
      });
    } catch (error) {
      rethrowPushTokenError(error);
    }
    return { released: true };
  });

// --- sender helpers: load canonical registrations, lease, release, prune ----

async function loadClaimedPushRegistrations(uid) {
  return pushTokenOwnership.loadClaimedRegistrations({ firestore: db, uid });
}

async function pruneDeadPushTokens(uid, registrations, multicastResult) {
  const tokens = registrations.map((registration) => registration.token);
  const dead = tokensToPrune(multicastResult, tokens);
  const registrationByToken = new Map(
    registrations.map((registration) => [registration.token, registration])
  );
  await Promise.all(
    dead.map((token) => {
      const registration = registrationByToken.get(token);
      if (!registration) return Promise.resolve();
      return pushTokenOwnership
        .releaseTokenIfOwned({
          firestore: db,
          uid,
          token,
          bindingId: registration.bindingId,
          serverTimestamp: admin.firestore.FieldValue.serverTimestamp(),
          revocationExpiresAt: pushRevocationExpiresAt(),
        })
        .catch(() => {});
    })
  );
  return dead;
}

async function leaseClaimedPushRegistrations(uid) {
  const candidates = await loadClaimedPushRegistrations(uid);
  const attempted = await Promise.all(
    candidates.map(async (registration) => {
      const lease = await pushTokenOwnership.acquireSendLease({
        firestore: db,
        uid,
        tokenHash: registration.hash,
        bindingId: registration.bindingId,
        serverTimestamp: admin.firestore.FieldValue.serverTimestamp(),
      });
      return lease ? { ...registration, leaseId: lease.leaseId } : null;
    })
  );
  return attempted.filter(Boolean);
}

async function releaseClaimedPushSendLeases(uid, registrations) {
  await Promise.all(
    registrations.map((registration) =>
      pushTokenOwnership
        .releaseSendLease({
          firestore: db,
          uid,
          tokenHash: registration.hash,
          bindingId: registration.bindingId,
          leaseId: registration.leaseId,
          serverTimestamp: admin.firestore.FieldValue.serverTimestamp(),
        })
        .catch(() => {})
    )
  );
}

// --- App1 Q60: the day's one push, and which push it goes to -------------
//
// lib/pushBudget.js has the budget and the order (streak, recap, closing
// challenge, new challenges, badge). A push that is ready gives way while a
// higher one is still armed for now or later the same local day; then it
// takes the day's one push in a transaction, or finds it taken.

/** Whether the evening reminder may still go by push today: on, carried by
 *  push, its hour now or later, not sent yet, nothing logged yet, and a
 *  streak a log would keep (or the first-week return still to come). */
async function eveningReminderArmed(uid, now, timezone) {
  const localHour = localHourInTz(now, timezone);
  const todayKey = localDateKeyInTz(now, timezone);
  if (localHour === null || !todayKey) return false;
  const consent =
    (await db.doc(`users/${uid}/settings/push`).get()).data() || null;
  const hour = await reminderChoices.streakReminderPushHour(db, uid, consent);
  if (hour === null || hour < localHour) return false;
  const [streakSnap, stateSnap] = await Promise.all([
    db.doc(`users/${uid}/streaks/data`).get(),
    db.doc(`users/${uid}/settings/pushState`).get(),
  ]);
  const pushState = stateSnap.data() || {};
  if (pushState.lastStreakNudgeDateKey === todayKey) return false;
  // After a pause the root is what legacy versions may share.
  const storedStreak = streakSnap.data() || {};
  const streak = storedStreak.privateStreak ?? storedStreak;
  if (streak.lastActiveDate === todayKey) return false;
  if (keptToday({ ...streak, timezone }, now)) return false;
  if (savableStreak({ ...streak, timezone }, now) >= STREAK_NUDGE_MIN_STREAK)
    return true;
  const yesterdayKey = localDateKeyInTz(
    new Date(now.getTime() - 86400000),
    timezone
  );
  return (
    !pushState.firstWeekNudgeDateKey && streak.lastActiveDate === yesterdayKey
  );
}

/** Whether Monday's review push is still to go this morning. */
async function reviewPushArmed(uid, now, timezone) {
  if (localWeekdayInTz(now, timezone) !== RECAP_LOCAL_WEEKDAY) return false;
  const localHour = localHourInTz(now, timezone);
  if (localHour === null || localHour > RECAP_LOCAL_HOUR) return false;
  const [consentSnap, stateSnap] = await Promise.all([
    db.doc(`users/${uid}/settings/push`).get(),
    db.doc(`users/${uid}/settings/pushState`).get(),
  ]);
  if (
    !(await reminderChoices.reviewReminderByPush(
      db,
      uid,
      consentSnap.data() || null
    ))
  )
    return false;
  return (
    (stateSnap.data() || {}).lastRecapDateKey !==
    localDateKeyInTz(now, timezone)
  );
}

/**
 * Takes today's push for `kind`: null when a higher push is still armed
 * today, or the day or the seven days are used up. Resolves to the claim,
 * which `releaseTodaysPush` gives back if the push reached no device.
 */
async function claimTodaysPush(uid, kind, now, timezone) {
  const dayKey = localDateKeyInTz(now, timezone);
  if (!dayKey) return null;
  const above = pushBudget.PUSH_PRIORITY.slice(
    0,
    Math.max(0, pushBudget.PUSH_PRIORITY.indexOf(kind))
  );
  const armed = [];
  if (
    above.includes("streak") &&
    (await eveningReminderArmed(uid, now, timezone))
  )
    armed.push("streak");
  if (above.includes("recap") && (await reviewPushArmed(uid, now, timezone)))
    armed.push("recap");
  if (pushBudget.yieldsTo(kind, armed)) return null;
  return pushBudget.claimPushBudget(db, uid, { kind, dayKey });
}

async function releaseTodaysPush(uid, claimId) {
  await pushBudget.releasePushBudget(db, uid, claimId).catch(() => {});
}

async function maybeSendStreakNudge(uid, now, profile, sharedPushConsent) {
  // The sweep passes the user's document it already read; the hour is
  // checked from it before anything else is.
  const timezone =
    (profile || (await db.doc(`users/${uid}`).get()).data() || {}).timezone ||
    null;
  if (!timezone) return false; // skip-on-null-tz (no overnight pings)

  // The person's evening reminder: on, carried by push (the account takes
  // push), and this is its local hour. Off, or on the phone, the server
  // sends nothing (App1 Q26: one switch, one time, one channel).
  const pushConsent =
    sharedPushConsent !== undefined
      ? sharedPushConsent
      : (await db.doc(`users/${uid}/settings/push`).get()).data() || null;
  if (!pushConsent || !pushConsent.enabled) return false;
  const hour = await reminderChoices.streakReminderPushHour(
    db,
    uid,
    pushConsent
  );
  if (hour === null || !isLocalSendHour(now, timezone, hour)) return false;

  const [streakSnap, stateSnap] = await Promise.all([
    db.doc(`users/${uid}/streaks/data`).get(),
    db.doc(`users/${uid}/settings/pushState`).get(),
  ]);

  // After a pause the root is what legacy versions may share.
  const storedStreak = streakSnap.data() || {};
  const streak = storedStreak.privateStreak ?? storedStreak;
  const pushState = stateSnap.data() || {};
  const lastNudgeDateKey = pushState.lastStreakNudgeDateKey || null;
  const firstWeekNudgeDateKey = pushState.firstWeekNudgeDateKey || null;

  // Active-date set (Option A): re-derive from the last few days of logs, since
  // the client-computed set is never persisted.
  const windowMs = now.getTime() - 3 * 86400000;
  const windowKey =
    localDateKeyInTz(new Date(windowMs), timezone) || "0000-00-00";
  const windowTs = admin.firestore.Timestamp.fromMillis(windowMs);
  const activeDateKeys = activeDateKeysFromLogs(
    await boundedReads.readLogsSince(db.doc(`users/${uid}`), {
      from: windowKey,
      fromTimestamp: windowTs,
    }),
    timezone
  );

  // Eligibility (consent already checked → remindersOptedIn: true). The two
  // predicates are disjoint on the `>= 2` streak floor: the regular streak
  // nudge above it, the once-ever first-week return nudge (D-1 day-1→day-2
  // fix) below it.
  const decisionInput = {
    currentStreak: streak.currentStreak || 0,
    lastActiveDate: streak.lastActiveDate,
    anchorStreak: streak.anchorStreak,
    anchorDate: streak.anchorDate,
    // The day the streak is kept through, rest days ahead included (App1
    // Q32): the app's forecast from the plan, so no plan is read here.
    keptThrough: streak.keptThrough,
    remindersOptedIn: true,
    timezone,
    activeDateKeys,
    lastNudgeDateKey,
    firstWeekNudgeDateKey,
  };
  const eligible = shouldSendStreakNudge(decisionInput, now);
  const firstWeek = !eligible && shouldSendFirstWeekNudge(decisionInput, now);
  if (!eligible && !firstWeek) return false;

  // Q60: the day's one push. The evening reminder is first in the order,
  // so it waits for nothing; the day or the seven days may be used up.
  const claim = await claimTodaysPush(uid, "streak", now, timezone);
  if (!claim) return false;

  const registrations = await leaseClaimedPushRegistrations(uid);
  const tokens = registrations.map((r) => r.token);
  if (tokens.length === 0) {
    await releaseTodaysPush(uid, claim);
    return false;
  }

  const message = firstWeek
    ? buildFirstWeekNudgeMessage()
    : buildStreakNudgeMessage();
  let batch;
  try {
    batch = await admin
      .messaging()
      .sendEachForMulticast({ tokens, ...withNativePushAlert(message, uid) });
  } catch (error) {
    await releaseTodaysPush(uid, claim);
    throw error;
  } finally {
    // Release send leases before pruning (prune uses releaseTokenIfOwned,
    // which must not contend with an unexpired lease of its own).
    await releaseClaimedPushSendLeases(uid, registrations);
  }

  // Prune dead tokens (Q4 prune-on-send-error) via server-owned release.
  await pruneDeadPushTokens(uid, registrations, batch);

  // A push that reached no device gives the day back.
  if (batch.successCount === 0) await releaseTodaysPush(uid, claim);

  // ≤1/day idempotency marker (local day); the first-week nudge additionally
  // records its once-EVER marker.
  const sentDateKey = localDateKeyInTz(now, timezone);
  await db.doc(`users/${uid}/settings/pushState`).set(
    {
      lastStreakNudgeDateKey: sentDateKey,
      ...(firstWeek ? { firstWeekNudgeDateKey: sentDateKey } : {}),
    },
    { merge: true }
  );

  return batch.successCount > 0;
}

// Push #961 / badge sender #968 — badge-earned nudge. Earned badges live in
// users/{uid}/streaks/data.badges[] ({ id, earnedAt }). This fires at the next
// local hour from 10:00 after a badge is earned (not pinned to one hour, so it
// feels timely), at most once/day, gated on "badge" consent. The 2-day
// recency window + pushedBadgeIds marker prevent back-spam of historical
// badges and re-sends. Generic payload (Q7 — badge names leak streak counts).
// Last in the day's order (App1 Q60, lib/pushBudget.js): it starts at 10:00,
// after the 09:00 pushes, gives way to an evening reminder still to come,
// and waits for a later hour or day when today's push has gone.
async function maybeSendBadgeNudge(uid, now, profile, sharedPushConsent) {
  const timezone =
    (profile || (await db.doc(`users/${uid}`).get()).data() || {}).timezone ||
    null;
  if (!timezone) return false; // skip-on-null-tz (no overnight pings)

  // From 10:00 local, never inside quiet hours.
  const localHour = localHourInTz(now, timezone);
  if (
    withinQuietHours(localHour) ||
    localHour === null ||
    localHour < pushBudget.BADGE_EARLIEST_HOUR
  )
    return false;

  // Check consent BEFORE fetching streaks/data and settings/pushState so
  // opted-out or badge-muted users incur zero extra subcollection reads.
  const pushConsent =
    sharedPushConsent !== undefined
      ? sharedPushConsent
      : (await db.doc(`users/${uid}/settings/push`).get()).data() || null;
  if (!mayTargetUserConsent(pushConsent, "badge")) return false;

  const [streakSnap, stateSnap] = await Promise.all([
    db.doc(`users/${uid}/streaks/data`).get(),
    db.doc(`users/${uid}/settings/pushState`).get(),
  ]);

  const state = stateSnap.data() || {};
  // ≤1/day idempotency (local day).
  const todayKey = localDateKeyInTz(now, timezone);
  if (state.lastBadgePushDateKey === todayKey) return false;

  const badges = (streakSnap.data() || {}).badges || [];
  const pushedBadgeIds = state.pushedBadgeIds || [];
  const fresh = pushableBadgeIds(badges, pushedBadgeIds, now);
  if (fresh.length === 0) return false;

  // Q60: not marked pushed when it waits, so a later hour can send it.
  const claim = await claimTodaysPush(uid, "badge", now, timezone);
  if (!claim) return false;

  const registrations = await leaseClaimedPushRegistrations(uid);
  const tokens = registrations.map((r) => r.token);
  if (tokens.length === 0) {
    await releaseTodaysPush(uid, claim);
    return false;
  }

  let batch;
  try {
    batch = await admin.messaging().sendEachForMulticast({
      tokens,
      ...withNativePushAlert(buildBadgeNudgeMessage(), uid),
    });
  } catch (error) {
    await releaseTodaysPush(uid, claim);
    throw error;
  } finally {
    await releaseClaimedPushSendLeases(uid, registrations);
  }

  // Prune dead tokens (Q4 prune-on-send-error) via server-owned release.
  await pruneDeadPushTokens(uid, registrations, batch);
  if (batch.successCount === 0) await releaseTodaysPush(uid, claim);

  // Mark these badge ids pushed + today's ≤1/day marker. Union with the
  // existing set so an earlier day's pushes aren't forgotten.
  const pushedUnion = Array.from(new Set([...pushedBadgeIds, ...fresh]));
  await db
    .doc(`users/${uid}/settings/pushState`)
    .set(
      { pushedBadgeIds: pushedUnion, lastBadgePushDateKey: todayKey },
      { merge: true }
    );

  return batch.successCount > 0;
}

// Push #961 / weekly recap #967 — Monday 09:00 LOCAL recap push (the review
// reminder's one time, App1 Q26; it was 08:00 against the phone's 09:00). Celebratory
// when the user kept up; fell-behind-aware (deep-links the Programme page where
// the FellBehindSheet surfaces) when they ran <50% of their weekly target last
// week. Fell-behind status is computed FRESH here from the user's own prior
// week, NOT read from the persisted `pendingFellBehindPrompt`, so a run saved
// after `weeklyFellBehindCheck` graded the week at 05:00 on the same Monday
// still counts. It shares the
// `_fellBehindRatio` computation with that check (single source of truth), and
// when behind it ensures the flag is written (idempotent merge, same shape) so
// the deep-link target reliably exists when the user taps. Counts under the
// day's one push (App1 Q60, lib/pushBudget.js), second in its order: it gives
// way to an evening reminder still to come that day, which protects a streak
// and cannot wait, where the review waits on Home all week. That reverses
// #967's recap > streak, which wrote `lastStreakNudgeDateKey` to silence the
// evening's reminder; the budget now keeps the day to one push. It stays on
// until the person turns it off (App1 Q62 reversed, 9 December 2026).
// ≤1 recap/day via `lastRecapDateKey`. Runs inside the existing hourly sweep
// (no second active-user pass).
//
// #576 reconciliation: #576's "Friday weekly check-in" is the Watch/APNs sender
// off the same fell-behind signal; this is the FCM web/phone transport. They
// intentionally differ by transport + cadence and SHARE the `_fellBehindRatio`
// computation rather than each re-deriving "who's behind".
const RECAP_LOCAL_HOUR = reminderChoices.REVIEW_REMINDER_HOUR;
const RECAP_LOCAL_WEEKDAY = 1; // Monday (0=Sun..6=Sat)

async function maybeSendWeeklyRecap(uid, now, profile, sharedPushConsent) {
  // Cheap gate first: the tz (from the sweep's read, or one profile read),
  // then the local Monday-09:00 check (skips the heavier reads on the other
  // 167 hours of the week).
  const timezone =
    (profile || (await db.doc(`users/${uid}`).get()).data() || {}).timezone ||
    null;
  if (!timezone) return false; // skip-on-null-tz (no overnight pings)
  if (localWeekdayInTz(now, timezone) !== RECAP_LOCAL_WEEKDAY) return false;
  if (!isLocalSendHour(now, timezone, RECAP_LOCAL_HOUR)) return false;

  const todayKey = localDateKeyInTz(now, timezone);

  const pushConsent =
    sharedPushConsent !== undefined
      ? sharedPushConsent
      : (await db.doc(`users/${uid}/settings/push`).get()).data() || null;
  if (!pushConsent || !pushConsent.enabled) return false;

  const stateSnap = await db.doc(`users/${uid}/settings/pushState`).get();

  // The person's Monday review reminder: on, and carried by push. Off, or
  // on the phone, the server sends nothing (App1 Q26).
  if (!(await reminderChoices.reviewReminderByPush(db, uid, pushConsent)))
    return false;

  const state = stateSnap.data() || {};
  if (state.lastRecapDateKey === todayKey) return false; // ≤1 recap/day

  // Fell-behind status computed fresh from the person's own last week (shared
  // helper, so it can't drift from weeklyFellBehindCheck). The UTC week was
  // the one before it east of UTC+9, where 09:00 on Monday is still Sunday in
  // UTC (K4). null → no prescriptive target (freeform / recovery / target<1)
  // → celebratory recap.
  const ctx = await readUserProgramContext(uid);
  const range = fellBehindWeek.priorLocalWeekRange(now.getTime(), timezone);
  let priorWeekRuns = [];
  if (ctx) {
    try {
      priorWeekRuns = await boundedReads.readRunsDated(
        ctx.userRef,
        range.weekStart,
        range.weekEnd
      );
    } catch (e) {
      console.warn(
        `maybeSendWeeklyRecap: runs query failed for ${uid}: ${e.message}`
      );
    }
  }
  const status = ctx
    ? _fellBehindRatio(
        ctx.profile,
        ctx.programState,
        priorWeekRuns,
        range.weekKey
      )
    : null;
  const behind = !!(status && status.fellBehind);
  // The recap opens the review, so it goes only when one waits.
  if (!behind && !(await weeklyRecap.reviewWaits(db, uid, range.weekEnd)))
    return false;

  // Q60: the day's one push, unless the evening reminder may still go.
  const claim = await claimTodaysPush(uid, "recap", now, timezone);
  if (!claim) return false;

  const registrations = await leaseClaimedPushRegistrations(uid);
  const tokens = registrations.map((r) => r.token);
  if (tokens.length === 0) {
    await releaseTodaysPush(uid, claim);
    return false;
  }

  const message = behind
    ? buildFellBehindRecapMessage()
    : buildWeeklyRecapMessage();
  let batch;
  try {
    batch = await admin
      .messaging()
      .sendEachForMulticast({ tokens, ...withNativePushAlert(message, uid) });
  } catch (error) {
    await releaseTodaysPush(uid, claim);
    throw error;
  } finally {
    await releaseClaimedPushSendLeases(uid, registrations);
  }

  // Prune dead tokens (Q4 prune-on-send-error) via server-owned release.
  await pruneDeadPushTokens(uid, registrations, batch);
  const delivered = batch.successCount > 0;
  if (!delivered) await releaseTodaysPush(uid, claim);

  // Behind → ensure the deep-link target exists. Write the fell-behind flag
  // (same shape weeklyFellBehindCheck writes) if it isn't already present for
  // this week, so a user who taps still lands on the FellBehindSheet when a
  // run saved since the 05:00 check put them behind. Idempotent +
  // deletion-lock guarded.
  const existingFlag =
    (ctx && ctx.programState && ctx.programState.pendingFellBehindPrompt) ||
    null;
  if (
    behind &&
    ctx &&
    !(existingFlag && existingFlag.weekKey === range.weekKey) &&
    (await accountDeletionLocks.shouldSystemWriteProceed(
      db,
      uid,
      "weeklyRecap"
    ))
  ) {
    await ctx.programRef.set(
      {
        pendingFellBehindPrompt: {
          weekKey: range.weekKey,
          completedRatio: status.completedRatio,
          realRunCount: status.realRunCount,
          weeklyTarget: status.weeklyTarget,
        },
      },
      { merge: true }
    );
  }

  // ≤1 recap/day. The evening's streak reminder is held back by the day's
  // one push, not by a streak marker (App1 Q60).
  await db
    .doc(`users/${uid}/settings/pushState`)
    .set({ lastRecapDateKey: todayKey }, { merge: true });

  return delivered;
}

exports.hourlyStreakNudge = functions
  .runWith(SESSION_SWEEP_CAP)
  .pubsub.schedule("0 * * * *")
  .timeZone("Etc/UTC")
  .onRun(() =>
    jobRuns.recordJobRun(db, "hourlyStreakNudge", async () => {
      let summary = null;
      try {
        console.log("hourlyStreakNudge: starting");
        const now = new Date();
        let sent = 0;
        let badgeSent = 0;
        let recapSent = 0;
        summary = await sweepActiveUsers({
          name: "hourlyStreakNudge",
          perUser: async (uid, profile) => {
            // Each nudge goes out at a local hour, never in quiet hours
            // and never without a timezone. The sweep's page holds the
            // user's document, so the hours when nothing can go out cost
            // no reads at all.
            const timezone = profile.timezone || null;
            if (!timezone || withinQuietHours(localHourInTz(now, timezone))) {
              return;
            }
            // All three senders (recap, streak, badge) require global push
            // opt-in. Reading `settings/push` once here short-circuits every
            // non-push user before deletion-lock, reminders, streaks, and
            // pushState reads (~6-8 Firestore reads saved per user per hour).
            const pushConsent =
              (await db.doc(`users/${uid}/settings/push`).get()).data() || null;
            if (!pushConsent || !pushConsent.enabled) {
              return;
            }
            if (!(await reminderReach.loggedLately(db, uid, profile, now))) {
              return;
            }
            if (
              !(await accountDeletionLocks.shouldSystemWriteProceed(
                db,
                uid,
                "hourlyStreakNudge"
              ))
            ) {
              return;
            }
            // Three independent send-decisions per user in one sweep (avoids a
            // second pass over the same accounts — cost). A throw in one must not
            // skip the others. All three share the day's one push (App1 Q60,
            // lib/pushBudget.js), whose order decides between them.
            try {
              if (await maybeSendWeeklyRecap(uid, now, profile, pushConsent))
                recapSent++;
            } catch (e) {
              console.error("hourlyStreakNudge: recap send failed", {
                uid,
                message: e.message,
              });
            }
            try {
              if (await maybeSendStreakNudge(uid, now, profile, pushConsent))
                sent++;
            } catch (e) {
              console.error("hourlyStreakNudge: streak send failed", {
                uid,
                message: e.message,
              });
            }
            try {
              if (await maybeSendBadgeNudge(uid, now, profile, pushConsent))
                badgeSent++;
            } catch (e) {
              console.error("hourlyStreakNudge: badge send failed", {
                uid,
                message: e.message,
              });
            }
          },
        });
        console.log(
          `hourlyStreakNudge: done — sent=${sent} badgeSent=${badgeSent} recapSent=${recapSent}`
        );
      } catch (err) {
        console.error("hourlyStreakNudge: fatal error:", {
          message: err.message,
          stack: err.stack,
        });
        // Recorded as failed (lib/jobRuns.js), not as a success.
        throw err;
      }
      return summary;
    })
  );

// Exported for per-user decision+send testing (mirrors the reconciliation
// sweep's _runDailyRaceReconciliationForUser convention).
exports._maybeSendStreakNudge = maybeSendStreakNudge;
exports._maybeSendBadgeNudge = maybeSendBadgeNudge;
// Exported for the cold-start badge test, which must reach this function
// WITHOUT going through a trigger. Driven through onRunCreated instead, the
// deletion-guard assertion is satisfied by the TRIGGER's entry guard and
// says nothing about this one — a mutation deleting the guard below left
// that test green.
exports._awardMilestoneBadges = awardMilestoneBadges;
exports._maybeSendWeeklyRecap = maybeSendWeeklyRecap;

function challengeNotificationOptions(uid, now, profile) {
  return {
    db,
    uid,
    now,
    profile,
    serverTimestamp: admin.firestore.FieldValue.serverTimestamp(),
    leaseRegistrations: leaseClaimedPushRegistrations,
    releaseRegistrations: releaseClaimedPushSendLeases,
    send: (message) => admin.messaging().sendEachForMulticast(message),
    prune: pruneDeadPushTokens,
    // App1 Q60: the day's one push, after the review and the evening
    // reminder in its order (lib/pushBudget.js).
    budget: {
      claim: (kind, timezone) => claimTodaysPush(uid, kind, now, timezone),
      release: (claimId) => releaseTodaysPush(uid, claimId),
    },
  };
}

async function maybeSendChallengeAnnouncement(uid, now, profile) {
  return challengeAnnouncements.maybeSendAnnouncement(
    challengeNotificationOptions(uid, now, profile)
  );
}

async function maybeSendChallengeReminder(uid, now, profile) {
  return challengeAnnouncements.maybeSendReminder(
    challengeNotificationOptions(uid, now, profile)
  );
}

// Announce only the current local edition at ~09:00 on days1–3, and remind
// opted-in members once in the final three days if a joined goal has a next tier.
// Each campaign has an independent account/month claim. This is
// separate from rollover (which creates tomorrow's definitions in advance).
// Failed work is eligible for a later scheduled catchup sweep. Atomic
// per-month claims prevent duplicate banners if a sweep is repeated.
exports.hourlyChallengeAnnouncements = functions
  .runWith(SCHEDULED_CAP)
  .pubsub.schedule("0 * * * *")
  .timeZone("Etc/UTC")
  .onRun(() =>
    jobRuns.recordJobRun(db, "hourlyChallengeAnnouncements", async () => {
      const now = new Date();
      await challengeAnnouncements.sweepAnnouncementUsers({
        db,
        now,
        documentId: admin.firestore.FieldPath.documentId(),
        includeReminders: true,
        perUser: async (uid, profile) => {
          // The all-users pass is needed for opted-in lapsed accounts. Avoid
          // deletion-ledger reads for the other local-hour buckets.
          if (
            !isLocalSendHour(
              now,
              profile?.timezone,
              challengeAnnouncements.LOCAL_HOUR
            )
          )
            return;
          const wantAnnouncement = challengeAnnouncements.isSweepWindow(now);
          const wantReminder =
            challengeAnnouncements.isReminderSweepWindow(now);
          if (!wantAnnouncement && !wantReminder) return;
          if (
            await accountDeletionLocks.shouldSystemWriteProceed(
              db,
              uid,
              "hourlyChallengeAnnouncements"
            )
          ) {
            if (wantAnnouncement)
              await maybeSendChallengeAnnouncement(uid, now, profile);
            if (wantReminder)
              await maybeSendChallengeReminder(uid, now, profile);
          }
        },
      });
      return null;
    })
  );

exports._maybeSendChallengeAnnouncement = maybeSendChallengeAnnouncement;

// ══════════════════════════════════════════════
// App1 Q18 — pushes from people (lib/socialPush.js)
// ══════════════════════════════════════════════
//
// A comment, a follow request (both ways), an invite joined and a league
// result push as their tray row is written; props come together once a
// day at 19:00 local. Outside App1 Q60's budget, which is for pushes not
// from a person. createNotification is still the one writer of the rows,
// with the block check and the recipient's switch; the push follows a row
// it wrote, and is checked again as it goes.

/** One push to an account's devices: leased, sent, released, pruned.
 *  `message` is complete (`withNativePushAlert` already applied). */
async function sendPushToAccount(uid, message) {
  const registrations = await leaseClaimedPushRegistrations(uid);
  const tokens = registrations.map((r) => r.token);
  if (tokens.length === 0) return false;
  let batch;
  try {
    batch = await admin
      .messaging()
      .sendEachForMulticast({ tokens, ...message });
  } finally {
    await releaseClaimedPushSendLeases(uid, registrations);
  }
  await pruneDeadPushTokens(uid, registrations, batch);
  return batch.successCount > 0;
}

/** Whether `uid` takes a social push of `type` now: the account takes
 *  push, and the switch for the kind is still on. */
async function takesSocialPush(uid, type, profile) {
  const consent =
    (await db.doc(`users/${uid}/settings/push`).get()).data() || null;
  if (!consent || consent.enabled !== true) return false;
  return wantsNotification((profile || {}).notificationPreferences, type);
}

/** Whether a push may carry `fromUid`'s act to `uid`: someone else, with
 *  no block either way and no restriction. Every named sender meets these
 *  checks; a league result names none (socialPush.pushSender). */
async function mayPushFrom(uid, fromUid) {
  if (typeof fromUid !== "string" || !fromUid || fromUid === uid) return false;
  if (await blockGuard.isBlockedBetween(db, uid, fromUid)) return false;
  return !(await restriction.isRestricted(db, fromUid));
}

/** A social push as it goes: quietly in the person's quiet hours, and
 *  gone after a day undelivered. */
function socialDelivery(message, uid, now, timezone) {
  let full = withNativePushAlert(message, uid);
  if (socialPush.quietNow(now, timezone)) full = socialPush.quietly(full);
  return socialPush.withSocialDelivery(full, now);
}

function propsBundleRef(uid) {
  return db.doc(`users/${uid}/settings/${socialPush.PROPS_BUNDLE_DOC}`);
}

/** Props given: into the bundle due at the next 19:00 local. */
async function addToPropsBundle(uid, item, timezone, now) {
  if (
    typeof item.fromUserId !== "string" ||
    typeof item.activityId !== "string"
  )
    return;
  const due = socialPush.propsBundleDueAt(now, timezone);
  if (!due) return;
  const ref = propsBundleRef(uid);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const bundle = snap.exists ? snap.data() : null;
    tx.set(ref, {
      propsBundleDueAt:
        (bundle && bundle.propsBundleDueAt) ||
        admin.firestore.Timestamp.fromDate(due),
      entries: socialPush.withProps(bundle, {
        from: item.fromUserId,
        activityId: item.activityId,
        name: item.fromName,
      }),
    });
  });
}

/** Props taken back before the bundle went: out of it. */
async function removeFromPropsBundle(uid, item) {
  const ref = propsBundleRef(uid);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return;
    const entries = socialPush.withoutProps(snap.data(), {
      from: item.fromUserId,
      activityId: item.activityId,
    });
    if (entries.length === 0) tx.delete(ref);
    else tx.set(ref, { ...snap.data(), entries });
  });
}

async function handleNotificationItemWrite(change, context) {
  const { uid } = context.params;
  const before = change.before.exists ? change.before.data() || {} : null;
  const after = change.after.exists ? change.after.data() || {} : null;
  const type = (after || before || {}).type;
  const bundled = type === socialPush.BUNDLED_PUSH_TYPE;
  if (!bundled && !socialPush.SOCIAL_PUSH_TYPES.includes(type)) return null;
  if (!after) {
    if (bundled) await removeFromPropsBundle(uid, before);
    return null;
  }
  if (!socialPush.isNewNotice(before, after)) return null;
  const sender = socialPush.pushSender(after);
  if (!sender) return null;
  if (
    !(await accountDeletionLocks.shouldSystemWriteProceed(
      db,
      uid,
      "onNotificationItemWritten"
    ))
  )
    return null;
  const profile = (await db.doc(`users/${uid}`).get()).data() || {};
  if (
    !(await takesSocialPush(uid, type, profile)) ||
    (!sender.system && !(await mayPushFrom(uid, sender.from)))
  )
    return null;
  const now = new Date();
  if (bundled) {
    await addToPropsBundle(uid, after, profile.timezone || null, now);
    return null;
  }
  const message = socialPush.socialPushMessage(after);
  const key = socialPush.noticeKey(after);
  if (!message || !key) return null;
  // Claimed on the row before it goes: a retried event never sends twice.
  const claimed = await db.runTransaction(async (tx) => {
    const snap = await tx.get(change.after.ref);
    if (!snap.exists) return false;
    const row = snap.data() || {};
    if (socialPush.noticeKey(row) !== key || row.pushReceipt === key)
      return false;
    tx.update(change.after.ref, { pushReceipt: key });
    return true;
  });
  if (!claimed) return null;
  await sendPushToAccount(
    uid,
    socialDelivery(message, uid, now, profile.timezone || null)
  );
  return null;
}

// Every row of the tray passes here; only the kinds above do anything,
// and only for a new notice (a read, a carried name or the push's own
// receipt is an update with the same createdAt). Retried when it throws,
// which is safe twice: the push is claimed on its row before it goes, so a
// second delivery sends nothing again, and the bundle's writes replace one
// entry per person and session. A push more than a day late is dropped.
exports.onNotificationItemWritten = functions
  .runWith({ ...TRIGGER_CAP, failurePolicy: true })
  .firestore.document("notifications/{uid}/items/{itemId}")
  .onWrite(async (change, context) => {
    if (pastRetryWindow(context)) return null;
    return handleNotificationItemWrite(change, context);
  });

/** Sends one bundle that is due, and clears it first: a sweep run twice
 *  sends it once. Props from someone since blocked or restricted are left
 *  out; nothing left, nothing sent. */
async function sendPropsBundle(ref, now) {
  const parts = ref.path.split("/");
  if (
    parts.length !== 4 ||
    parts[0] !== "users" ||
    parts[3] !== socialPush.PROPS_BUNDLE_DOC
  ) {
    // A due time on a document that is not a bundle was written by a
    // client before the rules refused it. Left there it is read first by
    // every hourly sweep, and a thousand of them kept every real bundle
    // out of the sweep's read for good. Take the field off; the rest of
    // the document is its owner's.
    await ref.update({
      propsBundleDueAt: admin.firestore.FieldValue.delete(),
    });
    return false;
  }
  const uid = parts[1];
  const bundle = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return null;
    const data = snap.data() || {};
    const dueAt = socialPush.millisOf(data.propsBundleDueAt);
    if (dueAt === null || dueAt > now.getTime()) return null;
    tx.delete(ref);
    return data;
  });
  if (!bundle) return false;
  if (
    !(await accountDeletionLocks.shouldSystemWriteProceed(
      db,
      uid,
      "hourlyPropsBundle"
    ))
  )
    return false;
  const profile = (await db.doc(`users/${uid}`).get()).data() || {};
  if (!(await takesSocialPush(uid, socialPush.BUNDLED_PUSH_TYPE, profile)))
    return false;
  const entries = [];
  for (const entry of socialPush.bundleEntries(bundle))
    if (await mayPushFrom(uid, entry.from)) entries.push(entry);
  const sessions = [...new Set(entries.map((entry) => entry.activityId))];
  const sessionTypes = {};
  if (sessions.length === 1) {
    const activity = await db.doc(`activities/${sessions[0]}`).get();
    if (activity.exists) sessionTypes[sessions[0]] = activity.data().type;
  }
  const message = socialPush.propsBundleMessage(entries, { sessionTypes });
  if (!message) return false;
  return sendPushToAccount(
    uid,
    socialDelivery(message, uid, now, profile.timezone || null)
  );
}

// The props bundles that are due (lib/socialPush.js: 19:00 local), on the
// hour. A collection-group read of the one settings document that carries
// `propsBundleDueAt` (firestore.indexes.json holds its index).
exports.hourlyPropsBundle = functions
  .runWith(SCHEDULED_CAP)
  .pubsub.schedule("0 * * * *")
  .timeZone("Etc/UTC")
  .onRun(() =>
    jobRuns.recordJobRun(db, "hourlyPropsBundle", async () => {
      const now = new Date();
      const due = await db
        .collectionGroup("settings")
        .where(
          "propsBundleDueAt",
          "<=",
          admin.firestore.Timestamp.fromDate(now)
        )
        .limit(1000)
        .get();
      let sent = 0;
      let failed = 0;
      for (let offset = 0; offset < due.docs.length; offset += 10) {
        await Promise.all(
          due.docs.slice(offset, offset + 10).map(async (doc) => {
            try {
              if (await sendPropsBundle(doc.ref, now)) sent++;
            } catch (error) {
              failed++;
              console.error("hourlyPropsBundle: send failed", {
                message: error && error.message,
              });
            }
          })
        );
      }
      return { due: due.size, sent, failed };
    })
  );

exports._handleNotificationItemWrite = handleNotificationItemWrite;
exports._sendPropsBundle = sendPropsBundle;

// Push #961 / #965 — on-demand test push (the device tracer). Sends a generic
// FCM message to the caller's own registered tokens so a user can confirm
// end-to-end delivery from Settings. Prunes dead tokens like the senders do.
exports.sendTestPush = functions
  .runWith(DEFAULT_HTTP_CAP)
  .https.onCall(async (data, context) => {
    if (!context.auth) {
      throw new functions.https.HttpsError("unauthenticated", "Auth required.");
    }
    const uid = context.auth.uid;
    // Outside the try below, which converts every throw into an
    // `ok: false` result: a deleting account and a rate limit are refusals
    // the client must see as errors, not as delivery reports. The lock
    // goes first because the limiter writes, and so does the send lease.
    await accountDeletionLocks.assertCallableActorNotDeleting(db, uid);
    if (await isRateLimited(uid, "sendTestPush", 5, 600_000)) {
      throw new functions.https.HttpsError(
        "resource-exhausted",
        "Too many test pushes. Wait a few minutes and try again."
      );
    }
    try {
      const registrations = await leaseClaimedPushRegistrations(uid);
      const tokens = registrations.map((r) => r.token);
      if (tokens.length === 0) {
        return { ok: false, reason: "no-registered-device", sent: 0 };
      }
      let batch;
      try {
        // Data-only (no top-level `notification`) so the SW's
        // onBackgroundMessage reliably fires on iOS PWAs and renders it.
        // Title/body travel in `data`.
        batch = await admin.messaging().sendEachForMulticast({
          tokens,
          ...withNativePushAlert(
            {
              data: {
                type: "test",
                route: "/",
                title: "Tropos",
                body: "Push notifications are working on this device.",
              },
            },
            uid
          ),
        });
      } catch (err) {
        console.error("sendTestPush: FCM send threw", {
          uid,
          code: err.code,
          message: err.message,
        });
        return {
          ok: false,
          reason: "send-threw",
          detail: err.code || err.message || "unknown",
          sent: 0,
        };
      } finally {
        // Release send leases before pruning (prune uses releaseTokenIfOwned).
        await releaseClaimedPushSendLeases(uid, registrations);
      }
      const dead = await pruneDeadPushTokens(uid, registrations, batch);
      if (batch.successCount === 0) {
        // Every token rejected — surface the first failure's FCM code so the
        // client (and we) can see WHY nothing arrived (e.g.
        // messaging/third-party-auth-error = VAPID/key mismatch on web push).
        const firstFail = (batch.responses || []).find((r) => r && !r.success);
        const code =
          (firstFail && firstFail.error && firstFail.error.code) || "unknown";
        console.error("sendTestPush: 0 delivered", {
          uid,
          code,
          pruned: dead.length,
        });
        return {
          ok: false,
          reason: "send-failed",
          detail: code,
          sent: 0,
          pruned: dead.length,
        };
      }
      return {
        ok: true,
        sent: batch.successCount,
        pruned: dead.length,
      };
    } catch (err) {
      // Any unguarded throw (devices read, admin.messaging init, etc.) — surface
      // the real message instead of an opaque functions/internal to the client.
      console.error("sendTestPush: handler threw", {
        uid,
        code: err.code,
        message: err.message,
        stack: err.stack,
      });
      return {
        ok: false,
        reason: "handler-threw",
        detail: err.code || err.message || "unknown",
        sent: 0,
      };
    }
  });

// ══════════════════════════════════════════════
// PR-L L1 + L3 — daily race-reconciliation sweep
// ══════════════════════════════════════════════
//
// Server-authoritative replacement for two `useEffect`-driven writes
// that today live in `useProgram.ts`:
//
//   L1 (race-no-show): when a user is in race_prep mode, the race
//   date passed >3 days ago, and no real race-templated saved run
//   matched the race-day slot, transition `runDay.status` from
//   "planned" to "race_no_show". Mirrors the client effect at
//   `useProgram.ts:364-403` so non-React clients (Apple Watch,
//   future native) reach the same state without per-client logic.
//
//   L3 (recovery-exit): when `runPlan.phase === "recovery"` and
//   today is past `recoveryEndDate + 7d` (PR-C's grace window),
//   clear `runPlan.phase` + `recoveryEndDate`. Mirrors the client
//   effect at `useProgram.ts:421-443`.
//
// Both passes share the same user-iteration scaffolding from
// `weeklyPerformanceRollup` — bounded `lastActiveAt >= now - 30d`
// query so a single bad write can't run away across the full users
// collection. Per-user writes are idempotent (transition gate +
// phase guard) so re-runs are safe.
//
// The PR-L L5 chunk (later in the arc) deletes the client effects
// once these triggers are production-verified. Until then the
// client effects + server triggers both run; their idempotency
// makes overlap safe — last-writer-wins on the same shape, and
// they write the same shape.

// Race-day completion rule — extracted to ./lib/raceDayCompletion.js so the
// rule that ACTUALLY RUNS is importable and pinned by golden fixtures. It is
// a deliberate NON-mirror of the client's claim-map rule (different question,
// different data shape); see that module's header.
const raceDayCompletion = lazyMod("./lib/raceDayCompletion");

// Date helpers — `utcDateString` (YYYY-MM-DD in UTC) and
// `parseUtcDate` (YYYY-MM-DD → UTC 00:00 Date) live in
// `./lib/dateUtils.js`. Aliased locally to keep the existing
// `_utcDateString` / `_parseUtcDate` test-surface exports stable.
const _utcDateString = utcDateString;
const _parseUtcDate = parseUtcDate;

/** Server-side equivalent of Q1 P4's strict race-day match check.
 *  Iterates a bounded list of saved runs (date-filtered before the
 *  call) and returns true if any one of them matches the race
 *  template at ≥95% planned distance.
 *
 *  Saved-run docs carry the planMetadata flattened: `actualTemplateId`
 *  is what RunSummary writes — there is no plain `templateId` field.
 *  Also defends against `isInvalid` / `savedAnyway` runs counting
 *  as a race match (a "Save anyway" on a borked GPS trace must not
 *  clear no-show). */
const _hasStrictRaceMatch = raceDayCompletion.hasStrictRaceMatch;

// The decisions themselves (L1, L3 and L4 for the sweep below, L2 for
// onRunCreated further down) live in ./lib/raceReconciliation.js, pure, so
// the rules that run can be required without firebase-admin. The `_`
// aliases keep every call site and test export in this file unchanged.
const raceReconciliation = lazyMod("./lib/raceReconciliation");
const _needsRaceNoShowEvaluation = raceReconciliation.needsRaceNoShowEvaluation;
const _decideReconciliationActions =
  raceReconciliation.decideReconciliationActions;
const _recoveryEndDateForRace = raceReconciliation.recoveryEndDateForRace;
const _decideRecoveryEntry = raceReconciliation.decideRecoveryEntry;

/** Per-user worker. Thin I/O wrapper around `_decideReconciliationActions`.
 *  Reads profile + programState, fetches the race-day saved-runs
 *  bucket when the decision function says it'll need it, then
 *  applies the update (with the R1A tombstone guard immediately
 *  before the write). Returns a log payload for the outer loop. */
async function _runDailyRaceReconciliationForUser(uid) {
  const ctx = await readUserProgramContext(uid);
  if (!ctx) {
    return {
      noShowWritten: false,
      recoveryCleared: false,
      noShowCleared: false,
      orphanedGoalCleared: false,
    };
  }
  const { userRef, programRef, profile, programState, programUpdateTime } = ctx;
  const nowMs = Date.now();

  // Only do the bounded saved-runs query when the L1 pass would
  // need it — saves an I/O round trip for the common case where
  // the user isn't in race_prep / their race hasn't passed grace /
  // their slot is already terminal.
  let savedRunsForRaceDate = [];
  if (_needsRaceNoShowEvaluation(profile, programState, nowMs)) {
    const raceDate = programState.runPlan.raceGoal.targetDate;
    try {
      savedRunsForRaceDate = await boundedReads.readDated(userRef, "runs", {
        from: raceDate,
        to: raceDate,
        fields: raceDayCompletion.RACE_RUN_FIELDS,
        take: raceDayCompletion.takeRaceRun,
      });
    } catch (err) {
      console.warn(
        `dailyRaceReconciliationSweep: runs query failed for ${uid}: ${err.message}`
      );
    }
  }

  const {
    payload,
    profilePayload,
    noShowWritten,
    recoveryCleared,
    noShowCleared,
    orphanedGoalCleared,
  } = _decideReconciliationActions(
    profile,
    programState,
    savedRunsForRaceDate,
    nowMs
  );

  if (!payload && !profilePayload) {
    return {
      noShowWritten,
      recoveryCleared,
      noShowCleared,
      orphanedGoalCleared,
    };
  }

  // R1A: tombstone guard immediately before the write — per spec
  // systemWriterCheckTiming, the active-users query happened
  // seconds-to-minutes ago and the user may have started deletion
  // since.
  if (
    !(await accountDeletionLocks.shouldSystemWriteProceed(
      db,
      uid,
      "dailyRaceReconciliationSweep"
    ))
  ) {
    return {
      noShowWritten: false,
      recoveryCleared: false,
      noShowCleared: false,
      orphanedGoalCleared: false,
    };
  }
  // Run9 3b — programState (runDays / runPlan) and the profile (materialized
  // runMode + raceGoal) are separate docs. Write both when present.
  //
  // CF3: the programState payload REPLACES the whole runDays array, so a plain
  // merge could clobber a concurrent edit made between our read and this write.
  // maxInstances:1 makes the sweep itself non-concurrent, but a client edit or
  // an onRunCreated recovery-entry could touch programState in between. Guard it
  // with a compare-and-swap: re-read inside a transaction and skip the write if
  // the doc changed since our decision snapshot — the decision is idempotent
  // against post-write state, so the next daily sweep self-heals. `wrote`
  // tracks whether it landed so the observability flags don't over-report a
  // skipped write. The profile payload has no array-overwrite hazard → plain
  // merge.
  let programWritten = !payload;
  if (payload) {
    await db.runTransaction(async (tx) => {
      const fresh = await tx.get(programRef);
      const changed =
        programUpdateTime &&
        fresh.updateTime &&
        !fresh.updateTime.isEqual(programUpdateTime);
      if (changed) return; // concurrent edit — skip; self-heals next sweep
      tx.set(programRef, payload, { merge: true });
      programWritten = true;
    });
  }
  if (profilePayload) {
    await userRef.set(profilePayload, { merge: true });
  }
  // If the CAS skipped the programState write, its state transitions didn't
  // land — report not-written so the sweep log stays honest (self-heals next
  // sweep). The concurrent edit that won is a valid newer state.
  if (!programWritten) {
    return {
      noShowWritten: false,
      recoveryCleared: false,
      noShowCleared: false,
      orphanedGoalCleared: false,
    };
  }
  // Include noShowCleared so the sweep's observability counter increments when
  // an L4 clear actually writes (the early no-write return above already did).
  // An orphaned goal writes no programState (`programWritten` starts true).
  return { noShowWritten, recoveryCleared, noShowCleared, orphanedGoalCleared };
}

// ── Scheduled: daily race-reconciliation sweep (04:00 UTC) ──

exports.dailyRaceReconciliationSweep = functions
  .runWith(SCHEDULED_CAP)
  .pubsub.schedule("0 4 * * *")
  .timeZone("Etc/UTC")
  .onRun(() =>
    jobRuns.recordJobRun(db, "dailyRaceReconciliationSweep", async () => {
      let summary = null;
      try {
        console.log("dailyRaceReconciliationSweep: starting");
        let totalNoShow = 0;
        let totalRecoveryCleared = 0;
        let totalNoShowCleared = 0;
        let totalOrphanedGoalCleared = 0;
        summary = await sweepActiveUsers({
          name: "dailyRaceReconciliationSweep",
          cutoffDays: 30,
          perUser: async (uid) => {
            const {
              noShowWritten,
              recoveryCleared,
              noShowCleared,
              orphanedGoalCleared,
            } = await _runDailyRaceReconciliationForUser(uid);
            if (noShowWritten) totalNoShow += 1;
            if (recoveryCleared) totalRecoveryCleared += 1;
            if (noShowCleared) totalNoShowCleared += 1;
            if (orphanedGoalCleared) totalOrphanedGoalCleared += 1;
          },
        });
        console.log(
          `dailyRaceReconciliationSweep: done — ` +
            `noShow=${totalNoShow}, recoveryCleared=${totalRecoveryCleared}, ` +
            `noShowCleared=${totalNoShowCleared}, ` +
            `orphanedGoalCleared=${totalOrphanedGoalCleared}`
        );
      } catch (err) {
        console.error("dailyRaceReconciliationSweep: fatal error:", {
          message: err.message,
          stack: err.stack,
        });
        // Recorded as failed (lib/jobRuns.js), not as a success.
        throw err;
      }
      return summary;
    })
  );

// Test surface — the per-user worker is the meaningful unit. Export
// it (and the helpers) under leading-underscore aliases so unit
// tests can drive specific paths without spinning up the pubsub
// harness end-to-end.
exports._runDailyRaceReconciliationForUser = _runDailyRaceReconciliationForUser;
exports._hasStrictRaceMatch = _hasStrictRaceMatch;
exports._utcDateString = _utcDateString;
exports._decideReconciliationActions = _decideReconciliationActions;
exports._needsRaceNoShowEvaluation = _needsRaceNoShowEvaluation;
exports._recoveryEndDateForRace = _recoveryEndDateForRace;

// ══════════════════════════════════════════════
// Plan groups (Soc15): how many people are training for each race
// ══════════════════════════════════════════════
//
// `raceCohorts/{spaceId}` = { count, updatedAt }, a count aggregation over
// the race goals bound to that race space whose race is still ahead
// (lib/raceCohorts.js). Recounted, never incremented.

/**
 * A write to a user document that sets, moves or clears a race goal bound
 * to a race space recounts the old space and the new one.
 *
 * Why a trigger on `users/{uid}` rather than a call in each writer: the
 * goal has many writers. `completeOnboarding` and `configurePlan` send it
 * whole, `applyProgramCommand` writes it as a profile effect (the recovery
 * exit), `dailyRaceReconciliationSweep` clears it after a race, the rules
 * still let the owner's own client write it, and account deletion removes
 * the document. One trigger sees all of them, deletion included, and a
 * writer added later cannot forget to recount. Almost every write to the
 * document leaves the goal's space and race day alone, and returns before
 * it reads anything.
 *
 * Not held back for an account being deleted: the recount stores a number
 * about the race, nothing about the person, and the deleted document is
 * exactly what it must stop counting. Retried: a second delivery counts the
 * same people, and an older count never replaces a newer one.
 */
exports.onRaceGoalWritten = functions
  .runWith({ ...TRIGGER_CAP, failurePolicy: true })
  .firestore.document("users/{uid}")
  .onWrite(async (change, context) => {
    if (pastRetryWindow(context)) return null;
    const spaceIds = raceCohorts.spacesToRecount(
      change.before.exists ? change.before.data() : null,
      change.after.exists ? change.after.data() : null
    );
    if (spaceIds.length === 0) return null;
    const steps = triggerSteps("onRaceGoalWritten");
    for (const spaceId of spaceIds) {
      await steps.run(spaceId, () =>
        raceCohorts.recountRaceCohort(db, spaceId)
      );
    }
    steps.settle();
    return null;
  });

/**
 * dailyRaceCohortRecount — every race still ahead, counted again each
 * night at 04:30 UTC, after the race reconciliation sweep has cleared the
 * goals of races that are over. It puts right a count whose trigger gave
 * up and fills in the races nobody has changed a goal for since this
 * shipped; a race already past is skipped.
 */
exports.dailyRaceCohortRecount = functions
  .runWith(SCHEDULED_CAP)
  .pubsub.schedule("30 4 * * *")
  .timeZone("Etc/UTC")
  .onRun(() =>
    jobRuns.recordJobRun(db, "dailyRaceCohortRecount", async () => {
      const summary = await raceCohorts.sweepRaceCohorts(db, {
        log: functions.logger,
      });
      functions.logger.info("dailyRaceCohortRecount.done", summary);
      return summary;
    })
  );

// ══════════════════════════════════════════════
// A Space's members' sessions and its week (Run27 call 11)
// ══════════════════════════════════════════════
//
// `spaces/{spaceId}/sessions/{activityId}` routes a member's public post to
// the Spaces they are in (lib/spaceFeed.js). `spaces/{spaceId}/weeks/{weekKey}`
// is the Space's week in figures that name no one, counted from each
// member's credit in `users/{uid}/spaceWeeks` (lib/spaceWeeks.js). Both are
// written only here and by the session triggers, and each writer reads the
// facts again, so a retried or doubled delivery writes the same thing.

/**
 * A post created public, made public, narrowed, flagged or deleted: its
 * rows in the Spaces match what is true of it now. Every other write (a
 * prop, a comment count, a map image) returns before reading anything.
 *
 * A post its author gives an audience after it was made is one more shared
 * post, so it is checked as a new one is (onActivityCreated checks those)
 * before its rows are worked out.
 *
 * Not held back for an account being deleted: it reads the deletion freeze
 * in its transaction and then only removes rows.
 */
exports.onActivitySpaceRows = functions
  .runWith({ ...TRIGGER_CAP, failurePolicy: true })
  .firestore.document("activities/{activityId}")
  .onWrite(async (change, context) => {
    if (pastRetryWindow(context)) return null;
    const before = change.before.exists ? change.before.data() : null;
    const after = change.after.exists ? change.after.data() : null;
    if (!spaceFeed.activityWriteMayMoveRows(before, after)) return null;
    if (before && !sharedPosts.isShared(before) && sharedPosts.isShared(after))
      await postMayBeShared(change.after.ref, after, {
        asked: true,
        // By when it was widened: a retry of this write leaves a notice its
        // author has read as it is, and widening it again brings it back.
        sourceEvent: socialFanout.notificationSourceEvent(
          { createTime: change.after.updateTime },
          context
        ),
      });
    await spaceFeed.syncActivityRows(db, context.params.activityId);
    return null;
  });

/**
 * A join or a leave (the member document is the app's own write, and
 * account deletion's): the member's public posts come into the Space or go
 * from it, and their week counts in it or stops counting. A rewrite of the
 * same membership (a resynced name or photo) changes neither.
 */
exports.onSpaceMemberWritten = functions
  .runWith({ ...TRIGGER_CAP, failurePolicy: true })
  .firestore.document("spaces/{spaceId}/members/{uid}")
  .onWrite(async (change, context) => {
    if (pastRetryWindow(context)) return null;
    if (change.before.exists === change.after.exists) return null;
    const { spaceId, uid } = context.params;
    const steps = triggerSteps(`onSpaceMemberWritten ${spaceId}/${uid}`);
    await steps.run("sessions", () =>
      spaceFeed.syncMemberRows(db, spaceId, uid)
    );
    await steps.run("week", () => spaceWeeks.syncMemberWeeks(db, spaceId, uid));
    steps.settle();
    return null;
  });

/**
 * A restriction set or lifted (resolveReport, liftRestriction): a
 * restricted account reaches no one (S4e), so its posts leave every
 * Space's list and its sessions stop counting in every Space's week; once
 * lifted, its recent public posts and this week come back.
 */
exports.onRestrictionWritten = functions
  .runWith({ ...TRIGGER_CAP, failurePolicy: true })
  .firestore.document("globalRestrictedUids/{uid}")
  .onWrite(async (change, context) => {
    if (pastRetryWindow(context)) return null;
    if (change.before.exists === change.after.exists) return null;
    const { uid } = context.params;
    const steps = triggerSteps(`onRestrictionWritten ${uid}`);
    await steps.run("sessions", () =>
      change.after.exists
        ? spaceFeed.removeAuthorRows(db, uid)
        : spaceFeed.restoreAuthorRows(db, uid)
    );
    await steps.run("weeks", () => spaceWeeks.syncAuthorWeeks(db, uid));
    steps.settle();
    return null;
  });

// ══════════════════════════════════════════════
// PR-L L2 — recovery-entry on onRunCreated
// ══════════════════════════════════════════════
//
// Server-authoritative recovery-entry write. When a saved race-day
// run lands AND it satisfies Q1 P4 (strict ≥95% on a race-templated
// run) AND that race-day runDay's id hasn't already entered
// recovery (Q2 P28 per-race tracking via runPlan.completedRaces[]),
// write the recovery phase + end date.
//
// Replaces a piece of the previously-deleted `completeRunDay`
// writer's responsibility. Lives on `onRunCreated` rather than on
// the client because Apple Watch (and future native clients) will
// also write saved-runs but can't run the React state machine.
//
// Idempotency:
//   - Per-race via `completedRaces[]` (Q2 P28 — supersedes P14).
//     Same runDay claimed twice (e.g. user logged a race, deleted
//     it, re-logged it) writes recovery once.
//   - Multi-race plans (Round 3 stress #52) can enter recovery
//     per-race; the array grows with each completion.
//   - Self-correcting: if a previous race already entered recovery
//     and a newer race lands, the recoveryEndDate updates to the
//     new race's window (later race's recovery overrides).

/** Side-effect wrapper. Reads profile + programState for the user,
 *  runs the pure decision, applies the write when needed. Callable
 *  from `onRunCreated` after the existing flow finishes. Errors
 *  are caught + logged — recovery entry is best-effort, not worth
 *  taking down the rest of the trigger over.
 *
 *  No R1A guard here: the calling trigger (`onRunCreated`) already
 *  checks `shouldSystemWriteProceed` at the top. If the user is
 *  tombstoned, the trigger early-returns before reaching this
 *  function. */
async function _maybeWriteRecoveryEntryForRun(uid, savedRun) {
  try {
    const userRef = db.collection("users").doc(uid);
    const programRef = userRef.collection("programState").doc("current");

    // Read-check-write inside a transaction. onCreate triggers are
    // at-least-once and can run concurrently, so the previous plain
    // `.get()` → whole-runPlan spread → `set(merge)` had two races:
    //   (a) a redelivered/concurrent trigger read the same pre-write
    //       snapshot, so the Gate-6 `completedRaces.includes(id)`
    //       idempotency check passed twice and double-appended the
    //       same runDay id;
    //   (b) the whole-runPlan merge payload clobbered concurrent
    //       runPlan edits (dailyRaceReconciliationSweep L3 / client)
    //       that landed between the read and the write.
    // The transaction re-reads programState (and the profile) on the
    // fresh snapshot, re-runs `_decideRecoveryEntry` against it so the
    // includes() check + the completedRaces append both see committed
    // state, and writes ONLY the three fields that change. Firestore's
    // recursive merge leaves every other runPlan field (and any
    // concurrent edit to them) untouched.
    let logFields = null;
    await db.runTransaction(async (tx) => {
      const [userSnap, programSnap] = await Promise.all([
        tx.get(userRef),
        tx.get(programRef),
      ]);
      if (!userSnap.exists || !programSnap.exists) {
        return;
      }
      const profile = userSnap.data() || {};
      const programState = programSnap.data() || {};

      const decision = _decideRecoveryEntry(profile, programState, savedRun);
      if (!decision.write) {
        return;
      }

      // Minimal field-level merge — never the whole-runPlan spread.
      // The decision derived these from the fresh in-txn snapshot:
      // `completedRaces` is the fresh array + this race's id (no
      // double-append because the includes() check ran on the same
      // committed read), `phase`/`recoveryEndDate` are the new values.
      const { phase, recoveryEndDate, completedRaces } =
        decision.payload.runPlan;
      tx.set(
        programRef,
        { runPlan: { phase, recoveryEndDate, completedRaces } },
        { merge: true }
      );

      logFields = {
        raceDayRunDayId: decision.raceDayRunDayId,
        recoveryEndDate: decision.recoveryEndDate,
      };
    });

    if (logFields) {
      console.log(
        `onRunCreated: recovery-entry written for ${uid} ` +
          `(runDay=${logFields.raceDayRunDayId}, endDate=${logFields.recoveryEndDate})`
      );
    }
  } catch (err) {
    console.error(
      `onRunCreated: recovery-entry failed for ${uid}: ${err.message}`
    );
  }
}

exports._decideRecoveryEntry = _decideRecoveryEntry;
exports._maybeWriteRecoveryEntryForRun = _maybeWriteRecoveryEntryForRun;

// ══════════════════════════════════════════════
// CHALLENGE AUTO-PROGRESS HELPER
// ══════════════════════════════════════════════

/**
 * Apply an additive (SUM) challenge increment for `uid`.
 *
 * `sourceId` is the id of the activity driving the increment (the
 * workout/run doc id). It makes the apply IDEMPOTENT: onCreate triggers are
 * at-least-once, so a redelivery re-runs this whole body. Without a guard a
 * retry would increment currentValue a second time and permanently inflate
 * workout_count / total_volume / total_km. We record a per-participant marker
 * doc (`participants/{uid}/applied/{sourceId}`) inside the same transaction as
 * the increment; a re-apply for the same source is a no-op.
 *
 * The marker is a subcollection doc (not a map field on the participant) so it
 * stays bounded even for a long-running / perpetual challenge — no 1MB
 * doc-growth footgun.
 */
/**
 * Award badges server-side, naming the session that earned them
 * (`earnedBy`). The award is `lib/badgeAwards.js`: one transaction on
 * `streaks/data` and the public summary, idempotent through `earnedAt`, so
 * a trigger redelivery never re-awards. It creates a missing streak
 * document (a first session's badge must land: the app writes that
 * document only once its streak changes), which is why its deletion guard
 * runs before every write: an award must not re-create a document the
 * deletion executor has already swept (ADR-0012's first amendment).
 * A failure is the caller's: the session triggers retry it.
 */
async function awardMilestoneBadges(uid, ids, earnedBy) {
  await badgeAwards.awardBadges(db, uid, ids, earnedBy);
}

/**
 * Maintain a per-user LIFETIME aggregate (total run distance / total lift
 * volume) and award the lifetime-milestone badges it unlocks (century_km,
 * tonnage_100). The activity-create triggers can't compute a lifetime total
 * from one doc, and the client's streak snapshots are WINDOWED (≤400 docs), so
 * the cumulative total is owned here.
 *
 * Idempotency (triggers are at-least-once + concurrent — see the project rule):
 *   • The counter read-modify-write runs in a runTransaction.
 *   • A per-source marker doc (`lifetime/applied_<kind>_<sourceId>`) is written
 *     in the SAME transaction; a re-delivery of the same activity finds the
 *     marker and skips the increment (no double-count). Markers are tiny
 *     separate docs in a dedicated subcollection — O(activities) growth, not
 *     the 1MB single-doc footgun the codebase warns about, and the same
 *     per-source shape syncChallengeProgress uses.
 *
 * The badge award itself is delegated to awardMilestoneBadges (its own
 * transaction, idempotent via `earnedAt`), so re-passing an already-crossed
 * total is harmless. `kind` is "run" (metres) or "lift" (kg).
 */
async function accrueLifetimeStat(
  uid,
  kind,
  incrementBy,
  sourceId,
  sourceRef = null
) {
  const inc = Number(incrementBy) || 0;
  if (inc <= 0 || (kind !== "run" && kind !== "lift")) return;

  const field = kind === "run" ? "runMeters" : "liftVolumeKg";
  const totalsRef = db.doc(`users/${uid}/lifetime/totals`);
  const markerRef = db.doc(`users/${uid}/lifetime/applied_${kind}_${sourceId}`);

  // A failure is the caller's to retry, as in awardMilestoneBadges; the
  // marker makes the retry credit once.
  const newTotal = await db.runTransaction(async (tx) => {
    const [totalsSnap, markerSnap, sourceSnap] = await Promise.all([
      tx.get(totalsRef),
      tx.get(markerRef),
      sourceRef ? tx.get(sourceRef) : null,
    ]);
    const current = Number(
      (totalsSnap.exists && totalsSnap.data()[field]) || 0
    );
    if (markerSnap.exists) {
      // Already applied this source — return the unchanged total so the
      // award step below is still a (no-op) idempotent re-check.
      return current;
    }
    // The session is gone: its delete can run before its create (trigger
    // delivery is unordered), find no marker and reverse nothing, so a
    // credit now would stand forever. Read here, inside the transaction,
    // a delete either lands first (nothing credits) or after (its
    // reversal finds this marker).
    if (sourceSnap && !sourceSnap.exists) return current;
    const updated = current + inc;
    tx.set(totalsRef, { [field]: updated }, { merge: true });
    tx.set(markerRef, {
      kind,
      sourceId,
      // The amount this marker applied. Read back by the delete-side
      // reversal (lib/activityReversal), which would otherwise have to
      // re-derive it from the deleted document — and a document with a
      // deterministic id can be OVERWRITTEN after the accrual (a resumed
      // programme Finish reuses `programme-{completionId}`), so the
      // re-derivation and the applied figure are not always the same
      // number. The challenge marker has recorded its `incrementBy` all
      // along; this is the lifetime marker catching up.
      appliedValue: inc,
      appliedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    return updated;
  });

  await awardMilestoneBadges(uid, lifetimeMilestoneBadges(kind, newTotal), {
    kind: kind === "run" ? "run" : "workout",
    id: sourceId,
  });
}

/**
 * Apply one SUM-metric increment to ONE challenge. Extracted from the
 * syncChallengeProgress loop so the join-time backfill can replay a
 * historical source against exactly the challenge being joined, through
 * the SAME window check, membership guard, transaction and idempotency
 * marker as the live path — one apply path, two callers.
 */
async function applyChallengeProgressIncrement(
  challengeDocId,
  challenge,
  uid,
  metric,
  incrementBy,
  sourceId,
  activityDateKey,
  sourceRef = null
) {
  if (challenge.metric !== metric) return;
  // Credit this challenge only if the SOURCE ACTIVITY DAY is inside its
  // half-open [startDate, endDate) window — not delivery/execution time.
  if (!challengeContainsActivityDate(challenge, activityDateKey)) return;

  // Check if user is a participant
  const participantRef = db
    .collection("challenges")
    .doc(challengeDocId)
    .collection("participants")
    .doc(uid);
  // Soc10: only an explicit Join creates membership, including weekly
  // and global monthly challenges. Activity must never enrol or rejoin
  // someone who left. The join trigger backfills earlier in-window activity.
  const participantSnap = await participantRef.get();
  if (!participantSnap.exists) return;

  // Read-modify-write inside a transaction: (a) two near-simultaneous
  // triggers otherwise read the same currentValue and the second write
  // clobbers the first (lost update); (b) a redelivered onCreate would
  // double-count. The marker read guards (b); the transaction guards (a).
  const tiers = challenge.tiers || {};
  await db.runTransaction(async (tx) => {
    // All reads before any writes (Firestore transaction rule). The two
    // reads are SEQUENTIAL rather than a Promise.all because the marker's
    // path depends on the participant's `joinedAt` — see below. Both
    // still precede every write, which is what the rule requires.
    const snap = await tx.get(participantRef);
    // Leaving between the fast-path read and this transaction must also
    // prevent crediting. Firestore retries if membership changes mid-write.
    if (!snap.exists) return;

    // Marker keyed by (membership, driving activity id). The membership
    // half is what makes leaving and re-joining a clean slate: a
    // participant delete does not cascade to this subcollection, so
    // without it the join-time backfill replays every source straight
    // into a surviving marker and the re-joined user stays at zero
    // forever. See functions/lib/challengeMarkers.js.
    const markerRef = participantRef
      .collection("applied")
      .doc(
        challengeMarkers.markerDocId(
          snap.data().joinedAt,
          sourceId,
          `${metric}_legacy_nosrc`
        )
      );
    const marker = await tx.get(markerRef);
    if (marker.exists) return; // already applied this activity — idempotent no-op
    // A deleted session credits nothing; see accrueLifetimeStat.
    if (sourceRef && !(await tx.get(sourceRef)).exists) return;
    const current = snap.data().currentValue || 0;
    const newValue = current + incrementBy;
    const tierAchieved = challengeTiers.resolveTier(newValue, tiers, metric);
    tx.set(
      participantRef,
      {
        currentValue: newValue,
        tierAchieved,
      },
      { merge: true }
    );
    tx.set(markerRef, {
      metric,
      incrementBy,
      activityDateKey,
      appliedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
  });
}

async function syncChallengeProgress(
  uid,
  metric,
  incrementBy,
  sourceId,
  activityDateKey,
  sourceRef = null
) {
  // A failure is the caller's to retry; each challenge's marker makes the
  // retry credit once.
  // Fail closed: without a source activity day we cannot decide which
  // window this belongs to. Skip (and warn) rather than fall back to
  // execution time — that fallback IS the bug this fixes.
  if (!activityDateKey) {
    console.warn("challenge_progress_missing_activity_date", {
      uid,
      metric,
      sourceId,
    });
    return;
  }

  // Only the challenges still open on the activity day: this runs for
  // every logged session, and challenges are never deleted, so a read of
  // the whole collection grew with every week and month that passed.
  // The apply helper still checks the window.
  const dayBound = openOnDayBound(activityDateKey);
  if (!dayBound) return;
  const challengesSnap = await db
    .collection("challenges")
    .where("endDate", ">", dayBound)
    .get();

  for (const doc of challengesSnap.docs) {
    await applyChallengeProgressIncrement(
      doc.id,
      doc.data(),
      uid,
      metric,
      incrementBy,
      sourceId,
      activityDateKey,
      sourceRef
    );
  }
}

/* PR 5: fastest_effort sync.
 *
 * Doesn't fit the standard SUM-based syncChallengeProgress pattern —
 * fastest is MIN(currentValue, this_run_time), and only counts when
 * the run actually meets the challenge's targetDistance. Tier comparison
 * is also flipped: lower time = better tier.
 *
 * Caller is the onRunCreated trigger; this is its own function rather
 * than an extension of syncChallengeProgress so the SUM logic stays
 * boring and obvious for the four metrics that use it. */
async function syncFastestEffortProgress(
  uid,
  run,
  sourceId,
  activityDateKey,
  sourceRef = null
) {
  // A failure is the caller's to retry, as in syncChallengeProgress.
  if (!(run.meters > 0) || !(run.seconds > 0)) return;

  // Fail closed on a missing source day — same rationale as the SUM path.
  if (!activityDateKey) {
    console.warn("challenge_progress_missing_activity_date", {
      uid,
      metric: "fastest_effort",
      sourceId,
    });
    return;
  }

  // Only the challenges still open on the run's day, as the SUM path reads
  // them: challenges are never deleted, so every fastest-effort challenge
  // ever would grow with each edition. The metric is checked here rather
  // than queried, which keeps to the endDate index the SUM path already
  // uses; the apply helper still checks the window.
  const dayBound = openOnDayBound(activityDateKey);
  if (!dayBound) return;
  const challengesSnap = await db
    .collection("challenges")
    .where("endDate", ">", dayBound)
    .get();

  for (const doc of challengesSnap.docs) {
    if (doc.data().metric !== "fastest_effort") continue;
    await applyFastestEffortToChallenge(
      doc.id,
      doc.data(),
      uid,
      run,
      sourceId,
      activityDateKey,
      sourceRef
    );
  }
}

/**
 * Apply one qualifying run to ONE fastest_effort challenge. Extracted from
 * the syncFastestEffortProgress loop for the same reason as the SUM-path
 * extraction: the join-time backfill replays historical runs against the
 * joined challenge through the identical target-distance gate, MIN
 * transaction and idempotency marker.
 *
 * `run` is the run's fastest_effort entry (challengeBackfill), which says
 * how long it took over this challenge's distance.
 */
async function applyFastestEffortToChallenge(
  challengeDocId,
  challenge,
  uid,
  run,
  sourceId,
  activityDateKey,
  sourceRef = null
) {
  // Same [start, end) window predicate as the SUM path.
  if (!challengeContainsActivityDate(challenge, activityDateKey)) return;

  const runSeconds = challengeBackfill.fastestEffortSeconds(
    run,
    challenge.targetDistance || 0
  );
  if (runSeconds === null) return; // run didn't reach target

  const participantRef = db
    .collection("challenges")
    .doc(challengeDocId)
    .collection("participants")
    .doc(uid);
  // Fast-path skip for non-participants (avoids opening a transaction for
  // every fastest_effort challenge the user isn't in).
  const participantSnap = await participantRef.get();
  if (!participantSnap.exists) return;

  const tiers = challenge.tiers || {};

  // Read-modify-write inside a transaction, mirroring the SUM path: (a) two
  // concurrent qualifying runs (e.g. a batch device import) otherwise read
  // the same currentValue and the slower write clobbers the faster — a lost
  // PR; (b) a redelivered onRunCreated re-applies. MIN is only self-safe for
  // the SAME time, so the concurrency race is real — the transaction guards
  // (a), the marker guards (b). Pre-fix this did a bare get + set.
  await db.runTransaction(async (tx) => {
    // Sequential reads, both before any write: the marker's path depends
    // on this participant's `joinedAt` — same membership-namespacing as
    // the SUM path, for the same reason (a re-join must not inherit the
    // previous membership's markers and stay stuck at its old best).
    const snap = await tx.get(participantRef);
    if (!snap.exists) return;
    // Idempotency marker keyed by (membership, driving run id). Falls
    // back to a deterministic source key so a missing sourceId never
    // silently disables the guard.
    const markerRef = participantRef
      .collection("applied")
      .doc(
        challengeMarkers.markerDocId(
          snap.data().joinedAt,
          sourceId,
          "fastest_effort_legacy_nosrc"
        )
      );
    const marker = await tx.get(markerRef);
    if (marker.exists) return; // already applied this run — idempotent no-op
    // A deleted run credits nothing; see accrueLifetimeStat.
    if (sourceRef && !(await tx.get(sourceRef)).exists) return;
    const existingBest = snap.data().currentValue || 0;
    // 0 = no best yet, so first qualifying run always wins; else keep faster.
    const newBest =
      existingBest === 0 ? runSeconds : Math.min(existingBest, runSeconds);
    // fastest_effort tiers are time thresholds: lower is better; a newBest
    // of 0 means "no qualifying effort yet" (resolveTier guards >0).
    const tierAchieved = challengeTiers.resolveTier(
      newBest,
      tiers,
      "fastest_effort"
    );
    tx.set(
      participantRef,
      { currentValue: newBest, tierAchieved },
      { merge: true }
    );
    tx.set(markerRef, {
      metric: "fastest_effort",
      runSeconds,
      activityDateKey,
      appliedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
  });
}

/**
 * Join-time backfill: when a participant doc is created, credit every
 * in-window source activity the user already has — through the SAME apply
 * helpers, eligibility gate and idempotency markers as the live triggers.
 *
 * Probe sweep 2026-08-05 (third finding, verified 2026-08-08): joining
 * mid-period credited nothing retroactively — a user who joined Fastest 5K
 * on day 20 got zero credit for their day-5 run, forever, and the card
 * read "no qualifying run yet". Reference behaviour (Strava) credits all
 * in-window activity on join.
 *
 * Safety properties, all inherited rather than re-implemented:
 *   • A source already credited live has an applied/{sourceId} marker →
 *     replay is a transactional no-op (no double count).
 *   • Trigger redelivery (at-least-once) replays the whole backfill; every
 *     apply is marker-guarded, so it converges.
 *   • Runs pass the SAME isSharedEligibleRun gate as the live trigger —
 *     isInvalid / savedAnyway / sub-threshold runs never credit.
 *   • The window predicate is re-checked per source by the apply helpers
 *     (fail closed); the query range is only a bound. Legacy docs with no
 *     `date` field fall outside the range query and are skipped — the
 *     live path fail-closes on those too.
 *   • Scoped to the ONE challenge being joined: ended or unrelated
 *     challenges are never touched, so concluded leaderboards can't be
 *     rewritten by a later join elsewhere.
 */
async function backfillChallengeProgressForParticipant(
  challengeId,
  uid,
  joinedAtMs
) {
  if (
    !(await accountDeletionLocks.shouldSystemWriteProceed(
      db,
      uid,
      "challengeJoinBackfill"
    ))
  ) {
    return;
  }

  const chSnap = await db.collection("challenges").doc(challengeId).get();
  if (!chSnap.exists) return;
  const challenge = chSnap.data() || {};
  const metric = challenge.metric;
  const window = challengeBackfill.backfillQueryWindow(challenge);
  if (!metric || !window) return; // fail closed on malformed defs
  // A join after the challenge closed credits nothing: its leaderboard is
  // final. The rules refuse such a join; this holds for one that got in.
  if (challengeBackfill.challengeJoinClosed(challenge, joinedAtMs)) return;

  // New projections propagate errors to the retryable join trigger. Keep
  // the legacy per-source backfill's existing error policy below.
  if (challengeParticipation.isParticipationMetric(metric)) {
    await challengeParticipation.recomputeParticipationChallenge(
      db,
      challengeId,
      uid
    );
    return;
  }

  try {
    if (challengeBackfill.metricNeedsWorkouts(metric)) {
      const workoutsSnap = await db
        .collection("users")
        .doc(uid)
        .collection("workouts")
        .where("date", ">=", window.startKey)
        .where("date", "<", window.endKey)
        .get();
      for (const d of workoutsSnap.docs) {
        const data = d.data() || {};
        const dayKey = sourceActivityDateKey(data);
        if (!dayKey) continue;
        for (const inc of challengeBackfill.workoutChallengeIncrements(data)) {
          if (inc.metric !== metric) continue;
          await applyChallengeProgressIncrement(
            challengeId,
            challenge,
            uid,
            inc.metric,
            inc.value,
            d.id,
            dayKey,
            d.ref
          );
        }
      }
    }

    if (challengeBackfill.metricNeedsRuns(metric)) {
      const runsSnap = await db
        .collection("users")
        .doc(uid)
        .collection("runs")
        .where("date", ">=", window.startKey)
        .where("date", "<", window.endKey)
        .get();
      for (const d of runsSnap.docs) {
        const data = d.data() || {};
        if (!isSharedEligibleRun(data)) continue;
        const dayKey = sourceActivityDateKey(data);
        if (!dayKey) continue;
        for (const inc of challengeBackfill.runChallengeIncrements(data)) {
          if (inc.metric !== metric) continue;
          if (inc.metric === "fastest_effort") {
            await applyFastestEffortToChallenge(
              challengeId,
              challenge,
              uid,
              inc,
              d.id,
              dayKey,
              d.ref
            );
          } else {
            await applyChallengeProgressIncrement(
              challengeId,
              challenge,
              uid,
              inc.metric,
              inc.value,
              d.id,
              dayKey,
              d.ref
            );
          }
        }
      }
    }
  } catch (err) {
    console.error(
      `backfillChallengeProgress: error for ${uid}/${challengeId}:`,
      err.message
    );
    throw err;
  }
}

/**
 * Recompute a challenge's `participantCount` from the live participants
 * subcollection and write it to the parent doc.
 *
 * Server-owned because the parent `/challenges/{id}` doc is now server-owned
 * (rules deny client create/update/delete). The client's old approach —
 * `updateDoc(challenge, { participantCount: increment(±1) })` inside join/leave
 * — was already DENIED by the `allow update: if false` rule, so joining wrote
 * the participant doc, then threw on the count update, surfacing a spurious
 * "Failed to join challenge" toast even though the join had landed.
 *
 * Recompute-and-set (rather than increment) is deliberately idempotent: a
 * re-delivered onCreate/onDelete (triggers are at-least-once — CLAUDE.md) sets
 * the same observed count instead of double-counting. A `.count()` aggregation
 * keeps it O(1) reads regardless of participant volume.
 *
 * ORDERING (fixed 2026-07-25). This used to claim "concurrent membership
 * changes converge (the last trigger to run observes the final set)". That
 * assumed read order equals write order, and it doesn't — the read and the
 * write are separate operations:
 *
 *   join  fires, counts 5
 *   leave fires, counts 4, writes 4
 *   join's write lands second, writes 5   ← final value 5, actual 4
 *
 * The lost-update shape of 23369ef. It self-corrects on the next membership
 * change, but nothing bounded how long that took.
 *
 * The guard is a MAX on the SOURCE WRITE's commit time — `context.timestamp`,
 * assigned by Firestore, not by the instance clock, so it orders the two
 * triggers authoritatively however their instances interleave. A count
 * observed after a later commit wins; an older observation is dropped. That
 * is the "MIN/MAX-style update" CLAUDE.md names as the naturally-safe
 * exception, and it keeps the O(1) read cost.
 *
 * Chosen over the two obvious alternatives:
 *   - `FieldValue.increment(±1)` is atomic but NOT retry-idempotent, which is
 *     the dc3e4a6 double-count bug.
 *   - A transactional recompute is correct on both axes but cannot use the
 *     aggregate, so it reads every participant doc per join/leave — and the
 *     global monthly challenge is built for the whole user base.
 */
/**
 * Should an observation taken at `observedMs` overwrite a count last written
 * from an observation at `seenMs`?
 *
 * Pure so the ordering rule is testable without Firestore (the convention the
 * rest of this file's helpers follow — see _decideReconciliationActions).
 *
 * - No stored marker → write (first observation, or a pre-guard document).
 * - No usable observation time → write (degrades to the old last-write-wins
 *   rather than refusing to update at all).
 * - Equal times → WRITE, not skip: that's a re-delivery of the same event, and
 *   re-writing the same observed count is idempotent. Skipping would be too,
 *   but writing keeps the recompute self-healing if the stored count was
 *   corrupted by something else.
 */
function _shouldApplyParticipantCount(observedMs, seenMs) {
  if (!observedMs || !seenMs) return true;
  return observedMs >= seenMs;
}

async function recomputeParticipantCount(challengeId, observedAt) {
  try {
    const partsRef = db
      .collection("challenges")
      .doc(challengeId)
      .collection("participants");
    const agg = await partsRef.count().get();
    const count = agg.data().count;
    const challengeRef = db.collection("challenges").doc(challengeId);
    // Observation time = the commit time of the write that triggered us, so
    // the count we just read is the state as of that commit or later.
    const observedMs = Date.parse(observedAt || "") || 0;
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(challengeRef);
      if (!snap.exists) return; // challenge gone — nothing to count
      const seenMs = Number(snap.data().participantCountAt || 0);
      if (!_shouldApplyParticipantCount(observedMs, seenMs)) return;
      tx.update(challengeRef, {
        participantCount: count,
        participantCountAt: observedMs || Date.now(),
      });
    });
  } catch (err) {
    // A missing parent (challenge expired / never created) is benign — there's
    // nothing to keep a count on. Log anything else.
    if (err && err.code === 5 /* NOT_FOUND */) return;
    console.error(
      `recomputeParticipantCount: error for ${challengeId}:`,
      err.message
    );
  }
}

// ── Triggers: keep challenge.participantCount accurate (server-owned) ──
// onCreate + onDelete only (NOT onWrite) so per-workout progress updates to the
// participant doc don't trigger needless recomputes. TRIGGER_CAP.

exports.onChallengeParticipantCreated = functions
  .runWith({ ...TRIGGER_CAP, failurePolicy: true })
  .firestore.document("challenges/{challengeId}/participants/{uid}")
  .onCreate(async (_snap, context) => {
    await recomputeParticipantCount(
      context.params.challengeId,
      context.timestamp
    );
    // Mid-period join backfill: credit the user's existing in-window
    // activity so joining on day 20 doesn't erase days 1–19. Idempotent
    // (per-source applied markers), so redelivery and live-sync races
    // converge; a no-history user is a no-op.
    await backfillChallengeProgressForParticipant(
      context.params.challengeId,
      context.params.uid,
      // The event's own time, the same on every redelivery.
      Date.parse(context.timestamp)
    );
    return null;
  });

exports.onChallengeParticipantDeleted = functions
  .runWith({ ...TRIGGER_CAP, failurePolicy: true })
  .firestore.document("challenges/{challengeId}/participants/{uid}")
  .onDelete(async (_snap, context) => {
    // A recount, so a retry is safe; without one a failed recount left the
    // number one too high until the next join or leave.
    if (pastRetryWindow(context)) return null;
    await recomputeParticipantCount(
      context.params.challengeId,
      context.timestamp
    );
    return null;
  });

/**
 * A medal for each challenge edition (Soc15, lib/medals.js): the
 * person's highest tier, kept in users/{uid}/medals/{challengeId} and
 * mirrored into their public profile's medalSummary, the trophy case.
 *
 * The one writer of medals. The participant's tier is written by several
 * paths and a deleted run can lower it, so the medal is derived here from
 * the participant document rather than by any of them. onWrite, so a
 * rise, a reversal and a leave all reach it; a write that cannot move a
 * medal (progress below bronze, a name carried by identityResync) returns
 * before any read.
 *
 * Retried: every delivery reads the participant, the challenge and the
 * medal as they are now, inside the transaction that writes the medal
 * and the summary, and writes nothing already right. So a second
 * delivery, or one arriving after a newer write, changes nothing. A
 * medal is frozen once its challenge has settled (MEDAL_SETTLE_MS after
 * its end); an account being deleted gets none.
 */
exports.onChallengeParticipantWritten = functions
  .runWith({ ...TRIGGER_CAP, failurePolicy: true })
  .firestore.document("challenges/{challengeId}/participants/{uid}")
  .onWrite(async (change, context) => {
    if (pastRetryWindow(context)) return null;
    const { challengeId, uid } = context.params;
    const before = change.before.exists ? change.before.data() || {} : null;
    const after = change.after.exists ? change.after.data() || {} : null;
    if (!medals.participantChangeMayMoveMedal(before, after)) return null;
    if (
      !(await accountDeletionLocks.shouldSystemWriteProceed(
        db,
        uid,
        "onChallengeParticipantWritten"
      ))
    )
      return null;
    const at = Date.parse(context.timestamp || "");
    const result = await medals.syncMedal({
      firestore: db,
      uid,
      challengeId,
      // The event's own time, the same on every redelivery.
      eventMs: Number.isFinite(at) ? at : Date.now(),
      isDelete: !after,
    });
    if (result.changed) {
      functions.logger.info("onChallengeParticipantWritten.medal", {
        uid,
        challengeId,
        ...result,
      });
    }
    return null;
  });

/** A trigger's event time (the source write's commit), the same on every
 *  redelivery of it; the clock when the event carries none. */
function eventTimeMs(context) {
  const at = Date.parse((context && context.timestamp) || "");
  return Number.isFinite(at) ? at : Date.now();
}

// ── 4) Trigger: instant recompute on new workout ──

exports.onWorkoutCreated = functions
  .runWith({ ...TRIGGER_CAP, failurePolicy: true })
  .firestore.document("users/{uid}/workouts/{workoutId}")
  .onCreate(async (snap, context) => {
    const { uid, workoutId } = context.params;
    if (pastRetryWindow(context)) {
      console.error("onWorkoutCreated: retry window closed, dropping", {
        uid,
        workoutId,
      });
      return null;
    }
    // R1A-Deletion: system-writer guard + compensating delete.
    // Triggers fire AFTER the source write commits — they cannot
    // pre-block the original write. Pattern per Blocker 6 trigger
    // semantics: if the user is tombstoned or mid-deletion, delete
    // the just-written source doc as defence-in-depth and skip all
    // downstream writes (lastActiveAt, challenge syncs, performance).
    // Chunk 3's post-cleanup verification also sweeps these paths;
    // compensating delete shrinks the orphan-doc window from "until
    // next sweep" to "trigger latency".
    if (
      !(await accountDeletionLocks.shouldSystemWriteProceed(
        db,
        uid,
        "onWorkoutCreated"
      ))
    ) {
      try {
        await snap.ref.delete();
      } catch (err) {
        console.warn(
          `onWorkoutCreated: compensating delete failed for ${snap.ref.path}: ${err.message}`
        );
      }
      return;
    }
    // Recompute first and let failures retry before legacy side effects.
    const sessionDays = challengeParticipation.affectedActivityDays(
      snap.data()
    );
    await challengeParticipation.reconcileParticipationChallenges(
      db,
      uid,
      sessionDays
    );
    // Soc15 call 3: their standing in this week's league group, if they
    // are in one. Recomputed from the sessions, so a retry is safe.
    await leagues.refreshLeagueStanding(db, uid, sessionDays);
    // Run27 call 11: their credit in each Space they are in, for the
    // session's week, and those Spaces' weeks counted again. Recounted from
    // the sessions, so a retry is safe.
    await spaceWeeks.refreshMemberWeeks(db, uid, sessionDays);
    const data = snap.data();
    // Which day this session belongs to — the workout's own local date,
    // NOT trigger delivery time. Drives challenge-window attribution.
    const activityDateKey = sourceActivityDateKey(data);

    // Each side effect runs whatever happens to the others, and any that
    // failed fail the event, so failurePolicy delivers it again. Every
    // step is idempotent on this workout (markers, `earnedAt`), so the
    // retry repeats only what did not land. Caught and logged, as they all were, a transient error
    // lost that credit for good.
    const steps = triggerSteps(`onWorkoutCreated ${uid}/${workoutId}`);

    await steps.run("lastActiveAt", () =>
      db
        .collection("users")
        .doc(uid)
        .set(
          { lastActiveAt: admin.firestore.FieldValue.serverTimestamp() },
          { merge: true }
        )
    );

    // Auto-progress challenge metrics this workout feeds: workout_count
    // always; total_volume + the hybrid_score volume term (kg×0.1,
    // SOCIAL S4 Soc8) when volume data is available. The increment
    // mapping lives in lib/challengeBackfill so the join-time backfill
    // credits history with the SAME values (idempotent on workoutId).
    for (const inc of challengeBackfill.workoutChallengeIncrements(data)) {
      await steps.run(`challenge ${inc.metric}`, () =>
        syncChallengeProgress(
          uid,
          inc.metric,
          inc.value,
          workoutId,
          activityDateKey,
          snap.ref
        )
      );
    }

    // Every badge this workout can earn (App1 Q33): first_step, the plate
    // clubs off its heaviest compound set, first_pr from the new bests it
    // carries, the hybrid windows and triple_threat on its day, and
    // early_bird's day. Idempotent via earnedAt (lib/badgeAwards).
    await steps.run("badges", () =>
      badgeAwards.awardForWorkout(db, uid, workoutId, data, {
        nowMs: eventTimeMs(context),
      })
    );

    // Lifetime-aggregate badge: tonnage_100 (move 100 tonnes total).
    // Maintains the cumulative volume counter idempotently (per-workout
    // marker) and awards the badge once the lifetime total crosses 100 t.
    // The amount comes from lib/lifetimeAccrual so the delete-side
    // reversal can derive it through the SAME function rather than a
    // copy (ADR-0012). accrueLifetimeStat itself returns early on a
    // non-positive amount, so the old `if (data.totalVolume)` gate is
    // redundant rather than load-bearing.
    await steps.run("lifetime volume", () =>
      accrueLifetimeStat(
        uid,
        "lift",
        lifetimeAccrual.liftVolumeKgFor(data),
        workoutId,
        snap.ref
      )
    );
    // A correction may have landed before this create event credited its
    // original snapshot. Repair those ledgers using the current workout.
    await steps.run("correction", async () => {
      if ((await snap.ref.get()).data()?.revision > 0)
        await reconcileWorkoutMetrics(db, uid, workoutId);
    });

    // Soc15: the live pulse counts every saved workout on its own day
    // (lib/pulse). Dated by the event, the same on every redelivery.
    await steps.run("pulse", () =>
      pulse.creditSessionToPulse(db, {
        uid,
        kind: "workout",
        sessionId: workoutId,
        data,
        sourceRef: snap.ref,
        fieldValue: admin.firestore.FieldValue,
        nowMs: eventTimeMs(context),
      })
    );

    // App1 Q17: the account's first session and its week-4 return, by the
    // workout's create time (lib/launchMilestones; once each, so a retry
    // writes nothing).
    await steps.run("launch milestones", () =>
      launchMilestones.recordSessionMilestones(db, {
        uid,
        kind: "lift",
        data,
        atMs: snap.createTime?.toMillis?.() ?? eventTimeMs(context),
      })
    );

    // Run30 call 3: the workout's heaviest set of each barbell lift, and
    // the lifter's board entries on those lifts (lib/liftBoards), read
    // from the workout as it is now, so a retry writes the same.
    await steps.run("lift boards", () =>
      liftBoards.syncWorkoutEfforts(db, {
        uid,
        workoutId,
        nowMs: eventTimeMs(context),
      })
    );

    steps.settle();

    // PI1a: skip recompute when the workout falls outside the rolling
    // 7-day window. `data.date` is the person's local day and the window
    // ends on their today, which the compute reads from their timezone;
    // the gate allows a day either side of the server's, so a session
    // in the window is never skipped wherever they are.
    if (data.date && !inTriggerReach(data.date, getWeekKey(new Date()))) {
      console.log(
        `onWorkoutCreated: skipping recompute for ${uid}, workout on ${data.date} outside rolling window`
      );
      return null;
    }

    const canRun = await acquireCooldownLock(uid);
    if (!canRun) {
      console.log(`onWorkoutCreated: cooldown active for ${uid}, skipping`);
      return null;
    }

    try {
      await computeAndWritePerformanceForUser(uid, null, {
        sessionDay: data.date || null,
      });
      await releaseLock(uid, true);
      console.log(`onWorkoutCreated: computed performance for ${uid}`);
    } catch (err) {
      await releaseLock(uid, false, err.message);
      console.error(`onWorkoutCreated: compute error for ${uid}:`, err.message);
    }
    return null;
  });

// ── 5) Trigger: instant recompute on new run ──

exports.onRunCreated = functions
  .runWith({ ...TRIGGER_CAP, failurePolicy: true })
  .firestore.document("users/{uid}/runs/{runId}")
  .onCreate(async (snap, context) => {
    const { uid, runId } = context.params;
    if (pastRetryWindow(context)) {
      console.error("onRunCreated: retry window closed, dropping", {
        uid,
        runId,
      });
      return null;
    }
    // R1A-Deletion: system-writer guard + compensating delete. Same
    // Blocker 6 trigger pattern as onWorkoutCreated — delete the
    // source run doc and skip downstream writes if the user is
    // tombstoned/mid-deletion.
    if (
      !(await accountDeletionLocks.shouldSystemWriteProceed(
        db,
        uid,
        "onRunCreated"
      ))
    ) {
      try {
        await snap.ref.delete();
      } catch (err) {
        console.warn(
          `onRunCreated: compensating delete failed for ${snap.ref.path}: ${err.message}`
        );
      }
      return;
    }
    const sessionDays = challengeParticipation.affectedActivityDays(
      snap.data()
    );
    await challengeParticipation.reconcileParticipationChallenges(
      db,
      uid,
      sessionDays
    );
    // Soc15 call 3: their standing in this week's league group, if they
    // are in one. Recomputed from the sessions, so a retry is safe.
    await leagues.refreshLeagueStanding(db, uid, sessionDays);
    // Run27 call 11: their credit in each Space they are in, for the
    // session's week, and those Spaces' weeks counted again. Recounted from
    // the sessions, so a retry is safe.
    await spaceWeeks.refreshMemberWeeks(db, uid, sessionDays);
    const data = snap.data();
    // The run's own local day — drives challenge-window attribution, so a
    // run flushed offline in a later month still credits the right window.
    const activityDateKey = sourceActivityDateKey(data);

    // Each side effect as a retried step, as in onWorkoutCreated: every
    // one is idempotent on this run.
    const steps = triggerSteps(`onRunCreated ${uid}/${runId}`);

    // `lastActiveAt` keeps bumping even for isInvalid / savedAnyway
    // runs — "user interacted with the app" is a reasonable read,
    // and tightening this would make the active-users pipeline
    // (weeklyPerformanceRollup / dailyPerformanceRefresh) drop
    // users who only ever save-anyway short runs. Out of scope
    // per the P0.5 plan.
    await steps.run("lastActiveAt", () =>
      db
        .collection("users")
        .doc(uid)
        .set(
          { lastActiveAt: admin.firestore.FieldValue.serverTimestamp() },
          { merge: true }
        )
    );

    // P0.5 follow-up: gate challenge + fastest-effort updates on
    // the same volume-eligibility predicate the app-side
    // aggregations use. Pre-fix, the trigger only checked
    // `distance > 0` / `duration > 0`, which let a fat-fingered
    // "too-fast" save (e.g. 20km / 0:08, isInvalid + savedAnyway
    // both true with positive distance) bump km challenges and
    // fastest-effort PRs. Missing flags default to "not flagged" so
    // pre-PR-#480 legacy writes still progress as before.
    //
    // Was an inline re-implementation until 2026-08-02, under a comment
    // claiming a direct import "isn't available" — `./lib/runEligibility`
    // is required at the top of this file and re-exported as
    // `_isVolumeEligibleRun`, and that module's own header already said
    // this duplicate had been consolidated. Two copies of the declared
    // mirror of `src/lib/runStatsEligibility.ts:isVolumeEligible`, in the
    // one file the mirror gate deliberately exempts, is exactly the
    // "tested copy does not prove the running copy" shape.
    const isCountable = isVolumeEligibleRun(data);

    if (isCountable) {
      // Server-side milestone badges (running distances + speed). The client
      // can't compute these from its WINDOWED streak snapshots, so they're
      // awarded here off the full run doc — gated by the same isCountable
      // eligibility as challenges, idempotent + transactional inside the
      // helper. distance is metres on the doc; fall back to distanceKm.
      // Via lib/lifetimeAccrual (an exact transcription of the
      // expression that used to be inline here) so the delete-side
      // reversal derives the same figure through the same function
      // rather than restating it — ADR-0012's load-bearing constraint.
      const runMeters = lifetimeAccrual.runMetersFor(data);
      // And every other badge the run can earn (App1 Q33): first_step, the
      // hybrid windows and triple_threat on its day, early_bird's day.
      await steps.run("badges", () =>
        badgeAwards.awardForRun(db, uid, runId, data, {
          meters: runMeters,
          day: runDayKey(data, null),
          nowMs: eventTimeMs(context),
        })
      );
      // Lifetime-aggregate badge: century_km (run 100 km lifetime). Maintains
      // the cumulative distance counter idempotently (per-run marker) and
      // awards once the lifetime total crosses 100 km. Gated by isCountable
      // (the enclosing block) so isInvalid / savedAnyway runs don't inflate.
      await steps.run("lifetime distance", () =>
        accrueLifetimeStat(uid, "run", runMeters, runId, snap.ref)
      );

      // Auto-progress the challenge metrics this run feeds: total_km +
      // the hybrid_score distance term (km×100, SOCIAL S4 Soc8), and
      // fastest_effort (MIN-update semantics, separate sync path with a
      // targetDistance gate). The increment mapping lives in
      // lib/challengeBackfill so the join-time backfill credits history
      // with the SAME values — all gated by isCountable (the enclosing
      // block), idempotent on runId.
      //
      // Run31: a challenge is a figure other people see, so a run added
      // from Apple Health that no device recorded adds to none
      // (isSharedEligibleRun). The badges and the lifetime distance above
      // are the person's own record and take it. The community goal and
      // the pulse below apply the same rule inside their own helpers.
      const challengeIncrements = isSharedEligibleRun(data)
        ? challengeBackfill.runChallengeIncrements(data)
        : [];
      for (const inc of challengeIncrements) {
        await steps.run(`challenge ${inc.metric}`, () =>
          inc.metric === "fastest_effort"
            ? syncFastestEffortProgress(
                uid,
                inc,
                runId,
                activityDateKey,
                snap.ref
              )
            : syncChallengeProgress(
                uid,
                inc.metric,
                inc.value,
                runId,
                activityDateKey,
                snap.ref
              )
        );
      }
      // The community goal counts every run, joined or not
      // (lib/communityGoal), through the same eligibility and bounds.
      await steps.run("community goal", () =>
        communityGoal.creditRunToCommunityGoals(db, {
          uid,
          runId,
          data,
          activityDateKey,
          sourceRef: snap.ref,
          fieldValue: admin.firestore.FieldValue,
        })
      );
      // Soc15: the live pulse counts the run on its own day, through the
      // same eligibility and the shared-credit bounds (lib/pulse).
      await steps.run("pulse", () =>
        pulse.creditSessionToPulse(db, {
          uid,
          kind: "run",
          sessionId: runId,
          data,
          sourceRef: snap.ref,
          fieldValue: admin.firestore.FieldValue,
          nowMs: eventTimeMs(context),
        })
      );
      // App1 Q17: the account's first session and its week-4 return, by
      // the run's create time (lib/launchMilestones; once each).
      await steps.run("launch milestones", () =>
        launchMilestones.recordSessionMilestones(db, {
          uid,
          kind: "run",
          data,
          atMs: snap.createTime?.toMillis?.() ?? eventTimeMs(context),
        })
      );
    } else {
      console.log(
        `onRunCreated: skipping challenge/fastest-effort sync for ${uid} ` +
          `(isInvalid=${data.isInvalid === true}, savedAnyway=${data.savedAnyway === true}, ` +
          `distance=${data.distance}, duration=${data.duration})`
      );
    }

    // Run26 call 3: the run's efforts on every segment it ran, from its
    // trace as saved, and the runner's board entries on them
    // (lib/segments). Its own eligibility gate (a GPS run that counts);
    // idempotent on the run, so a retry writes the same efforts.
    await steps.run("segments", () =>
      segments.matchRunToSegments(db, {
        uid,
        runId,
        data,
        nowMs: eventTimeMs(context),
      })
    );

    // PR-L L2: recovery-entry write. Runs BEFORE the rolling-window
    // and cooldown gates because recovery entry is independent of
    // the performance recompute — a race run logged late (poor
    // connectivity, Garmin sync delay) or arriving while another
    // run holds the per-user cooldown lock still needs to flip the
    // user into the recovery phase. The wrapper catches its own
    // errors and reads/writes only programState (not the
    // performance write surface), so failures here can't cascade.
    await _maybeWriteRecoveryEntryForRun(uid, data);

    steps.settle();

    // The run's day (the day it started, as the compute dates it), or
    // null for a run with neither a day nor a finish time.
    const runDay = runDayKey(data, null);
    if (runDay) {
      const currentKey = getWeekKey(new Date());
      // PI1a: skip recompute when the run falls outside the rolling
      // 7-day window, a day either side of the server's (see
      // onWorkoutCreated).
      if (!inTriggerReach(runDay, currentKey)) {
        console.log(
          `onRunCreated: skipping recompute for ${uid}, run on ${runDay} outside rolling window ending ${currentKey}`
        );
        return null;
      }
    }

    const canRun = await acquireCooldownLock(uid);
    if (!canRun) {
      console.log(`onRunCreated: cooldown active for ${uid}, skipping`);
      return null;
    }

    try {
      await computeAndWritePerformanceForUser(uid, null, {
        sessionDay: runDay,
      });
      await releaseLock(uid, true);
      console.log(`onRunCreated: computed performance for ${uid}`);
    } catch (err) {
      await releaseLock(uid, false, err.message);
      console.error(`onRunCreated: compute error for ${uid}:`, err.message);
    }
    return null;
  });

// ── App1 Q33: the badges no session trigger sees ──
//
// Every badge is awarded by the server. The workout and run triggers above
// award what a session decides; these award what a meal, a day's water, a
// day's target, the streak's certificate and the plan moving on decide.
// Each reads its facts from the document written and the ones around it,
// and awards through lib/badgeAwards' one transaction, which sets only what
// is not yet earned: at-least-once delivery awards each badge once. A
// failure throws, and failurePolicy delivers the event again.

const docData = (snap) => (snap.exists ? snap.data() || {} : null);

/** A meal written: first_step, meal_prep_master, macro_master,
 *  protein_pro, triple_threat, early_bird. */
exports.onMealWritten = functions
  .runWith({ ...TRIGGER_CAP, failurePolicy: true })
  .firestore.document("users/{uid}/meals/{mealId}")
  .onWrite(async (change, context) => {
    if (pastRetryWindow(context)) return null;
    const { uid, mealId } = context.params;
    await badgeAwards.awardForMeal(
      db,
      uid,
      mealId,
      docData(change.before),
      docData(change.after),
      { nowMs: eventTimeMs(context) }
    );
    return null;
  });

// ── F5c: a soft-deleted meal is removed for good 30
// days after it was deleted. Each hour, at quarter to, clear of the jobs on
// the hour and the meet-up sweep at half past. lib/mealPurge.js has the
// rule, the caps and the account-deletion check; its collection-group index
// is in firestore.indexes.json. Each meal it deletes fires onMealWritten
// above, which does nothing for a delete, as for Delete permanently.
const mealPurge = lazyMod("./lib/mealPurge");

exports.purgeSoftDeletedMeals = functions
  .runWith(SCHEDULED_CAP)
  .pubsub.schedule("45 * * * *")
  .timeZone("Etc/UTC")
  .onRun(() =>
    jobRuns.recordJobRun(db, "purgeSoftDeletedMeals", async () => {
      const summary = await mealPurge.purgeSoftDeletedMeals({
        firestore: db,
        toTimestamp: (ms) => admin.firestore.Timestamp.fromMillis(ms),
        nowMs: Date.now(),
      });
      functions.logger.info("purgeSoftDeletedMeals.done", summary);
      return summary;
    })
  );

/** A day's water written (`waterLog/{date}`): hydration_hero. */
exports.onWaterLogWritten = functions
  .runWith({ ...TRIGGER_CAP, failurePolicy: true })
  .firestore.document("users/{uid}/waterLog/{day}")
  .onWrite(async (change, context) => {
    if (pastRetryWindow(context)) return null;
    const { uid, day } = context.params;
    await badgeAwards.awardForWater(
      db,
      uid,
      day,
      docData(change.before),
      docData(change.after),
      { nowMs: eventTimeMs(context) }
    );
    return null;
  });

/** A day's target snapshot written (`dailyNutrition/{date}`): the day's
 *  food judged again against the target it now has. */
exports.onDailyNutritionWritten = functions
  .runWith({ ...TRIGGER_CAP, failurePolicy: true })
  .firestore.document("users/{uid}/dailyNutrition/{day}")
  .onWrite(async (change, context) => {
    if (pastRetryWindow(context)) return null;
    const { uid, day } = context.params;
    await badgeAwards.awardForTargets(
      db,
      uid,
      day,
      docData(change.before),
      docData(change.after),
      { nowMs: eventTimeMs(context) }
    );
    return null;
  });

/** The streak's certificate written (`streaks/data`): the streak badges.
 *  The award writes this document too; a write that leaves the streak as
 *  it was reads nothing and writes nothing, so it does not loop. */
exports.onStreakWritten = functions
  .runWith({ ...TRIGGER_CAP, failurePolicy: true })
  .firestore.document("users/{uid}/streaks/data")
  .onWrite(async (change, context) => {
    if (pastRetryWindow(context)) return null;
    const after = docData(change.after);
    if (!after) return null;
    await badgeAwards.awardForStreak(
      db,
      context.params.uid,
      docData(change.before),
      after,
      { nowMs: eventTimeMs(context) }
    );
    return null;
  });

/** The plan written (`programState/current`): programme_complete when it
 *  moves on from a finished cycle's last week. */
exports.onProgramStateWritten = functions
  .runWith({ ...TRIGGER_CAP, failurePolicy: true })
  .firestore.document("users/{uid}/programState/current")
  .onUpdate(async (change, context) => {
    if (pastRetryWindow(context)) return null;
    await badgeAwards.awardForProgramme(
      db,
      context.params.uid,
      docData(change.before),
      docData(change.after),
      { nowMs: eventTimeMs(context) }
    );
    return null;
  });

// Saved-workout corrections reconcile current source facts, including retries.
exports.onWorkoutUpdated = functions
  .runWith({ ...TRIGGER_CAP, failurePolicy: true })
  .firestore.document("users/{uid}/workouts/{workoutId}")
  .onUpdate(async (change, context) => {
    const before = change.before.data() || {};
    const after = change.after.data() || {};
    const { uid, workoutId } = context.params;
    // Reconciles from the current source documents, so a retry is safe.
    if (pastRetryWindow(context)) return null;
    if (
      !(await accountDeletionLocks.shouldSystemWriteProceed(
        db,
        uid,
        "onWorkoutUpdated"
      ))
    )
      return null;
    // A resumed Finish can overwrite duration without incrementing revision.
    // Reconcile current source facts before the correction-only gate.
    const sessionDays = challengeParticipation.affectedActivityDays(
      before,
      after
    );
    await challengeParticipation.reconcileParticipationChallenges(
      db,
      uid,
      sessionDays
    );
    // Soc15 call 3: their standing in this week's league group, if they
    // are in one. Recomputed from the sessions, so a retry is safe.
    await leagues.refreshLeagueStanding(db, uid, sessionDays);
    // Run27 call 11: their credit in each Space they are in, for the
    // session's week, and those Spaces' weeks counted again. Recounted from
    // the sessions, so a retry is safe.
    await spaceWeeks.refreshMemberWeeks(db, uid, sessionDays);
    // Run30 call 3: a workout shared, unshared, corrected or moved to
    // another day changes its efforts or which of them may be shown, so
    // they and its board entries are written again from the workout now.
    if (liftBoards.workoutBoardMayHaveChanged(before, after))
      await liftBoards.syncWorkoutEfforts(db, {
        uid,
        workoutId,
        nowMs: eventTimeMs(context),
      });
    if (
      !(after.revision > 0) ||
      (before.revision === after.revision &&
        before.sharedActivityId === after.sharedActivityId)
    )
      return null;
    await reconcileWorkoutMetrics(db, uid, workoutId);
    const current = await change.after.ref.get();
    if (!current.exists) return null;
    // Older corrections can change the 28-day baseline as well as the
    // current window, so this always recomputes, for the person's today.
    await computeAndWritePerformanceForUser(uid, null, {
      sessionDay: current.data().date || null,
    });
    return null;
  });

// Source overwrites and eligibility edits affect participation goals too.
// Read current sources rather than trusting an out-of-order event snapshot.
exports.onRunUpdated = functions
  .runWith({ ...TRIGGER_CAP, failurePolicy: true })
  .firestore.document("users/{uid}/runs/{runId}")
  .onUpdate(async (change, context) => {
    const { uid, runId } = context.params;
    // Reconciles from the current source documents, so a retry is safe.
    if (pastRetryWindow(context)) return null;
    if (
      !(await accountDeletionLocks.shouldSystemWriteProceed(
        db,
        uid,
        "onRunUpdated"
      ))
    )
      return null;
    const sessionDays = challengeParticipation.affectedActivityDays(
      change.before.data(),
      change.after.data()
    );
    await challengeParticipation.reconcileParticipationChallenges(
      db,
      uid,
      sessionDays
    );
    // Soc15 call 3: their standing in this week's league group, if they
    // are in one. Recomputed from the sessions, so a retry is safe.
    await leagues.refreshLeagueStanding(db, uid, sessionDays);
    // Run27 call 11: their credit in each Space they are in, for the
    // session's week, and those Spaces' weeks counted again. Recounted from
    // the sessions, so a retry is safe.
    await spaceWeeks.refreshMemberWeeks(db, uid, sessionDays);
    // A renamed run's post takes the new name (lib/runRename), read from
    // the current documents, so a retry writes it once.
    if (
      runRename.runNameMayHaveChanged(change.before.data(), change.after.data())
    )
      await runRename.syncSharedRunName(db, uid, runId, {
        serverTimestamp: admin.firestore.FieldValue.serverTimestamp,
      });
    // Run26 call 3: a run shared, unshared or made invalid changes which
    // of its segment efforts may be shown, so its board entries are
    // recomputed from the current documents.
    if (segments.boardMayHaveChanged(change.before.data(), change.after.data()))
      await segments.refreshRunBoardEntries(db, {
        uid,
        runId,
        nowMs: eventTimeMs(context),
      });
    // A run whose track changed (a crop on its page) has every credit read
    // from its distance made to match it (lib/runCorrections), and its
    // segment efforts matched again from the trace it has now. Each step
    // reads the current documents and is marker-guarded, so a retry or a
    // late delivery corrects once; each runs whatever happens to the
    // others, and a failure fails the event so it is delivered again.
    const before = change.before.data() || {};
    if (runCorrections.runTrackMayHaveChanged(before, change.after.data())) {
      const steps = triggerSteps(`onRunUpdated ${uid}/${runId}`);
      const fieldValue = admin.firestore.FieldValue;
      await steps.run("lifetime distance", () =>
        runCorrections.reconcileRunLifetimeDistance(db, uid, runId, {
          fallbackApplied: runCorrections.lifetimeMetres(before),
          fieldValue,
        })
      );
      await steps.run("challenges", () =>
        runCorrections.reconcileRunChallenges(db, uid, runId, {
          applyFastestEffort: applyFastestEffortToChallenge,
          fieldValue,
        })
      );
      await steps.run("community goal", () =>
        communityGoal.reconcileRunInCommunityGoals(db, {
          uid,
          runId,
          fieldValue,
        })
      );
      await steps.run("segments", async () => {
        const nowMs = eventTimeMs(context);
        await segments.removeRunEfforts(db, { uid, runId, nowMs });
        const current = await change.after.ref.get();
        if (current.exists)
          await segments.matchRunToSegments(db, {
            uid,
            runId,
            data: current.data(),
            nowMs,
          });
      });
      const trackChanged = runCorrections.runRoutePointsChanged(
        before,
        change.after.data()
      );
      await steps.run("post", () =>
        runCorrections.syncSharedRunFigures(db, uid, runId, {
          fieldValue,
          trackChanged,
          getBucket: () => admin.storage().bucket(),
        })
      );
      steps.settle();
    }
    return null;
  });

// ── 5b) Triggers: reverse the accumulators when a session is deleted ──
//
// ADR-0012. Until these existed there was no delete affordance for a
// workout or a run anywhere in the app — `useWorkouts.deleteWorkout` was
// written and wired to nothing, and runs had no delete function at all —
// because `onWorkoutCreated` / `onRunCreated` are onCreate ONLY and the
// state they write is guarded by markers that outlive the source
// document. Deleting the source fired nothing: the log shrank and the
// derived values did not. A delete button in front of that is worse than
// no button, because the damage is silent and the user has been told the
// record is gone.
//
// What is and is not reversed, and why, is documented on
// lib/activityReversal. In short: challenge progress and lifetime totals
// are reversed; the Performance Index needs nothing (it is a projection
// and self-heals on the next recompute); a `fastest_effort` best is
// REBUILT from surviving runs when its driving run is deleted (ADR-0012
// third amendment, lib/fastestEffortRebuild); milestone badges are
// deliberately left standing as history rather than accumulators.
// (Partner streaks were left standing too, until they went with Trim1
// call 3(b) on 12 November 2026.)
//
// THE GUARD IS NOT OPTIONAL. The account-deletion executor sweeps
// `workouts` and `runs`, so these fire once per document during every
// account deletion — for a user whose accumulators are being erased in
// the same run. Beyond the fan-out, a reversal racing that sweep could
// RE-CREATE a `lifetime/totals` document the executor had already
// removed, which defeats erasure rather than merely making it untidy.
//
// The guarded behaviour differs from the create side. There,
// `shouldSystemWriteProceed` failing triggers a COMPENSATING DELETE of
// the just-written source doc. Here there is nothing to compensate — the
// document is already gone and the accumulators are being erased anyway —
// so the correct behaviour is a plain no-op.

exports.onWorkoutDeleted = functions
  .runWith({ ...TRIGGER_CAP, failurePolicy: true })
  .firestore.document("users/{uid}/workouts/{workoutId}")
  .onDelete(async (snap, context) => {
    const { uid, workoutId } = context.params;
    if (pastRetryWindow(context)) {
      console.error("onWorkoutDeleted: retry window closed, dropping", {
        uid,
        workoutId,
      });
      return null;
    }
    if (
      !(await accountDeletionLocks.shouldSystemWriteProceed(
        db,
        uid,
        "onWorkoutDeleted"
      ))
    ) {
      return null;
    }
    const sessionDays = challengeParticipation.affectedActivityDays(
      snap.data()
    );
    await challengeParticipation.reconcileParticipationChallenges(
      db,
      uid,
      sessionDays
    );
    // Soc15 call 3: their standing in this week's league group, if they
    // are in one. Recomputed from the sessions, so a retry is safe.
    await leagues.refreshLeagueStanding(db, uid, sessionDays);
    // Run27 call 11: their credit in each Space they are in, for the
    // session's week, and those Spaces' weeks counted again. Recounted from
    // the sessions, so a retry is safe.
    await spaceWeeks.refreshMemberWeeks(db, uid, sessionDays);
    // Each reversal runs whatever happens to the other, and a failure
    // fails the event so failurePolicy delivers it again. The source is
    // already gone, so nothing else would ever re-fire: caught and logged,
    // as it was, a contended transaction left the deleted workout's credit
    // standing for good. Both reversals delete their marker in the same
    // transaction, so the retry applies only what did not land.
    const data = snap.data() || {};
    const steps = triggerSteps(`onWorkoutDeleted ${uid}/${workoutId}`);
    await steps.run("challenges", () =>
      activityReversal.reverseChallengeProgressForSource(db, uid, workoutId)
    );
    await steps.run("lifetime volume", () =>
      activityReversal.reverseLifetimeStat(
        db,
        uid,
        "lift",
        workoutId,
        lifetimeAccrual.liftVolumeKgFor(data)
      )
    );
    // Soc15: off the live pulse, by the day its credit recorded.
    await steps.run("pulse", () =>
      pulse.reverseSessionFromPulse(db, {
        uid,
        kind: "workout",
        sessionId: workoutId,
        fieldValue: admin.firestore.FieldValue,
        nowMs: eventTimeMs(context),
      })
    );
    // Run30 call 3: its lift efforts, and the boards they were on.
    await steps.run("lift boards", () =>
      liftBoards.removeWorkoutEfforts(db, {
        uid,
        workoutId,
        nowMs: eventTimeMs(context),
      })
    );
    // Soc17 call 1: the pages of the cards shared from it.
    await steps.run("shared cards", () =>
      sharedCards.removeCardsShowing({
        firestore: db,
        field: "workoutId",
        id: workoutId,
        uid,
      })
    );
    steps.settle();
    console.log(`onWorkoutDeleted: reversed ${workoutId} for ${uid}`);
    return null;
  });

exports.onRunDeleted = functions
  .runWith({ ...TRIGGER_CAP, failurePolicy: true })
  .firestore.document("users/{uid}/runs/{runId}")
  .onDelete(async (snap, context) => {
    const { uid, runId } = context.params;
    if (pastRetryWindow(context)) {
      console.error("onRunDeleted: retry window closed, dropping", {
        uid,
        runId,
      });
      return null;
    }
    if (
      !(await accountDeletionLocks.shouldSystemWriteProceed(
        db,
        uid,
        "onRunDeleted"
      ))
    ) {
      return null;
    }
    const steps = triggerSteps(`onRunDeleted ${uid}/${runId}`);
    await steps.run("health workout tombstone", () =>
      healthWorkoutLedger.markDeletedRun(
        db,
        uid,
        runId,
        admin.firestore.FieldValue.serverTimestamp
      )
    );
    const sessionDays = challengeParticipation.affectedActivityDays(
      snap.data()
    );
    await challengeParticipation.reconcileParticipationChallenges(
      db,
      uid,
      sessionDays
    );
    // Soc15 call 3: their standing in this week's league group, if they
    // are in one. Recomputed from the sessions, so a retry is safe.
    await leagues.refreshLeagueStanding(db, uid, sessionDays);
    // Run27 call 11: their credit in each Space they are in, for the
    // session's week, and those Spaces' weeks counted again. Recounted from
    // the sessions, so a retry is safe.
    await spaceWeeks.refreshMemberWeeks(db, uid, sessionDays);
    const data = snap.data() || {};
    // No isVolumeEligibleRun re-check here, unlike the create side. An
    // ineligible run never credited, so it has no markers and every
    // reversal below is already a no-op for it. The marker is the record
    // of what happened; re-deriving that judgement from flags that may
    // since have been edited would be a second opinion where a fact is
    // available. Retried on failure, as onWorkoutDeleted says why.
    await steps.run("challenges", () =>
      activityReversal.reverseChallengeProgressForSource(db, uid, runId)
    );
    await steps.run("community goal", () =>
      communityGoal.reverseRunFromCommunityGoals(db, {
        uid,
        runId,
        fieldValue: admin.firestore.FieldValue,
      })
    );
    await steps.run("lifetime distance", () =>
      activityReversal.reverseLifetimeStat(
        db,
        uid,
        "run",
        runId,
        lifetimeAccrual.runMetersFor(data)
      )
    );
    // Soc15: off the live pulse, by the day its credit recorded.
    await steps.run("pulse", () =>
      pulse.reverseSessionFromPulse(db, {
        uid,
        kind: "run",
        sessionId: runId,
        fieldValue: admin.firestore.FieldValue,
        nowMs: eventTimeMs(context),
      })
    );
    // Run26 call 3: its segment efforts, and the boards they were on.
    await steps.run("segments", () =>
      segments.removeRunEfforts(db, {
        uid,
        runId,
        nowMs: eventTimeMs(context),
      })
    );
    // Soc17 call 1: the pages of the cards shared from it.
    await steps.run("shared cards", () =>
      sharedCards.removeCardsShowing({
        firestore: db,
        field: "runId",
        id: runId,
        uid,
      })
    );
    steps.settle();
    console.log(`onRunDeleted: reversed ${runId} for ${uid}`);
    return null;
  });

// ══════════════════════════════════════════════
// SEGMENTS (Run26 call 3) — lib/segments.js
// ══════════════════════════════════════════════

/* What a segment refusal from lib/segments.js becomes: its own code and
   sentence, which the app shows (failed-precondition and the others carry
   their message through describeRejection). */
function segmentHttpsError(err) {
  if (err && err.refusal) {
    return new functions.https.HttpsError(
      err.code || "failed-precondition",
      err.message,
      err.reason ? { reason: err.reason } : undefined
    );
  }
  return err;
}

/**
 * createSegment — a runner makes a segment from a stretch of one of their
 * own saved runs: `{ runId, startIndex, endIndex, name }`, the indices into
 * the run's saved points, both ends included. A segment's name is read by
 * anyone whose run is timed on it, so it is public text: the account needs
 * a verified email, may not be restricted, and the name goes through the
 * word filter. Returns `{ segmentId, efforts }`, the efforts found on the
 * maker's own latest runs.
 */
exports.createSegment = functions
  .runWith({ ...DEFAULT_HTTP_CAP, timeoutSeconds: 120 })
  .https.onCall(async (data, context) => {
    if (!context.auth) {
      throw new functions.https.HttpsError("unauthenticated", "Sign in first.");
    }
    const token = context.auth.token;
    if (!token || token.email_verified !== true) {
      throw new functions.https.HttpsError(
        "failed-precondition",
        "Verify your email to make a segment."
      );
    }
    const uid = context.auth.uid;
    const { runId, startIndex, endIndex, name } = data || {};
    if (
      !isDocumentId(runId) ||
      !Number.isInteger(startIndex) ||
      !Number.isInteger(endIndex) ||
      typeof name !== "string"
    ) {
      throw new functions.https.HttpsError(
        "invalid-argument",
        "A segment needs a run, a start, an end and a name."
      );
    }
    await accountDeletionLocks.assertCallableActorNotDeleting(
      admin.firestore(),
      uid
    );
    await restriction.assertNotRestricted(db, uid, functions);
    if (await isRateLimited(uid, "createSegment", 10, 3_600_000)) {
      throw new functions.https.HttpsError(
        "resource-exhausted",
        "Too many segments made in the last hour. Try again later."
      );
    }
    try {
      return await segments.createSegment(db, {
        uid,
        runId,
        startIndex,
        endIndex,
        name,
      });
    } catch (err) {
      throw segmentHttpsError(err);
    }
  });

/**
 * deleteSegment — its maker deletes a segment, and with it every effort
 * anyone has on it and its board: `{ segmentId }`.
 *
 * Answers `{ deleted: true }` and nothing more. The efforts it deletes are
 * everyone's, from runs never shared, runs whose ends are in a privacy zone
 * and runs by people who blocked the maker, which the board never shows.
 * A count of them told the maker who ran their street and when: make a
 * segment, wait, delete it, read the number, make it again.
 */
exports.deleteSegment = functions
  .runWith({ ...DEFAULT_HTTP_CAP, timeoutSeconds: 120 })
  .https.onCall(async (data, context) => {
    if (!context.auth) {
      throw new functions.https.HttpsError("unauthenticated", "Sign in first.");
    }
    const uid = context.auth.uid;
    const segmentId = data && data.segmentId;
    if (!isDocumentId(segmentId)) {
      throw new functions.https.HttpsError(
        "invalid-argument",
        "Which segment?"
      );
    }
    await accountDeletionLocks.assertCallableActorNotDeleting(
      admin.firestore(),
      uid
    );
    if (await isRateLimited(uid, "deleteSegment", 20, 3_600_000)) {
      throw new functions.https.HttpsError(
        "resource-exhausted",
        "Too many attempts. Try again later."
      );
    }
    try {
      await segments.deleteOwnSegment(db, { uid, segmentId });
      return { deleted: true };
    } catch (err) {
      throw segmentHttpsError(err);
    }
  });

/**
 * getSegmentBoard — a segment's board as the caller may see it: the fastest
 * shown effort of each person they follow who has run it
 * (lib/segments.js readSegmentBoard says what is shown and why). The
 * caller's own row is the app's, from their own efforts.
 */
exports.getSegmentBoard = functions
  .runWith(DEFAULT_HTTP_CAP)
  .https.onCall(async (data, context) => {
    if (!context.auth) {
      throw new functions.https.HttpsError("unauthenticated", "Sign in first.");
    }
    const uid = context.auth.uid;
    const segmentId = data && data.segmentId;
    if (!isDocumentId(segmentId)) {
      throw new functions.https.HttpsError(
        "invalid-argument",
        "Which segment?"
      );
    }
    if (await isRateLimited(uid, "segmentBoard", 60, 60_000)) {
      throw new functions.https.HttpsError(
        "resource-exhausted",
        "Too many attempts. Try again in a minute."
      );
    }
    const board = await segments.readSegmentBoard(db, {
      viewerUid: uid,
      segmentId,
    });
    if (!board) {
      throw new functions.https.HttpsError(
        "not-found",
        "That segment isn’t there any more."
      );
    }
    return board;
  });

/**
 * A privacy zone drawn, moved or removed changes which of the person's
 * segment efforts may be shown, so every board entry they have is
 * recomputed (lib/segments.js). Board reads check the zones again, so an
 * entry inside a new zone is hidden before this lands.
 */
exports.onPrivacyZoneWritten = functions
  .runWith({ ...TRIGGER_CAP, failurePolicy: true, timeoutSeconds: 300 })
  .firestore.document("users/{uid}/privacyZones/{zoneId}")
  .onWrite(async (change, context) => {
    const { uid } = context.params;
    // Recomputed from the current documents, so a retry is safe.
    if (pastRetryWindow(context)) return null;
    // Account deletion sweeps the zones: nothing to recompute, and nothing
    // may be written for an account being erased.
    if (
      !(await accountDeletionLocks.shouldSystemWriteProceed(
        db,
        uid,
        "onPrivacyZoneWritten"
      ))
    )
      return null;
    const steps = triggerSteps(`onPrivacyZoneWritten ${uid}`);
    await steps.run("segments", () =>
      segments.refreshAllBoardEntries(db, uid, {
        nowMs: eventTimeMs(context),
      })
    );
    // A zone removed puts nothing back on a post that went out without it.
    if (change.after.exists)
      await steps.run("shared routes", () => recutSharedRoutesOf(uid));
    steps.settle();
    return null;
  });

/** Every route `uid` has shared, held to their privacy settings as they are
 *  now (lib/sharedRoutePosts.js). */
async function recutSharedRoutesOf(uid) {
  const changed = await sharedRoutePosts.recutSharedRoutes({
    firestore: admin.firestore(),
    uid,
    getBucket: () => admin.storage().bucket(),
    deleteField: admin.firestore.FieldValue.delete,
    logger: functions.logger,
  });
  functions.logger.info("sharedRoutes.recut", { uid, ...changed });
}

/**
 * "Hide route start & end" turned back on takes the start and finish off
 * the runs already shared, as a zone added takes its place off them. Turned
 * off, it changes only what is shared next.
 */
exports.onRouteEndsHidden = functions
  .runWith({ ...TRIGGER_CAP, failurePolicy: true, timeoutSeconds: 300 })
  .firestore.document("users/{uid}")
  .onUpdate(async (change, context) => {
    // Read first: this runs on every write to a profile.
    if (
      (change.before.data() || {}).hideSharedRouteEnds !== false ||
      (change.after.data() || {}).hideSharedRouteEnds === false
    )
      return null;
    const { uid } = context.params;
    if (pastRetryWindow(context)) return null;
    if (
      !(await accountDeletionLocks.shouldSystemWriteProceed(
        db,
        uid,
        "onRouteEndsHidden"
      ))
    )
      return null;
    await recutSharedRoutesOf(uid);
    return null;
  });

// ══════════════════════════════════════════════
// LIFT BOARDS (Run30 call 3) — lib/liftBoards.js
// ══════════════════════════════════════════════

/**
 * getLiftBoard — a barbell lift's board as the caller may see it: the
 * heaviest shown set of each person they follow who has done it
 * (lib/liftBoards.js readLiftBoard says what is shown and why). The
 * caller's own row is the app's, from their own workouts.
 */
exports.getLiftBoard = functions
  .runWith(DEFAULT_HTTP_CAP)
  .https.onCall(async (data, context) => {
    if (!context.auth) {
      throw new functions.https.HttpsError("unauthenticated", "Sign in first.");
    }
    const uid = context.auth.uid;
    const exerciseId = data && data.exerciseId;
    if (!liftBoards.isBoardLift(exerciseId)) {
      throw new functions.https.HttpsError("invalid-argument", "Which lift?");
    }
    if (await isRateLimited(uid, "liftBoard", 60, 60_000)) {
      throw new functions.https.HttpsError(
        "resource-exhausted",
        "Too many attempts. Try again in a minute."
      );
    }
    return liftBoards.readLiftBoard(db, { viewerUid: uid, exerciseId });
  });

/**
 * A lift post made, deleted or moved between who may see it: the board
 * entries of the workouts that link to it are recomputed from the current
 * documents (lib/liftBoards.js). Board reads check the post again, so a
 * post made private is hidden before this lands. Every other write to a
 * post (props, a comment count, a photo) returns before reading anything.
 */
exports.onLiftPostWritten = functions
  .runWith({ ...TRIGGER_CAP, failurePolicy: true })
  .firestore.document("activities/{activityId}")
  .onWrite(async (change, context) => {
    if (pastRetryWindow(context)) return null;
    const before = change.before.exists ? change.before.data() : null;
    const after = change.after.exists ? change.after.data() : null;
    if (!liftBoards.postMayMoveBoards(before, after)) return null;
    // Recomputed from the current documents, and each write reads the
    // deletion freeze in its transaction, so a retry or an account being
    // erased writes nothing it should not.
    await liftBoards.refreshPostEntries(db, {
      activityId: context.params.activityId,
      before,
      after,
      nowMs: eventTimeMs(context),
    });
    return null;
  });

// ══════════════════════════════════════════════
// BACKFILL — activity muscleGroups
// ══════════════════════════════════════════════
//
// Background: every workout activity posted before the
// inferMovementCategory fix (commit 46127d5) inherited
// "horizontal_push" from the template normalizer's hardcoded default.
// The fix corrects new posts going forward but doesn't touch existing
// docs in /activities — so a Pull A workout posted last week still
// shows the wrong tag in the social feed.
//
// This callable lets a user re-tag their OWN activities. It's
// scoped to the caller's authorId so one user can't mass-modify
// someone else's posts. Idempotent: re-running just recomputes the
// same field (or the same correct field if already fixed).
//
// Trigger from the browser DevTools console:
//   const fns = firebase.functions ? firebase.functions() :
//     getFunctions();
//   await httpsCallable(fns, "backfillMyActivityCategories")();
// or inside the app via a one-time admin button (not built — this
// is a one-shot fix, not a permanent feature).

/* Port of src/lib/exerciseMovementCategory.ts. Keep in sync if the
 * source file gains new categories or rules. */
const _BACKFILL_CATEGORY_RULES = [
  {
    category: "hip_dominant",
    keywords: [
      "deadlift",
      "rdl",
      "good morning",
      "hip thrust",
      "glute bridge",
      "kettlebell swing",
      "swing",
    ],
  },
  {
    category: "knee_dominant",
    keywords: [
      "squat",
      "lunge",
      "leg press",
      "leg extension",
      "step up",
      "split squat",
      "pistol",
      "calf raise",
      "leg curl",
    ],
  },
  {
    category: "vertical_pull",
    keywords: [
      "pull-up",
      "pull up",
      "pullup",
      "chin-up",
      "chin up",
      "chinup",
      "lat pulldown",
      "pulldown",
    ],
  },
  { category: "horizontal_pull", keywords: ["row", "face pull"] },
  {
    category: "vertical_push",
    keywords: [
      "overhead press",
      "shoulder press",
      "military press",
      "push press",
      "ohp",
      "lateral raise",
      "front raise",
      "upright row",
    ],
  },
  {
    category: "horizontal_push",
    keywords: [
      "bench press",
      "bench",
      "chest press",
      "push-up",
      "push up",
      "pushup",
      "dip",
      "fly",
      "flye",
      "incline press",
      "decline press",
    ],
  },
  {
    category: "arms_triceps",
    keywords: [
      "tricep",
      "skullcrusher",
      "skull crusher",
      "pushdown",
      "kickback",
      "extension",
    ],
  },
  { category: "arms_biceps", keywords: ["curl"] },
  {
    category: "core",
    keywords: [
      "plank",
      "crunch",
      "sit-up",
      "sit up",
      "situp",
      "leg raise",
      "ab",
      "russian twist",
      "rollout",
      "hollow",
    ],
  },
];

function _inferCategoryForBackfill(name, exerciseId) {
  const haystack = `${name || ""} ${exerciseId || ""}`.toLowerCase();
  for (const rule of _BACKFILL_CATEGORY_RULES) {
    for (const kw of rule.keywords) {
      if (haystack.includes(kw)) return rule.category;
    }
  }
  return "core";
}

exports.backfillMyActivityCategories = functions
  .runWith(DEFAULT_HTTP_CAP)
  .https.onCall(async (data, context) => {
    if (!context.auth) {
      throw new functions.https.HttpsError("unauthenticated", "Auth required.");
    }
    const uid = context.auth.uid;

    // Before the limiter, which writes: a deleting account receives no new
    // server writes, and this one rewrites its activities.
    await accountDeletionLocks.assertCallableActorNotDeleting(db, uid);

    // A 500-document scan plus a batched write per call; the client runs
    // it once per account per device. Three an hour covers every honest
    // retry and bounds the read cost a looping caller can incur.
    if (
      await isRateLimited(uid, "backfillMyActivityCategories", 3, 3_600_000)
    ) {
      throw new functions.https.HttpsError(
        "resource-exhausted",
        "Activity re-tagging already ran recently. Try again later."
      );
    }

    const activitiesSnap = await db
      .collection("activities")
      .where("authorId", "==", uid)
      .where("type", "==", "workout")
      .limit(500)
      .get();

    let scanned = 0;
    let updated = 0;
    let skipped = 0;

    for (const docSnap of activitiesSnap.docs) {
      scanned++;
      const data = docSnap.data();
      const exercises = Array.isArray(data.exercises) ? data.exercises : [];
      if (exercises.length === 0) {
        skipped++;
        continue;
      }

      const fresh = [];
      for (const ex of exercises) {
        const name = typeof ex.name === "string" ? ex.name : "";
        const exerciseId =
          typeof ex.exerciseId === "string" ? ex.exerciseId : "";
        const cat = _inferCategoryForBackfill(name, exerciseId);
        if (!fresh.includes(cat)) fresh.push(cat);
      }
      if (fresh.length === 0) {
        skipped++;
        continue;
      }

      const existing = Array.isArray(data.muscleGroups)
        ? data.muscleGroups
        : [];
      const same =
        existing.length === fresh.length &&
        existing.every((m, i) => m === fresh[i]);
      if (same) {
        skipped++;
        continue;
      }

      await docSnap.ref.update({ muscleGroups: fresh });
      updated++;
    }

    return { ok: true, scanned, updated, skipped };
  });

/**
 * One-shot re-credit for lift volume that was never counted.
 *
 * `totalVolume` was read by every server consumer of a workout doc and
 * written by none of them onto `users/{uid}/workouts/{id}` — the tonnage
 * went onto the social activity post instead. So the volume branch of
 * `workoutChallengeIncrements` never ran and `liftVolumeKgFor` returned
 * 0, for every lift ever logged: `total_volume`, the hybrid score's kg
 * term, and lifetime lift volume all sat at zero. The writers and the
 * consumers are fixed, but nothing re-credits the history.
 *
 * WHY A PLAIN REPLAY IS SAFE — the part worth checking before running
 * anything against live data. Both guards failed OPEN rather than
 * recording a false success:
 *
 *   - Challenges: `applyChallengeProgressIncrement` returns at
 *     `challenge.metric !== metric` BEFORE touching the marker. A
 *     workout only ever produced a `workout_count` increment, so no
 *     marker was written under a `total_volume` / `hybrid_score`
 *     challenge. Nothing blocks the replay, and the `workout_count`
 *     challenges are untouched here anyway.
 *   - Lifetime: `accrueLifetimeStat` returns at `inc <= 0` BEFORE
 *     writing its marker, so a zero-volume call left no trace.
 *
 * Had either written a marker with the wrong value, this would need
 * marker surgery instead — which is why it is stated rather than
 * assumed.
 *
 * Idempotent by construction: a SECOND run finds the markers this one
 * wrote and no-ops. Self-service (credits the caller only), following
 * `backfillMyActivityCategories` — a one-shot fix, not a feature. It is
 * driven from `OneTimeMaintenance`, which pages it to completion:
 *
 *   let cursor;
 *   do {
 *     const r = await httpsCallable(fns, "recreditMyLiftVolume")({ startAfter: cursor });
 *     cursor = r.data.cursor;
 *   } while (r.data.truncated);
 *
 * PAGING IS THE CALLER'S JOB, and it has to be, because one invocation
 * has to fit inside the callable timeout. Pass the previous response's
 * `cursor` back as `startAfter`; a response with `truncated: false` means
 * the history is exhausted.
 */
exports.recreditMyLiftVolume = functions
  .runWith(DEFAULT_HTTP_CAP)
  .https.onCall(async (data, context) => {
    if (!context.auth) {
      throw new functions.https.HttpsError("unauthenticated", "Auth required.");
    }
    const uid = context.auth.uid;

    // Validate the cursor before anything else: a malformed one is a client
    // bug, not a quota event, so it must not consume a rate-limit slot.
    const startAfter = data && data.startAfter;
    if (startAfter !== undefined && startAfter !== null) {
      if (!isDocumentId(startAfter)) {
        throw new functions.https.HttpsError(
          "invalid-argument",
          "startAfter must be a workout document id."
        );
      }
    }

    // Before the limiter, which writes: a deleting account receives no new
    // server writes, and this one would credit lifetime totals and
    // challenge markers the deletion executor may already have swept.
    await accountDeletionLocks.assertCallableActorNotDeleting(db, uid);

    // Before the first read. The client drains a history page by page in
    // ONE session, so the window must fit a whole drain: thirty pages is
    // 15,000 workouts, while a looping caller stays bounded to thirty
    // 500-document scans per ten minutes.
    if (await isRateLimited(uid, "recreditMyLiftVolume", 30, 600_000)) {
      throw new functions.https.HttpsError(
        "resource-exhausted",
        "Volume re-credit is being requested too often. Wait a few minutes and try again."
      );
    }

    /* Challenges are fetched ONCE. Routing each workout through
       `syncChallengeProgress` would re-read the whole collection per
       workout per metric; the window check inside the apply helper then
       skips out-of-window workouts before opening any transaction, so
       the real transaction count is bounded by the active windows rather
       than by history. */
    const challengesSnap = await db.collection("challenges").get();
    const volumeChallenges = challengesSnap.docs.filter((d) =>
      workoutVolume.isRecreditMetric(d.data().metric)
    );

    /* Ordered EXPLICITLY by document id, and resumable. An unordered
       `.limit()` is document-ID ascending anyway — the point is that it is
       also repeatable, so without a cursor every re-run re-scanned the same
       page and a history past one page could never be reached. Stating the
       order makes the cursor meaningful rather than relying on an implicit
       default. */
    let workoutsQuery = db
      .collection("users")
      .doc(uid)
      .collection("workouts")
      .orderBy(admin.firestore.FieldPath.documentId())
      .limit(RECREDIT_PAGE_SIZE);
    if (startAfter) workoutsQuery = workoutsQuery.startAfter(startAfter);
    const workoutsSnap = await workoutsQuery.get();

    let scanned = 0;
    let withVolume = 0;
    let lifetimeKg = 0;
    let challengeApplies = 0;

    for (const docSnap of workoutsSnap.docs) {
      scanned++;
      const workout = docSnap.data();
      const volume = lifetimeAccrual.liftVolumeKgFor(workout);
      if (!(volume > 0)) continue;
      withVolume++;
      lifetimeKg += volume;

      await accrueLifetimeStat(uid, "lift", volume, docSnap.id, docSnap.ref);

      const activityDateKey = sourceActivityDateKey(workout);
      if (!activityDateKey) continue;
      for (const inc of challengeBackfill.workoutChallengeIncrements(workout)) {
        if (!workoutVolume.isRecreditMetric(inc.metric)) continue;
        for (const challengeDoc of volumeChallenges) {
          await applyChallengeProgressIncrement(
            challengeDoc.id,
            challengeDoc.data(),
            uid,
            inc.metric,
            inc.value,
            docSnap.id,
            activityDateKey,
            docSnap.ref
          );
          challengeApplies++;
        }
      }
    }

    const truncated = scanned === RECREDIT_PAGE_SIZE;
    const cursor = workoutsSnap.docs.length
      ? workoutsSnap.docs[workoutsSnap.docs.length - 1].id
      : null;

    console.log("recreditMyLiftVolume", {
      uid,
      scanned,
      withVolume,
      lifetimeKg,
      challengeApplies,
      truncated,
      startAfter: startAfter || null,
    });
    return {
      ok: true,
      scanned,
      withVolume,
      lifetimeKg,
      // Says so rather than silently covering part of the history — the
      // "no silent caps" rule.
      truncated,
      /* The id to pass back as `startAfter` to continue. This is what makes
         `truncated` actionable: without it the caller could see the flag and
         still have no way to reach the next page. */
      cursor,
    };
  });

// ══════════════════════════════════════════════
// MODERATION — UGC profanity triggers + admin callables
// ══════════════════════════════════════════════
//
// App Store Guideline 1.2 requires a moderation surface for any
// user-generated content. Tropos has three UGC surfaces (activity
// captions, comment text, user-submitted run / workout names) plus
// a /reports/ collection the client writes when a user reports
// content. This block adds:
//
//   1. onActivityCreated — auto-flag profane activities. Activity
//      stays in Firestore (the author still sees their record) but
//      `visibility: 'private'` hides it from public + follower feeds
//      and `flagged: true` flows it into the admin moderation queue.
//
//   2. onCommentCreated — auto-delete profane comments. Comments
//      are tiny and high-frequency; review-after-the-fact would let
//      objectionable content stay visible until a human moderator
//      catches it. Hard-delete is the simpler invariant. (The comment
//      callables now refuse the same text before writing it; this is
//      the backstop for anything that got past them.)
//
//   3. onSpacePostWritten — the same filter over Community Space
//      posts, removing a post whose text trips it.
//
//   4. createReport — files a report and emails the owner
//      (MODERATION_ALERT_EMAIL) that one is waiting.
//
//   5. listPendingReports — moderators' callable. Returns reports
//      with `status: 'pending'` plus their target content for
//      review.
//
//   6. resolveReport — moderators' callable. Marks a report as
//      resolved + optionally hides the reported content (any of
//      reportTargets.HIDEABLE_TARGET_TYPES) in one atomic write.
//
//   7. listHiddenContent, decideHiddenContent — moderators' callables.
//      What the filter holds and what a moderator hid lately, and
//      putting it back (lib/moderationHold.js).
//
//   8. listModerators, setModerator — the owner's callables. Who may do
//      all of that (lib/moderators.js).
//
// The gate is adminAuth: the owner from ADMIN_UIDS, and each moderator's
// own record, read on every call. A custom claim would keep working for up
// to an hour after a moderator was removed, until their sign-in renewed.

/** No file is kept of a map image that was taken off its post
 *  (lib/sharedRoute.js). */
function emptyMapFolder(activityId, data) {
  if (!data || data.routeMapOff !== true) return null;
  return routeMapFiles.deleteRouteMapFiles({
    data,
    activityId,
    getBucket: () => admin.storage().bucket(),
    logger: functions.logger,
  });
}

/**
 * Tells the author of `data` that this post stayed private: it is past what
 * one account shares in a day (lib/sharedPosts.js). A failure is thrown, so
 * the caller's trigger is retried. `asked`: they gave it its audience by
 * hand just now, so the notice comes back unread, for this post.
 */
async function tellKeptPrivate(
  postRef,
  data,
  { asked = false, sourceEvent } = {}
) {
  functions.logger.info("sharedPosts.over_daily_limit", {
    activityId: postRef.id,
    authorId: data.authorId,
  });
  await sharedPosts.tellAuthor({
    firestore: admin.firestore(),
    uid: data.authorId,
    activityId: postRef.id,
    serverTimestamp: admin.firestore.FieldValue.serverTimestamp,
    asked,
    sourceEvent,
  });
}

/**
 * A post that already has an audience, checked before it goes any further:
 * its author's own name and photo, and room in their day. Resolves to false
 * when it is one too many; it is then private, and its author has been told.
 */
async function postMayBeShared(postRef, data, options) {
  const outcome = await sharedPosts.checkSharedPost({
    firestore: admin.firestore(),
    ref: postRef,
    deleteField: admin.firestore.FieldValue.delete,
  });
  if (outcome !== "over") return true;
  await tellKeptPrivate(postRef, data, options);
  return false;
}

/**
 * Copies a published post to its author's followers' feeds (server-side
 * fan-out, 2026-05-26 audit PR 3: /feeds writes are server-only, so this is
 * the only path that fills a follower's feed). `data` is the post as it is
 * now, not as it was written: its audience decides who gets a copy.
 */
async function deliverPostToFeeds(postRef, data) {
  const activityId = postRef.id;
  const { authorId } = data;
  try {
    const firestore = admin.firestore();
    const fanoutResult = await socialFanout.fanoutActivityToFeeds({
      firestore,
      activityId,
      authorId,
      activityData: data,
      serverTimestamp: admin.firestore.FieldValue.serverTimestamp,
    });
    functions.logger.info("onActivityCreated.fanout_complete", {
      activityId,
      authorId,
      fanned: fanoutResult.fanned,
    });
    // A post taken back while this ran (the finish screen's Undo comes
    // seconds after the post) can have had its delete trigger look for
    // copies before these were written. Read after the writes: either
    // this sees the post gone and removes them, or the delete lands
    // later and onActivityDeleted finds them.
    if (fanoutResult.fanned > 0 && !(await postRef.get()).exists) {
      const { removed } = await socialFanout.removeActivityFromFeeds({
        firestore,
        activityId,
      });
      functions.logger.info("onActivityCreated.withdrawn_during_fanout", {
        activityId,
        removed,
      });
    }
  } catch (err) {
    functions.logger.error("onActivityCreated.fanout_error", {
      activityId,
      authorId,
      message: err.message,
    });
    // Retried: the followers a failed pass missed get the post.
    throw err;
  }
}

/**
 * Posts still waiting to be read (lib/heldPosts.js): the ones
 * onActivityCreated did not reach within its day of retries. What a
 * moderator's decision still has to do (lib/decisionFinish.js). And the
 * copies kept with those decisions, once their time is up
 * (lib/moderationHold.js, lib/keptReports.js). At ten past, clear of the jobs
 * on the hour and at half past.
 */
exports.hourlyHeldPostSweep = functions
  .runWith(SCHEDULED_CAP)
  .pubsub.schedule("10 * * * *")
  .timeZone("Etc/UTC")
  .onRun(() =>
    jobRuns.recordJobRun(db, "hourlyHeldPostSweep", async () => {
      const summary = await heldPosts.sweepHeldPosts({
        firestore: db,
        now: Date.now(),
        deliver: async (ref, data) => {
          await deliverPostToFeeds(ref, data);
          await emptyMapFolder(ref.id, data);
        },
        tellAuthor: async (ref, data) => {
          await tellKeptPrivate(ref, data);
          await emptyMapFolder(ref.id, data);
        },
        deleteField: admin.firestore.FieldValue.delete,
        serverTimestamp: admin.firestore.FieldValue.serverTimestamp,
        logger: functions.logger,
      });
      const getBucket = () => admin.storage().bucket();
      summary.decisionsFinished = await decisionFinish.sweepUnfinished({
        firestore: db,
        getBucket,
        deleteField: admin.firestore.FieldValue.delete,
        serverTimestamp: admin.firestore.FieldValue.serverTimestamp,
        now: Date.now(),
        logger: functions.logger,
      });
      summary.copiesEnded = await moderationHold.sweepExpired({
        firestore: db,
        now: Date.now(),
        getBucket,
        logger: functions.logger,
      });
      functions.logger.info("hourlyHeldPostSweep.done", summary);
      return summary;
    })
  );

/**
 * Auto-flag profane activities. Fires on every activity create.
 * Hooks into the existing public-feed visibility model: setting
 * `visibility: 'private'` removes the post from the cross-user
 * feed fan-out, but leaves the doc intact so the author can
 * appeal and a moderator can review.
 */
exports.onActivityCreated = functions
  .runWith({
    ...TRIGGER_CAP,
    failurePolicy: true,
    // The fan-out writes a page of 100 followers per transaction; five
    // minutes reaches tens of thousands of them, and the 60 s default
    // would stop a large account's post part of the way through its list.
    timeoutSeconds: 300,
  })
  .firestore.document("activities/{activityId}")
  .onCreate(async (snap, context) => {
    const activityId = context.params.activityId;
    // Retried (lib/triggerRetry): the flag is the same update each time and
    // a feed copy's id is the activity's, so a retry adds nothing twice.
    if (pastRetryWindow(context)) {
      functions.logger.error("onActivityCreated.retry_window_closed", {
        activityId,
      });
      return null;
    }
    const data = snap.data();
    const authorId = data && data.authorId;

    // 2026-05-26 audit PR 3 (finding #3) — R1A-Deletion: compensating
    // delete if author is mid-deletion. Mirrors onWorkoutCreated /
    // onRunCreated pattern: the activity doc landed via the client
    // create, but if the cascade is in flight we tear it down here
    // and skip both profanity scan AND fanout. Author-side gate;
    // recipient-side gate is intentionally omitted (deletion executor
    // Phase D sweeps feeds anyway, and per-recipient checks would
    // cost N extra reads per post).
    if (authorId) {
      const proceed = await accountDeletionLocks.shouldSystemWriteProceed(
        db,
        authorId,
        "onActivityCreated"
      );
      if (!proceed) {
        try {
          await snap.ref.delete();
        } catch (err) {
          console.warn(
            `onActivityCreated: compensating delete failed for ${snap.ref.path}: ${err.message}`
          );
        }
        return;
      }
    }

    // A post held private until it is read (lib/heldPosts.js) gets its
    // audience here, or stays private. Settled in a transaction on the post
    // as it is now, so a retry after it was published finds it shown and
    // goes on to the feeds.
    if (heldPosts.heldAudience(data)) {
      const settled = await heldPosts.settleHeldPost({
        firestore: admin.firestore(),
        ref: snap.ref,
        deleteField: admin.firestore.FieldValue.delete,
        serverTimestamp: admin.firestore.FieldValue.serverTimestamp,
      });
      functions.logger.info("onActivityCreated.held_post", {
        activityId,
        outcome: settled.outcome,
        field: settled.field || null,
      });
      if (settled.outcome === "over")
        await tellKeptPrivate(snap.ref, settled.data);
      else if (heldPosts.isShown(settled.data))
        await deliverPostToFeeds(snap.ref, settled.data);
      await emptyMapFolder(activityId, settled.data);
      return;
    }

    // Profanity scan and size check + auto-flag. Runs before fanout so
    // flagged posts get visibility=private and are then skipped by the
    // fanout block below.
    try {
      // Every text the feed card shows, and the post's size
      // (lib/activityModeration.js).
      const flaggedField = activityModeration.flaggedActivityField(data);
      if (flaggedField) {
        functions.logger.warn("onActivityCreated.auto_flag", {
          activityId,
          authorId,
          flaggedField,
        });
        const firestore = admin.firestore();
        await firestore.runTransaction(async (tx) => {
          const current = await tx.get(snap.ref);
          // Told of the same post twice, it is flagged once.
          if (!current.exists || current.data().flagged === true) return;
          if (flaggedField !== activityModeration.OVERSIZED)
            moderationHold.recordFilterHold({
              firestore,
              tx,
              targetType: "activity",
              targetId: activityId,
              targetUid: authorId,
              field: flaggedField,
            });
          tx.update(snap.ref, {
            flagged: true,
            autoFlagged: true,
            flaggedField,
            flaggedAt: admin.firestore.FieldValue.serverTimestamp(),
            hiddenFrom: data.visibility || "private",
            visibility: "private",
          });
        });
        // Flagged → don't fan out. Author retains read access via
        // owner rules; followers never see it.
        return;
      }
    } catch (err) {
      functions.logger.error("onActivityCreated.profanity_error", {
        activityId,
        message: err.message,
      });
      // Retried before anything fans out. Falling through, as this once
      // did, published to every follower a post the scan had just found
      // objectionable whenever the flag's write failed.
      throw err;
    }

    // Soc15: an account kept out of discovery (App Review's demo
    // account, DISCOVERY_HIDDEN_UIDS) shares with its followers only, so
    // its public post is made followers-only before it fans out
    // (lib/discoveryHidden.js). A retry makes the same update.
    if (
      authorId &&
      data.visibility === "public" &&
      discoveryHidden.isDiscoveryHidden(authorId)
    ) {
      await snap.ref.update(discoveryHidden.HIDE_UPDATE);
      data.visibility = discoveryHidden.HIDE_UPDATE.visibility;
      functions.logger.info("onActivityCreated.discovery_hidden", {
        activityId,
      });
    }

    if (!authorId) return;
    if (!(await postMayBeShared(snap.ref, data))) return;
    await deliverPostToFeeds(snap.ref, data);
  });

/**
 * Takes a deleted post out of every feed it was copied into: the finish
 * screen's Undo, deleting the session a post came from, and the account
 * deletion executor all delete `activities/{id}`, and each copy left behind
 * points at a post the rules no longer let anyone read.
 *
 * A run post's map images go with it too (lib/routeMapFiles.js, Soc15
 * call 5): its `route-maps/{authorId}/{activityId}/` folder. So do the
 * post's photos (lib/postPhotos.js, Soc15 call 2): its
 * `post-photos/{authorId}/{activityId}/` folder, whatever the post named,
 * since an upload can land and never be named. And so do the pages of the
 * cards shared from it (lib/sharedCards.js, Soc17 call 1).
 *
 * No account-deletion guard, unlike onWorkoutDeleted / onRunDeleted: those
 * write, and could re-create what the executor erased. This only deletes
 * copies of a post that is already gone, which can only shrink what the
 * executor has to erase.
 */
exports.onActivityDeleted = functions
  .runWith({ ...TRIGGER_CAP, failurePolicy: true })
  .firestore.document("activities/{activityId}")
  .onDelete(async (snap, context) => {
    const { activityId } = context.params;
    // Retried: removing copies already gone removes nothing, and deleting
    // a folder already empty deletes nothing.
    if (pastRetryWindow(context)) return null;
    try {
      const { removed } = await socialFanout.removeActivityFromFeeds({
        firestore: admin.firestore(),
        activityId,
      });
      functions.logger.info("onActivityDeleted.feed_copies_removed", {
        activityId,
        removed,
      });
      // Its pictures may be ones a moderator is keeping (lib/keptReports.js).
      if ((snap.data() || {}).flagged === true)
        await keptReports.lockBeforeDeletion({
          firestore: admin.firestore(),
          getBucket: () => admin.storage().bucket(),
          targetType: "activity",
          targetId: activityId,
        });
      const mapFolder = await routeMapFiles.deleteRouteMapFiles({
        data: snap.data(),
        activityId,
        getBucket: () => admin.storage().bucket(),
        logger: functions.logger,
      });
      if (mapFolder)
        functions.logger.info("onActivityDeleted.route_map_removed", {
          activityId,
        });
      const photoFolder = await postPhotos.deletePostPhotoFiles({
        data: snap.data(),
        activityId,
        getBucket: () => admin.storage().bucket(),
        logger: functions.logger,
      });
      if (photoFolder)
        functions.logger.info("onActivityDeleted.post_photos_removed", {
          activityId,
        });
      // Soc17 call 1: the pages of the cards shared from it.
      const cards = await sharedCards.removeCardsShowing({
        firestore: admin.firestore(),
        field: "postId",
        id: activityId,
      });
      if (cards)
        functions.logger.info("onActivityDeleted.shared_cards_removed", {
          activityId,
          cards,
        });
    } catch (err) {
      functions.logger.error("onActivityDeleted.error", {
        activityId,
        message: err.message,
      });
      throw err;
    }
    return null;
  });

/**
 * Auto-delete profane comments. Comments are short and
 * high-frequency; auto-delete is simpler than the activity
 * auto-flag because there's no per-comment moderation review
 * surface in v1 and the author's "feedback" comes from the
 * comment vanishing.
 *
 * Stores a redacted record under /commentModeration/{auto-id}
 * so the report queue can audit deletion volume.
 */
exports.onCommentCreated = functions
  .runWith({ ...TRIGGER_CAP, failurePolicy: true })
  .firestore.document("comments/{activityId}/items/{commentId}")
  .onCreate(async (snap, context) => {
    const { activityId, commentId } = context.params;
    // Retried: the transaction below already makes a second delivery a
    // no-op, and without a retry a failed one left the comment up.
    if (pastRetryWindow(context)) return null;
    try {
      const data = snap.data();
      if (!profanityFilter.containsProfanity(data.text)) return;

      const db = admin.firestore();
      // At-least-once delivery + retries: do the delete, the commentCount
      // decrement, and the audit write ATOMICALLY and idempotently. Re-reading
      // the comment inside a transaction and bailing when it's already gone
      // stops a re-delivery from double-decrementing the counter (it could go
      // negative) or duplicating the audit record (CROSS-H2). The audit doc is
      // keyed on commentId so a re-run overwrites rather than appends, and the
      // activity decrement only fires when the activity still exists.
      const handled = await db.runTransaction(async (tx) => {
        const commentSnap = await tx.get(snap.ref);
        if (!commentSnap.exists) return false; // an earlier delivery handled it
        // A moderator read this one and put it back.
        const { putBack } = await moderationHold.holdOn({
          firestore: db,
          tx,
          targetType: "comment",
          targetId: `${activityId}:${commentId}`,
        });
        if (putBack) return false;
        const activityRef = db.doc(`activities/${activityId}`);
        const activitySnap = await tx.get(activityRef);

        tx.delete(snap.ref);
        // Redact the offending text — the audit holds the cleaned form, not
        // the original. Moderators don't need to re-read the slur.
        tx.set(db.collection("commentModeration").doc(commentId), {
          action: "auto_delete",
          reason: "profanity",
          activityId,
          commentId,
          authorId: data.authorId || null,
          textRedacted: profanityFilter.cleanProfanity(data.text || ""),
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
        });
        if (activitySnap.exists) {
          tx.update(activityRef, {
            commentCount: admin.firestore.FieldValue.increment(-1),
          });
        }
        return true;
      });

      if (handled) {
        functions.logger.warn("onCommentCreated.auto_delete", {
          activityId,
          commentId,
          authorId: data.authorId,
        });
      }
    } catch (err) {
      functions.logger.error("onCommentCreated.error", {
        activityId,
        commentId,
        message: err.message,
      });
      throw err;
    }
  });

/**
 * The word filter over Community Space posts — the activity pattern
 * above, applied to a post's title, body and author name. A post whose
 * text trips it is removed (any signed-in user can read a space post, so
 * there is no visibility to turn off). Fires on edits too, behind
 * editSpacePostCallable, which makes the same check first. The decision lives in
 * lib/spacePostModeration.js; deleting only ever shrinks data, so no
 * account-deletion guard is needed (the reasoning onActivityDeleted gives).
 */
exports.onSpacePostWritten = functions
  .runWith({ ...TRIGGER_CAP, failurePolicy: true })
  .firestore.document("spaces/{spaceId}/posts/{postId}")
  .onWrite(async (change, context) => {
    const { spaceId, postId } = context.params;
    // Retried: the removal re-reads the post in its transaction, and the
    // photo's delete treats a file already gone as done.
    if (pastRetryWindow(context)) return null;
    const before = change.before.exists ? change.before.data() : null;
    const after = change.after.exists ? change.after.data() : null;
    try {
      await spacePostModeration.removeObjectionableSpacePost({
        firestore: admin.firestore(),
        ref: change.after.ref,
        before,
        after,
        logger: functions.logger,
      });
      // A post a moderator or the filter hid can be put back for a while:
      // its photo is closed, and its likes and comments wait
      // (lib/moderationHold.js).
      const stays = await moderationHold.settleSpacePost({
        firestore: admin.firestore(),
        ref: change.after.ref,
        before,
        after,
        getBucket: () => admin.storage().bucket(),
      });
      if (!after && stays) return null;
      // A deleted post's photo goes with it (lib/spacePostPhoto.js). Only
      // a file under the author's own prefix in this bucket is deleted.
      await spacePostPhoto.deleteOrphanedPhoto({
        before,
        after,
        getBucket: () => admin.storage().bucket(),
        logger: functions.logger,
      });
      // A deleted post leaves its likes and comments subcollections behind.
      if (
        !after &&
        change.before.ref &&
        typeof change.before.ref.listCollections === "function"
      ) {
        await admin.firestore().recursiveDelete(change.before.ref);
      }
    } catch (err) {
      functions.logger.error("onSpacePostWritten.error", {
        spaceId,
        postId,
        message: err && err.message,
      });
      throw err;
    }
    return null;
  });

/**
 * For moderators: fetch pending reports for the moderation queue.
 * Joins each report with its target content so the reviewer
 * doesn't have to chase doc references. Returns a sanitised
 * subset of the target (no full HTML / nothing executable).
 *
 * Page size is fixed at 50, the most urgent and then the longest waiting,
 * with `waiting` the number of them all.
 */
// Packet 14 — report creation is callable-only + target resolution is
// server-side. A report is EVIDENCE, never authority: hide/restrict actions
// re-resolve the target from a server-issued reportAuthority marker inside
// the resolution transaction. Legacy / forged direct-write reports have no
// authority marker and are dismiss-only.
function invalidReportInput() {
  return new functions.https.HttpsError(
    "invalid-argument",
    "The report request is invalid."
  );
}
function unavailableReportTarget() {
  return new functions.https.HttpsError(
    "failed-precondition",
    "Reported content is unavailable."
  );
}
function nullableString(value) {
  return typeof value === "string" ? value : null;
}
function queueReason(value) {
  return ["spam", "harassment", "inappropriate", "other"].includes(value)
    ? value
    : "other";
}
/** A stored report's category, when it is one the report form offers;
 *  the queue names it as the alert email does. */
function queueCategory(value) {
  return reportTargets.REPORT_CATEGORIES.includes(value) ? value : null;
}

const dayOfPhotoChecksSpent = () =>
  new functions.https.HttpsError(
    "resource-exhausted",
    "That's as many photos as can be checked in a day. Try again later."
  );

/** Every check is a paid Cloud Vision request, and the same photo can be
 *  sent again and again, so `screenPhoto` and `uploadPhoto` spend one
 *  allowance: thirty in ten minutes, far past any real upload pace, and a
 *  day's worth (photoScreen.js says why the number). */
async function assertPhotoChecksLeft(uid) {
  if (await isRateLimited(uid, "screenPhoto", 30, 600_000)) {
    throw new functions.https.HttpsError(
      "resource-exhausted",
      "Too many photos checked at once. Wait a few minutes and try again."
    );
  }
  if (
    await isRateLimited(
      uid,
      "screenPhotoDay",
      photoScreen.CALLABLE_SCREENS_PER_DAY,
      photoScreen.SCREEN_BUDGET_WINDOW_MS
    )
  ) {
    throw dayOfPhotoChecksSpent();
  }
}

/**
 * Screens a photo the caller just uploaded for other people to see, a
 * Space post's, a shared session's or their profile's, before the app
 * uses it
 * (lib/photoScreen.js, Ship1). Answers { ok: false } when the photo is
 * refused as nudity, its file already deleted, and "unavailable" when it
 * could not be checked, so the app posts nothing it couldn't check. A
 * photo it passes is recorded against its generation, so the upload
 * trigger neither screens that file again nor deletes it on the owner's
 * day of screens.
 */
exports.screenPhoto = functions
  .runWith(DEFAULT_HTTP_CAP)
  .https.onCall(async (data, context) => {
    if (!context.auth) {
      throw new functions.https.HttpsError(
        "unauthenticated",
        "Sign-in required."
      );
    }
    await accountDeletionLocks.assertCallableActorNotDeleting(
      admin.firestore(),
      context.auth.uid
    );
    const path = data && typeof data === "object" ? data.path : undefined;
    if (photoScreen.screenedOwner(path) !== context.auth.uid) {
      throw new functions.https.HttpsError(
        "invalid-argument",
        "Which photo? Send the path of one you uploaded."
      );
    }
    await assertPhotoChecksLeft(context.auth.uid);
    let screened;
    try {
      const accessToken = await admin.credential
        .applicationDefault()
        .getAccessToken();
      screened = await photoScreen.screenStoredPhoto({
        bucket: admin.storage().bucket(),
        path,
        accessToken: accessToken.access_token,
      });
      if (!screened.refused)
        screened.recorded = await photoScreen.recordCallablePass(
          admin.firestore(),
          {
            owner: context.auth.uid,
            path,
            generation: screened.generation,
          }
        );
    } catch (error) {
      functions.logger.error("screenPhoto.failed", {
        path,
        message: String(error && error.message),
      });
      throw new functions.https.HttpsError(
        "unavailable",
        "Couldn't check this photo. Try again."
      );
    }
    if (screened.refused) {
      functions.logger.warn("screenPhoto.refused", {
        uid: context.auth.uid,
        path,
        adult: screened.adult,
      });
      return { ok: false };
    }
    // The upload trigger got there first and dropped this file on the
    // owner's day of upload screens: it is gone, so the app must not post it.
    if (!screened.recorded) throw dayOfPhotoChecksSpent();
    return { ok: true };
  });

/** A photo refusal (lib/activityMedia.js MediaError) as the client hears it;
 *  anything else is logged and answered "unavailable". */
function photoCallError(err, name, uid) {
  if (err instanceof activityMedia.MediaError) {
    if (err.reason === "email-unverified")
      return new functions.https.HttpsError(
        "failed-precondition",
        "Verify your email to add a photo."
      );
    if (err.reason === "restricted")
      return restriction.restrictedError(functions);
    if (err.code === "resource-exhausted") return dayOfPhotoChecksSpent();
    return new functions.https.HttpsError(err.code, err.message);
  }
  if (err instanceof functions.https.HttpsError) return err;
  functions.logger.error(`${name}.failed`, {
    uid,
    message: String(err && err.message),
  });
  return new functions.https.HttpsError(
    "unavailable",
    "Couldn't do that with this photo. Try again."
  );
}

/**
 * A photo other people will see, checked before it is kept anywhere
 * (lib/photoUpload.js). Answers { ok: false } for one refused as nudity and
 * { ok: true, url, path } for one the app may use.
 */
exports.uploadPhoto = functions
  .runWith(DEFAULT_HTTP_CAP)
  .https.onCall(async (data, context) => {
    if (!context.auth) {
      throw new functions.https.HttpsError(
        "unauthenticated",
        "Sign-in required."
      );
    }
    const uid = context.auth.uid;
    // A photo is read and shrunk on the phone before it is sent: never
    // another account's that signed in meanwhile.
    data = requestForAccount(data, uid, functions.https.HttpsError);
    const firestore = admin.firestore();
    await accountDeletionLocks.assertCallableActorNotDeleting(firestore, uid);
    try {
      const upload = photoUpload.normaliseUpload(data, uid);
      await assertPhotoChecksLeft(uid);
      const answer = await photoUpload.uploadPhoto({
        firestore,
        bucket: admin.storage().bucket(),
        uid,
        emailVerified: context.auth.token?.email_verified === true,
        upload,
        screen: async (bytes) => {
          const { access_token: accessToken } = await admin.credential
            .applicationDefault()
            .getAccessToken();
          return photoScreen.safeSearch(bytes, accessToken);
        },
        recordPass: ({ path, generation }) =>
          photoScreen.recordCallablePass(firestore, {
            owner: uid,
            path,
            generation,
          }),
      });
      if (!answer.ok)
        functions.logger.warn("uploadPhoto.refused", {
          uid,
          kind: upload.kind,
        });
      return answer;
    } catch (err) {
      throw photoCallError(err, "uploadPhoto", uid);
    }
  });

/** How many of a post's photos and maps one account may be sent a minute.
 *  A Tropos heuristic: a page of the feed is a dozen, and a fast scroll
 *  through four pages of posts full of photos is under this. */
const MEDIA_READS_PER_MINUTE = 240;

async function mediaReadCall(name, context, readMedia) {
  if (!context.auth) {
    throw new functions.https.HttpsError(
      "unauthenticated",
      "Sign-in required."
    );
  }
  const uid = context.auth.uid;
  await accountDeletionLocks.assertCallableActorNotDeleting(
    admin.firestore(),
    uid
  );
  // A page's photos ask together, so the count never makes one wait for
  // another (rateLimiter.js).
  if (
    await rateLimiter.isOverCount(
      admin.firestore(),
      uid,
      name,
      MEDIA_READS_PER_MINUTE,
      60_000
    )
  ) {
    throw new functions.https.HttpsError(
      "resource-exhausted",
      "Too many photos at once. Wait a minute and try again."
    );
  }
  try {
    return await readMedia({
      firestore: admin.firestore(),
      bucket: admin.storage().bucket(),
      uid,
    });
  } catch (err) {
    throw photoCallError(err, name, uid);
  }
}

/** One photo or map of a post, for someone who may see the post now
 *  (lib/activityMedia.js). */
exports.readActivityMedia = functions
  .runWith(DEFAULT_HTTP_CAP)
  .https.onCall((data, context) =>
    mediaReadCall("readActivityMedia", context, (deps) =>
      activityMedia.readActivityMedia({ ...deps, data })
    )
  );

/** One photo of the post a pending report is about, for a moderator. */
exports.readReportedActivityMedia = functions
  .runWith(ADMIN_HTTP_CAP)
  .https.onCall(async (data, context) => {
    if (context.auth)
      await adminAuth.assertModeratorCallable(
        admin.firestore(),
        context.auth.uid
      );
    return mediaReadCall("readReportedActivityMedia", context, (deps) =>
      activityMedia.readReportedMedia({
        ...deps,
        data,
        assertModerator: adminAuth.assertModeratorCallable,
      })
    );
  });

/**
 * The same check on every upload to a screened path, for a client that
 * skips `screenPhoto`: a refused photo's file is deleted, so a post or
 * profile that names it shows nothing.
 *
 * The photo itself is the only ground for deleting it, never the service:
 *   - the callable passed this very file: nothing to do;
 *   - past its owner's day of screens (photoScreen.UPLOAD_SCREENS_PER_DAY)
 *     it is deleted without one, since every screen is a paid Vision
 *     request and Storage limits no account's number of uploads;
 *   - an image Vision cannot read, or too large to send it, is deleted at
 *     once and never retried: it can never be screened;
 *   - refused as nudity, it is deleted.
 * A screen that fails for any other reason (Vision down, switched off,
 * rate limited or refusing our credentials; Storage or the count
 * unreadable) throws, so the event is delivered again. An upload still
 * unscreened after a day of that is kept, marked unscreened in its
 * metadata and logged as `screenUploadedPhoto.keptUnscreened`. It cannot
 * be hidden from other people meanwhile: a post names a photo by its
 * download URL, which Storage serves to anyone holding it whatever the
 * rules say. The app posts no photo its own check couldn't screen, so
 * such a file is only ever shown by a client that skipped the callable.
 */
exports.screenUploadedPhoto = functions
  .runWith({ ...TRIGGER_CAP, failurePolicy: true })
  .storage.object()
  .onFinalize(async (object, context) => {
    const path = object.name;
    const owner = photoScreen.screenedOwner(path);
    if (owner === null) return;
    const bucket = admin.storage().bucket(object.bucket);
    const { generation } = object;
    const deleteUnscreened = async (reason) => {
      await photoScreen.deleteUnscreenedPhoto({ bucket, path, generation });
      functions.logger.warn("screenUploadedPhoto.deletedUnscreened", {
        path,
        reason,
      });
    };
    try {
      const claim = await photoScreen.claimUploadScreen(admin.firestore(), {
        owner,
        path,
        generation,
        eventId: context && context.eventId,
      });
      if (claim === "passed") return;
      if (claim === "over") {
        await deleteUnscreened("daily-budget");
        return;
      }
      const accessToken = await admin.credential
        .applicationDefault()
        .getAccessToken();
      const { refused, adult } = await photoScreen.screenStoredPhoto({
        bucket,
        path,
        generation,
        accessToken: accessToken.access_token,
      });
      if (refused)
        functions.logger.warn("screenUploadedPhoto.refused", { path, adult });
    } catch (error) {
      // Gone already: the callable refused it first, or it was replaced.
      if (error && error.code === 404) return;
      if (photoScreen.isUnscreenable(error)) {
        await deleteUnscreened("unscreenable");
        return;
      }
      functions.logger.error("screenUploadedPhoto.failed", {
        path,
        message: String(error && error.message),
      });
      if (!pastRetryWindow(context)) throw error;
      try {
        await photoScreen.markUnscreenedPhoto({ bucket, path, generation });
      } catch (markError) {
        // Gone, replaced, or Storage failing too: the log line is the record.
        functions.logger.error("screenUploadedPhoto.markFailed", {
          path,
          message: String(markError && markError.message),
        });
      }
      functions.logger.warn("screenUploadedPhoto.keptUnscreened", { path });
    }
  });

exports.createReport = functions
  .runWith({ ...DEFAULT_HTTP_CAP, secrets: [RESEND_API_KEY] })
  .https.onCall(async (data, context) => {
    if (!context.auth) {
      throw new functions.https.HttpsError(
        "unauthenticated",
        "Sign-in required."
      );
    }

    const firestore = admin.firestore();
    // Deleting users cannot file new reports (mirrors the old Rules gate).
    await accountDeletionLocks.assertCallableActorNotDeleting(
      firestore,
      context.auth.uid
    );

    let input;
    try {
      input = reportTargets.normalizeCreateReportInput(data);
    } catch (error) {
      if (reportTargets.isReportTargetError(error)) throw invalidReportInput();
      throw error;
    }

    // A report sent again is answered with the first, and spends none of the
    // ten an hour (lib/reportFiling.js).
    const repeat = await reportFiling.findPendingReport({
      firestore,
      uid: context.auth.uid,
      input,
    });
    if (
      !repeat &&
      (await isRateLimited(
        context.auth.uid,
        "createReport",
        10,
        60 * 60 * 1000
      ))
    ) {
      throw new functions.https.HttpsError(
        "resource-exhausted",
        "Too many reports. Try again later."
      );
    }

    let filed;
    try {
      filed = await reportFiling.fileReport({
        firestore,
        uid: context.auth.uid,
        input,
        serverTimestamp: () => admin.firestore.FieldValue.serverTimestamp(),
      });
    } catch (error) {
      if (reportTargets.isReportTargetError(error)) {
        throw unavailableReportTarget();
      }
      throw error;
    }
    const answer = {
      reportId: filed.reportId,
      hidden: filed.hidden,
      blocked: filed.blocked,
    };
    if (!filed.created) return answer;

    // Tell the owner a report is waiting. After the commit, so an alert
    // never announces a report that failed to store. sendReportAlert never
    // throws and gives up on a slow provider: a reporter told their report
    // failed would file it again. At most a few a day from one reporter and
    // fifty from everyone, urgent reports counted apart
    // (reportAlert.alertAllowance); past that the report waits in the queue
    // without an email.
    const allowance = await reportAlert.alertAllowance({
      firestore,
      reporterUid: context.auth.uid,
      isLimited: isRateLimited,
      urgent: reportTargets.isUrgentReport(input),
    });
    if (allowance.send) {
      await reportAlert.sendReportAlert({
        sendEmail: sendViaResend,
        to: reportAlert.alertRecipient(),
        queueUrl: reportAlert.moderationQueueUrl(),
        report: {
          reportId: filed.reportId,
          targetType: filed.target.targetType,
          category: input.category,
          subReason: input.subReason,
          freeformNote: input.freeformNote,
          lastForNow: allowance.last,
        },
        logger: functions.logger,
      });
    } else {
      functions.logger.warn("createReport.alert_held", {
        reportId: filed.reportId,
        held: allowance.held,
      });
    }

    return answer;
  });

/** How many reports the queue shows at once, and how many urgent ones it
 *  reads besides. */
const QUEUE_PAGE = 50;
/** How many waiting reports it chooses those from. */
const QUEUE_READ = 500;

exports.listPendingReports = functions
  .runWith(ADMIN_HTTP_CAP)
  .https.onCall(async (_data, context) => {
    if (!context.auth) {
      throw new functions.https.HttpsError(
        "unauthenticated",
        "Sign-in required."
      );
    }
    await adminAuth.assertModeratorCallable(
      admin.firestore(),
      context.auth.uid
    );

    const firestore = admin.firestore();
    const pending = firestore
      .collection("reports")
      .where("status", "==", "pending");
    const [waiting, urgent, total] = await Promise.all([
      // No order asked for: that would take an index of its own, and the
      // queue's order is not one Firestore has.
      pending.limit(QUEUE_READ).get(),
      // Read on their own, so ordinary reports cannot push one off the end.
      // Refused, it leaves the page as it was, not without a queue.
      pending
        .where("subReason", "in", [...reportTargets.URGENT_SUB_REASONS])
        .limit(QUEUE_PAGE)
        .get()
        .catch((err) => {
          functions.logger.error("listPendingReports.urgent_read_failed", {
            message: err && err.message,
          });
          return { docs: [] };
        }),
      pending.count().get(),
    ]);
    const listed = new Map(
      [...urgent.docs, ...waiting.docs].map((doc) => [doc.id, doc])
    );
    const shown = [...listed.values()]
      .map((doc) => {
        const { subReason, createdAt } = doc.data() || {};
        return { doc, subReason, createdAt: socialPush.millisOf(createdAt) };
      })
      .sort(reportTargets.queueOrder)
      .slice(0, QUEUE_PAGE);

    const reports = await Promise.all(
      shown.map(async ({ doc: reportDoc, createdAt }) => {
        const report = reportDoc.data() || {};
        const authoritySnap = await firestore
          .collection("reportAuthority")
          .doc(reportDoc.id)
          .get();
        const authority = authoritySnap.exists
          ? authoritySnap.data() || {}
          : null;
        // A moderator is not shown a report about themselves.
        if (
          !adminAuth.mayDecideAbout(
            context.auth.uid,
            (authority || report).targetUid
          )
        )
          return null;
        let target = null;
        // Never use report.targetType/targetId to select an actionable target.
        // A missing authority is an intentionally non-actionable legacy report.
        if (authority && authority.version === 1) {
          try {
            target = await reportTargets.resolveReportTarget({
              firestore,
              targetType: authority.targetType,
              targetId: authority.targetId,
            });
          } catch (error) {
            if (!reportTargets.isReportTargetError(error)) {
              functions.logger.error(
                "listPendingReports.target_lookup_failed",
                {
                  reportId: reportDoc.id,
                  message: error && error.message,
                }
              );
            } else {
              // Gone since: the words it was reported for.
              target = reportedCopy.removedTarget(authority);
            }
          }
        }

        const childSafety =
          target !== null &&
          (await keptReports.mustKeep({
            firestore,
            tx: { get: (ref) => ref.get() },
            report,
            authority,
          }));
        return {
          reportId: reportDoc.id,
          // Who reported is the owner's to know, and no moderator's.
          reporterId: adminAuth.isAdminUid(context.auth.uid)
            ? nullableString(report.reporterId)
            : null,
          // Canonical values that control the UI.
          targetType: target ? target.targetType : null,
          targetId: target ? target.targetId : null,
          targetUid: target ? target.targetUid : null,
          targetActionable: target !== null,
          // Whether resolveReport's hideActivity can act on it (Hide
          // content in the queue). Decided here so the page holds no list
          // of its own.
          targetHideable:
            target !== null &&
            !target.removed &&
            !adminAuth.isAdminUid(target.targetUid) &&
            reportTargets.HIDEABLE_TARGET_TYPES.includes(target.targetType),
          // The owner's own: nothing but Dismiss applies (lib/moderators.js).
          targetOwner:
            target !== null && adminAuth.isAdminUid(target.targetUid),
          // Gone since it was reported: `target` holds the words kept.
          targetRemoved: !!(target && target.removed),
          // Reported as a danger to a child, here or by someone else: what
          // is taken down is locked and kept (lib/keptReports.js).
          childSafety,
          // Whether the person it is about hears what is done about it
          // (lib/decisionNotices.js).
          writerTold:
            target !== null &&
            !childSafety &&
            (await decisionNotices.writerIsTold({
              firestore,
              record: authority,
              report,
            })),
          // A removal of this profile's photo and name that stopped part
          // way: the profile is empty, and what they wrote is not done.
          identityUnfinished:
            target !== null &&
            target.targetType === "user" &&
            (await profileRemoval.removalUnfinished({
              firestore,
              uid: target.targetUid,
            })),
          target: target ? target.preview : null,
          // What it said when it was reported, when it says something else
          // now, and how many photos it had (lib/reportedCopy.js).
          reportedWords:
            target && !target.removed
              ? reportedCopy.changedSince(authority, target)
              : null,
          reportedPhotos: reportedCopy.photosThen(authority),
          // Display-only diagnostics — they never select a target.
          reportedTargetType: nullableString(report.targetType),
          reportedTargetId: nullableString(report.targetId),
          reason: queueReason(report.reason),
          // What the reporter picked, as the alert email names it: a
          // sub-reason such as "Child safety" is the triage signal, and
          // `reason` alone folds it into one of four legacy words.
          category: queueCategory(report.category),
          subReason: nullableString(report.subReason),
          details:
            nullableString(report.freeformNote) ||
            nullableString(report.details),
          createdAt,
        };
      })
    );

    const theirs = reports.filter(Boolean);
    return {
      reports: theirs,
      waiting: total.data().count - (reports.length - theirs.length),
    };
  });

/**
 * For moderators: mark a report as resolved. Optional `hideActivity`
 * flag takes the reported content out of the app in the same call so
 * a moderator can dismiss + hide in one click: an activity becomes
 * `flagged: true, visibility: 'private'`; a comment (activity or space
 * post), a space post or a segment is deleted, and kept for 30 days for
 * decideHiddenContent to put back. See reportTargets.queueContentHide and
 * lib/moderationHold.js.
 *
 * On something reported as a danger to a child, either action takes it down
 * and nothing about it is deleted: it is locked and kept
 * (lib/keptReports.js). A profile loses its photo.
 */
// S4e (PR #722): resolveReport gains an optional `restrictUser` field
// that atomically writes to globalRestrictedUids/{targetUid} alongside
// the report resolution. S4e is the manual-restriction MVP — full
// strike-counter automation (S4d-original) is deferred per the lock's
// D2. Schema per S4e critical implication (1): { uid, restrictedAt,
// restrictionEndsAt: null, lastActionedReport, strikes: null }. The
// nulls signal "manually restricted via admin action, not auto-strike"
// — schema forward-compatible with S4d-full where strikes/endsAt get
// populated by the future auto-strike trigger.
exports.resolveReport = functions
  .runWith(ADMIN_HTTP_CAP)
  .https.onCall(async (data, context) => {
    if (!context.auth) {
      throw new functions.https.HttpsError(
        "unauthenticated",
        "Sign-in required."
      );
    }
    await adminAuth.assertModeratorCallable(
      admin.firestore(),
      context.auth.uid
    );

    if (!data || typeof data !== "object" || Array.isArray(data)) {
      throw invalidReportInput();
    }
    const reportId = data.reportId;
    const hideActivity =
      data.hideActivity === undefined ? false : data.hideActivity;
    const restrictUser =
      data.restrictUser === undefined ? false : data.restrictUser;
    if (
      !isDocumentId(reportId) ||
      typeof hideActivity !== "boolean" ||
      typeof restrictUser !== "boolean"
    ) {
      throw invalidReportInput();
    }

    const firestore = admin.firestore();
    const reportRef = firestore.collection("reports").doc(reportId);
    const authorityRef = firestore.collection("reportAuthority").doc(reportId);
    await firestore.runTransaction(async (transaction) => {
      const reportSnap = await transaction.get(reportRef);
      if (!reportSnap.exists) {
        throw new functions.https.HttpsError("not-found", "Report not found.");
      }
      const report = reportSnap.data() || {};
      if (report.status !== "pending") {
        throw new functions.https.HttpsError(
          "failed-precondition",
          "Report is no longer pending."
        );
      }

      const authoritySnap = await transaction.get(authorityRef);
      const authority = authoritySnap.exists
        ? authoritySnap.data() || {}
        : null;
      if (
        !adminAuth.mayDecideAbout(
          context.auth.uid,
          (authority || report).targetUid
        )
      )
        throw new functions.https.HttpsError("permission-denied", OWN_REPORT);

      // The words a dismissed report was made about go with it. Something
      // done about it keeps them while that can be put back
      // (lib/moderationHold.js).
      const dismissed = () => {
        // Something of theirs was already taken down for it: that is kept.
        const forgotten = authority.kept
          ? []
          : ["reported", "childSafety"].filter((field) => field in authority);
        transaction.update(authorityRef, {
          ...Object.fromEntries(
            forgotten.map((field) => [
              field,
              admin.firestore.FieldValue.delete(),
            ])
          ),
          // Whoever reported it is told it was looked at.
          ...moderationHold.unfinished(Date.now()),
        });
      };
      // Legacy / direct-write reports have no server-issued authority. They may
      // be dismissed, but their attacker-controlled fields can never select a
      // target for a moderation action.
      if (!authority || authority.version !== 1) {
        if (hideActivity || restrictUser) throw unavailableReportTarget();
        transaction.update(reportRef, {
          status: "resolved",
          resolvedBy: context.auth.uid,
          resolvedAt: admin.firestore.FieldValue.serverTimestamp(),
          hideAppliedByAdmin: false,
          restrictAppliedByAdmin: false,
          targetResolution: "untrusted-legacy",
        });
        return;
      }

      let target;
      try {
        target = await reportTargets.resolveReportTarget({
          firestore,
          reader: transaction,
          targetType: authority.targetType,
          targetId: authority.targetId,
        });
      } catch (error) {
        if (!reportTargets.isReportTargetError(error)) throw error;
        // Gone since, and the report kept its words: there is nothing left
        // to hide, and the person who wrote it can still be restricted for
        // it.
        target = reportedCopy.removedTarget(authority);
        // A server-issued target later deleted/malformed can be dismissed, but
        // no content action may be taken from it.
        if (hideActivity || (restrictUser && !target))
          throw unavailableReportTarget();
        if (!target) {
          transaction.update(reportRef, {
            status: "resolved",
            resolvedBy: context.auth.uid,
            resolvedAt: admin.firestore.FieldValue.serverTimestamp(),
            hideAppliedByAdmin: false,
            restrictAppliedByAdmin: false,
            targetResolution: "unavailable",
          });
          dismissed();
          return;
        }
      }

      // `hideActivity` is the wire name from when only activities could be
      // hidden; it now means "hide the reported content", whatever kind.
      if (
        hideActivity &&
        !reportTargets.HIDEABLE_TARGET_TYPES.includes(target.targetType)
      ) {
        throw new functions.https.HttpsError(
          "invalid-argument",
          "Only content reports can be hidden."
        );
      }

      if (hideActivity) moderators.assertNotOwners(target.targetUid);
      // Read here, before the first write, as a transaction asks.
      const keep =
        (hideActivity || restrictUser) &&
        (await keptReports.mustKeep({
          firestore,
          tx: transaction,
          report,
          authority,
        }));
      const hide =
        hideActivity ||
        (keep &&
          !target.removed &&
          reportTargets.HIDEABLE_TARGET_TYPES.includes(target.targetType));
      const removePhoto =
        keep && target.targetType === "user"
          ? await profileRemoval.readPhotoRemoval({
              firestore,
              tx: transaction,
              uid: target.targetUid,
            })
          : null;
      const endRole = restrictUser
        ? await moderators.readRestrictable({
            firestore,
            tx: transaction,
            uid: target.targetUid,
            byUid: context.auth.uid,
          })
        : null;

      // Activities are flagged and made private; comments and space posts
      // are deleted (reportTargets.queueContentHide says why).
      const hideOutcome = hide
        ? reportTargets.queueContentHide({
            transaction,
            target,
            adminUid: context.auth.uid,
            serverTimestamp: admin.firestore.FieldValue.serverTimestamp,
            increment: admin.firestore.FieldValue.increment,
            deleteField: admin.firestore.FieldValue.delete,
            keep,
          })
        : null;
      if (removePhoto) removePhoto();

      transaction.update(reportRef, {
        status: "resolved",
        resolvedBy: context.auth.uid,
        resolvedAt: admin.firestore.FieldValue.serverTimestamp(),
        hideAppliedByAdmin: hide,
        ...(hideOutcome ? { hideOutcome } : {}),
        restrictAppliedByAdmin: restrictUser,
        targetResolution: target.removed ? "removed" : "revalidated",
      });
      const now = Date.now();
      const decided = {
        target,
        record: authority,
        report,
        adminUid: context.auth.uid,
        now,
        keep,
      };
      if (hide || keep)
        transaction.update(authorityRef, {
          ...(hide
            ? moderationHold.hiddenByModerator(decided)
            : moderationHold.keptByModerator(decided)),
          ...moderationHold.unfinished(now),
        });
      else if (restrictUser)
        transaction.update(authorityRef, {
          expiresAt: moderationHold.endsAt(now),
          ...moderationHold.unfinished(now),
        });
      else dismissed();

      if (restrictUser) {
        const restrictionRef = firestore
          .collection("globalRestrictedUids")
          .doc(target.targetUid);
        transaction.set(
          restrictionRef,
          {
            uid: target.targetUid,
            restrictedAt: admin.firestore.FieldValue.serverTimestamp(),
            restrictionEndsAt: null,
            strikes: null,
            lastActionedReport: reportId,
          },
          { merge: true }
        );
        endRole();
      }
    });
    await finishDecision(reportId);

    return { ok: true };
  });

/** What a decision still has to do once it is committed. */
const finishDecision = (id) =>
  decisionFinish.finishOrLeave({
    firestore: admin.firestore(),
    getBucket: () => admin.storage().bucket(),
    deleteField: admin.firestore.FieldValue.delete,
    serverTimestamp: admin.firestore.FieldValue.serverTimestamp,
    logger: functions.logger,
    id,
  });

/** What the moderation page says when something cannot be put back
 *  (moderationHold.HoldError's reasons). */
/** What a moderator reads about their own (adminAuth.mayDecideAbout). */
const OWN_REPORT = "This is about you, so someone else has to decide it.";

const HOLD_REFUSALS = Object.freeze({
  gone: "This isn’t here any more. The person who wrote it may have deleted it.",
  "account-gone": "The account that wrote this has been deleted.",
  "parent-gone": "The post this comment was on isn’t up, so it can’t go back.",
  "too-late": "This was hidden more than 30 days ago, so it can’t be put back.",
  restricted:
    "This account is restricted, so nothing new of theirs goes up. Lift the restriction first.",
  "put-back": "This has already been put back.",
  "owner-only":
    "This was reported as a danger to a child, so only the owner can put it back.",
  own: OWN_REPORT,
});

/**
 * For moderators: the posts the word filter is holding, what a moderator hid
 * in the last 30 days (lib/moderationHold.js), and what is kept and locked
 * (lib/keptReports.js), which only the owner can put back.
 */
exports.listHiddenContent = functions
  .runWith(ADMIN_HTTP_CAP)
  .https.onCall(async (_data, context) => {
    if (!context.auth) {
      throw new functions.https.HttpsError(
        "unauthenticated",
        "Sign-in required."
      );
    }
    await adminAuth.assertModeratorCallable(
      admin.firestore(),
      context.auth.uid
    );
    const hidden = await moderationHold.listHeld({
      firestore: admin.firestore(),
      now: Date.now(),
      logger: functions.logger,
    });
    const owner = adminAuth.isAdminUid(context.auth.uid);
    return {
      hidden: await Promise.all(
        hidden
          .filter((row) =>
            adminAuth.mayDecideAbout(context.auth.uid, row.targetUid)
          )
          .map(async (row) => ({
            ...row,
            // Whether its writer hears of what is decided here next.
            writerTold: await decisionNotices.heldIsTold({
              firestore: admin.firestore(),
              row,
            }),
            // Where its files are is for the owner, who reports them.
            ...(row.kept && owner
              ? {
                  kept: {
                    ...row.kept,
                    folder: keptReports.keptFolder(row.id),
                  },
                }
              : {}),
          }))
      ),
    };
  });

/**
 * For moderators: decide about something out of sight. `decision` is
 * "put-back", which restores it as it stood, or "keep-hidden", which agrees
 * with the filter. Asked twice, each answers the same.
 */
exports.decideHiddenContent = functions
  .runWith(ADMIN_HTTP_CAP)
  .https.onCall(async (data, context) => {
    if (!context.auth) {
      throw new functions.https.HttpsError(
        "unauthenticated",
        "Sign-in required."
      );
    }
    await adminAuth.assertModeratorCallable(
      admin.firestore(),
      context.auth.uid
    );

    const { id, decision } = data && typeof data === "object" ? data : {};
    if (
      !isDocumentId(id) ||
      (decision !== "put-back" && decision !== "keep-hidden")
    )
      throw invalidReportInput();

    const firestore = admin.firestore();
    const args = {
      firestore,
      id,
      adminUid: context.auth.uid,
      mayDecideAbout: adminAuth.mayDecideAbout,
      serverTimestamp: admin.firestore.FieldValue.serverTimestamp,
    };
    try {
      if (decision === "keep-hidden") {
        await moderationHold.keepHidden(args);
      } else {
        const done = await moderationHold.putBack({
          ...args,
          isOwner: adminAuth.isAdminUid,
          deleteField: admin.firestore.FieldValue.delete,
          increment: admin.firestore.FieldValue.increment,
        });
        // A post the filter held never reached a feed. One that was up is in
        // its followers' feeds already.
        if (done.targetType === "activity" && done.neverShown)
          await deliverHeldPost(firestore, done.ref);
      }
      await finishDecision(id);
    } catch (error) {
      if (error instanceof moderationHold.HoldError)
        throw new functions.https.HttpsError(
          "failed-precondition",
          HOLD_REFUSALS[error.reason]
        );
      throw error;
    }
    functions.logger.info("decideHiddenContent", {
      adminUid: context.auth.uid,
      id,
      decision,
    });
    return { ok: true };
  });

/** Fans a post out for the first time. The author's own copy is the first
 *  one written, so a call made again does not send it round twice. */
async function deliverHeldPost(firestore, ref) {
  const snap = await ref.get();
  const post = snap.exists ? snap.data() || {} : null;
  if (!heldPosts.isShown(post)) return;
  const own = await firestore
    .doc(`feeds/${post.authorId}/items/${ref.id}`)
    .get();
  if (!own.exists) await deliverPostToFeeds(ref, post);
}

/**
 * A moderation record has gone: at its end, or with the account of the
 * person who wrote what it was about. What a put back would have needed goes
 * too: a hidden Space post's likes, comments and photo, everyone's times on
 * a hidden segment (lib/moderationHold.js). And the folder of what was kept
 * and locked (lib/keptReports.js).
 */
exports.onReportAuthorityDeleted = functions
  .runWith({ ...TRIGGER_CAP, failurePolicy: true })
  .firestore.document("reportAuthority/{reportId}")
  .onDelete(async (snap, context) => {
    // Retried: removing what is already gone removes nothing.
    if (pastRetryWindow(context)) return null;
    try {
      await moderationHold.finishRemoval({
        firestore: admin.firestore(),
        id: context.params.reportId,
        record: snap.data(),
        getBucket: () => admin.storage().bucket(),
        removeSegment: segments.removeSegment,
      });
    } catch (err) {
      functions.logger.error("onReportAuthorityDeleted.error", {
        reportId: context.params.reportId,
        message: err && err.message,
      });
      throw err;
    }
    return null;
  });

/* The restricted accounts and the undo (S4e, STATUS 2026-10-06). Once a
   restriction refuses posts, comments, props and follows, a mistaken one
   needs a way back that is not the Firebase console. For moderators, like
   the queue: the page's own gate is a convenience, adminAuth here is the
   check. */

/** For moderators: accounts under a restriction, most recent first. */
exports.listRestrictedUsers = functions
  .runWith(ADMIN_HTTP_CAP)
  .https.onCall(async (_data, context) => {
    if (!context.auth) {
      throw new functions.https.HttpsError(
        "unauthenticated",
        "Sign-in required."
      );
    }
    await adminAuth.assertModeratorCallable(
      admin.firestore(),
      context.auth.uid
    );

    const firestore = admin.firestore();
    const snap = await firestore
      .collection("globalRestrictedUids")
      .orderBy("restrictedAt", "desc")
      .limit(100)
      .get();
    const restricted = await Promise.all(
      snap.docs.map(async (restrictionDoc) => {
        const row = restrictionDoc.data() || {};
        const [profileSnap, identityUnfinished, identityTold, restrictionTold] =
          await Promise.all([
            firestore
              .collection("users")
              .doc(restrictionDoc.id)
              .collection("public")
              .doc("profile")
              .get(),
            profileRemoval.removalUnfinished({
              firestore,
              uid: restrictionDoc.id,
            }),
            decisionNotices.identityIsTold({
              firestore,
              uid: restrictionDoc.id,
            }),
            decisionNotices.restrictionIsTold({
              firestore,
              uid: restrictionDoc.id,
            }),
          ]);
        const profile = (profileSnap.exists && profileSnap.data()) || {};
        return {
          uid: restrictionDoc.id,
          displayName: nullableString(profile.displayName),
          // Restricting leaves the photo and name up, so the page offers to
          // take them down from here too (removeProfileIdentity).
          hasPhoto: !!profile.photoURL,
          identityUnfinished,
          // Whether they hear of losing their photo and name, and of the
          // restriction being lifted (lib/decisionNotices.js).
          identityTold,
          restrictionTold,
          restrictedAt:
            row.restrictedAt && typeof row.restrictedAt.toMillis === "function"
              ? row.restrictedAt.toMillis()
              : null,
          lastActionedReport: nullableString(row.lastActionedReport),
        };
      })
    );
    return { restricted };
  });

/**
 * For moderators: lift a restriction. Deletes globalRestrictedUids/{uid} and
 * records who lifted it, and when, on the report that caused it — the
 * report already holds who restricted (`resolvedBy`), so the two ends of
 * one restriction sit together. Lifting an account that is not restricted
 * succeeds with `lifted: false`, so a second tap is harmless.
 */
exports.liftRestriction = functions
  .runWith({
    ...ADMIN_HTTP_CAP,
    secrets: [BILLING_HMAC_SECRET, BILLING_PREVIOUS_HMAC_SECRET],
  })
  .https.onCall(async (data, context) => {
    if (!context.auth) {
      throw new functions.https.HttpsError(
        "unauthenticated",
        "Sign-in required."
      );
    }
    await adminAuth.assertModeratorCallable(
      admin.firestore(),
      context.auth.uid
    );

    const uid = data && typeof data === "object" ? data.uid : undefined;
    if (!isDocumentId(uid)) {
      throw new functions.https.HttpsError(
        "invalid-argument",
        "Which account? Send its uid."
      );
    }

    const firestore = admin.firestore();
    // The identities a deleted restricted account left, which would
    // restrict this account's next one (S4e; lib/restrictedIdentities.js),
    // go first:
    // a lift that fails after this is retried, one that lifted and kept
    // them would restrict a person a moderator meant to clear.
    await restrictedIdentities.forgetRestrictedIdentities({
      firestore,
      auth: admin.auth(),
      uid,
      logger: functions.logger,
    });
    const restrictionRef = firestore
      .collection("globalRestrictedUids")
      .doc(uid);
    const lifted = await firestore.runTransaction(async (transaction) => {
      const snap = await transaction.get(restrictionRef);
      if (!snap.exists) return false;
      const reportId = nullableString((snap.data() || {}).lastActionedReport);
      const reportRef =
        reportId && !reportId.includes("/")
          ? firestore.collection("reports").doc(reportId)
          : null;
      const reportSnap = reportRef ? await transaction.get(reportRef) : null;
      transaction.delete(restrictionRef);
      if (reportSnap && reportSnap.exists) {
        transaction.update(reportRef, {
          restrictionLiftedBy: context.auth.uid,
          restrictionLiftedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      }
      return true;
    });
    // Said or not, it is lifted, and a second tap says it again.
    try {
      await decisionNotices.tellLifted({
        firestore,
        uid,
        serverTimestamp: admin.firestore.FieldValue.serverTimestamp,
      });
    } catch (err) {
      functions.logger.error("liftRestriction.tell_failed", {
        uid,
        message: err && err.message,
      });
    }

    functions.logger.info("liftRestriction", {
      adminUid: context.auth.uid,
      uid,
      lifted,
    });
    return { ok: true, lifted };
  });

/**
 * For moderators: take a person's photo and name down (lib/profileRemoval.js),
 * from both documents that hold them, their files and the copies beside
 * what they wrote. `reportId`, when the moderator came from a report about
 * them, records who did it and when on that report once all of it is done;
 * the report stays open until it is resolved: they may go on to restrict the
 * account. `finished: false` means some of what they wrote is still to do,
 * and calling again goes on with it.
 */
exports.removeProfileIdentity = functions
  .runWith({ ...ADMIN_HTTP_CAP, timeoutSeconds: 120 })
  .https.onCall(async (data, context) => {
    if (!context.auth) {
      throw new functions.https.HttpsError(
        "unauthenticated",
        "Sign-in required."
      );
    }
    await adminAuth.assertModeratorCallable(
      admin.firestore(),
      context.auth.uid
    );

    const { uid, reportId } = data && typeof data === "object" ? data : {};
    if (
      !isDocumentId(uid) ||
      (reportId !== undefined && !isDocumentId(reportId))
    ) {
      throw new functions.https.HttpsError(
        "invalid-argument",
        "Which account? Send its uid."
      );
    }

    moderators.assertNotOwners(uid);

    const firestore = admin.firestore();
    const { removed, finished, keptWith, copies } =
      await profileRemoval.removeProfileIdentity({
        firestore,
        uid,
        adminUid: context.auth.uid,
        reportId,
        getBucket: () => admin.storage().bucket(),
        deleteField: admin.firestore.FieldValue.delete,
        serverTimestamp: admin.firestore.FieldValue.serverTimestamp,
      });
    if (removed && finished && reportId) {
      const reportRef = firestore.collection("reports").doc(reportId);
      const authorityRef = firestore
        .collection("reportAuthority")
        .doc(reportId);
      await firestore.runTransaction(async (transaction) => {
        const [report, authority] = await Promise.all([
          transaction.get(reportRef),
          transaction.get(authorityRef),
        ]);
        if (!report.exists || !authority.exists) return;
        if ((authority.data() || {}).targetUid !== uid) return;
        transaction.update(reportRef, {
          identityRemovedBy: context.auth.uid,
          identityRemovedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      });
    }
    functions.logger.info("removeProfileIdentity", {
      adminUid: context.auth.uid,
      uid,
      removed,
      finished,
      kept: !!keptWith,
      copies,
    });
    if (keptWith) await finishDecision(keptWith);
    return { ok: true, removed, finished };
  });

/**
 * Owner-only: who the moderators are, the newest first (lib/moderators.js).
 */
exports.listModerators = functions
  .runWith(ADMIN_HTTP_CAP)
  .https.onCall(async (_data, context) => {
    if (!context.auth) {
      throw new functions.https.HttpsError(
        "unauthenticated",
        "Sign-in required."
      );
    }
    adminAuth.assertOwnerCallable(context.auth.uid);
    return {
      moderators: await moderators.listModerators({
        firestore: admin.firestore(),
      }),
    };
  });

/**
 * Owner-only: add a moderator, or remove one (lib/moderators.js).
 *
 *   { action: "find", who }    whose email address or profile link it is,
 *                              answered with their name and photo so the app
 *                              can ask first; saves nothing
 *   { action: "add", uid }     makes them a moderator; answers their row
 *   { action: "remove", uid }  ends it
 *
 * It works from their next call: nothing is released and no app is updated.
 */
exports.setModerator = functions
  .runWith(ADMIN_HTTP_CAP)
  .https.onCall(async (data, context) => {
    if (!context.auth) {
      throw new functions.https.HttpsError(
        "unauthenticated",
        "Sign-in required."
      );
    }
    const ownerUid = context.auth.uid;
    adminAuth.assertOwnerCallable(ownerUid);

    const { action, who, uid } = data && typeof data === "object" ? data : {};
    if (
      !["find", "add", "remove"].includes(action) ||
      (action !== "find" && !isDocumentId(uid))
    ) {
      throw new functions.https.HttpsError(
        "invalid-argument",
        "Which account? Send its uid."
      );
    }

    const firestore = admin.firestore();
    await accountDeletionLocks.assertCallableActorNotDeleting(
      firestore,
      ownerUid
    );
    // Both answer about an account that is not the caller's. Removing one
    // never waits.
    if (
      action !== "remove" &&
      (await isRateLimited(ownerUid, "setModerator", 30, 600_000))
    ) {
      throw new functions.https.HttpsError(
        "resource-exhausted",
        "Too many tries. Wait a few minutes and try again."
      );
    }

    if (action === "find")
      return {
        person: await moderators.findModerator({
          firestore,
          auth: admin.auth(),
          who,
        }),
      };
    const moderator =
      action === "add"
        ? await moderators.addModerator({
            firestore,
            auth: admin.auth(),
            uid,
            ownerUid,
            now: Date.now(),
          })
        : await moderators.removeModerator({ firestore, uid });
    functions.logger.info("setModerator", { adminUid: ownerUid, uid, action });
    return moderator ? { moderator } : { ok: true };
  });

/**
 * A person's public name, held to the word filter on the server (survey
 * item 18). The Settings name field writes users/{uid}/public/profile
 * straight to Firestore and checks the name on the device
 * (src/lib/displayName.ts), so a client that skipped the check published a
 * name every other writer refuses. One that trips the filter is taken back
 * to none: profiles, search and the boards then show the person unnamed
 * until they choose another, which a restricted person may still do (P11).
 */
exports.onPublicProfileWritten = functions
  .runWith({ ...TRIGGER_CAP, failurePolicy: true })
  .firestore.document("users/{uid}/public/{docId}")
  .onWrite(async (change, context) => {
    if (pastRetryWindow(context)) return null;
    if (!change.after.exists) return null;
    const name = (change.after.data() || {}).displayName;
    const before = change.before.exists ? change.before.data() || {} : {};
    if (name === before.displayName) return null;
    if (!objectionableText.displayNameRefusal(name)) return null;
    const { uid } = context.params;
    if (
      !(await accountDeletionLocks.shouldSystemWriteProceed(
        db,
        uid,
        "onPublicProfileWritten"
      ))
    )
      return null;
    const removed = await db.runTransaction(async (transaction) => {
      // Trigger deliveries can arrive after a newer edit, or out of order.
      // Classify the current name inside the transaction so an older refusal
      // cannot clear a correction committed before this moderation write.
      const current = await transaction.get(change.after.ref);
      if (
        !current.exists ||
        !objectionableText.displayNameRefusal(
          (current.data() || {}).displayName
        )
      )
        return false;
      transaction.update(change.after.ref, {
        displayName: null,
        displayNameLower: null,
      });
      return true;
    });
    if (removed)
      functions.logger.info("onPublicProfileWritten.name_removed", { uid });
    return null;
  });

/**
 * The account's name, published once the word filter has read it
 * (lib/publicName.js). Every write that leaves the name alone returns
 * before it reads anything.
 */
exports.onUserNameWritten = functions
  .runWith({ ...TRIGGER_CAP, failurePolicy: true })
  .firestore.document("users/{uid}")
  .onWrite(async (change, context) => {
    if (pastRetryWindow(context)) return null;
    if (!change.after.exists) return null;
    const before = (change.before.exists && change.before.data()) || {};
    const after = change.after.data() || {};
    if ((before.displayName || null) === (after.displayName || null))
      return null;
    const { uid } = context.params;
    const outcome = await publicName.publishName({ firestore: db, uid });
    if (outcome === "refused")
      functions.logger.info("onUserNameWritten.name_refused", { uid });
    return null;
  });

/**
 * A new public name or photo, carried to the copies of the person other
 * people read: their posts and comments from the last 90 days, their Space
 * and Circle memberships, their place in recent challenges
 * (lib/identityResync.js has what, and the bounds). Each copy took the
 * name and photo when it was written, and nothing updated them after.
 *
 * Runs only when the name or the photo changed, and carries only that one.
 * It reads the profile as it is now, never the event, so a refused name
 * the filter above takes back is never carried, and an older delivery
 * cannot undo a newer one. Retried: a second run writes nothing that is
 * already right.
 */
exports.onPublicProfileIdentityChanged = functions
  .runWith({ ...TRIGGER_CAP, failurePolicy: true, timeoutSeconds: 120 })
  .firestore.document("users/{uid}/public/{docId}")
  .onWrite(async (change, context) => {
    if (pastRetryWindow(context)) return null;
    const { uid, docId } = context.params;
    if (docId !== "profile" || !change.after.exists) return null;
    const before = change.before.exists ? change.before.data() || {} : {};
    const after = change.after.data() || {};
    const fields = {
      name: before.displayName !== after.displayName,
      photo: before.photoURL !== after.photoURL,
    };
    if (!fields.name && !fields.photo) return null;
    if (
      !(await accountDeletionLocks.shouldSystemWriteProceed(
        db,
        uid,
        "onPublicProfileIdentityChanged"
      ))
    )
      return null;
    const at = Date.parse(context.timestamp || "");
    const result = await identityResync.resyncAuthorIdentity({
      firestore: db,
      uid,
      fields,
      // The event's own time, so a retry looks back over the same days.
      now: Number.isFinite(at) ? at : Date.now(),
      deleteField: admin.firestore.FieldValue.delete,
    });
    functions.logger.info("onPublicProfileIdentityChanged.resynced", {
      uid,
      ...result,
    });
    return null;
  });

// Setup counts: plain daily totals, no identifier (lib/setupCounts.js).
const setupCounts = require("./lib/setupCounts");

/**
 * A new Auth account (any sign-in: email, Google, Apple). When its email
 * or sign-in id belonged to a restricted account that was deleted within
 * 13 months, the restriction is back before the person reaches anyone
 * (S4e; lib/restrictedIdentities.js). Every other
 * account is a read of one or two keys and nothing written. Retried: the
 * restriction it writes is the same document each time.
 */
exports.onAuthUserCreated = functions
  .runWith({
    ...TRIGGER_CAP,
    failurePolicy: true,
    secrets: [BILLING_HMAC_SECRET, BILLING_PREVIOUS_HMAC_SECRET],
  })
  .auth.user()
  .onCreate(async (user, context) => {
    if (pastRetryWindow(context)) return null;
    await restrictedIdentities.carryRestriction({
      firestore: db,
      userRecord: user,
      now: Date.now(),
      logger: functions.logger,
    });
    // The day's count of accounts made (lib/setupCounts.js): no uid, a
    // number. Last, and never thrown, so a retry of the restriction above
    // is the only retry, and an account is counted once.
    try {
      await setupCounts.addSetupCount({
        db,
        FieldValue: admin.firestore.FieldValue,
        step: "account_created",
        nowMs: Date.now(),
      });
    } catch (err) {
      functions.logger.warn("onAuthUserCreated.setupCountFailed", {
        message: String((err && err.message) || err),
      });
    }
    return null;
  });

// ══════════════════════════════════════════════
// SOCIAL COUNTERS — 2026-05-26 audit PR 2
//
// Closes findings #2 + #5. Pre-PR-2, kudosCount / commentCount /
// memberCount were client-writable via direct Firestore updateDoc.
// `affectedKeys().hasOnly([...])` in the rules restricted WHICH
// fields could change but not the VALUES — any authed user could
// set a counter to 999999. Post-PR-2 those fields are denied at
// the rules layer; mutations route through these callables, which
// flip the counter and the underlying member/kudos/comment doc in
// one Firestore transaction.
// ══════════════════════════════════════════════

exports.toggleKudosCallable = functions
  .runWith(DEFAULT_HTTP_CAP)
  .https.onCall(async (data, context) => {
    if (!context.auth) {
      throw new functions.https.HttpsError(
        "unauthenticated",
        "Sign-in required."
      );
    }
    const activityId = data && data.activityId;
    // One document's id: a "/" would point .doc() somewhere else.
    if (!isDocumentId(activityId)) {
      throw new functions.https.HttpsError(
        "invalid-argument",
        "activityId required."
      );
    }
    // R1A-Deletion: callable-actor lock. A user mid-deletion cannot
    // mutate kudos on other users' activities on the way out — the
    // counter+sub-doc write would leak past the cascade.
    await accountDeletionLocks.assertCallableActorNotDeleting(
      admin.firestore(),
      context.auth.uid
    );
    // Read before the toggle; the toggle refuses only an add with it.
    const refuseAdd = await restriction.isRestricted(
      admin.firestore(),
      context.auth.uid
    );
    const limited = await isRateLimited(
      context.auth.uid,
      "toggleKudos",
      30,
      60_000
    );
    if (limited) {
      throw new functions.https.HttpsError(
        "resource-exhausted",
        "Too many props at once. Slow down."
      );
    }
    /* Blocking is enforced HERE, before any write. It used to be client-side
       suppression only: the callable wrote the counter, the sub-doc and the
       notification, and the recipient's app then hid the feed row while the
       tray row and the push had already landed. A notification is exactly the
       part a suppression-on-read model cannot take back. See lib/blockGuard. */
    const activitySnap = await admin
      .firestore()
      .collection("activities")
      .doc(activityId)
      .get();
    if (
      activitySnap.exists &&
      (await blockGuard.isBlockedBetween(
        admin.firestore(),
        activitySnap.data().authorId,
        context.auth.uid
      ))
    ) {
      // Answered exactly as a private or missing activity is below: a
      // different sentence would tell the person blocked that the activity
      // exists and that its author blocked them (lib/blockGuard says why
      // that must not be said).
      throw new functions.https.HttpsError(
        "permission-denied",
        "This activity is unavailable."
      );
    }

    try {
      const result = await socialCounters.toggleKudos({
        firestore: admin.firestore(),
        uid: context.auth.uid,
        activityId,
        increment: admin.firestore.FieldValue.increment,
        serverTimestamp: admin.firestore.FieldValue.serverTimestamp,
        refuseAdd,
        giveOnly: data.giveOnly === true,
      });
      // 2026-05-26 audit PR 3 (finding #6) — kudos notification is
      // now written server-side, atomically with the kudos doc.
      // Pre-PR-3 the client wrote `/notifications/...` directly
      // after the callable returned; that path is now rule-denied.
      // Only the ADD edge (kudosed=true) notifies, under one id per giver
      // and activity: props taken back and given again find that row and
      // leave it as it is (keepExisting), so toggling them cannot fill the
      // recipient's tray or bring the row back as unread.
      if (result && result.kudosed && !result.alreadyGiven) {
        try {
          // Use the author verified inside the toggle txn — no post-txn
          // re-read (which would also re-expose a now-private activity).
          const activityAuthorId = result && result.activityAuthorId;
          if (activityAuthorId && activityAuthorId !== context.auth.uid) {
            const fromName = await socialFanout.senderDisplayName(
              admin.firestore(),
              context.auth.uid
            );
            await socialFanout.createNotification({
              firestore: admin.firestore(),
              fromUid: context.auth.uid,
              toUid: activityAuthorId,
              data: {
                type: "kudos",
                fromName,
                activityId,
                message: `${fromName} gave you props`,
              },
              serverTimestamp: admin.firestore.FieldValue.serverTimestamp,
              notificationId: `kudos_${activityId}_${context.auth.uid}`,
              keepExisting: true,
            });
          }
        } catch (notifErr) {
          // Notification write failure is non-fatal — the kudos
          // already landed. Log and continue so the client still
          // sees kudosed=true and the UI stays consistent.
          functions.logger.warn("toggleKudosCallable.notification_failed", {
            uid: context.auth.uid,
            activityId,
            error: notifErr && notifErr.message,
          });
        }
      }
      return result;
    } catch (err) {
      if (err && err.code === restriction.RESTRICTED_REASON) {
        throw restriction.restrictedError(functions);
      }
      functions.logger.warn("toggleKudosCallable.error", {
        uid: context.auth.uid,
        activityId,
        error: err && err.message,
      });
      // A visibility denial maps to a GENERIC permission-denied — never
      // disclose whether the activity exists, is private, or followers-only.
      // Anything else is a sentence for the person or a generic internal,
      // never the engine's own message (lib/engagementRejection.js).
      throw engagementRejection(err, {
        functions,
        isAccessError: err && err.code === "activity-not-accessible",
        accessMessage: "This activity is unavailable.",
        fallback: "Couldn't give props. Try again.",
      });
    }
  });

// SOC-P2c — space-post like toggle (props for Community Space posts).
// Mirrors toggleKudosCallable: server-owned counter + sub-doc flipped in
// one transaction (lib/spacePostEngagement.js), deletion actor-lock,
// rate-limited. spaceId is validated against the known-space allowlist so
// junk paths never reach Firestore. SOC-P2g added the space_post_like
// notification on the add edge (self + the retired coach author excluded).
const spacePostEngagement = lazyMod("./lib/spacePostEngagement");
const { SPACE_IDS: KNOWN_SPACE_IDS } = require("./lib/spaceIds");

exports.toggleSpacePostLikeCallable = functions
  .runWith(DEFAULT_HTTP_CAP)
  .https.onCall(async (data, context) => {
    if (!context.auth) {
      throw new functions.https.HttpsError(
        "unauthenticated",
        "Sign-in required."
      );
    }
    const spaceId = data && data.spaceId;
    const postId = data && data.postId;
    if (
      typeof spaceId !== "string" ||
      !KNOWN_SPACE_IDS.includes(spaceId) ||
      !isDocumentId(postId)
    ) {
      throw new functions.https.HttpsError(
        "invalid-argument",
        "spaceId and postId required."
      );
    }
    await accountDeletionLocks.assertCallableActorNotDeleting(
      admin.firestore(),
      context.auth.uid
    );
    const refuseAdd = await restriction.isRestricted(
      admin.firestore(),
      context.auth.uid
    );
    const limited = await isRateLimited(
      context.auth.uid,
      "toggleSpacePostLike",
      30,
      60_000
    );
    if (limited) {
      throw new functions.https.HttpsError(
        "resource-exhausted",
        "Too many updates. Slow down."
      );
    }
    try {
      const result = await spacePostEngagement.toggleSpacePostLike({
        firestore: admin.firestore(),
        uid: context.auth.uid,
        spaceId,
        postId,
        increment: admin.firestore.FieldValue.increment,
        serverTimestamp: admin.firestore.FieldValue.serverTimestamp,
        refuseAdd,
      });
      // SOC-P2g — notify on the ADD edge only, never self, never the
      // retired coach author (not a notifiable user). One id per liker and
      // post, kept once written (keepExisting), so a like taken back and
      // given again cannot add a row or bring one back as unread.
      if (result && result.liked) {
        try {
          const postAuthorId = result.postAuthorId;
          if (
            postAuthorId &&
            postAuthorId !== context.auth.uid &&
            postAuthorId !== spacePostEngagement.COACH_AUTHOR_ID
          ) {
            const fromName = await socialFanout.senderDisplayName(
              admin.firestore(),
              context.auth.uid
            );
            await socialFanout.createNotification({
              firestore: admin.firestore(),
              fromUid: context.auth.uid,
              toUid: postAuthorId,
              data: {
                type: "space_post_like",
                fromName,
                spaceId,
                postId,
                message: `${fromName} gave your space post props`,
              },
              serverTimestamp: admin.firestore.FieldValue.serverTimestamp,
              notificationId: `space_post_like_${spaceId}_${postId}_${context.auth.uid}`,
              keepExisting: true,
            });
          }
        } catch (notifErr) {
          functions.logger.warn(
            "toggleSpacePostLikeCallable.notification_failed",
            {
              uid: context.auth.uid,
              spaceId,
              postId,
              error: notifErr && notifErr.message,
            }
          );
        }
      }
      return result;
    } catch (err) {
      if (err && err.code === restriction.RESTRICTED_REASON) {
        throw restriction.restrictedError(functions);
      }
      functions.logger.warn("toggleSpacePostLikeCallable.error", {
        uid: context.auth.uid,
        spaceId,
        postId,
        error: err && err.message,
      });
      throw engagementRejection(err, {
        functions,
        isAccessError:
          err && err.code === spacePostEngagement.POST_NOT_ACCESSIBLE,
        accessMessage: "This post is unavailable.",
        fallback: "Couldn't like the post. Try again.",
      });
    }
  });

// SOC-P2g — Space-post comments (the addComment lockdown applied to
// spaces/{id}/posts/{postId}/comments). Client writes are rules-denied;
// creates/deletes route through these callables, which flip the comment
// doc and the server-owned commentCount in one transaction. The add edge
// notifies the post author (space_post_comment) unless the author is the
// commenter or the retired coach author ("tropos-coach" is not a
// notifiable user). The like callable above gained the matching space_post_like
// notification in this slice.

/* Comments are public content and the callable is the only writer, so
   the rules' isEmailVerified() gate (activities + space-post creates)
   cannot see this write — the same claim is checked here. `email_verified`
   is true for OAuth accounts and for an email/password account once the
   verification link is tapped; a missing token reads as unverified.
   Runs immediately after the auth check and before any Firestore read,
   so an unverified caller writes nothing, notifies nobody, and cannot
   probe the rate limiter or the block guard. */
function assertCallerEmailVerified(
  context,
  message = "Verify your email to comment."
) {
  const token = context.auth && context.auth.token;
  if (!token || token.email_verified !== true) {
    throw new functions.https.HttpsError("failed-precondition", message);
  }
}

/* Comments are public text: the word filter refuses one before it is
   written, as failed-precondition so the client shows the sentence
   (lib/objectionableText.js). The name rides on every comment, so it is
   checked too. Pure and free, so it runs ahead of every Firestore read. */
function assertCommentTextAllowed({ text, authorName }) {
  const refusal = objectionableText.commentRefusal({ text, authorName });
  if (refusal) {
    throw new functions.https.HttpsError("failed-precondition", refusal);
  }
}

/**
 * A Space post, read before it is written (lib/spacePostPublish.js). The
 * same gates as a post made directly: a verified email, an account neither
 * restricted nor being deleted, and a member of the Space.
 */
exports.publishSpacePostCallable = functions
  .runWith(DEFAULT_HTTP_CAP)
  .https.onCall(async (data, context) => {
    const { HttpsError } = functions.https;
    if (!context.auth)
      throw new HttpsError("unauthenticated", "Sign-in required.");
    assertCallerEmailVerified(context, "Verify your email to post.");
    const { uid } = context.auth;
    try {
      // The words and photo of whoever tapped Post, sent after an upload.
      data = requestForAccount(data, uid, HttpsError);
      const request = spacePostPublish.normaliseSpacePost(data, {
        uid,
        spaceIds: KNOWN_SPACE_IDS,
      });
      await accountDeletionLocks.assertCallableActorNotDeleting(
        admin.firestore(),
        uid
      );
      await restriction.assertNotRestricted(admin.firestore(), uid, functions);
      if (await isRateLimited(uid, "publishSpacePost", 10, 10 * 60_000))
        throw new HttpsError(
          "resource-exhausted",
          "Too many posts. Try again in a few minutes."
        );
      return await spacePostPublish.publishSpacePost({
        firestore: admin.firestore(),
        uid,
        ...request,
        serverTimestamp: admin.firestore.FieldValue.serverTimestamp,
      });
    } catch (err) {
      if (err instanceof spacePostPublish.SpacePostError)
        throw err.code === "restricted"
          ? restriction.restrictedError(functions)
          : new HttpsError(err.code, err.message);
      if (err instanceof HttpsError) throw err;
      functions.logger.error("publishSpacePostCallable.error", {
        uid,
        message: err && err.message,
      });
      throw new HttpsError("internal", "Couldn’t post. Try again.");
    }
  });

/**
 * An author changes the words of their own Space post
 * (lib/spacePostEdit.js). No client may update a post, so this is the only
 * way in, and the words are read before they are written.
 */
exports.editSpacePostCallable = functions
  .runWith(DEFAULT_HTTP_CAP)
  .https.onCall(async (data, context) => {
    const { HttpsError } = functions.https;
    if (!context.auth)
      throw new HttpsError("unauthenticated", "Sign-in required.");
    assertCallerEmailVerified(context, "Verify your email to edit a post.");
    const { uid } = context.auth;
    try {
      data = requestForAccount(data, uid, HttpsError);
      const edit = spacePostEdit.normaliseSpacePostEdit(data, {
        spaceIds: KNOWN_SPACE_IDS,
      });
      await accountDeletionLocks.assertCallableActorNotDeleting(
        admin.firestore(),
        uid
      );
      await restriction.assertNotRestricted(admin.firestore(), uid, functions);
      if (await isRateLimited(uid, "editSpacePost", 20, 10 * 60_000))
        throw new HttpsError(
          "resource-exhausted",
          "Too many edits. Try again in a few minutes."
        );
      return await spacePostEdit.editSpacePost({
        firestore: admin.firestore(),
        uid,
        ...edit,
        serverTimestamp: admin.firestore.FieldValue.serverTimestamp,
      });
    } catch (err) {
      if (err instanceof spacePostPublish.SpacePostError)
        throw err.code === "restricted"
          ? restriction.restrictedError(functions)
          : new HttpsError(err.code, err.message);
      if (err instanceof HttpsError) throw err;
      functions.logger.error("editSpacePostCallable.error", {
        uid,
        message: err && err.message,
      });
      throw new HttpsError(
        "internal",
        "Couldn’t save your changes. Try again."
      );
    }
  });

exports.addSpacePostCommentCallable = functions
  .runWith(DEFAULT_HTTP_CAP)
  .https.onCall(async (data, context) => {
    if (!context.auth) {
      throw new functions.https.HttpsError(
        "unauthenticated",
        "Sign-in required."
      );
    }
    assertCallerEmailVerified(context);
    const { spaceId, postId, text, authorName } = data || {};
    // Each id names one document: a "/" in postId would point the comment
    // and its counter at some other document under the post.
    if (
      typeof spaceId !== "string" ||
      !KNOWN_SPACE_IDS.includes(spaceId) ||
      !isDocumentId(postId)
    ) {
      throw new functions.https.HttpsError(
        "invalid-argument",
        "spaceId and postId required."
      );
    }
    // The word filter, before any read or write: this callable is the only
    // writer of space comments, so nothing gets past it to clean up later.
    assertCommentTextAllowed({ text, authorName });
    await accountDeletionLocks.assertCallableActorNotDeleting(
      admin.firestore(),
      context.auth.uid
    );
    await restriction.assertNotRestricted(
      admin.firestore(),
      context.auth.uid,
      functions
    );
    const limited = await isRateLimited(
      context.auth.uid,
      "addSpacePostComment",
      20,
      60_000
    );
    if (limited) {
      throw new functions.https.HttpsError(
        "resource-exhausted",
        "Too many comments. Slow down."
      );
    }
    // The name on the comment and in the notification is the commenter's
    // public profile name; the request's authorName is never written.
    const fromName = await socialFanout.senderDisplayName(
      admin.firestore(),
      context.auth.uid
    );
    try {
      const result = await spacePostEngagement.addSpacePostComment({
        firestore: admin.firestore(),
        uid: context.auth.uid,
        spaceId,
        postId,
        text,
        authorName: fromName,
        clientId: data.clientId,
        increment: admin.firestore.FieldValue.increment,
        serverTimestamp: admin.firestore.FieldValue.serverTimestamp,
      });
      try {
        // A comment sent again was announced the first time.
        const postAuthorId =
          result && !result.alreadyPosted && result.postAuthorId;
        if (
          postAuthorId &&
          postAuthorId !== context.auth.uid &&
          postAuthorId !== spacePostEngagement.COACH_AUTHOR_ID
        ) {
          await socialFanout.createNotification({
            firestore: admin.firestore(),
            fromUid: context.auth.uid,
            toUid: postAuthorId,
            data: {
              type: "space_post_comment",
              fromName,
              spaceId,
              postId,
              message: `${fromName} commented on your space post`,
            },
            serverTimestamp: admin.firestore.FieldValue.serverTimestamp,
          });
        }
      } catch (notifErr) {
        functions.logger.warn(
          "addSpacePostCommentCallable.notification_failed",
          {
            uid: context.auth.uid,
            spaceId,
            postId,
            error: notifErr && notifErr.message,
          }
        );
      }
      return result;
    } catch (err) {
      functions.logger.warn("addSpacePostCommentCallable.error", {
        uid: context.auth.uid,
        spaceId,
        postId,
        error: err && err.message,
      });
      throw commentRejection(err, {
        functions,
        isAccessError:
          !!err && err.code === spacePostEngagement.POST_NOT_ACCESSIBLE,
        accessMessage: "This post is unavailable.",
      });
    }
  });

exports.deleteSpacePostCommentCallable = functions
  .runWith(DEFAULT_HTTP_CAP)
  .https.onCall(async (data, context) => {
    if (!context.auth) {
      throw new functions.https.HttpsError(
        "unauthenticated",
        "Sign-in required."
      );
    }
    const { spaceId, postId, commentId } = data || {};
    // Each id names one document, as in the add above: a "/" would let a
    // delete reach a document nested under a comment and take it off the
    // post's count.
    if (
      typeof spaceId !== "string" ||
      !KNOWN_SPACE_IDS.includes(spaceId) ||
      !isDocumentId(postId) ||
      !isDocumentId(commentId)
    ) {
      throw new functions.https.HttpsError(
        "invalid-argument",
        "spaceId, postId and commentId required."
      );
    }
    await accountDeletionLocks.assertCallableActorNotDeleting(
      admin.firestore(),
      context.auth.uid
    );
    try {
      await spacePostEngagement.deleteSpacePostComment({
        firestore: admin.firestore(),
        uid: context.auth.uid,
        spaceId,
        postId,
        commentId,
        increment: admin.firestore.FieldValue.increment,
      });
      return { ok: true };
    } catch (err) {
      functions.logger.warn("deleteSpacePostCommentCallable.error", {
        uid: context.auth.uid,
        spaceId,
        postId,
        commentId,
        error: err && err.message,
      });
      throw commentRejection(err, {
        functions,
        isAccessError:
          !!err && err.code === spacePostEngagement.POST_NOT_ACCESSIBLE,
        accessMessage: "This post is unavailable.",
      });
    }
  });

exports.addCommentCallable = functions
  .runWith(DEFAULT_HTTP_CAP)
  .https.onCall(async (data, context) => {
    if (!context.auth) {
      throw new functions.https.HttpsError(
        "unauthenticated",
        "Sign-in required."
      );
    }
    assertCallerEmailVerified(context);
    const { activityId, text, authorName } = data || {};
    if (!isDocumentId(activityId)) {
      throw new functions.https.HttpsError(
        "invalid-argument",
        "activityId required."
      );
    }
    // Refused here rather than written and then deleted by
    // onCommentCreated: the comment would be visible until the trigger ran,
    // and its notification would already have gone to the author.
    assertCommentTextAllowed({ text, authorName });
    // R1A-Deletion: callable-actor lock — deleting users cannot
    // post new comments mid-cascade.
    await accountDeletionLocks.assertCallableActorNotDeleting(
      admin.firestore(),
      context.auth.uid
    );
    await restriction.assertNotRestricted(
      admin.firestore(),
      context.auth.uid,
      functions
    );
    const limited = await isRateLimited(
      context.auth.uid,
      "addComment",
      20,
      60_000
    );
    if (limited) {
      throw new functions.https.HttpsError(
        "resource-exhausted",
        "Too many comments. Slow down."
      );
    }
    // Same block enforcement as kudos — a comment is at least as intrusive.
    const commentActivitySnap = await admin
      .firestore()
      .collection("activities")
      .doc(activityId)
      .get();
    if (
      commentActivitySnap.exists &&
      (await blockGuard.isBlockedBetween(
        admin.firestore(),
        commentActivitySnap.data().authorId,
        context.auth.uid
      ))
    ) {
      // Answered exactly as an activity the person cannot see is below, so
      // the refusal does not confirm the activity or the block (blockGuard).
      throw commentRejection(null, {
        functions,
        isAccessError: true,
        accessMessage: "This activity is unavailable.",
      });
    }

    // The name on the comment and in the notification is the commenter's
    // public profile name; the request's authorName is never written.
    const fromName = await socialFanout.senderDisplayName(
      admin.firestore(),
      context.auth.uid
    );
    try {
      const result = await socialCounters.addComment({
        clientId: data.clientId,
        parentCommentId: data.parentCommentId,
        firestore: admin.firestore(),
        uid: context.auth.uid,
        activityId,
        text,
        authorName: fromName,
        increment: admin.firestore.FieldValue.increment,
        serverTimestamp: admin.firestore.FieldValue.serverTimestamp,
      });
      // 2026-05-26 audit PR 3 (finding #6) — comment notification is
      // now written server-side. Lookup activity author so we don't
      // trust client-supplied target uid (no impersonation surface).
      try {
        // Notify the author verified inside the addComment txn — no post-txn
        // re-read of a possibly-now-private activity.
        const activityAuthorId =
          result && !result.alreadyPosted && result.activityAuthorId;
        if (activityAuthorId && activityAuthorId !== context.auth.uid) {
          await socialFanout.createNotification({
            firestore: admin.firestore(),
            fromUid: context.auth.uid,
            toUid: activityAuthorId,
            data: {
              type: "comment",
              commentId: result.commentId,
              fromName,
              activityId,
              message: `${fromName} commented on your activity`,
            },
            serverTimestamp: admin.firestore.FieldValue.serverTimestamp,
          });
        }
      } catch (notifErr) {
        functions.logger.warn("addCommentCallable.notification_failed", {
          uid: context.auth.uid,
          activityId,
          error: notifErr && notifErr.message,
        });
      }
      return result;
    } catch (err) {
      functions.logger.warn("addCommentCallable.error", {
        uid: context.auth.uid,
        activityId,
        error: err && err.message,
      });
      throw commentRejection(err, {
        functions,
        isAccessError: !!err && err.code === "activity-not-accessible",
        accessMessage: "This activity is unavailable.",
      });
    }
  });

exports.deleteCommentCallable = functions
  .runWith(DEFAULT_HTTP_CAP)
  .https.onCall(async (data, context) => {
    if (!context.auth) {
      throw new functions.https.HttpsError(
        "unauthenticated",
        "Sign-in required."
      );
    }
    const { activityId, commentId } = data || {};
    // Each id names one document: a "/" would point the delete elsewhere.
    if (!isDocumentId(activityId) || !isDocumentId(commentId)) {
      throw new functions.https.HttpsError(
        "invalid-argument",
        "activityId + commentId required."
      );
    }
    // R1A-Deletion: callable-actor lock — author-checked delete still
    // needs the freeze gate; the cascade will tear down the user's
    // comments in Phase D and a mid-cascade self-delete would race.
    await accountDeletionLocks.assertCallableActorNotDeleting(
      admin.firestore(),
      context.auth.uid
    );
    try {
      await socialCounters.deleteComment({
        firestore: admin.firestore(),
        uid: context.auth.uid,
        activityId,
        commentId,
        increment: admin.firestore.FieldValue.increment,
      });
      return { ok: true };
    } catch (err) {
      functions.logger.warn("deleteCommentCallable.error", {
        uid: context.auth.uid,
        activityId,
        commentId,
        error: err && err.message,
      });
      // "not authorized" (wrong author) AND "activity-not-accessible" (lost
      // visibility) both → permission-denied; the access case returns a
      // generic message that doesn't disclose the activity's state.
      throw commentRejection(err, {
        functions,
        isAccessError: !!err && err.code === "activity-not-accessible",
        accessMessage: "This activity is unavailable.",
      });
    }
  });

/**
 * Comment reactions (social features pass, 2026-07) — one-tap 💪/🔥 on a
 * comment. Comments are server-write-only (rules deny client writes), so
 * the toggle goes through a callable like kudos/comments. Transactional +
 * idempotent per (uid, reaction) — see lib/commentReactions.js.
 */
exports.toggleCommentReactionCallable = functions
  .runWith(DEFAULT_HTTP_CAP)
  .https.onCall(async (data, context) => {
    if (!context.auth) {
      throw new functions.https.HttpsError(
        "unauthenticated",
        "Sign-in required."
      );
    }
    const { activityId, commentId, reaction } = data || {};
    if (
      !isDocumentId(activityId) ||
      !isDocumentId(commentId) ||
      !commentReactions.REACTION_KEYS.includes(reaction)
    ) {
      throw new functions.https.HttpsError(
        "invalid-argument",
        "activityId + commentId + valid reaction required."
      );
    }
    await accountDeletionLocks.assertCallableActorNotDeleting(
      admin.firestore(),
      context.auth.uid
    );
    const refuseAdd = await restriction.isRestricted(
      admin.firestore(),
      context.auth.uid
    );
    // Same budget as kudos — reactions are the same tap economy.
    const limited = await isRateLimited(
      context.auth.uid,
      "toggleCommentReaction",
      30,
      60_000
    );
    if (limited) {
      throw new functions.https.HttpsError(
        "resource-exhausted",
        "Too many reactions. Slow down."
      );
    }
    try {
      return await commentReactions.toggleCommentReaction({
        firestore: admin.firestore(),
        uid: context.auth.uid,
        activityId,
        commentId,
        reaction,
        refuseAdd,
      });
    } catch (err) {
      if (err && err.code === restriction.RESTRICTED_REASON) {
        throw restriction.restrictedError(functions);
      }
      functions.logger.warn("toggleCommentReactionCallable.error", {
        uid: context.auth.uid,
        activityId,
        commentId,
        error: err && err.message,
      });
      throw engagementRejection(err, {
        functions,
        isAccessError: err && err.code === "activity-not-accessible",
        accessMessage: "This activity is unavailable.",
        fallback: "Couldn't react. Try again.",
      });
    }
  });

/* Account email callables — moved to email/accountEmails.js (audit
   batch 6, extraction 1). Re-exported here so the deployed function
   names are unchanged; triggerMetadata.test.js pins names, caps, and
   the RESEND_API_KEY binding across the move. */
const accountEmails = require("./email/accountEmails");
exports.sendPasswordResetLinkCallable =
  accountEmails.sendPasswordResetLinkCallable;
exports.sendVerificationEmailCallable =
  accountEmails.sendVerificationEmailCallable;

/* The Settings switches for the two emails a person can choose (App1 Q55):
   the consent record is written only on the server (lib/emailConsent.js). */
exports.setEmailConsent = require("./email/emailConsent").setEmailConsent;
/* The emails a person chose, and the unsubscribe link each one carries
   (App1 Q55): updateEmails.js. */
const updateEmails = require("./updateEmails");
exports.hourlyEmailSweep = updateEmails.hourlyEmailSweep;
exports.emailUnsubscribe = updateEmails.emailUnsubscribe;

// ══════════════════════════════════════════════
// Setup counts (owner, 23 November 2026)
// ══════════════════════════════════════════════
//
// How many times a day the welcome was shown and setup was started, as
// plain totals with no identifier (lib/setupCounts.js). Anyone may send a
// step, signed in or not, from the web or the iPhone; the body names the
// step and nothing else is read. The ten-instance tier and each
// instance's own allowance bound a flood without asking who sent it.
const allowSetupCount = setupCounts.stepAllowance();
exports.countSetupStep = functions
  .runWith(ADMIN_HTTP_CAP)
  .https.onRequest((req, res) => {
    corsForAiEndpoints(req, res, async (corsError) => {
      if (corsError) {
        res.status(403).end();
        return;
      }
      try {
        await setupCounts.serveSetupCount(req, res, {
          db: admin.firestore(),
          FieldValue: admin.firestore.FieldValue,
          allow: allowSetupCount,
          now: Date.now,
        });
      } catch (err) {
        functions.logger.warn("countSetupStep.failed", {
          message: String((err && err.message) || err),
        });
        if (!res.headersSent) res.status(204).end();
      }
    });
  });

// ══════════════════════════════════════════════
// A shared post's public page (App1, Q50 and Q51)
// ══════════════════════════════════════════════
//
// Hosting sends every /activity/** request here (firebase.json): the web
// app's page with the post named in its head, for a pasted link's preview,
// and its public figures in a data block for a signed-out visitor. The
// rules stay shut to signed-out readers; lib/publicPost.js reads with the
// Admin SDK and hands out only what the card draws, and only for a public
// post by a live, unrestricted account. No secrets and no sign-in: anyone
// with the address may ask, as anyone may open the page.
const publicPost = lazyMod("./lib/publicPost");
const loadPublicPostShell = publicPost.shellLoader();
exports.publicPostPage = functions
  .runWith(DEFAULT_HTTP_CAP)
  .https.onRequest((req, res) =>
    publicPost.servePublicPost(req, res, {
      db: admin.firestore(),
      loadShell: loadPublicPostShell,
      logger: functions.logger,
    })
  );

// ══════════════════════════════════════════════
// A shared card's own page (Soc17 calls 1 to 3)
// ══════════════════════════════════════════════
//
// A card that is not of a public post links to /card/<token>: a token the
// sharer's app made when the share sheet opened. `sharedCard` keeps the
// card's copy under it just before the share sheet is asked for, and takes
// it back when the share is cancelled; `sharedCardPage` answers the address
// with the website's page and the card, read with the Admin SDK. The rules
// refuse every client read and write of `sharedCards`. lib/sharedCards.js
// holds what a copy may carry and when it goes.
const sharedCardPage = lazyMod("./lib/sharedCardPage");
const sharedCardInvites = lazyMod("./lib/inviteCodes");

exports.sharedCardPage = functions
  .runWith(DEFAULT_HTTP_CAP)
  .https.onRequest((req, res) =>
    sharedCardPage.serveSharedCard(req, res, {
      db: admin.firestore(),
      loadShell: loadPublicPostShell,
      containsProfanity: profanityFilter.containsProfanity,
      logger: functions.logger,
    })
  );

/**
 * sharedCard: the share sheet's side of a card's page. One callable, so
 * the sheet's first call starts the instance its store will need, with
 * three actions:
 *
 * - `prepare` (the sheet opened): the caller's invite code, made the first
 *   time as getInviteCode makes it, for the words when a card cannot be
 *   kept. `{ code }`.
 * - `store` (Share tapped): keep `{ token, card, sources }`, the card as
 *   drawn and the post or sessions it shows, which must be the caller's.
 *   `{ stored: true }`.
 * - `remove` (the share was cancelled, or went with another link): take the
 *   copy back. Open to a restricted account, as deleting its own things is.
 *
 * Signed in, not being deleted; `prepare` and `store` refuse a restricted
 * account (S4e: a card page reaches whoever has the link). `store` also
 * needs a verified email, as every other public write does: a card page is
 * words under a name on troposfit.com, and only a verified address is kept
 * against a restricted account coming back (restrictedIdentities). Each
 * action has its own limit. A refusal never stops a share: the sheet falls
 * back to the invite link.
 */
exports.sharedCard = functions
  .runWith(DEFAULT_HTTP_CAP)
  .https.onCall(async (data, context) => {
    if (!context.auth) {
      throw new functions.https.HttpsError("unauthenticated", "Sign in first.");
    }
    const uid = context.auth.uid;
    const action = data && data.action;
    if (!["prepare", "store", "remove"].includes(action)) {
      throw new functions.https.HttpsError(
        "invalid-argument",
        "Unknown action."
      );
    }
    // Before any read, as the comment callables check it.
    if (action === "store") {
      assertCallerEmailVerified(
        context,
        "Verify your email to share a card’s own page."
      );
    }
    const firestore = admin.firestore();
    await accountDeletionLocks.assertCallableActorNotDeleting(firestore, uid);
    const tooMany = () =>
      new functions.https.HttpsError(
        "resource-exhausted",
        "Too many requests. Try again in a few minutes."
      );
    if (action === "remove") {
      if (await isRateLimited(uid, "sharedCardRemove", 60, 600_000)) {
        throw tooMany();
      }
      return sharedCards.removeSharedCard({
        firestore,
        uid,
        token: data.token,
      });
    }
    await restriction.assertNotRestricted(firestore, uid, functions);
    const inviteCodeFor = async (owner) =>
      (
        await sharedCardInvites.getOrCreateInviteCode({
          firestore,
          uid: owner,
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
        })
      ).code;
    if (action === "prepare") {
      if (await isRateLimited(uid, "sharedCardPrepare", 30, 600_000)) {
        throw tooMany();
      }
      try {
        return { code: await inviteCodeFor(uid) };
      } catch (err) {
        functions.logger.warn("sharedCard.prepare_failed", {
          message: err && err.message,
        });
        return { code: null };
      }
    }
    if (
      (await isRateLimited(uid, "sharedCardStore", 20, 600_000)) ||
      (await isRateLimited(uid, "sharedCardStoreDay", 100, 86_400_000))
    ) {
      throw tooMany();
    }
    try {
      return await sharedCards.storeSharedCard({
        firestore,
        uid,
        token: data.token,
        card: data.card,
        sources: data.sources,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
        containsProfanity: profanityFilter.containsProfanity,
        inviteCodeFor,
        logger: functions.logger,
      });
    } catch (err) {
      if (err instanceof sharedCards.SharedCardError) {
        throw new functions.https.HttpsError(err.code, err.reason, {
          reason: err.reason,
        });
      }
      functions.logger.error("sharedCard.store_failed", {
        message: err && err.message,
      });
      throw new functions.https.HttpsError("internal", "Something went wrong.");
    }
  });

// ══════════════════════════════════════════════
// PR-L L4 — weekly fell-behind detection
// ══════════════════════════════════════════════
//
// New surface (not a port — this didn't exist client-side before).
// Once per week, check whether each active user actually ran ≥50%
// of their weekly target the prior week. If not, set
// `programState.pendingFellBehindPrompt` so the client can surface
// the adaptive-plan prompt on next app open (per the Q24 lock —
// shift / compress / skip-and-continue).
//
// Schedule: 05:00 on each person's own Monday (K4, engine audit
// 2026-11). It ran once at Monday 05:00 UTC, which is 21:00 on Sunday in
// Los Angeles: a run later that evening never counted, and a week could be
// flagged as fallen behind before it was over. Now the job runs at the top
// of every UTC hour of Sunday and Monday, and grades a person only in the
// hour that is 05:00 on their Monday (UTC for one with no timezone), from
// the user document the sweep's page already holds, so the other hours
// read nothing more.
//
// Bounded reads — same `lastActiveAt >= now - 30d` discipline as
// other sweep functions; we don't iterate the full users collection
// even on query failure.
//
// Implementation notes:
//   - "Prior week" is the person's own Mon..Sun (Monday-anchored per
//     RunWk2; it was Sun..Sat before that), matched against the
//     local-date strings saved runs carry in `date`.
//   - "Real saved run" mirrors the volume-eligibility predicate
//     from `onRunCreated`: not invalid, not save-anyway, distance
//     ≥50m, duration ≥30s. Q5 P25 ("real activity only" for
//     gamification) carried forward.
//   - Freeform users + recovery-phase users are skipped — neither
//     has a prescriptive weekly target to fall behind on.
//   - Pure decision function (`_decideFellBehindFlag`) so the
//     logic gets exhaustive coverage without Firestore.

/* Fell-behind week decision helpers — moved to lib/fellBehindWeek.js
   (audit batch 6, extraction 2a; pure, unit-testable without Firestore).
   Local `_` aliases keep every internal call site + the historical
   test-surface exports identical. */
const fellBehindWeek = lazyMod("./lib/fellBehindWeek");
const _priorWeekUtcRange = fellBehindWeek.priorWeekUtcRange;
const _fellBehindRatio = fellBehindWeek.fellBehindRatio;
const _decideFellBehindFlag = fellBehindWeek.decideFellBehindFlag;

// Volume-eligibility predicate lives in `./lib/runEligibility.js`
// (mirrors `src/lib/runStatsEligibility.ts`). Aliased locally to
// preserve the existing `_isVolumeEligibleRun` test-surface export.
const _isVolumeEligibleRun = isVolumeEligibleRun;

/** Per-user worker. Reads profile + programState + prior-week
 *  saved runs, runs the pure decision, applies the write when
 *  needed. Errors caught + logged per-user — one bad user doesn't
 *  break the sweep. */
async function _runWeeklyFellBehindCheckForUser(uid, range) {
  const ctx = await readUserProgramContext(uid);
  if (!ctx) {
    return { action: "noop" };
  }
  const { userRef, programRef, profile, programState } = ctx;

  // Bounded query — only the prior week, never the full subscription.
  let priorWeekRuns = [];
  try {
    priorWeekRuns = await boundedReads.readRunsDated(
      userRef,
      range.weekStart,
      range.weekEnd
    );
  } catch (err) {
    console.warn(
      `weeklyFellBehindCheck: runs query failed for ${uid}: ${err.message}`
    );
  }

  const decision = _decideFellBehindFlag(
    profile,
    programState,
    priorWeekRuns,
    range.weekKey
  );
  if (decision.action === "noop") {
    return decision;
  }

  // R1A: tombstone guard immediately before the write.
  if (
    !(await accountDeletionLocks.shouldSystemWriteProceed(
      db,
      uid,
      "weeklyFellBehindCheck"
    ))
  ) {
    return { action: "noop" };
  }

  if (decision.action === "clear") {
    // Use FieldValue.delete() to actually drop the field rather
    // than setting it to null (cleaner read shape on the client).
    await programRef.set(
      {
        pendingFellBehindPrompt: admin.firestore.FieldValue.delete(),
      },
      { merge: true }
    );
  } else {
    // "set"
    await programRef.set(decision.payload, { merge: true });
  }
  return decision;
}

// ── Scheduled: weekly fell-behind check (05:00 on each person's Monday) ──

exports.weeklyFellBehindCheck = functions
  .runWith(SCHEDULED_CAP)
  .pubsub.schedule("0 * * * 0,1")
  .timeZone("Etc/UTC")
  .onRun(() =>
    jobRuns.recordJobRun(db, "weeklyFellBehindCheck", async () => {
      let summary = null;
      try {
        console.log("weeklyFellBehindCheck: starting");
        const now = Date.now();
        let graded = 0;
        let setCount = 0;
        let clearCount = 0;
        summary = await sweepActiveUsers({
          name: "weeklyFellBehindCheck",
          cutoffDays: 30,
          perUser: async (uid, profile) => {
            const range = fellBehindWeek.weekDueForGrading(
              now,
              profile.timezone
            );
            if (!range) return;
            graded += 1;
            const decision = await _runWeeklyFellBehindCheckForUser(uid, range);
            if (decision.action === "set") setCount += 1;
            if (decision.action === "clear") clearCount += 1;
          },
        });
        console.log(
          `weeklyFellBehindCheck: done — graded=${graded}, ` +
            `set=${setCount}, clear=${clearCount}`
        );
        summary = { ...summary, graded };
      } catch (err) {
        console.error("weeklyFellBehindCheck: fatal error:", {
          message: err.message,
          stack: err.stack,
        });
        // Recorded as failed (lib/jobRuns.js), not as a success.
        throw err;
      }
      return summary;
    })
  );

exports._priorWeekUtcRange = _priorWeekUtcRange;
exports._isVolumeEligibleRun = _isVolumeEligibleRun;
exports._fellBehindRatio = _fellBehindRatio;
exports._decideFellBehindFlag = _decideFellBehindFlag;
exports._runWeeklyFellBehindCheckForUser = _runWeeklyFellBehindCheckForUser;

// ═══════════════════════════════════════════════════════════════
// GOALS-CORE-01 (slice 3) — Goal Space membership callables.
// Server-owned membership: the rules lock goalSpaces/{id} + members
// to `write: if false`, so these callables are the ONLY writers.
// Logic lives in lib/goalSpaceMembership (injected-firestore, unit-
// tested); this wiring adds auth, the deletion actor-lock, rate
// limits and HttpsError mapping. GsPb1 lock: invite-only, max 8,
// free at launch (no entitlement gate).
// ═══════════════════════════════════════════════════════════════
const goalSpaceMembership = lazyMod("./lib/goalSpaceMembership");
const circleHandOn = lazyMod("./lib/circleHandOn");
const { randomUUID: goalSpaceRandomId, randomInt } = require("crypto");

// Short, human-shareable invite code: 8 chars from an unambiguous
// alphabet (no 0/1/I/L/O/U) so "K7P4-9M2H" reads the same spoken, typed,
// or texted. 30^8 ≈ 6.5e11 combinations; codes are reserved with a
// collision-retry, and Circles cap at 8 members, so this is ample for a
// bearer invite token.
const GOAL_SPACE_CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTVWXYZ";
function goalSpaceInviteCode() {
  let out = "";
  for (let i = 0; i < 8; i++) {
    out += GOAL_SPACE_CODE_ALPHABET[randomInt(GOAL_SPACE_CODE_ALPHABET.length)];
  }
  return out;
}

/** The caller's public name and photo, never the request's
 *  (lib/goalSpaceMembership callerIdentity; memberDoc holds them to the
 *  rules every social copy keeps). */
function goalSpaceCallerProfile(uid) {
  return goalSpaceMembership.callerIdentity(admin.firestore(), uid);
}

function mapGoalSpaceError(err) {
  if (err instanceof goalSpaceMembership.GoalSpaceError) {
    return new functions.https.HttpsError(err.code, err.message);
  }
  functions.logger.error("goalSpace callable failed", err);
  return new functions.https.HttpsError("internal", "Something went wrong.");
}

/* `reachesOthers`: the action puts this person in front of the other
   members (starting or joining a Circle, a check-in, backing one), so a
   restricted account is refused it (S4e). Leaving and removing are not. */
async function goalSpaceCallableGate(
  context,
  action,
  limit,
  { reachesOthers = false } = {}
) {
  if (!context.auth) {
    throw new functions.https.HttpsError("unauthenticated", "Auth required.");
  }
  const uid = context.auth.uid;
  await accountDeletionLocks.assertCallableActorNotDeleting(
    admin.firestore(),
    uid
  );
  if (reachesOthers) {
    await restriction.assertNotRestricted(admin.firestore(), uid, functions);
  }
  const limited = await isRateLimited(uid, action, limit, 600_000);
  if (limited) {
    throw new functions.https.HttpsError(
      "resource-exhausted",
      "Too many requests. Try again in a few minutes."
    );
  }
  return uid;
}

exports.createGoalSpace = functions
  .runWith(DEFAULT_HTTP_CAP)
  .https.onCall(async (data, context) => {
    const uid = await goalSpaceCallableGate(context, "goalSpaceCreate", 5, {
      reachesOthers: true,
    });
    const profile = await goalSpaceCallerProfile(uid);
    try {
      return await goalSpaceMembership.createGoalSpace({
        firestore: admin.firestore(),
        uid,
        displayName: profile.displayName,
        photoURL: profile.photoURL,
        input: data || {},
        now: Date.now(),
        makeId: goalSpaceRandomId,
        makeCode: goalSpaceInviteCode,
      });
    } catch (err) {
      throw mapGoalSpaceError(err);
    }
  });

exports.joinGoalSpace = functions
  .runWith(DEFAULT_HTTP_CAP)
  .https.onCall(async (data, context) => {
    const uid = await goalSpaceCallableGate(context, "goalSpaceJoin", 10, {
      reachesOthers: true,
    });
    const profile = await goalSpaceCallerProfile(uid);
    try {
      await goalSpaceMembership.joinGoalSpace({
        firestore: admin.firestore(),
        uid,
        displayName: profile.displayName,
        photoURL: profile.photoURL,
        spaceId: data?.spaceId,
        inviteCode: data?.inviteCode,
        code: data?.code,
        now: Date.now(),
        makeId: goalSpaceRandomId,
      });
      return { ok: true };
    } catch (err) {
      throw mapGoalSpaceError(err);
    }
  });

/* The owner's new invite code: the old one stops working at once, and
   the new one works for seven days (lib/goalSpaceMembership). Handing
   out a way in reaches the people who use it, so a restricted owner is
   refused it as they are refused starting a Circle. */
exports.renewGoalSpaceInviteCode = functions
  .runWith(DEFAULT_HTTP_CAP)
  .https.onCall(async (data, context) => {
    const uid = await goalSpaceCallableGate(context, "goalSpaceRenewCode", 10, {
      reachesOthers: true,
    });
    try {
      return await goalSpaceMembership.renewGoalSpaceInviteCode({
        firestore: admin.firestore(),
        uid,
        spaceId: String(data?.spaceId || ""),
        now: Date.now(),
        makeCode: goalSpaceInviteCode,
      });
    } catch (err) {
      throw mapGoalSpaceError(err);
    }
  });

/* The owner renames their Circle (Run27 call 11), under the rule a new
   Circle's name meets: the word filter, with the display name's sentence
   (lib/goalSpaceMembership renameGoalSpace). Everyone in it reads the new
   name, so a restricted owner is refused it as they are refused starting
   one. */
exports.renameGoalSpace = functions
  .runWith(DEFAULT_HTTP_CAP)
  .https.onCall(async (data, context) => {
    const uid = await goalSpaceCallableGate(context, "goalSpaceRename", 10, {
      reachesOthers: true,
    });
    try {
      return await goalSpaceMembership.renameGoalSpace({
        firestore: admin.firestore(),
        uid,
        spaceId: String(data?.spaceId || ""),
        title: data?.title,
      });
    } catch (err) {
      throw mapGoalSpaceError(err);
    }
  });

/* Leaving a Circle. An owner leaving a live one hands it to the member
   who joined earliest and can take it on, who is told (lib/circleHandOn);
   with nobody to take it, it ends. Not refused to a restricted account:
   leaving stays open (S4e). */
exports.leaveGoalSpace = functions
  .runWith(DEFAULT_HTTP_CAP)
  .https.onCall(async (data, context) => {
    const uid = await goalSpaceCallableGate(context, "goalSpaceLeave", 10);
    const spaceId = String(data?.spaceId || "");
    try {
      await circleHandOn.leaveCircle({
        firestore: admin.firestore(),
        uid,
        spaceId,
        serverTimestamp: admin.firestore.FieldValue.serverTimestamp,
        logger: functions.logger,
      });
    } catch (err) {
      throw mapGoalSpaceError(err);
    }
    await sweepMeetupsAfterLeaving(spaceId, uid);
    return { ok: true };
  });

exports.removeGoalSpaceMember = functions
  .runWith(DEFAULT_HTTP_CAP)
  .https.onCall(async (data, context) => {
    const uid = await goalSpaceCallableGate(context, "goalSpaceRemove", 10);
    const spaceId = String(data?.spaceId || "");
    try {
      await goalSpaceMembership.removeGoalSpaceMember({
        firestore: admin.firestore(),
        uid,
        spaceId,
        memberUid: data?.memberUid,
        now: Date.now(),
        makeCode: goalSpaceInviteCode,
      });
    } catch (err) {
      throw mapGoalSpaceError(err);
    }
    await sweepMeetupsAfterLeaving(spaceId, String(data?.memberUid || ""));
    return { ok: true };
  });

// ── SOCIAL-FOCUS-01 — server-owned weekly check-in + focus backing.
// The rules drop 'weekly_check_in' from the client-creatable event
// kinds: these callables are the ONLY check-in writers, which is what
// makes the deterministic ${uid}_${weekKey} event ID (one check-in
// per member per week; focus changes update in place) enforceable.
const goalSpaceCheckIn = lazyMod("./lib/goalSpaceCheckIn");

exports.goalSpaceWeeklyCheckIn = functions
  .runWith(DEFAULT_HTTP_CAP)
  .https.onCall(async (data, context) => {
    const uid = await goalSpaceCallableGate(context, "goalSpaceCheckIn", 10, {
      reachesOthers: true,
    });
    try {
      return await goalSpaceCheckIn.weeklyCheckIn({
        firestore: admin.firestore(),
        uid,
        spaceId: String(data?.spaceId || ""),
        weekKey: data?.weekKey,
        weeklyFocus: data?.weeklyFocus,
        now: Date.now(),
      });
    } catch (err) {
      throw mapGoalSpaceError(err);
    }
  });

exports.backGoalSpaceCheckIn = functions
  .runWith(DEFAULT_HTTP_CAP)
  .https.onCall(async (data, context) => {
    const uid = await goalSpaceCallableGate(context, "goalSpaceBack", 20, {
      reachesOthers: true,
    });
    try {
      const result = await goalSpaceCheckIn.backWeeklyCheckIn({
        firestore: admin.firestore(),
        uid,
        spaceId: String(data?.spaceId || ""),
        eventId: String(data?.eventId || ""),
      });
      if (!result.alreadyBacked) {
        // Generic AND anonymous by design: the copy never carries the
        // focus, and `anonymous` keeps the backer's uid out of the
        // stored doc (the recipient can read their own notification
        // docs — UI-only anonymity would not be anonymity). No push.
        // A notification failure is non-fatal — the back is recorded,
        // and a retry would be alreadyBacked (no duplicate notify).
        try {
          await socialFanout.createNotification({
            firestore: admin.firestore(),
            fromUid: uid,
            toUid: result.authorUid,
            anonymous: true,
            data: {
              type: "circle_focus_backed",
              message: "A Circle member cheered you on",
            },
            serverTimestamp: admin.firestore.FieldValue.serverTimestamp,
          });
        } catch (notifErr) {
          functions.logger.warn("backGoalSpaceCheckIn.notification_failed", {
            message: notifErr && notifErr.message,
          });
        }
      }
      return { ok: true, alreadyBacked: result.alreadyBacked };
    } catch (err) {
      throw mapGoalSpaceError(err);
    }
  });

// ── CIRCLE-TARGET-LIFECYCLE / CONTINUATION — owner resolves a Circle
// whose targetDate has passed (client detects "reached" from the date
// it already loads). continue = new future targetDate; wrap =
// active:false + endedAt. Space doc is server-only-writable, so this
// callable is the only lifecycle-transition path.
const goalSpaceLifecycle = lazyMod("./lib/goalSpaceLifecycle");

exports.resolveGoalSpaceTarget = functions
  .runWith(DEFAULT_HTTP_CAP)
  .https.onCall(async (data, context) => {
    const uid = await goalSpaceCallableGate(
      context,
      "goalSpaceResolveTarget",
      10
    );
    try {
      const spaceId = String(data?.spaceId || "");
      const result = await goalSpaceLifecycle.resolveTarget({
        firestore: admin.firestore(),
        uid,
        spaceId,
        action: data?.action,
        newTargetDate: data?.newTargetDate,
        now: Date.now(),
      });
      // A wrapped Circle has ended, and its meet-ups go with it (Run26
      // call 4). Best effort: the wrap stands either way, and the app
      // shows no meet-ups on an ended Circle.
      if (result.action === "wrap") {
        try {
          await circleMeetups.deleteCircleMeetups({
            firestore: admin.firestore(),
            spaceId,
          });
        } catch (sweepErr) {
          functions.logger.warn("resolveGoalSpaceTarget.meetups_sweep_failed", {
            spaceId,
            message: sweepErr && sweepErr.message,
          });
        }
      }
      return result;
    } catch (err) {
      throw mapGoalSpaceError(err);
    }
  });

// ── Run26 call 4 — meet-ups in a Circle: a member plans a run or a lift
// with a time and a place, and the others say whether they are in. The
// rules refuse every client write to goalSpaces/{id}/meetups, so this one
// callable is the writer (lib/circleMeetups). Planning and saying you're
// in reach the other members, so a restricted account is refused them;
// saying you can't make it and calling one off stay open (S4e).
const circleMeetups = lazyMod("./lib/circleMeetups");

/** The member's copy of their name, as the Circle event fan-out reads it. */
async function circleMemberName(spaceId, uid) {
  const snap = await db.doc(`goalSpaces/${spaceId}/members/${uid}`).get();
  return (
    (snap.exists && identityResync.carriedName(snap.data().displayName)) ||
    "A Circle member"
  );
}

/** Tell members about a meet-up. A failed notice is logged: the plan or
 *  the call-off it is about has happened either way. */
async function notifyCircleMeetup({
  spaceId,
  meetupId,
  fromUid,
  recipients,
  type,
  verb,
  sport,
}) {
  if (recipients.length === 0) return;
  try {
    const fromName = await circleMemberName(spaceId, fromUid);
    const what = sport === "lift" ? "a group lift" : "a group run";
    await Promise.all(
      recipients.map((toUid) =>
        socialFanout.createNotification({
          firestore: admin.firestore(),
          fromUid,
          toUid,
          data: { type, fromName, message: `${fromName} ${verb} ${what}` },
          serverTimestamp: admin.firestore.FieldValue.serverTimestamp,
          notificationId: `${type}_${spaceId}_${meetupId}`,
        })
      )
    );
  } catch (err) {
    functions.logger.warn("circleMeetup.notification_failed", {
      spaceId,
      meetupId,
      type,
      message: err && err.message,
    });
  }
}

/** After someone leaves or is removed: their part in the Circle's
 *  meet-ups goes, and all of them if the Circle ended. Best effort, as the
 *  leaving stands; the app shows only current members' meet-ups and names. */
async function sweepMeetupsAfterLeaving(spaceId, uid) {
  if (!spaceId || !uid) return;
  try {
    await circleMeetups.afterMemberLeft({
      firestore: admin.firestore(),
      spaceId,
      uid,
    });
  } catch (err) {
    functions.logger.warn("goalSpace.meetups_sweep_failed", {
      spaceId,
      message: err && err.message,
    });
  }
}

exports.circleMeetup = functions
  .runWith(DEFAULT_HTTP_CAP)
  .https.onCall(async (data, context) => {
    const action = data?.action;
    if (!circleMeetups.MEETUP_ACTIONS.includes(action)) {
      throw new functions.https.HttpsError(
        "invalid-argument",
        "Unknown action."
      );
    }
    const uid = await goalSpaceCallableGate(context, "circleMeetup", 30, {
      reachesOthers: action === "plan" || action === "going",
    });
    const spaceId = String(data?.spaceId || "");
    const firestore = admin.firestore();
    const now = Date.now();
    try {
      if (action === "plan") {
        const { meetupId, recipients, sport } = await circleMeetups.planMeetup({
          firestore,
          uid,
          spaceId,
          input: data?.meetup,
          now,
          makeId: goalSpaceRandomId,
          containsProfanity: (text) => profanityFilter.containsProfanity(text),
        });
        await notifyCircleMeetup({
          spaceId,
          meetupId,
          fromUid: uid,
          recipients,
          type: "circle_meetup",
          verb: "planned",
          sport,
        });
        return { ok: true, meetupId };
      }
      const meetupId = String(data?.meetupId || "");
      if (action === "cancel") {
        const { notify, sport } = await circleMeetups.cancelMeetup({
          firestore,
          uid,
          spaceId,
          meetupId,
          now,
        });
        await notifyCircleMeetup({
          spaceId,
          meetupId,
          fromUid: uid,
          recipients: notify,
          type: "circle_meetup_cancelled",
          verb: "called off",
          sport,
        });
        return { ok: true };
      }
      const { going } = await circleMeetups.setMeetupGoing({
        firestore,
        uid,
        spaceId,
        meetupId,
        going: action === "going",
        now,
      });
      return { ok: true, going };
    } catch (err) {
      throw mapGoalSpaceError(err);
    }
  });

// ── Run27 call 10 — a meet-up's reminder and its weekly repeat. Each hour:
// a weekly meet-up that is over plans its next (the same time of day in the
// organiser's zone a week on), and everyone in a meet-up that starts in
// about 24 hours gets one notice, under the Circles switch, which
// onNotificationItemWritten pushes (lib/socialPush.js). The work and its
// once-only markers are lib/circleMeetups.js's (sweepMeetups); the two
// collection-group indexes it reads are in firestore.indexes.json. At half
// past, clear of the jobs on the hour.
exports.hourlyMeetupSweep = functions
  .runWith(SCHEDULED_CAP)
  .pubsub.schedule("30 * * * *")
  .timeZone("Etc/UTC")
  .onRun(() =>
    jobRuns.recordJobRun(db, "hourlyMeetupSweep", async () => {
      const summary = await circleMeetups.sweepMeetups({
        firestore: db,
        now: Date.now(),
        notify: circleMeetups.meetupReminderNotifier({
          firestore: db,
          createNotification: socialFanout.createNotification,
          serverTimestamp: admin.firestore.FieldValue.serverTimestamp,
        }),
        makeId: goalSpaceRandomId,
        deleteField: () => admin.firestore.FieldValue.delete(),
        isRestricted: (uid) => restriction.isRestricted(db, uid),
        containsProfanity: (text) => profanityFilter.containsProfanity(text),
      });
      functions.logger.info("hourlyMeetupSweep.done", summary);
      return summary;
    })
  );

// ── CIRCLE-ACTIVITY-NOTIFICATIONS — fan an in-app notification to the
// other Circle members when a co-member publishes a high-signal event.
// Only these four kinds notify: session_completed is too frequent (and
// already shows in the timeline), and weekly_check_in has its own
// SOCIAL-FOCUS-01 backing loop. NAMED (unlike circle_focus_backed): a
// co-member can already see the author + event in the shared timeline,
// so naming the actor is consistent, not a leak. No push (matches the
// SOCIAL-FOCUS-01 lock). Deterministic notification id per recipient
// (`${spaceId}_${eventId}`) makes the at-least-once trigger idempotent.
/** How many events one member may add to one Circle in an hour. */
const CIRCLE_EVENTS_PER_HOUR = 20;

const CIRCLE_EVENT_NOTIFICATION_TYPES = {
  milestone: "circle_milestone",
  needs_support: "circle_needs_support",
  joined: "circle_joined",
  routine_shared: "circle_routine_shared",
};

exports.onGoalSpaceEventCreated = functions
  .runWith({ ...TRIGGER_CAP, failurePolicy: true })
  .firestore.document("goalSpaces/{spaceId}/events/{eventId}")
  .onCreate(async (snap, context) => {
    const { spaceId, eventId } = context.params;
    // Retried: each member's notification has a fixed id, so a retry
    // rewrites the ones that landed and adds the ones that did not.
    if (pastRetryWindow(context)) return null;
    const event = snap.data() || {};
    // A member writes an event's note straight to Firestore, where the
    // rules can bound its length but cannot read it. One the word filter
    // refuses comes out before anyone is told of it, as a feed comment
    // does (onCommentCreated); the app refuses it first.
    if (profanityFilter.containsProfanity(event.text)) {
      await snap.ref.delete();
      functions.logger.info("onGoalSpaceEventCreated.removed_objectionable", {
        spaceId,
        eventId,
      });
      return null;
    }
    const authorUid = event.uid;
    if (!authorUid) return null;

    // R1A — if the author is mid-deletion, skip the fan-out. Do NOT
    // delete the event (unlike onActivityCreated): it's a legitimate
    // member-created timeline entry, and the deletion sweep
    // (cleanupGoalSpacesForUser) removes their events separately.
    const proceed = await accountDeletionLocks.shouldSystemWriteProceed(
      db,
      authorUid,
      "onGoalSpaceEventCreated"
    );
    if (!proceed) return null;

    // A member writes events straight to Firestore, as fast as a client can
    // send them, and each notifying one reaches every co-member (survey
    // item 20). Past twenty an hour in one Circle, far past a real day's
    // sessions and milestones, an event comes out before anyone is told of
    // it. The weekly check-in is the callable's, one per week, so it is not
    // counted. Acceptance is marked on the source in the SAME quota
    // transaction: an at-least-once redelivery must never count again and
    // delete an event that was already accepted. A failed count throws for
    // retry before any delete/notification, keeping what the member wrote.
    if (
      event.kind !== "weekly_check_in" &&
      (await rateLimiter.isRateLimited(
        db,
        authorUid,
        `circleEvent_${spaceId}`,
        CIRCLE_EVENTS_PER_HOUR,
        3_600_000,
        { receiptRef: snap.ref }
      ))
    ) {
      functions.logger.info("onGoalSpaceEventCreated.over_rate", {
        spaceId,
        eventId,
      });
      return null;
    }

    const notifType = CIRCLE_EVENT_NOTIFICATION_TYPES[event.kind];
    if (!notifType) return null; // non-notifying kind

    try {
      const [membersSnap, authorSnap] = await Promise.all([
        db.collection(`goalSpaces/${spaceId}/members`).get(),
        db.doc(`goalSpaces/${spaceId}/members/${authorUid}`).get(),
      ]);
      // The member's copy of their name, held again to the rules it is
      // written under (lib/goalSpaceMembership memberDoc), so a refused or
      // overlong copy never reaches another member's tray.
      const authorName =
        (authorSnap.exists &&
          identityResync.carriedName(authorSnap.data().displayName)) ||
        "A Circle member";
      // Member doc ids ARE member uids. Fan out to everyone but the
      // author (createNotification also no-ops any self-notify).
      const recipients = membersSnap.docs
        .map((d) => d.id)
        .filter((memberUid) => memberUid !== authorUid);
      await Promise.all(
        recipients.map((memberUid) =>
          socialFanout.createNotification({
            firestore: admin.firestore(),
            fromUid: authorUid,
            toUid: memberUid,
            data: { type: notifType, fromName: authorName },
            serverTimestamp: admin.firestore.FieldValue.serverTimestamp,
            notificationId: `${spaceId}_${eventId}`,
            sourceEvent: socialFanout.notificationSourceEvent(snap, context),
          })
        )
      );
    } catch (err) {
      functions.logger.warn("onGoalSpaceEventCreated.fanout_failed", {
        spaceId,
        eventId,
        message: err && err.message,
      });
      throw err;
    }
    return null;
  });

/**
 * The follow notices: "X started following you", "X asked to follow you"
 * and "X accepted your follow request". Each fires on a doc a client
 * writes (socialApi), so these triggers are the only place the server sees
 * a follow, a request or an answer. Each id is fixed per person, so the
 * same person following, asking or accepting again refreshes one row
 * instead of adding another, and its source receipt makes a retry of the
 * same event keep the delivery time the recipient has already seen.
 * createNotification holds the block check and each recipient's switch,
 * and skips an account that is being deleted.
 */
/** A follow request, or a direct follow, made again within a day of the
 *  last one the person was told about tells them nothing new
 *  (createNotification's `quietForMs`): no second push, and the row is not
 *  made unread again. A request can be cancelled and made again, and a
 *  follow undone and made again, as often as a client can write; each
 *  request was pushed until the person blocked. Tropos heuristic: a day,
 *  the same window as the props bundle's once a day. */
const FOLLOW_NOTICE_QUIET_MS = 24 * 60 * 60 * 1000;

/** How many people one account can tell in a day that it followed them or
 *  asked to. Past this the follow or the request still stands, and a
 *  request still waits in the other person's list; only the notice and its
 *  push are not sent. A yes to a request and a join from an invite are
 *  each an answer to that person, so neither is counted. Tropos heuristic:
 *  someone new following everyone they know in one evening stays under it. */
const FOLLOW_NOTICES_PER_DAY = 30;

async function sendFollowNotice({
  toUid,
  fromUid,
  type,
  verb,
  logKey,
  sourceEvent,
  fromInvite = false,
}) {
  try {
    const profileSnap = await db.doc(`users/${fromUid}/public/profile`).get();
    const fromName =
      identityResync.carriedName(
        profileSnap.exists ? profileSnap.data().displayName : null
      ) || "Someone";
    const unasked =
      (type === "follow_request" || type === "follow") && !fromInvite;
    const { limited } = await socialFanout.createNotification({
      firestore: admin.firestore(),
      fromUid,
      toUid,
      data: {
        type,
        fromName,
        message: `${fromName} ${verb}`,
        ...(fromInvite ? { fromInvite: true } : {}),
      },
      serverTimestamp: admin.firestore.FieldValue.serverTimestamp,
      notificationId: `${type}_${fromUid}`,
      sourceEvent,
      // A request made by joining from an invite is told whatever came
      // before it: it is the one notice of the join, and its words differ.
      // A direct follow too: unfollowing and following again made the
      // row unread each time (it is not pushed, and is off by default).
      ...(unasked
        ? {
            quietForMs: FOLLOW_NOTICE_QUIET_MS,
            isOverAllowance: () =>
              isRateLimited(
                fromUid,
                "followNotice",
                FOLLOW_NOTICES_PER_DAY,
                FOLLOW_NOTICE_QUIET_MS,
                // A notice past the allowance is never sent again, so only a
                // real count drops one: a failed read retries the trigger.
                { throwOnError: true }
              ),
          }
        : {}),
    });
    if (limited) {
      functions.logger.info(`${logKey}.notification_over_allowance`, {
        fromUid,
      });
    }
  } catch (err) {
    functions.logger.warn(`${logKey}.notification_failed`, {
      uid: toUid,
      fromUid,
      message: err && err.message,
    });
    throw err;
  }
}

/**
 * onFollowerCreated — "X started following you", for the people who turn
 * New followers on in Settings → Notifications (S3: off by default, so
 * createNotification skips everyone else before writing anything).
 *
 * A follow the person accepted from a request (`fromRequest` on the edge,
 * written by acceptFollowRequest) tells them nothing, since they have just
 * said yes. It tells the person who asked instead: "X accepted your follow
 * request", under the Follow requests switch. Only the person asked can
 * write an edge carrying `fromRequest` (firestore.rules), so the notice
 * cannot be forged by the asker.
 *
 * A follow made from an invite (`fromInvite`, written only by redeemInvite
 * with the Admin SDK; the rules refuse it from a client) tells neither
 * person: redeemInvite tells the inviter "X joined from your invite".
 *
 * Every way the new follower's Following gets the person's recent shared
 * sessions (Soc15, lib/followBackfill), so a follow shows something today.
 */
exports.onFollowerCreated = functions
  .runWith({ ...TRIGGER_CAP, failurePolicy: true })
  .firestore.document("followers/{uid}/users/{followerUid}")
  .onCreate(async (snap, context) => {
    const { uid, followerUid } = context.params;
    if (!uid || !followerUid || uid === followerUid) return null;
    // Retried: the notification's id is fixed per follower (above), and
    // the backfill's rows are keyed by activity and skip ones that exist.
    if (pastRetryWindow(context)) return null;
    const edge = snap.data() || {};
    if (edge.fromInvite === true) {
      // Made by redeemInvite, both ways at once: the person who joined has
      // just been told, and the inviter gets "joined from your invite"
      // from the callable, so neither is told about a follow as well.
    } else if (edge.fromRequest === true) {
      await sendFollowNotice({
        toUid: followerUid,
        fromUid: uid,
        type: "follow_accepted",
        verb: "accepted your follow request",
        logKey: "onFollowerCreated",
        sourceEvent: socialFanout.notificationSourceEvent(snap, context),
      });
    } else {
      await sendFollowNotice({
        toUid: uid,
        fromUid: followerUid,
        type: "follow",
        verb: "started following you",
        logKey: "onFollowerCreated",
        sourceEvent: socialFanout.notificationSourceEvent(snap, context),
      });
    }
    // Soc15: the new follower's Following shows this person's recent
    // sessions at once, not only the next one (lib/followBackfill).
    const { written } = await followBackfill.backfillFollowedPosts({
      firestore: db,
      followerUid,
      authorUid: uid,
    });
    if (written > 0) {
      functions.logger.info("onFollowerCreated.backfill", { written });
    }
    return null;
  });

/**
 * onFollowRequestCreated — "X asked to follow you" (Polish2 call 4). An
 * account approves each follower unless it turns that off, so following it
 * writes a request (`followRequests/{uid}/users/{requesterUid}`) instead.
 * Follow requests are on by default in Settings → Notifications: a request
 * nobody hears about just waits.
 */
exports.onFollowRequestCreated = functions
  .runWith({ ...TRIGGER_CAP, failurePolicy: true })
  .firestore.document("followRequests/{uid}/users/{requesterUid}")
  .onCreate(async (snap, context) => {
    const { uid, requesterUid } = context.params;
    if (!uid || !requesterUid || uid === requesterUid) return null;
    // Retried: the notification's id is fixed per asker (above).
    if (pastRetryWindow(context)) return null;
    // A request made by joining from this person's invite (redeemInvite,
    // when they approve followers) says so: it is the one notice of the
    // join, and Accept on it makes the follow both ways.
    const fromInvite = (snap.data() || {}).fromInvite === true;
    await sendFollowNotice({
      toUid: uid,
      fromUid: requesterUid,
      type: "follow_request",
      verb: fromInvite
        ? "joined from your invite and asked to follow you"
        : "asked to follow you",
      fromInvite,
      logKey: "onFollowRequestCreated",
      sourceEvent: socialFanout.notificationSourceEvent(snap, context),
    });
    return null;
  });

/**
 * onBlockWritten — keeps `blockedBy/{blocked}/users/{blocker}` matching
 * `blocks/{blocker}/users/{blocked}` (Polish3 call 1), so the app of the
 * person blocked can leave the blocker out of everything it shows them.
 * Only the person blocking can read their block; this row is the copy the
 * other person's app reads (lib/blockMirror.js).
 *
 * On every write, and each delivery sets the row to what the block is now,
 * read in the transaction that writes it, so a retry or a delivery out of
 * order changes nothing that is already right.
 *
 * A block of someone who joined from the blocker's invite also renews the
 * blocker's code (lib/inviteCodes.js renewInviteCodeAfterBlock), so the
 * person blocked cannot make a new account and join from it again. Read
 * against the block and the code's age, so a retry renews nothing twice.
 */
exports.onBlockWritten = functions
  .runWith({ ...TRIGGER_CAP, failurePolicy: true })
  .firestore.document("blocks/{blockerUid}/users/{blockedUid}")
  .onWrite(async (_change, context) => {
    if (pastRetryWindow(context)) return null;
    const { blockerUid, blockedUid } = context.params;
    const result = await blockMirror.reconcileBlockMirror({
      firestore: admin.firestore(),
      blockerUid,
      blockedUid,
    });
    functions.logger.info("onBlockWritten.reconciled", { result });
    const invite = await inviteCodes.renewInviteCodeAfterBlock({
      firestore: admin.firestore(),
      blockerUid,
      blockedUid,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    if (invite.renewed)
      functions.logger.info("onBlockWritten.inviteCodeRenewed", {
        blockerUid,
      });
    return null;
  });

/**
 * onFollowerEdgeWritten and onFollowingEdgeWritten keep
 * `followCounts/{uid}` (lib/followCounts.js): how many people follow an
 * account and how many it follows, so a profile reads two numbers and
 * nobody's lists.
 *
 * Each recounts one list for the account that owns it, and only when an
 * edge was made or removed. A retry counts the same edges and stores the
 * same number, and an account being deleted is left alone.
 */
exports.onFollowerEdgeWritten = functions
  .runWith({ ...TRIGGER_CAP, failurePolicy: true })
  .firestore.document("followers/{uid}/users/{followerUid}")
  .onWrite(async (change, context) => {
    if (pastRetryWindow(context)) return null;
    if (!followCounts.edgeMovesCount(change.before.exists, change.after.exists))
      return null;
    await followCounts.recountFollowSide(db, context.params.uid, "followers");
    return null;
  });

exports.onFollowingEdgeWritten = functions
  .runWith({ ...TRIGGER_CAP, failurePolicy: true })
  .firestore.document("following/{uid}/users/{targetUid}")
  .onWrite(async (change, context) => {
    if (pastRetryWindow(context)) return null;
    if (!followCounts.edgeMovesCount(change.before.exists, change.after.exists))
      return null;
    const { uid, targetUid } = context.params;
    await followCounts.recountFollowSide(db, uid, "following");
    // No longer following them: their sessions leave the feed too.
    if (!change.after.exists)
      await unfollowedPosts.removeUnfollowedPosts({
        firestore: db,
        followerUid: uid,
        authorUid: targetUid,
      });
    return null;
  });

/**
 * setLeagueSharing — the person's answer to weekly leagues (Soc15 call 3):
 * join or leave. Joining stores the answer and a Bronze membership; the
 * person is placed in a group on the next Monday's turn. Leaving stores the
 * answer, deletes their standing and takes them out of their group at once
 * (lib/leagues.js). The answer is server-written, so the membership and
 * the answer cannot disagree.
 *
 * A restricted account cannot join (it reaches no one, S4e) but can always
 * leave.
 */
exports.setLeagueSharing = functions
  .runWith(DEFAULT_HTTP_CAP)
  .https.onCall(async (data, context) => {
    if (!context.auth) {
      throw new functions.https.HttpsError("unauthenticated", "Sign in first.");
    }
    const uid = context.auth.uid;
    const join = data && data.join;
    if (typeof join !== "boolean") {
      throw new functions.https.HttpsError(
        "invalid-argument",
        "join must be true or false."
      );
    }
    await accountDeletionLocks.assertCallableActorNotDeleting(
      admin.firestore(),
      uid
    );
    if (join) await restriction.assertNotRestricted(db, uid, functions);
    const limited = await isRateLimited(uid, "leagueSharing", 10, 60_000);
    if (limited) {
      throw new functions.https.HttpsError(
        "resource-exhausted",
        "Too many attempts. Try again in a minute."
      );
    }
    const { joined } = await leagues.setLeagueSharing(db, uid, join);
    return { join, joined };
  });

/**
 * weeklyLeagueTurn — the leagues' week (Soc15 call 3), Monday 12:15 UTC:
 * after every timezone's Sunday has ended (the last, UTC-12, ends at 12:00
 * UTC). It settles last week's groups (each member's result, new tier and
 * one notification), forms this week's from the people who opted in and
 * trained in the last 14 days, and writes the figure the locked card reads.
 * Keyed by this week's Monday in leagueWeeks/{weekKey}, so a second run
 * does nothing twice (lib/leagues.js runLeagueTurn). It runs again at
 * quarter past each hour until the end of Monday UTC: a scheduled function
 * is not retried, and a run cut off part way (a timeout, one failed write)
 * would otherwise leave the week with no groups. Once the week is finished
 * a run reads its marker and stops.
 */
exports.weeklyLeagueTurn = functions
  .runWith(SCHEDULED_CAP)
  .pubsub.schedule("15 12-23 * * 1")
  .timeZone("Etc/UTC")
  .onRun(() =>
    jobRuns.recordJobRun(db, "weeklyLeagueTurn", async () => {
      const summary = await leagues.runLeagueTurn(db, {
        isHidden: discoveryHidden.isDiscoveryHidden,
        notify: (uid, result) =>
          socialFanout.createNotification({
            firestore: db,
            fromUid: leagues.LEAGUE_SENDER,
            toUid: uid,
            anonymous: true,
            notificationId: `league-${result.weekKey}`,
            keepExisting: true,
            data: {
              type: "league_result",
              message: leagueRules.resultMessage(result),
            },
            serverTimestamp: admin.firestore.FieldValue.serverTimestamp,
          }),
      });
      functions.logger.info("weeklyLeagueTurn.done", summary);
      return summary;
    })
  );

/**
 * removeFollower — Remove follower on your own followers list (Mob2 call
 * 7): deletes both edges of one follow of the caller (lib/followRemoval).
 * Not refused to a restricted account, which may always narrow who
 * reaches it, as unfollowing and blocking may.
 */
exports.removeFollower = functions
  .runWith(DEFAULT_HTTP_CAP)
  .https.onCall(async (data, context) => {
    if (!context.auth) {
      throw new functions.https.HttpsError("unauthenticated", "Sign in first.");
    }
    const uid = context.auth.uid;
    const followerUid = data && data.followerUid;
    if (!isDocumentId(followerUid) || followerUid === uid) {
      throw new functions.https.HttpsError(
        "invalid-argument",
        "followerUid must be another account's id."
      );
    }
    await accountDeletionLocks.assertCallableActorNotDeleting(
      admin.firestore(),
      uid
    );
    const limited = await isRateLimited(uid, "removeFollower", 30, 60_000);
    if (limited) {
      throw new functions.https.HttpsError(
        "resource-exhausted",
        "Too many attempts. Try again in a minute."
      );
    }
    const removed = await followRemoval.removeFollower(db, uid, followerUid);
    return { removed };
  });

// ═══════════════════════════════════════════════════════════════
// Invites that carry who sent them (Soc15 calls 4 and 5). Each person's
// code, the signed-out lookup of whose it is, and its use by a new account,
// which the inviter follows at once, and which follows the inviter at once
// or asks to, by the inviter's Approve followers (lib/inviteCodes.js,
// Soc15 call 4 and its STATUS line). The rules refuse every
// client read and write of `inviteCodes`, and no client writes an edge
// carrying `fromInvite`: these callables are the only writers.
// ═══════════════════════════════════════════════════════════════
const inviteCodes = lazyMod("./lib/inviteCodes");

/** A refusal from lib/inviteCodes as the callable's error, its reason in
 *  `details.reason` for the app to word (src/lib/invites.ts). */
function mapInviteError(err) {
  if (err instanceof inviteCodes.InviteError) {
    return new functions.https.HttpsError(err.code, err.reason, {
      reason: err.reason,
    });
  }
  if (err && err.code === "account-restricted") {
    return restriction.restrictedError(functions);
  }
  functions.logger.error("invite callable failed", {
    message: err && err.message,
  });
  return new functions.https.HttpsError("internal", "Something went wrong.");
}

/**
 * getInviteCode — the caller's own invite code, made the first time they
 * ask and the same one after. A restricted account gets none: an invite
 * reaches the people who use it (S4e).
 */
exports.getInviteCode = functions
  .runWith(DEFAULT_HTTP_CAP)
  .https.onCall(async (data, context) => {
    if (!context.auth) {
      throw new functions.https.HttpsError("unauthenticated", "Sign in first.");
    }
    const uid = context.auth.uid;
    await accountDeletionLocks.assertCallableActorNotDeleting(
      admin.firestore(),
      uid
    );
    await restriction.assertNotRestricted(admin.firestore(), uid, functions);
    if (await isRateLimited(uid, "inviteCode", 10, 600_000)) {
      throw new functions.https.HttpsError(
        "resource-exhausted",
        "Too many requests. Try again in a few minutes."
      );
    }
    try {
      const { code } = await inviteCodes.getOrCreateInviteCode({
        firestore: admin.firestore(),
        uid,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      return { code };
    } catch (err) {
      throw mapInviteError(err);
    }
  });

/**
 * renewInviteCode — the caller's new invite code (Soc15):
 * the old one stops working at once, as a Circle owner's New code does. A
 * restricted account gets none, as with getInviteCode: a code reaches the
 * people who use it. Five a day: a code is renewed when it went somewhere
 * it should not have, not to reset its daily cap.
 */
exports.renewInviteCode = functions
  .runWith(DEFAULT_HTTP_CAP)
  .https.onCall(async (data, context) => {
    if (!context.auth) {
      throw new functions.https.HttpsError("unauthenticated", "Sign in first.");
    }
    const uid = context.auth.uid;
    await accountDeletionLocks.assertCallableActorNotDeleting(
      admin.firestore(),
      uid
    );
    await restriction.assertNotRestricted(admin.firestore(), uid, functions);
    if (await isRateLimited(uid, "inviteCodeRenew", 5, 86_400_000)) {
      throw new functions.https.HttpsError(
        "resource-exhausted",
        "You've made a few new codes today. Try again tomorrow."
      );
    }
    try {
      const { code } = await inviteCodes.renewInviteCode({
        firestore: admin.firestore(),
        uid,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      return { code };
    } catch (err) {
      throw mapInviteError(err);
    }
  });

/**
 * lookupInvite — whose code this is, for the signed-out welcome screen:
 * `{ inviter: { firstName } }`, or `{ inviter: null }` for a code that is
 * unknown, malformed, belongs to a restricted or deleting account, or when
 * the caller has asked too often. UNAUTHENTICATED by design (the person has
 * no account yet), so it answers with the first word of a public name and
 * nothing else, and every miss looks the same.
 *
 * Limited per caller address (a hash of it, as the password reset keys on
 * a hash of the address typed) and across the project per day, so the
 * 6.6e11 codes cannot be walked for names. App Check is not enforced on
 * any callable yet; this one joins the per-callable rollout in
 * docs/app-check-rollout.md.
 */
exports.lookupInvite = functions
  .runWith(DEFAULT_HTTP_CAP)
  .https.onCall(async (data, context) => {
    const code = inviteCodes.normaliseInviteCode(data && data.code);
    if (!code) return { inviter: null };
    const key = inviteCodes.lookupKey(
      context.rawRequest && context.rawRequest.ip
    );
    if (
      (await isRateLimited(key, "inviteLookup", 20, 3_600_000)) ||
      (await isRateLimited(key, "inviteLookupDay", 60, 86_400_000)) ||
      (await isRateLimited(
        "invitelookup_all",
        "inviteLookupAll",
        inviteCodes.LOOKUPS_PER_DAY,
        86_400_000
      ))
    ) {
      return { inviter: null };
    }
    try {
      return {
        inviter: await inviteCodes.lookupInviter({
          firestore: admin.firestore(),
          code,
        }),
      };
    } catch (err) {
      functions.logger.warn("lookupInvite.failed", {
        message: err && err.message,
      });
      return { inviter: null };
    }
  });

/**
 * redeemInvite — a new account uses someone's invite code: the two follow
 * each other at once, whatever either's approveFollowers says, and the
 * inviter is told (Soc15 call 4). The checks and the writes are one
 * transaction in lib/inviteCodes.js; the account's age comes from Auth.
 * Returns `{ inviterName, alreadyJoined }` for the app's one line.
 */
exports.redeemInvite = functions
  .runWith(DEFAULT_HTTP_CAP)
  .https.onCall(async (data, context) => {
    if (!context.auth) {
      throw new functions.https.HttpsError("unauthenticated", "Sign in first.");
    }
    const uid = context.auth.uid;
    // Setup uses a code after its other saves: for the account it set up
    // alone, since using one makes two people follow each other.
    data = requestForAccount(data, uid, functions.https.HttpsError);
    await accountDeletionLocks.assertCallableActorNotDeleting(
      admin.firestore(),
      uid
    );
    await restriction.assertNotRestricted(admin.firestore(), uid, functions);
    // A few tries at a time and a day's worth in all: a typo is retried,
    // a walk through the codes is not.
    if (
      (await isRateLimited(uid, "inviteRedeem", 5, 600_000)) ||
      (await isRateLimited(uid, "inviteRedeemDay", 20, 86_400_000))
    ) {
      throw new functions.https.HttpsError(
        "resource-exhausted",
        "Too many tries. Wait a few minutes, then try again."
      );
    }
    const account = await admin.auth().getUser(uid);
    const createdAtMs = Date.parse(
      (account.metadata && account.metadata.creationTime) || ""
    );
    let result;
    try {
      result = await inviteCodes.redeemInvite({
        firestore: admin.firestore(),
        uid,
        code: data && data.code,
        nowMs: Date.now(),
        accountCreatedAtMs: createdAtMs,
        serverTimestamp: admin.firestore.FieldValue.serverTimestamp(),
      });
    } catch (err) {
      throw mapInviteError(err);
    }
    const firestore = admin.firestore();
    const inviterName = await inviteCodes
      .publicName(firestore, result.inviterUid)
      .catch(() => null);
    // A join that made a follow request is told by onFollowRequestCreated,
    // which says it came from the invite; this notice is for the follow
    // made both ways at once, to an inviter who does not approve followers.
    if (!result.alreadyJoined && !result.requested) {
      // Best-effort: the follows are made whether or not the notice lands.
      try {
        const fromName = await socialFanout.senderDisplayName(firestore, uid);
        await socialFanout.createNotification({
          firestore,
          fromUid: uid,
          toUid: result.inviterUid,
          data: {
            type: "invite_joined",
            fromName,
            message: `${fromName} joined from your invite. You follow each other now`,
          },
          serverTimestamp: admin.firestore.FieldValue.serverTimestamp,
          notificationId: `invite_joined_${uid}`,
          keepExisting: true,
        });
      } catch (notifErr) {
        functions.logger.warn("redeemInvite.notification_failed", {
          message: notifErr && notifErr.message,
        });
      }
    }
    functions.logger.info("redeemInvite", {
      alreadyJoined: result.alreadyJoined,
    });
    return {
      inviterName,
      alreadyJoined: result.alreadyJoined,
      requested: result.requested === true,
    };
  });

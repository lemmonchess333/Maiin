import {
  createContext,
  useCallback,
  useLayoutEffect,
  useMemo,
  use,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut as firebaseSignOut,
  GoogleAuthProvider,
  OAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signInWithCredential,
  fetchSignInMethodsForEmail,
  updateProfile as updateAuthProfile,
  type User,
  type UserCredential,
} from "firebase/auth";
import { toast } from "@/lib/toast";
import { track as trackLifecycle } from "@/lib/lifecycleAnalytics";
import { clearEmailChange, emailChangeLanded } from "./emailChangeNote";
import { settleWrite } from "./settleWrite";
import {
  reloadToClearFirestoreCache,
  writesSettled,
} from "./firestoreCacheClear";
import { isNativePlatform } from "@/lib/platform";
import { CONNECTED_TRAINING_RELEASED } from "./connectedTrainingRelease";
import {
  getGoogleCredentialNative,
  getAppleSignInNative,
} from "@/lib/nativeAuth";
import { setErrorReportingUid } from "./errorReporting";
import { readString, remove, writeString } from "@/lib/localStore";
import { systemPrefersDark } from "./themePreference";
import { signedOut as setupSignedOut } from "./setupSave";
import type { FieldValue, Timestamp } from "firebase/firestore";
import { getDeviceTimezone, shouldUpdateTimezone } from "@/lib/captureTimezone";
import { onAppResume } from "./appResume";
import {
  invalidatePushTokenLifecycle,
  waitForPendingPushRegistration,
  withPushTokenLifecycleTransition,
} from "@/lib/pushTokenLifecycle";
import { useAccountUsageAnalytics } from "@/hooks/useAccountUsageAnalytics";
import { forgetAnalyticsNoticeShown } from "@/lib/analyticsProvider";
import { stripUndefined } from "@/lib/firestoreGuards";
import { clampDisplayName } from "@/lib/displayNameLimit";
import type { ShareDefaults } from "@/lib/shareDefaults";
import type { ShareType } from "@/lib/shareComposer";
import type { PullUps } from "@/features/program/programLabels";
import type { CoachVoice } from "@/lib/coachVoice";
import type { NotificationPreferences } from "@/lib/notificationPreferences";
import type { ProChange } from "@/lib/proChange";
import type { EmailConsentRecord } from "@/lib/emailConsent";
import { auth } from "./firebaseApp";
import { onStoredSessionChanged } from "@/lib/authLaunch";
import { useSessionUnchecked } from "@/hooks/useSessionUnchecked";
import { dropLingeringStreams } from "@/lib/sharedStreamRegistry";
import { logger } from "./logger";
import { traceBoot } from "@/lib/bootTrace";
import { recordAuthResolved, recordProfileReady } from "@/lib/perfTelemetry";
import { rememberSignInMethod, signInMethodOf } from "./signInMethod";
import type { Goal } from "./types";
import type {
  Equipment,
  PreferredSplit,
  RaceDistance,
} from "@/features/program/programTypes";
import { isRetiredRunMode } from "@/features/program/runModeResolution";
import {
  PROFILE_REFRESH_ATTEMPTS,
  PROFILE_REFRESH_WAIT_MS,
} from "./profileRefresh";

/** Set once any account signs in on this device, to tell a returning
 *  person from a new one. Device-level, not per account, and never cleared
 *  by signing out. */
const SIGNED_IN_BEFORE_KEY = "tropos.signed_in_before";

/** Whether any account has signed in on this device: the signed-in shell
 *  and Firestore are fetched early for it, and Login's funnel event says
 *  so. Login opens on its welcome either way (DS9 STATUS). */
// eslint-disable-next-line react-refresh/only-export-components
export function hasSignedInOnThisDevice(): boolean {
  return readString(SIGNED_IN_BEFORE_KEY) === "1";
}

/* ================================
   FIRESTORE, ON FIRST USE
================================ */

/**
 * Firestore + the guarded writers, loaded on first use.
 *
 * AuthProvider is mounted for EVERY visitor including signed-out ones, so a
 * static `firebase/firestore` import here put the whole 369 KB SDK ahead of
 * the login form's first paint — to read a profile that only exists once
 * somebody has signed in. Every call site below sits inside a post-auth
 * path (a `if (firebaseUser)` branch, or a method that takes a uid), so
 * none of them can run before this resolves.
 *
 * The dynamic import is cached after the first call, so the later sites
 * pay nothing. `eagerGraph.test.ts` fails if Firestore becomes statically
 * reachable from App.tsx again.
 */
async function firestore() {
  const [fs, write, { db }] = await Promise.all([
    import("firebase/firestore"),
    import("@/lib/firestoreWrite"),
    import("./firebase"),
  ]);
  return { ...fs, ...write, db };
}

/* A device that has had an account almost always restores it, and the
   profile read is the first thing that launch waits for. So Firestore
   starts downloading now, while Auth reads its session from IndexedDB,
   instead of after Auth has answered. A device that has never signed in
   starts nothing: that person is about to see Login, which reads no
   documents. A failed load is the post-auth call's to meet again. */
if (hasSignedInOnThisDevice()) void firestore().catch(() => {});

/* ================================
   OAUTH TRANSPORT (popup vs redirect)
================================ */

/** True on mobile browsers, where signInWithPopup is unreliable (iOS Safari
 *  storage partitioning kills the popup→opener channel) so the OAuth flows
 *  redirect instead. Desktop keeps the popup. */
function preferAuthRedirect(): boolean {
  if (typeof navigator === "undefined") return false;
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
}

/** A popup failure that should transparently retry as a redirect (blocked /
 *  unsupported / SDK internal-error), NOT a deliberate user cancel
 *  (popup-closed-by-user) which stays silent. */
function isRecoverablePopupError(err: unknown): boolean {
  const code = (err as { code?: string } | null)?.code ?? "";
  return (
    code === "auth/popup-blocked" ||
    code === "auth/cancelled-popup-request" ||
    code === "auth/internal-error" ||
    code === "auth/operation-not-supported-in-this-environment"
  );
}

/* ================================
   USER PROFILE TYPE — decomposed into sub-interfaces
================================ */

/** Core identity fields */
export interface UserProfileCore {
  uid: string;
  displayName: string;
  photoURL: string | null;
  onboardingComplete: boolean;
  /**
   * Account-creation timestamp, set server-side by writeNewProfileDocs at
   * signup (never user-editable, so it's not a profileSanitizer field). A
   * serverTimestamp() sentinel until the first server round-trip resolves it
   * to a Timestamp. Read for the #972 cold-start activation window.
   */
  createdAt?: Timestamp | FieldValue;
  /**
   * When setup last finished, stamped by `completeOnboarding` (server time; a
   * client can't write it). A new runner's first weeks count from it
   * (`profileNewRunnerUntil`), as setup's own plan does. Absent on a profile
   * set up before it was kept.
   */
  onboardingCompletedAt?: Timestamp | FieldValue;
  /**
   * Server-stamped at the first successful onboarding commit: 2 on every
   * account set up since App1 (whole-app grill Q27). Before then, 1 marked
   * XB1's comparison group (and setup while its switch was off), and an
   * account set up before v2 or from an older client has none. The app
   * reads none of it, as every account takes the one first-week journey:
   * it stays for the activation report
   * (`scripts/report-first-week-activation.js`).
   */
  activationJourneyVersion?: 1 | 2;
  /** First completed setup's platform, stamped by the server. */
  onboardingPlatform?: "ios" | "web" | "android";
  /** Training type at the first completed setup, before later plan edits. */
  onboardingSport?: "runner" | "lifter" | "hybrid" | "other";
  /** First provider-verified trial and payment times. Server-owned.
   *  `stripe` is the website's checkout, whatever takes the payment. */
  activationBillingFirsts?: {
    trial?: { atMs: number; source: "ios_iap" | "stripe" };
    paid?: { atMs: number; source: "ios_iap" | "stripe" };
  };
  /** App1 Q17: the first counted session and the first in the account's
   *  fourth week, by the session's create time. Server-owned
   *  (functions/lib/launchMilestones.js), stamped empty at the first setup
   *  and absent on an account set up before it; `launchEvents.ts` sends
   *  each to analytics once. */
  launchMilestones?: {
    firstSession?: LaunchMilestone;
    week4Return?: LaunchMilestone;
  };
  /** App1 Q55: the person's answer for each email they can choose (the
   *  weekly review, and the emails after a break), with when, where and
   *  to which words. Server-owned: setup, `setEmailConsent` and the
   *  unsubscribe link write it (`src/lib/emailConsent.ts`). Absent means
   *  never asked, which is no. */
  emailConsent?: EmailConsentRecord;
}

/** One launch milestone: when, which sport, and how many whole days after
 *  setup (setup's day is day 0). */
export interface LaunchMilestone {
  atMs: number;
  kind: "lift" | "run";
  daysSinceSetup: number;
}

/** Physical attributes and fitness metrics */
export interface UserProfileFitness {
  athleteType: string;
  weightKg: number;
  heightCm: number;
  weeklyWorkoutsTarget: number;
  weeklyMealsTarget: number;
  /* The streak is not kept here: it lives on users/{uid}/streaks/data
     (useStreaks) and its public copy on users/{uid}/public/profile. Nor is
     a top-level `goal`: the nutrition phase is `program.goal`, read through
     `getNutritionPhase` (src/lib/nutritionPhase.ts). An older document may
     still carry `currentStreak`, `longestStreak`, `lastLogDate` or `goal`;
     they are retired (App1 Q24) and firestore.rules refuses a write of
     one. */
  /**
   * The year the person was born, a whole number: the one stored fact about
   * their age (App1, grill Q57 and Q21). Never shown on the profile. Read it
   * through `profileAge` (src/lib/age.ts), which works the age out on the
   * day it is read.
   */
  birthYear?: number;
  /**
   * The age an account set up before `birthYear` was given: a whole number
   * of years that never goes up. Read only through `profileAge`, as the
   * fallback for an account with no year of birth, and written only by
   * Settings → Nutrition's Age field for such an account.
   */
  age?: number;
  sex?: "male" | "female";
  activityLevel?: "sedentary" | "light" | "moderate" | "active" | "very_active";
  /** Whose level that is (G1): "plan", worked out from the plan's training
   *  at setup or taken from its offer, or "chosen", picked by the person.
   *  A chosen one is never recounted; the plan may offer to move the
   *  other. */
  activityLevelSource?: "plan" | "chosen";
  program?: {
    goal: Goal;
    currentPhase: string;
  };
}

/** Subscription and payment fields */
export interface UserProfileSubscription {
  trialExpiresAt: string | null;
  subscriptionTier: "free" | "pro";
  stripeCustomerId?: string;
  stripeSubscriptionId?: string;
  /** Apple IAP original transaction id. Nothing writes it now (App Store
   *  purchases go through RevenueCat, ADR-0006); an older account may
   *  still carry it, and the rules keep it server-only.
   *  Used by `AccountSection.tsx` to surface the pre-deletion Apple-cancel
   *  warning, since Apple has no admin-cancellation API for standard IAP
   *  subscriptions (Sub1 R1A pin b, P0b). */
  appleOriginalTransactionId?: string;
  /** Sub1 P2 — current platform of record for the user's active
   *  Pro subscription. One of "stripe" | "ios_iap" | "android_iap".
   *  Written server-side by `functions/lib/subscriptionReconciliation.js`
   *  alongside `subscriptionTier`. Null/undefined when user is free
   *  or when no Pro entitlement is active. Drives the Upgrade page's
   *  cross-platform paywall guard — a Stripe-Pro user opening the
   *  web Upgrade page sees the standard Manage flow, but an
   *  ios_iap-Pro user opening the web page sees a "Manage on App
   *  Store" message instead of a duplicate-charge checkout. */
  subscriptionSource?: "stripe" | "ios_iap" | "android_iap" | null;
  /** ISO timestamp of the current subscription period end. Written
   *  server-side (Stripe webhook for stripe-sourced subs, Apple IAP
   *  webhook + applySubscriptionToUser for ios_iap). The client uses
   *  this as a defence-in-depth expiry check — if `subscriptionTier`
   *  is `pro` but the timestamp has elapsed, the client falls back
   *  to free entitlement, which guards against a dropped Apple
   *  EXPIRED notification or a missed Stripe webhook leaving a
   *  user permanently Pro on stale data. */
  subscriptionExpiresAt?: string | null;
  /** Sub1a P1 — lifetime trial-shopping protection.
   *  Set to true by `functions/lib/checkoutTrial.js` when a trial
   *  Stripe checkout session is created, in the same Firestore txn
   *  as the user-doc read (race-safe). True = the user has consumed
   *  their lifetime free-trial slot and no further `withTrial`
   *  checkout will grant the 7-day intro. Abandoned trials still
   *  flip this flag — that's intentional (prevents
   *  click-trial-bail-retry-trial loops, Sub1a pin #1). Apple IAP
   *  introductory offers are enforced by the App Store side; this
   *  flag is the Stripe-pipeline equivalent. */
  hasUsedTrial?: boolean;
  trialExpiryPromptShown?: boolean;
  /** The free trial a store purchase is in, before its first payment.
   *  Written by the server from RevenueCat (functions/lib/trialReminder.js);
   *  null or absent once there is none. Not `trialExpiresAt`, the old
   *  onboarding free week. */
  subscriptionTrial?: SubscriptionTrial | null;
  /** Pro bought by card on troposfit.com: the year paid for, and which of
   *  its emails have gone (functions/lib/webSubscription.js). Server-only.
   *  The app shows none of it: it says what it says about Pro from
   *  `subscriptionTier` and `revenueCat`. */
  webSubscription?: Record<string, unknown> | null;
  /** Pro paid for in two places at once, kept for the owner to refund.
   *  Server-only, and shown nowhere in the app. */
  billingConflict?: Record<string, unknown> | null;
  /** The last RevenueCat snapshot, as the server keeps it
   *  (functions/lib/revenueCatEntitlement.js). Server-only: no client may
   *  write it. The app reads when a yearly plan renews from it
   *  (`yearRecapDue` in src/lib/proReport.ts). A record synced before
   *  App1 Q56 lacks `period`, `willRenew` and `periodType`. */
  revenueCat?: RevenueCatRecord | null;
  /** The renewal day ("YYYY-MM-DD", local) whose "your year" recap has been
   *  shown, so it shows once across devices (App1 Q56). */
  yearRecapShownFor?: string | null;
  /** What Pro changed for this person, newest last and capped
   *  (`appendProChange`): the calorie target's moves. The review's month
   *  card and the year recap count them (App1 Q56). Written by the app
   *  alongside the change itself. */
  proChanges?: ProChange[] | null;
}

/** The RevenueCat snapshot the server stores on the account. */
export interface RevenueCatRecord {
  entitlementActive?: boolean;
  productId?: string | null;
  store?: string | null;
  /** The entitlement's expiry: the period's end, when a renewal is due. */
  expiresAt?: string | null;
  sandbox?: boolean;
  syncedAtMs?: number;
  /** How often the product renews; null for one the server does not know. */
  period?: "month" | "year" | null;
  /** False once the person has turned renewal off. */
  willRenew?: boolean | null;
  /** RevenueCat's period type, lower case: "normal", "trial", "intro". */
  periodType?: string | null;
}

/** A free trial that becomes a paid subscription unless it is cancelled
 *  (Sub1, STATUS 2026-10-06). Instants are ISO strings. */
export interface SubscriptionTrial {
  productId: string;
  store: string;
  /** How often it renews once paid; null for a product the server does
   *  not know. */
  period: "month" | "year" | null;
  startedAt: string | null;
  /** When the trial ends and the first payment is taken. */
  endsAt: string;
  /** The last moment to cancel without being charged: Apple wants a day. */
  cancelBy: string;
  /** When the reminder goes: 10:00 local, two days before `cancelBy`. The
   *  email and the phone notification both use this instant. */
  reminderAt: string;
  /** False once the person has turned renewal off. */
  willRenew: boolean;
  /** The price the app showed when it sold the plan, when it reported one. */
  price: { amount: number; currencyCode: string; display: string } | null;
  reminderEmailedAt: string | null;
}

/** User preferences and settings */
export interface UserProfilePreferences {
  preferredWeightUnit: "kg" | "lbs" | "st";
  /** The unit lifting loads are shown and typed in (Lift18); missing reads
   *  as kg. Storage stays kg — see src/lib/liftLoad.ts. Its own setting,
   *  not preferredWeightUnit: a lifter who weighs in in stone lifts in kg. */
  liftingWeightUnit?: "kg" | "lbs";
  preferredHeightUnit: "cm" | "ft";
  /** Display unit for run distance and pace. Storage stays metric always
   *  — see src/lib/distanceUnits.ts. Elevation is NOT covered yet (feet
   *  arrives with the surfaces that show it), which is one of the reasons
   *  no Settings toggle exposes this field so far. */
  preferredDistanceUnit: "km" | "mi";
  darkMode: boolean;
  /** #984 "Hide the number" anti-anxiety mode. When true, the raw
   *  body-weight figure is suppressed app-wide (home WeightTile
   *  tile + Progress TrendWeight chart) and replaced with
   *  direction/trend + goal-progress framing. Undefined / missing =
   *  OFF (default behaviour — the number shows). */
  hideWeightNumber?: boolean;
  autoRestTimer?: boolean;
  defaultRestSeconds?: number;
  /** Whether a run starts with the coach speaking. Absent = on. */
  audioCues?: boolean;
  /** Whether the coach speaks in a workout (`useWorkoutCoach`). Absent = not
   *  asked yet: they are off, and a workout's first rest asks. */
  liftCues?: boolean;
  /** Who the coach is, on a run, in a circuit and in a workout: a recorded
   *  voice or the phone's own (`src/lib/coachVoice.ts`). Absent = not chosen
   *  yet, and the first session to have one asks. */
  coachVoice?: CoachVoice;
  /** Permission before food goes to Google's Gemini (meal and label
   *  photos, Pro typed meals): undefined = not asked yet (the first AI
   *  request asks), true = allowed, false = off (nothing is sent, and
   *  the server refuses it too). Written by the consent sheet and the
   *  Settings → Social & privacy switch. Barcodes and the on-device
   *  parser are not AI and are unaffected. See src/lib/aiConsent.ts. */
  aiAnalysisEnabled?: boolean;
  /** Device IANA timezone (e.g. "Europe/London"), captured on boot (#962).
   *  Read server-side for scan-quota day-keying + streak-nudge local-hour
   *  scheduling. null/absent → time-sensitive server pushes are skipped. */
  timezone?: string | null;
}

/** Nutrition targets */
export interface UserProfileNutrition {
  /* The calorie target is the one stored fact; the day's carbs and fat are
     worked out from it (getAdjustedTargets), and protein is kept because
     Home's recovery nudge reads it. `tdeeBase`, `aiCalorieAdjustment`,
     `targetCarbs`, `targetFat`, `macroTargets`, `targetFiber`,
     `targetSugar`, `targetSodium`, `adjustCaloriesForTraining` and
     `enableRolloverCalories` are retired (App1 Q24): nothing read them. */
  targetCalories?: number;
  targetProtein?: number;
  customCalorieTarget?: number;
  targetWaterGlasses?: number;
  /**
   * Nutr2 (#982) — persisted state for the adaptive-TDEE weekly rate cap.
   * `lastApplied` is the calorie value last shown to the user; `lastAppliedAt`
   * is when it was applied. Drives the ±150/rolling-7-day smoothing so the
   * learned target never jumps. Client-managed (written via updateProfile).
   */
  adaptiveCapState?: {
    lastApplied: number;
    lastAppliedAt: string;
  } | null;
}

/** Social and privacy settings */
export interface UserProfileSocial {
  /* Who sees a session is `shareDefaults` alone. `defaultVisibility`, the
     auto-post trio (`autoPostRuns`, `autoPostWorkouts`, `autoPostBadges`)
     and `crewId` are retired (App1 Q24): nothing read them. */
  /** Who sees a finished session, per type: the answer to the finish
   *  screen's "Share sessions automatically?", changed in Settings →
   *  Privacy (`ShareDefaultsRow`). On the account so one answer applies on
   *  every device. A type that is absent was never answered and `null` was
   *  cleared ("Ask"); neither posts anything on its own. Written by
   *  AuthProvider only (`updateShareDefaults`), one type at a time — never
   *  through `updateProfile`, whose local merge is shallow and would drop
   *  the other type. */
  shareDefaults?: ShareDefaults | null;
  /** Which activity notifications are sent (S3): Settings → Notifications
   *  → Activity. A switch never touched is absent and its default applies
   *  (`notificationEnabled`); the server reads the same map in
   *  createNotification and writes nothing for a kind that is off. */
  notificationPreferences?: NotificationPreferences | null;
  /** Whether each follower waits to be accepted (Polish2): Settings →
   *  Privacy → Approve followers. Absent means yes, the default the rules
   *  apply too (`approvesFollowers` in firestore.rules). */
  approveFollowers?: boolean;
  /** Share usage analytics (Priv1 call 2): Settings → Social & privacy.
   *  false when the person turned Google Analytics off; absent means on.
   *  The account's answer wins on each device it signs in on, and the
   *  device keeps a copy for its next launch (src/lib/usageAnalytics.ts). */
  usageAnalytics?: boolean;
  /** Whether this person is in the weekly leagues (Soc15 call 3): absent
   *  = never joined, false = left. Server-written by setLeagueSharing,
   *  never by the client. */
  leagueOptIn?: boolean;
  /** This person's invite code (Soc15), as `inviteCodes/{code}` holds it:
   *  absent until they first ask for it. Server-written by getInviteCode,
   *  never by the client. */
  inviteCode?: string;
  /** When this account joined from someone's invite (a Firestore
   *  timestamp): absent until it does, and then People stops offering a
   *  code field. Server-written by redeemInvite, never by the client. */
  invitedAt?: unknown;
  /** Whose invite this account joined from (their uid), stamped with
   *  `invitedAt`: a block of this account by that person renews their code
   *  (Soc15). Server-written by redeemInvite. */
  invitedBy?: string;
  /** Shared-run route privacy. When unset or true (the DEFAULT), the route
   *  preview on shared run activities is clipped ~200m off each end so the
   *  user's home/start isn't broadcast to followers. Explicit `false` opts
   *  out (shares the full route, subject to any explicit privacy zones). */
  hideSharedRouteEnds?: boolean;
  /** Lock S5: opt-in switch to mirror active streak onto users/{uid}/public/profile.
   *  Default off (false / absent) so streaks stay private unless enabled. */
  showStreakOnProfile?: boolean;
}

/** Run and schedule configuration */
export interface UserProfileRunning {
  /** Stored "structured" (retired, App1 Q25) reads as "freeform"
   *  (`hydrateProfile`). */
  runMode?: "freeform" | "race_prep" | "starter";
  /** Run9's reopening: the goal of 30 minutes without stopping. The record
   *  stays once it is over (`StarterGoal`); `runMode` is "starter" only
   *  while it runs (`deriveRunMode`). Its stage is on the run plan. */
  starterGoal?:
    import("@/features/program/runModeResolution").StarterGoal | null;
  weeklyRunDaysTarget?: number;
  weeklyRunsTarget?: number;
  /**
   * Pgm6 run-plan tuning knobs (locked 2026-07-04: exactly these two,
   * no mileage-cap knob). `runVolume` sizes the long runs; `runDifficulty`
   * sets how much tempo/interval work a race-prep week carries. Missing →
   * `standard` (lazy default via runTuningFromProfile — no migration).
   * Written by configurePlan alongside the plan they shaped. Must stay in
   * sync with firestore.rules allowedUserFields() + profileSanitizer.js.
   */
  runVolume?: "lighter" | "standard" | "bigger";
  runDifficulty?: "gentler" | "standard" | "harder";
  /** Lift4 (10): the answer at race setup to "Lighten leg sessions while
   *  your runs build?": yes trims the leg lifts in the run plan's build
   *  weeks. Never asked reads as no. Written by configurePlan and
   *  completeOnboarding alongside the plan. */
  raceLegTrim?: boolean;
  runningBaseline?:
    import("@/features/program/runningBaseline").RunningBaseline | null;
  nonRaceGoal?: import("@/lib/nonRaceGoal").NonRaceGoal | null;
  liftTimeBudgetMinutes?: number | null;
  runTimeLimits?:
    import("@/features/program/runTimeLimits").RunTimeLimits | null;
  // Run9 3a-ii: `null` is the explicit "no race" value so a freeform switch /
  // recovery exit can CLEAR a prior race (a merge write of `undefined` is
  // stripped and would leave the old goal stranded). Readers gate on
  // truthiness, so `null` reads the same as absent.
  raceGoal?: {
    distance: RaceDistance;
    targetDate: string;
    /** Optional user-entered event name, ≤60 chars (e.g. "London Marathon 2026"). */
    eventName?: string;
    /** A2 (roadmap): optional goal finish time, seconds. Drives the
     *  feasibility verdict and goal-pace surfaces; absent = train by
     *  fitness alone (the pre-A2 behaviour). */
    targetTimeS?: number;
    /** Optional race-space link (races plan Q4) — present only when the
     *  goal was set from the race catalogue; manual goals lack it. */
    eventSpaceId?: string;
    /** A race entered, or the distance run on your own (Run9). Absent
     *  reads as a race (`raceGoalEntry`). */
    entry?: "race" | "own";
    /** Run26 (2): the race's total climb in metres, when the runner gives
     *  it. A race whose climb is meaningful for its distance makes a trail
     *  plan (`isTrailRace`); absent reads as a flat course. */
    climbM?: number;
  } | null;
  /** Whole-app grill Q85: the account has had the free week of a half,
   *  marathon or ultra plan, so a later one is Pro from its first week
   *  (`racePlanLocked`). Written once, `true`, by the app the first time a
   *  free account's plan passes that week (`useRacePlanLocked`); the rules
   *  keep it once it is set. */
  racePlanFreeWeekUsed?: boolean;
  weekSchedule?: { day: number; type: "lift" | "run" | "both" | "rest" }[];
  /**
   * Schema version for `weekSchedule` shape. v7 spec uses this for
   * read-side backfill: when missing, `backfillWeekScheduleIfMissing`
   * derives the structure from `weeklyWorkoutsTarget` +
   * `weeklyRunDaysTarget` via `generateSchedule()`. Bump when the
   * ScheduleDay shape changes incompatibly.
   */
  weekScheduleVersion?: number;
  /**
   * Adaptive Paces (design: docs/adaptive-paces-design.md). The user's run
   * fitness BENCHMARK — the single INPUT from which all training paces are
   * derived (we never persist the derived paces). `benchmark` is a
   * representative effort; `vdot` is a cached convenience (derivable from the
   * benchmark); `source` records how it was set. `null` = no benchmark yet →
   * paces fall back to the template defaults. Client-managed (written via
   * updateProfile). Must stay in sync with firestore.rules allowedUserFields()
   * + functions/profileSanitizer.js.
   */
  runFitness?: {
    benchmark: { distanceM: number; timeS: number } | null;
    vdot: number | null;
    source: "race" | "manual" | "estimate" | "derived";
    updatedAt: string;
    /** RUN-EV-08 provenance: the run that set an auto-derived benchmark. */
    sourceRunId?: string;
    sourceRunAt?: string;
    /** RUN-EV-08 two-tier consent: true while an auto-derived benchmark
     *  awaits explicit acceptance — measurement surfaces use it,
     *  prescriptions don't (`prescriptivePaceTableFromFitness`). Cleared
     *  EXPLICITLY (`false`) on accept/manual save — Firestore merge writes
     *  deep-merge maps, so omitting the key would leave a stale `true`. */
    pendingConfirmation?: boolean;
  } | null;
  /**
   * Max heart rate (bpm) — the single INPUT for HR-zone math (see
   * src/lib/hrZones.ts). A user-measured max always beats the age estimate
   * (Tanaka 208−0.7·age). `null`/absent = fall back to the age estimate at
   * read time. Client-managed (written via updateProfile). Must stay in sync
   * with firestore.rules allowedUserFields() + functions/profileSanitizer.js.
   */
  maxHeartRate?: number | null;
}

/** Onboarding quiz answers */
export interface UserProfileOnboarding {
  /** LEGACY: setup's and Settings' age range before the year of birth
   *  replaced it (App1, Q57). Read by nothing and written by nothing, and
   *  not writable (`legacy` in profileFieldRegistry.ts); an older account
   *  may carry it. */
  ageRange?: "16-24" | "25-34" | "35-44" | "45-54" | "55+";
  primaryGoal?: "hypertrophy" | "strength" | "fat_loss" | "general" | "running";
  experience?: "beginner" | "intermediate" | "advanced";
  /**
   * Experience auto-detection: the suggestion the user last dismissed, so a
   * declined level change isn't re-offered on every Programme visit.
   * `signature` is `experienceDetection.suggestionSignature` output; a NEW
   * suggestion (different direction) still shows. Written via updateProfile
   * only — never sent through the onboarding/configure callables.
   */
  experienceSuggestionDismissed?: { signature: string; at: number };
  daysPerWeek?: 2 | 3 | 4 | 5 | 6;
  equipment?: Equipment;
  /** Lift4 (11): a barbell and a rack beside a home gym's or a minimal
   *  setup's kit, so the plan can give barbell lifts. */
  barbellAtHome?: boolean;
  /** Lift4 (11): a pull-up bar beside a home gym's, a minimal or a
   *  no-equipment setup's kit, for pull-ups, chin-ups and the hanging leg
   *  raise. Missing on an older profile, which keeps them (`hasPullUpBar`). */
  pullUpBar?: boolean;
  /** H5: how many pull-ups they can do, asked beside a bar: none, 1 to 4, or
   *  5 or more. Under five, a plan starts with an easier pull. Missing until
   *  they answer. */
  pullUps?: PullUps;
  preferredSplit?: PreferredSplit;
  runFrequency?: "regular" | "occasional" | "none" | "new";
  injuries?: string[];
  gender?: "male" | "female" | "unspecified";
  /** Tier 2 — goal-weight onboarding. Target body weight (kg) and the
   *  desired (unsigned) weekly rate of change (kg/week). Target vs current
   *  weight owns the nutrition direction; rate sets the calorie offset
   *  magnitude. Absent for pre-Tier-2 profiles → legacy per-goal offset. */
  goalWeightKg?: number;
  weeklyRateKg?: number;
  /**
   * D16 — the personal "why" behind training. Optional, captured on the
   * onboarding confirmation step (a tap-chip that seeds the phrase, editable
   * as free text) and in Settings → Profile. Purely motivational: it drives
   * no engine, it's resurfaced back to the user (weekly review) to reconnect
   * them with their reason. Kept ≤120 chars (profileSanitizer). Sync with
   * firestore.rules allowedUserFields() + profileSanitizer.js + registry.
   */
  trainingWhy?: string;
  /**
   * Priv1 call 1: the person's agreement to Tropos storing their health
   * details, and when they gave it (`src/lib/healthConsent.ts`). Written by
   * `completeOnboarding` at the end of setup, or by the gate an account set
   * up before the question meets on its next open. `at` is the server's
   * time, held as null on this device until a write made offline lands.
   */
  healthDataConsent?: {
    at: { toDate(): Date } | null;
    version: number;
  };
}

/** Full UserProfile — intersection of all sub-interfaces */
export interface UserProfile
  extends
    UserProfileCore,
    UserProfileFitness,
    UserProfileSubscription,
    UserProfilePreferences,
    UserProfileNutrition,
    UserProfileSocial,
    UserProfileRunning,
    UserProfileOnboarding {}

/**
 * Compact summary of earned badges mirrored onto the public profile doc.
 *
 * The full `badges: EarnedBadge[]` array lives on the owner-only
 * `users/{uid}/streaks/data` doc. Only this summary is exposed cross-user —
 * just IDs and timestamps. The renderer joins `earnedMap` against the local
 * static `BADGE_DEFINITIONS` catalog to reconstruct display data.
 */
export interface BadgeSummary {
  /** badgeId → earnedAt as ISO 8601 string */
  earnedMap: Record<string, string>;
  /** Total number of entries in earnedMap (cached for display/sort without scanning). */
  count: number;
}

/**
 * Cross-user-readable projection of safe UserProfile fields.
 *
 * Stored at `users/{uid}/public/profile`. Every field here is also stored on
 * the main user doc (`users/{uid}`) — this doc is a deliberate mirror so that
 * a strict `allow read: if request.auth != null` can apply to it without
 * exposing the private fields that live on the user doc (email, billing IDs,
 * nutrition targets, etc.).
 *
 * Add a field here only together with (a) an allowlist extension in
 * firestore.rules match /users/{uid}/public/{doc} and (b) a mirror-write
 * extension at every site that writes to this doc (useStreaks, updateProfile,
 * createDefaultProfile, Onboarding, backfill script).
 */
export interface PublicProfile {
  uid: string;
  displayName: string | null;
  photoURL: string | null;
  /**
   * Storage path of the user's currently-active uploaded profile photo,
   * e.g. `profile-photos/{uid}/1714521600000.jpg`. Tracked separately
   * from `photoURL` because:
   *   1. The cleanup path on next upload needs the path to call
   *      `deleteObject(storageRef)` on the prior blob — without
   *      tracking it, orphans accumulate.
   *   2. The download URL embeds a token; if we ever rotate tokens
   *      (admin-side), we keep the path as the authoritative pointer.
   * Null when the user has never uploaded a custom photo (empty, or
   * using an OAuth-provider photoURL).
   */
  photoStoragePath: string | null;
  athleteType: string;
  currentStreak: number;
  longestStreak: number;
  createdAt: Timestamp | FieldValue;
  /** Optional — absent when the user has never earned a badge. */
  badgeSummary?: BadgeSummary;
  /**
   * The trophy case (Soc15): a line per challenge medal, the newest 40.
   * SERVER-WRITTEN ONLY (functions/lib/medals.js); the rules hold a client
   * write to leaving it as it is, so no mirror-write site sets it. Read
   * through `parseMedalSummary` (src/features/challenges/medals.ts).
   */
  medalSummary?: Record<string, unknown>;
}

/* ================================
   HELPERS
================================ */

function syncDarkMode(dark: boolean) {
  const followSystem = readString("tropos-dark-mode") === "system";
  const resolved = followSystem ? systemPrefersDark() : dark;
  if (resolved) {
    document.documentElement.classList.add("dark");
  } else {
    document.documentElement.classList.remove("dark");
  }
  if (!followSystem) {
    writeString("tropos-dark-mode", String(dark));
  }
}

/* ================================
   DEFAULT PROFILE FACTORY
================================ */

function createDefaultProfile(
  uid: string,
  displayName: string,
  /* OAuth providers (Google, Apple) populate the auth user's photoURL
     at sign-in. Email/password signups don't. Accepting this as an
     optional 3rd arg lets the OAuth flows seed a usable avatar
     without any additional UX. The user can override via the upload
     flow in Settings; this is just the default. The Firestore rule
     regex on photoURL already constrains the value to known-good
     hosts (Firebase Storage, lh3.googleusercontent.com,
     appleid.cdn-apple.com), so an unexpected value gets rejected at
     the rule layer rather than silently stored. */
  photoURL: string | null = null
): UserProfile {
  return {
    uid,
    displayName: clampDisplayName(displayName),
    photoURL,
    athleteType: "Lifter",
    weightKg: 70,
    heightCm: 170,
    weeklyWorkoutsTarget: 4,
    weeklyMealsTarget: 10,
    preferredWeightUnit: "kg",
    preferredHeightUnit: "cm",
    preferredDistanceUnit: "km",
    // Dark is the app default — new profiles start dark unless the user
    // later picks light in Settings (see public/init.js for the pre-React
    // boot default that mirrors this).
    darkMode: true,
    hideWeightNumber: false,
    timezone: null,
    onboardingComplete: false,
    // Sub1a P1 — new users start in true free tier. The 7-day free
    // trial is now opt-in (tapped from ProModal / Upgrade) and goes
    // through Stripe `trial_period_days: 7` or Apple IAP
    // introductory offer. The legacy "auto-grant trial at signup"
    // model was the audit's finding #2 (Sub1 STATUS 2026-05-24a).
    // An account that holds a `trialExpiresAt` has had its trial: the
    // checkout reads it as used (`functions/lib/checkoutTrial.js`).
    trialExpiresAt: null,
    subscriptionTier: "free",
    program: {
      goal: "recomp",
      currentPhase: "base",
    },
  };
}

function hydrateProfile(
  uid: string,
  data: Record<string, unknown>,
  fallbackName = ""
): UserProfile {
  return {
    ...(data as Partial<UserProfile>),
    uid,
    displayName: (data.displayName as string) ?? fallbackName,
    photoURL: (data.photoURL as string | null | undefined) ?? null,
    athleteType: (data.athleteType as string) ?? "Lifter",
    weightKg: (data.weightKg as number) ?? 70,
    heightCm: (data.heightCm as number) ?? 170,
    weeklyWorkoutsTarget: (data.weeklyWorkoutsTarget as number) ?? 4,
    weeklyMealsTarget: (data.weeklyMealsTarget as number) ?? 10,
    preferredWeightUnit:
      data.preferredWeightUnit === "lbs" || data.preferredWeightUnit === "st"
        ? data.preferredWeightUnit
        : "kg",
    preferredHeightUnit:
      (data.preferredHeightUnit as UserProfile["preferredHeightUnit"]) ?? "cm",
    preferredDistanceUnit:
      (data.preferredDistanceUnit as UserProfile["preferredDistanceUnit"]) ??
      "km",
    // Default the theme to dark when the field is absent (legacy/partial
    // docs). Only an explicit stored `false` keeps a user on light.
    darkMode: (data.darkMode as boolean) ?? true,
    hideWeightNumber: (data.hideWeightNumber as boolean) ?? false,
    timezone: (data.timezone as string | null) ?? null,
    onboardingComplete: (data.onboardingComplete as boolean) ?? false,
    trialExpiresAt: (data.trialExpiresAt as string | null) ?? null,
    subscriptionTier:
      (data.subscriptionTier as UserProfile["subscriptionTier"]) ?? "free",
    adaptiveCapState:
      (data.adaptiveCapState as UserProfile["adaptiveCapState"]) ?? null,
    runFitness: (data.runFitness as UserProfile["runFitness"]) ?? null,
    maxHeartRate: (data.maxHeartRate as number | undefined) ?? null,
    // The retired structured run mode (App1 Q25) is free running, which is
    // what Run9 (3a) moved every account it met to. The boot reconciliation
    // writes it back as free running.
    ...(isRetiredRunMode(data.runMode) && { runMode: "freeform" as const }),
    program: {
      goal:
        ((data.program as Record<string, unknown>)
          ?.goal as UserProfile["program"] extends { goal: infer G }
          ? G
          : never) ?? "recomp",
      currentPhase:
        ((data.program as Record<string, unknown>)?.currentPhase as string) ??
        "base",
    },
  } as UserProfile;
}

/** Share answers as field paths, one per type (`shareDefaults.run`), so a
 *  write touches only the types it names. */
function shareDefaultFields(
  answers: ShareDefaults
): Record<string, ShareDefaults[ShareType]> {
  const fields: Record<string, ShareDefaults[ShareType]> = {};
  for (const type of ["run", "workout"] as const) {
    const answer = answers[type];
    if (answer !== undefined) fields[`shareDefaults.${type}`] = answer;
  }
  return fields;
}

/* ================================
   AUTH CONTEXT
================================ */

/**
 * PR G (audit P1 #7): result shape for updateProfile. Settings
 * controls can now revert optimistic UI on failure rather than
 * silently lying after a swallowed error.
 */
export type UpdateProfileResult = { ok: true } | { ok: false; error: unknown };

interface AuthContextType {
  user: User | null;
  profile: UserProfile | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  signInWithApple: () => Promise<void>;
  /** Send a Firebase password-reset email. Resolves on send; the caller
   *  shows a neutral "if an account exists…" message so this can't be used
   *  to enumerate registered emails. */
  resetPassword: (email: string) => Promise<void>;
  /** Registered sign-in methods for an email (["google.com"] / ["password"]
   *  / …). Empty on error OR when Email-Enumeration-Protection is on — treat
   *  empty as "unknown", not "no account". */
  fetchSignInMethods: (email: string) => Promise<string[]>;
  signOut: () => Promise<void>;
  /**
   * Write a partial profile patch. Returns an `UpdateProfileResult`
   * so callers can revert optimistic UI on failure. Pre-PR-G this
   * returned `Promise<void>` and swallowed errors with a toast,
   * leaving Settings controls visually claiming a write succeeded
   * when Firestore rejected it. Existing fire-and-forget callers
   * still work — Promise<UpdateProfileResult> is still awaitable as
   * a Promise.
   */
  updateProfile: (
    data: Partial<UserProfile>,
    options?: UpdateProfileOptions
  ) => Promise<UpdateProfileResult>;
  /**
   * Save answers to "Share sessions automatically?" on the account
   * (`profile.shareDefaults`), per type, `null` clearing one. The profile
   * shows them at once: offline the write waits for the connection, and a
   * session finished meanwhile must not be posted on the answer being
   * replaced. Each type is its own field path, so saving one never rewrites
   * the other with a value this device may hold from before another device
   * changed it. Reverts, and says so, if the write is refused.
   */
  updateShareDefaults: (answers: ShareDefaults) => Promise<UpdateProfileResult>;
  /**
   * Re-fetch the user's Firestore profile and update local state.
   * For mutations that go directly to Firestore (e.g. profile-photo
   * upload, which writes to `users/{uid}/public/profile` via its own
   * Storage-aware service rather than through `updateProfile`).
   *
   * `until`: after a write, re-read (a few times, briefly) until the read
   * shows it. A read just after a committed write can be answered from the
   * live listener's view of the document from before it
   * (`src/lib/profileRefresh.ts`).
   */
  refreshProfile: (options?: {
    until?: (data: Record<string, unknown>) => boolean;
  }) => Promise<void>;
  /**
   * Set while a changed account waits on clearing the last account's Watch
   * run from this iPhone, after retrying failed. The app stays on its
   * loading screen until `retry` succeeds, and says why.
   */
  watchAccountCleanup: { retry: () => void } | null;
  /** Whether this account's profile is here, absent or could not be read.
   *  Route on this, not on `profile === null`, which is true of both. */
  profileLoad: ProfileLoad;
}

/**
 * Where the signed-in account's own profile stands. `missing` and `failed`
 * are different answers: a new account has no profile yet and goes to setup,
 * while a profile that could not be read belongs to someone who may have
 * weeks of training, and setup would replace their programme. Only `failed`
 * offers a retry. Signed out, it reads `missing`; nothing asks then.
 */
export type ProfileLoad = "loading" | "ready" | "missing" | "failed";

export interface AuthIdentityContextType {
  user: User | null;
  loading: boolean;
  profileLoad: ProfileLoad;
  watchAccountCleanup: { retry: () => void } | null;
}

export interface AuthActionsContextType {
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  signInWithApple: () => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  fetchSignInMethods: (email: string) => Promise<string[]>;
  signOut: () => Promise<void>;
  updateProfile: (
    data: Partial<UserProfile>,
    options?: UpdateProfileOptions
  ) => Promise<UpdateProfileResult>;
  updateShareDefaults: (answers: ShareDefaults) => Promise<UpdateProfileResult>;
  refreshProfile: (options?: {
    until?: (data: Record<string, unknown>) => boolean;
  }) => Promise<void>;
}

interface AuthProfileStore {
  getSnapshot: () => UserProfile | null;
  subscribe: (listener: () => void) => () => void;
}

const AuthContext = createContext<AuthContextType | null>(null);
const AuthIdentityContext = createContext<AuthIdentityContextType | null>(null);
const AuthActionsContext = createContext<AuthActionsContextType | null>(null);
const AuthProfileStoreContext = createContext<AuthProfileStore | null>(null);

/**
 * The signed-in uid, on its own context.
 *
 * `AuthContext` fuses three things with three different change frequencies:
 * the uid (changes on sign-in/sign-out only), the profile (changes on every
 * settings / programme / nutrition write), and the credential flows (never
 * change after mount — `Login.tsx` is their only consumer). Because the
 * context value is memoised over all of them, a single `updateProfile` call
 * re-rendered every consumer in the app.
 *
 * Most consumers don't want any of that: they want one string to scope a
 * Firestore read with. Splitting the uid onto its own context lets them
 * subscribe to the thing that actually changes for them, so a profile write
 * no longer re-renders them.
 *
 * `null` is a real value here (signed out), so the "no provider" sentinel has
 * to be distinguishable from it — hence the `undefined` default and the throw
 * in `useUid`, mirroring `useAuth`'s guard.
 */
/**
 * Exported ONLY so tests can supply a uid without standing up the whole
 * `AuthProvider` (which needs Firebase). Application code should use
 * `useUid()` / `useUidForStorageKey()` — reading the context directly
 * skips the "must be within AuthProvider" guard that makes a missing
 * provider a loud error rather than a silent `undefined`.
 *
 * It is exported rather than the tests mocking the hooks, because a mocked
 * hook pins a stub agreeing with itself: the uid-scoping tests need the
 * REAL wiring from context to storage key, which is precisely what was
 * broken.
 */
// eslint-disable-next-line react-refresh/only-export-components
export const AuthUidContext = createContext<string | null | undefined>(
  undefined
);

// Static field lists used by updateProfile. Module-scoped (not in-component)
// so they have a stable identity and don't need to appear in the
// updateProfile useCallback's dependency array.
const PROTECTED_FIELDS = [
  "subscriptionTier",
  "subscriptionSource",
  "stripeCustomerId",
  "stripeSubscriptionId",
  "appleOriginalTransactionId",
  "hasUsedTrial",
  "trialExpiresAt",
  "subscriptionTrial",
  "revenueCat",
  "webSubscription",
  "billingConflict",
] as const;

// The backend owns entitlement and billing state. Keep this small projection
// live without replacing unrelated settings the person is editing locally.
const SUBSCRIPTION_FIELDS = [
  ...PROTECTED_FIELDS,
  "subscriptionExpiresAt",
] as const;

function mergeSubscriptionProfile(
  profile: UserProfile,
  data: Record<string, unknown>
): UserProfile {
  const patch = Object.fromEntries(
    SUBSCRIPTION_FIELDS.map((field) => [field, data[field]])
  ) as Partial<UserProfileSubscription>;
  patch.subscriptionTier =
    (data.subscriptionTier as UserProfileSubscription["subscriptionTier"]) ??
    "free";
  patch.trialExpiresAt = (data.trialExpiresAt as string | null) ?? null;
  // A user-doc snapshot can be an unrelated workout/settings write. Avoid
  // re-rendering every auth consumer when the subscription is unchanged.
  const changed = SUBSCRIPTION_FIELDS.some(
    (field) => JSON.stringify(profile[field]) !== JSON.stringify(patch[field])
  );
  return changed ? { ...profile, ...patch } : profile;
}

// Subset of UserProfile fields that also need to be mirrored onto the
// cross-user-readable public/profile doc when they change.
const PUBLIC_MIRRORED_FIELDS = [
  "displayName",
  "photoURL",
  "athleteType",
] as const;

export interface UpdateProfileOptions {
  allowProtected?: boolean;
  throwOnError?: boolean;
  /** Fields taken off the profile in the same write (`deleteField()`), and
   *  off the profile the app holds: Settings › Profile's Not set takes
   *  `sex` off this way. A protected field is kept unless `allowProtected`.
   *  Safe because `updateProfile` writes directly, where the SDK holds the
   *  sentinel offline; a write routed through `offlineQueue.ts` stores to
   *  localStorage, where a `deleteField()` sentinel does not survive. */
  remove?: readonly (keyof UserProfile)[];
}

/**
 * The meal, workout and streak reminders are scheduled on the device for the
 * account that set them, and unmounting their hooks only stops the next
 * pass: without this the next person on the phone, or nobody, kept getting
 * the last account's "Time for breakfast" every morning. Best effort, unlike
 * the push release: a reminder names no one, and sign-out must not wait on a
 * chunk that will not load offline. Loaded on demand so the first chunk does
 * not carry the notifications plugin.
 */
async function cancelOutgoingAccountReminders(): Promise<void> {
  try {
    const { cancelAllNotifications } = await import("@/lib/notifications");
    await cancelAllNotifications();
  } catch (err) {
    logger.warn(
      "[auth] could not cancel the outgoing account's reminders",
      err
    );
  }
}

/**
 * Whether the outgoing account has no writes left to send, so its cached
 * copy can be cleared (firestoreCacheClear.ts). False offline, after the
 * wait, or if Firestore will not load.
 */
async function outgoingWritesSettled(): Promise<boolean> {
  try {
    const { waitForPendingWrites, db } = await firestore();
    return await writesSettled(() => waitForPendingWrites(db));
  } catch (err) {
    logger.warn("[auth] could not check the outgoing account's writes", err);
    return false;
  }
}

const WATCH_CLEANUP_ATTEMPTS = 3;
const WATCH_CLEANUP_RETRY_MS = 400;

/**
 * Clears the outgoing account's Watch run, pending controls and heart rate
 * before another account is shown. Off the release this is best effort:
 * native start-up has already wiped that state, and a failure must not keep
 * anyone out of the app. On it, a failure is retried and then thrown, and
 * the caller holds the account back. Stops retrying once the account
 * changes again, so a stale attempt can never bind the wrong account.
 */
/** Firebase's half of a native sign-in, timed for the step list a failed
 *  sign-in can show (bootTrace.ts). */
async function traceSignIn<T>(work: Promise<T>): Promise<T> {
  const started = Date.now();
  traceBoot("Firebase: signing in");
  try {
    const result = await work;
    traceBoot(`Firebase: signed in after ${Date.now() - started} ms`);
    return result;
  } catch (error) {
    const code =
      (error as { code?: unknown })?.code ??
      (error instanceof Error ? error.message : String(error));
    traceBoot(
      `Firebase: failed after ${Date.now() - started} ms (${String(code)})`
    );
    throw error;
  }
}

async function clearOutgoingWatchAccount(
  uid: string | null,
  previousUid: string | null,
  isCurrent: () => boolean
): Promise<void> {
  const attempt = async () => {
    const { syncWatchRunAccount } = await import("./watchRunBridge");
    await syncWatchRunAccount(uid);
    if (previousUid && previousUid !== uid) {
      const [
        { clearHeartRateSessionsForUser },
        { clearWatchRunSyncStatus },
        { clearHomeWidgets },
      ] = await Promise.all([
        import("./heartRateSession"),
        import("./watchRunSyncStatus"),
        import("./homeWidgets"),
      ]);
      clearHeartRateSessionsForUser(previousUid);
      clearWatchRunSyncStatus(previousUid);
      await clearHomeWidgets();
    }
  };
  if (!CONNECTED_TRAINING_RELEASED) {
    try {
      await attempt();
    } catch (error) {
      logger.warn("[AuthProvider] Watch account cleanup skipped", error);
    }
    return;
  }
  for (let tries = 1; ; tries++) {
    try {
      await attempt();
      return;
    } catch (error) {
      if (tries >= WATCH_CLEANUP_ATTEMPTS || !isCurrent()) throw error;
    }
    await new Promise((resolve) =>
      setTimeout(resolve, WATCH_CLEANUP_RETRY_MS * tries)
    );
    if (!isCurrent()) throw new Error("Account changed");
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  // Mirrors `profile` for narrow slice subscriptions (`useProfileSelector`)
  // and stable action callbacks (`updateShareDefaults`) without forcing
  // AuthActionsContext or non-matching slice subscribers to re-render.
  const profileRef = useRef<UserProfile | null>(null);
  const profileListenersRef = useRef<Set<() => void>>(new Set());
  const profileStore = useMemo<AuthProfileStore>(
    () => ({
      getSnapshot: () => profileRef.current,
      subscribe: (listener) => {
        profileListenersRef.current.add(listener);
        return () => {
          profileListenersRef.current.delete(listener);
        };
      },
    }),
    []
  );
  useLayoutEffect(() => {
    profileRef.current = profile;
    for (const listener of profileListenersRef.current) {
      listener();
    }
  }, [profile]);
  const [loading, setLoading] = useState(true);
  /* The last read of this account's profile failed. It matters only while
     no profile is held: with one, the app carries on with it. */
  const [profileReadFailed, setProfileReadFailed] = useState(false);
  /* A sign-out that clears the device's Firestore copy ends in a reload
     (firestoreCacheClear.ts). Until it does, the app stays on its loading
     screen: Login drawn on the page being left would take input the
     reload then throws away. */
  const [leavingForReload, setLeavingForReload] = useState(false);
  const [watchAccountCleanup, setWatchAccountCleanup] = useState<{
    retry: () => void;
  } | null>(null);
  // The account whose Watch state this iPhone was last cleared for. Moves
  // only when a cleanup finishes, so a failed one is tried again by the next
  // callback for the same account, with the right outgoing account.
  const watchAccountRef = useRef<string | null>(null);
  // Guards the once-per-session boot reconciliation writes (timezone capture +
  // email mirror) so they don't re-fire on every onAuthStateChanged emission —
  // it fires several times per sign-in (session restore, token refresh, popup),
  // and without this each emission re-issued the same fire-and-forget writes.
  // Keyed by uid so an account switch on a shared device re-runs them for the
  // new user (the debounced-boot-side-effect class, cf. OneTimeMaintenance).
  const reconciledUidRef = useRef<string | null>(null);
  // Account-switch isolation: onAuthStateChanged is not awaited by Firebase, so
  // an A callback whose reads resolve AFTER a B callback must not commit A's
  // identity-derived state. Each callback captures a monotonic epoch + the UID
  // it owns; any setState after an await is gated on both still being current.
  const authEpochRef = useRef(0);
  const activeUidRef = useRef<string | null>(null);

  // The method this session signed in with, which Login marks "Last used"
  // (signInMethod.ts); the token names it whichever path signed in. Only
  // for an account that has finished setup: a new one the person backs out
  // of ("Sign in another way") is not the account to steer them back to.
  const onboarded = profile?.onboardingComplete === true;
  useEffect(() => {
    if (!user || !onboarded) return;
    Promise.resolve()
      .then(() => user.getIdTokenResult())
      .then((token) =>
        rememberSignInMethod(signInMethodOf(token?.signInProvider))
      )
      .catch(() => {});
  }, [user, onboarded]);

  // The device's zone, kept current each time the app comes back. The server
  // reads the person's "today" from it (reminders, plan moves), and a phone
  // changes zone with its owner without the app starting again.
  const profileUid = profile?.uid ?? null;
  const savedTimezone = profile?.timezone ?? null;
  useEffect(() => {
    if (!profileUid || user?.uid !== profileUid) return;
    const uid = profileUid;
    return onAppResume(() => {
      const deviceTz = getDeviceTimezone();
      if (!deviceTz || !shouldUpdateTimezone(savedTimezone, deviceTz)) return;
      if (auth.currentUser?.uid !== uid) return;
      setProfile((current) =>
        current?.uid === uid ? { ...current, timezone: deviceTz } : current
      );
      void firestore()
        .then(({ doc, db, updateDocGuarded }) =>
          updateDocGuarded(doc(db, "users", uid), { timezone: deviceTz })
        )
        .catch((err) =>
          logger.warn("[AuthProvider] timezone refresh failed", err)
        );
    });
  }, [user?.uid, profileUid, savedTimezone]);

  // Dark mode sync — dark is the default, so a null profile (signed out /
  // still loading) and a profile without an explicit choice both resolve dark.
  // When local preference is "system", follow prefers-color-scheme live.
  useEffect(() => {
    syncDarkMode(profile?.darkMode ?? true);
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onSchemeChange = () => {
      if (readString("tropos-dark-mode") === "system") {
        syncDarkMode(profile?.darkMode ?? true);
      }
    };
    mq.addEventListener?.("change", onSchemeChange);
    return () => {
      mq.removeEventListener?.("change", onSchemeChange);
    };
  }, [profile?.darkMode]);

  // Share usage analytics (Priv1): the account's answer wins on this device.
  useAccountUsageAnalytics(profile);

  useEffect(() => {
    let isMounted = true;
    let stopSubscriptionUpdates = () => {};
    let stopHealthExportReconciler = () => {};
    let stopWatchRunSyncReconciler = () => {};

    traceBoot("Waiting for sign-in to answer");
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      if (!isMounted) return;
      const uid = firebaseUser?.uid ?? null;
      traceBoot(`Sign-in answered: ${uid ? "signed in" : "signed out"}`);

      // A queued stale callback must not invalidate the current callback's
      // generation. Reject it before incrementing the epoch.
      if ((auth.currentUser?.uid ?? null) !== uid) {
        traceBoot("Sign-in answer was out of date");
        return;
      }
      recordAuthResolved(Boolean(uid));

      stopSubscriptionUpdates();
      stopSubscriptionUpdates = () => {};
      stopHealthExportReconciler();
      stopHealthExportReconciler = () => {};
      stopWatchRunSyncReconciler();
      stopWatchRunSyncReconciler = () => {};
      const epoch = ++authEpochRef.current;
      const previousUid = activeUidRef.current;
      // Streams kept open for a tab opened again belong to one account.
      dropLingeringStreams(uid);

      // True only while THIS callback still owns the account — same epoch,
      // same active uid, and Firebase's current user still matches. Every
      // post-await state mutation is gated on it, so a stale A callback that
      // resolves after a B switch returns silently.
      const isCurrent = () =>
        isMounted &&
        authEpochRef.current === epoch &&
        activeUidRef.current === uid &&
        (auth.currentUser?.uid ?? null) === uid;

      activeUidRef.current = uid;
      // Never leave the prior account visible while native account data is
      // being cleared. Same-UID token refresh keeps the rendered profile.
      if (previousUid !== uid) {
        invalidatePushTokenLifecycle();
        setUser(null);
        setProfile(null);
        setProfileReadFailed(false);
        setLoading(true);
      }
      // The run history the run placings hold is the outgoing account's:
      // let go of it on a sign-out or a switch, however it came about.
      // Loaded only then, so it stays off the cold start.
      if (previousUid !== null && previousUid !== uid) {
        void import("./runPlacingHistory")
          .then(({ forgetPlacingHistory }) => forgetPlacingHistory())
          .catch(() => {});
        void Promise.allSettled([
          import("./customExercises").then((m) =>
            m.resetCustomExercisesCache()
          ),
          import("./crossTraining").then((m) => m.resetCrossTrainingCache()),
          import("./customIntervals").then((m) =>
            m.resetCustomIntervalsCache()
          ),
          import("./shoeRotation").then((m) => m.resetShoeRolesCache()),
        ]);
      }
      // The Watch bridge can retain an active run, pending controls and raw
      // heart rate while the web view is suspended. Clear those native values
      // before another account is exposed to the React tree. The bridge keeps
      // a same-UID preference across a normal app restart, but sign-out or an
      // externally driven account switch disables the prior account's Watch.
      setWatchAccountCleanup(null);
      const watchOwner = watchAccountRef.current;
      if (watchOwner !== uid && isNativePlatform()) {
        traceBoot("Clearing the last account’s Watch run");
        for (;;) {
          try {
            await clearOutgoingWatchAccount(uid, watchOwner, isCurrent);
            break;
          } catch (error) {
            // Off the release the cleanup is best effort and never throws.
            if (!CONNECTED_TRAINING_RELEASED) break;
            // A Watch holding the outgoing session cannot be exposed under a
            // different signed-in account: keep the next account behind the
            // loading gate, and let the person try again.
            logger.error("[AuthProvider] Watch account cleanup failed", error);
            if (!isCurrent()) return;
            await new Promise<void>((retry) =>
              setWatchAccountCleanup({ retry })
            );
            if (!isCurrent()) return;
            setWatchAccountCleanup(null);
          }
        }
        if (!isCurrent()) return;
        watchAccountRef.current = uid;
        traceBoot("Watch run cleared");
      }
      setUser(firebaseUser);
      // This device has had an account: the signed-out screen greets the
      // person as returning, not as new (Login's welcome screen).
      if (firebaseUser) writeString(SIGNED_IN_BEFORE_KEY, "1");
      // Track the current UID on errorReporting so the Firestore sink
      // writes critical errors under the correct user doc. Null clears it
      // on sign-out so orphaned errors don't leak to a stale UID.
      setErrorReportingUid(uid);

      // Export reconciliation belongs to one signed-in account at a time.
      // The runner itself checks auth.currentUser before touching a queued
      // workout, and this epoch guard prevents a late import from starting a
      // previous account's runner after an account switch.
      if (uid && isNativePlatform()) {
        void import("./healthWorkoutExport")
          .then((module) => {
            if (isCurrent())
              stopHealthExportReconciler =
                module.startHealthExportReconciler(uid);
          })
          .catch((err) =>
            logger.warn("[AuthProvider] Health export runner unavailable", err)
          );
        void import("./watchRunSyncStatus")
          .then((module) => {
            if (isCurrent())
              stopWatchRunSyncReconciler =
                module.startWatchRunSyncReconciler(uid);
          })
          .catch((err) =>
            logger.warn("[AuthProvider] Watch sync runner unavailable", err)
          );
      }

      if (firebaseUser) {
        // Cache-first paint (mirrors useProgram's programState read). A plain
        // getDoc is server-first when online — it only falls back to IndexedDB
        // when offline — so a returning user waits a full network round-trip to
        // boot the whole app even though their profile is already cached. Read
        // the cached profile first and unblock the app shell immediately, then
        // the authoritative server read below reconciles. Pure paint:
        // hydrateProfile does no writes, and the timezone-capture write stays
        // on the server branch only so it isn't double-fired.
        /* Inside `if (firebaseUser)`, so a profile exists to read. */
        traceBoot("Loading Firestore");
        const {
          doc,
          getDoc,
          getDocFromCache,
          onSnapshot,
          updateDocGuarded,
          db,
        } = await firestore();
        try {
          const cachedDoc = await getDocFromCache(
            doc(db, "users", firebaseUser.uid)
          );
          if (!isCurrent()) return;
          if (cachedDoc.exists()) {
            const cachedProfile = hydrateProfile(
              firebaseUser.uid,
              cachedDoc.data()
            );
            setProfile(cachedProfile);
            syncDarkMode(cachedProfile.darkMode);
            setLoading(false);
            recordProfileReady("cache");
          }
        } catch {
          // Cache miss / persistence unavailable — fall through to the server
          // read exactly as before. No regression on the fresh / cold path.
        }

        try {
          traceBoot("Reading the profile");
          const profileDoc = await getDoc(doc(db, "users", firebaseUser.uid));
          traceBoot("Profile read");
          if (!isCurrent()) return;
          setProfileReadFailed(false);

          if (profileDoc.exists()) {
            const data = profileDoc.data();
            const safeProfile = hydrateProfile(firebaseUser.uid, data);
            setProfile(safeProfile);
            syncDarkMode(safeProfile.darkMode);
            recordProfileReady("server");
            // Boot reconciliation writes — run at most once per uid per session
            // (onAuthStateChanged fires several times per sign-in; without the
            // guard each emission re-issued these).
            if (reconciledUidRef.current !== firebaseUser.uid) {
              reconciledUidRef.current = firebaseUser.uid;
              // #962 — capture the device timezone so the server has a non-null
              // tz to schedule time-sensitive pushes against (and to fix
              // scan-quota day-keying). Fire-and-forget; idempotent.
              const deviceTz = getDeviceTimezone();
              if (shouldUpdateTimezone(safeProfile.timezone, deviceTz)) {
                updateDocGuarded(doc(db, "users", firebaseUser.uid), {
                  timezone: deviceTz,
                }).catch((err) =>
                  logger.warn("[AuthProvider] timezone capture failed", err)
                );
              }
              // An email change lands out of band (the person taps the link
              // in the new inbox, often on another device). Once Auth carries
              // the address this device noted, the change has landed and
              // Login has nothing left to explain. The address is Auth's
              // alone: the profile keeps no copy of it (App1 Q21).
              if (emailChangeLanded(firebaseUser.email)) clearEmailChange();
              // The retired structured run mode (App1 Q25), read as free
              // running above, is stored as it too, so a later write that
              // compares the profile against the store finds them alike.
              // Same fire-and-forget shape as the timezone capture above.
              if (isRetiredRunMode(data.runMode)) {
                updateDocGuarded(doc(db, "users", firebaseUser.uid), {
                  runMode: "freeform",
                }).catch((err) =>
                  logger.warn("[AuthProvider] run mode repair failed", err)
                );
              }
            }
          } else {
            setProfile(null);
          }
        } catch (err) {
          if (!isCurrent()) return;
          logger.error("[AuthProvider] Failed to load profile", err);
          /* A read that failed is not a profile that is missing. Clearing
             the profile here would send a signed-in account to setup: on a
             first read with no connection, and also mid-session, since
             every token refresh comes back through here. Finishing setup
             replaces the programme (completeOnboarding). Keep the copy this
             account already shows, from the device's cache or an earlier
             read; with none, `profileLoad` says "failed" and the app offers
             a retry. */
          setProfileReadFailed(true);
          setProfile((previous) => (previous?.uid === uid ? previous : null));
        }

        if (!isCurrent()) return;
        // A native purchase or restore does not navigate/restart AuthProvider.
        // The sync callable and the delayed-webhook fallback both write this
        // document, so listen once per account instead of leaving each paywall
        // to refresh (and potentially read before the webhook arrives).
        stopSubscriptionUpdates = onSnapshot(
          doc(db, "users", firebaseUser.uid),
          { includeMetadataChanges: true },
          (snapshot) => {
            if (
              !isCurrent() ||
              !snapshot.exists() ||
              snapshot.metadata.fromCache ||
              snapshot.metadata.hasPendingWrites
            )
              return;
            const data = snapshot.data();
            setProfile((previous) =>
              isCurrent() && previous?.uid === uid
                ? mergeSubscriptionProfile(previous, data)
                : previous
            );
          },
          (err) => {
            if (isCurrent())
              logger.warn("[AuthProvider] Subscription updates failed", err);
          }
        );
      } else {
        // No signed-in user (Login screen) — apply the dark default.
        setProfile(null);
        setProfileReadFailed(false);
        syncDarkMode(true);
      }

      if (isCurrent()) {
        traceBoot("Ready");
        setLoading(false);
      }
    });

    return () => {
      isMounted = false;
      authEpochRef.current += 1;
      activeUidRef.current = null;
      stopSubscriptionUpdates();
      stopHealthExportReconciler();
      stopWatchRunSyncReconciler();
      unsubscribe();
    };
  }, []);

  // Packet 17/19 — revoke the outgoing account's device/push state (server
  // release + local run/draft cleanup) BEFORE any app-controlled credential
  // replacement, while account A is still authenticated. A failed server
  // release throws → the credential-changing call never runs, so A stays signed
  // in and the user can retry rather than risk handing A's device binding to B.
  const revokeOutgoingAccountDeviceState =
    useCallback(async (): Promise<void> => {
      const outgoingUid = auth.currentUser?.uid;
      if (!outgoingUid) return;
      invalidatePushTokenLifecycle();
      const { stopListeningForForegroundPush, unregisterDeviceToken } =
        await import("@/lib/pushNotifications");
      stopListeningForForegroundPush();
      await waitForPendingPushRegistration(outgoingUid);
      await unregisterDeviceToken(outgoingUid);
      if (isNativePlatform()) {
        const { clearWatchRunAccountState } = await import("./watchRunBridge");
        await clearWatchRunAccountState();
        // The Home Screen and Lock Screen widgets show the outgoing
        // account's day until the next one's Home is drawn: take it off.
        // Best effort, and it never throws.
        const { clearHomeWidgets } = await import("./homeWidgets");
        await clearHomeWidgets();
      }
      const [{ clearStoredRun }, { clearWorkoutDraft }] = await Promise.all([
        import("@/lib/runResumeStorage"),
        import("@/hooks/useWorkoutDraft"),
      ]);
      clearStoredRun(outgoingUid);
      clearWorkoutDraft(outgoingUid);
      await Promise.allSettled([
        import("./customExercises").then((m) => m.resetCustomExercisesCache()),
        import("./crossTraining").then((m) => m.resetCrossTrainingCache()),
        import("./customIntervals").then((m) => m.resetCustomIntervalsCache()),
        import("./shoeRotation").then((m) => m.resetShoeRolesCache()),
      ]);
      await cancelOutgoingAccountReminders();
    }, []);

  const signIn = useCallback(
    async (email: string, password: string) => {
      await revokeOutgoingAccountDeviceState();
      await signInWithEmailAndPassword(auth, email, password);
      clearEmailChange();
    },
    [revokeOutgoingAccountDeviceState]
  );

  // Create the main user doc AND the cross-user-readable public profile doc
  // in a single batch so a half-landed create can't leak a user with no
  // public projection. Shared by email signup, Google, and Apple flows.
  const writeNewProfileDocs = async (uid: string, newProfile: UserProfile) => {
    const { doc, writeBatch, serverTimestamp, db } = await firestore();
    const batch = writeBatch(db);
    batch.set(doc(db, "users", uid), {
      ...newProfile,
      createdAt: serverTimestamp(),
    });
    batch.set(doc(db, "users", uid, "public", "profile"), {
      uid,
      displayName: newProfile.displayName || null,
      photoURL: newProfile.photoURL ?? null,
      /* photoStoragePath tracks the user's currently-active
         self-uploaded photo path so the next upload can delete the
         prior blob. Null for new users (or OAuth users seeded with an
         external photoURL — Google/Apple host those, we don't track
         a path). The rule constrains this to `profile-photos/{uid}/.*`. */
      photoStoragePath: null,
      athleteType: newProfile.athleteType,
      currentStreak: 0,
      longestStreak: 0,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  };

  const signUp = useCallback(
    async (email: string, password: string) => {
      await revokeOutgoingAccountDeviceState();
      const cred = await createUserWithEmailAndPassword(auth, email, password);
      const uid = cred.user.uid;
      const newProfile = createDefaultProfile(uid, "");
      // Always finish creating the account's docs; only gate local state +
      // analytics attribution if the credential is no longer current.
      // The account exists once the credential does. A profile write that
      // fails here is put right by setup, whose server call writes the
      // profile (completeOnboarding); stopping at it skipped the
      // verification email and the sign-up event, and told the person the
      // sign-up had failed while signing them in.
      let profileWritten = true;
      try {
        await writeNewProfileDocs(uid, newProfile);
      } catch (err) {
        profileWritten = false;
        logger.error("Signup profile write failed; setup writes it", err);
      }
      if (auth.currentUser?.uid !== uid) return;
      if (profileWritten) setProfile(newProfile);
      trackLifecycle("account_created", { method: "email" });
      // The verification link goes out now, so it is waiting in the inbox
      // by the time the plan is made; onboarding no longer stops for it.
      // A failed send is not the sign-up's failure: Home's verify notice
      // and Settings → Account both offer Resend.
      void import("@/lib/accountSecurity")
        .then(({ sendInitialVerificationEmail }) =>
          sendInitialVerificationEmail(uid)
        )
        .catch((err) => logger.warn("Signup verification email not sent", err));
    },
    [revokeOutgoingAccountDeviceState]
  );

  /* Shared post-credential handling for the OAuth flows (Google, Apple).
     Identical for new + existing accounts across providers — the only
     per-platform difference is HOW the UserCredential is obtained (web
     popup vs native plugin), which the callers below handle. New accounts
     seed photoURL from the identity (Google CDN URLs / null for Apple — the
     Firestore rule gates which hosts it accepts); the user can override
     later via the Settings upload flow. */
  /* Stable useCallback (audit batch 4): closes only over the stable
     setProfile setter + module-level helpers, so [] deps are truthful.
     Stability lets signInWithGoogle/Apple and the redirect effect list
     it as a real dependency instead of suppressing the lint rule. */
  const finishOAuthSignIn = useCallback(
    async (cred: UserCredential, method: "google" | "apple") => {
      const uid = cred.user.uid;
      const { doc, getDoc, db } = await firestore();
      const profileDoc = await getDoc(doc(db, "users", uid));

      if (!profileDoc.exists()) {
        const newProfile = createDefaultProfile(
          uid,
          cred.user.displayName || "",
          cred.user.photoURL || null
        );
        // Finish creating the new Auth account's docs even if the UI switched,
        // so it isn't left half-initialized; only gate local state/analytics.
        await writeNewProfileDocs(uid, newProfile);
        if (auth.currentUser?.uid !== uid) return;
        setProfile(newProfile);
        trackLifecycle("account_created", { method });
      } else {
        if (auth.currentUser?.uid !== uid) return;
        const data = profileDoc.data();
        setProfile(hydrateProfile(uid, data, cred.user.displayName ?? ""));
      }
    },
    []
  );

  const signInWithGoogle = useCallback(async () => {
    /* Native (Capacitor) can't use the web popup — the redirect returns to
       capacitor://localhost, not a Firebase authorized domain — so it drives
       the native Google sheet and completes with the returned credential. */
    if (isNativePlatform()) {
      traceBoot("Google: opening the account picker");
      const credential = await getGoogleCredentialNative();
      traceBoot("Google: account chosen");
      await revokeOutgoingAccountDeviceState();
      const cred = await traceSignIn(signInWithCredential(auth, credential));
      await finishOAuthSignIn(cred, "google");
      return;
    }
    const provider = new GoogleAuthProvider();
    await revokeOutgoingAccountDeviceState();
    /* Mobile browsers block signInWithPopup — iOS Safari's storage
       partitioning kills the popup→opener channel, so the popup throws
       auth/internal-error (what surfaced on phones as "Sign-in is
       temporarily unavailable"). Firebase's own guidance is redirect on
       mobile. Since the app is served from its own authDomain
       (…firebaseapp.com), the redirect handler is same-origin, so ITP
       doesn't break it. Desktop keeps the popup (no full reload). The
       redirect resolves on return via the getRedirectResult effect below. */
    if (preferAuthRedirect()) {
      await signInWithRedirect(auth, provider);
      return;
    }
    try {
      const cred = await signInWithPopup(auth, provider);
      await finishOAuthSignIn(cred, "google");
    } catch (err) {
      if (isRecoverablePopupError(err)) {
        await signInWithRedirect(auth, provider);
        return;
      }
      throw err;
    }
  }, [finishOAuthSignIn, revokeOutgoingAccountDeviceState]);

  const signInWithApple = useCallback(async () => {
    if (isNativePlatform()) {
      traceBoot("Apple: opening the sign-in sheet");
      const { credential, displayName } = await getAppleSignInNative();
      traceBoot("Apple: account chosen");
      await revokeOutgoingAccountDeviceState();
      const cred = await traceSignIn(signInWithCredential(auth, credential));
      // The name Apple shares on the first sign-in, kept before the new
      // profile is made from the account. Never over a name it has.
      if (displayName && !cred.user.displayName) {
        try {
          await updateAuthProfile(cred.user, { displayName });
        } catch (err) {
          logger.warn("Keeping the Apple name on the account failed", err);
        }
      }
      await finishOAuthSignIn(cred, "apple");
      return;
    }
    const provider = new OAuthProvider("apple.com");
    provider.addScope("email");
    provider.addScope("name");
    await revokeOutgoingAccountDeviceState();
    // Same mobile-popup problem as Google — redirect on mobile web.
    if (preferAuthRedirect()) {
      await signInWithRedirect(auth, provider);
      return;
    }
    try {
      const cred = await signInWithPopup(auth, provider);
      await finishOAuthSignIn(cred, "apple");
    } catch (err) {
      if (isRecoverablePopupError(err)) {
        await signInWithRedirect(auth, provider);
        return;
      }
      throw err;
    }
  }, [finishOAuthSignIn, revokeOutgoingAccountDeviceState]);

  /* Complete a mobile-web OAuth redirect. signInWithRedirect navigates the
     page away; on return the SDK restores the pending credential here. New
     users get their profile doc created via finishOAuthSignIn exactly like
     the popup path (onAuthStateChanged only READS a profile — it would set
     null for a brand-new OAuth user whose doc doesn't exist yet). Runs once
     on mount; a null result means there was no pending redirect.

     Not inside the iPhone app: it signs in natively (nativeAuth.ts) and
     never redirects, and its Auth has no popup/redirect resolver
     (firebaseApp.ts), so asking throws auth/argument-error on every
     launch, which errorReporting then files as a real error. */
  useEffect(() => {
    if (isNativePlatform()) return;
    let cancelled = false;
    getRedirectResult(auth)
      .then((result) => {
        if (cancelled || !result) return;
        const method =
          result.providerId && result.providerId.includes("apple")
            ? "apple"
            : "google";
        return finishOAuthSignIn(result, method);
      })
      .catch((err) => {
        traceBoot(
          `Redirect result: ${err instanceof Error ? err.message : String(err)}`
        );
        logger.error("[AuthProvider] OAuth redirect sign-in failed", err);
      });
    return () => {
      cancelled = true;
    };
    // finishOAuthSignIn is a stable useCallback, so this still fires once
    // per app boot — but the dependency is now declared, not suppressed.
  }, [finishOAuthSignIn]);

  const resetPassword = useCallback(async (email: string) => {
    /* Routed through the server callable, NOT the client
       sendPasswordResetEmail: the client SDK refuses OAuth-only accounts
       (no Firebase password to reset) and fails SILENTLY under enumeration
       protection — the dead end a Google user hit. The callable mints the
       link via the Admin SDK (works for any account) and emails it via
       Resend, so a Google/Apple user can set a password. Matches Spotify /
       MyFitnessPal. Native uses the same callable. */
    const [{ httpsCallable }, { getFirebaseFunctions }] = await Promise.all([
      import("firebase/functions"),
      import("./firebaseFunctions"),
    ]);
    const fn = httpsCallable<{ email: string }, { ok: boolean }>(
      getFirebaseFunctions(),
      "sendPasswordResetLinkCallable"
    );
    await fn({ email: email.trim() });
  }, []);

  /* Which sign-in methods an email is registered with (e.g. ["google.com"]
     or ["password"]). Lets the UI steer a Google/Apple-only account to the
     right button instead of a doomed password attempt / reset. Returns []
     on any error — and NOTE Firebase's Email-Enumeration-Protection returns
     [] for every email when enabled, so callers must treat [] as "unknown",
     never "no account". */
  const fetchSignInMethods = useCallback(async (email: string) => {
    try {
      return await fetchSignInMethodsForEmail(auth, email.trim());
    } catch {
      return [];
    }
  }, []);

  const signOutUser = useCallback(async () => {
    // Push privacy invariant (packets 17/19): revoke this device's token via
    // the server release BEFORE signing out, while account A is still
    // authenticated. Fail-closed — a failed remote release throws and blocks
    // sign-out, so the user stays on A and retries rather than handing A's
    // device binding to the next account. Also wipes A's run/draft state.
    await revokeOutgoingAccountDeviceState();
    // Clear the device's copy of what this account read only once none of
    // its writes is still waiting to go up: clearing drops them.
    const clearCache = await outgoingWritesSettled();
    if (clearCache) setLeavingForReload(true);
    try {
      await firebaseSignOut(auth);
    } catch (err) {
      setLeavingForReload(false);
      throw err;
    }
    setProfile(null);
    // The person chose to leave, so they know where an email change is
    // going; the next person on this device should not be shown it.
    clearEmailChange();
    // Nor setup's answers given signed out on it, which carry a person's
    // agreement to store health details (A6).
    setupSignedOut();
    // Nor that the analytics line was shown: the next person has not met
    // it, so nothing goes to Google until they do.
    forgetAnalyticsNoticeShown();
    // Reset to the DARK default so the next user starts dark unless their
    // Firestore profile explicitly says light. (Clearing the stored key lets
    // init.js / the next profile load own the value; the signed-out auth
    // listener also re-applies the dark default.)
    document.documentElement.classList.add("dark");
    remove("tropos-dark-mode");
    if (clearCache) reloadToClearFirestoreCache();
  }, [revokeOutgoingAccountDeviceState]);

  const updateProfile = useCallback(
    async (
      data: Partial<UserProfile>,
      options?: UpdateProfileOptions
    ): Promise<UpdateProfileResult> => {
      if (!user) return { ok: false, error: new Error("not-authenticated") };
      // Capture the identity this write belongs to; a render-captured callback
      // that's already stale (account switched) must not proceed.
      const writeUid = user.uid;
      if (
        auth.currentUser?.uid !== writeUid ||
        activeUidRef.current !== writeUid
      ) {
        return { ok: false, error: new Error("stale-auth-context") };
      }
      let writeData = data;
      if (!options?.allowProtected) {
        writeData = Object.fromEntries(
          Object.entries(data).filter(
            ([key]) => !(PROTECTED_FIELDS as readonly string[]).includes(key)
          )
        ) as Partial<UserProfile>;
      }
      const remove = (options?.remove ?? []).filter(
        (key) =>
          options?.allowProtected ||
          !(PROTECTED_FIELDS as readonly string[]).includes(key)
      );

      // If any publicly-mirrored field is in the patch, commit both writes in a
      // single batch so the main user doc and the public projection never drift.
      const publicPatch: Record<string, unknown> = {};
      for (const key of PUBLIC_MIRRORED_FIELDS) {
        if (key in writeData) {
          const value = (writeData as Record<string, unknown>)[key];
          publicPatch[key] = value ?? null;
        } else if (remove.includes(key)) {
          publicPatch[key] = null;
        }
      }
      /* When displayName is in the patch, also write displayNameLower —
       a normalised lowercase mirror used by searchUsers for case-
       insensitive prefix matching. Without this field, searches like
       "myl" for "Myles" miss because Firestore's range queries are
       case-sensitive. The public profile gets the field written
       alongside displayName so the two are committed atomically. */
      if ("displayName" in writeData) {
        const dn = (writeData as Record<string, unknown>)["displayName"];
        publicPatch["displayNameLower"] =
          typeof dn === "string" ? dn.toLowerCase() : null;
      }

      // PR G (audit P1 #7): returns `{ ok }` so callers can revert
      // optimistic UI on failure. The toast is still surfaced by
      // default (most callers want it) — opt-in `throwOnError` for
      // call sites that want to handle the error themselves.
      try {
        const { doc, writeBatch, setDocGuarded, db, deleteField } =
          await firestore();
        const docData =
          remove.length > 0
            ? {
                ...writeData,
                ...Object.fromEntries(
                  remove.map((key) => [key, deleteField()])
                ),
              }
            : writeData;
        let write: Promise<void>;
        if (Object.keys(publicPatch).length > 0) {
          // Strip undefined from both writes — Firestore rejects any doc
          // containing an explicit `undefined` outright. The non-batch
          // path below routes through setDocGuarded which strips for
          // free; the batch path has no guarded equivalent, so apply the
          // same firestoreWrite sanitiser (stripUndefined) by hand here.
          const batch = writeBatch(db);
          batch.set(doc(db, "users", writeUid), stripUndefined(docData), {
            merge: true,
          });
          batch.set(
            doc(db, "users", writeUid, "public", "profile"),
            stripUndefined(publicPatch),
            { merge: true }
          );
          write = batch.commit();
        } else {
          write = setDocGuarded(doc(db, "users", writeUid), docData, {
            merge: true,
          });
        }
        // Offline the write is on the device and goes up on reconnect, but
        // its promise waits for the server, so every Settings save spun
        // until then (settleWrite.ts). Offline it counts as made; a refusal
        // once back online is said then.
        await settleWrite(write, {
          label: "auth.updateProfile",
          onLateFailure: () => {
            if (auth.currentUser?.uid !== writeUid) return;
            toast.error(
              "A change you made offline couldn’t be saved. Check your settings.",
              { id: "update-profile-error" }
            );
          },
        });

        // The remote write for A is committed and NOT rolled back — only stale
        // LOCAL hydration + theme mutation are suppressed if B is now current.
        if (
          auth.currentUser?.uid !== writeUid ||
          activeUidRef.current !== writeUid
        ) {
          return { ok: true };
        }
        setProfile((prev) => {
          if (!prev || prev.uid !== writeUid) return prev;
          const updated = { ...prev, ...data };
          for (const key of remove) delete updated[key];
          if ("darkMode" in data) syncDarkMode(updated.darkMode);
          return updated;
        });

        return { ok: true };
      } catch (err) {
        // Preserve throwOnError semantics. Otherwise, don't route A's failed
        // op through B's error identity / toast once B is current.
        if (options?.throwOnError) throw err;
        if (
          auth.currentUser?.uid !== writeUid ||
          activeUidRef.current !== writeUid
        ) {
          return { ok: false, error: err };
        }
        logger.error("[auth] updateProfile failed", err);
        // Stable toast ID collapses bursts (e.g. rapid Settings toggles) into
        // a single visible message.
        toast.error("Couldn’t save your settings. Try again.", {
          id: "update-profile-error",
        });
        return { ok: false, error: err };
      }
    },
    [user]
  );

  const updateShareDefaults = useCallback(
    async (answers: ShareDefaults): Promise<UpdateProfileResult> => {
      if (!user) return { ok: false, error: new Error("not-authenticated") };
      const writeUid = user.uid;
      if (
        auth.currentUser?.uid !== writeUid ||
        activeUidRef.current !== writeUid
      ) {
        return { ok: false, error: new Error("stale-auth-context") };
      }
      const fields = shareDefaultFields(answers);
      const types = (["run", "workout"] as const).filter(
        (type) => answers[type] !== undefined
      );
      if (types.length === 0) return { ok: true };
      const currentProfile = profileRef.current;
      const before =
        currentProfile?.uid === writeUid
          ? currentProfile.shareDefaults
          : undefined;

      // Shown before the write settles.
      setProfile((prev) => {
        if (!prev || prev.uid !== writeUid) return prev;
        const kept =
          prev.shareDefaults && typeof prev.shareDefaults === "object"
            ? prev.shareDefaults
            : {};
        const next: ShareDefaults = { ...kept };
        for (const type of types) next[type] = answers[type];
        return { ...prev, shareDefaults: next };
      });
      try {
        const { doc, updateDocGuarded, db } = await firestore();
        await updateDocGuarded(doc(db, "users", writeUid), fields);
        return { ok: true };
      } catch (err) {
        if (
          auth.currentUser?.uid !== writeUid ||
          activeUidRef.current !== writeUid
        ) {
          return { ok: false, error: err };
        }
        // Back to what was there, for each type nothing has changed since.
        setProfile((prev) => {
          if (!prev || prev.uid !== writeUid) return prev;
          const next: ShareDefaults = { ...prev.shareDefaults };
          let reverted = false;
          for (const type of types) {
            if (next[type] !== answers[type]) continue;
            const was = before?.[type];
            if (was === undefined) delete next[type];
            else next[type] = was;
            reverted = true;
          }
          return reverted ? { ...prev, shareDefaults: next } : prev;
        });
        logger.error("[auth] updateShareDefaults failed", err);
        toast.error("Couldn’t save your settings. Try again.", {
          id: "update-profile-error",
        });
        return { ok: false, error: err };
      }
    },
    [user]
  );

  const refreshProfile = useCallback(
    async (options?: {
      until?: (data: Record<string, unknown>) => boolean;
    }) => {
      const currentUser = auth.currentUser;
      if (!currentUser) return;
      // Capture identity BEFORE the await; never re-read auth.currentUser after
      // it to stamp a snapshot fetched under a different UID. If the account
      // switched during the read, drop A's snapshot rather than hydrate it as B.
      const uid = currentUser.uid;
      const { doc, getDoc, db } = await firestore();
      const ref = doc(db, "users", uid);
      let snap = await getDoc(ref);
      // A write just made may not be in the first read yet (see `until`).
      for (
        let attempt = 1;
        options?.until &&
        attempt < PROFILE_REFRESH_ATTEMPTS &&
        auth.currentUser?.uid === uid &&
        !(
          snap.exists() && options.until(snap.data() as Record<string, unknown>)
        );
        attempt++
      ) {
        await new Promise((resolve) =>
          setTimeout(resolve, PROFILE_REFRESH_WAIT_MS)
        );
        snap = await getDoc(ref);
      }
      if (auth.currentUser?.uid !== uid) return;
      // The read answered, with a profile or without one: the retry screen's
      // "Try again" lands here, and a new account then goes on to setup.
      setProfileReadFailed(false);
      if (snap.exists()) {
        setProfile(
          hydrateProfile(
            uid,
            snap.data() as Record<string, unknown>,
            currentUser.displayName ?? ""
          )
        );
      }
    },
    []
  );

  // Stable identity for the Provider value — every consumer that
  // calls useAuth() depends on this. An inline object literal would
  // get a fresh reference on every AuthProvider render, forcing the
  // whole app subtree to re-render even when nothing observable
  // changed. The deps cover every field the value object exposes.
  // All public credential changes share the push barrier, including a failed
  // sign-out or cancelled sign-in that leaves the same uid signed in.
  const credentialActions = useMemo(
    () => ({
      signIn: (email: string, password: string) =>
        withPushTokenLifecycleTransition(() => signIn(email, password)),
      signUp: (email: string, password: string) =>
        withPushTokenLifecycleTransition(() => signUp(email, password)),
      signInWithGoogle: () =>
        withPushTokenLifecycleTransition(signInWithGoogle),
      signInWithApple: () => withPushTokenLifecycleTransition(signInWithApple),
      signOut: () => withPushTokenLifecycleTransition(signOutUser),
    }),
    [signIn, signUp, signInWithGoogle, signInWithApple, signOutUser]
  );

  /* A phone still signed in to an account deleted elsewhere hears from
     Firestore that the profile is missing before Auth says the account is
     gone, and opened on setup. An account opened from the phone's store is
     not without a profile until its check is over. */
  const unchecked = useSessionUnchecked(user?.uid);
  const waiting =
    loading ||
    leavingForReload ||
    (unchecked && !profile && !profileReadFailed);

  const profileLoad: ProfileLoad = waiting
    ? "loading"
    : profile
      ? "ready"
      : user && profileReadFailed
        ? "failed"
        : "missing";

  /* The launch's check of the stored session changes the account in place
     (`authLaunch.ts`): draw what reads its address or its verification
     again, and settle an email change the check has just shown landed. */
  const [accountChecks, setAccountChecks] = useState(0);
  useEffect(
    () =>
      onStoredSessionChanged(() => {
        if (emailChangeLanded(auth.currentUser?.email ?? null))
          clearEmailChange();
        setAccountChecks((n) => n + 1);
      }),
    []
  );

  const identityValue = useMemo<AuthIdentityContextType>(
    () => ({
      user,
      loading: waiting,
      profileLoad,
      watchAccountCleanup,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `accountChecks` stands for what the check changed inside `user`
    [user, accountChecks, waiting, profileLoad, watchAccountCleanup]
  );

  const actionsValue = useMemo<AuthActionsContextType>(
    () => ({
      ...credentialActions,
      resetPassword,
      fetchSignInMethods,
      updateProfile,
      updateShareDefaults,
      refreshProfile,
    }),
    [
      credentialActions,
      resetPassword,
      fetchSignInMethods,
      updateProfile,
      updateShareDefaults,
      refreshProfile,
    ]
  );

  const value = useMemo(
    () => ({
      user,
      profile,
      profileLoad,
      loading: waiting,
      ...credentialActions,
      resetPassword,
      fetchSignInMethods,
      updateProfile,
      updateShareDefaults,
      refreshProfile,
      watchAccountCleanup,
    }),
    [
      user,
      profile,
      profileLoad,
      waiting,
      credentialActions,
      resetPassword,
      fetchSignInMethods,
      updateProfile,
      updateShareDefaults,
      refreshProfile,
      watchAccountCleanup,
    ]
  );

  // Memoised on the uid alone — this is the whole point of the second
  // context. `children` is a stable prop reference across AuthProvider's own
  // re-renders, so when only `value` changes React re-renders this Provider
  // but bails out of the subtree, and uid/identity/actions consumers stay put.
  const uid = user?.uid ?? null;

  return (
    <AuthContext.Provider value={value}>
      <AuthIdentityContext.Provider value={identityValue}>
        <AuthActionsContext.Provider value={actionsValue}>
          <AuthProfileStoreContext.Provider value={profileStore}>
            <AuthUidContext.Provider value={uid}>
              {children}
            </AuthUidContext.Provider>
          </AuthProfileStoreContext.Provider>
        </AuthActionsContext.Provider>
      </AuthIdentityContext.Provider>
    </AuthContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const ctx = use(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}

/**
 * Auth identity (`user`, `loading`, `watchAccountCleanup`) decoupled from
 * `profile`. Consumers do not re-render on `updateProfile()` or
 * `refreshProfile()` writes.
 */
// eslint-disable-next-line react-refresh/only-export-components
export function useAuthIdentity(): AuthIdentityContextType {
  const ctx = use(AuthIdentityContext);
  if (!ctx) throw new Error("useAuthIdentity must be used within AuthProvider");
  return ctx;
}

/**
 * The signed-in Firebase `User` object, decoupled from `profile` mutations.
 * Prefer `useUid()` when only the uid string is needed; use `useAuthUser()`
 * when you need `user.email`, `user.emailVerified`, `user.getIdToken`, or
 * `user`'s object identity without re-rendering on profile writes.
 */
// eslint-disable-next-line react-refresh/only-export-components
export function useAuthUser(): User | null {
  return useAuthIdentity().user;
}

/**
 * Auth and profile mutation callbacks (`signIn`, `signOut`, `updateProfile`,
 * `updateShareDefaults`, `refreshProfile`, …), decoupled from `profile`
 * reads so action-only consumers never re-render when profile fields change.
 */
// eslint-disable-next-line react-refresh/only-export-components
export function useAuthActions(): AuthActionsContextType {
  const ctx = use(AuthActionsContext);
  if (!ctx) throw new Error("useAuthActions must be used within AuthProvider");
  return ctx;
}

/**
 * Subscribes to a narrow derived slice of `UserProfile` via
 * `useSyncExternalStore`. The calling component only re-renders when
 * `isEqual(prevSlice, nextSlice)` returns `false` — unrelated `updateProfile`
 * writes (water, weight, settings, streak, …) bail out with zero re-render.
 */
// eslint-disable-next-line react-refresh/only-export-components
export function useProfileSelector<T>(
  selector: (profile: UserProfile | null) => T,
  isEqual: (a: T, b: T) => boolean = Object.is
): T {
  const store = use(AuthProfileStoreContext);
  if (!store)
    throw new Error("useProfileSelector must be used within AuthProvider");
  const cacheRef = useRef<{ initialized: boolean; value: T }>({
    initialized: false,
    value: undefined as T,
  });
  const getSelected = useCallback(() => {
    const next = selector(store.getSnapshot());
    if (cacheRef.current.initialized && isEqual(cacheRef.current.value, next)) {
      return cacheRef.current.value;
    }
    cacheRef.current = { initialized: true, value: next };
    return next;
  }, [store, selector, isEqual]);
  return useSyncExternalStore(store.subscribe, getSelected, getSelected);
}

const NOOP_SUBSCRIBE = () => () => {};

/**
 * Like `useProfileSelector`, but returns `selector(null)` when rendered outside
 * `AuthProvider` (e.g., standalone hook unit tests) instead of throwing.
 */
// eslint-disable-next-line react-refresh/only-export-components
export function useOptionalProfileSelector<T>(
  selector: (profile: UserProfile | null) => T,
  isEqual: (a: T, b: T) => boolean = Object.is
): T {
  const store = use(AuthProfileStoreContext);
  const cacheRef = useRef<{ initialized: boolean; value: T }>({
    initialized: false,
    value: undefined as T,
  });
  const subscribe = store ? store.subscribe : NOOP_SUBSCRIBE;
  const getSelected = useCallback(() => {
    const next = selector(store ? store.getSnapshot() : null);
    if (cacheRef.current.initialized && isEqual(cacheRef.current.value, next)) {
      return cacheRef.current.value;
    }
    cacheRef.current = { initialized: true, value: next };
    return next;
  }, [store, selector, isEqual]);
  return useSyncExternalStore(subscribe, getSelected, getSelected);
}

/**
 * The signed-in uid, or `null` when signed out.
 *
 * Prefer this over `useAuth().user?.uid` wherever the uid is all you need —
 * it subscribes to `AuthUidContext`, so profile writes don't re-render the
 * caller. Reach for `useAuth()` when you need the profile, the `User` object
 * itself, or any of the auth actions.
 */
// eslint-disable-next-line react-refresh/only-export-components
export function useUid() {
  const uid = use(AuthUidContext);
  if (uid === undefined)
    throw new Error("useUid must be used within AuthProvider");
  return uid;
}

/**
 * A uid-shaped segment for a per-device STORAGE KEY — never for a query.
 *
 * Returns the signed-in uid, or `"anon"` for both "signed out" and "no
 * AuthProvider". The tolerance is the point and it is narrow: the callers
 * are leaf UI pieces (`useDismissOnce` and the cards that key their own
 * dismissals) that render in isolation in tests, and a banner must not
 * crash a page because its dismissal key had nowhere to look. Conflating
 * signed-out with no-provider is safe HERE because both mean the same thing
 * to a storage key — "not a known account" — and a signed-out dismissal
 * correctly stops applying the moment someone signs in.
 *
 * Do NOT reach for this when you need to know WHO the user is. `"anon"` is
 * a bucket name, not an identity; use `useUid()`, which throws rather than
 * inventing one.
 *
 * Why it exists: CLAUDE.md's recurring-mistake list requires per-device
 * persisted state to be scoped by uid so it cannot leak across an account
 * switch on a shared device (the offline + share queues were fixed for
 * this in #820). Dismissal keys were left to the CALLER to scope, and six
 * of the nine call sites didn't — so on a shared device the second account
 * inherited the first's dismissed banners, tips and coach marks, including
 * the whole welcome checklist.
 */
// eslint-disable-next-line react-refresh/only-export-components
export function useUidForStorageKey(): string {
  return use(AuthUidContext) ?? "anon";
}

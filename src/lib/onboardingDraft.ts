/**
 * Onboarding draft persistence (D-2 / F-2,
 * docs/frontend-design-principles-2026-07.md).
 *
 * The multi-step onboarding flow used to hold every answer in component
 * state only — a backgrounded PWA reclaim, a WKWebView purge, or an
 * accidental swipe-away destroyed all progress and restarted the user at
 * step 0. That's a first-session abandon moment, and EVERY new user lives
 * in that window (design-for-the-user-base: the cold-start state is one of
 * the most-seen states in the app).
 *
 * This module is the pure, unit-testable persistence layer: a uid-scoped
 * localStorage draft written on every answer/step change, rehydrated on
 * mount, cleared on completion. Onboarding.tsx owns the defaults and the
 * UI; this module owns (de)serialisation and validation.
 *
 * Contract:
 *   - uid-scoped key + uid echoed INSIDE the envelope (PR #820 lesson: a
 *     shared device must never leak one account's draft into another's
 *     flow — the key scopes it, the echo cross-checks it).
 *   - STRICT validation: any missing/mistyped/out-of-vocabulary field
 *     rejects the whole draft (null). Defaults live in Onboarding.tsx
 *     alone — merging "partially valid" drafts over defaults here would
 *     create a second copy of those defaults that drifts (the
 *     tested-copy-vs-running-copy rule).
 *   - Versioned envelope: a future schema change bumps DRAFT_VERSION and
 *     old drafts self-discard.
 *   - TTL 14 days: restoring week-old answers helps a distracted user;
 *     restoring a months-old mid-flow (with e.g. a now-past race date)
 *     confuses more than it saves. Lapsed users past the TTL restart
 *     cleanly.
 *   - Storage failures (quota, private-mode, disabled storage) are
 *     swallowed: the draft is an enhancement, never a gate.
 */

import {
  isRollingGoal,
  type RollingGoal,
} from "@/features/program/rollingPlan";
import type { PullUps } from "@/features/program/programLabels";
import { MAX_RACE_CLIMB_M } from "@/features/program/runPlanTiming";
import type { DistanceUnit } from "@/lib/distanceUnits";
import { logger } from "@/lib/logger";
import { RACE_AGES, type RaceAge } from "@/lib/raceAge";
import { readString, remove, writeJson } from "@/lib/localStore";
import {
  DRAFT_VERSION,
  SIGNED_OUT_DRAFT_TTL_MS,
  SIGNED_OUT_OWNER,
  forgetSignedOutDraft,
  readSignedOutDraftRecord,
  writeSignedOutDraftRecord,
} from "@/lib/signedOutDraft";
import {
  VALID_EQUIPMENT,
  VALID_RACE_DISTANCE,
  type Equipment,
  type RaceDistance,
} from "@/features/program/programTypes";

// 2 (2026-07-28): added `experience`. Strict validation already rejects a
// draft missing it, so the bump doesn't change the OUTCOME for in-flight
// drafts — it makes the discard explicit and self-documenting rather than
// looking like a validation failure, which is what this module's contract
// says a schema change should do. Kept in `signedOutDraft.ts`, which the
// e2e rig can load.
export { DRAFT_VERSION };

/** Stable stored step IDs, by the draft's step number: they survive the
 *  chapter redesign (the old preview, 6, merges into the review, 7), and
 *  the onboarding analytics report a step by them. */
export const ONBOARDING_STEP_IDS = [
  "goal",
  "days",
  "equipment",
  "run",
  "injuries",
  "about",
  "preview",
  "confirm",
  // Priv1 call 1: the agreement to store health details, asked before the
  // first body question. Last here so every other step keeps its number.
  "health",
  // DS12 call 2: Strength first, Running first or Run + strength, setup's
  // first question since 30 November 2026. Last for the same reason.
  "sport",
  // The race or the ongoing plan, on its own screen since 24 December 2026,
  // straight after how running fits in. Last for the same reason.
  "run_plan",
] as const;

/** The highest stored step number, which a resumed draft may not pass. */
export const ONBOARDING_MAX_STEP = ONBOARDING_STEP_IDS.length - 1;

/** The step that asks for the agreement to store health details. */
export const HEALTH_CONSENT_STEP = ONBOARDING_STEP_IDS.indexOf("health");

/** Setup's first question: which sport the plan starts from (DS12). */
export const SPORT_STEP = ONBOARDING_STEP_IDS.indexOf("sport");

/** The race or the ongoing plan someone chose on the running step. */
export const RUN_PLAN_STEP = ONBOARDING_STEP_IDS.indexOf("run_plan");
export const DRAFT_TTL_MS = 14 * 24 * 60 * 60 * 1000;

const keyFor = (uid: string) => `tropos.onboarding.draft.${uid}`;

/* A6: setup is answered before there is an account, and its answers wait
   on the device under one key (`signedOutDraft.ts`) until Save your plan
   makes one. They then move to that account's own key
   (`adoptSignedOutDraft`). Nothing of them reaches the server before the
   account exists. */

/* Runtime vocabularies for the unions Onboarding.tsx declares locally.
 * TypeScript keeps these honest at the wire-up: Onboarding assigns
 * `draft.gender` etc. straight into its own typed state, so a value added
 * here that Onboarding doesn't know (or vice versa on the draft side)
 * fails the build at the call site. */
export const DRAFT_EXPERIENCE = [
  "beginner",
  "intermediate",
  "advanced",
] as const;
export const DRAFT_GENDERS = ["male", "female", "unspecified"] as const;
export const DRAFT_PRIMARY_GOALS = [
  "hypertrophy",
  "strength",
  "fat_loss",
  "general",
  "running",
] as const;
export const DRAFT_DAYS_PER_WEEK = [0, 2, 3, 4, 5, 6] as const;
/** About how long a lift session is, in minutes; 75 reads "75+" (Lift4 (5)).
 *  The time fit's own list (`SESSION_MINUTES_OPTIONS`), written out so the
 *  draft stays light; `onboardingDraft.test.ts` holds the two equal. */
export const DRAFT_SESSION_MINUTES = [30, 45, 60, 75] as const;
export const DRAFT_TRAINING_ACTIVITIES = [
  "lifting",
  "running",
  "both",
] as const;
export type OnboardingActivity = (typeof DRAFT_TRAINING_ACTIVITIES)[number];
/* "new" is the beginner tier. It sits first in the user-facing list and
   last here so the existing values keep their positions — anything that
   indexes this array by position (a stored ordinal, a test fixture) is
   unaffected by the addition. */
export const DRAFT_RUN_FREQUENCIES = [
  "regular",
  "occasional",
  "none",
  "new",
] as const;
export const DRAFT_RUN_MODES = ["freeform", "race_prep", "starter"] as const;
export const DRAFT_RECENT_RACE_DISTANCES = [
  "5k",
  "10k",
  "half",
  "marathon",
] as const;
export const DRAFT_UNITS_HEIGHT = ["cm", "ft"] as const;
export const DRAFT_UNITS_WEIGHT = ["kg", "lbs"] as const;
const DRAFT_UNITS_DISTANCE = ["km", "mi"] as const;

export interface OnboardingDraft {
  step: number;
  primaryGoal: (typeof DRAFT_PRIMARY_GOALS)[number];
  daysPerWeek: (typeof DRAFT_DAYS_PER_WEEK)[number];
  equipment: Equipment;
  runFrequency: (typeof DRAFT_RUN_FREQUENCIES)[number];
  runMode: (typeof DRAFT_RUN_MODES)[number];
  weeklyRunDays: number;
  /** A tap on the draft schedule takes priority over a level's suggestion. */
  runDaysPicked?: boolean;
  raceDistance: RaceDistance;
  raceTargetDate: string;
  /** Run9: a race entered or run on your own, unset
   *  until answered. Additive: older drafts have none. */
  raceEntry?: "race" | "own";
  /** A race chosen from the list (a race Space's id) and its name, which
   *  the race goal is saved with. Absent for a date typed in, and for a
   *  goal run on your own. Additive: older drafts have neither. */
  raceEventSpaceId?: string;
  raceEventName?: string;
  /** Run26 (2): the race's total climb in metres, when given. Additive:
   *  older drafts have none. */
  raceClimbM?: number;
  /** Run24 (3): free running's plan with no race date, or none. Additive:
   *  older drafts have none. */
  rollingGoal?: RollingGoal | null;
  injuries: string[];
  gender: (typeof DRAFT_GENDERS)[number];
  /** The year of birth as typed (App1, Q57): up to four digits. Additive:
   *  older drafts have none. */
  birthYearText?: string;
  heightCm: number;
  weightKg: number;
  heightUnit: (typeof DRAFT_UNITS_HEIGHT)[number];
  weightUnit: (typeof DRAFT_UNITS_WEIGHT)[number];
  trainingWhy: string;
  experience: (typeof DRAFT_EXPERIENCE)[number];
  /** Additive flow metadata: v2 answers remain resumable after the redesign. */
  goalConfirmed?: boolean;
  /** Whether the first question, the sport, was answered (DS12). Absent in
   *  drafts from before it was asked first, which were all past it. */
  activityConfirmed?: boolean;
  runConfirmed?: boolean;
  /** Whether the user has actually ANSWERED, as opposed to a control
   *  arriving on a value. Absent in drafts written before these gates
   *  existed; the reader treats "got past that step" as answered so a
   *  resumed draft is never sent back through a screen it cleared. */
  equipmentConfirmed?: boolean;
  experienceConfirmed?: boolean;
  liftDaysConfirmed?: boolean;
  bodyAnswered?: boolean;
  displayName?: string;
  weightDisplayUnit?: "kg" | "lbs" | "st";
  returnToReview?: boolean;
  trainingActivity?: OnboardingActivity;
  /** Keep the chosen lifting rhythm when switching to running and back. */
  liftGoalPreference?: OnboardingDraft["primaryGoal"];
  liftDaysPreference?: Exclude<OnboardingDraft["daysPerWeek"], 0>;
  /** About how long a lift session is; the plan is built to fit it. */
  sessionMinutes?: (typeof DRAFT_SESSION_MINUTES)[number];
  /** "What do you have?" (Lift4 (11)): a barbell and a rack beside a home
   *  gym's or a minimal setup's kit, and small plates. */
  barbellAtHome?: boolean;
  /** A pull-up bar beside a home gym's, a minimal or a no-equipment
   *  setup's kit (Lift4 (11)). */
  pullUpBar?: boolean;
  /** How many pull-ups they can do (H5); absent until answered. */
  pullUps?: PullUps;
  smallPlates?: boolean;
  /** The days that usually suit them (Eng1 call 2), 0 = Sunday to 6 =
   *  Saturday: the week is laid on these. Absent or empty: "Lay it out for
   *  me", the default week. */
  trainingDays?: number[];
  /** Lift4 (10): "Lighten leg sessions while your runs build?", asked with
   *  a race. Unanswered, the plan takes yes for Support my running and no
   *  otherwise. */
  raceLegTrim?: boolean;
  /** Adaptive paces §10.2: setup's optional recent race, from a 5K to a
   *  marathon, and its time as typed: minutes and seconds, and the hours of
   *  a half or a marathon (C1). Blank, no benchmark is set. */
  recentRaceDistance?: (typeof DRAFT_RECENT_RACE_DISTANCES)[number];
  recentRaceHours?: string;
  recentRaceMinutes?: string;
  recentRaceSeconds?: string;
  /** C2: how long ago it was; asked once there is a time. */
  recentRaceAge?: RaceAge;
  /** R5: the running a race plan starts from, asked of someone who runs
   *  already: their minutes in a usual week and their longest run lately,
   *  as typed. How far that run was is optional (C1), in the unit they
   *  read distances in. */
  runningWeekMinutes?: string;
  runningLongestMinutes?: string;
  runningLongestDistance?: string;
  /** The unit distances and paces are read in, chosen on the running step
   *  or started from the phone's region. Additive: older drafts have none. */
  distanceUnit?: DistanceUnit;
  /** Raw optional goal input, including a partial answer that needs correction. */
  goalWeightText?: string;
  /** Unsigned weekly pace; the target weight supplies its direction. */
  paceKgPerWeek?: 0.25 | 0.5 | 0.75;
  /** The review's optional training-day reminder (Mob1 call 3): on only
   *  once the phone allowed notifications, and its "HH:mm". */
  reminderOn?: boolean;
  reminderTime?: string;
  /** Priv1 call 1: the version of the health-details wording the person
   *  agreed to on this step of this setup. Kept on this device only until
   *  the plan is saved, when `completeOnboarding` stamps the agreement on
   *  the account. Absent until they agree, and cleared by Not now. */
  healthConsentVersion?: number;
}

interface DraftEnvelope {
  v: number;
  uid: string;
  savedAt: number;
  draft: OnboardingDraft;
}

const oneOf = <T extends readonly unknown[]>(
  vocab: T,
  value: unknown
): value is T[number] => vocab.includes(value as T[number]);

const finiteInRange = (value: unknown, min: number, max: number): boolean =>
  typeof value === "number" &&
  Number.isFinite(value) &&
  value >= min &&
  value <= max;

/**
 * Strict field-by-field validation. `maxStep` comes from the caller
 * (TOTAL_STEPS - 1) so this module doesn't hold a second copy of the flow
 * length that drifts when steps are added/removed — an out-of-range step
 * rejects the draft rather than clamping into a wrong screen.
 */
export function isValidDraft(
  value: unknown,
  maxStep: number
): value is OnboardingDraft {
  if (typeof value !== "object" || value === null) return false;
  const d = value as Record<string, unknown>;
  return (
    finiteInRange(d.step, 0, maxStep) &&
    Number.isInteger(d.step) &&
    oneOf(DRAFT_PRIMARY_GOALS, d.primaryGoal) &&
    oneOf(DRAFT_DAYS_PER_WEEK, d.daysPerWeek) &&
    oneOf(VALID_EQUIPMENT, d.equipment) &&
    oneOf(DRAFT_RUN_FREQUENCIES, d.runFrequency) &&
    oneOf(DRAFT_RUN_MODES, d.runMode) &&
    finiteInRange(d.weeklyRunDays, 0, 7) &&
    (d.runDaysPicked === undefined || typeof d.runDaysPicked === "boolean") &&
    oneOf(VALID_RACE_DISTANCE, d.raceDistance) &&
    typeof d.raceTargetDate === "string" &&
    (d.raceEntry === undefined || oneOf(["race", "own"], d.raceEntry)) &&
    (d.raceEventSpaceId === undefined ||
      (typeof d.raceEventSpaceId === "string" &&
        d.raceEventSpaceId.length <= 120)) &&
    (d.raceEventName === undefined ||
      (typeof d.raceEventName === "string" && d.raceEventName.length <= 60)) &&
    (d.raceClimbM === undefined ||
      finiteInRange(d.raceClimbM, 0, MAX_RACE_CLIMB_M)) &&
    (d.rollingGoal === undefined ||
      d.rollingGoal === null ||
      isRollingGoal(d.rollingGoal)) &&
    Array.isArray(d.injuries) &&
    (d.injuries as unknown[]).every((i) => typeof i === "string") &&
    oneOf(DRAFT_GENDERS, d.gender) &&
    (d.birthYearText === undefined ||
      (typeof d.birthYearText === "string" &&
        /^\d{0,4}$/.test(d.birthYearText))) &&
    finiteInRange(d.heightCm, 100, 250) &&
    finiteInRange(d.weightKg, 30, 300) &&
    oneOf(DRAFT_UNITS_HEIGHT, d.heightUnit) &&
    oneOf(DRAFT_UNITS_WEIGHT, d.weightUnit) &&
    typeof d.trainingWhy === "string" &&
    oneOf(DRAFT_EXPERIENCE, d.experience) &&
    (d.goalConfirmed === undefined || typeof d.goalConfirmed === "boolean") &&
    (d.activityConfirmed === undefined ||
      typeof d.activityConfirmed === "boolean") &&
    (d.runConfirmed === undefined || typeof d.runConfirmed === "boolean") &&
    (d.equipmentConfirmed === undefined ||
      typeof d.equipmentConfirmed === "boolean") &&
    (d.experienceConfirmed === undefined ||
      typeof d.experienceConfirmed === "boolean") &&
    (d.liftDaysConfirmed === undefined ||
      typeof d.liftDaysConfirmed === "boolean") &&
    (d.bodyAnswered === undefined || typeof d.bodyAnswered === "boolean") &&
    (d.displayName === undefined || typeof d.displayName === "string") &&
    (d.weightDisplayUnit === undefined ||
      oneOf(["kg", "lbs", "st"], d.weightDisplayUnit)) &&
    (d.returnToReview === undefined || typeof d.returnToReview === "boolean") &&
    (d.trainingActivity === undefined ||
      oneOf(DRAFT_TRAINING_ACTIVITIES, d.trainingActivity)) &&
    (d.liftGoalPreference === undefined ||
      oneOf(DRAFT_PRIMARY_GOALS, d.liftGoalPreference)) &&
    (d.liftDaysPreference === undefined ||
      oneOf([2, 3, 4, 5, 6], d.liftDaysPreference)) &&
    (d.sessionMinutes === undefined ||
      oneOf(DRAFT_SESSION_MINUTES, d.sessionMinutes)) &&
    (d.barbellAtHome === undefined || typeof d.barbellAtHome === "boolean") &&
    (d.pullUpBar === undefined || typeof d.pullUpBar === "boolean") &&
    (d.pullUps === undefined || oneOf([0, 1, 5], d.pullUps)) &&
    (d.smallPlates === undefined || typeof d.smallPlates === "boolean") &&
    (d.raceLegTrim === undefined || typeof d.raceLegTrim === "boolean") &&
    (d.trainingDays === undefined ||
      (Array.isArray(d.trainingDays) &&
        d.trainingDays.length <= 7 &&
        (d.trainingDays as unknown[]).every(
          (day) =>
            Number.isInteger(day) &&
            (day as number) >= 0 &&
            (day as number) <= 6
        ))) &&
    (d.recentRaceDistance === undefined ||
      oneOf(DRAFT_RECENT_RACE_DISTANCES, d.recentRaceDistance)) &&
    (d.recentRaceHours === undefined ||
      typeof d.recentRaceHours === "string") &&
    (d.recentRaceMinutes === undefined ||
      typeof d.recentRaceMinutes === "string") &&
    (d.recentRaceSeconds === undefined ||
      typeof d.recentRaceSeconds === "string") &&
    (d.recentRaceAge === undefined || oneOf(RACE_AGES, d.recentRaceAge)) &&
    (d.runningWeekMinutes === undefined ||
      typeof d.runningWeekMinutes === "string") &&
    (d.runningLongestMinutes === undefined ||
      typeof d.runningLongestMinutes === "string") &&
    (d.runningLongestDistance === undefined ||
      typeof d.runningLongestDistance === "string") &&
    (d.distanceUnit === undefined ||
      oneOf(DRAFT_UNITS_DISTANCE, d.distanceUnit)) &&
    (d.goalWeightText === undefined || typeof d.goalWeightText === "string") &&
    (d.paceKgPerWeek === undefined ||
      oneOf([0.25, 0.5, 0.75], d.paceKgPerWeek)) &&
    (d.reminderOn === undefined || typeof d.reminderOn === "boolean") &&
    (d.reminderTime === undefined ||
      (typeof d.reminderTime === "string" &&
        /^\d{2}:\d{2}$/.test(d.reminderTime))) &&
    (d.healthConsentVersion === undefined ||
      (typeof d.healthConsentVersion === "number" &&
        Number.isInteger(d.healthConsentVersion) &&
        d.healthConsentVersion > 0))
  );
}

function envelopeOf(owner: string, draft: OnboardingDraft): DraftEnvelope {
  return { v: DRAFT_VERSION, uid: owner, savedAt: Date.now(), draft };
}

/** The draft in a stored envelope, or null when it is not one this owner
 *  may resume: unparseable, another version, another owner, past its TTL
 *  or with any invalid field. */
function draftIn(
  raw: string,
  owner: string,
  maxStep: number,
  ttlMs: number = DRAFT_TTL_MS
): OnboardingDraft | null {
  try {
    const envelope = JSON.parse(raw) as Partial<DraftEnvelope> | null;
    if (
      !envelope ||
      envelope.v !== DRAFT_VERSION ||
      envelope.uid !== owner ||
      typeof envelope.savedAt !== "number" ||
      Date.now() - envelope.savedAt > ttlMs ||
      !isValidDraft(envelope.draft, maxStep)
    )
      return null;
    return envelope.draft;
  } catch (err) {
    logger.warn("[OnboardingDraft] load failed", err);
    return null;
  }
}

/** Persist the draft. Best-effort — storage failures never surface. */
export function saveOnboardingDraft(uid: string, draft: OnboardingDraft): void {
  if (!uid) return;
  if (!writeJson(keyFor(uid), envelopeOf(uid, draft))) {
    logger.warn("[OnboardingDraft] save failed");
  }
}

/**
 * Load and validate the current user's draft. Null (fresh start) on: no
 * draft, unparseable JSON, version mismatch, uid mismatch, expired TTL, or
 * any invalid field. Invalid/expired blobs are proactively removed.
 */
export function loadOnboardingDraft(
  uid: string,
  maxStep: number
): OnboardingDraft | null {
  if (!uid) return null;
  const raw = readString(keyFor(uid));
  if (!raw) return null;
  const draft = draftIn(raw, uid, maxStep);
  if (!draft) remove(keyFor(uid));
  return draft;
}

/** Remove the draft — called once onboarding completes successfully. */
export function clearOnboardingDraft(uid: string): void {
  if (!uid) return;
  if (!remove(keyFor(uid))) logger.warn("[OnboardingDraft] clear failed");
}

/** Persist setup's answers given signed out (A6). Best-effort. */
export function saveSignedOutDraft(draft: OnboardingDraft): void {
  if (!writeSignedOutDraftRecord(envelopeOf(SIGNED_OUT_OWNER, draft))) {
    logger.warn("[OnboardingDraft] signed-out save failed");
  }
}

/** Setup's answers given signed out, held to the same checks as an
 *  account's draft; one that fails them is removed. */
export function loadSignedOutDraft(maxStep: number): OnboardingDraft | null {
  const raw = readSignedOutDraftRecord();
  if (!raw) return null;
  const draft = draftIn(
    raw,
    SIGNED_OUT_OWNER,
    maxStep,
    SIGNED_OUT_DRAFT_TTL_MS
  );
  if (!draft) forgetSignedOutDraft();
  return draft;
}

/** Forget setup's signed-out answers: they were moved to an account, the
 *  account already had a plan, or the person left setup at the agreement. */
export function clearSignedOutDraft(): void {
  if (!forgetSignedOutDraft())
    logger.warn("[OnboardingDraft] signed-out clear failed");
}

/**
 * The account just made from Save your plan takes the answers given signed
 * out: they move to its own key and leave the device's, and the account's
 * draft is returned. With none waiting, the account's own draft (if any).
 * Safe to call twice: the second call finds them already moved.
 */
export function adoptSignedOutDraft(
  uid: string,
  maxStep: number
): OnboardingDraft | null {
  if (!uid) return null;
  const waiting = loadSignedOutDraft(maxStep);
  if (!waiting) return loadOnboardingDraft(uid, maxStep);
  saveOnboardingDraft(uid, waiting);
  // The device's copy goes only once the account's has landed.
  if (loadOnboardingDraft(uid, maxStep)) clearSignedOutDraft();
  return waiting;
}

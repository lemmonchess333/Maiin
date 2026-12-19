/**
 * Field-allowlist sanitiser for the `completeOnboarding` callable.
 *
 * Pre-sanitiser the handler validated *required* fields and stripped
 * a small block-list (`stripeCustomerId`, `stripeSubscriptionId`)
 * before writing the WHOLE incoming `profileData` object via
 * `users/{uid}.set(..., { merge: true })`. That left a stored-data
 * surface: a malicious caller could send arbitrary extra fields
 * (e.g. `photoURL: "https://pixel-tracker.example/uid=victim"`) that
 * Firestore would happily store, and downstream renderers would
 * pull into `<img src>` / `<a href>` / leaderboard rows.
 *
 * This module flips the contract to allow-list: only known fields
 * survive, each one type-checked, with `photoURL` further
 * protocol-validated. Anything else is dropped silently — the
 * caller doesn't need to know which fields exist (security by
 * obscurity isn't the goal, but error-leaking the schema isn't
 * either).
 *
 * Pure, no Firebase Admin dependency. Unit-testable.
 */

// Pinned space-id list (frozen array, no Admin dependency) — used to
// validate raceGoal.eventSpaceId against the known-space contract.
const { SPACE_IDS } = require("./lib/spaceIds");

/**
 * Server-managed fields the caller must never set. These get set
 * deterministically by the handler post-sanitise; including them
 * here makes sure a client-supplied value is dropped even if the
 * handler ordering is ever refactored.
 *
 * `uid`, `subscriptionTier`, `onboardingComplete` are set/overridden
 * by the handler unconditionally and don't need to be sanitised
 * (the post-sanitise overwrite is the gate). They're listed here
 * as documentation of the deny-list intent.
 */
const SERVER_MANAGED_PROFILE_FIELDS = Object.freeze([
  "uid",
  "subscriptionTier",
  "stripeCustomerId",
  "stripeSubscriptionId",
  "appleOriginalTransactionId",
  "subscriptionExpiresAt",
  "subscriptionTrial",
  "trialExpiresAt",
  "createdAt",
  "onboardingCompletedAt",
  "activationJourneyVersion",
  // The activation report's facts: setup's platform and sport, stamped by
  // completeOnboarding, and the first trial and paid period, written by
  // the billing webhooks.
  "onboardingPlatform",
  "onboardingSport",
  "activationBillingFirsts",
  // App1 Q17: the first session and week-4 return, stamped empty by
  // completeOnboarding and kept by the session triggers.
  "launchMilestones",
  // App1 Q55: the email consent record. Setup's yes reaches
  // completeOnboarding as its own `emailOptIn`, never inside profileData,
  // and the server writes the record with its own time
  // (lib/emailConsent.js); one sent in profileData is dropped.
  "emailConsent",
]);

/**
 * Profile fields nothing reads, retired (App1 Q24, 13 November 2026): no
 * build from then on sends them, and no validator keeps them, so a payload
 * from an older build that still carries one has it dropped QUIETLY. They
 * are listed so `findUnexpectedProfileFields` does not report them: the
 * warning exists for a field someone forgot to add here, and a retired one
 * was left out on purpose.
 *
 * The same list, pinned equal by profileFieldRegistry.test.ts, is the
 * registry's `retired` entries, which `firestore.rules` still allow-lists
 * until `config/client.minSupportedVersion` passes this release. A one-off
 * strip removed them from every stored profile (on 18 November 2026, 0 of
 * 7 held one). When the rules entries go, this list goes with them.
 */
const RETIRED_PROFILE_FIELDS = Object.freeze([
  "adjustCaloriesForTraining",
  "aiCalorieAdjustment",
  "appleProductId",
  "autoPostBadges",
  "autoPostRuns",
  "autoPostWorkouts",
  "crewId",
  "currentStreak",
  "defaultVisibility",
  "email",
  "enableRolloverCalories",
  "goal",
  "lastLogDate",
  "longestStreak",
  "macroTargets",
  "targetCarbs",
  "targetFat",
  "targetFiber",
  "targetSodium",
  "targetSugar",
  "tdeeBase",
  "updatedAt",
]);

/**
 * Allow-list of profile fields the client may supply, mapped to a
 * per-field validator that returns the cleaned value or `undefined`
 * to drop the field. The validators are intentionally narrow:
 * strings get a length cap + control-character strip, numbers a
 * range check, booleans a strict-true/false coerce, enums an
 * `includes()` test.
 *
 * Adding a new field: extend this table. Anything not here is
 * dropped — fail-closed by design.
 */

const MAX_STRING_LENGTH = 200;
/* The one display-name limit: the app's (src/lib/displayName.ts), the
   rules' caps on every copied name and the fan-out's all equal this,
   pinned by displayNameLimit.cross.test.ts. */
const MAX_DISPLAY_NAME_LENGTH = 50;
const MAX_PHOTO_URL_LENGTH = 2048;
// eslint-disable-next-line no-control-regex
const CONTROL_CHAR_RE = /[\x00-\x1f\x7f]/g;

function cleanString(value, maxLength = MAX_STRING_LENGTH) {
  if (typeof value !== "string") return undefined;
  const trimmed = value.replace(CONTROL_CHAR_RE, "").trim();
  if (!trimmed) return undefined;
  if (trimmed.length > maxLength) return trimmed.slice(0, maxLength);
  return trimmed;
}

/** A local "YYYY-MM-DD" that is a real calendar day. */
function isCalendarDay(s) {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  if (Number(s.slice(0, 4)) < 1000) return false;
  const date = new Date(s + "T00:00:00Z");
  return (
    Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === s
  );
}

/** The age range a profile keeps, as `age` below holds it. */
/** 18 since Biz1 call 4 (18 November 2026), overturning App1 Q65's 16. */
const AGE_YEARS = Object.freeze({ min: 18, max: 120 });

/**
 * A year of birth (App1, grill Q57; the owner chose the year over a full
 * date, 13 November 2026): a whole year from this year less 120 to this
 * year less 18, or undefined. The app holds a person to exactly that on
 * their own year (`birthYearProblem`, src/lib/age.ts, held to this by
 * bodyMetrics.cross.test.ts). This runs on the server's year, in UTC, and
 * at New Year a person's own year can already be the next one: Auckland
 * is in January while UTC is still in December. So the young end, here
 * and in firestore.rules' birthYearValid() only, takes one year more, and
 * someone born this year less 17 by UTC's count is not refused for being
 * in a time zone ahead of it. The app keeps the exact limit.
 */
function cleanBirthYear(value, now = new Date()) {
  if (!Number.isInteger(value)) return undefined;
  const years = now.getUTCFullYear() - value;
  if (years < AGE_YEARS.min - 1 || years > AGE_YEARS.max) return undefined;
  return value;
}

function cleanEnum(value, allowed) {
  if (typeof value !== "string") return undefined;
  return allowed.includes(value) ? value : undefined;
}

function cleanNumber(value, { min, max, integer = false } = {}) {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  if (integer && !Number.isInteger(value)) return undefined;
  if (typeof min === "number" && value < min) return undefined;
  if (typeof max === "number" && value > max) return undefined;
  return value;
}

function cleanBoolean(value) {
  return typeof value === "boolean" ? value : undefined;
}

/**
 * photoURL validation. Must be http(s), parseable, reasonable
 * length, not a data:/javascript:/file: scheme even though those
 * fail the http/https check too. Returning `null` (rather than
 * `undefined`) for an absent-or-cleared value preserves the
 * "user has no photo" state in Firestore.
 */
function cleanPhotoURL(value) {
  if (value === null) return null;
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.length > MAX_PHOTO_URL_LENGTH) return undefined;
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch (_) {
    return undefined;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:")
    return undefined;
  return parsed.toString();
}

/**
 * Clean a nested object by allow-listing its keys. The sub-object
 * itself must be a plain object (not an Array, not null). Each key
 * goes through its validator; the result is the cleaned object
 * with only valid keys present.
 */
function cleanObject(value, fields) {
  if (!value || typeof value !== "object" || Array.isArray(value))
    return undefined;
  const out = {};
  for (const [key, validator] of Object.entries(fields)) {
    const cleaned = validator(value[key]);
    if (cleaned !== undefined) out[key] = cleaned;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function cleanInjuries(value) {
  if (!Array.isArray(value)) return undefined;
  const cleaned = value
    .map((entry) => cleanString(entry, 60))
    .filter((entry) => entry !== undefined);
  return cleaned.slice(0, 50);
}

function cleanWeekSchedule(value) {
  if (!Array.isArray(value)) return undefined;
  const ALLOWED_TYPES = ["lift", "run", "both", "rest"];
  const cleaned = value
    .map((entry) => {
      if (!entry || typeof entry !== "object") return undefined;
      const day = cleanNumber(entry.day, { min: 0, max: 6, integer: true });
      const type = cleanEnum(entry.type, ALLOWED_TYPES);
      if (day === undefined || type === undefined) return undefined;
      return { day, type };
    })
    .filter(Boolean)
    .slice(0, 7);
  return cleaned.length > 0 ? cleaned : undefined;
}

// The keys of this object (PROFILE_ALLOWED_FIELDS) are pinned equal to the
// `sanitized: true` fields in src/lib/profileFieldRegistry.ts by the D1 parity
// test (src/lib/__tests__/profileFieldRegistry.test.ts) — a missing validator
// for a registry-sanitized field fails CI instead of silently dropping writes.
const PROFILE_FIELD_VALIDATORS = Object.freeze({
  // Identity / display
  displayName: (v) => cleanString(v, MAX_DISPLAY_NAME_LENGTH),
  photoURL: cleanPhotoURL,
  athleteType: (v) => cleanString(v, 30),

  // Demographics
  // "unspecified" is what the app writes for "Prefer not to say" (onboarding,
  // Settings, the UserProfile type). Without it here, completeOnboarding
  // dropped the answer. "other" and "prefer_not_say" stay for any document
  // written with them.
  gender: (v) =>
    cleanEnum(v, ["male", "female", "unspecified", "other", "prefer_not_say"]),
  // LEGACY: setup sent an age range and its midpoint as `age` until the
  // year of birth replaced both (App1, Q57). Kept for clients still running
  // an older bundle; `age` stays the fallback for an account with no year
  // of birth.
  ageRange: (v) => cleanString(v, 20),
  age: (v) => cleanNumber(v, { ...AGE_YEARS, integer: true }),
  birthYear: (v) => cleanBirthYear(v),
  sex: (v) => cleanEnum(v, ["male", "female"]),
  activityLevel: (v) =>
    cleanEnum(v, ["sedentary", "light", "moderate", "active", "very_active"]),

  // Body metrics
  heightCm: (v) => cleanNumber(v, { min: 120, max: 230 }),
  weightKg: (v) => cleanNumber(v, { min: 30, max: 300 }),
  preferredHeightUnit: (v) => cleanEnum(v, ["cm", "ft"]),
  preferredWeightUnit: (v) => cleanEnum(v, ["kg", "lbs", "st"]),
  // Display-only (Lift18): lifting loads stay stored in kg.
  liftingWeightUnit: (v) => cleanEnum(v, ["kg", "lbs"]),
  // Display-only: run distances/paces stay stored in metres and sec/km.
  preferredDistanceUnit: (v) => cleanEnum(v, ["km", "mi"]),

  // Goal-weight onboarding (Tier 2). Without these in the allowlist the
  // completeOnboarding callable silently strips them on write.
  goalWeightKg: (v) => cleanNumber(v, { min: 30, max: 300 }),
  // SIGNED rate: negative = deficit (cut), positive = surplus (bulk), 0 =
  // maintain. resolveGoalWeightPlan emits the signed value and the adaptive-TDEE
  // offset reads it signed (offsetFromWeeklyRate), so the allowed range must
  // include negatives — a min:0 clamp would silently wipe a cut's deficit.
  weeklyRateKg: (v) => cleanNumber(v, { min: -2, max: 2 }),

  // Preferences
  darkMode: cleanBoolean,
  // #984 "Hide the number" anti-anxiety mode — without this the
  // completeOnboarding callable would silently strip the field.
  hideWeightNumber: cleanBoolean,
  autoRestTimer: cleanBoolean,
  defaultRestSeconds: (v) =>
    cleanNumber(v, { min: 0, max: 600, integer: true }),
  audioCues: cleanBoolean,
  // Shared-run route privacy (opt-out; default-on enforced client-side).
  hideSharedRouteEnds: cleanBoolean,
  showStreakOnProfile: cleanBoolean,
  // Soc11: who sees a finished session, per type — the answer to "Share
  // sessions automatically?". Only the two session types, each one of the
  // three answers or null ("Ask": the next finish asks). An absent type
  // stays absent. Same vocabulary as firestore.rules' shareDefaultsValid()
  // and `ShareDefaults` in src/lib/shareDefaults.ts. A whole-field null
  // (no answer for either type) is kept, as the rules allow it.
  shareDefaults: (v) => {
    if (v === null) return null;
    const cleanAnswer = (d) =>
      d === null ? null : cleanEnum(d, ["followers", "public", "never"]);
    return cleanObject(v, { run: cleanAnswer, workout: cleanAnswer });
  },

  // Training targets
  weeklyWorkoutsTarget: (v) =>
    cleanNumber(v, { min: 0, max: 14, integer: true }),
  weeklyMealsTarget: (v) => cleanNumber(v, { min: 0, max: 100, integer: true }),
  weeklyRunsTarget: (v) => cleanNumber(v, { min: 0, max: 14, integer: true }),
  weeklyRunDaysTarget: (v) =>
    cleanNumber(v, { min: 0, max: 14, integer: true }),

  // Program / goal
  primaryGoal: (v) => cleanString(v, 30),
  // A VOCABULARY field, not free text. `cleanString(v, 30)` accepted any
  // string, and the client's complexity gate then threw a TypeError on
  // anything outside the three levels — so a casing slip or a legacy value
  // was a hard crash of programme generation. `cleanEnum` drops the write
  // instead, which is the same shape every other vocabulary field here uses.
  experience: (v) => cleanEnum(v, ["beginner", "intermediate", "advanced"]),
  daysPerWeek: (v) => cleanNumber(v, { min: 0, max: 14, integer: true }),
  equipment: (v) => cleanString(v, 30),
  // Lift4 (11): a barbell and a rack beside a home gym's kit.
  barbellAtHome: (v) => (typeof v === "boolean" ? v : undefined),
  // Lift4 (11): a pull-up bar beside a home gym's, a minimal or a
  // no-equipment kit.
  pullUpBar: (v) => (typeof v === "boolean" ? v : undefined),
  preferredSplit: (v) => cleanString(v, 30),
  runFrequency: (v) => cleanString(v, 30),
  // D16 personal "why" — short free-text motivation (chip-seeded or custom).
  // Bounded to 120 chars; control chars stripped by cleanString.
  trainingWhy: (v) => cleanString(v, 120),
  // The retired "structured" mode (App1 Q25) is dropped like any other
  // unknown value.
  runMode: (v) => cleanEnum(v, ["freeform", "race_prep", "starter"]),
  // Run9's starter goal (30 minutes without stopping): the day it began,
  // and the day it finished, or the day a race goal took its place with the
  // stage reached. `null` clears it. Same shape as firestore.rules'
  // starterGoalValid() and StarterGoal in runModeResolution.ts.
  starterGoal: (v) => {
    if (v === null) return null;
    if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
    const day = isCalendarDay;
    if (!day(v.startedOn)) return undefined;
    if (v.finishedOn !== undefined && !day(v.finishedOn)) return undefined;
    if (v.endedOn !== undefined && !day(v.endedOn)) return undefined;
    if (
      v.stage !== undefined &&
      !(Number.isInteger(v.stage) && v.stage >= 1 && v.stage <= 9)
    )
      return undefined;
    return {
      startedOn: v.startedOn,
      ...(v.finishedOn !== undefined && { finishedOn: v.finishedOn }),
      ...(v.endedOn !== undefined && { endedOn: v.endedOn }),
      ...(v.stage !== undefined && { stage: v.stage }),
    };
  },
  // Pgm6 run-plan tuning knobs — bounded enums, invalid values dropped.
  runVolume: (v) => cleanEnum(v, ["lighter", "standard", "bigger"]),
  runDifficulty: (v) => cleanEnum(v, ["gentler", "standard", "harder"]),
  // Lift4 (10): the race-setup answer on trimming the leg lifts while the
  // runs build.
  raceLegTrim: (v) => (typeof v === "boolean" ? v : undefined),
  liftTimeBudgetMinutes: (v) =>
    v === null
      ? null
      : Number.isInteger(v) && v >= 30 && v <= 120
        ? v
        : undefined,
  nonRaceGoal: (v) => {
    if (v === null) return null;
    if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
    const valid =
      Number.isInteger(v.target) &&
      (v.kind === "runs"
        ? v.target >= 1 && v.target <= 7
        : v.kind === "minutes" && v.target >= 10 && v.target <= 1200);
    return valid ? { kind: v.kind, target: v.target } : undefined;
  },
  runningBaseline: (v) => {
    if (v === null) return null;
    if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
    if (
      v.version !== 1 ||
      !["building", "returning", "regular"].includes(v.experience) ||
      !["recorded", "self_reported"].includes(v.source) ||
      !Number.isInteger(v.weeklyMinutes) ||
      v.weeklyMinutes < 10 ||
      v.weeklyMinutes > 1200 ||
      !Number.isInteger(v.longestRunMinutes) ||
      v.longestRunMinutes < 10 ||
      v.longestRunMinutes > 300 ||
      v.longestRunMinutes > v.weeklyMinutes ||
      typeof v.confirmedAt !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(v.confirmedAt) ||
      // The client's canonical local-date formatter emits four-digit years.
      Number(v.confirmedAt.slice(0, 4)) < 1000
    )
      return undefined;
    const date = new Date(v.confirmedAt + "T00:00:00Z");
    if (
      !Number.isFinite(date.getTime()) ||
      date.toISOString().slice(0, 10) !== v.confirmedAt
    )
      return undefined;
    return {
      version: 1,
      experience: v.experience,
      weeklyMinutes: v.weeklyMinutes,
      longestRunMinutes: v.longestRunMinutes,
      confirmedAt: v.confirmedAt,
      source: v.source,
    };
  },
  runTimeLimits: (v) => {
    if (v === null) return null;
    if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
    const valid = (minutes) =>
      minutes === null ||
      (Number.isInteger(minutes) && minutes >= 30 && minutes <= 150);
    if (!valid(v.sessionMinutes) || !valid(v.longRunMinutes)) return undefined;
    return {
      sessionMinutes: v.sessionMinutes,
      longRunMinutes: v.longRunMinutes,
    };
  },
  // RUN-EV-02: an explicit null clears the goal (freeform save through
  // configurePlan). cleanObject would silently drop it.
  raceGoal: (v) =>
    v === null
      ? null
      : cleanObject(v, {
          // Run26 (2): the ultras join the road races.
          distance: (d) =>
            cleanEnum(d, [
              "5k",
              "10k",
              "half",
              "marathon",
              "50k",
              "50mi",
              "100k",
            ]),
          targetDate: (d) => cleanString(d, 30),
          // Optional user-entered event name — free-text, bounded to 60 chars
          // (control chars stripped by cleanString). Without this entry the
          // configurePlan/completeOnboarding path silently strips the name.
          eventName: (d) => cleanString(d, 60),
          // Optional race-space link (races plan Q4). Validated against the
          // pinned space-id list — an unknown id is dropped, so the field can
          // only ever point at a space the deletion sweep + rules know about.
          eventSpaceId: (d) => cleanEnum(d, SPACE_IDS),
          // A2: goal finish time in seconds — 10 minutes to 12 hours covers
          // every supported distance at any honest pace.
          targetTimeS: (d) => cleanNumber(d, { min: 600, max: 43200 }),
          // Run9: a race the person has entered, or the
          // distance run on their own. Absent reads as a race.
          entry: (d) => cleanEnum(d, ["race", "own"]),
          // Run26 (2): the race's total climb, whole metres. 20,000 m is
          // past any race the plans prepare for (a 100K's climb runs to a
          // few thousand metres).
          climbM: (d) => cleanNumber(d, { min: 0, max: 20000, integer: true }),
        }),

  injuries: cleanInjuries,
  weekSchedule: cleanWeekSchedule,
  weekScheduleVersion: (v) =>
    cleanNumber(v, { min: 1, max: 1000, integer: true }),

  // TDEE / nutrition targets — numeric ranges sized for human plausibility
  targetCalories: (v) => cleanNumber(v, { min: 0, max: 10000 }),
  targetProtein: (v) => cleanNumber(v, { min: 0, max: 1000 }),
  customCalorieTarget: (v) => cleanNumber(v, { min: 0, max: 10000 }),
  targetWaterGlasses: (v) => cleanNumber(v, { min: 0, max: 50, integer: true }),

  // Adaptive TDEE weekly-rate cap smoothing (client-managed). Shipped + written
  // by useAdaptiveTdee but was missing here AND from firestore.rules, so writes
  // were silently dropped/rejected. `null` clears it.
  adaptiveCapState: (v) => {
    if (v === null) return null;
    return cleanObject(v, {
      lastApplied: (n) => cleanNumber(n, { min: 0, max: 10000 }),
      lastAppliedAt: (s) => cleanString(s, 40),
      maintenance: (n) => cleanNumber(n, { min: 0, max: 10000 }),
    });
  },

  // Adaptive Paces — run fitness benchmark (the INPUT; paces are derived, never
  // stored). See docs/adaptive-paces-design.md. `null` clears it; `benchmark`
  // may itself be null (vdot/source set without a stored effort).
  runFitness: (v) => {
    if (v === null) return null;
    if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
    const out = {};
    if (v.benchmark === null) {
      out.benchmark = null;
    } else if (v.benchmark && typeof v.benchmark === "object") {
      const distanceM = cleanNumber(v.benchmark.distanceM, {
        min: 100,
        max: 200000,
      });
      const timeS = cleanNumber(v.benchmark.timeS, { min: 30, max: 86400 });
      if (distanceM !== undefined && timeS !== undefined) {
        out.benchmark = { distanceM, timeS };
      }
    }
    const vdot =
      v.vdot === null ? null : cleanNumber(v.vdot, { min: 20, max: 90 });
    if (vdot !== undefined) out.vdot = vdot;
    const source = cleanEnum(v.source, [
      "race",
      "manual",
      "estimate",
      "derived",
    ]);
    if (source !== undefined) out.source = source;
    const updatedAt = cleanString(v.updatedAt, 40);
    if (updatedAt !== undefined) out.updatedAt = updatedAt;
    // RUN-EV-08: provenance + two-tier consent flag on auto-derived
    // benchmarks. Booleans pass through only as literal booleans.
    const sourceRunId = cleanString(v.sourceRunId, 64);
    if (sourceRunId !== undefined) out.sourceRunId = sourceRunId;
    const sourceRunAt = cleanString(v.sourceRunAt, 40);
    if (sourceRunAt !== undefined) out.sourceRunAt = sourceRunAt;
    if (typeof v.pendingConfirmation === "boolean") {
      out.pendingConfirmation = v.pendingConfirmation;
    }
    return Object.keys(out).length > 0 ? out : undefined;
  },

  // Heart-rate zones — user-measured max HR (the INPUT; zones are derived,
  // never stored). See src/lib/hrZones.ts. `null` clears it (fall back to the
  // age estimate); the bounds reject nonsensical values.
  maxHeartRate: (v) => {
    if (v === null) return null;
    return cleanNumber(v, { min: 100, max: 240 });
  },

  // `startWeight` is retired (App1 Q24): an older build's is dropped here,
  // as every key outside this list is.
  program: (v) =>
    cleanObject(v, {
      goal: (g) => cleanString(g, 30),
      currentPhase: (p) => cleanString(p, 30),
    }),
});

const PROFILE_ALLOWED_FIELDS = Object.freeze(
  Object.keys(PROFILE_FIELD_VALIDATORS)
);

const ALLOWED_FIELD_SET = new Set(PROFILE_ALLOWED_FIELDS);
const SERVER_MANAGED_FIELD_SET = new Set(SERVER_MANAGED_PROFILE_FIELDS);
const RETIRED_FIELD_SET = new Set(RETIRED_PROFILE_FIELDS);

/**
 * Keys present in `input` that are neither allow-listed nor server-managed
 * (deny-listed). These are the "forgotten field" case: a field the caller
 * sent that `sanitizeProfileData` will drop SILENTLY because nobody added it
 * to the allow-list.
 *
 * Pure — returns the names so the caller (the onboarding / configure-plan
 * handler) can LOG them. That turns the documented recurring mistake ("a new
 * persisted profile field added client-side but not here is silently dropped
 * by the Cloud-Function write") from a silent data-loss bug into a loud line
 * in the Cloud Function logs the first real call that sends one. Server-managed
 * and retired fields are EXPECTED drops and are excluded.
 *
 * See docs/adr/0005 for why a structural schema-consolidation was rejected in
 * favour of this observability seam.
 */
function findUnexpectedProfileFields(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return [];
  return Object.keys(input).filter(
    (k) =>
      !ALLOWED_FIELD_SET.has(k) &&
      !SERVER_MANAGED_FIELD_SET.has(k) &&
      !RETIRED_FIELD_SET.has(k)
  );
}

/**
 * Returns a new object containing only allow-listed profile fields
 * from the input, each one type / range / format validated. Fields
 * absent from the input or failing validation are omitted from the
 * output entirely (Firestore `merge: true` leaves the existing
 * Firestore value in place for those keys).
 *
 * Special cases:
 *  - `photoURL: null` → preserved as `null` (clears the photo).
 *  - A field whose validator keeps `null` (`raceGoal`, `starterGoal`,
 *    `shareDefaults` and the like) → preserved as `null`, which clears it.
 *  - All other null values → omitted (treated as "absent").
 *
 * The function does NOT mutate the input.
 */
function sanitizeProfileData(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return {};
  const out = {};
  for (const [key, validator] of Object.entries(PROFILE_FIELD_VALIDATORS)) {
    const raw = input[key];
    if (raw === undefined) continue;
    const cleaned = validator(raw);
    if (cleaned !== undefined) out[key] = cleaned;
  }
  return out;
}

module.exports = {
  AGE_YEARS,
  MAX_DISPLAY_NAME_LENGTH,
  SERVER_MANAGED_PROFILE_FIELDS,
  RETIRED_PROFILE_FIELDS,
  PROFILE_ALLOWED_FIELDS,
  sanitizeProfileData,
  findUnexpectedProfileFields,
  cleanPhotoURL,
  cleanBirthYear,
};

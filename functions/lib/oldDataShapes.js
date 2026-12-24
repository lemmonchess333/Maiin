"use strict";

/**
 * Data saved in an older shape, told from the current one (Compat1 call 2,
 * owner, 19 December 2026). Until the App Store launch no code is kept for
 * an old stored shape: each is counted in production first, read-only, and
 * a shape nothing holds loses its reader at once, while one something holds
 * is converted once and then loses it.
 *
 * Each predicate here is the reader's own test for the old shape, copied
 * from the file and line named beside it, so a count says exactly how many
 * documents still take the reader's old-shape branch. Pure: no Firestore,
 * no Admin SDK. `functions/scripts/countOldDataShapes.js` reads the data and
 * prints the counts; `__tests__/oldDataShapes.test.js` feeds each predicate
 * an old and a current document, and pins the copied constants to their
 * sources. This file, the script, its test and its workflow go together
 * once the readers they count are gone.
 *
 * Every function returns `{ [shapeKey]: n }`: n > 0 means the document
 * holds the shape, and n is how many of its items do (run days, exercises,
 * sets), or 1 for a shape of the whole document.
 */

const { liftVolumeKgFor } = require("./lifetimeAccrual");

/* ─── Constants copied from the client, pinned by the test ───────────── */

/** src/features/program/programTypes.ts:507 */
const CURRENT_PROGRAM_SCHEMA_VERSION = 6;
/** src/features/program/programTypes.ts:497 */
const CURRENT_WEEKSCHEDULE_VERSION = 1;
/** src/lib/dateHelpers.ts:48 (Monday, since RunWk2) */
const WEEK_STARTS_ON = 1;
/** src/features/program/programTypes.ts:569-570 */
const LEGACY_COMPLETED_STATUSES = [
  "completed_exact",
  "completed_modified",
  "completed_late",
];
/** src/lib/exerciseNames.ts:14-39 */
const RENAMED_EXERCISES = {
  "chest-supported-db-row": {
    name: "Chest-Supported Dumbbell Row",
    was: ["Chest-Supported DB Row"],
  },
  "barbell-step-ups": { name: "Barbell Step-Ups", was: ["Step-Up"] },
  "db-shoulder-press": {
    name: "Dumbbell Shoulder Press",
    was: ["Seated DB Press"],
  },
  "incline-db-press": {
    name: "Incline Dumbbell Press",
    was: ["Incline DB Press"],
  },
  "barbell-floor-press": { name: "Barbell Floor Press", was: ["Floor Press"] },
  "close-grip-bench": {
    name: "Close Grip Bench Press",
    was: ["Close-Grip Bench Press"],
  },
  "incline-db-curl": {
    name: "Incline Dumbbell Curl",
    was: ["Incline DB Curl"],
  },
};
/** src/lib/liftRecordsStore.ts:120 */
const RECORD_NAMES = 1;
/** src/lib/scheduleUtils.ts:320 */
const VALID_DAY_TYPES = ["lift", "run", "both", "rest"];
/** src/lib/progressPhotos.ts:50 */
const POSES = ["front", "side", "back"];
/** The day the muscle-group fix shipped (commit 46127d5, 28 April 2026):
 *  a workout post from before it carries the normaliser's default tag
 *  (functions/index.js:7104-7110). */
const MUSCLE_GROUP_FIX_MS = Date.UTC(2026, 3, 29);

/** functions/index.js:7125-7222 (`_BACKFILL_CATEGORY_RULES`), the rules
 *  `backfillMyActivityCategories` re-tags a post by. */
const BACKFILL_CATEGORY_RULES = [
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

/* ─── Helpers ────────────────────────────────────────────────────────── */

function isPlainObject(value) {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function has(object, key) {
  return (
    isPlainObject(object) && Object.prototype.hasOwnProperty.call(object, key)
  );
}

const finite = (value) => typeof value === "number" && Number.isFinite(value);
const text = (value) => typeof value === "string" && value !== "";

/** A real calendar day as "YYYY-MM-DD": `isRunDateKey`
 *  (src/lib/runExecutionEvidence.ts:19-25), `isDayKey`
 *  (src/lib/progressPhotos.ts:94-99) and `workoutDay`'s key branch
 *  (src/lib/savedWorkouts.ts:171-175). */
function isDayKey(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    return false;
  const [y, m, d] = value.split("-").map(Number);
  const day = new Date(Date.UTC(y, m - 1, d));
  return (
    day.getUTCFullYear() === y &&
    day.getUTCMonth() === m - 1 &&
    day.getUTCDate() === d
  );
}

/** A stored week key not on the Monday anchor: what `migrateWeekKeyAnchor`
 *  moves (src/lib/dateHelpers.ts:117-121). */
function isSundayAnchoredWeekKey(value) {
  if (!isDayKey(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay() !== WEEK_STARTS_ON;
}

/** A stored instant in epoch ms: a Timestamp, a Date, `{ seconds }`, a
 *  number or an ISO string. NaN when it is none of them. */
function millisOf(value) {
  if (value && typeof value.toMillis === "function") return value.toMillis();
  if (value instanceof Date) return value.getTime();
  if (value && typeof value.toDate === "function")
    return value.toDate().getTime();
  if (isPlainObject(value) && finite(value.seconds))
    return value.seconds * 1000;
  if (finite(value)) return value;
  if (typeof value === "string") return Date.parse(value);
  return NaN;
}

/** `catalogueName`'s test (src/lib/exerciseNames.ts:43-49): a name the plan
 *  once wrote for this catalogue lift. */
function isOldNameFor(exerciseId, name) {
  const renamed =
    typeof exerciseId === "string" ? RENAMED_EXERCISES[exerciseId] : undefined;
  return !!renamed && renamed.was.includes(name);
}

/** `isOldExerciseName` (src/lib/exerciseNames.ts:51-58). */
function isOldExerciseName(name) {
  return Object.values(RENAMED_EXERCISES).some(({ was }) => was.includes(name));
}

/** Add `n` to `out[key]` when n > 0. */
function bump(out, key, n = 1) {
  if (n > 0) out[key] = (out[key] || 0) + n;
}

/* ─── 1 and 9: the plan, users/{uid}/programState/current ────────────── */

/**
 * The plan's old shapes: its run days (shape 1), its exercises (shape 3)
 * and its version, week anchor and block (shape 9).
 */
function planShapes(plan) {
  const out = {};
  if (!isPlainObject(plan)) return out;

  // 9. Below the schema version: `migrateProgramState` runs its one-shot
  // repairs on a plan under v3, v5 and v6
  // (src/features/program/migrations.ts:525, :530, :533) and stamps the
  // version (:649). Missing reads as 1 (:495).
  const version = finite(plan.programSchemaVersion)
    ? plan.programSchemaVersion
    : 1;
  if (version < CURRENT_PROGRAM_SCHEMA_VERSION) {
    bump(out, "plan.belowSchemaVersion");
    bump(
      out,
      `plan.schemaVersion.${has(plan, "programSchemaVersion") ? version : "missing"}`
    );
  }
  // 9. The Sunday-week shape: a stored key `migrateWeekKeyAnchor` re-anchors
  // (src/features/program/migrations.ts:612-626, src/lib/dateHelpers.ts:117-121).
  const runDays = Array.isArray(plan.runDays)
    ? plan.runDays.filter(isPlainObject)
    : [];
  const sundayKeys =
    (isSundayAnchoredWeekKey(plan.liftWeekKey) ? 1 : 0) +
    runDays.filter((rd) => isSundayAnchoredWeekKey(rd.weekKey)).length;
  bump(out, "plan.sundayWeekKey", sundayKeys > 0 ? 1 : 0);
  // 9. No lift-week anchor, seeded on load
  // (src/features/program/migrations.ts:583).
  bump(out, "plan.noLiftWeekKey", plan.liftWeekKey === undefined ? 1 : 0);
  // 9. A pre-Blk2 block adopted into the plan: `legacyToActiveBlock` writes
  // `owned: false` (src/features/program/trainingBlock.ts:201-250), which
  // the release honours (functions/lib/programCommands.js:1655-1660).
  bump(
    out,
    "plan.adoptedPreBlk2Block",
    isPlainObject(plan.trainingBlock) && plan.trainingBlock.owned === false
      ? 1
      : 0
  );
  // Also found: the run mode Run9 (3a) retired, cleared as it is read
  // (src/features/program/migrations.ts:502; counted on its own by
  // countStructuredRunMode.js).
  bump(
    out,
    "plan.structuredRunMode",
    isPlainObject(plan.runPlan) && plan.runPlan.mode === "structured" ? 1 : 0
  );
  // Also found: no `primaryGoal`, filled from the profile on read
  // (src/features/program/programTypes.ts:1337-1349).
  bump(out, "plan.noPrimaryGoal", plan.primaryGoal === undefined ? 1 : 0);

  for (const rd of runDays) {
    // 1. A legacy completed status (src/lib/scheduledRunStatus.ts:91-99),
    // kept readable by PR-J Q1 and no longer written.
    if (LEGACY_COMPLETED_STATUSES.includes(rd.status))
      bump(out, "runDay.legacyCompletedStatus");
    // 1. No status: read from the old `completed` boolean
    // (src/lib/scheduledRunStatus.ts:71-76,
    // src/features/program/migrations.ts:427-428).
    if (rd.status === undefined || rd.status === null) {
      bump(out, "runDay.noStatus");
      if (rd.completed === true) bump(out, "runDay.noStatusCompletedTrue");
    }
    // Also found: the paper status PR-D dropped, still accepted by
    // planBuilder's check (src/features/program/planBuilder.ts:1366-1374).
    if (rd.status === "race_completed_unlinked")
      bump(out, "runDay.raceCompletedUnlinked");
    // 1. No date: derived from the week key and day
    // (src/features/program/migrations.ts:409) and matched by week key or
    // weekday (src/lib/trainingResolver.ts:191-207,
    // functions/lib/leaguePlanned.js:229-248).
    if (!rd.date) bump(out, "runDay.noDate");
    // Also found: the other fields the shape repair fills
    // (src/features/program/migrations.ts:405-416).
    if (!rd.weekKey) bump(out, "runDay.noWeekKey");
    if (!rd.id) bump(out, "runDay.noId");
    // Also found: no `type`, a race told by its template instead
    // (functions/lib/programCommands.js:1165-1173).
    if (rd.type === undefined || rd.type === null) bump(out, "runDay.noType");
  }

  const workouts = Array.isArray(plan.workouts) ? plan.workouts : [];
  for (const day of workouts) {
    const exercises =
      isPlainObject(day) && Array.isArray(day.exercises) ? day.exercises : [];
    for (const ex of exercises) {
      if (!isPlainObject(ex)) continue;
      // 3. No instanceId: given one from its position
      // (src/features/program/programTypes.ts:1261-1294, :1363-1367;
      // functions/lib/programCommands.js:1180-1222).
      if (ex.instanceId === undefined || ex.instanceId === null)
        bump(out, "planExercise.noInstanceId");
      // 3. An old name, read as the catalogue's
      // (src/features/program/programTypes.ts:1287-1289).
      if (isOldNameFor(ex.exerciseId, ex.name))
        bump(out, "planExercise.oldName");
      // Also found: no movement category, inferred on read
      // (src/features/program/programTypes.ts:1295-1296).
      if (ex.movementCategory === undefined)
        bump(out, "planExercise.noMovementCategory");
      // Also found: no set anchor, stamped on every load
      // (src/features/program/migrations.ts:223-248).
      if (ex.baseSets === undefined) bump(out, "planExercise.noBaseSets");
    }
  }
  return out;
}

/* ─── 9: the block archive, users/{uid}/trainingBlocks/{id} ──────────── */

/**
 * A pre-Blk2 archive row. `today` is the UTC day key the count runs on.
 */
function trainingBlockShapes(block, today) {
  const out = {};
  if (!isPlainObject(block)) return out;
  // 9. The pre-Blk2 preset (src/features/program/trainingBlock.ts:66-71,
  // :349-352, :389): Blk2 writes `focus` and `pace` instead.
  if (block.preset !== undefined) bump(out, "trainingBlock.preBlk2Preset");
  // 9. A row still open: only a pre-Blk2 block was ever stored active here,
  // and the card adopts one while its window is open
  // (src/components/program/TrainingBlockCard.tsx:261-275,
  // src/features/program/trainingBlock.ts:289-333).
  if (block.status === "active") {
    bump(out, "trainingBlock.openPreBlk2Row");
    const weeks = finite(block.durationWeeks) ? block.durationWeeks : 0;
    if (isDayKey(block.startDate) && isDayKey(today)) {
      const [y, m, d] = block.startDate.split("-").map(Number);
      const end = Date.UTC(y, m - 1, d + weeks * 7);
      const [ty, tm, td] = today.split("-").map(Number);
      if (Date.UTC(ty, tm - 1, td) < end)
        bump(out, "trainingBlock.openPreBlk2RowInWindow");
    }
  }
  return out;
}

/* ─── 2: saved runs, users/{uid}/runs/{id} ───────────────────────────── */

function savedRunShapes(run) {
  const out = {};
  if (!isPlainObject(run)) return out;
  // 2. No `date`: the day comes from `completedAt`
  // (src/lib/savedRuns.ts:347, src/lib/runExecutionEvidence.ts:28-33), and
  // every windowed read runs a second query for it
  // (src/lib/savedRuns.ts:481-528).
  if (!isDayKey(run.date)) bump(out, "run.noDate");
  // Also found: a run that keeps only the old plain `templateId`
  // (src/lib/savedRuns.ts:407-410).
  if (
    !text(run.actualTemplateId) &&
    !text(run.plannedTemplateId) &&
    text(run.templateId)
  )
    bump(out, "run.legacyTemplateIdOnly");
  // Also found: route quality stored as a bare string
  // (src/lib/savedRuns.ts:373-378).
  if (typeof run.routeQuality === "string") bump(out, "run.routeQualityString");
  // Also found: the shoe only in the launch config
  // (src/lib/savedRuns.ts:416).
  if (
    !text(run.shoeId) &&
    isPlainObject(run.runConfig) &&
    text(run.runConfig.shoeId)
  )
    bump(out, "run.shoeInConfigOnly");
  // Also found: kilometres in `distanceKm` instead of metres in `distance`
  // (functions/lib/lifetimeAccrual.js:48-62).
  if (!Number(run.distance) && Number(run.distanceKm))
    bump(out, "run.distanceKmOnly");
  return out;
}

/* ─── 3: saved workouts, users/{uid}/workouts/{id} ───────────────────── */

function savedWorkoutShapes(workout) {
  const out = {};
  if (!isPlainObject(workout)) return out;
  // Also found: `date` an ISO time or a Timestamp, not a day key
  // (src/lib/savedWorkouts.ts:163-184; the range query reads a day past
  // each bound for it, :284-310).
  if (!isDayKey(workout.date)) bump(out, "workout.dateNotDayKey");
  // Also found: no stated `totalVolume`, the volume derived from the sets
  // (functions/lib/workoutVolume.js:37-55).
  const stated = Number(workout.totalVolume);
  if (!(Number.isFinite(stated) && stated > 0) && liftVolumeKgFor(workout) > 0)
    bump(out, "workout.noTotalVolume");

  const exercises = Array.isArray(workout.exercises) ? workout.exercises : [];
  for (const ex of exercises) {
    if (!isPlainObject(ex)) continue;
    // 3. The exercise named `name`, not `exerciseName`
    // (src/lib/savedWorkouts.ts:193-197).
    const legacyName =
      typeof ex.exerciseName !== "string" && typeof ex.name === "string";
    if (legacyName) bump(out, "workoutExercise.legacyNameField");
    // 3. An old name, read as the catalogue's
    // (src/lib/savedWorkouts.ts:198-208).
    if (isOldNameFor(ex.exerciseId, legacyName ? ex.name : ex.exerciseName))
      bump(out, "workoutExercise.oldName");
    const sets = Array.isArray(ex.sets) ? ex.sets : [];
    for (const set of sets) {
      if (!isPlainObject(set)) continue;
      // 3. A set with no type, read as working or by weight
      // (src/lib/savedWorkouts.ts:47-49, src/features/program/lastSets.ts:166-170,
      // src/lib/workoutBests.ts:70, src/lib/prTracking.ts:98).
      if (set.type === undefined || set.type === null)
        bump(out, "workoutSet.noType");
      // 3. The load in `weight`, not `weightKg`
      // (src/lib/savedWorkouts.ts:210-214).
      if (typeof set.weightKg !== "number" && typeof set.weight === "number")
        bump(out, "workoutSet.legacyWeightField");
    }
  }
  return out;
}

/* ─── 4: meals, water, the scan counter ──────────────────────────────── */

/** users/{uid}/meals/{id} */
function mealShapes(meal) {
  const out = {};
  if (!isPlainObject(meal)) return out;
  // 4. The bare macro form, read where `total*` is missing
  // (src/lib/mealTotals.ts:145-148, src/lib/lifetimeMealDays.ts:42-50,
  // functions/lib/badgeAwards.js:292-295, :311-313).
  const bare = ["Calories", "Protein", "Carbs", "Fat"].some((macro) => {
    const total = meal[`total${macro}`];
    const plain = meal[macro.toLowerCase()];
    return (
      (total === undefined || total === null) &&
      plain !== undefined &&
      plain !== null
    );
  });
  if (bare) bump(out, "meal.bareMacros");
  return out;
}

/** users/{uid}/waterLog/{day} */
function waterShapes(day) {
  const out = {};
  if (!isPlainObject(day)) return out;
  // 4. Glasses, not millilitres (src/lib/waterUnits.ts:52-63,
  // functions/lib/badgeRules.js:392-398).
  if (!finite(day.ml) && finite(day.glasses)) bump(out, "water.glasses");
  // 4. The day's target in glasses (src/lib/waterUnits.ts:70-101,
  // functions/lib/badgeRules.js:402-411).
  const mlTarget = finite(day.targetMl) && day.targetMl > 0;
  if (
    !mlTarget &&
    (typeof day.targetGlasses === "number" ||
      typeof day.targetWaterGlasses === "number")
  )
    bump(out, "water.glassesTarget");
  return out;
}

/** scanUsage/{uid}: the AI meal-scan counter. */
function scanUsageShapes(usage) {
  const out = {};
  if (!isPlainObject(usage)) return out;
  // 4. The monthly counter before F1b's daily one. Nothing reads it.
  if (has(usage, "count") || has(usage, "month"))
    bump(out, "scanUsage.monthlyCounter");
  // 4. A counter each for photos and typed meals, before the one shared
  // `ai` count of 23 December 2026 (functions/lib/aiScanQuota.js). Nothing
  // reads one: a count lasts a day, so there is nothing in it to convert.
  if (
    ["text_ai", "image_ai", "text_ai_refunds", "image_ai_refunds"].some((key) =>
      has(usage, key)
    )
  )
    bump(out, "scanUsage.perKindCounters");
  // Also found: a `timezone` nothing reads.
  if (has(usage, "timezone")) bump(out, "scanUsage.timezone");
  return out;
}

/* ─── 5, 6 and 8: the profile, users/{uid} ───────────────────────────── */

/** `attestedWeeklyRateKg` (src/lib/goalWeightPlan.ts:458-473). */
function attestedWeeklyRateKg(profile) {
  const rate = (profile && profile.weeklyRateKg) ?? 0;
  if (!Number.isFinite(rate) || rate === 0) return null;
  const phase = profile && profile.program && profile.program.goal;
  const phaseDirection =
    phase === "cut" ? "lose" : phase === "lean bulk" ? "gain" : null;
  if (phaseDirection === null) return null;
  const rateDirection = rate < 0 ? "lose" : "gain";
  return phaseDirection === rateDirection ? rate : null;
}

/** `isValidWeekSchedule` (src/lib/scheduleUtils.ts:335-350). */
function isValidWeekSchedule(schedule) {
  if (!Array.isArray(schedule) || schedule.length !== 7) return false;
  const seen = [];
  for (const entry of schedule) {
    if (!isPlainObject(entry)) return false;
    if (typeof entry.day !== "number" || entry.day < 0 || entry.day > 6)
      return false;
    if (seen.includes(entry.day)) return false;
    seen.push(entry.day);
    if (!VALID_DAY_TYPES.includes(entry.type)) return false;
  }
  return seen.length === 7;
}

/**
 * `now` is epoch ms; `hasPlan` whether the account has
 * `programState/current`.
 */
function profileShapes(profile, { now, hasPlan = false } = {}) {
  const out = {};
  if (!isPlainObject(profile)) return out;

  // 5. A weekly rate whose sign the phase does not attest: the unsigned
  // pre-NUTR-M2 form (src/lib/goalWeightPlan.ts:440-473, :197-216).
  if (
    finite(profile.weeklyRateKg) &&
    profile.weeklyRateKg !== 0 &&
    attestedWeeklyRateKg(profile) === null
  ) {
    bump(out, "profile.weeklyRateUnattested");
    // The case the reader names: a cutter at +0.5, read as +550 kcal.
    if (
      isPlainObject(profile.program) &&
      profile.program.goal === "cut" &&
      profile.weeklyRateKg > 0
    )
      bump(out, "profile.weeklyRateCutPositive");
  }

  // 6. The old run target (src/lib/scheduleUtils.ts:490-516,
  // src/features/program/migrations.ts:691, functions/lib/perfScoring.js:309-318,
  // functions/lib/fellBehindWeek.js:228-233, functions/lib/leaguePlanned.js:183-186).
  const runs = profile.weeklyRunsTarget;
  const runDays = profile.weeklyRunDaysTarget;
  const hasRuns = runs !== undefined && runs !== null;
  const hasRunDays = runDays !== undefined && runDays !== null;
  if (hasRuns && !hasRunDays) bump(out, "profile.weeklyRunsTargetOnly");
  if (hasRuns && hasRunDays && runs !== runDays)
    bump(out, "profile.weeklyRunsTargetDisagrees");
  // Not old: setup and Settings write both, equal (src/pages/Onboarding.tsx:1405-1406,
  // src/lib/scheduleUtils.ts:521-528). Counted so the field's removal is sized.
  if (hasRuns && hasRunDays && runs === runDays)
    bump(out, "profile.weeklyRunsTargetBothEqual");

  // 8. An age and no year of birth (src/lib/age.ts:101-113).
  const hasAge = profile.age !== undefined && profile.age !== null;
  if (hasAge && !Number.isInteger(profile.birthYear))
    bump(out, "profile.ageWithoutBirthYear");
  // Also found: setup's old age range, read by nothing (src/lib/auth.tsx:595-598).
  if (has(profile.onboarding, "ageRange"))
    bump(out, "profile.onboardingAgeRange");

  // 8. The onboarding free week (src/lib/subscription.ts:99-118, :139-147,
  // :164; functions/helpers.js:48-51; functions/lib/checkoutTrial.js:83-87).
  // `null` is what a new profile stores (src/lib/auth.tsx:785).
  if (profile.trialExpiresAt) {
    bump(out, "profile.trialExpiresAt");
    const expires = millisOf(profile.trialExpiresAt);
    if (Number.isFinite(expires) && expires > now)
      bump(out, "profile.trialExpiresAtLive");
    // The flag backfillTrialFlag.js stamps on such a profile
    // (functions/lib/backfillTrialFlag.js:38-47).
    if (profile.hasUsedTrial !== true)
      bump(out, "profile.trialExpiresAtNoHasUsedTrial");
  }

  // 8. Set up before setup was stamped: the start day falls back to
  // `createdAt` (src/features/program/newRunner.ts:182-185,
  // src/lib/homeProStrip.ts:39).
  if (
    profile.onboardingCompletedAt === undefined ||
    profile.onboardingCompletedAt === null
  ) {
    bump(out, "profile.noOnboardingCompletedAt");
    if (hasPlan) bump(out, "profile.noOnboardingCompletedAtWithPlan");
  }

  // Also found: a week layout the loader regenerates
  // (src/features/program/migrations.ts:667-699, src/features/program/useProgram.ts:434-450).
  // One a newer build wrote is left alone (:682-684).
  const scheduleVersion = finite(profile.weekScheduleVersion)
    ? profile.weekScheduleVersion
    : 0;
  if (
    scheduleVersion <= CURRENT_WEEKSCHEDULE_VERSION &&
    !(
      scheduleVersion === CURRENT_WEEKSCHEDULE_VERSION &&
      isValidWeekSchedule(profile.weekSchedule)
    )
  )
    bump(out, "profile.weekScheduleStale");
  return out;
}

/* ─── 6: reminders, users/{uid}/settings/{reminders,streakReminder,…} ── */

/** `streakReminderTime`'s test (src/lib/reminderChoices.ts:106-117). */
function isReminderTime(time) {
  if (typeof time !== "string") return false;
  const match = /^(\d{2}):(\d{2})$/.exec(time);
  return !!match && Number(match[1]) <= 23 && Number(match[2]) <= 59;
}

/**
 * The four settings documents as read (each null when absent).
 */
function reminderShapes({
  reminders,
  streakReminder,
  reviewReminder,
  push,
} = {}) {
  const out = {};
  // 6. The streak's one switch unwritten, so the old switches answer
  // (src/lib/reminderChoices.ts:131-157, functions/lib/reminderChoices.js:79-99,
  // :125-145).
  const streakUnwritten = !(
    isPlainObject(reminders) && typeof reminders.streakEnabled === "boolean"
  );
  if (streakUnwritten) {
    bump(out, "reminders.streakChoiceUnwritten");
    if (
      has(streakReminder, "enabled") ||
      has(streakReminder, "primingShown") ||
      has(push, "streak")
    )
      bump(out, "reminders.streakAnsweredByOldFields");
  }
  // 6. The streak's time from the old document
  // (src/lib/reminderChoices.ts:149-152).
  if (
    !(isPlainObject(reminders) && isReminderTime(reminders.streakTime)) &&
    isPlainObject(streakReminder) &&
    isReminderTime(streakReminder.time)
  )
    bump(out, "reminders.streakTimeFromOldField");
  // 6. The review's switch unwritten (src/lib/reminderChoices.ts:163-177,
  // functions/lib/reminderChoices.js:104-113, :147-160).
  const reviewUnwritten = !(
    isPlainObject(reminders) && typeof reminders.reviewEnabled === "boolean"
  );
  if (reviewUnwritten) {
    bump(out, "reminders.reviewChoiceUnwritten");
    if (has(reviewReminder, "enabled") || has(push, "recap"))
      bump(out, "reminders.reviewAnsweredByOldFields");
  }
  // 6. Any old field still stored, read or not (the header's "an old name
  // read as a fallback, never written", src/lib/reminderChoices.ts:35-40).
  if (
    has(streakReminder, "enabled") ||
    has(streakReminder, "time") ||
    has(streakReminder, "primingShown") ||
    has(reviewReminder, "enabled") ||
    has(push, "streak") ||
    has(push, "recap")
  )
    bump(out, "reminders.oldFieldsStored");
  return out;
}

/* ─── 7: progress photos, users/{uid}/progressPhotos/{id} ────────────── */

function progressPhotoShapes(photo) {
  const out = {};
  if (!isPlainObject(photo)) return out;
  // 7. Old encryption: no version and no stored key
  // (src/lib/progressPhotoCrypto.ts:80-110). A zero IV was stored
  // unencrypted (:87); any other IV under a key derived from the uid
  // (:88-110).
  if (
    photo.encryptionVersion === undefined &&
    photo.encryptionKey === undefined
  ) {
    bump(out, "photo.legacyEncryption");
    const zeroIv =
      Array.isArray(photo.iv) &&
      photo.iv.length === 12 &&
      photo.iv.every((n) => n === 0);
    bump(out, zeroIv ? "photo.legacyZeroIv" : "photo.legacyUidDerivedKey");
  }
  // Also found: no pose, taken from the old check-in documents
  // (src/lib/progressPhotos.ts:160, :254-260).
  if (!POSES.includes(photo.pose)) bump(out, "photo.noPose");
  // Also found: no day key, taken from when it was added
  // (src/lib/progressPhotos.ts:142-147).
  if (!isDayKey(photo.date)) bump(out, "photo.noDayKey");
  return out;
}

/* ─── 10: one-time maintenance ───────────────────────────────────────── */

/** `_inferCategoryForBackfill` (functions/index.js:7224-7232). */
function inferCategoryForBackfill(name, exerciseId) {
  const haystack = `${name || ""} ${exerciseId || ""}`.toLowerCase();
  for (const rule of BACKFILL_CATEGORY_RULES) {
    for (const keyword of rule.keywords) {
      if (haystack.includes(keyword)) return rule.category;
    }
  }
  return "core";
}

/**
 * activities/{id} by `authorId` and `type == "workout"`: the muscle-group
 * re-tag `backfillMyActivityCategories` would make
 * (functions/index.js:7258-7303), which OneTimeMaintenance calls once per
 * account per DEVICE (its done-flag is localStorage
 * `${uid}:tropos.muscleGroupsBackfilled.v1`,
 * src/components/OneTimeMaintenance.tsx:51-81), so production holds no
 * record of it.
 */
function activityRetagShapes(activity) {
  const out = {};
  if (!isPlainObject(activity) || activity.type !== "workout") return out;
  const created = millisOf(activity.createdAt);
  if (Number.isFinite(created) && created < MUSCLE_GROUP_FIX_MS)
    bump(out, "activity.postedBeforeMuscleGroupFix");
  const exercises = Array.isArray(activity.exercises) ? activity.exercises : [];
  if (exercises.length === 0) return out;
  const fresh = [];
  for (const ex of exercises) {
    const name = ex && typeof ex.name === "string" ? ex.name : "";
    const exerciseId =
      ex && typeof ex.exerciseId === "string" ? ex.exerciseId : "";
    const category = inferCategoryForBackfill(name, exerciseId);
    if (!fresh.includes(category)) fresh.push(category);
  }
  const existing = Array.isArray(activity.muscleGroups)
    ? activity.muscleGroups
    : [];
  const same =
    existing.length === fresh.length &&
    existing.every((m, i) => m === fresh[i]);
  if (!same) bump(out, "activity.muscleGroupRetagPending");
  return out;
}

/**
 * A saved workout the lift-volume re-credit has not reached: it has volume
 * (`liftVolumeKgFor`, functions/lib/lifetimeAccrual.js:38-46) and no
 * `users/{uid}/lifetime/applied_lift_{id}` marker
 * (functions/index.js:5179-5228, :7420-7428). OneTimeMaintenance's flag is
 * localStorage `${uid}:tropos.liftVolumeRecredited.v1`
 * (src/components/OneTimeMaintenance.tsx:105-176).
 */
function liftRecreditShapes(workoutId, workout, lifetimeIds) {
  const out = {};
  if (!isPlainObject(workout)) return out;
  if (
    liftVolumeKgFor(workout) > 0 &&
    !lifetimeIds.has(`applied_lift_${workoutId}`)
  )
    bump(out, "workout.liftVolumeNotCredited");
  return out;
}

/**
 * users/{uid}/public/profile: `displayNameLower` missing or not the name's
 * own, which OneTimeMaintenance writes once per account per device
 * (src/components/OneTimeMaintenance.tsx:172-216; flag localStorage
 * `${uid}:tropos.displayNameLower.backfilled.v1`) and searchUsers falls
 * back from (src/lib/socialApi.ts:699-740). `users/{uid}` never carries the
 * field (src/lib/auth.tsx:2014-2024, functions/index.js:1168-1173).
 */
function publicProfileShapes(publicProfile) {
  const out = {};
  if (!isPlainObject(publicProfile)) return out;
  const name = publicProfile.displayName;
  if (typeof name !== "string" || name === "") return out;
  const lower = publicProfile.displayNameLower;
  if (lower === undefined || lower === null)
    bump(out, "publicProfile.displayNameLowerMissing");
  else if (lower !== name.toLowerCase())
    bump(out, "publicProfile.displayNameLowerStale");
  return out;
}

/**
 * Also found: users/{uid}/stats/prMap kept under the old names, rebuilt
 * from the history on its next load (src/lib/liftRecordsStore.ts:85-88,
 * :111-126).
 */
function liftRecordsShapes(records) {
  const out = {};
  if (!isPlainObject(records)) return out;
  const holdsOldNames = [
    records.map,
    records.sessionCounts,
    records.volumeBest,
  ].some(
    (byName) =>
      isPlainObject(byName) && Object.keys(byName).some(isOldExerciseName)
  );
  if (records.names !== RECORD_NAMES && holdsOldNames)
    bump(out, "liftRecords.oldNames");
  return out;
}

module.exports = {
  CURRENT_PROGRAM_SCHEMA_VERSION,
  CURRENT_WEEKSCHEDULE_VERSION,
  WEEK_STARTS_ON,
  LEGACY_COMPLETED_STATUSES,
  RENAMED_EXERCISES,
  RECORD_NAMES,
  VALID_DAY_TYPES,
  POSES,
  BACKFILL_CATEGORY_RULES,
  MUSCLE_GROUP_FIX_MS,
  isDayKey,
  isSundayAnchoredWeekKey,
  planShapes,
  trainingBlockShapes,
  savedRunShapes,
  savedWorkoutShapes,
  mealShapes,
  waterShapes,
  scanUsageShapes,
  profileShapes,
  reminderShapes,
  progressPhotoShapes,
  activityRetagShapes,
  liftRecreditShapes,
  publicProfileShapes,
  liftRecordsShapes,
};

#!/usr/bin/env node
/**
 * Count the data production still holds in an older shape (Compat1,
 * operator-run). Read-only: it writes nothing, and it prints counts only,
 * never an account's id, name or any stored value.
 *
 * Compat1 (owner, 19 December 2026): until the App Store launch the code
 * keeps nothing for data saved in an older shape. Each old shape is counted
 * here first. A shape nothing holds loses its reader at once; one that
 * something holds is converted once by a one-off script (a dry run, then a
 * run with the owner's OK), and then its reader goes.
 *
 * What is counted, and the reader each count comes from, is in
 * `lib/oldDataShapes.js`: every predicate there is the reader's own test
 * for its old shape, with the file and line it was copied from. For each
 * shape this prints how many documents hold it, how many accounts, and,
 * for a shape of something inside a document (a run day, an exercise, a
 * set), how many of those. A zero is printed too: a zero is what lets a
 * reader go.
 *
 * Reads, per account (`users` listed with `listDocuments`, so an account
 * whose profile is gone but whose data is not is counted too):
 *   users/{uid}                                the profile
 *   users/{uid}/public/profile                 the public projection
 *   users/{uid}/programState/current           the plan
 *   users/{uid}/trainingBlocks                 the block archive
 *   users/{uid}/runs                           saved runs (a few fields)
 *   users/{uid}/workouts                       saved workouts
 *   users/{uid}/meals                          meals (the macro fields)
 *   users/{uid}/waterLog                       water days (a few fields)
 *   users/{uid}/progressPhotos                 photos (a few fields)
 *   users/{uid}/progressCheckins               counted only
 *   users/{uid}/settings/{reminders,streakReminder,reviewReminder,push}
 *   users/{uid}/stats/prMap                    the best-lift map
 *   users/{uid}/lifetime                       document ids only
 *   scanUsage/{uid}                            the AI meal-scan counter
 *   activities where authorId == uid and type == "workout"
 *
 * Usage (run from the repo root):
 *
 *   GOOGLE_APPLICATION_CREDENTIALS=/path/to/service-account.json \
 *     node functions/scripts/countOldDataShapes.js adaptive-fitness-af8bb
 *
 * (`--project adaptive-fitness-af8bb` works as well.) The workflow
 * `.github/workflows/count-old-data.yml` runs it against production.
 *
 * Exits 0 once every account was read, whatever the counts say. It exits 1
 * only when it could not count: a read failed (counted by error code, the
 * account unnamed) or the arguments were wrong.
 *
 * Delete this script, lib/oldDataShapes.js, its test and its workflow once
 * the readers they count are gone (Compat1 call 2).
 */
"use strict";

const shapes = require("../lib/oldDataShapes");

const CONCURRENCY = 4;

/** Each shape, in the brief's order: its group and what it is. `unit`
 *  names what `items` counts, for a shape of something inside a document. */
const SHAPES = [
  [
    "1. Run days in the plan (programState/current.runDays)",
    [
      [
        "runDay.legacyCompletedStatus",
        "status completed_exact, completed_modified or completed_late",
        "run days",
      ],
      [
        "runDay.noStatus",
        "no status, read from the old completed boolean",
        "run days",
      ],
      [
        "runDay.noStatusCompletedTrue",
        "no status and completed: true, read as completed_exact",
        "run days",
      ],
      ["runDay.noDate", "no date", "run days"],
    ],
  ],
  [
    "2. Saved runs (runs)",
    [
      [
        "run.noDate",
        "no date: the day comes from completedAt, read by a second query",
      ],
    ],
  ],
  [
    "3. Exercises and sets (programState/current, workouts)",
    [
      [
        "planExercise.noInstanceId",
        "plan exercise with no instanceId",
        "exercises",
      ],
      [
        "planExercise.oldName",
        "plan exercise under a name the rename map reads as the catalogue's",
        "exercises",
      ],
      [
        "workoutExercise.oldName",
        "saved exercise under an old name",
        "exercises",
      ],
      [
        "workoutExercise.legacyNameField",
        "saved exercise named in `name`, not `exerciseName`",
        "exercises",
      ],
      ["workoutSet.noType", "saved set with no type", "sets"],
      [
        "workoutSet.legacyWeightField",
        "saved set with its load in `weight`, not `weightKg`",
        "sets",
      ],
    ],
  ],
  [
    "4. Water, meals and the meal-scan counter (waterLog, meals, scanUsage)",
    [
      ["water.glasses", "water day in glasses, no ml"],
      ["water.glassesTarget", "water day's target in glasses, no targetMl"],
      ["meal.bareMacros", "meal in the bare calories/protein/carbs/fat form"],
      [
        "scanUsage.monthlyCounter",
        "the monthly scan counter before F1b's daily one",
      ],
      [
        "scanUsage.perKindCounters",
        "a scan counter each for photos and typed meals, before the shared one",
      ],
    ],
  ],
  [
    "5. Goal-weight rate (users/{uid})",
    [
      [
        "profile.weeklyRateUnattested",
        "weeklyRateKg whose sign the phase does not attest",
      ],
      [
        "profile.weeklyRateCutPositive",
        "of those, a cut with a positive rate (read as +550 kcal)",
      ],
    ],
  ],
  [
    "6. Run target and reminders (users/{uid}, settings)",
    [
      [
        "profile.weeklyRunsTargetOnly",
        "weeklyRunsTarget with no weeklyRunDaysTarget",
      ],
      ["profile.weeklyRunsTargetDisagrees", "both, unequal"],
      [
        "profile.weeklyRunsTargetBothEqual",
        "both, equal (what setup and Settings write today)",
      ],
      [
        "reminders.streakChoiceUnwritten",
        "streak reminder's one switch unwritten, so the old fields answer",
      ],
      [
        "reminders.streakAnsweredByOldFields",
        "of those, an old streak field is stored",
      ],
      [
        "reminders.streakTimeFromOldField",
        "streak time read from the old document",
      ],
      ["reminders.reviewChoiceUnwritten", "review reminder's switch unwritten"],
      [
        "reminders.reviewAnsweredByOldFields",
        "of those, an old review field is stored",
      ],
      [
        "reminders.oldFieldsStored",
        "any old reminder field stored, read or not",
      ],
    ],
  ],
  [
    "7. Progress photos (progressPhotos)",
    [
      [
        "photo.legacyEncryption",
        "no encryption version or key: the old reader",
      ],
      ["photo.legacyZeroIv", "of those, a zero IV (stored unencrypted)"],
      ["photo.legacyUidDerivedKey", "of those, a key derived from the uid"],
    ],
  ],
  [
    "8. Profile (users/{uid})",
    [
      ["profile.ageWithoutBirthYear", "age and no year of birth"],
      ["profile.trialExpiresAt", "a free-week trialExpiresAt"],
      ["profile.trialExpiresAtLive", "of those, still in the future"],
      [
        "profile.trialExpiresAtNoHasUsedTrial",
        "of those, without hasUsedTrial",
      ],
      ["profile.noOnboardingCompletedAt", "no onboardingCompletedAt"],
      [
        "profile.noOnboardingCompletedAtWithPlan",
        "of those, the account has a plan",
      ],
    ],
  ],
  [
    "9. Plan version, week anchor and blocks (programState/current, trainingBlocks)",
    [
      [
        "plan.belowSchemaVersion",
        `below programSchemaVersion ${shapes.CURRENT_PROGRAM_SCHEMA_VERSION} (plan.schemaVersion.* splits them)`,
      ],
      ["plan.sundayWeekKey", "a week key on the old Sunday anchor"],
      ["plan.noLiftWeekKey", "no liftWeekKey"],
      [
        "plan.adoptedPreBlk2Block",
        "a pre-Blk2 block adopted into the plan (owned: false)",
      ],
      ["trainingBlock.preBlk2Preset", "archive row with a pre-Blk2 preset"],
      ["trainingBlock.openPreBlk2Row", "archive row still active (pre-Blk2)"],
      [
        "trainingBlock.openPreBlk2RowInWindow",
        "of those, its window still open (the card would adopt it)",
      ],
    ],
  ],
  [
    "10. One-time maintenance (activities, workouts, lifetime, public/profile)",
    [
      [
        "activity.muscleGroupRetagPending",
        "workout post the muscle-group re-tag would change",
      ],
      [
        "activity.postedBeforeMuscleGroupFix",
        "workout post from before the fix (28 April 2026)",
      ],
      [
        "workout.liftVolumeNotCredited",
        "workout with lift volume and no lifetime marker (re-credit pending)",
      ],
      [
        "publicProfile.displayNameLowerMissing",
        "public profile with a name and no displayNameLower",
      ],
      [
        "publicProfile.displayNameLowerStale",
        "public profile whose displayNameLower is not its name's",
      ],
    ],
  ],
  [
    "11. Also found",
    [
      [
        "runDay.raceCompletedUnlinked",
        "run day with the paper status race_completed_unlinked",
        "run days",
      ],
      ["runDay.noWeekKey", "run day with no weekKey", "run days"],
      ["runDay.noId", "run day with no id", "run days"],
      [
        "runDay.noType",
        "run day with no type (a race told by its template)",
        "run days",
      ],
      ["plan.structuredRunMode", "plan on the retired structured run mode"],
      [
        "plan.noPrimaryGoal",
        "plan with no primaryGoal, filled from the profile",
      ],
      [
        "planExercise.noMovementCategory",
        "plan exercise with no movementCategory",
        "exercises",
      ],
      [
        "planExercise.noBaseSets",
        "plan exercise with no baseSets anchor",
        "exercises",
      ],
      [
        "run.legacyTemplateIdOnly",
        "saved run with only the old plain templateId",
      ],
      [
        "run.routeQualityString",
        "saved run with routeQuality as a bare string",
      ],
      ["run.shoeInConfigOnly", "saved run with its shoe only in runConfig"],
      ["run.distanceKmOnly", "saved run with distanceKm and no distance"],
      ["workout.dateNotDayKey", "saved workout whose date is not a day key"],
      [
        "workout.noTotalVolume",
        "saved workout with volume but no stated totalVolume",
      ],
      ["scanUsage.timezone", "scan counter with a timezone nothing reads"],
      ["profile.onboardingAgeRange", "profile with setup's old age range"],
      [
        "profile.weekScheduleStale",
        "profile whose week layout the loader regenerates",
      ],
      ["photo.noPose", "photo with no pose, read from the old check-ins"],
      ["photo.noDayKey", "photo with no day key"],
      [
        "progressCheckins",
        "old check-in documents photos read their pose from",
      ],
      ["liftRecords.oldNames", "best-lift map kept under old exercise names"],
    ],
  ],
];

/** Runs `worker` over `items`, at most `CONCURRENCY` at a time. */
async function eachLimited(items, worker) {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, items.length) }, async () => {
      while (next < items.length) await worker(items[next++]);
    })
  );
}

/** Per shape: documents, items and the accounts holding it. The accounts
 *  are kept as a count of distinct ids in memory and never printed. */
function createTally() {
  const byKey = {};
  const entry = (key) =>
    (byKey[key] = byKey[key] || { documents: 0, items: 0, holders: {} });
  return {
    /** One document's `{ shapeKey: n }`. */
    addDocument(uid, counts) {
      for (const [key, n] of Object.entries(counts)) {
        if (!(n > 0)) continue;
        const e = entry(key);
        e.documents += 1;
        e.items += n;
        e.holders[uid] = true;
      }
    },
    /** `documents` documents of one account holding `key`. */
    addDocuments(uid, key, documents) {
      if (!(documents > 0)) return;
      const e = entry(key);
      e.documents += documents;
      e.items += documents;
      e.holders[uid] = true;
    },
    get(key) {
      const e = byKey[key];
      return e
        ? {
            documents: e.documents,
            items: e.items,
            accounts: Object.keys(e.holders).length,
          }
        : { documents: 0, items: 0, accounts: 0 };
    },
    keys() {
      return Object.keys(byKey);
    },
  };
}

const RUN_FIELDS = [
  "date",
  "actualTemplateId",
  "plannedTemplateId",
  "templateId",
  "routeQuality",
  "shoeId",
  "runConfig.shoeId",
  "distance",
  "distanceKm",
];
const MEAL_FIELDS = [
  "totalCalories",
  "calories",
  "totalProtein",
  "protein",
  "totalCarbs",
  "carbs",
  "totalFat",
  "fat",
];
const WATER_FIELDS = [
  "ml",
  "glasses",
  "targetMl",
  "targetGlasses",
  "targetWaterGlasses",
];
const PHOTO_FIELDS = [
  "iv",
  "encryptionVersion",
  "encryptionKey",
  "pose",
  "date",
];
const ACTIVITY_FIELDS = ["type", "createdAt", "exercises", "muscleGroups"];
const REMINDER_DOCS = ["reminders", "streakReminder", "reviewReminder", "push"];

const dataOf = (snap) => (snap.exists ? snap.data() || {} : null);

/** Everything one account holds that a shape is read from. */
async function countAccount(firestore, uid, tally, scanned, today, now) {
  const user = `users/${uid}`;
  const [
    profileSnap,
    publicSnap,
    planSnap,
    blocks,
    runs,
    workouts,
    meals,
    water,
    photos,
    checkIns,
    reminderSnaps,
    prMapSnap,
    lifetime,
    scanSnap,
    activities,
  ] = await Promise.all([
    firestore.doc(user).get(),
    firestore.doc(`${user}/public/profile`).get(),
    firestore.doc(`${user}/programState/current`).get(),
    firestore.collection(`${user}/trainingBlocks`).get(),
    firestore
      .collection(`${user}/runs`)
      .select(...RUN_FIELDS)
      .get(),
    firestore.collection(`${user}/workouts`).get(),
    firestore
      .collection(`${user}/meals`)
      .select(...MEAL_FIELDS)
      .get(),
    firestore
      .collection(`${user}/waterLog`)
      .select(...WATER_FIELDS)
      .get(),
    firestore
      .collection(`${user}/progressPhotos`)
      .select(...PHOTO_FIELDS)
      .get(),
    firestore.collection(`${user}/progressCheckins`).count().get(),
    Promise.all(
      REMINDER_DOCS.map((name) =>
        firestore.doc(`${user}/settings/${name}`).get()
      )
    ),
    firestore.doc(`${user}/stats/prMap`).get(),
    firestore.collection(`${user}/lifetime`).select().get(),
    firestore.doc(`scanUsage/${uid}`).get(),
    firestore
      .collection("activities")
      .where("authorId", "==", uid)
      .where("type", "==", "workout")
      .select(...ACTIVITY_FIELDS)
      .get(),
  ]);

  const plan = dataOf(planSnap);
  const profile = dataOf(profileSnap);
  if (profile) {
    scanned.profiles += 1;
    tally.addDocument(
      uid,
      shapes.profileShapes(profile, { now, hasPlan: !!plan })
    );
  }
  if (plan) {
    scanned.plans += 1;
    tally.addDocument(uid, shapes.planShapes(plan));
  }
  const publicProfile = dataOf(publicSnap);
  if (publicProfile) {
    scanned.publicProfiles += 1;
    tally.addDocument(uid, shapes.publicProfileShapes(publicProfile));
  }
  for (const doc of blocks.docs) {
    scanned.trainingBlocks += 1;
    tally.addDocument(uid, shapes.trainingBlockShapes(doc.data(), today));
  }
  for (const doc of runs.docs) {
    scanned.runs += 1;
    tally.addDocument(uid, shapes.savedRunShapes(doc.data()));
  }
  const lifetimeIds = new Set(lifetime.docs.map((doc) => doc.id));
  for (const doc of workouts.docs) {
    scanned.workouts += 1;
    tally.addDocument(uid, shapes.savedWorkoutShapes(doc.data()));
    tally.addDocument(
      uid,
      shapes.liftRecreditShapes(doc.id, doc.data(), lifetimeIds)
    );
  }
  for (const doc of meals.docs) {
    scanned.meals += 1;
    tally.addDocument(uid, shapes.mealShapes(doc.data()));
  }
  for (const doc of water.docs) {
    scanned.waterDays += 1;
    tally.addDocument(uid, shapes.waterShapes(doc.data()));
  }
  for (const doc of photos.docs) {
    scanned.progressPhotos += 1;
    tally.addDocument(uid, shapes.progressPhotoShapes(doc.data()));
  }
  tally.addDocuments(uid, "progressCheckins", checkIns.data().count);
  const [reminders, streakReminder, reviewReminder, push] =
    reminderSnaps.map(dataOf);
  if (reminders || streakReminder || reviewReminder || push || profile) {
    tally.addDocument(
      uid,
      shapes.reminderShapes({ reminders, streakReminder, reviewReminder, push })
    );
  }
  const prMap = dataOf(prMapSnap);
  if (prMap) tally.addDocument(uid, shapes.liftRecordsShapes(prMap));
  const scanUsage = dataOf(scanSnap);
  if (scanUsage) {
    scanned.scanUsage += 1;
    tally.addDocument(uid, shapes.scanUsageShapes(scanUsage));
  }
  for (const doc of activities.docs) {
    scanned.workoutPosts += 1;
    tally.addDocument(uid, shapes.activityRetagShapes(doc.data()));
  }
}

/**
 * The counts, by group. `now` is epoch ms; the day the block windows are
 * judged on is its UTC day.
 */
async function countOldDataShapes(firestore, { now = Date.now() } = {}) {
  const today = new Date(now).toISOString().slice(0, 10);
  const tally = createTally();
  const scanned = {
    accounts: 0,
    profiles: 0,
    publicProfiles: 0,
    plans: 0,
    trainingBlocks: 0,
    runs: 0,
    workouts: 0,
    meals: 0,
    waterDays: 0,
    progressPhotos: 0,
    scanUsage: 0,
    workoutPosts: 0,
  };
  const readErrors = {};

  const users = await firestore.collection("users").listDocuments();
  scanned.accounts = users.length;
  await eachLimited(users, async (ref) => {
    try {
      await countAccount(firestore, ref.id, tally, scanned, today, now);
    } catch (error) {
      // Counted by code alone: a message can carry a document path.
      const code = String((error && error.code) || "unknown");
      readErrors[code] = (readErrors[code] || 0) + 1;
    }
  });

  const declared = {};
  const groups = {};
  for (const [group, entries] of SHAPES) {
    groups[group] = {};
    for (const [key, what, unit] of entries) {
      declared[key] = true;
      const { documents, items, accounts } = tally.get(key);
      groups[group][key] = {
        what,
        documents,
        accounts,
        ...(unit ? { [unit]: items } : {}),
      };
    }
  }
  // The plan's version, split: `plan.schemaVersion.<n>` or `.missing`.
  const groupNamed = (number) =>
    SHAPES.find(([group]) => group.startsWith(`${number}.`))[0];
  for (const key of tally.keys().sort()) {
    if (declared[key]) continue;
    const { documents, accounts } = tally.get(key);
    const target = key.startsWith("plan.schemaVersion.")
      ? groupNamed(9)
      : groupNamed(11);
    groups[target][key] = { documents, accounts };
  }

  return { today, scanned, readErrors, shapes: groups };
}

module.exports = { countOldDataShapes, SHAPES };

if (require.main === module) {
  Promise.resolve()
    .then(async () => {
      const args = process.argv.slice(2);
      const flag = args.indexOf("--project");
      const projectId =
        flag >= 0 ? args[flag + 1] : args.find((a) => !a.startsWith("--"));
      const unknown = args.filter(
        (a, i) =>
          a.startsWith("--") &&
          a !== "--project" &&
          (flag < 0 || i !== flag + 1)
      );
      if (unknown.length > 0)
        throw new Error(`Unknown option: ${unknown.join(" ")}`);
      if (!projectId)
        throw new Error("Pass the Firebase project id as the first argument.");
      const admin = require("../lib/adminSdk");
      admin.initializeApp({ projectId });
      const report = await countOldDataShapes(admin.firestore());
      console.log(JSON.stringify({ projectId, ...report }, null, 2));
      const failed = Object.values(report.readErrors).reduce(
        (a, b) => a + b,
        0
      );
      if (failed > 0) {
        console.error(
          `${failed} account(s) could not be read; the counts above leave them out.`
        );
        process.exitCode = 1;
      } else {
        console.log(
          "Counts only: no account is named. A shape at 0 documents can lose its reader."
        );
      }
    })
    .catch((error) => {
      console.error("Old data shape count failed:", error.message);
      process.exitCode = 1;
    });
}

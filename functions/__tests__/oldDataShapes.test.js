/**
 * Compat1 call 2: the count that decides which old-shape readers can go.
 *
 * Each predicate in lib/oldDataShapes.js is fed a document in the old shape
 * its reader handles and one in today's shape, and must tell them apart.
 * The constants it copies from the client are pinned to their sources, so
 * the count cannot drift from the readers it sizes. The script is read for
 * a write call, and run end to end against an in-memory Firestore that has
 * no write method, to show it prints counts and nothing about an account.
 */
import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";

const require = createRequire(import.meta.url);
const shapes = require("../lib/oldDataShapes");
const { countOldDataShapes, SHAPES } = require("../scripts/countOldDataShapes");

const functionsDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = resolve(functionsDir, "..");
const read = (path) => readFileSync(resolve(repoRoot, path), "utf8");

/** The first capture of `pattern` in `path`, or a failure naming both. */
function capture(path, pattern) {
  const match = read(path).match(pattern);
  if (!match) throw new Error(`${pattern} not found in ${path}`);
  return match[1];
}

/** A JS literal cut out of a source file between two markers. */
function literal(path, start, end) {
  const src = read(path);
  const from = src.indexOf(start);
  const to = src.indexOf(end, from);
  if (from < 0 || to < 0) throw new Error(`${start} not found in ${path}`);
  return runInNewContext(`(${src.slice(from + start.length - 1, to + 2)})`);
}

const stringsIn = (text) => [...text.matchAll(/"([^"]+)"/g)].map((m) => m[1]);

const NOW = Date.UTC(2026, 11, 19, 12);
const TODAY = "2026-12-19";

describe("the constants the predicates copy", () => {
  it("match the client's", () => {
    expect(
      Number(
        capture(
          "src/features/program/programTypes.ts",
          /export const CURRENT_PROGRAM_SCHEMA_VERSION = (\d+) as const;/
        )
      )
    ).toBe(shapes.CURRENT_PROGRAM_SCHEMA_VERSION);
    expect(
      Number(
        capture(
          "src/features/program/programTypes.ts",
          /export const CURRENT_WEEKSCHEDULE_VERSION = (\d+) as const;/
        )
      )
    ).toBe(shapes.CURRENT_WEEKSCHEDULE_VERSION);
    expect(
      Number(
        capture(
          "src/lib/dateHelpers.ts",
          /export const WEEK_STARTS_ON = (\d+);/
        )
      )
    ).toBe(shapes.WEEK_STARTS_ON);
    expect(
      stringsIn(
        capture(
          "src/features/program/programTypes.ts",
          /export type LegacyScheduledRunStatus =([^;]+);/
        )
      )
    ).toEqual(shapes.LEGACY_COMPLETED_STATUSES);
    expect(
      Number(
        capture("src/lib/liftRecordsStore.ts", /const RECORD_NAMES = (\d+);/)
      )
    ).toBe(shapes.RECORD_NAMES);
    expect(
      stringsIn(
        capture(
          "src/lib/progressPhotos.ts",
          /export const POSES = \[([^\]]+)\]/
        )
      )
    ).toEqual(shapes.POSES);
    expect(
      stringsIn(
        capture(
          "src/lib/scheduleUtils.ts",
          /const VALID_DAY_TYPES = new Set<DayType>\(\[([^\]]+)\]\)/
        )
      )
    ).toEqual(shapes.VALID_DAY_TYPES);
  });

  it("copy the rename map", () => {
    expect(literal("src/lib/exerciseNames.ts", "> = {", "\n};")).toEqual(
      shapes.RENAMED_EXERCISES
    );
  });

  it("copy the re-tag's rules from the callable", () => {
    expect(
      literal(
        "functions/index.js",
        "const _BACKFILL_CATEGORY_RULES = [",
        "\n];"
      )
    ).toEqual(shapes.BACKFILL_CATEGORY_RULES);
  });
});

describe("day keys", () => {
  it("are real calendar days", () => {
    expect(shapes.isDayKey("2026-12-16")).toBe(true);
    expect(shapes.isDayKey("2026-02-30")).toBe(false);
    expect(shapes.isDayKey("2026-04-01T10:00:00.000Z")).toBe(false);
    expect(shapes.isDayKey(undefined)).toBe(false);
  });

  it("tell the Sunday anchor from the Monday one", () => {
    expect(shapes.isSundayAnchoredWeekKey("2026-12-13")).toBe(true);
    expect(shapes.isSundayAnchoredWeekKey("2026-12-14")).toBe(false);
  });
});

const currentPlan = {
  programSchemaVersion: 6,
  liftWeekKey: "2026-12-14",
  primaryGoal: "strength",
  runPlan: { mode: "race_prep" },
  trainingBlock: { owned: true, focus: "strength", pace: "full" },
  runDays: [
    {
      id: "runday_2026-12-14_2_easy",
      date: "2026-12-16",
      weekKey: "2026-12-14",
      dayIndex: 2,
      templateId: "easy",
      type: "easy",
      status: "planned",
      completed: false,
    },
  ],
  workouts: [
    {
      dayName: "Full Body",
      exercises: [
        {
          name: "Dumbbell Shoulder Press",
          exerciseId: "db-shoulder-press",
          instanceId: "slot-1",
          movementCategory: "vertical_push",
          baseSets: 3,
        },
      ],
    },
  ],
};

const oldPlan = {
  programSchemaVersion: 4,
  liftWeekKey: "2026-12-13",
  runPlan: { mode: "structured" },
  trainingBlock: { owned: false, focus: "general" },
  runDays: [
    { dayIndex: 2, templateId: "easy", completed: true },
    {
      id: "runday_2026-12-13_3_tempo",
      date: "2026-12-16",
      weekKey: "2026-12-13",
      dayIndex: 3,
      templateId: "tempo",
      type: "tempo",
      status: "completed_late",
    },
    {
      id: "runday_2026-12-13_5_race",
      date: "2026-12-18",
      weekKey: "2026-12-13",
      dayIndex: 5,
      templateId: "race",
      type: "race",
      status: "race_completed_unlinked",
    },
  ],
  workouts: [
    {
      dayName: "Full Body",
      exercises: [{ name: "Seated DB Press", exerciseId: "db-shoulder-press" }],
    },
  ],
};

describe("the plan (shapes 1, 3, 9)", () => {
  it("finds nothing old in today's plan", () => {
    expect(shapes.planShapes(currentPlan)).toEqual({});
  });

  it("finds each old shape in an old plan", () => {
    expect(shapes.planShapes(oldPlan)).toEqual({
      "plan.belowSchemaVersion": 1,
      "plan.schemaVersion.4": 1,
      "plan.sundayWeekKey": 1,
      "plan.adoptedPreBlk2Block": 1,
      "plan.structuredRunMode": 1,
      "plan.noPrimaryGoal": 1,
      "runDay.noStatus": 1,
      "runDay.noStatusCompletedTrue": 1,
      "runDay.noDate": 1,
      "runDay.noWeekKey": 1,
      "runDay.noId": 1,
      "runDay.noType": 1,
      "runDay.legacyCompletedStatus": 1,
      "runDay.raceCompletedUnlinked": 1,
      "planExercise.noInstanceId": 1,
      "planExercise.oldName": 1,
      "planExercise.noMovementCategory": 1,
      "planExercise.noBaseSets": 1,
    });
  });

  it("reads a missing version as 1 and a missing lift-week anchor", () => {
    const { programSchemaVersion: _v, liftWeekKey: _k, ...bare } = currentPlan;
    expect(shapes.planShapes(bare)).toEqual({
      "plan.belowSchemaVersion": 1,
      "plan.schemaVersion.missing": 1,
      "plan.noLiftWeekKey": 1,
    });
  });

  it("keeps an old name only on the lift it was written for", () => {
    const plan = {
      ...currentPlan,
      workouts: [
        {
          exercises: [
            {
              ...currentPlan.workouts[0].exercises[0],
              name: "Seated DB Press",
              exerciseId: "my-own-press",
            },
          ],
        },
      ],
    };
    expect(shapes.planShapes(plan)).toEqual({});
  });
});

describe("the block archive (shape 9)", () => {
  it("finds an open pre-Blk2 row, and whether its window is open", () => {
    const open = {
      preset: "muscle_building",
      status: "active",
      startDate: "2026-12-07",
      durationWeeks: 4,
    };
    expect(shapes.trainingBlockShapes(open, TODAY)).toEqual({
      "trainingBlock.preBlk2Preset": 1,
      "trainingBlock.openPreBlk2Row": 1,
      "trainingBlock.openPreBlk2RowInWindow": 1,
    });
    expect(
      shapes.trainingBlockShapes({ ...open, startDate: "2020-01-06" }, TODAY)
    ).toEqual({
      "trainingBlock.preBlk2Preset": 1,
      "trainingBlock.openPreBlk2Row": 1,
    });
  });

  it("finds nothing in a Blk2 archive row", () => {
    expect(
      shapes.trainingBlockShapes(
        {
          focus: "strength",
          pace: "full",
          owned: true,
          status: "completed",
          startDate: "2026-10-05",
          durationWeeks: 8,
        },
        TODAY
      )
    ).toEqual({});
  });
});

describe("saved runs (shape 2)", () => {
  it("finds a run with no date and the old fields beside it", () => {
    expect(
      shapes.savedRunShapes({
        templateId: "easy",
        routeQuality: "high",
        runConfig: { shoeId: "shoe-1" },
        distanceKm: 5,
      })
    ).toEqual({
      "run.noDate": 1,
      "run.legacyTemplateIdOnly": 1,
      "run.routeQualityString": 1,
      "run.shoeInConfigOnly": 1,
      "run.distanceKmOnly": 1,
    });
    expect(
      shapes.savedRunShapes({ date: "2026-02-30", distance: 5000 })
    ).toEqual({ "run.noDate": 1 });
  });

  it("finds nothing in today's run", () => {
    expect(
      shapes.savedRunShapes({
        date: "2026-12-16",
        actualTemplateId: "easy",
        routeQuality: { confidence: "high" },
        shoeId: "shoe-1",
        distance: 5000,
      })
    ).toEqual({});
  });
});

describe("saved workouts (shape 3)", () => {
  it("finds the old names, set fields and date", () => {
    expect(
      shapes.savedWorkoutShapes({
        date: "2026-04-01T10:00:00.000Z",
        exercises: [
          {
            name: "Seated DB Press",
            exerciseId: "db-shoulder-press",
            sets: [{ reps: 8, weight: 20 }],
          },
        ],
      })
    ).toEqual({
      "workout.dateNotDayKey": 1,
      "workoutExercise.legacyNameField": 1,
      "workoutExercise.oldName": 1,
      "workoutSet.noType": 1,
      "workoutSet.legacyWeightField": 1,
    });
  });

  it("finds volume left for the sets to say", () => {
    expect(
      shapes.savedWorkoutShapes({
        date: "2026-12-16",
        exercises: [
          {
            exerciseName: "Bench Press",
            exerciseId: "bench-press",
            sets: [{ setNumber: 1, reps: 5, weightKg: 100, type: "working" }],
          },
        ],
      })
    ).toEqual({ "workout.noTotalVolume": 1 });
  });

  it("finds nothing in today's workout", () => {
    expect(
      shapes.savedWorkoutShapes({
        date: "2026-12-16",
        totalVolume: 160,
        exercises: [
          {
            exerciseName: "Dumbbell Shoulder Press",
            exerciseId: "db-shoulder-press",
            sets: [{ setNumber: 1, reps: 8, weightKg: 20, type: "working" }],
          },
        ],
      })
    ).toEqual({});
  });
});

describe("meals, water and the scan counter (shape 4)", () => {
  it("tells the bare macro form from the total one", () => {
    expect(shapes.mealShapes({ calories: 500, protein: 30 })).toEqual({
      "meal.bareMacros": 1,
    });
    expect(
      shapes.mealShapes({
        totalCalories: 500,
        totalProtein: 30,
        totalCarbs: 50,
        totalFat: 10,
      })
    ).toEqual({});
    // A total of 0 is read as 0, not as the bare field.
    expect(shapes.mealShapes({ totalCalories: 0, calories: 500 })).toEqual({});
  });

  it("tells glasses from millilitres", () => {
    expect(shapes.waterShapes({ glasses: 6, targetGlasses: 8 })).toEqual({
      "water.glasses": 1,
      "water.glassesTarget": 1,
    });
    expect(shapes.waterShapes({ ml: 1500, targetMl: 2000 })).toEqual({});
  });

  it("tells the monthly counter from the daily one", () => {
    expect(shapes.scanUsageShapes({ count: 3, month: "2026-03" })).toEqual({
      "scanUsage.monthlyCounter": 1,
    });
    expect(
      shapes.scanUsageShapes({
        ai: { day: TODAY, count: 1 },
        ai_refunds: { day: TODAY, count: 1 },
      })
    ).toEqual({});
    expect(
      shapes.scanUsageShapes({
        timezone: "Europe/London",
        ai: { day: TODAY, count: 1 },
      })
    ).toEqual({ "scanUsage.timezone": 1 });
  });

  it("tells a counter for each kind of read from the shared one", () => {
    expect(
      shapes.scanUsageShapes({
        text_ai: { day: TODAY, count: 1 },
        image_ai: { day: TODAY, count: 0 },
      })
    ).toEqual({ "scanUsage.perKindCounters": 1 });
    expect(
      shapes.scanUsageShapes({
        ai: { day: TODAY, count: 1 },
        image_ai_refunds: { day: TODAY, count: 1 },
      })
    ).toEqual({ "scanUsage.perKindCounters": 1 });
  });
});

const weekSchedule = [0, 1, 2, 3, 4, 5, 6].map((day) => ({
  day,
  type: day % 2 ? "lift" : "rest",
}));

const currentProfile = {
  weeklyRateKg: -0.5,
  program: { goal: "cut" },
  weeklyRunsTarget: 3,
  weeklyRunDaysTarget: 3,
  birthYear: 1992,
  trialExpiresAt: null,
  onboardingCompletedAt: { seconds: 1_760_000_000 },
  weekScheduleVersion: 1,
  weekSchedule,
};

describe("the profile (shapes 5, 6, 8)", () => {
  it("finds only the run target both builds write in today's profile", () => {
    expect(
      shapes.profileShapes(currentProfile, { now: NOW, hasPlan: true })
    ).toEqual({ "profile.weeklyRunsTargetBothEqual": 1 });
  });

  it("finds each old shape in an old profile", () => {
    expect(
      shapes.profileShapes(
        {
          weeklyRateKg: 0.5,
          program: { goal: "cut" },
          weeklyRunsTarget: 3,
          age: 34,
          onboarding: { ageRange: "25-34" },
          trialExpiresAt: "2027-01-01T00:00:00.000Z",
          weekScheduleVersion: 0,
        },
        { now: NOW, hasPlan: true }
      )
    ).toEqual({
      "profile.weeklyRateUnattested": 1,
      "profile.weeklyRateCutPositive": 1,
      "profile.weeklyRunsTargetOnly": 1,
      "profile.ageWithoutBirthYear": 1,
      "profile.onboardingAgeRange": 1,
      "profile.trialExpiresAt": 1,
      "profile.trialExpiresAtLive": 1,
      "profile.trialExpiresAtNoHasUsedTrial": 1,
      "profile.noOnboardingCompletedAt": 1,
      "profile.noOnboardingCompletedAtWithPlan": 1,
      "profile.weekScheduleStale": 1,
    });
  });

  it("splits the rate, run-target and trial cases", () => {
    const read = (over) =>
      shapes.profileShapes({ ...currentProfile, ...over }, { now: NOW });
    expect(read({ weeklyRateKg: 0.5, program: { goal: "recomp" } })).toEqual({
      "profile.weeklyRateUnattested": 1,
      "profile.weeklyRunsTargetBothEqual": 1,
    });
    expect(read({ weeklyRunsTarget: 2 })).toEqual({
      "profile.weeklyRunsTargetDisagrees": 1,
    });
    expect(
      read({ trialExpiresAt: "2026-05-01T00:00:00.000Z", hasUsedTrial: true })
    ).toEqual({
      "profile.trialExpiresAt": 1,
      "profile.weeklyRunsTargetBothEqual": 1,
    });
    // An age beside a year of birth is not read.
    expect(read({ age: 34 })).toEqual({
      "profile.weeklyRunsTargetBothEqual": 1,
    });
    // A schedule a newer build wrote is that build's.
    expect(read({ weekScheduleVersion: 2, weekSchedule: [] })).toEqual({
      "profile.weeklyRunsTargetBothEqual": 1,
    });
  });
});

describe("reminders (shape 6)", () => {
  it("finds the old switches answering", () => {
    expect(
      shapes.reminderShapes({
        reminders: null,
        streakReminder: { enabled: true, primingShown: true, time: "19:30" },
        reviewReminder: { enabled: false },
        push: { enabled: true, streak: true, recap: false },
      })
    ).toEqual({
      "reminders.streakChoiceUnwritten": 1,
      "reminders.streakAnsweredByOldFields": 1,
      "reminders.streakTimeFromOldField": 1,
      "reminders.reviewChoiceUnwritten": 1,
      "reminders.reviewAnsweredByOldFields": 1,
      "reminders.oldFieldsStored": 1,
    });
  });

  it("says when the old branch runs on nothing stored", () => {
    expect(shapes.reminderShapes({})).toEqual({
      "reminders.streakChoiceUnwritten": 1,
      "reminders.reviewChoiceUnwritten": 1,
    });
  });

  it("finds nothing once the one switch is written", () => {
    expect(
      shapes.reminderShapes({
        reminders: {
          streakEnabled: true,
          streakTime: "20:00",
          reviewEnabled: true,
        },
        // The first-week nudge's marker lives here today.
        streakReminder: { firstWeekNudgeDateKey: "2026-12-01" },
        reviewReminder: null,
        push: { enabled: true },
      })
    ).toEqual({});
  });
});

describe("progress photos (shape 7)", () => {
  const twelve = Array.from({ length: 12 }, (_, i) => i + 1);

  it("tells the two old encryptions apart", () => {
    expect(
      shapes.progressPhotoShapes({ iv: Array(12).fill(0), storagePath: "p" })
    ).toEqual({
      "photo.legacyEncryption": 1,
      "photo.legacyZeroIv": 1,
      "photo.noPose": 1,
      "photo.noDayKey": 1,
    });
    expect(
      shapes.progressPhotoShapes({ iv: twelve, pose: "side", date: TODAY })
    ).toEqual({
      "photo.legacyEncryption": 1,
      "photo.legacyUidDerivedKey": 1,
    });
  });

  it("finds nothing in today's photo", () => {
    expect(
      shapes.progressPhotoShapes({
        iv: twelve,
        encryptionVersion: 2,
        encryptionKey: Array(32).fill(7),
        pose: "front",
        date: TODAY,
      })
    ).toEqual({});
  });
});

describe("one-time maintenance (shape 10)", () => {
  const seconds = (ms) => ({ seconds: ms / 1000 });

  it("finds a post the re-tag would change, and one from before the fix", () => {
    expect(
      shapes.activityRetagShapes({
        type: "workout",
        createdAt: seconds(Date.UTC(2026, 2, 1)),
        exercises: [{ name: "Barbell Row", exerciseId: "barbell-row" }],
        muscleGroups: ["horizontal_push"],
      })
    ).toEqual({
      "activity.postedBeforeMuscleGroupFix": 1,
      "activity.muscleGroupRetagPending": 1,
    });
  });

  it("finds nothing in a post the re-tag would leave, or a run", () => {
    expect(
      shapes.activityRetagShapes({
        type: "workout",
        createdAt: seconds(Date.UTC(2026, 11, 1)),
        exercises: [{ name: "Barbell Row", exerciseId: "barbell-row" }],
        muscleGroups: ["horizontal_pull"],
      })
    ).toEqual({});
    expect(shapes.activityRetagShapes({ type: "run" })).toEqual({});
  });

  it("finds a workout whose volume no lifetime marker credits", () => {
    const markers = new Set(["applied_lift_w2"]);
    const workout = { totalVolume: 1000 };
    expect(shapes.liftRecreditShapes("w1", workout, markers)).toEqual({
      "workout.liftVolumeNotCredited": 1,
    });
    expect(shapes.liftRecreditShapes("w2", workout, markers)).toEqual({});
    expect(shapes.liftRecreditShapes("w3", { exercises: [] }, markers)).toEqual(
      {}
    );
  });

  it("finds a public name without its lowercase mirror", () => {
    expect(shapes.publicProfileShapes({ displayName: "Sam" })).toEqual({
      "publicProfile.displayNameLowerMissing": 1,
    });
    expect(
      shapes.publicProfileShapes({
        displayName: "Sam",
        displayNameLower: "SAM",
      })
    ).toEqual({ "publicProfile.displayNameLowerStale": 1 });
    expect(
      shapes.publicProfileShapes({
        displayName: "Sam",
        displayNameLower: "sam",
      })
    ).toEqual({});
    expect(shapes.publicProfileShapes({ displayName: null })).toEqual({});
  });

  it("finds a best-lift map kept under the old names", () => {
    const map = { "Seated DB Press": { best: 1 } };
    expect(shapes.liftRecordsShapes({ map })).toEqual({
      "liftRecords.oldNames": 1,
    });
    expect(shapes.liftRecordsShapes({ map, names: 1 })).toEqual({});
    expect(shapes.liftRecordsShapes({ map: { "Bench Press": {} } })).toEqual(
      {}
    );
  });
});

describe("the script", () => {
  const declared = SHAPES.flatMap(([, entries]) => entries.map(([key]) => key));

  it("prints every shape a predicate can find", () => {
    const lib = read("functions/lib/oldDataShapes.js");
    for (const key of declared) {
      if (key === "progressCheckins") continue;
      expect(lib, key).toContain(`"${key}"`);
    }
    const found = [...lib.matchAll(/bump\(\s*out,\s*"([^"]+)"/g)].map(
      (m) => m[1]
    );
    expect(found.length).toBeGreaterThan(50);
    expect(found.filter((key) => !declared.includes(key))).toEqual([]);
  });

  it("writes nothing", () => {
    const WRITE =
      /\.(set|update|delete|create|add|batch|commit|bulkWriter|runTransaction|recursiveDelete)\s*\(/;
    for (const file of [
      "scripts/countOldDataShapes.js",
      "lib/oldDataShapes.js",
    ]) {
      const code = readFileSync(resolve(functionsDir, file), "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/(^|\s)\/\/.*$/gm, "$1");
      expect(code.match(WRITE), file).toBeNull();
    }
    // The scan finds one when there is one.
    expect(WRITE.test("ref.set({})")).toBe(true);
    expect(WRITE.test("db.batch()")).toBe(true);
  });
});

/**
 * Just enough Firestore for the script, over `{ path: data }`: documents,
 * collections with `where ==`, `select` (which keeps only the fields named,
 * as Firestore does), `count`, and `listDocuments`. It has no write method,
 * so a write would throw.
 */
function fakeFirestore(docs, { failOn } = {}) {
  const paths = Object.keys(docs);
  const pick = (data, fields) => {
    if (!fields) return structuredClone(data);
    const out = {};
    for (const field of fields) {
      const parts = field.split(".");
      let value = data;
      for (const part of parts) value = value == null ? undefined : value[part];
      if (value === undefined) continue;
      let into = out;
      for (const part of parts.slice(0, -1))
        into = into[part] = into[part] || {};
      into[parts[parts.length - 1]] = structuredClone(value);
    }
    return out;
  };
  const guard = (path) => {
    if (failOn && path.includes(failOn)) {
      const error = new Error(`could not read ${path}`);
      error.code = "unavailable";
      throw error;
    }
  };
  function query(collection, filters = [], fields = null) {
    const matching = () =>
      paths.filter(
        (path) =>
          path.startsWith(`${collection}/`) &&
          !path.slice(collection.length + 1).includes("/") &&
          filters.every(([field, value]) => docs[path][field] === value)
      );
    return {
      where(field, op, value) {
        if (op !== "==") throw new Error(`unexpected operator ${op}`);
        return query(collection, [...filters, [field, value]], fields);
      },
      select: (...named) => query(collection, filters, named),
      async get() {
        guard(collection);
        return {
          docs: matching().map((path) => ({
            id: path.split("/").pop(),
            data: () => pick(docs[path], fields),
          })),
        };
      },
      count: () => ({
        get: async () => ({ data: () => ({ count: matching().length }) }),
      }),
      async listDocuments() {
        const ids = paths
          .filter((path) => path.startsWith(`${collection}/`))
          .map((path) => path.slice(collection.length + 1).split("/")[0]);
        return [...new Set(ids)].sort().map((id) => ({ id }));
      },
    };
  }
  return {
    collection: (path) => query(path),
    doc: (path) => ({
      async get() {
        guard(path);
        return {
          id: path.split("/").pop(),
          exists: path in docs,
          data: () => (path in docs ? structuredClone(docs[path]) : undefined),
        };
      },
    }),
  };
}

describe("the count, end to end", () => {
  const OLD = "uid-old-account";
  const NEW = "uid-new-account";
  const seed = {
    [`users/${OLD}`]: {
      displayName: "Sam Oldshape",
      weeklyRateKg: 0.5,
      program: { goal: "cut" },
      weeklyRunsTarget: 3,
      age: 41,
    },
    [`users/${OLD}/programState/current`]: oldPlan,
    [`users/${OLD}/runs/r1`]: {
      completedAt: { seconds: 1 },
      distance: 5000,
      points: [{ lat: 51.5, lon: -0.1 }],
    },
    [`users/${OLD}/workouts/w1`]: {
      date: "2026-04-01T10:00:00.000Z",
      exercises: [
        {
          name: "Seated DB Press",
          exerciseId: "db-shoulder-press",
          sets: [
            { reps: 8, weight: 20 },
            { reps: 8, weight: 20 },
          ],
        },
      ],
    },
    [`users/${OLD}/meals/m1`]: { calories: 480, foodName: "Porridge" },
    [`users/${OLD}/waterLog/2026-03-01`]: { glasses: 6 },
    [`users/${OLD}/progressPhotos/p1`]: { iv: Array(12).fill(0) },
    [`users/${OLD}/progressCheckins/c1`]: { photoIds: { front: "p1" } },
    [`users/${OLD}/public/profile`]: { displayName: "Sam Oldshape" },
    [`scanUsage/${OLD}`]: { count: 3, month: "2026-03" },
    [`users/${NEW}`]: { ...currentProfile, displayName: "Ava Newshape" },
    [`users/${NEW}/programState/current`]: currentPlan,
    [`users/${NEW}/runs/r1`]: { date: "2026-12-16", distance: 5000 },
    [`users/${NEW}/workouts/w1`]: {
      date: "2026-12-16",
      totalVolume: 160,
      exercises: [
        {
          exerciseName: "Bench Press",
          sets: [{ setNumber: 1, reps: 8, weightKg: 20, type: "working" }],
        },
      ],
    },
    [`users/${NEW}/lifetime/applied_lift_w1`]: { appliedValue: 160 },
    [`users/${NEW}/settings/reminders`]: {
      streakEnabled: true,
      streakTime: "20:00",
      reviewEnabled: true,
    },
    [`users/${NEW}/public/profile`]: {
      displayName: "Ava Newshape",
      displayNameLower: "ava newshape",
    },
    // An account whose profile is gone but whose runs are not.
    ["users/uid-orphan-account/runs/r1"]: { distanceKm: 3 },
  };

  it("counts documents and accounts, and names nobody", async () => {
    const report = await countOldDataShapes(fakeFirestore(seed), { now: NOW });
    const at = (group, key) =>
      report.shapes[SHAPES.find(([g]) => g.startsWith(`${group}.`))[0]][key];

    expect(report.scanned).toMatchObject({
      accounts: 3,
      profiles: 2,
      plans: 2,
      runs: 3,
      workouts: 2,
    });
    expect(report.readErrors).toEqual({});
    expect(at(1, "runDay.noStatus")).toMatchObject({
      documents: 1,
      accounts: 1,
      "run days": 1,
    });
    expect(at(2, "run.noDate")).toMatchObject({ documents: 2, accounts: 2 });
    expect(at(3, "workoutSet.noType")).toMatchObject({
      documents: 1,
      accounts: 1,
      sets: 2,
    });
    expect(at(4, "meal.bareMacros")).toMatchObject({ documents: 1 });
    expect(at(4, "water.glasses")).toMatchObject({ documents: 1 });
    expect(at(4, "scanUsage.monthlyCounter")).toMatchObject({ documents: 1 });
    expect(at(5, "profile.weeklyRateCutPositive")).toMatchObject({
      documents: 1,
    });
    expect(at(6, "profile.weeklyRunsTargetBothEqual")).toMatchObject({
      accounts: 1,
    });
    expect(at(6, "reminders.streakChoiceUnwritten")).toMatchObject({
      accounts: 1,
    });
    expect(at(7, "photo.legacyZeroIv")).toMatchObject({ documents: 1 });
    expect(at(8, "profile.ageWithoutBirthYear")).toMatchObject({ accounts: 1 });
    expect(at(9, "plan.belowSchemaVersion")).toMatchObject({ documents: 1 });
    expect(at(9, "plan.schemaVersion.4")).toEqual({
      documents: 1,
      accounts: 1,
    });
    expect(at(10, "publicProfile.displayNameLowerMissing")).toMatchObject({
      documents: 1,
    });
    expect(at(10, "workout.liftVolumeNotCredited")).toMatchObject({
      documents: 0,
    });
    expect(at(11, "progressCheckins")).toMatchObject({
      documents: 1,
      accounts: 1,
    });
    // A shape nothing holds is printed as 0, which is what lets its reader go.
    expect(at(10, "activity.muscleGroupRetagPending")).toMatchObject({
      documents: 0,
      accounts: 0,
    });

    const printed = JSON.stringify(report);
    for (const secret of [
      OLD,
      NEW,
      "uid-orphan",
      "Sam",
      "Ava",
      "Porridge",
      "51.5",
    ])
      expect(printed).not.toContain(secret);
  });

  it("counts an account it could not read by error code alone", async () => {
    const report = await countOldDataShapes(
      fakeFirestore(seed, { failOn: OLD }),
      { now: NOW }
    );
    expect(report.readErrors).toEqual({ unavailable: 1 });
    expect(JSON.stringify(report)).not.toContain(OLD);
  });
});

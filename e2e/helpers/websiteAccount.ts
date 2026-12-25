/**
 * The account behind the pictures of the app on troposfit.com: the site's
 * example runner (`src/website/data/example.ts`) on one morning of the told
 * week, with every session before it done.
 *
 * The plan, the profile and the sessions are the season simulator's, written
 * by `scripts/website/exampleAccount.test.ts`, so the app opens on the same
 * week, weights and paces the site's words were printed from. What the
 * simulator does not hold is added here: the food (Friday's log, from
 * `data/food.ts`), the weigh-ins (`WEIGHT_TREND`), water, and the made-up
 * people of a Circle, a league and a challenge.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import type { DocumentData } from "firebase-admin/firestore";
import {
  calculateSplits,
  estimateRunCalories,
  totalElevationGain,
  type GPSPoint,
} from "../../src/lib/gps";
import { FOOD_LOG, WEIGHT_TREND } from "../../src/website/data/food";
import { FOOD_TARGET } from "../../src/website/data/week";
import { EXAMPLE } from "../../src/website/data/example";
import { RACE_DAY } from "../../src/website/data/raceDay";
import type { SiteMeal } from "../../src/website/data/types";
import { signInAsTestUser } from "./auth";
import { seededHealthConsent } from "./healthConsent";
import { openJourney } from "./journey";
import { emulatorAdmin } from "./realCallables";
import { onRealClock } from "./nodeClock";

const require = createRequire(import.meta.url);
const root = resolve(fileURLToPath(import.meta.url), "../../..");

const PASSWORD = "test-password-123";
const NAME = "Robin Hale";

interface Season {
  mornings: Record<string, { state: DocumentData; profile: DocumentData }>;
  workouts: (DocumentData & { id: string; date: string })[];
  runs: (DocumentData & { id: string; date: string })[];
}

let season: Season | null = null;

/** The simulated season, printed once a run (about a minute). `SITE_ACCOUNT`
 *  names one already printed. */
export function exampleSeason(): Season {
  if (season) return season;
  const given = process.env.SITE_ACCOUNT;
  const file = given ?? join(tmpdir(), `site-account-${process.pid}.json`);
  if (!given || !existsSync(given))
    execFileSync(
      "npx",
      ["vitest", "run", "scripts/website/exampleAccount.test.ts"],
      { cwd: root, env: { ...process.env, SITE_ACCOUNT_OUT: file } }
    );
  season = JSON.parse(readFileSync(file, "utf8")) as Season;
  if (!given) rmSync(file, { force: true });
  return season;
}

const at = (date: string, time: string) => new Date(`${date}T${time}:00Z`);
const daysFrom = (date: string, days: number) =>
  new Date(at(date, "12:00").getTime() + days * 86_400_000)
    .toISOString()
    .slice(0, 10);

const SLOTS = {
  Breakfast: "breakfast",
  Lunch: "lunch",
  Snack: "snacks",
  Dinner: "dinner",
} as const;

function mealDoc(date: string, meal: SiteMeal): DocumentData {
  const { Timestamp } = emulatorAdmin();
  return {
    date,
    // The app reads a row's drawing from its name, and the almonds in
    // "Yoghurt, berries and almonds" draw biscuits, so the snack goes in
    // under its first food.
    foodName: meal.slot === "Snack" ? meal.items[0].name : meal.name,
    meal: SLOTS[meal.slot as keyof typeof SLOTS],
    totalCalories: meal.kcal,
    totalProtein: meal.protein,
    totalCarbs: meal.carbs,
    totalFat: meal.fat,
    items: meal.items.map((item) => ({
      name: item.name,
      portionSize: "1 serving",
      calories: item.kcal,
      protein: item.protein,
      carbs: item.carbs,
      fat: item.fat,
    })),
    confidence: "manual",
    createdAt: Timestamp.fromDate(at(date, meal.time)),
  };
}

/**
 * The told week's long run on real ground: ten kilometres along the Thames
 * (`scripts/website/flight/thames10k.json`), at the easy pace the plan gives
 * with a person's drift in it, saved as the app saves a run it recorded.
 */
export function thamesRun(date: string, kg: number): DocumentData {
  const { Timestamp } = emulatorAdmin();
  const { points } = JSON.parse(
    readFileSync(join(root, "scripts/website/flight/thames10k.json"), "utf8")
  ) as { points: [number, number, number][] };
  const start = at(date, "08:10").getTime();
  const metres = (a: number[], b: number[]) =>
    Math.hypot(
      (a[0] - b[0]) * 111_320,
      (a[1] - b[1]) * 111_320 * Math.cos((51.5 * Math.PI) / 180)
    );
  let along = 0;
  let ms = 0;
  const trace: GPSPoint[] = points.map((p, i) => {
    if (i > 0) {
      const step = metres(points[i - 1], p);
      along += step;
      const km = along / 1000;
      // Seconds a kilometre: easy, a little quicker once warm and over the
      // last two, slower at the steps and crossings by the bridges.
      const pace =
        412 -
        9 * Math.min(1, km / 2) +
        7 * Math.sin(km * 1.9) +
        (km > 3.9 && km < 4.6 ? 14 : 0) -
        (km > 8 ? 11 : 0);
      ms += step * pace;
    }
    const [lat, lon, altitude] = p;
    return {
      lat,
      lon,
      altitude,
      accuracy: 5,
      speed: null,
      timestamp: Math.round(start + ms),
      rawLat: lat,
      rawLon: lon,
    };
  });
  const duration = Math.round(ms / 1000);
  return {
    name: "Long 10 km",
    distance: Math.round(along),
    duration,
    avgPace: Math.round(duration / (along / 1000)),
    calories: Math.round(estimateRunCalories(along, kg)),
    elevationGain: totalElevationGain(trace),
    points: trace.map(({ lat, lon, altitude, timestamp }) => ({
      lat,
      lon,
      altitude,
      timestamp,
    })),
    splits: calculateSplits(trace, 1000),
    bestEfforts: [],
    startedAt: Timestamp.fromMillis(start),
    completedAt: Timestamp.fromMillis(start + ms + 30_000),
    date,
    notes: "",
    relativeEffort: null,
    paceVerdictTone: "on",
    visibility: "followers",
    type: "run",
    activityType: "long",
    isInvalid: false,
    invalidReason: null,
    savedAnyway: false,
    routeQuality: {
      backgroundGapMs: 0,
      gapCount: 0,
      rejectedFixCount: 0,
      medianAccuracyM: 5,
      worstAccuracyM: 9,
      confidence: "good",
    },
  };
}

export interface ExampleAccount {
  uid: string;
  email: string;
  date: string;
  /** Takes away what was written outside the account. */
  clear?: () => Promise<void>;
}

export interface ExampleOptions {
  /** Which of the day's four meals are logged. */
  meals?: number;
  /** Sessions done on the day itself are in the history too. */
  doneToday?: boolean;
  /** Glasses of water, in ml. */
  waterMl?: number;
  /** Over the profile the simulator left. */
  profile?: DocumentData;
  /** Who else is there: a Circle, a league and a challenge. */
  people?: boolean;
}

/** Makes the account as it stands on `date` and gives its address. */
export async function makeExampleAccount(
  tag: string,
  date: string,
  options: ExampleOptions = {}
): Promise<ExampleAccount> {
  const { meals = 0, doneToday = false, people = false } = options;
  const { auth, db, Timestamp } = emulatorAdmin();
  const { mornings, workouts, runs } = exampleSeason();
  const morning = mornings[date];
  if (!morning) throw new Error(`the season has no morning for ${date}`);
  const email = `website-${tag}-${String(performance.now()).replace(".", "")}@tropos.test`;
  const { uid } = await onRealClock(() =>
    auth.createUser({
      email,
      password: PASSWORD,
      displayName: NAME,
      emailVerified: true,
    })
  );
  const user = db.doc(`users/${uid}`);
  const start = Timestamp.fromDate(at(EXAMPLE.start, "08:00"));
  await user.set({
    ...morning.profile,
    uid,
    displayName: NAME,
    photoURL: null,
    createdAt: start,
    onboardingCompletedAt: start,
    healthDataConsent: seededHealthConsent(),
    subscriptionTier: "free",
    darkMode: false,
    preferredWeightUnit: "kg",
    preferredHeightUnit: "cm",
    preferredDistanceUnit: "km",
    heightCm: EXAMPLE.heightCm,
    age: EXAMPLE.age,
    activityLevel: EXAMPLE.activityLevel,
    weeklyMealsTarget: 21,
    targetCalories: FOOD_TARGET.kcal,
    targetProtein: FOOD_TARGET.protein,
    targetCarbs: FOOD_TARGET.carbs,
    targetFat: FOOD_TARGET.fat,
    aiAnalysisEnabled: true,
    // Race day is planned at the time the last 10K gives (`RACE_DAY`).
    raceGoal: {
      ...(morning.profile.raceGoal as DocumentData),
      targetTimeS: RACE_DAY["10k"].targetS,
    },
    ...(people ? { leagueOptIn: true } : {}),
    ...options.profile,
  });
  const writer = db.bulkWriter();
  const put = (path: string, data: DocumentData) =>
    void writer.set(db.doc(path), data);
  const mine = `users/${uid}`;
  put(`${mine}/public/profile`, {
    uid,
    displayName: NAME,
    displayNameLower: NAME.toLowerCase(),
    photoURL: null,
    athleteType: "Hybrid",
    currentStreak: 0,
    longestStreak: 0,
    createdAt: start,
  });
  put(`${mine}/programState/current`, morning.state);
  const before = (day: string) => (doneToday ? day <= date : day < date);
  for (const { id, ...workout } of workouts.filter((w) => before(w.date))) {
    const sets = (workout.exercises as { sets: DocumentData[] }[]).flatMap(
      (e) => e.sets
    );
    put(`${mine}/workouts/${id}`, {
      ...workout,
      totalCalories: Math.round((workout.durationMinutes as number) * 4.6),
      totalVolume: sets.reduce(
        (sum, s) => sum + (s.reps as number) * (s.weightKg as number),
        0
      ),
      notes: "",
      source: "programme",
      createdAt: Timestamp.fromDate(at(workout.date, "18:40")),
    });
  }
  for (const { id, day: _day, ...run } of runs.filter((r) => before(r.date))) {
    const ended = at(run.date, "07:50").getTime();
    const { templateId, savedAtSeconds: _saved, ...rest } = run;
    const planned = {
      actualTemplateId: templateId,
      plannedTemplateId: templateId,
    };
    const doc =
      run.activityType === "long" && run.date === "2027-02-13"
        ? thamesRun(run.date, EXAMPLE.weightKg)
        : {
            ...rest,
            duration: Math.round(run.duration as number),
            avgPace: Math.round(run.avgPace as number),
            calories: Math.round(
              estimateRunCalories(run.distance as number, EXAMPLE.weightKg)
            ),
            splits: [],
            points: [],
            notes: "",
            visibility: "followers",
            startedAt: Timestamp.fromMillis(
              ended - (run.duration as number) * 1000
            ),
            completedAt: Timestamp.fromMillis(ended),
          };
    put(`${mine}/runs/${id}`, {
      ...doc,
      ...planned,
      scheduledRunId: run.scheduledRunId,
      planMode: "race_prep",
      planSource: "programme",
      offPlan: false,
    });
  }
  // The weigh-ins and the food of the weeks before, so the trend and the
  // diary read as someone's who logs.
  for (const w of WEIGHT_TREND.filter((w) => w.date <= date))
    put(`${mine}/bodyweightLogs/${w.date}`, {
      date: w.date,
      weight: w.kg,
      source: "manual",
      updatedAt: Timestamp.fromDate(at(w.date, "06:55")),
    });
  for (let back = 0; back <= 20; back++) {
    const day = daysFrom(date, -back);
    if (day < EXAMPLE.start) break;
    const log = back === 0 ? FOOD_LOG.slice(0, meals) : FOOD_LOG;
    log.forEach((meal, i) =>
      put(`${mine}/meals/site-${day}-${i}`, mealDoc(day, meal))
    );
    put(`${mine}/dailyNutrition/${day}`, {
      date: day,
      targetCalories: FOOD_TARGET.kcal,
      targetProtein: FOOD_TARGET.protein,
      targetCarbs: FOOD_TARGET.carbs,
      targetFat: FOOD_TARGET.fat,
      snappedAt: Timestamp.fromDate(at(day, "06:00")),
    });
  }
  await writer.close();
  const clear = people ? await makePeople(uid, date) : undefined;
  return { uid, email, date, clear };
}

/** Made-up people, one uid each: none is anyone's account. */
const PEOPLE = [
  "Maya Chen",
  "Jordan Reyes",
  "Sam Rivera",
  "Priya Nair",
  "Tom Whitaker",
  "Ines Costa",
  "Callum Boyd",
  "Leah Osei",
  "Dan Marsh",
  "Freya Lund",
  "Owen Pritchard",
  "Zara Malik",
  "Beth Lawson",
];
const personId = (name: string) =>
  `site-${name.toLowerCase().replace(/\W+/g, "-")}`;

/** The week's league group: sessions done of sessions planned, for each. */
const LEAGUE: readonly (readonly [name: string, done: number, of: number])[] = [
  ["Maya Chen", 4, 4],
  ["Tom Whitaker", 3, 3],
  ["Priya Nair", 5, 6],
  ["Jordan Reyes", 4, 5],
  ["Leah Osei", 3, 4],
  ["Sam Rivera", 4, 6],
  ["Ines Costa", 2, 3],
  ["Callum Boyd", 3, 5],
  ["Freya Lund", 2, 4],
  ["Dan Marsh", 2, 4],
  ["Zara Malik", 1, 3],
  ["Owen Pritchard", 1, 4],
  ["Beth Lawson", 0, 4],
];

/** Writes the people and what they share with the runner, and gives back
 *  what takes it all away again: other captures use the same emulator. */
async function makePeople(
  uid: string,
  date: string
): Promise<() => Promise<void>> {
  const circle = `site-circle-${uid}`;
  const group = `site-group-${uid}`;
  const { db, Timestamp } = emulatorAdmin();
  const writer = db.bulkWriter();
  const written = new Set<string>();
  const put = (path: string, data: DocumentData) => {
    written.add(path);
    void writer.set(db.doc(path), data);
  };
  const status = await db.doc("leagueStatus/current").get();
  const now = at(date, "12:00").getTime();
  const day = 86_400_000;
  for (const name of PEOPLE)
    put(`users/${personId(name)}/public/profile`, {
      uid: personId(name),
      displayName: name,
      displayNameLower: name.toLowerCase(),
      photoURL: null,
      athleteType: "Hybrid",
      currentStreak: 0,
      longestStreak: 0,
      createdAt: Timestamp.fromMillis(now - 60 * day),
    });

  // The Circle, server-shaped (seed-circles-capture.ts).
  const title = "Riverside runners";
  const members = ["Maya Chen", "Jordan Reyes", "Priya Nair", "Tom Whitaker"];
  put(`goalSpaces/${circle}`, {
    id: circle,
    type: "race",
    title,
    visibility: "invite_only",
    ownerId: uid,
    memberCount: members.length + 1,
    maxMembers: 8,
    targetDate: EXAMPLE.raceDate,
    active: true,
    inviteCode: "K7P49M2H",
    inviteCodeExpiresAt: now + 3 * day,
    createdAt: now - 30 * day,
  });
  const join = (id: string, name: string, role: string, ago: number) => {
    put(`goalSpaces/${circle}/members/${id}`, {
      uid: id,
      displayName: name,
      photoURL: null,
      role,
      joinedAt: now - ago * day,
    });
  };
  join(uid, NAME, "owner", 30);
  members.forEach((name, i) => join(personId(name), name, "member", 28 - i));
  put(`users/${uid}/journeys/${circle}`, {
    id: circle,
    type: "race",
    title,
    goalSpaceId: circle,
    targetDate: EXAMPLE.raceDate,
    createdAt: now - 30 * day,
  });
  const [maya, jordan, priya] = members.map(personId);
  // The week's long run, so the Circle's plan is the runner's own Saturday.
  put(`goalSpaces/${circle}/meetups/site-long-run`, {
    id: "site-long-run",
    organiserUid: maya,
    sport: "run",
    title: "Saturday long run",
    place: "By the clock on the quay",
    note: null,
    paceGroups: "6:00, 6:45 and 7:15 /km",
    repeat: "weekly",
    startsAt: at("2027-02-13", "08:00").getTime(),
    timeZone: "Europe/London",
    going: [maya, jordan, uid],
    createdAt: now - 2 * day,
  });
  const weekKey = daysFrom(date, -((new Date(now).getUTCDay() + 6) % 7));
  put(`goalSpaces/${circle}/events/${priya}_${weekKey}`, {
    uid: priya,
    kind: "weekly_check_in",
    text: null,
    weekKey,
    weeklyFocus: "running",
    supporterIds: [maya],
    createdAt: now - 5 * 3_600_000,
  });
  put(`goalSpaces/${circle}/events/site-milestone`, {
    uid: jordan,
    kind: "milestone",
    text: "First 10K under 55",
    weekKey: null,
    createdAt: now - 3 * day,
  });

  // The league: a group in its week, settled by the server's own rules.
  put("leagueStatus/current", {
    joined: 41,
    needed: 10,
    open: true,
    weekKey,
  });
  put(`leagueMembers/${uid}`, {
    tier: "silver",
    groupId: group,
    weekKey,
  });
  put(`leagueGroups/${group}`, {
    memberUids: [uid, ...LEAGUE.map(([name]) => personId(name))],
    tier: "silver",
    weekKey,
  });
  const stand = (id: string, name: string, done: number, of: number, i = 0) =>
    put(`leagueGroups/${group}/standings/${id}`, {
      name,
      tier: "silver",
      done,
      planned: of,
      points: Math.round((100 * Math.min(done, of)) / of),
      reachedAt: Timestamp.fromMillis(now - (i + 1) * 3_600_000),
    });
  LEAGUE.forEach(([name, done, of], i) =>
    stand(personId(name), name.split(" ")[0], done, of, i)
  );
  stand(uid, NAME.split(" ")[0], 4, 5, 2);

  // The month's challenge and the week's, as the server defines them.
  const { buildCurrentChallenges } =
    require("../../functions/lib/challengeDefs.js") as {
      buildCurrentChallenges: (now: Date) => DocumentData[];
    };
  // The tier the server writes with each total: without it the runner's own
  // page still counts down to a medal they have.
  const { resolveTier } = require("../../functions/lib/challengeTiers.js") as {
    resolveTier: (
      value: number,
      tiers: unknown,
      metric: string
    ) => string | null;
  };
  for (const { id, startDate, endDate, ...rest } of buildCurrentChallenges(
    new Date(now)
  )) {
    put(`challenges/${String(id)}`, {
      ...rest,
      startDate: Timestamp.fromDate(startDate as Date),
      endDate: Timestamp.fromDate(endDate as Date),
      participantCount: TOTALS.length + 1,
    });
    const scale = SCALES[rest.metric as string];
    if (!scale) continue;
    const enter = (who: string, name: string, value: number) =>
      put(`challenges/${String(id)}/participants/${who}`, {
        uid: who,
        displayName: name,
        currentValue: value,
        tierAchieved: resolveTier(value, rest.tiers, rest.metric as string),
        joinedAt: Timestamp.fromMillis(now - 9 * day),
      });
    TOTALS.forEach(([name, share]) =>
      enter(personId(name), name, Math.round(share * scale.most * 10) / 10)
    );
    enter(uid, NAME, scale.mine);
  }
  await writer.close();
  return async () => {
    const eraser = db.bulkWriter();
    for (const path of written) void eraser.delete(db.doc(path));
    await eraser.close();
    if (status.exists) await status.ref.set(status.data()!);
  };
}

/** Each person's part of a challenge's highest total. */
const TOTALS: readonly (readonly [name: string, share: number])[] = [
  ["Priya Nair", 1],
  ["Maya Chen", 0.86],
  ["Tom Whitaker", 0.71],
  ["Jordan Reyes", 0.58],
  ["Leah Osei", 0.47],
  ["Sam Rivera", 0.4],
  ["Ines Costa", 0.33],
  ["Callum Boyd", 0.21],
];

/** The challenges the runner has joined: the month's distance, whose
 *  figure is the plan's own runs to Friday. */
const SCALES: Record<string, { most: number; mine: number }> = {
  total_km: { most: 61, mine: 35.9 },
};

/** The app open as the example runner on `date`, light, at rest. */
export async function openExample(
  page: Page,
  account: ExampleAccount
): Promise<void> {
  await openJourney(page, account.date);
  await signInAsTestUser(page, { email: account.email, password: PASSWORD });
}

/** The account and what it made, gone. */
export async function removeExample(account: ExampleAccount): Promise<void> {
  const { auth, db } = emulatorAdmin();
  await account.clear?.();
  await db.recursiveDelete(db.doc(`users/${account.uid}`));
  await onRealClock(() => auth.deleteUser(account.uid));
}

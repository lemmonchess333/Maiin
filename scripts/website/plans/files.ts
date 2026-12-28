/**
 * Every file in `src/website/data/` but `types.ts`, as text. Each block of
 * figures comes with the sentence that says what it is, so a page lane can
 * read the file and never the generator.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { formatGenerated } from "../../art/format-generated";
import type {
  PlanKey,
  PlannerWeek,
  SiteDay,
  SitePlan,
  SitePlanFacts,
  SiteSession,
  SiteStep,
  SiteWeek,
} from "@/website/data/types";
import { isProRaceDistance } from "@/lib/racePlanAccess";
import { platesPerSide } from "@/lib/plateMath";
import { warmupRamp } from "@/features/program/warmupRamp";
import {
  classifyVolume,
  JUDGEMENT_MUSCLE_LABEL,
  weeklySplitByJudgementMuscle,
  type JudgementMuscle,
} from "@/features/program/volumeModel";
import { volumeTargetsFor } from "@/features/program/volumeTargets";
import { muscleWeekReading } from "@/lib/muscleReadings";
import { changesOn, EASIER_PERCENT } from "./changes";
import { dayAfter } from "./dates";
import {
  foodDay,
  foodActivity,
  foodTarget,
  total,
  typedExamples,
  weightTrend,
  whatFits,
} from "./food";
import { allPaces, facts, pacesFor, raceDay, races, starter } from "./lists";
import {
  adaptiveLine,
  carbsThroughTheWeek,
  squatHistory,
  trialWeek,
} from "./pro";
import { RUNNER, START, TEN_K_S, TOLD_WEEK, TRAINING_DAYS } from "./runner";
import { printSeason, type PrintedSeason } from "./season";
import { clock } from "./words";

/** The four plans the site shows whole, as setup offers them. */
const PLANS: Record<PlanKey, { race: string; weeks: number; runs: number }> = {
  "5k": { race: "5K", weeks: 8, runs: 3 },
  "10k": { race: "10K", weeks: 10, runs: 3 },
  half: { race: "Half marathon", weeks: 12, runs: 4 },
  marathon: { race: "Marathon", weeks: 16, runs: 4 },
};
const KEYS = Object.keys(PLANS) as PlanKey[];
const LIFTS = [0, 2, 3, 4] as const;

const HEAD =
  "// Written by `npm run website:plans` from the app's own planner. Do not edit.\n";

interface Block {
  name: string;
  type?: string;
  about: string;
  value: unknown;
}

function source(imports: string, blocks: readonly Block[]): string {
  return [
    HEAD,
    imports,
    ...blocks.map(
      (b) =>
        `/** ${b.about} */\nexport const ${b.name}${b.type ? `: ${b.type}` : ""} = ${JSON.stringify(b.value)}${b.type ? "" : " as const"};\n`
    ),
  ].join("\n");
}

const typesFrom = (...names: string[]) =>
  `import type { ${names.join(", ")} } from "./types";\n`;

/** A session without what only the told week needs. */
function plain(session: SiteSession): SiteSession {
  const { steps: _steps, exercises, ...rest } = session;
  return {
    ...rest,
    ...(exercises
      ? {
          exercises: exercises.map(
            ({ last: _last, lastKg: _lastKg, ...ex }) => ex
          ),
        }
      : {}),
  };
}

const planWeek = (week: SiteWeek): SiteWeek => ({
  ...week,
  days: week.days.map((d): SiteDay => ({
    ...d,
    sessions: d.sessions.map(plain),
  })),
});

const plannerWeek = (week: SiteWeek): PlannerWeek => ({
  ...week,
  days: week.days.map((d) => ({
    key: d.key,
    sessions: d.sessions.map((s) => {
      const { exercises: _e, steps: _s, pace: _p, ...rest } = s;
      return rest;
    }),
  })),
});

const longKm = (week: SiteWeek) =>
  Math.max(
    0,
    ...week.days
      .flatMap((d) => d.sessions)
      .filter((s) => s.kind === "long")
      .map((s) => s.km ?? 0)
  );

/** A week's minutes by what they are: lifting, easy running, faster and long
 *  running, and the race. */
function weekMinutes(week: SiteWeek): [number, number, number, number] {
  const sum = (...kinds: SiteSession["kind"][]) =>
    week.days
      .flatMap((d) => d.sessions)
      .filter((s) => kinds.includes(s.kind))
      .reduce((all, s) => all + s.minutes, 0);
  return [sum("lift"), sum("easy"), sum("hard", "long"), sum("race")];
}

function planFacts(key: PlanKey, season: PrintedSeason): SitePlanFacts {
  const { race, weeks, runs } = PLANS[key];
  const long = season.weeks.map(longKm);
  return {
    key,
    race,
    weeks,
    runsAWeek: runs,
    liftsAWeek: 2,
    firstLongKm: long[0],
    longestKm: Math.max(...long),
    raceDate: dayAfter(START, weeks * 7 - 1),
    free: isProRaceDistance(key) ? "first-week" : "whole",
    km: season.weeks.map((w) => w.km),
    longKm: long,
    minutes: season.weeks.map((w) => weekMinutes(w)),
  };
}

/** The 10K season is the told one, and the hero, the planner and the plan
 *  pages all read it. */
export const seasonOf = (key: PlanKey): PrintedSeason =>
  printSeason({
    race: key,
    weeks: PLANS[key].weeks,
    runs: PLANS[key].runs,
    lifts: 2,
    // Four runs and two lifts are six sessions: on the five chosen days one
    // of them holds a lift and a run, an hour and a half. The longer plans
    // are for the same runner with the days left to the app.
    ...(PLANS[key].runs === 3 ? { days: TRAINING_DAYS } : {}),
  });

const NUMBER_WORDS = [
  "no",
  "once",
  "twice",
  "three times",
  "four times",
  "five times",
  "six times",
  "seven times",
  "eight times",
];

/** What the told week's hard run is made of, for the sentence and the bars. */
function hardRun(session: SiteSession) {
  const steps = session.steps ?? [];
  const work = steps.filter((s) => s.kind === "work");
  const rest = steps.find((s) => s.kind === "rest");
  const first: SiteStep | undefined = work[0];
  if (!first) throw new Error("the told week's hard run has no faster work");
  return {
    repeats: work.length,
    km: first.km,
    minutes: first.minutes,
    paceS: first.paceS,
    restMinutes: rest?.minutes ?? 0,
    byDistance: Number.isInteger(first.km),
    words: `${NUMBER_WORDS[work.length] ?? `${String(work.length)} times`} ${
      Number.isInteger(first.km)
        ? `${String(first.km)} km`
        : `${String(first.minutes)} minutes`
    }`,
  };
}

/** A moment four fifths into the first repeat, as the run screen shows it:
 *  the run's distance and clock so far and the pace bar with its band. */
function liveMoment(session: SiteSession) {
  const steps = session.steps ?? [];
  const at = steps.findIndex((s) => s.kind === "work");
  const work = steps[at];
  const before = steps.slice(0, at);
  const into = work.km * 0.8;
  const km = before.reduce((sum, s) => sum + s.km, into);
  const seconds = before.reduce(
    (sum, s) => sum + s.minutes * 60,
    into * work.paceS
  );
  // The bar's band is a figure in the run screen and in no function.
  const run = readFileSync(
    resolve(import.meta.dirname, "../../../src/pages/Run.tsx"),
    "utf8"
  );
  const wide = Number(/tolerance: (\d+),/.exec(run)?.[1]);
  if (!wide) throw new Error("Run.tsx no longer says how wide the bar is");
  return {
    km: Math.round(km * 100) / 100,
    seconds: Math.round(seconds),
    clock: clock(seconds),
    paceS: work.paceS - 1,
    targetS: work.paceS,
    band: [work.paceS - wide, work.paceS + wide],
  };
}

const perSide = (kg: number) =>
  (platesPerSide(kg)?.perSide ?? []).flatMap((p) =>
    Array.from({ length: p.count }, () => p.plate)
  );

function muscles(season: PrintedSeason, week: SiteWeek) {
  const morning = season.mornings.get(week.start);
  if (!morning) throw new Error("the told week has no Monday");
  // The ranges Progress shows this runner: fitted to the plan they are on.
  const targets = volumeTargetsFor(morning.profile, morning.state);
  const rows = weeklySplitByJudgementMuscle(morning.state.workouts).map(
    ({ muscle, main, helping, sets }) => {
      const landmark = targets.get(muscle);
      if (!landmark) throw new Error(`no range for ${muscle}`);
      return {
        muscle,
        status: classifyVolume(sets, landmark),
        row: {
          id: muscle,
          name: JUDGEMENT_MUSCLE_LABEL[muscle],
          sets,
          main,
          helping,
          from: landmark.low,
          to: landmark.high,
          reads: classifyVolume(sets, landmark),
        },
      };
    }
  );
  return { reading: muscleWeekReading(rows), rows: rows.map((r) => r.row) };
}

/** The three on Home: two the week works hard and one it only just reaches
 *  the range of, which is what the map is for. */
const HOME_MUSCLES: readonly JudgementMuscle[] = [
  "Quads",
  "Hamstrings",
  "Lats",
];

export type Files = Record<string, string>;

const print = async (files: Files): Promise<Files> => {
  const out: Files = {};
  for (const [name, text] of Object.entries(files))
    out[name] = await formatGenerated(`src/website/data/${name}`, text);
  return out;
};

/** The told week and everything read from it. */
export function weekFiles(ten: PrintedSeason): Files {
  const told = ten.weeks[TOLD_WEEK - 1];
  const next = ten.weeks[TOLD_WEEK];
  const sessions = told.days.flatMap((d) => d.sessions);
  const squat = told.days[0].sessions[0].exercises?.[0];
  const nextSquat = next.days[0].sessions[0].exercises?.[0];
  const hard = sessions.find((s) => s.kind === "hard");
  const friday = told.days[4];
  if (!squat || !nextSquat || !hard)
    throw new Error("the told week changed shape");
  const target = foodTarget(ten);
  const log = foodDay();
  const eaten = total(log);
  const plan = PLANS["10k"];
  const raceDate = dayAfter(START, plan.weeks * 7 - 1);
  const lifting = printSeason({ race: null, weeks: 3, runs: 0, lifts: 3 });
  const liftWeek = lifting.weeks[1];
  const lastLift = [...liftWeek.days]
    .reverse()
    .find((d) => d.sessions[0].kind === "lift");
  if (!lastLift) throw new Error("the lifting week has no lifts");
  const { reading, rows } = muscles(ten, told);

  return {
    "example.ts": source("", [
      {
        name: "EXAMPLE",
        about: "The one runner every figure on the site belongs to.",
        value: {
          weightKg: RUNNER.weightKg,
          heightCm: RUNNER.heightCm,
          age: RUNNER.age,
          tenK: clock(TEN_K_S),
          tenKS: TEN_K_S,
          sessionMinutes: 60,
          activityLevel: foodActivity(ten),
          race: plan.race,
          weeks: plan.weeks,
          week: TOLD_WEEK,
          runsAWeek: plan.runs,
          liftsAWeek: 2,
          start: START,
          raceDate,
          weeksToRace: plan.weeks - TOLD_WEEK,
        },
      },
    ]),
    "week.ts": source(
      `${typesFrom("SiteExercise", "SiteMacros", "SitePlates", "SiteWarmup", "SiteWeek")}export { EXAMPLE } from "./example";\n`,
      [
        {
          name: "WEEK6",
          type: "SiteWeek",
          about: "The week the site tells, Monday to Sunday.",
          value: told,
        },
        {
          name: "WEEK7",
          type: "SiteWeek",
          about: 'The week after it: "Next week is ready".',
          value: planWeek(next),
        },
        {
          name: "NEXT_MONDAY",
          type: "SiteExercise",
          about:
            "The squat a week on, once this Monday’s three sets are done. Reps go up first, then the weight.",
          value: nextSquat,
        },
        {
          name: "HARD_RUN",
          about:
            "The hard run’s repeats, in a sentence’s words and in numbers. Read the words from here: the planner may set them by distance or by time.",
          value: hardRun(hard),
        },
        {
          name: "LIVE",
          about:
            "The run screen part way through the first repeat: distance, clock, pace now, and the band its pace bar calls on pace.",
          value: liveMoment(hard),
        },
        {
          name: "REVIEW",
          about:
            "The weekly review with every session done as planned: sessions, minutes and km.",
          value: {
            done: told.runs + told.lifts,
            planned: told.runs + told.lifts,
            liftMinutes: told.liftMinutes,
            runMinutes: told.runMinutes,
            km: told.km,
          },
        },
        {
          name: "FOOD_TARGET",
          type: "SiteMacros",
          about: "The runner’s day of food, as setup works it out.",
          value: target,
        },
        {
          name: "PLATES",
          type: "SitePlates",
          about: "Monday’s squat on the bar.",
          value: { kg: squat.kg, barKg: 20, perSide: perSide(squat.kg) },
        },
        {
          name: "WARMUPS",
          type: "readonly SiteWarmup[]",
          about: "The warm-up sets the app puts before Monday’s squat.",
          value: warmupRamp(squat.kg, "Barbell", squat.reps).map((w) => ({
            kg: w.weight,
            reps: w.reps,
            perSide: perSide(w.weight),
          })),
        },
      ]
    ),
    "muscles.ts": source(typesFrom("SiteMuscle"), [
      {
        name: "MUSCLES",
        type: "readonly SiteMuscle[]",
        about:
          "Each muscle’s sets in the told week, main work and helping, against the range the app sets it against.",
        value: rows,
      },
      {
        name: "HOME_MUSCLES",
        type: "readonly SiteMuscle[]",
        about: "The three Home shows.",
        value: HOME_MUSCLES.map((id) => rows.find((r) => r.id === id)),
      },
      {
        name: "MUSCLE_READING",
        about: "Progress’s own line for a week like it.",
        value: reading,
      },
    ]),
    "food.ts": source(typesFrom("SiteMacros", "SiteMeal"), [
      {
        name: "FOOD_LOG",
        type: "readonly SiteMeal[]",
        about: "Friday’s log, each line as the phone reads what was typed.",
        value: log,
      },
      {
        name: "FOOD_EATEN",
        type: "SiteMacros",
        about: "The log added up.",
        value: eaten,
      },
      {
        name: "FOOD_LEFT",
        type: "SiteMacros",
        about: "What the target has left after it.",
        value: {
          kcal: target.kcal - eaten.kcal,
          protein: target.protein - eaten.protein,
          carbs: target.carbs - eaten.carbs,
          fat: target.fat - eaten.fat,
        },
      },
      {
        name: "WHAT_FITS",
        about:
          "What the app suggests for the rest of that evening, from foods logged the week before.",
        value: whatFits(target, eaten),
      },
    ]),
    // Food's page alone: Home and Pro read the day above and not these.
    "foodPage.ts": source(typesFrom("SiteMeal"), [
      {
        name: "TYPED_EXAMPLES",
        type: "readonly SiteMeal[]",
        about: "Four lines to try in the composer.",
        value: typedExamples(),
      },
      {
        name: "WEIGHT_TREND",
        about:
          "Six weeks on the scales, made up, and the trend the app draws through them. Say Example beside it.",
        value: weightTrend(),
      },
    ]),
    "changes.ts": source(typesFrom("SiteChanges"), [
      {
        name: "CHANGES",
        type: "SiteChanges",
        about:
          "Friday’s lift missed, cut to a short session, or made lighter. `short` is null where the app’s cut saves too little to tell.",
        value: changesOn(ten, friday.date),
      },
      {
        name: "LIFT_WEEK",
        about: "A week of lifting on its own, three sessions, by day.",
        value: plannerWeek(liftWeek),
      },
      {
        name: "LIFT_CHANGES",
        type: "SiteChanges",
        about: "The same three, asked of that week’s last lift.",
        value: changesOn(lifting, lastLift.date),
      },
      {
        name: "EASIER_PERCENT",
        about: "Of the weight, on a lighter day.",
        value: EASIER_PERCENT,
      },
    ]),
    "pro.ts": source("", [
      {
        name: "TRIAL_WEEK",
        about:
          "The free week of a subscription begun on a Monday at 18:00: the email, the last day to cancel and the first payment.",
        value: trialWeek(),
      },
      {
        name: "CARBS_BY_DAY",
        about:
          "The told week’s carbs and fat, day by day: Pro’s, and free’s the same every day. The kcal never change.",
        value: carbsThroughTheWeek(ten, told, target.kcal),
      },
      {
        name: "TARGET_LINE",
        about:
          "Ten weeks of a target reset weekly, for a made-up person who burns more than the formula says. Say Example beside it.",
        value: adaptiveLine(target.kcal),
      },
      {
        name: "SQUAT_HISTORY",
        about:
          "A year of the runner’s squat, lifting on its own, and the first day a free account’s charts reach.",
        value: squatHistory(
          printSeason({ race: null, weeks: 52, runs: 0, lifts: 3 })
        ),
      },
    ]),
  };
}

export function listFiles(): Files {
  const start = pacesFor(TEN_K_S);
  return {
    "paces.ts": source(typesFrom("SitePaces"), [
      {
        name: "PACES",
        type: "readonly SitePaces[]",
        about:
          "What the app makes of each 10K from 35:00 to 80:00, every 30 seconds.",
        value: allPaces(),
      },
      {
        name: "PACES_START",
        about: "Where the example runner’s own time stands in the list.",
        value: allPaces().findIndex((p) => p.tenKS === TEN_K_S),
      },
    ]),
    "raceDay.ts": source(typesFrom("PlanKey", "SiteRaceDay"), [
      {
        name: "RACE_DAY",
        type: "Readonly<Record<PlanKey, SiteRaceDay>>",
        about:
          "The app’s plan for race day at the times it predicts: the 5K and 10K with a faster finish, the half and the marathon at an even pace with their gels.",
        value: {
          "5k": raceDay("5k", start.predicted["5k"], "negative"),
          "10k": raceDay("10k", start.predicted["10k"], "negative"),
          half: raceDay("half", start.predicted.half, "even"),
          marathon: raceDay("marathon", start.predicted.marathon, "even"),
        },
      },
    ]),
    "races.ts": source("", [
      {
        name: "RACES",
        about:
          "The races with a Space of their own, whichever edition is next (`spaceDefs.ts`).",
        value: races(),
      },
    ]),
    "facts.ts": source("", [
      {
        name: "FACTS",
        about:
          "Counts and limits read from the code: drawn exercises (say “over {drawnOver}”), people in a Circle, the oldest iOS, the longest a marathon plan’s long run lasts, the days after a race with nothing heavy for the legs.",
        value: facts(),
      },
    ]),
    "starter.ts": source(typesFrom("SiteStage"), [
      {
        name: "STARTER",
        type: "{ readonly runsAWeek: number; readonly runsToMoveOn: number; readonly stages: readonly SiteStage[] }",
        about: "The first 5K plan, stage by stage.",
        value: starter(),
      },
    ]),
  };
}

const PLAN_FILE: Record<PlanKey, [string, string]> = {
  "5k": ["plan5k.ts", "PLAN_5K"],
  "10k": ["plan10k.ts", "PLAN_10K"],
  half: ["planHalf.ts", "PLAN_HALF"],
  marathon: ["planMarathon.ts", "PLAN_MARATHON"],
};

export function planFiles(seasons: Record<PlanKey, PrintedSeason>): Files {
  const files: Files = {};
  for (const key of KEYS) {
    const {
      km: _km,
      longKm: _long,
      minutes: _minutes,
      ...about
    } = planFacts(key, seasons[key]);
    const value: SitePlan = {
      ...about,
      plan: seasons[key].weeks.map(planWeek),
    };
    const [file, name] = PLAN_FILE[key];
    files[file] = source(typesFrom("SitePlan"), [
      {
        name,
        type: "SitePlan",
        about: `The ${PLANS[key].race} plan for the example runner, whole.`,
        value,
      },
    ]);
  }
  files["planFacts.ts"] = source(typesFrom("PlanKey", "SitePlanFacts"), [
    {
      name: "PLAN_FACTS",
      type: "Readonly<Record<PlanKey, SitePlanFacts>>",
      about: "Each plan in a line, without its weeks.",
      value: Object.fromEntries(KEYS.map((k) => [k, planFacts(k, seasons[k])])),
    },
  ]);
  files["heroWeeks.ts"] = source(typesFrom("PlanKey", "PlannerWeek"), [
    {
      name: "HERO_WEEKS",
      type: "Readonly<Record<PlanKey, PlannerWeek>>",
      about: `Week ${String(TOLD_WEEK)} of each plan.`,
      value: Object.fromEntries(
        KEYS.map((k) => [k, plannerWeek(seasons[k].weeks[TOLD_WEEK - 1])])
      ),
    },
  ]);
  return files;
}

/** Nineteen weeks: each race with no lifts, two, three and four, and
 *  lifting on its own. */
export function plannerFile(seasons: Record<PlanKey, PrintedSeason>): Files {
  const weeks = Object.fromEntries(
    KEYS.map((key) => [
      key,
      Object.fromEntries(
        LIFTS.map((lifts) => {
          const season =
            lifts === 2
              ? seasons[key]
              : printSeason({
                  race: key,
                  weeks: TOLD_WEEK,
                  planWeeks: PLANS[key].weeks,
                  runs: PLANS[key].runs,
                  lifts,
                });
          return [String(lifts), plannerWeek(season.weeks[TOLD_WEEK - 1])];
        })
      ),
    ])
  );
  return {
    "planner.ts": source(typesFrom("PlanKey", "PlannerWeek"), [
      {
        name: "PLANNER",
        type: "Readonly<Record<PlanKey, Readonly<Record<0 | 2 | 3 | 4, PlannerWeek>>>>",
        about: `Week ${String(TOLD_WEEK)} for each race and number of lifts.`,
        value: weeks,
      },
      {
        name: "LIFTING_ONLY",
        type: "Readonly<Record<2 | 3 | 4, PlannerWeek>>",
        about: `Week ${String(TOLD_WEEK)} for the same runner with no race and no running.`,
        value: Object.fromEntries(
          ([2, 3, 4] as const).map((lifts) => [
            String(lifts),
            plannerWeek(
              printSeason({ race: null, weeks: TOLD_WEEK, runs: 0, lifts })
                .weeks[TOLD_WEEK - 1]
            ),
          ])
        ),
      },
    ]),
  };
}

export { print as formatFiles };

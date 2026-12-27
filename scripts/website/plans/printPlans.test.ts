/**
 * troposfit.com's figures, printed by the app's own planner and checked
 * against what is committed.
 *
 *   npm run website:plans     writes src/website/data/
 *   vitest run <this file>    fails when the planner no longer says so
 *
 * A Vitest file because the season simulator imports `vi`.
 *
 * Time, 24 December 2026: 18 seasons (four plans, twelve more planner weeks,
 * two of lifting) take 9 to 16 s of tests on a 4-core machine with 20 to 30
 * jobs waiting, and 12 s was the whole file when it was quieter. All of it
 * stays in `unit`; it has not run on CI yet. If it takes over 15 s there, put
 * the planner's sixteen weeks behind TROPOS_PLANS_FULL=1 in the nightly job.
 */
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type * as OnboardingPlan from "@/lib/onboardingPlan";
import { vdotFromRace } from "@/lib/runPaces";
import type { PlanKey, SiteWeek } from "@/website/data/types";
import {
  formatFiles,
  listFiles,
  plannerFile,
  planFiles,
  seasonOf,
  weekFiles,
  type Files,
} from "./files";
import { foodDay, foodTarget, total, whatFits } from "./food";
import { carbsThroughTheWeek } from "./pro";
import { TEN_K_S, TOLD_WEEK } from "./runner";
import type { PrintedSeason } from "./season";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({
  db: {},
  auth: { currentUser: null },
}));

/* Setup asks for a recent race and plans with it (`Onboarding.tsx`,
   `planRunFitness`). The simulator adds the time afterwards, as if in
   Settings, so its first week was sized at a pace the runner never gave:
   the example's long runs went 10, 6, 6 km. This hands setup the race. */
vi.mock("@/lib/onboardingPlan", async (original) => {
  const actual = await original<typeof OnboardingPlan>();
  const build: typeof actual.buildOnboardingPlan = (
    draft,
    nutrition,
    start,
    options
  ) =>
    actual.buildOnboardingPlan(draft, nutrition, start, {
      ...(draft.raceDistance
        ? {
            runFitness: {
              benchmark: { distanceM: 10_000, timeS: TEN_K_S },
              vdot: vdotFromRace(10_000, TEN_K_S),
            },
          }
        : {}),
      ...options,
    });
  return { ...actual, buildOnboardingPlan: build };
});

const DATA = resolve(import.meta.dirname, "../../../src/website/data");
const PRINT = process.env.PRINT_PLANS === "1";
const CHANGED =
  "The engine's week changed. Run npm run website:plans and read the diff.";

const KEYS: PlanKey[] = ["5k", "10k", "half", "marathon"];
let seasons: Record<PlanKey, PrintedSeason>;
/** Every file of figures and its text, worked out once however the tests are
 *  ordered. */
const print = {
  week: once(() => weekFiles(seasons["10k"])),
  plans: once(() => planFiles(seasons)),
  planner: once(() => plannerFile(seasons)),
  lists: once(() => listFiles()),
};
function once(make: () => Files): () => Promise<Files> {
  let files: Promise<Files> | undefined;
  return () => (files ??= formatFiles(make()));
}
const everyFile = async (): Promise<Files> =>
  Object.assign(
    {},
    ...(await Promise.all(Object.values(print).map((f) => f())))
  );

beforeAll(() => {
  seasons = Object.fromEntries(KEYS.map((k) => [k, seasonOf(k)])) as Record<
    PlanKey,
    PrintedSeason
  >;
}, 120_000);

function check(files: Files) {
  const changed: string[] = [];
  for (const [name, text] of Object.entries(files)) {
    const path = resolve(DATA, name);
    if (PRINT) writeFileSync(path, text);
    else if (readFileSync(path, "utf8") !== text) changed.push(name);
  }
  if (changed.length > 0) throw new Error(`${CHANGED} (${changed.join(", ")})`);
}

describe("the website's figures are what the app prints", () => {
  it("the told week, its food and what comes up", async () => {
    check(await print.week());
  }, 120_000);

  it("the four plans", async () => {
    check(await print.plans());
  }, 120_000);

  it("the planner's sixteen weeks", async () => {
    check(await print.planner());
  }, 120_000);

  it("paces, race day, races and counts", async () => {
    check(await print.lists());
  }, 120_000);

  it("no figures file is left that nothing writes", async () => {
    const known = new Set(["types.ts", ...Object.keys(await everyFile())]);
    expect(readdirSync(DATA).filter((f) => !known.has(f))).toEqual([]);
  }, 120_000);
});

const sessionsOf = (week: SiteWeek) => week.days.flatMap((d) => d.sessions);
const longOf = (week: SiteWeek) =>
  sessionsOf(week).find((s) => s.kind === "long")?.km ?? 0;

describe("the figures read well and agree with each other", () => {
  it("the first week's long run is no longer than the next two", () => {
    for (const key of KEYS) {
      const [one, two, three] = seasons[key].weeks.map(longOf);
      expect(one, key).toBeGreaterThan(0);
      expect(one, key).toBeLessThanOrEqual(two);
      expect(two, key).toBeLessThanOrEqual(three);
    }
  });

  it("a week's totals are its sessions added up", () => {
    for (const key of KEYS)
      for (const week of seasons[key].weeks) {
        const all = sessionsOf(week);
        const km = all.reduce((sum, s) => sum + (s.km ?? 0), 0);
        expect(week.km).toBeCloseTo(km, 5);
        expect(week.runMinutes + week.liftMinutes).toBe(
          all.reduce((sum, s) => sum + s.minutes, 0)
        );
        expect(week.runs + week.lifts).toBe(
          all.filter((s) => s.kind !== "rest").length
        );
      }
  });

  it("the told week is two lifts and three runs on the days it says", () => {
    const told = seasons["10k"].weeks[TOLD_WEEK - 1];
    expect(told.days.map((d) => d.sessions.map((s) => s.kind))).toEqual([
      ["lift"],
      ["hard"],
      ["easy"],
      ["rest"],
      ["lift"],
      ["long"],
      ["rest"],
    ]);
  });

  it("a hard run's stretches add up to the minutes on its card", () => {
    for (const key of KEYS)
      for (const session of seasons[key].weeks.flatMap(sessionsOf)) {
        if (!session.steps?.length) continue;
        const minutes = session.steps.reduce((sum, s) => sum + s.minutes, 0);
        // The card rounds to five minutes.
        expect(
          Math.abs(minutes - session.minutes),
          `${key} ${session.name}`
        ).toBeLessThanOrEqual(5);
      }
  });

  it("Friday's food lands under the target and adds up", () => {
    const target = foodTarget(seasons["10k"]);
    const log = foodDay();
    const eaten = total(log);
    for (const key of ["kcal", "protein", "carbs", "fat"] as const)
      expect(eaten[key], key).toBeLessThanOrEqual(target[key]);
    expect(whatFits(target, eaten).foods.length).toBeGreaterThanOrEqual(2);
  });

  it("Pro moves the carbs and never the calories", () => {
    const target = foodTarget(seasons["10k"]);
    const ten = seasons["10k"];
    const days = carbsThroughTheWeek(
      ten,
      ten.weeks[TOLD_WEEK - 1],
      target.kcal
    );
    for (const day of days) {
      expect(day.kcal).toBe(target.kcal);
      expect(day.freeCarbs).toBe(target.carbs);
      expect(day.freeFat).toBe(target.fat);
    }
    const most = days.reduce((a, b) => (b.carbs > a.carbs ? b : a));
    const rest = days.filter((d) => d.key === "thu" || d.key === "sun");
    expect(rest.every((d) => d.carbs < most.carbs)).toBe(true);
  });

  it("nothing printed uses a word the site leaves out", async () => {
    for (const [name, text] of Object.entries(await everyFile())) {
      const words = [...text.matchAll(/(?:name|short|line|about): "([^"]*)"/g)]
        .map((m) => m[1])
        .join("\n");
      expect(words, name).not.toMatch(/taper|deload|!|—|\d(?:kg|km|min)\b/i);
    }
  }, 120_000);
});

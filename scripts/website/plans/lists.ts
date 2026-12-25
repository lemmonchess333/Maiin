/** The figures that belong to no week: paces, race day, races and counts. */
import { legFreeDays } from "@/features/program/afterRace";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { EXERCISES } from "@/lib/exercises";
import { buildRaceStrategy } from "@/lib/raceStrategy";
import {
  benchmarkFromRaceTime,
  manualRunFitness,
  paceTableFromFitness,
  predictedRaceTimesFromFitness,
} from "@/lib/runPaces";
import { RUN_TEMPLATES } from "@/lib/workoutTemplates";
import { GOAL_SPACE_MAX_MEMBERS } from "@/features/goalSpace/goalSpaceTypes";
import { MARATHON_LONG_RUN_MAX_MINUTES } from "@/features/program/runScheduler";
import {
  STARTER_MOST_RUNS_A_WEEK,
  STARTER_RUNS_FOR_A_DONE_WEEK,
  STARTER_STAGE_TEMPLATE_IDS,
} from "@/features/program/starterPlan";
import { RACE_COUNTRIES, raceSpaceDefs } from "@/features/spaces/spaceDefs";
import type {
  PlanKey,
  SitePaces,
  SiteRaceDay,
  SiteStage,
} from "@/website/data/types";
import { clock } from "./words";

const root = resolve(import.meta.dirname, "../../..");

/** As setup stores a typed 10K, so a pace here is the one on the plan. */
export function pacesFor(tenKS: number): SitePaces {
  const typed = benchmarkFromRaceTime("10k", clock(tenKS));
  if ("error" in typed)
    throw new Error(`the app refuses a 10K in ${String(tenKS)} s`);
  const fitness = manualRunFitness(typed, new Date("2027-01-04T12:00:00Z"));
  const table = paceTableFromFitness(fitness);
  const race = predictedRaceTimesFromFitness(fitness);
  if (!table || !race)
    throw new Error(`no paces for a 10K in ${String(tenKS)} s`);
  return {
    tenKS,
    easy: [...table.easy],
    marathon: [...table.marathon],
    tempo: [...table.threshold],
    interval: [...table.interval],
    predicted: {
      "5k": race["5k"],
      "10k": race["10k"],
      half: race.half,
      marathon: race.marathon,
    },
  };
}

/** 35:00 to 80:00, each half minute. */
export const allPaces = () =>
  Array.from({ length: 91 }, (_, i) => pacesFor(35 * 60 + i * 30));

export function raceDay(
  distance: PlanKey,
  targetTimeS: number,
  strategy: "even" | "negative"
): SiteRaceDay {
  const plan = buildRaceStrategy({
    distance,
    targetTimeS,
    strategy,
    unit: "km",
  });
  return {
    distanceKm: plan.distanceKm,
    targetS: plan.targetTimeS,
    pacing: strategy,
    firstHalfS: plan.firstHalfS,
    secondHalfS: plan.secondHalfS,
    splits: plan.splits.map((s) => ({
      label: s.label,
      km: s.distanceKm,
      paceS: s.segmentPaceS,
      atS: s.cumulativeS,
    })),
    gels: (plan.fueling?.checkpoints ?? []).map((c) => ({
      km: Number(/[\d.]+/.exec(c.approxDistanceLabel)?.[0]),
      atS: c.elapsedS,
    })),
  };
}

/** Every race with a Space, whenever its next edition is: a count that read
 *  today's date would change by itself. */
export function races() {
  const defs = raceSpaceDefs().flatMap((d) => (d.event ? [d.event] : []));
  const of = (distance: string) =>
    defs.filter((e) => e.distance === distance).length;
  const countries = new Set(defs.map((e) => e.countryCode));
  return {
    count: defs.length,
    countries: countries.size,
    byDistance: {
      "5k": of("5k"),
      "10k": of("10k"),
      half: of("half"),
      marathon: of("marathon"),
      ultra: of("ultra"),
    },
    countryNames: [...countries].map((code) => RACE_COUNTRIES[code]).sort(),
  };
}

export function facts() {
  const project = readFileSync(
    resolve(root, "ios/App/App.xcodeproj/project.pbxproj"),
    "utf8"
  );
  const targets = [
    ...project.matchAll(/IPHONEOS_DEPLOYMENT_TARGET = ([\d.]+);/g),
  ].map((m) => m[1]);
  const drawn = new Set(
    readdirSync(resolve(root, "public/form-art"))
      .filter((f) => f.endsWith(".webp"))
      .map((f) => f.slice(0, -5))
  );
  const count = EXERCISES.filter((ex) => drawn.has(ex.id)).length;
  return {
    drawnExercises: count,
    drawnOver: Math.floor((count - 1) / 10) * 10,
    circleMembers: GOAL_SPACE_MAX_MEMBERS,
    iosVersion: targets.sort((a, b) => Number(a) - Number(b))[0],
    marathonLongRunMinutes: MARATHON_LONG_RUN_MAX_MINUTES,
    legFreeDays: {
      half: legFreeDays("half"),
      marathon: legFreeDays("marathon"),
    },
  };
}

export function starter() {
  const stages = STARTER_STAGE_TEMPLATE_IDS.map((id, i): SiteStage => {
    const template = RUN_TEMPLATES.find((t) => t.id === id);
    const walk = template?.config.runWalk;
    if (!template || !walk) throw new Error(`no starter session ${id}`);
    const steps: SiteStage["steps"][number][] = [
      { kind: "walk", seconds: walk.warmupWalkSec },
    ];
    walk.runSecs.forEach((seconds, n) => {
      steps.push({ kind: "run", seconds });
      if (walk.walkSecs[n])
        steps.push({ kind: "walk", seconds: walk.walkSecs[n] });
    });
    steps.push({ kind: "walk", seconds: walk.cooldownWalkSec });
    return {
      stage: i + 1,
      about: template.description
        .replace(/(\d+) min (\d+)s/g, "$1 min $2 s")
        .replace(/(\d)s\b/g, "$1 s"),
      minutes: template.estimatedDuration,
      steps,
    };
  });
  return {
    runsAWeek: STARTER_MOST_RUNS_A_WEEK,
    runsToMoveOn: STARTER_RUNS_FOR_A_DONE_WEEK,
    stages,
  };
}

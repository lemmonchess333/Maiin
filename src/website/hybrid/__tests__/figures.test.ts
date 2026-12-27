/**
 * Lift and run's own figures (`hybrid/figures.ts`), written by the app's own
 * planner and week layout and checked against what is committed, as `data/`
 * is by `scripts/website/plans/printPlans.test.ts`.
 *
 *   PRINT_PLANS=1 npx vitest run src/website/hybrid/__tests__/figures.test.ts
 *
 * writes the file. Three seasons of six weeks: about 2 s.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type * as OnboardingPlan from "@/lib/onboardingPlan";
import { layOutWeek } from "@/lib/layOutWeek";
import { liftWeekDayNames } from "@/lib/liftDayLabel";
import { vdotFromRace } from "@/lib/runPaces";
import { legSets } from "@/features/program/legSets";
import { formatGenerated } from "../../../../scripts/art/format-generated";
import { DAYS, dayAfter } from "../../../../scripts/website/plans/dates";
import { TEN_K_S, TOLD_WEEK } from "../../../../scripts/website/plans/runner";
import {
  printSeason,
  type PrintedSeason,
} from "../../../../scripts/website/plans/season";
import { PLANNER } from "@/website/data/planner";
import type { DayKey } from "@/website/data/types";
import type {
  HybridDay,
  HybridSession,
  MissedLift,
} from "@/website/hybrid/types";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({
  db: {},
  auth: { currentUser: null },
}));
// Setup is given the runner's race, as in `printPlans.test.ts`.
vi.mock("@/lib/onboardingPlan", async (original) => {
  const actual = await original<typeof OnboardingPlan>();
  const build: typeof actual.buildOnboardingPlan = (
    draft,
    nutrition,
    start,
    options
  ) =>
    actual.buildOnboardingPlan(draft, nutrition, start, {
      runFitness: {
        benchmark: { distanceM: 10_000, timeS: TEN_K_S },
        vdot: vdotFromRace(10_000, TEN_K_S),
      },
      ...options,
    });
  return { ...actual, buildOnboardingPlan: build };
});

const FILE = resolve(import.meta.dirname, "../figures.ts");
const LIFTS = [2, 3, 4] as const;
type Lifts = (typeof LIFTS)[number];

let seasons: Record<Lifts, PrintedSeason>;
beforeAll(() => {
  // What `plannerFile` asks for, so the weeks here are the planner's.
  seasons = Object.fromEntries(
    LIFTS.map((lifts) => [
      lifts,
      printSeason({
        race: "10k",
        weeks: TOLD_WEEK,
        planWeeks: 10,
        runs: 3,
        lifts,
        ...(lifts === 2 ? { days: [1, 2, 3, 5, 6] } : {}),
      }),
    ])
  ) as Record<Lifts, PrintedSeason>;
}, 120_000);

const told = (lifts: Lifts) => seasons[lifts].weeks[TOLD_WEEK - 1];

const drawn = ({ kind, name, short, minutes }: HybridSession) => ({
  kind,
  name,
  short,
  minutes,
});
const REST: HybridSession = {
  kind: "rest",
  name: "Rest day",
  short: "Rest",
  minutes: 0,
};

function week(lifts: Lifts): HybridDay[] {
  return told(lifts).days.map(({ key, sessions }) => ({
    key,
    sessions: sessions.map(drawn),
  }));
}

/** Leg sets of each lift, by its name on the page. */
function legsOf(lifts: Lifts) {
  const morning = seasons[lifts].mornings.get(told(lifts).start)!;
  const { workouts } = morning.state;
  const names = liftWeekDayNames(workouts.map((day) => day.dayName));
  return new Map(workouts.map((day, i) => [names[i], legSets(day)]));
}

/** The lift the day before the long run, where no lift of its week holds
 *  less leg work, and whether it holds any. Null where another holds less. */
function eveOf(lifts: Lifts) {
  const days = told(lifts).days;
  const long = days.findIndex((d) => d.sessions.some((s) => s.kind === "long"));
  const lift = days[long - 1]?.sessions.find((s) => s.kind === "lift");
  if (!lift) return null;
  const legs = legsOf(lifts);
  const its = legs.get(lift.name)!;
  return [...legs.values()].every((n) => n >= its)
    ? { day: days[long - 1].key, session: lift.name, legs: its > 0 }
    : null;
}

/** The four-lift week with one lift missed, as `layOutWeek` lays it the
 *  next morning. */
function missed(from: DayKey): MissedLift {
  const season = seasons[4];
  const { start, days } = told(4);
  const at = DAYS.indexOf(from);
  const morning = season.mornings.get(dayAfter(start, at))!;
  const layout = layOutWeek({
    weekKey: start,
    today: dayAfter(start, at + 1),
    profile: morning.profile,
    programState: morning.state,
    workouts: morning.workouts,
    runs: morning.runs,
    claimMap: morning.claimMap,
  });
  const names = liftWeekDayNames(
    morning.state.workouts.map((day) => day.dayName)
  );
  const lifts = new Map(
    days
      .flatMap((d) => d.sessions)
      .filter((s) => s.kind === "lift")
      .map((s) => [s.name, s])
  );
  const laid = days.map(({ key, sessions }, i): HybridDay => {
    if (key === from)
      return {
        key,
        sessions: [{ ...REST, name: "Missed", short: "Missed" }],
      };
    // The simulator has saved its own sessions; only the plan's lifts count.
    const planned = layout.days[i].sessions.flatMap((s) =>
      s.sport === "lift" && s.plan && s.index !== null
        ? [drawn(lifts.get(names[s.index]!)!)]
        : []
    );
    const runs = sessions.filter((s) => s.kind !== "lift").map(drawn);
    const all = [...planned, ...runs];
    return { key, sessions: all.length > 0 ? all : [REST] };
  });
  const nameOn = (key: DayKey) =>
    laid.find((d) => d.key === key)!.sessions.find((s) => s.kind === "lift")
      ?.name;
  const eve = DAYS[laid.findIndex((d) => d.sessions[0].kind === "long") - 1];
  const ahead = nameOn(eve)!;
  const order = [...lifts.keys()];
  const missedName = days[at].sessions[0].name;
  // The leg day whose turn it was, and where it went.
  const waits = order.find(
    (name) =>
      name !== missedName &&
      order.indexOf(name) < order.indexOf(ahead) &&
      laid.findIndex((d) => d.sessions.some((s) => s.name === name)) >
        DAYS.indexOf(eve)
  );
  const waiting = missedName === days[3].sessions[0].name ? missedName : waits!;
  return {
    session: missedName,
    from,
    ahead,
    waits: waiting,
    waitsFor: laid.find((d) => d.sessions.some((s) => s.name === waiting))!.key,
    nextWeek: names[layout.stillToDo[0].index!]!,
    days: laid,
  };
}

const block = (about: string, name: string, type: string, value: unknown) =>
  `/** ${about} */\nexport const ${name}: ${type} = ${JSON.stringify(value)};\n`;

function print() {
  return formatGenerated(
    FILE,
    [
      "// Written by hybrid/__tests__/figures.test.ts from the app's own code. Do not edit.\n",
      `import type { DayKey } from "@/website/data/types";\nimport type { HybridDay, MissedLift } from "./types";\n`,
      block(
        "For 2, 3 and 4 lifts: the lift the day before the long run, where no other of its week has less leg work, and whether it has any. The planner aims for that and cannot always have it.",
        "BEFORE_LONG_RUN",
        "Readonly<Record<2 | 3 | 4, { day: DayKey; session: string; legs: boolean } | null>>",
        Object.fromEntries(LIFTS.map((lifts) => [lifts, eveOf(lifts)]))
      ),
      block(
        `Week ${String(TOLD_WEEK)} of the 10K plan with four lifts.`,
        "FOUR_LIFTS",
        "readonly HybridDay[]",
        week(4)
      ),
      block(
        "The same week with Monday’s lift missed, and with Thursday’s.",
        "MISSED",
        "Readonly<Record<'mon' | 'thu', MissedLift>>",
        { mon: missed("mon"), thu: missed("thu") }
      ),
    ].join("\n")
  );
}

describe("Lift and run's figures", () => {
  it("are what the app lays out today", async () => {
    const text = await print();
    if (process.env.PRINT_PLANS === "1") writeFileSync(FILE, text);
    expect(readFileSync(FILE, "utf8")).toBe(text);
  });

  it("the weeks are the planner's", () => {
    for (const lifts of LIFTS)
      expect(
        told(lifts).days.map((d) => d.sessions.map((s) => s.name))
      ).toEqual(
        PLANNER["10k"][lifts].days.map((d) => d.sessions.map((s) => s.name))
      );
  });

  it("a missed lift moves lifts and no run", () => {
    const runsOf = (days: readonly HybridDay[]) =>
      days.map((d) =>
        d.sessions.filter((s) => !["lift", "rest"].includes(s.kind))
      );
    for (const day of ["mon", "thu"] as const)
      expect(runsOf(missed(day).days)).toEqual(runsOf(week(4)));
  });
});

/**
 * Lifting's own figures (`lifting/figures.ts`), written by the app's own
 * code and checked against what is committed, as `data/` is by
 * `scripts/website/plans/printPlans.test.ts`.
 *
 *   PRINT_PLANS=1 npx vitest run src/website/lifting/__tests__/figures.test.ts
 *
 * writes the file. They are printed, not worked out in the browser, because
 * the warm-ups, the swaps and the circuits bring the programme engine and
 * the exercise library with them.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { buildOnboardingPlan } from "@/lib/onboardingPlan";
import type { OnboardingDraft } from "@/lib/onboardingDraft";
import { getExerciseById } from "@/lib/exercises";
import { injuryChanges } from "@/features/program/injuryChanges";
import type { InjuryCategory } from "@/features/program/injurySubstitutions";
import { warmupRamp } from "@/features/program/warmupRamp";
import {
  builtInCircuit,
  CIRCUIT_MINUTES,
} from "@/features/circuit/builtInCircuits";
import { formatGenerated } from "../../../../scripts/art/format-generated";
import { LIFT_WEEK } from "@/website/data/changes";
import { EXAMPLE } from "@/website/data/example";
import { BAR_MAX, BAR_MIN, BAR_STEP } from "@/website/lifting/bar";

const FILE = resolve(import.meta.dirname, "../figures.ts");

const JOINTS: readonly InjuryCategory[] = [
  "lower_back",
  "shoulder",
  "knee",
  "elbow",
  "wrist",
];

const draft: OnboardingDraft = {
  step: 4,
  primaryGoal: "strength",
  daysPerWeek: LIFT_WEEK.lifts,
  equipment: "full_gym",
  runFrequency: "none",
  runMode: "freeform",
  weeklyRunDays: 0,
  raceDistance: "10k",
  raceTargetDate: "",
  injuries: ["none"],
  gender: "female",
  heightCm: EXAMPLE.heightCm,
  weightKg: EXAMPLE.weightKg,
  heightUnit: "cm",
  weightUnit: "kg",
  trainingWhy: "",
  experience: "intermediate",
};

/** What setup's own list says a limitation changes in this plan. */
function swapsFor(joint: InjuryCategory) {
  const plan = buildOnboardingPlan(
    { ...draft, injuries: [joint] },
    "recomp",
    LIFT_WEEK.start
  );
  return injuryChanges(plan.programState.workouts, [joint]).swaps;
}

const curly = (text: string) => text.replace(/'/g, "’");

function guide(id: string) {
  const exercise = getExerciseById(id);
  if (!exercise) throw new Error(`no exercise ${id}`);
  return {
    id,
    name: exercise.name,
    main: exercise.muscleGroup,
    helping: exercise.secondaryMuscles ?? [],
    steps: (exercise.instructions ?? []).map(curly),
  };
}

function warmups() {
  const out: Record<string, number[][]> = {};
  for (let kg = BAR_MIN; kg <= BAR_MAX; kg += BAR_STEP)
    out[String(kg)] = warmupRamp(kg, "Barbell", 8).map((set) => [
      set.weight,
      set.reps,
    ]);
  return out;
}

/** The name of each move a circuit holds, by its id. */
const MOVES: Record<string, string> = {};

function circuits() {
  return Object.fromEntries(
    (["minimal", "full_gym"] as const).map((kit) => [
      kit,
      Object.fromEntries(
        CIRCUIT_MINUTES.map((minutes) => [
          minutes,
          Object.fromEntries(
            [false, true].map((lowImpact) => {
              const circuit = builtInCircuit({ kit, minutes, lowImpact });
              return [
                lowImpact ? "low" : "standard",
                {
                  rounds: circuit.rounds,
                  work: circuit.workSeconds,
                  rest: circuit.restSeconds,
                  moves: circuit.moves.map((move) => {
                    MOVES[move.exerciseId] = move.name;
                    return move.exerciseId;
                  }),
                },
              ];
            })
          ),
        ])
      ),
    ])
  );
}

const block = (about: string, name: string, type: string, value: unknown) =>
  `/** ${about} */\nexport const ${name}: ${type} = ${JSON.stringify(value)};\n`;

function print() {
  return formatGenerated(
    FILE,
    [
      "// Written by lifting/__tests__/figures.test.ts from the app's own code. Do not edit.\n",
      `import type { SiteCircuits, SiteGuide, SiteSwap, SoreJoint } from "./types";\n`,
      block(
        "The warm-up sets the app puts before a barbell lift of 8 reps, by its weight: kg and reps.",
        "WARMUPS_BY_KG",
        "Readonly<Record<string, readonly (readonly number[])[]>>",
        warmups()
      ),
      block(
        "What setup says changes in a three-day plan for each joint.",
        "SWAPS",
        "Readonly<Record<SoreJoint, readonly SiteSwap[]>>",
        Object.fromEntries(JOINTS.map((joint) => [joint, swapsFor(joint)]))
      ),
      block(
        "The lifts drawn move by move, in the exercise library's words.",
        "GUIDES",
        "readonly SiteGuide[]",
        ["squat", "barbell-row", "db-curl"].map(guide)
      ),
      block(
        "Every built-in circuit, with no kit and with a full gym's.",
        "CIRCUITS",
        "SiteCircuits",
        circuits()
      ),
      block(
        "The moves in them, by the exercise's id.",
        "MOVES",
        "Readonly<Record<string, string>>",
        MOVES
      ),
    ].join("\n")
  );
}

describe("Lifting's figures", () => {
  it("are what the app says today", async () => {
    const text = await print();
    if (process.env.PRINT_PLANS === "1") writeFileSync(FILE, text);
    expect(readFileSync(FILE, "utf8")).toBe(text);
  });
});

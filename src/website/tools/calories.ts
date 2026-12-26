/**
 * The calorie calculator's sums: the app's Mifflin-St Jeor equation, its
 * activity levels and its protein, carbs and fat (`tdee.ts`), with the
 * app's own two limits: no less food for someone whose BMI is under 18.5,
 * and nothing under 1,200 kcal.
 */
import {
  MIN_TARGET_CALORIES,
  offsetFromWeeklyRate,
} from "@/lib/macroConstants";
import { isSex, type Sex } from "@/lib/sex";
import {
  calculateTDEE,
  type ActivityLevel,
  type FitnessGoal,
  type TDEEResult,
} from "@/lib/tdee";
import { kgToLb, lbToKg } from "@/lib/weightUnits";
import { asTyped, readNumber } from "@/website/tools/numbers";
import type { ToolAddress } from "@/website/tools/useToolState";

/** `MIN_DEFICIT_BMI`. Its own module brings the app's class-name library to
 *  this page, 8 kB of it; `calorieSums.test.ts` holds the two together. */
export const LOWEST_BMI_FOR_LESS = 18.5;
export { MIN_TARGET_CALORIES };

const CM_PER_INCH = 2.54;

export type Goal = "lose" | "hold" | "gain";
const FITNESS_GOAL: Record<Goal, FitnessGoal> = {
  lose: "cut",
  hold: "recomp",
  gain: "lean bulk",
};
/** The pace setup starts from (`Onboarding.tsx`), and what it takes off or
 *  puts on a day. */
export const KG_A_WEEK = 0.5;
export const GOAL_KCAL = offsetFromWeeklyRate(KG_A_WEEK);
const OFFSET: Record<Goal, number> = {
  lose: -GOAL_KCAL,
  hold: 0,
  gain: GOAL_KCAL,
};
export const GOALS: readonly { value: Goal; label: string }[] = [
  { value: "lose", label: "Lose" },
  { value: "hold", label: "Hold" },
  { value: "gain", label: "Gain" },
];

/** `ACTIVITY_LABELS`, in two parts, with the number each multiplies by. */
export const ACTIVITY: readonly {
  value: ActivityLevel;
  title: string;
  line: string;
  factor: number;
}[] = [
  {
    value: "sedentary",
    title: "Sedentary",
    line: "little or no training",
    factor: 1.2,
  },
  { value: "light", title: "Light", line: "some training", factor: 1.375 },
  {
    value: "moderate",
    title: "Moderate",
    line: "regular training",
    factor: 1.55,
  },
  {
    value: "active",
    title: "Active",
    line: "a lot of training",
    factor: 1.725,
  },
  {
    value: "very_active",
    title: "Very active",
    line: "long training most days",
    factor: 1.9,
  },
];

export interface CalorieInputs {
  /** Null for "Prefer not to say": the middle of the two, as in the app. */
  sex: Sex | null;
  age: string;
  units: "metric" | "imperial";
  cm: string;
  ft: string;
  inch: string;
  /** In kg or lb, as `units` says. */
  weight: string;
  activity: ActivityLevel;
  goal: Goal;
}

export const CALORIE_ADDRESS: ToolAddress<CalorieInputs> = {
  example: {
    sex: null,
    age: "30",
    units: "metric",
    cm: "175",
    ft: "5",
    inch: "9",
    weight: "70",
    activity: "moderate",
    goal: "hold",
  },
  read(params) {
    const { example } = CALORIE_ADDRESS;
    const sex = params.get("sex");
    const lb = params.get("lb");
    return {
      sex: isSex(sex) ? sex : null,
      age: params.get("age") || example.age,
      units: lb ? "imperial" : "metric",
      cm: params.get("cm") || example.cm,
      ft: params.get("ft") || example.ft,
      inch: params.get("in") || example.inch,
      weight: lb || params.get("kg") || example.weight,
      activity:
        ACTIVITY.find((a) => a.value === params.get("days"))?.value ??
        example.activity,
      goal:
        GOALS.find((g) => g.value === params.get("goal"))?.value ??
        example.goal,
    };
  },
  write(s) {
    const n = (text: string) => {
      const read = readNumber(text);
      return read === null ? "" : asTyped(read);
    };
    return [
      `age=${n(s.age)}`,
      ...(s.units === "metric"
        ? [`cm=${n(s.cm)}`, `kg=${n(s.weight)}`]
        : [`ft=${n(s.ft)}`, `in=${n(s.inch)}`, `lb=${n(s.weight)}`]),
      s.sex && `sex=${s.sex}`,
      `days=${s.activity}`,
      `goal=${s.goal}`,
    ]
      .filter(Boolean)
      .join("&");
  },
};

/** The same person in the other units. */
export function inUnits(
  s: CalorieInputs,
  units: CalorieInputs["units"]
): Partial<CalorieInputs> {
  if (units === s.units) return {};
  const weight = readNumber(s.weight);
  if (units === "imperial") {
    const cm = readNumber(s.cm);
    const inches = cm === null ? null : Math.round(cm / CM_PER_INCH);
    return {
      units,
      ...(inches !== null && {
        ft: String(Math.floor(inches / 12)),
        inch: String(inches % 12),
      }),
      ...(weight !== null && { weight: asTyped(kgToLb(weight), 0) }),
    };
  }
  const height = heightInCm(s);
  return {
    units,
    ...(height !== null && { cm: asTyped(height, 0) }),
    ...(weight !== null && { weight: asTyped(lbToKg(weight), 1) }),
  };
}

function heightInCm(s: CalorieInputs): number | null {
  if (s.units === "metric") return readNumber(s.cm);
  const ft = readNumber(s.ft);
  const inch = s.inch.trim() === "" ? 0 : readNumber(s.inch);
  return ft === null || inch === null || inch >= 12
    ? null
    : (ft * 12 + inch) * CM_PER_INCH;
}

export type CalorieField = "age" | "height" | "weight";

export interface CalorieAnswer extends TDEEResult {
  kg: number;
  cm: number;
  age: number;
  /** Why the target is not simply the goal's, if it is not. */
  held: "bmi" | "floor" | null;
}

/** The limits the app's own setup keeps, and the page's: adults alone. */
const LIMITS = {
  age: { min: 18, max: 100 },
  cm: { min: 120, max: 230 },
  kg: { min: 30, max: 300 },
} as const;

/** What is wrong with each box, in words. */
export function calorieProblems(
  s: CalorieInputs
): Partial<Record<CalorieField, string>> {
  const age = readNumber(s.age);
  const cm = heightInCm(s);
  const weight = readNumber(s.weight);
  const kg = weight === null || s.units === "metric" ? weight : lbToKg(weight);
  const problems: Partial<Record<CalorieField, string>> = {};
  if (age === null || !Number.isInteger(age) || age > LIMITS.age.max)
    problems.age = "Your age in whole years.";
  else if (age < LIMITS.age.min)
    problems.age = "This calculator is for adults of 18 and over.";
  if (cm === null || cm < LIMITS.cm.min || cm > LIMITS.cm.max)
    problems.height =
      s.units === "metric"
        ? "From 120 to 230 cm."
        : "In feet and inches, like 5 and 9.";
  // To the pound: 66 lb is a hair under 30 kg.
  if (kg === null || kg < LIMITS.kg.min - 0.1 || kg > LIMITS.kg.max + 0.2)
    problems.weight =
      s.units === "metric" ? "From 30 to 300 kg." : "From 66 to 661 lb.";
  return problems;
}

/**
 * A day's calories, or why there is none: a box to put right, or a body
 * whose own maintenance is under 1,200 kcal, which is not a number a page
 * should hand anyone as a target.
 */
export function calorieAnswer(
  s: CalorieInputs
): CalorieAnswer | { none: "input" | "low" } {
  if (Object.keys(calorieProblems(s)).length > 0) return { none: "input" };
  const age = Number(s.age);
  const cm = heightInCm(s) ?? 0;
  const typed = readNumber(s.weight) ?? 0;
  const kg = s.units === "metric" ? typed : lbToKg(typed);
  const blocked =
    s.goal === "lose" && kg / (cm / 100) ** 2 < LOWEST_BMI_FOR_LESS;
  const asked = blocked ? "hold" : s.goal;
  const result = calculateTDEE(
    kg,
    cm,
    age,
    s.activity,
    FITNESS_GOAL[asked],
    s.sex,
    OFFSET[asked]
  );
  if (result.targetCalories < MIN_TARGET_CALORIES || result.infeasible)
    return { none: "low" };
  return {
    ...result,
    kg,
    cm,
    age,
    held: blocked
      ? "bmi"
      : asked === "lose" && result.targetCalories === MIN_TARGET_CALORIES
        ? "floor"
        : null,
  };
}

/** The sum with the visitor's own figures in it. */
export function sumInWords(answer: CalorieAnswer, state: CalorieInputs) {
  const n = (x: number) => String(Math.round(x * 10) / 10);
  const sex = state.sex === "male" ? 5 : state.sex === "female" ? -161 : -78;
  return `10 × ${n(answer.kg)} + 6.25 × ${n(answer.cm)} − 5 × ${n(answer.age)} ${sex < 0 ? "−" : "+"} ${String(Math.abs(sex))}`;
}

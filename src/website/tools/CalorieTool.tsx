import "./CalorieTool.css";
import { useId, type CSSProperties } from "react";
import type { Sex } from "@/lib/sex";
import { withSign } from "@/utils/formatters";
import { CALORIE_UNIT } from "@/utils/formatNutrition";
import Segmented from "@/website/parts/Segmented";
import { grouped } from "@/website/parts/grouped";
import { NumberBox } from "@/website/tools/NumberField";
import ToolCard from "@/website/tools/ToolCard";
import {
  ACTIVITY,
  CALORIE_ADDRESS,
  GOALS,
  MIN_TARGET_CALORIES,
  LOWEST_BMI_FOR_LESS,
  calorieAnswer,
  calorieProblems,
  inUnits,
  sumInWords,
  type CalorieAnswer,
  type CalorieInputs,
} from "@/website/tools/calories";
import { useToolState } from "@/website/tools/useToolState";

const SEXES = [
  { value: "female", label: "Female" },
  { value: "male", label: "Male" },
  { value: "none", label: "Rather not say" },
] as const;
const UNITS = [
  { value: "metric", label: "cm, kg" },
  { value: "imperial", label: "ft, lb" },
] as const;

const kcal = (n: number) => `${grouped(n)} ${CALORIE_UNIT}`;

/** How many days a week, as five rows of native radios. */
function Activity({
  value,
  onChange,
}: {
  value: CalorieInputs["activity"];
  onChange: (value: CalorieInputs["activity"]) => void;
}) {
  const name = useId();
  return (
    <fieldset>
      <legend className="tool-label">How much you train</legend>
      <div className="tool-activity">
        {ACTIVITY.map((option) => (
          <label key={option.value}>
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={option.value === value}
              onChange={() => onChange(option.value)}
            />
            <span aria-hidden="true" className="site-radio" />
            <span className="tool-activity-words">
              <b>{option.title}</b> {option.line}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Where the day's calories come from, to scale: what a body uses at rest,
 *  what moving adds, and what the goal takes off or puts on. */
function WhereFrom({ answer }: { answer: CalorieAnswer }) {
  const { bmr, tdee, targetCalories, deficit } = answer;
  const most = Math.max(tdee, targetCalories);
  const part = (n: number) =>
    ({ "--part": (n / most).toFixed(4) }) as CSSProperties;
  return (
    <div className="tool-from">
      <p className="tool-from-bar" aria-hidden="true">
        <i style={part(bmr)} data-part="rest" />
        <i
          style={part(Math.max(0, Math.min(tdee, targetCalories) - bmr))}
          data-part="move"
        />
        {deficit !== 0 && (
          <i
            style={part(Math.abs(deficit))}
            data-part={deficit < 0 ? "less" : "more"}
          />
        )}
      </p>
      <dl>
        <div data-part="rest">
          <dt>At rest</dt>
          <dd>{kcal(bmr)}</dd>
        </div>
        <div data-part="move">
          <dt>Moving and training</dt>
          <dd>
            {withSign(tdee - bmr, grouped(tdee - bmr))} {CALORIE_UNIT}
          </dd>
        </div>
        {deficit !== 0 && (
          <div data-part={deficit < 0 ? "less" : "more"}>
            <dt>Your goal</dt>
            <dd>
              {withSign(deficit, grouped(Math.abs(deficit)))} {CALORIE_UNIT}
            </dd>
          </div>
        )}
      </dl>
    </div>
  );
}

const MACROS = [
  { key: "protein", name: "Protein", kcalPerG: 4 },
  { key: "carbs", name: "Carbs", kcalPerG: 4 },
  { key: "fat", name: "Fat", kcalPerG: 9 },
] as const;

function Answer({
  answer,
  state,
}: {
  answer: CalorieAnswer;
  state: CalorieInputs;
}) {
  const { targetCalories } = answer;
  const activity = ACTIVITY.find((a) => a.value === state.activity);
  return (
    <>
      <output className="tool-kcal">
        <b>{grouped(targetCalories)}</b> <span>{CALORIE_UNIT} a day</span>
      </output>
      {answer.held === "bmi" && (
        <p className="tool-note mt-3">
          <b>
            Tropos doesn’t set less food below a BMI of {LOWEST_BMI_FOR_LESS}.
          </b>{" "}
          This is what holds your weight.{" "}
          <a
            className="site-inline-link"
            href="https://www.beateatingdisorders.org.uk/"
          >
            Support from Beat (UK)
          </a>
        </p>
      )}
      {answer.held === "floor" && (
        <p className="tool-note mt-3">
          <b>Held at {kcal(MIN_TARGET_CALORIES)}.</b> The sum came out lower,
          and Tropos never sets less than that.
        </p>
      )}
      <WhereFrom answer={answer} />
      <ul className="tool-macros">
        {MACROS.map(({ key, name, kcalPerG }) => (
          <li
            key={key}
            style={
              {
                "--part": Math.min(
                  1,
                  (answer[key] * kcalPerG) / targetCalories
                ).toFixed(3),
              } as CSSProperties
            }
          >
            <span>{name}</span> <b>{answer[key]}g</b>
            <i aria-hidden="true" />
          </li>
        ))}
      </ul>
      {answer.proteinCapped && (
        <p className="tool-note mt-4">
          Protein is what fits this target. {answer.proteinUncapped}g would
          leave too little for fat.
        </p>
      )}
      <p className="tool-working">
        <b>{sumInWords(answer, state)}</b> = {kcal(answer.bmr)} at rest. Times{" "}
        {activity?.factor} for {activity?.line} = {grouped(answer.tdee)}.
      </p>
    </>
  );
}

/** A day's calories and what they are made of. */
export default function CalorieTool() {
  const [state, change] = useToolState(CALORIE_ADDRESS);
  const problems = calorieProblems(state);
  const answer = calorieAnswer(state);
  const metric = state.units === "metric";
  return (
    <div className="site-container">
      <ToolCard label="Calorie calculator" className="site-card tool-calories">
        <div className="tool-calories-ask">
          <div className="grid gap-6">
            <Segmented
              label="Sex"
              showLabel
              options={SEXES}
              value={state.sex ?? "none"}
              onChange={(value) =>
                change({ sex: value === "none" ? null : (value as Sex) })
              }
            />
            <div className="tool-body">
              <NumberBox
                label="Age"
                value={state.age}
                keys="numeric"
                onChange={(age) => change({ age })}
                problem={problems.age}
              />
              <Segmented
                label="Units"
                showLabel
                options={UNITS}
                value={state.units}
                onChange={(units) => change(inUnits(state, units))}
              />
              {metric ? (
                <NumberBox
                  label="Height"
                  value={state.cm}
                  unit="cm"
                  onChange={(cm) => change({ cm })}
                  problem={problems.height}
                />
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <NumberBox
                    label="Height"
                    value={state.ft}
                    unit="ft"
                    keys="numeric"
                    onChange={(ft) => change({ ft })}
                    problem={problems.height}
                  />
                  <NumberBox
                    label="and"
                    value={state.inch}
                    unit="in"
                    onChange={(inch) => change({ inch })}
                  />
                </div>
              )}
              <NumberBox
                label="Weight"
                value={state.weight}
                unit={metric ? "kg" : "lb"}
                onChange={(weight) => change({ weight })}
                problem={problems.weight}
              />
            </div>
            <Activity
              value={state.activity}
              onChange={(activity) => change({ activity })}
            />
            <Segmented
              label="Your weight"
              showLabel
              options={GOALS}
              value={state.goal}
              onChange={(goal) => change({ goal })}
            />
          </div>
          <div className="tool-calories-answer">
            <h2>
              {answerHeading(
                "held" in answer && answer.held === "bmi" ? "hold" : state.goal
              )}
            </h2>
            {"none" in answer ? (
              <output className="tool-kcal-none">
                {answer.none === "low" ? (
                  <>
                    <b>No number here</b>
                    <span>
                      This comes out under {kcal(MIN_TARGET_CALORIES)}, and a
                      sum like this isn’t the right guide there. Ask a doctor or
                      dietitian.
                    </span>
                  </>
                ) : (
                  <>
                    <b>No answer yet</b>
                    <span>
                      {problems.age ?? problems.height ?? problems.weight ?? ""}
                    </span>
                  </>
                )}
              </output>
            ) : (
              <Answer answer={answer} state={state} />
            )}
          </div>
        </div>
      </ToolCard>
    </div>
  );
}

const answerHeading = (goal: CalorieInputs["goal"]) =>
  goal === "hold"
    ? "To hold your weight"
    : goal === "lose"
      ? "To lose weight slowly"
      : "To gain weight slowly";

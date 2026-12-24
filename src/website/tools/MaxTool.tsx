import "./MaxTool.css";
import type { CSSProperties } from "react";
import { liftUnitLabel, type LiftUnit } from "@/lib/liftLoad";
import { kgToLb, lbToKg } from "@/lib/weightUnits";
import { grouped } from "@/website/parts/grouped";
import Segmented from "@/website/parts/Segmented";
import { BigNumber } from "@/website/tools/NumberField";
import ToolCard from "@/website/tools/ToolCard";
import { asTyped, readNumber, stepped } from "@/website/tools/numbers";
import {
  E1RM_MAX_REPS,
  MAX_ADDRESS,
  MOST_REPS,
  heaviest,
  liftedWeight,
  maxRange,
} from "@/website/tools/oneRepMax";
import Fan from "@/website/tools/Fan";
import { useToolState } from "@/website/tools/useToolState";

const UNITS = [
  { value: "kg", label: "kg" },
  { value: "lbs", label: "lb" },
] as const;
/** "1 rep", "5 reps" */
const reps = (n: number) => `${String(n)} ${n === 1 ? "rep" : "reps"}`;

/** The range from one set, and how sure it is. */
export default function MaxTool() {
  const [state, change] = useToolState(MAX_ADDRESS);
  const { unit } = state;
  const label = liftUnitLabel(unit);
  const weight = liftedWeight(state.weight, unit);
  const range = weight === null ? null : maxRange(weight, state.reps);
  const step = unit === "lbs" ? 5 : 2.5;
  const toUnit = (value: LiftUnit) => {
    if (value === unit) return;
    const lb = value === "lbs";
    change({
      unit: value,
      ...(weight !== null && {
        weight: lb
          ? asTyped(kgToLb(weight), 0)
          : asTyped(Math.round(lbToKg(weight) * 2) / 2, 1),
      }),
    });
  };
  return (
    <div className="site-container">
      <ToolCard label="One-rep max calculator" className="tool-max">
        <div className="tool-max-top">
          <div className="min-w-0">
            <BigNumber
              label="The weight you lifted"
              value={state.weight}
              onChange={(text) => change({ weight: text })}
              onStep={(direction) =>
                change({
                  weight: asTyped(
                    stepped(
                      readNumber(state.weight) ?? 0,
                      direction,
                      step,
                      step,
                      heaviest(unit)
                    )
                  ),
                })
              }
              stepWords={[
                `${String(step)} ${label} less`,
                `${String(step)} ${label} more`,
              ]}
              unit={label}
              aside={
                <Segmented
                  label="Weight in"
                  options={UNITS}
                  value={unit}
                  onChange={toUnit}
                />
              }
              problem={
                weight === null
                  ? `A weight up to ${String(heaviest(unit))} ${label}.`
                  : undefined
              }
            />
          </div>
          <div className="tool-max-answer">
            <h2>Your one-rep max</h2>
            <output>
              {range ? (
                <span
                  className="tool-max-range"
                  data-long={range.high >= 1000 ? "" : undefined}
                >
                  {range.percent === 0 ? (
                    grouped(range.point)
                  ) : (
                    <>
                      {grouped(range.low)} <small>to</small>{" "}
                      {grouped(range.high)}
                    </>
                  )}{" "}
                  <small>{label}</small>
                </span>
              ) : (
                <span className="tool-max-none">No estimate</span>
              )}
              <span className="tool-note">
                {weight === null
                  ? "Type the weight of one set."
                  : !range
                    ? `${reps(state.reps)} is too far from one. Try a heavier set of ${String(E1RM_MAX_REPS)} or fewer.`
                    : range.percent === 0
                      ? "One rep is your max, nothing to estimate."
                      : `The middle is ${grouped(range.point)} ${label}. From ${reps(state.reps)}, it could be ${String(range.percent)}% either way.`}
              </span>
            </output>
          </div>
        </div>
        {weight !== null && <Fan weight={weight} at={state.reps} />}
        <div className="tool-max-reps">
          <input
            id="reps"
            type="range"
            className="tool-range"
            min={1}
            max={MOST_REPS}
            value={state.reps}
            aria-valuetext={reps(state.reps)}
            onChange={(event) => change({ reps: Number(event.target.value) })}
            style={
              {
                "--at": `${String(((state.reps - 1) / (MOST_REPS - 1)) * 100)}%`,
                "--tool-colour": "var(--lifting)",
              } as CSSProperties
            }
          />
          <label htmlFor="reps">
            Reps in the set <b aria-hidden="true">{state.reps}</b>
          </label>
        </div>
      </ToolCard>
    </div>
  );
}

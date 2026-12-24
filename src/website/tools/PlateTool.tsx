import "./PlateTool.css";
import { Plus, Minus } from "lucide-react";
import { liftUnitLabel, type LiftUnit } from "@/lib/liftLoad";
import {
  addPlatePerSide,
  removePlatePerSide,
  type PlateCount,
} from "@/lib/plateMath";
import { listed } from "@/website/home/facts";
import PlateBar from "@/website/parts/PlateBar";
import Segmented from "@/website/parts/Segmented";
import { BigNumber } from "@/website/tools/NumberField";
import ToolCard from "@/website/tools/ToolCard";
import { asTyped, readNumber, stepped } from "@/website/tools/numbers";
import {
  PLATE_ADDRESS,
  barOf,
  barsFor,
  heaviestBar,
  inUnit,
  plateAnswer,
  rackOf,
  stepOf,
  type PlateAnswer,
  type PlateInputs,
} from "@/website/tools/plates";
import LoadedBar from "@/website/tools/LoadedBar";
import { plateSize } from "@/website/tools/plateSize";
import { useToolState } from "@/website/tools/useToolState";

const UNITS = [
  { value: "kg", label: "kg" },
  { value: "lbs", label: "lb" },
] as const;
const REPS = [
  { value: "low", label: "1 to 6 reps" },
  { value: "high", label: "7 or more" },
] as const;
/** The app has room for this many on a side (`plateMath.ts`). */
const MOST_A_SIDE = 12;

/** The gym's plates. Each disc puts a pair on; the minus takes one off. */
function Rack({
  rack,
  counts,
  unit,
  onChange,
}: {
  rack: readonly number[];
  counts: readonly PlateCount[];
  unit: string;
  onChange: (next: PlateCount[]) => void;
}) {
  const full = counts.reduce((n, { count }) => n + count, 0) >= MOST_A_SIDE;
  return (
    <ul className="tool-rack">
      {rack.map((plate) => {
        const count = counts.find((c) => c.plate === plate)?.count ?? 0;
        const name = `${String(plate)} ${unit}`;
        return (
          <li key={plate} style={plateSize(plate, rack[0] ?? plate)}>
            <button
              type="button"
              className="tool-disc"
              disabled={full}
              onClick={() => onChange(addPlatePerSide(counts, plate))}
              aria-label={`Put on a pair of ${name}`}
            >
              <span>{plate}</span>
            </button>
            <button
              type="button"
              className="tool-off"
              disabled={count === 0}
              onClick={() => onChange(removePlatePerSide(counts, plate))}
              aria-label={`Take off a pair of ${name}, ${String(count)} on each side`}
            >
              {count > 0 ? (
                <>
                  <Minus className="size-4" aria-hidden="true" />
                  {count}
                </>
              ) : (
                <Plus className="size-4 opacity-0" aria-hidden="true" />
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function Warmups({
  answer,
  state,
  label,
  largest,
}: {
  answer: PlateAnswer;
  state: PlateInputs;
  label: "kg" | "lb";
  largest: number;
}) {
  const sets = [
    ...answer.warmups.map((set, i) => ({
      name: `Warm-up ${String(i + 1)}`,
      load: `${asTyped(set.weight)} ${label}`,
      reps: String(set.reps),
      perSide: set.perSide,
    })),
    {
      name: "Your working sets",
      load: `${asTyped(answer.total)} ${label}`,
      reps: state.reps <= 6 ? "1 to 6" : "7 or more",
      perSide: answer.perSide,
    },
  ];
  return (
    <ol className="tool-warmups">
      {sets.map(({ name, load, reps, perSide }, i) => (
        <li key={name} data-working={i === sets.length - 1 ? "" : undefined}>
          <p>
            <span className="text-muted-foreground">{name}</span>{" "}
            <b>
              {load} × {reps}
            </b>
          </p>
          <PlateBar
            perSide={perSide}
            bar={barOf(state)}
            unit={label}
            largest={largest}
          />
        </li>
      ))}
    </ol>
  );
}

/** Any weight on the bar: its plates, by weight or by hand, and the
 *  warm-up sets before it. */
export default function PlateTool() {
  const [state, change] = useToolState(PLATE_ADDRESS);
  const label = liftUnitLabel(state.unit) as "kg" | "lb";
  const answer = plateAnswer(state);
  const works = "problem" in answer ? null : answer;
  const rack = rackOf(state);
  const largest = rack[0] ?? 25;
  const bar = barOf(state);
  const step = stepOf(state);
  const smallest = rackOf({ ...state, smallPlates: false }).at(-1) ?? 1.25;
  const problem =
    "problem" in answer
      ? answer.problem === "light"
        ? `The bar alone is ${String(bar)} ${label}.`
        : `A weight from ${String(bar)} to ${String(heaviestBar(state.unit))} ${label}.`
      : undefined;
  const load = (own: PlateCount[]) => {
    const next = plateAnswer({ ...state, own });
    if (!("problem" in next)) change({ own, weight: asTyped(next.total) });
  };
  return (
    <>
      <div className="site-container">
        <ToolCard label="Plate calculator" className="dark tool-plates">
          <div className="tool-plates-top">
            <BigNumber
              label="Weight on the bar"
              value={state.weight}
              onChange={(weight) => change({ weight, own: null })}
              onStep={(direction) =>
                change({
                  own: null,
                  weight: asTyped(
                    // From the bar up, as its plates go on: 45, 50, 55 lb.
                    bar +
                      stepped(
                        (works?.total ?? readNumber(state.weight) ?? bar) - bar,
                        direction,
                        step,
                        0,
                        heaviestBar(state.unit) - bar
                      )
                  ),
                })
              }
              stepWords={[
                `${String(step)} ${label} less`,
                `${String(step)} ${label} more`,
              ]}
              atLeast={works?.total === bar}
              unit={label}
              aside={
                <Segmented
                  label="Weight in"
                  options={UNITS}
                  value={state.unit}
                  onChange={(unit: LiftUnit) => change(inUnit(state, unit))}
                />
              }
              problem={problem}
            />
            <output className="tool-side">
              {works ? (
                <>
                  <b>
                    {works.perSide.length === 0
                      ? "Just the bar"
                      : `${listed(works.perSide)} ${label}`}
                  </b>
                  <span>
                    {works.perSide.length === 0
                      ? `It weighs ${String(bar)} ${label}.`
                      : `on each side of a ${String(bar)} ${label} bar`}
                  </span>
                  {works.wanted !== null && (
                    <span>
                      These plates can’t make {asTyped(works.wanted)} {label}.{" "}
                      {asTyped(works.total)} {label} is the nearest.
                    </span>
                  )}
                </>
              ) : (
                <b>No plates yet</b>
              )}
            </output>
          </div>
          <LoadedBar perSide={works?.perSide ?? []} largest={largest} />
          <p className="tool-rack-label">Tap a plate to put on a pair</p>
          <Rack
            rack={rack}
            counts={works?.counts ?? []}
            unit={label}
            onChange={load}
          />
          <div className="tool-kit">
            <Segmented
              label="The bar"
              showLabel
              options={barsFor(state.unit).map((weight, i) => ({
                value: i === 0 ? "usual" : "light",
                label: `${String(weight)} ${label}`,
              }))}
              value={state.lightBar ? "light" : "usual"}
              onChange={(value) => change({ lightBar: value === "light" })}
            />
            <Segmented
              label="Smallest plate"
              showLabel
              options={[
                { value: "usual", label: `${String(smallest)} ${label}` },
                { value: "small", label: `${String(smallest / 2)} ${label}` },
              ]}
              value={state.smallPlates ? "small" : "usual"}
              onChange={(value) =>
                change({ smallPlates: value === "small", own: null })
              }
            />
            <Segmented
              label="Your working sets"
              showLabel
              options={REPS}
              value={state.reps <= 6 ? "low" : "high"}
              onChange={(value) => change({ reps: value === "low" ? 5 : 8 })}
            />
          </div>
        </ToolCard>
      </div>
      <section className="site-section" aria-labelledby="warm-ups">
        <div className="site-container">
          <div className="tool-opening-words mb-8 md:mb-10">
            <h2 id="warm-ups" className="site-h2 max-w-[11em]">
              The sets on the way up
            </h2>
            <p className="site-lede mt-4 max-w-[34em] text-muted-foreground lg:mt-0">
              The warm-ups Tropos puts before a heavy barbell lift, and the
              plates for each. Sets of 6 reps or fewer get one more.
            </p>
          </div>
          {works ? (
            <Warmups
              answer={works}
              state={state}
              label={label}
              largest={largest}
            />
          ) : (
            <p className="tool-note">Type a weight above to see them.</p>
          )}
        </div>
      </section>
    </>
  );
}

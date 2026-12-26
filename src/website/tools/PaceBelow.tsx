import type { CSSProperties } from "react";
import { paceUnitLabel } from "@/lib/distanceUnits";
import { STRATEGY_META, type PacingStrategy } from "@/lib/raceStrategy";
import { parseRaceTimeToSeconds } from "@/lib/runPaces";
import { formatClock, formatDuration } from "@/utils/formatters";
import GetTheApp from "@/website/blocks/GetTheApp";
import Segmented from "@/website/parts/Segmented";
import TwoTone from "@/website/parts/TwoTone";
import { BigNumber } from "@/website/tools/NumberField";
import OtherTools from "@/website/tools/OtherTools";
import TheSum from "@/website/tools/TheSum";
import ToolCard from "@/website/tools/ToolCard";
import {
  PACE_ADDRESS,
  RACES,
  RACE_NAMES,
  pace,
  paceAnswer,
  presetFor,
  stepWords,
  steppedTime,
} from "@/website/tools/pace";
import { splitsFor } from "@/website/tools/splits";
import { useToolState } from "@/website/tools/useToolState";

const PACINGS = (["even", "negative"] as const).map((value) => ({
  value,
  label: STRATEGY_META[value].label,
}));

/** The race day: a finish time, when to pass each marker and where the
 *  gels go. */
function Splits() {
  const [state, change] = useToolState(PACE_ADDRESS);
  const ran = paceAnswer(state.race, state.time);
  const paces = "error" in ran ? null : ran;
  const { next, pacing, unit, goal } = state;
  const predicted = paces ? formatClock(paces.times[next]) : "";
  const finish = goal ?? predicted;
  const plan = splitsFor(next, parseRaceTimeToSeconds(finish), pacing, unit);
  const { minTimeS, maxTimeS } = presetFor(next);
  const slowest = Math.max(...(plan?.splits.map((s) => s.segmentPaceS) ?? []));
  return (
    <ToolCard label="Race splits" className="tool-card--bare">
      <div className="tool-splits">
        <div className="grid content-start gap-5">
          <Segmented
            label="The race ahead"
            options={RACES}
            value={next}
            onChange={(value) => change({ next: value, goal: null })}
          />
          <BigNumber
            label="Finish time"
            value={finish}
            onChange={(text) => change({ goal: text })}
            onStep={(direction) =>
              change({ goal: steppedTime(next, finish, direction) })
            }
            stepWords={[
              `${stepWords(next)} faster`,
              `${stepWords(next)} slower`,
            ]}
            problem={
              plan
                ? undefined
                : `A ${RACE_NAMES[next]} from ${formatClock(minTimeS)} to ${formatClock(maxTimeS)}.`
            }
          />
          <Segmented<PacingStrategy>
            label="How to run it"
            options={PACINGS}
            value={pacing}
            onChange={(value) => change({ pacing: value })}
          />
          <p className="tool-note">
            {plan && pacing === "negative" ? (
              <>
                <b>
                  {formatClock(plan.firstHalfS)} out,{" "}
                  {formatClock(plan.secondHalfS)} back.
                </b>{" "}
                {STRATEGY_META.negative.summary}
              </>
            ) : (
              STRATEGY_META.even.summary
            )}{" "}
            {goal === null && predicted !== "" && (
              <>The finish time is the one predicted above. Type your own.</>
            )}
          </p>
        </div>
        {plan && (
          <div className="min-w-0">
            <table className="tool-split-table">
              <caption className="sr-only">
                When to pass each marker, for a {RACE_NAMES[next]} in{" "}
                {formatClock(plan.targetTimeS)}
              </caption>
              <thead>
                <tr>
                  <th scope="col">At</th>
                  <th scope="col">Pace</th>
                  <th scope="col">Clock</th>
                </tr>
              </thead>
              <tbody>
                {plan.splits.map((split) => (
                  <tr key={split.label}>
                    <th scope="row">{split.label}</th>
                    <td>
                      <span
                        className="tool-split-bar"
                        style={
                          {
                            // Two paces 2% apart would look like one, so
                            // the bars show six times the difference; the
                            // pace is written on each.
                            "--share": (
                              1 -
                              (1 - split.segmentPaceS / slowest) * 6
                            ).toFixed(3),
                          } as CSSProperties
                        }
                      >
                        {pace(split.segmentPaceS, unit)} {paceUnitLabel(unit)}
                      </span>
                    </td>
                    <td>{formatClock(split.cumulativeS)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {plan.fueling && (
              <p className="tool-note mt-5">
                <b>
                  {plan.fueling.checkpoints.length === 1
                    ? "One gel"
                    : `${String(plan.fueling.checkpoints.length)} gels`}
                  , with water:
                </b>{" "}
                {plan.fueling.checkpoints
                  .map(
                    ({ elapsedS, approxDistanceLabel }) =>
                      `${formatDuration(elapsedS)} (${approxDistanceLabel.replace("~", "about ")})`
                  )
                  .join(", ")}
                .
              </p>
            )}
          </div>
        )}
      </div>
    </ToolCard>
  );
}

/** Below the pace calculator: the splits for a race ahead, and the sums. */
export default function PaceBelow() {
  return (
    <>
      <section
        className="dark site-dark site-section mt-16 md:mt-24"
        aria-labelledby="splits"
      >
        <div className="site-container">
          <div className="tool-opening-words mb-8 md:mb-10">
            <h2 id="splits" className="site-h2 max-w-[11em]">
              Splits for the next one
            </h2>
            <p className="site-lede mt-4 max-w-[34em] text-muted-foreground lg:mt-0">
              When to pass each marker, at one pace or with a faster finish. A
              race past 1 h 15 min has its gels too.
            </p>
          </div>
          <Splits />
        </div>
      </section>
      <TheSum
        title="How the paces are worked out"
        steps={[
          {
            name: "Fitness from one time",
            what: "Your distance and time become one fitness score, VDOT, from Jack Daniels and Jimmy Gilbert’s running formula.",
          },
          {
            name: "Training paces",
            what: "Each kind of run is a share of that score: easy at 62 to 72%, marathon at 81 to 85%, tempo at 86 to 88%, intervals at 97 to 100%.",
          },
          {
            name: "Other distances",
            what: "Pete Riegel’s formula: your time, times the ratio of the two distances to the power of 1.06.",
          },
          {
            name: "What it can’t know",
            what: "Your training. A prediction from a 5K or a 10K assumes you’ve done the long runs, so the marathon is its weakest guess, and it comes with a range. Hills, heat and a bad night aren’t in it either.",
          },
        ]}
      >
        <TwoTone lead="In the app, these paces go into your plan.">
          Each run says what to run it at, and after a faster race or time trial
          Tropos offers you new ones.
        </TwoTone>
      </TheSum>
      <OtherTools here="toolPace" />
      <GetTheApp
        title="Put them in a plan"
        line="Pick a race and a date, and Tropos builds the weeks back from it. The 5K and 10K plans are free to race day."
        next={{ to: "/race-plans", label: "See the race plans" }}
        badge
      />
    </>
  );
}

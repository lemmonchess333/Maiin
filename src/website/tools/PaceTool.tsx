import "./PaceTool.css";
import type { CSSProperties } from "react";
import {
  distanceUnitLabel,
  distanceIn,
  paceIn,
  paceUnitLabel,
  type DistanceUnit,
} from "@/lib/distanceUnits";
import { parseRaceTimeToSeconds, type PaceBand } from "@/lib/runPaces";
import { STRATEGY_META, type PacingStrategy } from "@/lib/raceStrategy";
import { formatClock, formatDuration } from "@/utils/formatters";
import Segmented from "@/website/parts/Segmented";
import { BigNumber } from "@/website/tools/NumberField";
import ToolCard from "@/website/tools/ToolCard";
import {
  PACE_ADDRESS,
  RACES,
  TIME_PROBLEMS,
  paceAnswer,
  presetFor,
  splitsFor,
  stepWords,
  steppedTime,
  type PaceAnswer,
  type PaceInputs,
} from "@/website/tools/pace";
import { asTyped } from "@/website/tools/numbers";
import { useToolState } from "@/website/tools/useToolState";

const RUNS = [
  { key: "easy", name: "Easy", about: "Slow enough to talk." },
  { key: "marathon", name: "Marathon", about: "Steady, held for hours." },
  { key: "tempo", name: "Tempo", about: "Comfortably hard." },
  { key: "interval", name: "Intervals", about: "Hard, then a rest." },
] as const;

const UNITS = [
  { value: "km", label: "km" },
  { value: "mi", label: "miles" },
] as const;
const PACINGS = (["even", "negative"] as const).map((value) => ({
  value,
  label: STRATEGY_META[value].label,
}));
const RACE_NAMES = {
  "5k": "5K",
  "10k": "10K",
  half: "half marathon",
  marathon: "marathon",
} as const;

/** "5:30", for a pace held in seconds a kilometre. */
const pace = (sPerKm: number, unit: DistanceUnit) =>
  formatClock(paceIn(sPerKm, unit));

/** From an easy run after a slow race to a repeat after a fast one, wider
 *  for anyone past either end. */
function scaleFor({ easy, interval }: PaceAnswer) {
  const slow = Math.max(540, easy[1] + 20);
  const fast = Math.min(210, interval[0] - 10);
  return (sPerKm: number) =>
    Number((((slow - sPerKm) / (slow - fast)) * 100).toFixed(2));
}

/** Each training pace as a band on one line, slow to fast, to scale. */
function Ladder({ paces, unit }: { paces: PaceAnswer; unit: DistanceUnit }) {
  const at = scaleFor(paces);
  // A mark each whole minute, in the unit on screen.
  const perKm = paceIn(60, unit) / 60;
  const marks = Array.from({ length: 18 }, (_, i) => (i + 4) * 60)
    .map((s) => ({ label: formatClock(s), x: at(s / perKm) }))
    .filter(({ x }) => x > 4 && x < 96)
    .filter((_, i, all) => all.length < 9 || i % 2 === 0);
  const place = (band: PaceBand) =>
    ({
      left: `${String(at(band[1]))}%`,
      width: `${(at(band[0]) - at(band[1])).toFixed(2)}%`,
    }) as CSSProperties;
  return (
    <div className="tool-ladder">
      <p className="tool-ladder-axis" aria-hidden="true">
        <span>
          {marks.map(({ label, x }) => (
            <i key={label} style={{ left: `${String(x)}%` }}>
              {label}
            </i>
          ))}
        </span>
      </p>
      <dl>
        {RUNS.map(({ key, name, about }) => (
          <div key={key} data-run={key}>
            <dt>
              <b>{name}</b> <span>{about}</span>
            </dt>
            <dd className="tool-ladder-line" aria-hidden="true">
              {marks.map(({ label, x }) => (
                <i key={label} style={{ left: `${String(x)}%` }} />
              ))}
              <u style={place(paces[key])} />
            </dd>
            <dd className="tool-ladder-pace">
              {pace(paces[key][0], unit)} to {pace(paces[key][1], unit)}{" "}
              <small>{paceUnitLabel(unit)}</small>
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** What the same fitness predicts at the distances not typed in. */
function OtherRaces({
  paces,
  state,
}: {
  paces: PaceAnswer;
  state: PaceInputs;
}) {
  const { marathonSlowS } = paces;
  return (
    <div className="tool-races">
      <h2>What that predicts</h2>
      <dl>
        {RACES.filter(({ value }) => value !== state.race).map(
          ({ value, label, km }) => (
            <div key={value}>
              <dt>{label}</dt>
              <dd>
                <b>{formatClock(paces.times[value])}</b>
                <span>
                  {value === "marathon" && marathonSlowS !== null
                    ? `to ${formatClock(marathonSlowS)}`
                    : `${pace(paces.times[value] / km, state.unit)} ${paceUnitLabel(state.unit)}`}
                </span>
              </dd>
            </div>
          )
        )}
      </dl>
    </div>
  );
}

/** The race day: a finish time, when to pass each marker and where the
 *  gels go. */
function Splits({
  state,
  change,
  paces,
}: {
  state: PaceInputs;
  change: (part: Partial<PaceInputs>) => void;
  paces: PaceAnswer | null;
}) {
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

/** One race time, the paces it sets, the races it predicts and the splits
 *  for the next one. */
export default function PaceTool() {
  const [state, change] = useToolState(PACE_ADDRESS);
  const { race, time, unit } = state;
  const answer = paceAnswer(race, time);
  const paces = "error" in answer ? null : answer;
  const km = presetFor(race).km;
  return (
    <>
      <div className="site-container">
        <ToolCard label="Pace calculator" className="site-card">
          <div className="tool-pace-top">
            <Segmented
              label="The race you ran"
              options={RACES}
              value={race}
              onChange={(value) =>
                change({
                  race: value,
                  // The same fitness at the new distance, not the old time.
                  time: paces
                    ? formatClock(paces.times[value])
                    : formatClock(presetFor(value).defaultTimeS),
                })
              }
            />
            <Segmented
              label="Paces in"
              options={UNITS}
              value={unit}
              onChange={(value) => change({ unit: value })}
            />
          </div>
          <div className="tool-pace-middle">
            <div>
              <BigNumber
                className="tool-pace-time"
                label={`Your ${race === "half" ? "half marathon" : RACE_NAMES[race]} time`}
                value={time}
                onChange={(text) => change({ time: text })}
                onStep={(direction) =>
                  change({ time: steppedTime(race, time, direction) })
                }
                stepWords={[
                  `${stepWords(race)} faster`,
                  `${stepWords(race)} slower`,
                ]}
                problem={
                  "error" in answer ? TIME_PROBLEMS[answer.error] : undefined
                }
              />
              {paces && (
                <p className="tool-note mt-3">
                  {asTyped(distanceIn(km * 1000, unit), 1)}{" "}
                  {distanceUnitLabel(unit)} at{" "}
                  <b>
                    {pace(paces.times[race] / km, unit)} {paceUnitLabel(unit)}
                  </b>
                </p>
              )}
            </div>
            {paces && <OtherRaces paces={paces} state={state} />}
          </div>
          {paces && <Ladder paces={paces} unit={unit} />}
        </ToolCard>
      </div>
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
          <Splits state={state} change={change} paces={paces} />
        </div>
      </section>
    </>
  );
}

import "./PaceTool.css";
import type { CSSProperties } from "react";
import {
  distanceUnitLabel,
  distanceIn,
  paceIn,
  paceUnitLabel,
  type DistanceUnit,
} from "@/lib/distanceUnits";
import type { PaceBand } from "@/lib/runPaces";
import { formatClock } from "@/utils/formatters";
import Segmented from "@/website/parts/Segmented";
import { BigNumber } from "@/website/tools/NumberField";
import ToolCard from "@/website/tools/ToolCard";
import {
  PACE_ADDRESS,
  RACES,
  RACE_NAMES,
  TIME_PROBLEMS,
  pace,
  paceAnswer,
  presetFor,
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

/** One race time, the paces it sets and the races it predicts. */
export default function PaceTool() {
  const [state, change] = useToolState(PACE_ADDRESS);
  const { race, time, unit } = state;
  const answer = paceAnswer(race, time);
  const paces = "error" in answer ? null : answer;
  const km = presetFor(race).km;
  return (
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
  );
}

import "./RaceDayLine.css";
import type { CSSProperties, ReactNode } from "react";
import { formatClock, formatDuration } from "@/utils/formatters";
import type { SiteRaceDay } from "@/website/data/types";

const place = (km: number, day: SiteRaceDay) =>
  ({ "--at": (km / day.distanceKm).toFixed(4) }) as CSSProperties;

/** The time the app predicts, as large as the day is. */
export function PredictedFinish({
  race,
  seconds,
  children,
}: {
  race: string;
  seconds: number;
  children?: ReactNode;
}) {
  return (
    <div className="race-day-finish">
      <p>
        <span>{race}, predicted</span>
        <b>{formatClock(seconds)}</b>
      </p>
      {children && <p className="site-lede">{children}</p>}
    </div>
  );
}

/** What the app plans for a race: the finish it predicts, when to pass each
 *  marker and where to take a gel, on a line drawn to scale. A marathon has
 *  more of both than a phone's width can hold, so there (`data-long`) they
 *  are two lists under the line. */
export default function RaceDayLine({
  day,
  race,
}: {
  day: SiteRaceDay;
  /** "Half marathon" */
  race: string;
}) {
  const even = day.pacing === "even";
  const markers = day.splits.slice(0, -1);
  const pace = formatClock(day.splits[0].paceS);
  return (
    <div className="race-day" data-long={markers.length > 5 ? "" : undefined}>
      <PredictedFinish race={race} seconds={day.targetS}>
        {even ? (
          <>An even {pace} /km from the start to the finish.</>
        ) : (
          <>
            A faster finish: <b>{formatClock(day.firstHalfS)}</b> out,{" "}
            <b>{formatClock(day.secondHalfS)}</b> back.
          </>
        )}
      </PredictedFinish>
      <div className="race-day-line">
        <ol aria-label="When to pass each marker">
          {markers.map((split) => (
            <li
              key={split.km}
              style={place(split.km, day)}
              data-last={split.km > day.distanceKm * 0.9 ? "" : undefined}
            >
              <span>{split.label}</span>
              <b>{formatClock(split.atS)}</b>
            </li>
          ))}
          <li className="sr-only">Finish {formatClock(day.targetS)}</li>
        </ol>
        <div className="race-day-road" aria-hidden="true">
          <i />
          {markers.map((split) => (
            <u key={split.km} style={place(split.km, day)} />
          ))}
          <em />
        </div>
        {day.gels.length > 0 && (
          <ol aria-label="When to take a gel" className="race-day-gels">
            {day.gels.map((gel, i) => (
              <li key={gel.km} style={place(gel.km, day)}>
                <b>Gel {i + 1}</b>
                <span>{formatDuration(gel.atS)}</span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}

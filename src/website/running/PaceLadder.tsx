import "./PaceLadder.css";
import { useId, type CSSProperties } from "react";
import { formatClock } from "@/utils/formatters";
import type { Pace, SitePaces } from "@/website/data/types";

const RUNS = [
  {
    key: "easy",
    name: "Easy",
    about: "Slow enough to talk. Most of the week.",
  },
  { key: "marathon", name: "Marathon", about: "Steady, and held for hours." },
  { key: "tempo", name: "Tempo", about: "Comfortably hard." },
  {
    key: "interval",
    name: "Intervals",
    about: "Hard, with a rest after each.",
  },
] as const;

/** One line for every pace on the site, in seconds a kilometre, slow to
 *  fast: from an easy run after an 80-minute 10K to a repeat after a
 *  35-minute one. */
const SLOW = 640;
const FAST = 180;
const MARKS = [600, 540, 480, 420, 360, 300, 240];
const at = (pace: number) =>
  `${(((SLOW - pace) / (SLOW - FAST)) * 100).toFixed(2)}%`;
const wide = ([fast, slow]: Pace) =>
  `${(((slow - fast) / (SLOW - FAST)) * 100).toFixed(2)}%`;

/** The four training paces as bands on one line, drawn to scale. */
export default function PaceLadder({ paces }: { paces: SitePaces }) {
  const id = useId();
  return (
    <div className="pace-ladder">
      <div className="pace-axis" aria-hidden="true">
        <span />
        <p>
          {MARKS.map((mark) => (
            <i key={mark} style={{ left: at(mark) }}>
              {formatClock(mark)}
            </i>
          ))}
        </p>
        <span>/km</span>
      </div>
      <dl>
        {RUNS.map(({ key, name, about }) => {
          const band = paces[key];
          return (
            <div key={key} data-run={key}>
              <dt id={`${id}-${key}`}>
                <b>{name}</b>
                <span>{about}</span>
              </dt>
              <dd className="pace-track" aria-hidden="true">
                {MARKS.map((mark) => (
                  <i key={mark} style={{ left: at(mark) }} />
                ))}
                <u
                  style={
                    { left: at(band[1]), width: wide(band) } as CSSProperties
                  }
                />
              </dd>
              <dd className="pace-figures">
                {formatClock(band[0])} to {formatClock(band[1])}{" "}
                <small>/km</small>
              </dd>
            </div>
          );
        })}
      </dl>
    </div>
  );
}

/** What the same time predicts for the other distances. */
export function Predictions({
  paces,
  title,
}: {
  paces: SitePaces;
  title: string;
}) {
  return (
    <div className="pace-predicts">
      <p>{title}</p>
      <dl>
        {(
          [
            ["5k", "5K"],
            ["half", "Half"],
            ["marathon", "Marathon"],
          ] as const
        ).map(([key, name]) => (
          <div key={key}>
            <dt>{name}</dt>
            <dd>{formatClock(paces.predicted[key])}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

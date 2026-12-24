import { useId, useState, type CSSProperties } from "react";
import { formatClock } from "@/utils/formatters";
import streets1920 from "@/website/social/art/stretch-streets-1920.webp";
import streets960 from "@/website/social/art/stretch-streets-960.webp";
import {
  boardFor,
  lengthLabel,
  MIN_METRES,
  ROUTE,
  ROUTE_BOX,
  ROUTE_METRES,
  TOO_SHORT,
} from "@/website/social/stretch";

const STEP = 50;

/**
 * A segment, made the way the app makes one: a run on its map, a start and
 * an end to slide along it, and the times of the people you follow who
 * have run it since.
 */
export default function RaceAStretch() {
  const id = useId();
  const [from, setFrom] = useState(1900);
  const [to, setTo] = useState(3200);
  const metres = to - from;
  const board = metres >= MIN_METRES ? boardFor(from, to) : null;
  const along = (m: number) => ({
    offsetPath: `path("${ROUTE}")`,
    offsetDistance: `${((m / ROUTE_METRES) * 100).toFixed(2)}%`,
  });
  return (
    <section
      id="segments"
      aria-labelledby="segments-title"
      className="dark site-dark stretch"
    >
      <div className="site-container social-head">
        <h2 id="segments-title" className="site-h2">
          Race a stretch of road
        </h2>
        <p className="site-lede text-muted-foreground">
          Cut a segment from a run you’ve saved. Every run along it after that
          is timed, and its board is the people you follow. There is no board of
          everyone.
        </p>
      </div>

      <div className="stretch-map" aria-hidden="true">
        <img
          src={streets960}
          srcSet={`${streets960} 960w, ${streets1920} 1920w`}
          sizes="100vw"
          alt=""
          loading="lazy"
          decoding="async"
        />
        <svg
          viewBox={`0 0 ${String(ROUTE_BOX.width)} ${String(ROUTE_BOX.height)}`}
          preserveAspectRatio="xMidYMid slice"
        >
          <path className="stretch-run" d={ROUTE} />
          <path
            className="stretch-cut"
            d={ROUTE}
            pathLength={ROUTE_METRES}
            strokeDasharray={`0 ${String(from)} ${String(metres)} ${String(ROUTE_METRES)}`}
          />
          <circle className="stretch-end" r="30" style={along(from)} />
          <circle className="stretch-end" r="30" style={along(to)} />
        </svg>
      </div>

      <div className="site-container stretch-foot">
        <div>
          <p className="site-figure" aria-hidden="true">
            {lengthLabel(metres)}
          </p>
          <p className="stretch-says" role="status">
            <span className="sr-only">{lengthLabel(metres)}. </span>
            {board ? "Drag the ends along the run." : TOO_SHORT}
          </p>
          <div
            className="stretch-ends"
            style={
              {
                "--from": `${String(from / 100)}%`,
                "--to": `${String(to / 100)}%`,
              } as CSSProperties
            }
          >
            {(
              [
                ["Start", from, (v: number) => setFrom(Math.min(v, to - STEP))],
                ["End", to, (v: number) => setTo(Math.max(v, from + STEP))],
              ] as const
            ).map(([label, value, set]) => (
              <div key={label}>
                <input
                  id={id + label}
                  type="range"
                  min={0}
                  max={ROUTE_METRES}
                  step={STEP}
                  value={value}
                  aria-valuetext={`${(value / 1000).toFixed(2)} km into the run`}
                  onChange={(e) => set(Number(e.target.value))}
                />
                <label htmlFor={id + label}>
                  <b>{label}</b> {(value / 1000).toFixed(2)} km in
                </label>
              </div>
            ))}
          </div>
        </div>
        <div className="site-card stretch-board">
          <h3 className="text-xl font-bold">People you follow</h3>
          {board ? (
            <ol>
              {board.map((row, i) => (
                <li key={row.name} data-you={row.name === "You" || undefined}>
                  <span>{i + 1}</span>
                  <b>{row.name}</b>
                  <span>{formatClock(Math.round(row.paceS))} /km</span>
                  <b>{formatClock(Math.round(row.seconds))}</b>
                </li>
              ))}
            </ol>
          ) : (
            <p className="mt-4 text-muted-foreground">No times yet.</p>
          )}
          <p className="site-small mt-4 text-muted-foreground">
            Example names and times. Someone is on your board only if they’ve
            shared the run with their followers.
          </p>
        </div>
      </div>
      <div className="site-container">
        {" "}
        <p className="site-small mt-6 text-muted-foreground">
          Map{" "}
          <a
            href="https://openfreemap.org"
            className="underline underline-offset-4"
          >
            OpenFreeMap
          </a>{" "}
          © OpenMapTiles, data from{" "}
          <a
            href="https://www.openstreetmap.org/copyright"
            className="underline underline-offset-4"
          >
            OpenStreetMap
          </a>
          .
        </p>
      </div>
    </section>
  );
}

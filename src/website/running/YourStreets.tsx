import { useId, useState } from "react";
import streets600 from "@/website/running/art/home-streets-600.webp";
import streets1200 from "@/website/running/art/home-streets-1200.webp";
import { DOORSTEP } from "@/website/running/art/routes";

/** Made-up people on a made-up stretch: the page says so under them. */
const BOARD = [
  { name: "Priya N", time: "5:41" },
  { name: "You", time: "5:46", you: true },
  { name: "Tom S", time: "5:58" },
  { name: "Aisha K", time: "6:12" },
  { name: "Dan W", time: "6:20" },
];

/** A stretch you know, raced with people you know. */
function Segment() {
  return (
    <div className="site-card streets-card segment-board">
      <p>
        <b>Canal bridge to the lock</b>
        <span>1.2 km</span>
      </p>
      <ol>
        {BOARD.map((row, i) => (
          <li key={row.name} data-you={row.you ? "" : undefined}>
            <span>{i + 1}</span>
            <b>{row.name}</b>
            <span>{row.time}</span>
          </li>
        ))}
      </ol>
      <p className="site-small text-muted-foreground">
        Example names, and an example stretch.
      </p>
    </div>
  );
}

/** A shared run as other people see it: the first and the last 200 m are
 *  left out, unless the switch is off, as it is in the app's settings. */
function HiddenEnds() {
  const [hidden, setHidden] = useState(true);
  const label = useId();
  return (
    <div className="site-card streets-card">
      <div
        className="doorstep"
        data-hidden={hidden ? "" : undefined}
        role="img"
        aria-label={
          hidden
            ? "A shared run on a street map. Its line stops short of where it began and where it ended."
            : "A shared run on a street map, drawn from where it began to where it ended."
        }
      >
        <img
          src={streets600}
          srcSet={`${streets600} 600w, ${streets1200} 1200w`}
          sizes="(min-width: 1024px) 612px, 100vw"
          alt=""
          width={1200}
          height={760}
          loading="lazy"
          decoding="async"
        />
        <svg viewBox={DOORSTEP.viewBox} aria-hidden="true">
          {DOORSTEP.shared.map((d) => (
            <path key={d} d={d} />
          ))}
          <g className="doorstep-ends">
            {DOORSTEP.ends.map((d) => (
              <path key={d} d={d} />
            ))}
            <circle cx={DOORSTEP.start[0]} cy={DOORSTEP.start[1]} r="13" />
            <circle cx={DOORSTEP.finish[0]} cy={DOORSTEP.finish[1]} r="13" />
          </g>
        </svg>
      </div>
      <label className="doorstep-switch">
        <span id={label}>
          <b>Hide the start and end</b>
          <span>
            {hidden
              ? "Other people see this much of it."
              : "Other people see all of it."}
          </span>
        </span>
        <input
          type="checkbox"
          role="switch"
          aria-labelledby={label}
          checked={hidden}
          onChange={(event) => setHidden(event.target.checked)}
        />
      </label>
      <p className="site-small text-muted-foreground">
        Example run. Map{" "}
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
  );
}

export default function YourStreets() {
  return (
    <section className="site-section">
      <div className="site-container streets">
        <div>
          <h2 className="site-h2">Your streets, your segments</h2>
          <p className="site-lede text-muted-foreground">
            Mark a stretch you run often. Each time you cover it, your time goes
            up against the people you follow.
          </p>
          <Segment />
        </div>
        <div>
          <h2 className="site-h2">Leave your street out of it</h2>
          <p className="site-lede text-muted-foreground">
            The app hides the first and last 200&nbsp;m of every run you share,
            unless you turn that off. Or keep a run to yourself.
          </p>
          <HiddenEnds />
        </div>
      </div>
    </section>
  );
}

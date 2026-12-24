import type { CSSProperties } from "react";
import { MUSCLES, MUSCLE_READING } from "@/website/data/muscles";
import muscles from "@/website/home/art/muscles.svg?no-inline";
import { listed } from "@/website/home/facts";

/** The big ones, top of the body to the bottom. */
const SHOWN = ["Chest", "Lats", "Triceps", "Quads", "Hamstrings", "Glutes"];
const ROWS = SHOWN.map((id) => MUSCLES.find((muscle) => muscle.id === id)!);
const AXIS = Math.max(...ROWS.map((muscle) => muscle.to));
const share = (sets: number) => `${((sets / AXIS) * 100).toFixed(1)}%`;

const named = (of: typeof MUSCLES) =>
  listed(of.map((muscle) => muscle.name.toLowerCase()));
const MAP_SAYS = `A front and a back view of the body. Dark purple for main work: ${named(MUSCLES.filter((m) => m.main > 0))}. Light purple for helping work: ${named(MUSCLES.filter((m) => m.main === 0 && m.helping > 0))}.`;

/** The week's two lifts on the body, and six muscles against their range. */
export default function MuscleWeek() {
  return (
    <section className="site-white site-section" aria-labelledby="muscle-title">
      <div className="site-container muscle-week">
        <div className="muscle-week-map">
          <img
            src={muscles}
            alt={MAP_SAYS}
            width={703}
            height={1006}
            loading="lazy"
            decoding="async"
          />
        </div>
        <div className="min-w-0">
          <h2 id="muscle-title" className="site-h2">
            See what each muscle has had this week
          </h2>
          <p className="site-lede mt-4 max-w-[32em] text-muted-foreground">
            Main work and helping work, set against that muscle’s own weekly
            range. This is a week of two lifts and three runs.
          </p>
          <ul className="muscle-key" aria-label="Key">
            <li data-part="main">Main work</li>
            <li data-part="helping">Helping work</li>
            <li data-part="range">Weekly range</li>
          </ul>
          <ul className="muscle-rows">
            {ROWS.map((muscle) => (
              <li key={muscle.id}>
                <b>{muscle.name}</b>
                <span>
                  {muscle.sets} sets{" "}
                  <span className="text-muted-foreground">
                    of {muscle.from} to {muscle.to}
                  </span>
                </span>
                <span
                  className="muscle-sets"
                  aria-hidden="true"
                  style={
                    {
                      "--from": share(muscle.from),
                      "--span": share(muscle.to - muscle.from),
                    } as CSSProperties
                  }
                >
                  {muscle.main > 0 && (
                    <i style={{ width: share(muscle.main) }} />
                  )}
                  {muscle.helping > 0 && (
                    <u style={{ width: share(muscle.helping) }} />
                  )}
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-6 text-muted-foreground">
            The app’s own reading of it: {MUSCLE_READING}
          </p>
        </div>
      </div>
    </section>
  );
}

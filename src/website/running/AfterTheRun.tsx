import type { CSSProperties } from "react";
import { formatClock } from "@/utils/formatters";
import { shows } from "@/website/claims";
import { flight } from "@/website/home/flight";
import MeasuredRun from "@/website/parts/MeasuredRun";
import RouteFlight from "@/website/parts/RouteFlight";
import { flightSplits } from "@/website/running/flightSplits";

const SPLITS = flight ? flightSplits(flight.points) : [];
const FASTEST = Math.min(...SPLITS.map((split) => split.paceS));

/** The flown run's own splits, drawn as `MeasuredRun` draws its. */
function Splits() {
  return (
    <div className="after-splits">
      <h3 className="site-h3">Every kilometre of it</h3>
      <ol className="run-splits" aria-label="Pace, kilometre by kilometre">
        {SPLITS.map((split) => (
          <li key={split.km}>
            <span className="text-muted-foreground">
              <span className="sr-only">Kilometre </span>
              {split.km}
            </span>
            <i
              aria-hidden="true"
              style={
                {
                  "--speed": (FASTEST / split.paceS).toFixed(3),
                  "--shade": split.shade,
                } as CSSProperties
              }
            />
            <span className="text-right font-semibold">
              {formatClock(split.paceS)}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** What a finished run becomes: a flight in the upright film the app saves,
 *  once that is proven on a phone (`claims.ts`); until then, its map, its
 *  splits and its climb. The page loads this part late, so the film is not
 *  loaded later still: a second wait inside it puts the film's HTML at the
 *  end of the page, for a script the site's policy refuses to move. */
export default function AfterTheRun() {
  const film = shows("flight") ? flight : null;
  if (!film)
    return (
      <section
        id="flight"
        aria-labelledby="flight-title"
        className="dark site-dark site-section"
      >
        <div className="site-container">
          <div className="grid gap-x-12 gap-y-4 lg:grid-cols-2 lg:items-end">
            <h2 id="flight-title" className="site-h2">
              Every run, measured
            </h2>
            <p className="site-lede max-w-[31em] text-muted-foreground">
              Pace, splits, climb and a map coloured by how fast you went. It’s
              all there when you stop, and it’s free.
            </p>
          </div>
          <MeasuredRun className="mt-9 md:mt-14" />
        </div>
      </section>
    );
  return (
    <section
      id="flight"
      aria-labelledby="flight-title"
      className="dark site-dark site-section"
    >
      <div className="site-container after-flight">
        <div className="after-words">
          <h2 id="flight-title" className="site-h2">
            Fly over it when you finish
          </h2>
          <p className="site-lede mt-5 max-w-[28em] text-muted-foreground">
            Any run you record outdoors can be flown over its own streets and
            hills, in the light of the hour you ran it, free. It slows for your
            fastest kilometre, and you can share it as an upright video.
          </p>
        </div>
        <RouteFlight
          {...film}
          film={{ wide: film.film.tall, tall: film.film.tall }}
          poster={{ wide: film.poster.tall, tall: film.poster.tall }}
          className="after-film"
        />
        <Splits />
      </div>
    </section>
  );
}

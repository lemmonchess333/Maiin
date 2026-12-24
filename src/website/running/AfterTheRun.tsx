import { Suspense } from "react";
import { lazyRetry } from "@/lib/lazyRetry";
import { shows } from "@/website/claims";
import { flight } from "@/website/home/flight";
import MeasuredRun from "@/website/parts/MeasuredRun";

const RouteFlight = lazyRetry(() => import("@/website/parts/RouteFlight"));

/** What a finished run becomes: a flight in the upright film the app saves,
 *  once that is proven on a phone (`claims.ts`); until then, its map, its
 *  splits and its climb. */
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
        <div>
          <h2 id="flight-title" className="site-h2">
            Fly over it when you finish
          </h2>
          <p className="site-lede mt-5 max-w-[28em] text-muted-foreground">
            Every run you record outdoors has a flight, free. Save it as an
            upright video and send it to someone.
          </p>
        </div>
        <Suspense>
          <RouteFlight
            {...film}
            film={{ wide: film.film.tall, tall: film.film.tall }}
            poster={{ wide: film.poster.tall, tall: film.poster.tall }}
            className="after-film"
          />
        </Suspense>
      </div>
    </section>
  );
}

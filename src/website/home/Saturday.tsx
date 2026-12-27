import { Suspense, type ReactNode } from "react";
import { lazyRetry } from "@/lib/lazyRetry";
import { formatClock } from "@/utils/formatters";
import { shows } from "@/website/claims";
import DayChapter, { DayName } from "@/website/home/DayChapter";
import route from "@/website/home/art/route.svg?no-inline";
import streets800 from "@/website/home/art/streets-800.webp";
import streets1600 from "@/website/home/art/streets-1600.webp";
import { EXAMPLE_RUN as RUN } from "@/website/home/exampleRun";
import { EXAMPLE, capital, inWords, sessionOn } from "@/website/home/facts";
import { flight } from "@/website/home/flight";

const RouteFlight = lazyRetry(() => import("@/website/parts/RouteFlight"));

/** The finished run across the whole page: the streets, the route on them
 *  once, and what it came to. Its splits are on /running (`MeasuredRun`). */
function OnTheMap({ name }: { name: ReactNode }) {
  return (
    <DayChapter day="sat" word="Saturday" className="dark site-dark saturday">
      <div className="site-container saturday-name">{name}</div>
      <div
        className="saturday-map"
        role="img"
        aria-label={`A map of central London. A coral line goes along the south bank, over Waterloo Bridge, through the City and back over Tower Bridge, ${String(RUN.km)} km in all.`}
      >
        <img
          src={streets800}
          srcSet={`${streets800} 800w, ${streets1600} 1600w`}
          sizes="118vw"
          alt=""
          width={1600}
          height={900}
          loading="lazy"
          decoding="async"
        />
        <img src={route} alt="" loading="lazy" decoding="async" />
      </div>
      <div className="site-container saturday-foot">
        <div>
          <h3 className="site-h3">The run, on the streets you ran</h3>
          <p className="site-lede mt-3 text-muted-foreground">
            When you stop, your route is drawn on the real map and shaded by how
            fast each stretch went.
          </p>
        </div>
        <dl>
          {[
            { what: "Distance", figure: RUN.km.toFixed(2), unit: "km" },
            { what: "Time", figure: formatClock(RUN.seconds) },
            { what: "Climb", figure: String(RUN.climbM), unit: "m" },
          ].map(({ what, figure, unit }) => (
            <div key={what}>
              <dt>{what}</dt>
              <dd className="site-figure">
                {figure}
                {unit && <small> {unit}</small>}
              </dd>
            </div>
          ))}
        </dl>
        <p className="site-small text-muted-foreground">
          Example run. Map: OpenFreeMap © OpenMapTiles, data from OpenStreetMap.
        </p>
      </div>
    </DayChapter>
  );
}

/** Saturday: the long run, and what the app makes of it afterwards. The
 *  flight stands here once it is proven on a phone and its film is in
 *  (`home/flight.ts`); until then, the finished run. */
export default function Saturday() {
  const session = sessionOn("sat");
  const film = shows("flight") ? flight : null;
  const name = (
    <DayName word="Saturday" tone="white">
      <b>{session.name}</b> {session.minutes} min
    </DayName>
  );
  if (!film) return <OnTheMap name={name} />;
  return (
    <DayChapter day="sat" word="Saturday" className="dark site-dark pb-0!">
      <Suspense>
        <RouteFlight
          {...film}
          captions={[
            {
              km: 0,
              line: `${capital(inWords(session.km ?? 0))} kilometres at an easy pace.`,
            },
            ...(shows("ghost")
              ? [
                  {
                    km: 4,
                    line: "Run it again and your last run goes with you as a ghost.",
                  },
                ]
              : []),
            {
              km: 8,
              line: `${capital(inWords(EXAMPLE.weeksToRace))} weeks to the start line.`,
            },
          ]}
        >
          <div className="site-container saturday-over">
            {name}
            <div className="saturday-words">
              <h3 className="site-h3">Watch your run back in 3D</h3>
              <p className="site-lede">
                Any run you record outdoors can be flown over the real map
                afterwards, free, in the light of the hour you ran it. Share it
                as a video, or drag along the route to any part of it.
              </p>
            </div>
          </div>
        </RouteFlight>
      </Suspense>
    </DayChapter>
  );
}

import { Suspense } from "react";
import { lazyRetry } from "@/lib/lazyRetry";
import { shows } from "@/website/claims";
import DayChapter, { DayName } from "@/website/home/DayChapter";
import { EXAMPLE, capital, inWords, sessionOn } from "@/website/home/facts";
import MeasuredRun from "@/website/parts/MeasuredRun";
import { flight } from "@/website/home/flight";

const RouteFlight = lazyRetry(() => import("@/website/parts/RouteFlight"));

/** Saturday: the long run, and what the app makes of it afterwards. The
 *  flight stands here once it is proven on a phone and its film is in
 *  (`home/flight.ts`); until then, the finished run. */
export default function Saturday() {
  const session = sessionOn("sat");
  const film = shows("flight") ? flight : null;
  const words = (
    <div className="saturday-words">
      <h3 className="site-h3">
        {film ? "Watch your run back in 3D" : "Every run, measured"}
      </h3>
      <p className={film ? "site-lede" : "site-lede text-muted-foreground"}>
        {film
          ? "Every run you record outdoors can be flown over the real map afterwards, free. Save it as a video, or drag the line to go anywhere on the route."
          : "Pace, splits, climb and a map coloured by how fast you went."}
      </p>
    </div>
  );
  const name = (
    <DayName word="Saturday" tone="white">
      <b>{session.name}</b> {session.minutes} min
    </DayName>
  );
  if (!film)
    return (
      <DayChapter day="sat" word="Saturday" className="dark site-dark">
        <div className="site-container">
          {name}
          {words}
          <MeasuredRun className="mt-8 md:mt-10" />
        </div>
      </DayChapter>
    );
  return (
    <DayChapter day="sat" word="Saturday" className="dark site-dark pb-0!">
      <Suspense>
        {" "}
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
            {words}
          </div>
        </RouteFlight>
      </Suspense>
    </DayChapter>
  );
}

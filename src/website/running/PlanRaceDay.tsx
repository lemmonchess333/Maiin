import { RACE_DAY } from "@/website/data/raceDay";
import type { PlanKey } from "@/website/data/types";
import RaceDayLine from "@/website/running/RaceDayLine";
import RacePhoto from "@/website/running/RacePhoto";

/** The end of a plan: the day it is for. */
export default function PlanRaceDay({
  race,
  name,
}: {
  race: PlanKey;
  name: string;
}) {
  return (
    <section
      id="race-day"
      aria-labelledby="race-day-title"
      className="dark site-dark race-chapter"
    >
      <RacePhoto race={race} />
      <div className="site-container race-chapter-words">
        <h2 id="race-day-title" className="site-h2">
          Race day
        </h2>
        <p className="site-lede mt-4 max-w-[31em] text-muted-foreground">
          The app plans the day as well: an even race or a faster finish,{" "}
          {race === "half" || race === "marathon"
            ? "the splits that get you there, and when to take a gel."
            : "and the splits that get you there."}
        </p>
        <div className="race-day mt-8 md:mt-12">
          <RaceDayLine day={RACE_DAY[race]} race={name} />
          <p className="site-small mt-6 text-muted-foreground">
            What the app predicts for this runner. It’s a prediction, not a
            promise.
          </p>
        </div>
      </div>
    </section>
  );
}

import { PACES, PACES_START } from "@/website/data/paces";
import { RACE_DAY } from "@/website/data/raceDay";
import type { PlanKey, SiteRaceDay } from "@/website/data/types";
import RaceDayLine, { PredictedFinish } from "@/website/running/RaceDayLine";
import RacePhoto from "@/website/running/RacePhoto";

/** Printed for the 10K and the half so far. A plan with none says what the
 *  app does, with the time it predicts, and draws no line. */
const DAYS: Partial<Record<PlanKey, SiteRaceDay>> = RACE_DAY;

/** The end of a plan: the day it is for. */
export default function PlanRaceDay({
  race,
  name,
}: {
  race: PlanKey;
  name: string;
}) {
  const day = DAYS[race];
  return (
    <section
      id="race-day"
      aria-labelledby="race-day-title"
      className="dark site-dark race-chapter"
    >
      <RacePhoto />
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
          {day ? (
            <RaceDayLine day={day} race={name} />
          ) : (
            <PredictedFinish
              race={name}
              seconds={PACES[PACES_START].predicted[race]}
            />
          )}
          <p className="site-small mt-6 text-muted-foreground">
            What the app predicts for this runner. It’s a prediction, not a
            promise.
          </p>
        </div>
      </div>
    </section>
  );
}

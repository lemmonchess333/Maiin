import { useState } from "react";
import { RACE_DAY } from "@/website/data/raceDay";
import Segmented from "@/website/parts/Segmented";
import RaceDayLine from "@/website/running/RaceDayLine";
import RacePhoto from "@/website/running/RacePhoto";

const RACES = [
  { value: "half", label: "Half" },
  { value: "10k", label: "10K" },
] as const;

/** The day itself: a pace for every kilometre and a gel in time. */
export default function RaceDay() {
  const [race, setRace] = useState<"half" | "10k" | null>(null);
  const shown = race ?? "half";
  return (
    <section
      id="race-day"
      aria-labelledby="race-day-title"
      className="dark site-dark race-chapter"
    >
      <RacePhoto />
      <div className="site-container race-chapter-words">
        <h2 id="race-day-title" className="site-h2">
          A plan for race day
        </h2>
        <p className="site-lede mt-4 max-w-[31em] text-muted-foreground">
          Your predicted time, the splits that get you there and when to take a
          gel. Choose an even race or a faster finish.
        </p>
        <Segmented
          label="The race"
          options={RACES}
          value={shown}
          onChange={setRace}
          className="mt-6 mb-8 md:mb-10"
        />
        <div key={shown} data-swapped={race ? "" : undefined}>
          <RaceDayLine
            day={RACE_DAY[shown]}
            race={shown === "half" ? "Half marathon" : "10K"}
          />
        </div>
        <p className="site-small mt-6 text-muted-foreground">
          What the app predicts for the runner above. It’s a prediction, not a
          promise.
        </p>
      </div>
    </section>
  );
}

import { useState } from "react";
import { RACES } from "@/website/data/races";
import Segmented from "@/website/parts/Segmented";
import TwoTone from "@/website/parts/TwoTone";
import { RACES_BY_DISTANCE, type SpaceDistance } from "@/website/social/races";

const DISTANCES: readonly {
  value: SpaceDistance;
  label: string;
  /** In a sentence: "35 marathons". */
  many: string;
}[] = [
  { value: "5k", label: "5K", many: "5Ks" },
  { value: "10k", label: "10K", many: "10Ks" },
  { value: "half", label: "Half", many: "half marathons" },
  { value: "marathon", label: "Marathon", many: "marathons" },
  { value: "ultra", label: "Ultra", many: "ultras" },
];

const EVERY = DISTANCES.flatMap(({ value }) =>
  RACES_BY_DISTANCE[value].map((name) => ({ name, distance: value }))
).sort((a, b) => a.name.localeCompare(b.name, "en"));

/** Every race that has a Space, with one distance picked out. */
export default function RaceSpaces() {
  const [distance, setDistance] = useState<SpaceDistance>("half");
  const picked = DISTANCES.find((d) => d.value === distance);
  return (
    <section
      id="spaces"
      aria-labelledby="spaces-title"
      className="site-white site-section"
    >
      <div className="site-container">
        <div className="social-head">
          <h2 id="spaces-title" className="site-h2">
            A Space for your race
          </h2>
          <p className="site-lede text-muted-foreground">
            {RACES.count} races in {RACES.countries} countries have a room of
            their own. Pick one as your goal and your plan is built back from
            its date.
          </p>
        </div>
        <div className="race-pick">
          <Segmented
            label="Distance"
            options={DISTANCES}
            value={distance}
            onChange={setDistance}
          />
          <p role="status" className="font-semibold">
            {RACES_BY_DISTANCE[distance].length} {picked?.many}
          </p>
        </div>
        <ul className="race-wall" data-distance={distance}>
          {EVERY.map((race) => (
            <li
              key={race.name}
              data-on={race.distance === distance || undefined}
            >
              {race.name}
            </li>
          ))}
        </ul>
        <TwoTone lead="Inside each one:" size="big" className="race-inside">
          posts and comments from people running it, the week its members have
          had, and how many on Tropos are training for it once there are enough
          to count.
        </TwoTone>
      </div>
    </section>
  );
}

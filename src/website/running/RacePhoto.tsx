import "./RaceChapter.css";
import type { PlanKey } from "@/website/data/types";
import SportPhoto from "@/website/parts/SportPhoto";
import type { SitePhotoName } from "@/website/photos";

/** Each plan's own picture of its day, and Running's. */
const PICTURE: Record<
  PlanKey | "running",
  { name: SitePhotoName; alt: string; focus: string }
> = {
  running: {
    name: "home-run-race-day",
    alt: "A runner at a metal fence at night, looking ahead, another behind.",
    focus: "50% 20%",
  },
  "5k": {
    name: "home-run-intervals",
    alt: "A woman in the starting blocks on a running track.",
    focus: "50% 30%",
  },
  "10k": {
    name: "home-run-night-crew",
    alt: "A man leaning forward at night, the city’s lights behind him.",
    focus: "50% 24%",
  },
  half: {
    name: "plan-half",
    alt: "Runners with numbers on, coming down a city street into the sun.",
    focus: "60% 50%",
  },
  marathon: {
    name: "plan-marathon",
    alt: "A crowd of runners crossing a city street.",
    focus: "60% 50%",
  },
};

/** The picture race day stands beside, on /running and on every plan. */
export default function RacePhoto({
  race = "running",
}: {
  race?: PlanKey | "running";
}) {
  return (
    <SportPhoto
      {...PICTURE[race]}
      sizes="(min-width: 1200px) 820px, 100vw"
      className="race-chapter-photo"
    />
  );
}

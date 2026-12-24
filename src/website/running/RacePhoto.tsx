import "./RaceChapter.css";
import SportPhoto from "@/website/parts/SportPhoto";

/** The picture race day stands beside, on /running and on every plan. */
export default function RacePhoto() {
  return (
    <SportPhoto
      name="home-run-race-day"
      alt="A runner at a metal fence at night, looking ahead, another behind."
      sizes="(min-width: 1200px) 820px, 100vw"
      focus="50% 20%"
      className="race-chapter-photo"
    />
  );
}

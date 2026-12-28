import { useState } from "react";
import { ArrowDown, ChevronLeft, ChevronRight } from "lucide-react";
import lift from "@/assets/plan/lift-get-stronger-cover.webp";
import liftPortrait from "@/assets/home/home-legs-front-squat.webp";
import run from "@/assets/home/home-run-intervals.webp";
import crew from "@/assets/plan/plan-10k-cover.webp";
import crewPortrait from "@/assets/home/home-run-street-crew.webp";

const PHOTOS = [
  { src: lift, portrait: liftPortrait, name: "Front squat" },
  { src: run, portrait: run, name: "Sprint start" },
  { src: crew, portrait: crewPortrait, name: "Group run" },
];

/** Keep the first frame in the prerendered page. The visitor sets the
 * pace, and each size fetches only its own crop of each photograph. */
export default function HeroPhotos({ still = false }: { still?: boolean }) {
  const [current, setCurrent] = useState(0);
  function step(delta: number) {
    setCurrent((index) => (index + delta + PHOTOS.length) % PHOTOS.length);
  }
  return (
    <>
      <div className="hero-photos" aria-hidden="true">
        {(still ? PHOTOS.slice(0, 1) : PHOTOS).map(
          ({ src, portrait }, index) => (
            <picture key={src} data-visible={current === index}>
              <source media="(max-width: 767px)" srcSet={portrait} />
              <img
                src={src}
                alt=""
                fetchPriority={index === 0 ? "high" : "low"}
              />
            </picture>
          )
        )}
      </div>
      {!still && (
        <div className="site-container hero-foot">
          <a href="#explore" className="hero-explore">
            <ArrowDown size={18} aria-hidden="true" />
            Explore the app
          </a>
          <div
            className="hero-controls"
            role="group"
            aria-label="Training photos"
          >
            <span role="status" className="sr-only">
              {PHOTOS[current].name}, {current + 1} of {PHOTOS.length}
            </span>
            <span className="hero-steps" aria-hidden="true">
              {PHOTOS.map(({ name }, index) => (
                <span key={name} data-current={current === index} />
              ))}
            </span>
            <button
              type="button"
              aria-label="Previous photo"
              onClick={() => step(-1)}
            >
              <ChevronLeft aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="Next photo"
              onClick={() => step(1)}
            >
              <ChevronRight aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </>
  );
}

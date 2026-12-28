import "./LiftFigure.css";
import { useEffect, useRef, useState } from "react";
import { clsx } from "clsx";
import { whenWanted } from "@/website/parts/later";
import stand from "@/website/home/art/squat-1.webp";
import lower from "@/website/home/art/squat-2.webp";
import low from "@/website/home/art/squat-3.webp";
import bottom from "@/website/home/art/squat-4.webp";

/** The rest of a repetition: 100 kB that only someone who sees it needs. */
const MOVING = [lower, low, bottom];
const SIZE = {
  width: 720,
  height: 1097,
  decoding: "async",
  draggable: false,
} as const;

/**
 * The app's drawn man under a bar, cut out of his form guide. He stands
 * until `rep` changes, then does one squat (`useSetLog` counts them).
 * Decoration beside words that say what the lift is. The pictures he moves
 * through are fetched as somebody comes near him, and never with Reduce
 * Motion. Nearness alone is not enough: on a tall screen he is near the
 * moment Home opens.
 */
export default function LiftFigure({
  rep = 0,
  className,
}: {
  rep?: number;
  className?: string;
}) {
  const figure = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (
      typeof IntersectionObserver === "undefined" ||
      !window.matchMedia("(prefers-reduced-motion: no-preference)").matches
    )
      return;
    return whenWanted(figure.current!, () => setNear(true));
  }, []);
  return (
    <div
      ref={figure}
      className={clsx("lift-figure", className)}
      data-rep={rep === 0 ? undefined : rep % 2 === 1 ? "odd" : "even"}
      aria-hidden="true"
    >
      <img src={stand} alt="" loading="lazy" {...SIZE} />
      {near &&
        MOVING.map((src) => <img key={src} src={src} alt="" {...SIZE} />)}
    </div>
  );
}

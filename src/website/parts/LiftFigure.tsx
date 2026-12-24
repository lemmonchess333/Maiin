import "./LiftFigure.css";
import { clsx } from "clsx";
import stand from "@/website/home/art/squat-1.webp";
import lower from "@/website/home/art/squat-2.webp";
import low from "@/website/home/art/squat-3.webp";
import bottom from "@/website/home/art/squat-4.webp";

const FRAMES = [stand, lower, low, bottom];

/**
 * The app's drawn man under a bar, cut out of his form guide. He stands
 * until `rep` changes, then does one squat (`useSetLog` counts them).
 * Decoration beside words that say what the lift is.
 */
export default function LiftFigure({
  rep = 0,
  className,
}: {
  rep?: number;
  className?: string;
}) {
  return (
    <div
      className={clsx("lift-figure", className)}
      data-rep={rep === 0 ? undefined : rep % 2 === 1 ? "odd" : "even"}
      aria-hidden="true"
    >
      {FRAMES.map((src) => (
        <img
          key={src}
          src={src}
          alt=""
          width={720}
          height={1138}
          loading="lazy"
          decoding="async"
          draggable={false}
        />
      ))}
    </div>
  );
}

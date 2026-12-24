import "./PlateBar.css";
import type { CSSProperties } from "react";
import { clsx } from "clsx";

/** How tall and how thick a plate is drawn, by its share of the largest
 *  in its set: a gym's plates from 10 kg up share one height. */
function size(plate: number, largest: number) {
  const share = plate / largest;
  return {
    "--h": Math.min(1, 0.36 + Math.sqrt(share) * 0.68).toFixed(2),
    "--w": String(Math.round(7 + share * 15)),
  } as CSSProperties;
}

/** "15 and 1.25", "20, 20 and 5". */
function inWords(plates: readonly number[]): string {
  return plates.length < 2
    ? String(plates[0] ?? "")
    : `${plates.slice(0, -1).join(", ")} and ${String(plates.at(-1))}`;
}

/**
 * What goes on one side of the bar, drawn and said. `perSide` starts with
 * the plate nearest the middle, as `platesPerSide` answers it.
 */
export default function PlateBar({
  perSide,
  bar,
  unit = "kg",
  largest = unit === "kg" ? 25 : 45,
  className,
}: {
  perSide: readonly number[];
  /** What the empty bar weighs. */
  bar: number;
  unit?: "kg" | "lb";
  /** The largest plate in the set, which the others are drawn against. */
  largest?: number;
  className?: string;
}) {
  return (
    <div className={clsx("min-w-0", className)}>
      <div className="plate-bar" aria-hidden="true">
        <i className="plate-bar-shaft" />
        <i className="plate-bar-collar" />
        {perSide.map((plate, i) => (
          <span
            key={`${String(i)}-${String(plate)}`}
            className="plate-bar-plate"
            style={size(plate, largest)}
          />
        ))}
        <i className="plate-bar-sleeve" />
      </div>
      <p className="mt-1 text-base text-muted-foreground">
        {perSide.length === 0 ? (
          `The ${String(bar)} ${unit} bar on its own.`
        ) : (
          <>
            <b className="font-semibold text-foreground">
              {inWords(perSide)} {unit}
            </b>{" "}
            a side, on a {bar} {unit} bar.
          </>
        )}
      </p>
    </div>
  );
}

import "./MuscleBars.css";
import type { CSSProperties } from "react";
import { MUSCLES } from "@/website/data/muscles";

/** One axis wherever the bars are drawn: the longest range of them all. */
const AXIS = Math.max(...MUSCLES.map((muscle) => muscle.to));
const share = (sets: number) => `${((sets / AXIS) * 100).toFixed(1)}%`;

/** Some muscles' weeks, each as its sets inside the outline of its own
 *  weekly range. `ids` in the order to draw them. */
export default function MuscleBars({ ids }: { ids: readonly string[] }) {
  return (
    <ul className="muscle-rows">
      {ids.map((id) => {
        const muscle = MUSCLES.find((one) => one.id === id)!;
        return (
          <li key={id}>
            <b>{muscle.name}</b>
            <span>
              {muscle.sets} sets{" "}
              <span className="text-muted-foreground">
                of {muscle.from} to {muscle.to}
              </span>
            </span>
            <span
              className="muscle-sets"
              aria-hidden="true"
              style={
                {
                  "--from": share(muscle.from),
                  "--span": share(muscle.to - muscle.from),
                } as CSSProperties
              }
            >
              {muscle.main > 0 && <i style={{ width: share(muscle.main) }} />}
              {muscle.helping > 0 && (
                <u style={{ width: share(muscle.helping) }} />
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

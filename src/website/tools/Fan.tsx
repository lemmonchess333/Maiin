import "./Fan.css";
import type { CSSProperties } from "react";
import { E1RM_MAX_REPS, MOST_REPS, maxRange } from "@/website/tools/oneRepMax";

const REPS = Array.from({ length: MOST_REPS }, (_, i) => i + 1);

/** The same weight at every rep count: how high its range reaches and how
 *  wide it is. Past 15 there is none, and the space says so. */
export default function Fan({ weight, at }: { weight: number; at: number }) {
  // The tallest is 15 reps: half as much again, and a fifth over that.
  const floor = weight * 0.86;
  const ceiling = weight * 1.86;
  const up = (n: number) =>
    `${(((n - floor) / (ceiling - floor)) * 100).toFixed(2)}%`;
  return (
    <div className="tool-fan" aria-hidden="true">
      {REPS.map((n) => {
        const range = maxRange(weight, n);
        return (
          <span key={n} data-here={n === at ? "" : undefined}>
            {range && (
              <i
                data-exact={n === 1 ? "" : undefined}
                style={
                  {
                    "--low": up(n === 1 ? range.low * 0.985 : range.low),
                    "--high": up(n === 1 ? range.high * 1.015 : range.high),
                  } as CSSProperties
                }
              >
                {n === at && n > 1 && (
                  <>
                    <b>{range.high}</b>
                    <b>{range.low}</b>
                  </>
                )}
              </i>
            )}
          </span>
        );
      })}
      <p>No estimate past {E1RM_MAX_REPS} reps</p>
    </div>
  );
}

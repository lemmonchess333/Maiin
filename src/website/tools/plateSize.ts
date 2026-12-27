import type { CSSProperties } from "react";

/** How tall and how thick a plate is, by its share of the largest: a
 *  gym's plates from 10 kg up are nearly one height. */
export function plateSize(plate: number, largest: number) {
  const share = plate / largest;
  return {
    "--h": Math.min(1, 0.3 + Math.sqrt(share) * 0.72).toFixed(2),
    "--w": (0.4 + share * 0.6).toFixed(2),
  } as CSSProperties;
}

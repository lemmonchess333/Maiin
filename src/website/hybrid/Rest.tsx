import EatForBoth from "@/website/hybrid/EatForBoth";
import RealWeek from "@/website/hybrid/RealWeek";
import Research from "@/website/hybrid/Research";
import WhatMoves from "@/website/hybrid/WhatMoves";

/** The Lift and run page below its opening, fetched as somebody nears it. */
export default function Rest() {
  return (
    <>
      <RealWeek />
      <WhatMoves />
      <Research />
      <EatForBoth />
    </>
  );
}

import Recipes from "@/website/food/Recipes";
import WeightTrend from "@/website/food/WeightTrend";
import WhatFits from "@/website/food/WhatFits";
import WithPro from "@/website/food/WithPro";

/** The Food page below its typed meal, fetched as somebody nears it. */
export default function Rest() {
  return (
    <>
      <WhatFits />
      <Recipes />
      <WeightTrend />
      <WithPro />
    </>
  );
}

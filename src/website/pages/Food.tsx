import "./Food.css";
import rigatoni from "@/assets/pro-demo/rigatoni.webp?no-inline";
import GetTheApp from "@/website/blocks/GetTheApp";
import SiteLayout from "@/website/chrome/SiteLayout";
import DailyTarget from "@/website/food/DailyTarget";
import Recipes from "@/website/food/Recipes";
import SayIt from "@/website/food/SayIt";
import WeightTrend from "@/website/food/WeightTrend";
import WhatFits from "@/website/food/WhatFits";
import WithPro from "@/website/food/WithPro";
import SportOpening from "@/website/lifting/SportOpening";
import { sitePage } from "@/website/sitePages";
import { sitePageHead, usePageHead } from "@/website/usePageHead";

/**
 * troposfit.com/food: a meal typed as you'd say it, what fits the rest of
 * the day, the week's cooking as one list, and the weight trend. Then what
 * Pro adds. Every figure is the app's own (`data/food.ts`, `food/figures.ts`).
 */
export default function Food() {
  usePageHead(sitePageHead(sitePage("food")));
  return (
    <SiteLayout>
      <SportOpening
        word="Food"
        tone="food"
        title="Eat for the plan you’re on"
        lede="A daily target with protein, carbs and fat, worked out from your body, your goal and how active you are."
        picture={
          <>
            {/* The owner's own photograph (`src/assets/pro-demo/README.md`). */}
            <img
              src={rigatoni}
              alt="Two plates of pasta on a wooden table by a candle."
              width={900}
              height={1200}
              fetchPriority="high"
              className="food-opening-photo"
            />
            <DailyTarget />
          </>
        }
      />
      <SayIt />
      <WhatFits />
      <Recipes />
      <WeightTrend />
      <WithPro />
      <GetTheApp
        next={{ to: sitePage("hybrid").path, label: "Next: lift and run" }}
        badge
      />
    </SiteLayout>
  );
}

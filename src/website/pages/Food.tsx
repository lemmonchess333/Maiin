import "./Food.css";
// The parts below come with their scripts later; their styles come now.
import "@/website/parts/FoodRing.css";
import rigatoni from "@/assets/pro-demo/rigatoni.webp?no-inline";
import GetTheApp from "@/website/blocks/GetTheApp";
import SiteLayout from "@/website/chrome/SiteLayout";
import DailyTarget from "@/website/food/DailyTarget";
import SportOpening from "@/website/lifting/SportOpening";
import later from "@/website/running/later";
import { sitePage } from "@/website/sitePages";
import { sitePageHead, usePageHead } from "@/website/usePageHead";

const SayIt = later("say-it", () => import("@/website/food/SayIt"));
const Rest = later("the-rest", () => import("@/website/food/Rest"));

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
      <Rest />
      <GetTheApp
        next={{ to: sitePage("hybrid").path, label: "Next: lift and run" }}
        badge
      />
    </SiteLayout>
  );
}

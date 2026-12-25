import "./Food.css";
// The parts below come with their scripts later; their styles come now.
import "@/website/parts/FoodRing.css";
import GetTheApp from "@/website/blocks/GetTheApp";
import SiteLayout from "@/website/chrome/SiteLayout";
import PlatePhoto from "@/website/parts/PlatePhoto";
import { CALORIE_UNIT } from "@/utils/formatNutrition";
import SportOpening from "@/website/lifting/SportOpening";
import later from "@/website/parts/later";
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
        lede="A daily target with protein, carbs and fat, worked out from your body, your goal and how much you train."
        screen={{
          name: "food-day",
          from: 0,
          shape: "1.06",
          alt: `The top of the Food page on Friday 12 February: a ring with 1,007 ${CALORIE_UNIT} left of 2,122.`,
        }}
        note="The app on a Friday, one meal to go."
        picture={
          <PlatePhoto
            alt="Two plates of pasta on a wooden table by a candle."
            sizes="(min-width: 768px) 700px, 100vw"
            priority
            className="food-opening-photo"
          />
        }
      />
      <SayIt />
      <Rest />
      <GetTheApp
        art={
          <PlatePhoto
            alt=""
            sizes="(min-width: 768px) 280px, 60vw"
            className="food-end"
          />
        }
        title="Log the next thing you eat"
        next={{ to: sitePage("hybrid").path, label: "Next: lift and run" }}
        badge
      />
    </SiteLayout>
  );
}

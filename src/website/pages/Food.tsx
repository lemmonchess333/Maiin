import { Camera } from "lucide-react";
import { PRO_INCLUDES } from "@/components/paywall/proIncludesCopy";
import AppScreen from "@/website/blocks/AppScreen";
import PageOpening from "@/website/blocks/PageOpening";
import Feature from "@/website/blocks/Feature";
import GetTheApp from "@/website/blocks/GetTheApp";
import SiteLayout from "@/website/chrome/SiteLayout";
import foodDay from "@/website/screens/food-day.webp";
import { sitePage } from "@/website/sitePages";
import { sitePageHead, usePageHead } from "@/website/usePageHead";

/** The food drawings the diary uses, from public/food-art/ (192 px, so
 *  shown at 96 px or less). */

/**
 * troposfit.com/food: the target, logging, Pro's photo logging and what
 * happens to the photo (Food9: analysed by Google, kept only on the
 * phone, and only once the person has said yes), water and weight.
 */
export default function Food() {
  usePageHead(sitePageHead(sitePage("food")));
  return (
    <SiteLayout>
      <PageOpening
        word="Food"
        tone="food"
        title="Eat for the plan you’re on"
        lede="A daily target with protein, carbs and fat, worked out from your goal and your training week."
      />

      <Feature
        title="Log it the way you’d say it"
        checkClass="text-nutrition-strong"
        points={[
          "Search the food library",
          "Scan a barcode",
          "Your usual breakfast in one tap",
        ]}
        picture={
          <AppScreen
            src={foodDay}
            alt="Tropos’s Food page: 410 calories left of 2,200, protein, carbs and fat left, and the day’s food log."
            width={786}
            height={1520}
          />
        }
      >
        <p>Type “two eggs and toast” and Tropos finds the foods.</p>
      </Feature>

      <Feature
        flip
        title="A photo of the meal, with Pro"
        checkClass="text-nutrition-strong"
        points={[PRO_INCLUDES[0]]}
        picture={
          <div className="border-l-2 border-nutrition/60 pl-5 py-1 space-y-3 max-w-[26rem]">
            <Camera
              className="size-6 text-nutrition-strong"
              aria-hidden="true"
            />
            <p className="text-base font-semibold">Where the photo goes</p>
            <p className="text-base text-muted-foreground">
              Tropos asks before it sends your first photo. Google’s Gemini
              reads it, and the photo is kept only on your phone.
            </p>
          </div>
        }
      >
        <p>
          Take a photo of what you’re eating and the foods and their macros are
          filled in for you to check.
        </p>
      </Feature>

      <Feature
        title="Water and weight on Home"
        checkClass="text-nutrition-strong"
        points={[
          "A glass of water logged from Home",
          "Your weight trend, not the day-to-day swings",
        ]}
      >
        <p>
          Weigh in when you like. Home shows your water for the day and your
          weight trend beside it.
        </p>
      </Feature>

      <GetTheApp next={{ to: "/pro", label: "What Pro adds" }} badge />
    </SiteLayout>
  );
}

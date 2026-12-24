import GetTheApp from "@/website/blocks/GetTheApp";
import PageOpening from "@/website/blocks/PageOpening";
import SiteLayout from "@/website/chrome/SiteLayout";
import { sitePage } from "@/website/sitePages";
import { sitePageHead, usePageHead } from "@/website/usePageHead";

/** troposfit.com/tools/calorie-calculator. */
export default function CalorieCalculator() {
  usePageHead(sitePageHead(sitePage("toolCalories")));
  return (
    <SiteLayout>
      <PageOpening
        title="What to eat, before you count anything"
        lede="An estimate of your daily calories, protein, carbs and fat. For adults of 18 and over. Not for anyone pregnant, breastfeeding or with a history of an eating disorder: ask a doctor or dietitian."
      />
      <GetTheApp badge />
    </SiteLayout>
  );
}

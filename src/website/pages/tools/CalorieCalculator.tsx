import "@/website/tools/tools.css";
import SiteLayout from "@/website/chrome/SiteLayout";
import { sitePage } from "@/website/sitePages";
import CalorieTool from "@/website/tools/CalorieTool";
import ToolOpening from "@/website/tools/ToolOpening";
import later from "@/website/running/later";
import { sitePageHead, usePageHead } from "@/website/usePageHead";

const CalorieBelow = later(
  "calories-below",
  () => import("@/website/tools/CalorieBelow")
);

/** troposfit.com/tools/calorie-calculator. */
export default function CalorieCalculator() {
  usePageHead(sitePageHead(sitePage("toolCalories")));
  return (
    <SiteLayout>
      <ToolOpening title="What to eat, before you count anything">
        <span className="text-foreground">For adults of 18 and over.</span> Not
        for anyone pregnant, breastfeeding or with a history of an eating
        disorder: ask a doctor or dietitian.
      </ToolOpening>
      <CalorieTool />
      <div className="h-16 md:h-24" />
      <CalorieBelow />
    </SiteLayout>
  );
}

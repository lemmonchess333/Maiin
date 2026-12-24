import "@/website/tools/tools.css";
import GetTheApp from "@/website/blocks/GetTheApp";
import SiteLayout from "@/website/chrome/SiteLayout";
import TwoTone from "@/website/parts/TwoTone";
import { sitePage } from "@/website/sitePages";
import CalorieTool from "@/website/tools/CalorieTool";
import OtherTools from "@/website/tools/OtherTools";
import TheSum from "@/website/tools/TheSum";
import ToolOpening from "@/website/tools/ToolOpening";
import { sitePageHead, usePageHead } from "@/website/usePageHead";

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
      <TheSum
        title="How the number is worked out"
        steps={[
          {
            name: "At rest",
            what: "The Mifflin-St Jeor equation: 10 for every kilogram, 6.25 for every centimetre, less 5 for every year, then plus 5 for a man or less 161 for a woman. If you’d rather not say, it takes the middle of the two.",
          },
          {
            name: "Moving",
            what: "That number times 1.2 for a desk job, 1.375, 1.55 or 1.725 as you train on more days, and 1.9 for an athlete.",
          },
          {
            name: "Your goal",
            what: "500 kcal under to lose, 300 over to gain, and never a target under 1,200.",
          },
          {
            name: "Protein, carbs and fat",
            what: "Protein by body weight: 2g a kilogram to hold, 2.2 to lose, 1.8 to gain. Fat is a quarter of the calories, and carbs are what is left.",
          },
          {
            name: "What it can’t know",
            what: "You. Two people with the same answers here can need quite different amounts. Eat to it for two or three weeks and trust the scale’s trend over the sum.",
          },
        ]}
      >
        <TwoTone lead="In the app, this is day 1.">
          Setup works out your target the same way. On Pro, once you’ve logged
          14 days, the target follows what you eat and how your weight moves.
        </TwoTone>
      </TheSum>
      <OtherTools here="toolCalories" />
      <GetTheApp
        title="Log dinner next"
        line="Type it, search for it or scan the barcode, free. Tropos shows what’s left of the day beside your training."
        next={{ to: "/food", label: "See food" }}
        badge
      />
    </SiteLayout>
  );
}

import { CALORIE_UNIT } from "@/utils/formatNutrition";
import GetTheApp from "@/website/blocks/GetTheApp";
import TwoTone from "@/website/parts/TwoTone";
import OtherTools from "@/website/tools/OtherTools";
import TheSum from "@/website/tools/TheSum";

/** Below the calorie calculator: the sum, step by step. */
export default function CalorieBelow() {
  return (
    <>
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
            what: `500 ${CALORIE_UNIT} under to lose, 300 over to gain, and never a target under 1,200.`,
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
    </>
  );
}

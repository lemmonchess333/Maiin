import { useId, useState, type CSSProperties } from "react";
import { Barcode, Camera, Mic, Repeat2, Search } from "lucide-react";
import { CALORIE_UNIT } from "@/utils/formatNutrition";
import { TYPED_FREE, TYPED_PRO } from "@/website/copy";
import { FOOD_LOG } from "@/website/data/food";
import { TYPED_EXAMPLES } from "@/website/data/foodPage";
import type { SiteMeal } from "@/website/data/types";
import { FOOD_TARGET } from "@/website/home/facts";
import FoodRing from "@/website/parts/FoodRing";

/** Four lines to choose, each with the app's drawing of it: that is why the
 *  jacket potato gives way to a dinner the app has a drawing for. */
const DRAWN = new Map([
  ["2 eggs on toast", "eggs"],
  ["150g salmon, 150g rice and 100g broccoli", "plate"],
  ["tuna pasta", "grains"],
  ["an apple and a banana", "fruit"],
]);
const LINES = [...DRAWN.keys()].flatMap((typed) => {
  const line = [...TYPED_EXAMPLES, ...FOOD_LOG].find((m) => m.typed === typed);
  return line ? [line] : [];
});

const OTHER_WAYS = [
  {
    icon: Search,
    title: "Search for it",
    line: "Find a food by name and pick how much.",
  },
  {
    icon: Barcode,
    title: "Scan the barcode",
    line: "Point the camera at the packet.",
  },
  {
    icon: Repeat2,
    title: "Log your usual",
    line: "A breakfast you have most days is one tap.",
  },
];

const leftAfter = (meal: SiteMeal) => ({
  kcal: FOOD_TARGET.kcal - meal.kcal,
  protein: FOOD_TARGET.protein - meal.protein,
  carbs: FOOD_TARGET.carbs - meal.carbs,
  fat: FOOD_TARGET.fat - meal.fat,
});

/** A line typed as a person says it, read, and taken off the day. */
export default function SayIt() {
  const name = useId();
  const [chosen, setChosen] = useState(false);
  const [at, setAt] = useState(0);
  const meal = LINES[at];
  return (
    <section className="site-section" aria-labelledby="say-title">
      <div className="site-container">
        <div className="food-head">
          <h2 id="say-title" className="site-h2">
            Log it the way you’d say it
          </h2>
          <p className="site-lede text-muted-foreground">
            {TYPED_FREE} {TYPED_PRO}
          </p>
        </div>
        <div className="say-it">
          <fieldset className="say-lines">
            <legend className="sr-only">Choose a meal to type</legend>
            {LINES.map((line, i) => (
              <label key={line.typed} className="say-line">
                <input
                  type="radio"
                  name={name}
                  value={line.typed}
                  checked={i === at}
                  onChange={() => {
                    setChosen(true);
                    setAt(i);
                  }}
                />
                <img
                  src={`/food-art/${String(DRAWN.get(line.typed))}.webp`}
                  alt=""
                  width={56}
                  height={56}
                  loading="lazy"
                  decoding="async"
                />
                <span>“{line.typed}”</span>
              </label>
            ))}
          </fieldset>
          <div className="site-card say-read" aria-live="polite">
            <div className="say-field">
              <p
                key={meal.typed}
                data-typing={chosen ? "" : undefined}
                style={{ "--letters": meal.typed.length } as CSSProperties}
              >
                <span>{meal.typed}</span>
              </p>
              <Mic className="size-[20px]" aria-hidden="true" />
              <Camera className="size-[20px]" aria-hidden="true" />
            </div>
            <div
              key={meal.name}
              className="say-found"
              data-arriving={chosen ? "" : undefined}
            >
              <p className="text-muted-foreground">
                {meal.slot}, {meal.time}
              </p>
              <ul>
                {meal.items.map((item) => (
                  <li key={item.name}>
                    <span>{item.name}</span>
                    <span>
                      {item.kcal} {CALORIE_UNIT}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="say-total">
                <b>
                  {meal.kcal} {CALORIE_UNIT}
                </b>
                <span>
                  {meal.protein}g protein, {meal.carbs}g carbs, {meal.fat}g fat
                </span>
              </p>
            </div>
          </div>
          <FoodRing
            title="What the day has left"
            target={FOOD_TARGET}
            left={leftAfter(meal)}
          />
        </div>
        <ul className="other-ways">
          {OTHER_WAYS.map(({ icon: Icon, title, line }) => (
            <li key={title}>
              <Icon strokeWidth={1.75} aria-hidden="true" />
              <p>
                <b>{title}</b>{" "}
                <span className="text-muted-foreground">{line}</span>
              </p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

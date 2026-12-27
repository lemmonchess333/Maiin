import { useRef, useState, type CSSProperties } from "react";
import { Barcode, Camera, Mic } from "lucide-react";
import { SCAN_DEMO_RESULT as SCAN } from "@/components/paywall/scanDemoResult";
import { CALORIE_UNIT } from "@/utils/formatNutrition";
import { AI_READS_A_DAY, PHOTO_WORDS, TYPED_FREE } from "@/website/copy";
import { FOOD_LEFT, FOOD_LOG, WHAT_FITS } from "@/website/data/food";
import type { SiteMacros } from "@/website/data/types";
import DayChapter, { DayName } from "@/website/home/DayChapter";
import { FOOD_TARGET, sessionOn } from "@/website/home/facts";
import PlatePhoto from "@/website/parts/PlatePhoto";
import Choice from "@/website/parts/Choice";
import FoodRing from "@/website/parts/FoodRing";
import { grouped } from "@/website/parts/grouped";
import { gramsWords, portionWords } from "@/website/parts/portionWords";
import PlayAgain from "@/website/parts/PlayAgain";
import TwoTone from "@/website/parts/TwoTone";
import { usePlayOnce } from "@/website/parts/usePlayOnce";

/** The app's drawing for each line of the log. */
const DRAWN: Record<string, string> = {
  Breakfast: "bowl",
  Lunch: "protein",
  Snacks: "fruit",
  Dinner: "plate",
};

const FIRST_MS = 500;
const MEAL_MS = 850;
const BEATS = FOOD_LOG.map((_, i) => FIRST_MS + i * MEAL_MS);

/** The log as the app lists it, the latest meal first. */
const LATEST_FIRST = [...FOOD_LOG].reverse();

/** What the target has left after the first `meals` of the log. */
function leftAfter(meals: number): SiteMacros {
  if (meals === FOOD_LOG.length) return FOOD_LEFT;
  const eaten = (key: keyof SiteMacros) =>
    FOOD_LOG.slice(0, meals).reduce((sum, meal) => sum + meal[key], 0);
  return {
    kcal: FOOD_TARGET.kcal - eaten("kcal"),
    protein: FOOD_TARGET.protein - eaten("protein"),
    carbs: FOOD_TARGET.carbs - eaten("carbs"),
    fat: FOOD_TARGET.fat - eaten("fat"),
  };
}

type Way = "type" | "scan" | "photo";

const WAYS = [
  { value: "type", title: "Type it", line: TYPED_FREE },
  {
    value: "scan",
    title: "Scan it",
    line: "Point the camera at a barcode, or log a usual breakfast in one tap.",
  },
  {
    value: "photo",
    title: "Photograph it",
    tag: "Pro",
    line: `A photo, a label or a longer description, up to ${String(AI_READS_A_DAY)} a day. ${PHOTO_WORDS}`,
  },
] as const;

/** The composer, by the way in that is chosen. */
function Composer({
  way,
  typed,
  typing,
}: {
  way: Way;
  typed: string;
  typing: boolean;
}) {
  if (way === "photo")
    return (
      <figure key={way} className="site-card composer composer-photo">
        <PlatePhoto
          alt="A plate of rigatoni with prawns, from above."
          sizes="(min-width: 768px) 424px, 100vw"
        />
        <figcaption>
          <p className="flex items-baseline justify-between gap-3">
            <b className="text-lg font-bold">{SCAN.title}</b>
            <span className="whitespace-nowrap">
              <b className="font-bold">{SCAN.calories}</b> {CALORIE_UNIT}
            </span>
          </p>
          <ul>
            {SCAN.items.map((item) => (
              <li key={item.name}>
                {item.name}{" "}
                <span className="text-muted-foreground">
                  {gramsWords(item.portion)}
                </span>
                <span>
                  {item.calories} {CALORIE_UNIT}
                </span>
              </li>
            ))}
          </ul>
          <p className="site-small text-muted-foreground">Example.</p>
        </figcaption>
      </figure>
    );
  if (way === "scan")
    return (
      <div key={way} className="site-card composer composer-scan">
        <Barcode strokeWidth={1.6} aria-hidden="true" />
        <p>
          <b className="block text-lg font-bold">Greek yoghurt</b>
          <span className="text-muted-foreground">
            Found by its barcode. Pick how much and log it.
          </span>
        </p>
      </div>
    );
  return (
    <div key={way} className="site-card composer composer-type">
      <p
        key={typed}
        data-typing={typing ? "" : undefined}
        style={{ "--letters": typed.length } as CSSProperties}
      >
        <span>{typed}</span>
      </p>
      <Mic className="size-[20px]" aria-hidden="true" />
      <Camera className="size-[20px]" aria-hidden="true" />
    </div>
  );
}

/** Friday: dinner is on the same plan. */
export default function Friday() {
  const session = sessionOn("fri");
  const day = useRef<HTMLDivElement>(null);
  const part = usePlayOnce(day, {
    duration: BEATS[BEATS.length - 1] + 700,
    beats: BEATS,
  });
  const [way, setWay] = useState<Way>("type");
  const typed = FOOD_LOG[Math.min(FOOD_LOG.length, Math.max(1, part.beat)) - 1];
  return (
    <DayChapter day="fri" word="Friday">
      <div className="site-container">
        <DayName word="Friday" tone="food">
          <b>{session.name}, then dinner</b> {session.minutes} min and{" "}
          {FOOD_LOG.length} meals
        </DayName>
        <div className="friday">
          <div className="friday-ways">
            <h3 className="site-h3 mb-4 md:mb-5">
              Type it, scan it or photograph it
            </h3>
            <Choice
              label="Ways to log a meal"
              options={WAYS}
              value={way}
              onChange={setWay}
            />
          </div>
          <div ref={day} className="friday-day">
            <FoodRing
              title={
                <>
                  <b className="font-semibold text-foreground">Friday</b> An
                  example day
                </>
              }
              target={FOOD_TARGET}
              left={leftAfter(part.beat)}
              className="friday-ring"
            />
            <div className="friday-side">
              <Composer
                way={way}
                typed={typed.typed}
                typing={part.phase === "playing"}
              />
              <div className="site-card p-5 md:p-6">
                <div className="-my-2.5 flex min-h-[44px] items-center justify-between">
                  <h4 className="text-base text-muted-foreground">Food log</h4>
                  <PlayAgain part={part} />
                </div>
                <ul
                  className="food-log"
                  style={
                    {
                      "--to-come": FOOD_LOG.length - part.beat,
                    } as CSSProperties
                  }
                >
                  {LATEST_FIRST.map((meal, i) => (
                    <li
                      key={meal.slot}
                      data-off={
                        i < FOOD_LOG.length - part.beat ? "" : undefined
                      }
                    >
                      <img
                        src={`/food-art/${DRAWN[meal.slot]}.webp`}
                        alt=""
                        width={44}
                        height={44}
                        loading="lazy"
                      />
                      <span className="min-w-0">
                        <b className="block font-semibold text-pretty">
                          {meal.name}
                        </b>
                        <span className="text-base text-muted-foreground">
                          {meal.slot} · {meal.time}
                        </span>
                      </span>
                      <span className="whitespace-nowrap">
                        {grouped(meal.kcal)} {CALORIE_UNIT}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </div>
        <div className="mt-8 max-w-[60rem] md:mt-14">
          <TwoTone size="big" lead="What fits the rest of today.">
            Once you’ve logged a week or so, Tropos picks from foods you already
            eat to fill what’s left.
          </TwoTone>
          <ul className="mt-4 flex flex-wrap gap-2">
            {WHAT_FITS.foods.slice(0, 2).map((food) => (
              <li
                key={food.name}
                className="site-card rounded-[14px]! px-4 py-2.5"
              >
                <b className="font-semibold">{food.name}</b>{" "}
                <span className="text-muted-foreground">
                  {portionWords(food.portions)}
                  {food.kcal} {CALORIE_UNIT}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </DayChapter>
  );
}

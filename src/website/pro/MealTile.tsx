import { Barcode, Search } from "lucide-react";
import { SCAN_DEMO_RESULT } from "@/components/paywall/scanDemoResult";
import { CALORIE_UNIT } from "@/utils/formatNutrition";
import { FOOD_LOG } from "@/website/data/food";
import type { SiteMeal } from "@/website/data/types";
import PlatePhoto from "@/website/parts/PlatePhoto";
import { grouped } from "@/website/parts/grouped";
import Swap from "@/website/pro/Swap";

/** Dinner in the told week, as it was typed and as the phone read it. */
const typed: SiteMeal = FOOD_LOG[FOOD_LOG.length - 1];

export default function MealTile() {
  return (
    <Swap
      className="pro-meal"
      free={
        <div className="pro-composer">
          <p className="pro-composer-field">{typed.typed}</p>
          <ul className="pro-composer-read">
            {typed.items.map((item) => (
              <li key={item.name}>
                <span>{item.name}</span>
                <span>
                  {grouped(item.kcal)} {CALORIE_UNIT}
                </span>
              </li>
            ))}
            <li>
              <span>{typed.slot}</span>
              <span>
                {grouped(typed.kcal)} {CALORIE_UNIT}
              </span>
            </li>
          </ul>
          <ul className="pro-composer-ways">
            <li>
              <Search className="size-5" aria-hidden="true" />
              Search
            </li>
            <li>
              <Barcode className="size-5" aria-hidden="true" />
              Barcode
            </li>
          </ul>
        </div>
      }
      pro={
        <div className="pro-plate">
          <PlatePhoto
            alt="A plate of rigatoni with prawns on a restaurant table."
            sizes="(min-width: 768px) 616px, 100vw"
          />
          <div className="pro-plate-read">
            <p>
              <span>{SCAN_DEMO_RESULT.title}</span>
              <span>
                {grouped(SCAN_DEMO_RESULT.calories)} {CALORIE_UNIT}
              </span>
            </p>
            <p>
              <span>Protein {SCAN_DEMO_RESULT.protein}g</span>
              <span>Carbs {SCAN_DEMO_RESULT.carbs}g</span>
              <span>Fat {SCAN_DEMO_RESULT.fat}g</span>
            </p>
          </div>
        </div>
      }
    />
  );
}

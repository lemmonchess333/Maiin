import { Barcode, Search } from "lucide-react";
import rigatoni from "@/assets/pro-demo/rigatoni.webp?no-inline";
import { SCAN_DEMO_RESULT } from "@/components/paywall/scanDemoResult";
import { FOOD_LOG } from "@/website/data/food";
import type { SiteMeal } from "@/website/data/types";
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
                <span>{grouped(item.kcal)} kcal</span>
              </li>
            ))}
            <li>
              <span>{typed.slot}</span>
              <span>{grouped(typed.kcal)} kcal</span>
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
          <img
            src={rigatoni}
            alt="A plate of rigatoni with prawns on a restaurant table."
            width={900}
            height={1200}
            loading="lazy"
            decoding="async"
          />
          <div className="pro-plate-read">
            <p>
              <span>{SCAN_DEMO_RESULT.title}</span>
              <span>{grouped(SCAN_DEMO_RESULT.calories)} kcal</span>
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

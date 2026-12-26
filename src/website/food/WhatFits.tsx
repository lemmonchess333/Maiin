import type { CSSProperties } from "react";
import { CALORIE_UNIT } from "@/utils/formatNutrition";
import { FOOD_LEFT, FOOD_LOG, WHAT_FITS } from "@/website/data/food";
import { inWords } from "@/website/home/facts";
import { portionWords } from "@/website/parts/portionWords";

/** The rest of one evening, and three foods that fit inside it. */
export default function WhatFits() {
  return (
    <section className="site-white site-section" aria-labelledby="fits-title">
      <div className="site-container">
        <div className="food-head">
          <h2 id="fits-title" className="site-h2">
            What fits the rest of today
          </h2>
          <p className="site-lede text-muted-foreground">
            With a week of food logged, Tropos offers foods you already eat, at
            a portion that lands inside your target.
          </p>
        </div>
        <div className="fits">
          <p className="fits-left">
            <b className="site-figure">{FOOD_LEFT.kcal}</b>
            <span>
              {CALORIE_UNIT} left after {inWords(FOOD_LOG.length)} meals, and{" "}
              {FOOD_LEFT.protein}g of protein to go
            </span>
          </p>
          <ul>
            {WHAT_FITS.foods.map((food) => (
              <li key={food.name}>
                <span
                  className="fits-bar"
                  aria-hidden="true"
                  style={
                    {
                      "--fits": (food.kcal / FOOD_LEFT.kcal).toFixed(3),
                    } as CSSProperties
                  }
                />
                <b>{food.name}</b>{" "}
                <span>
                  {portionWords(food.portions)}
                  {food.kcal} {CALORIE_UNIT}, {food.protein}g protein
                </span>
              </li>
            ))}
          </ul>
          <p className="site-small text-muted-foreground">
            {WHAT_FITS.source} An example evening.
          </p>
        </div>
      </div>
    </section>
  );
}

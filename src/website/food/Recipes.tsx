import { useState } from "react";
import { Check } from "lucide-react";
import { COPY_DAYS_BACK } from "@/lib/copyDays";
import { addRecipeToGroceryList, type GroceryItem } from "@/lib/groceryList";
import { CALORIE_UNIT } from "@/utils/formatNutrition";
import { RECIPES } from "@/website/food/figures";
import { listed } from "@/website/home/facts";

/** The chosen recipes on one list, as the app writes it. */
function shoppingFor(chosen: readonly boolean[]) {
  return RECIPES.filter((_, i) => chosen[i]).reduce<GroceryItem[]>(
    (list, recipe) =>
      addRecipeToGroceryList(
        list,
        recipe.name,
        recipe.ingredients.map(({ name, amount }) => ({
          name,
          servingSize: amount,
          calories: 0,
          protein: 0,
          carbs: 0,
          fat: 0,
        }))
      ).items,
    []
  );
}

const usedIn = (name: string, chosen: readonly boolean[]) =>
  RECIPES.filter(
    (recipe, i) =>
      chosen[i] && recipe.ingredients.some((part) => part.name === name)
  ).length;

/** Two recipes to cook, and one list to shop from. */
export default function Recipes() {
  const [chosen, setChosen] = useState<readonly boolean[]>(
    RECIPES.map(() => true)
  );
  const list = shoppingFor(chosen);
  return (
    <section className="site-section" aria-labelledby="recipes-title">
      <div className="site-container recipes">
        <div>
          <h2 id="recipes-title" className="site-h2">
            Recipes, repeats and a shopping list
          </h2>
          <p className="site-lede mt-4 max-w-[30em] text-muted-foreground">
            Save a recipe once, say how many it feeds, and log it by the
            portion. What you’re cooking this week becomes one list, with the
            amounts added up.
          </p>
          <fieldset className="recipe-picks">
            <legend className="sr-only">Cooking this week</legend>
            {RECIPES.map((recipe, i) => (
              <label key={recipe.name} className="recipe-pick">
                <input
                  type="checkbox"
                  checked={chosen[i]}
                  onChange={(event) =>
                    setChosen(
                      chosen.map((on, n) =>
                        n === i ? event.target.checked : on
                      )
                    )
                  }
                />
                <span aria-hidden="true" className="recipe-tick">
                  <Check strokeWidth={3} />
                </span>
                <span className="min-w-0">
                  <b>{recipe.name}</b>{" "}
                  <span className="block">
                    Feeds {recipe.servings}: {recipe.kcal} {CALORIE_UNIT} and{" "}
                    {recipe.protein}g protein a portion
                  </span>{" "}
                  <span className="block text-muted-foreground">
                    {listed(recipe.ingredients.map((part) => part.name))}
                  </span>
                </span>
              </label>
            ))}
          </fieldset>
          <p className="mt-6 max-w-[34em] text-muted-foreground">
            <b className="font-semibold text-foreground">Eating it again?</b>{" "}
            Copy a meal, or some of one, to today or any of the last{" "}
            {COPY_DAYS_BACK} days.
          </p>
        </div>
        <div className="site-card shopping" aria-live="polite">
          <h3 className="site-h3">Shopping list</h3>
          <ul>
            {list.map((item) => {
              const twice = usedIn(item.name, chosen) > 1;
              return (
                <li key={item.name}>
                  <i aria-hidden="true" />
                  <span>{item.name}</span>
                  <span data-sum={twice ? "" : undefined}>
                    {twice && <small>both recipes</small>} {item.quantity}
                  </span>
                </li>
              );
            })}
            {list.length === 0 && (
              <li className="text-muted-foreground">
                Choose a recipe to fill it.
              </li>
            )}
          </ul>
        </div>
      </div>
    </section>
  );
}

/** The shape `food/figures.ts` holds. */
export interface SiteRecipe {
  name: string;
  servings: number;
  /** Each with its amount as the app writes one: "400g". */
  ingredients: readonly { name: string; amount: string }[];
  /** One portion's. */
  kcal: number;
  protein: number;
}

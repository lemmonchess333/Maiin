/** How much of a food, before its calories: "half a portion, ", "2 portions, ",
 *  and nothing for one portion as it was last logged. */
export const portionWords = (portions: number): string =>
  portions === 1
    ? ""
    : portions === 0.5
      ? "half a portion, "
      : `${String(portions)} portions, `;

/** The app's demo of a photo read says "120 g"; grams of food are unspaced
 *  everywhere on the site. */
export const gramsWords = (portion: string): string =>
  portion.replace(/ g$/, "g");

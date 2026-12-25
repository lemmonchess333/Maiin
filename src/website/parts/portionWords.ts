/** How much of a food, before its calories: "half a portion, ", "2 portions, ",
 *  and nothing for one portion as it was last logged. */
export const portionWords = (portions: number): string =>
  portions === 1
    ? ""
    : portions === 0.5
      ? "half a portion, "
      : `${String(portions)} portions, `;

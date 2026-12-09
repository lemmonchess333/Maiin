/** The words of setup's usual-days question (Eng1 call 2), shared by the
 *  question and its tests. */
export const USUAL_DAYS_COPY = {
  title: "Which days suit you?",
  layItOut: "Lay it out for me",
  pick: "Pick my days",
  hint: "Your week goes on the days you pick.",
  fewest: (n: number) => `Pick at least ${String(n)} days for this week.`,
} as const;

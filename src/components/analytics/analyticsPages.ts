/** Analytics' four deeper pages (DS3). The overview answers "how is it
 *  going"; each page holds one discipline's charts, which used to stack
 *  into one scroll about 4,700 px tall on a phone. */
export type AnalyticsPage = "lifting" | "running" | "body" | "food";

export const ANALYTICS_PAGES: Record<
  AnalyticsPage,
  { title: string; detail: string }
> = {
  lifting: { title: "Lifting", detail: "Volume, sessions, muscles" },
  running: { title: "Running", detail: "Distance, pace, races" },
  body: { title: "Body", detail: "Weight trend" },
  food: { title: "Food", detail: "Calories, macros, balance" },
};

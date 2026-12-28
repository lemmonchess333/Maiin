/** The Circle on the Social page, as the app's screens show it
 *  (`e2e/screenshots/website.capture.spec.ts`). Everyone in it is made up. */
export const CIRCLE = {
  name: "Riverside runners",
  people: ["Maya Chen", "Jordan Reyes", "Priya Nair", "Tom Whitaker"],
} as const;

export const initials = (name: string): string =>
  name
    .split(" ")
    .map((word) => word[0])
    .join("");

export const firstName = (name: string): string => name.split(" ")[0];

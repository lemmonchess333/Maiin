/** A worked example stands in each calculator's HTML, before any script. */
import { describe, expect, it } from "vitest";
import { renderPage } from "@/website/prerender";

const text = (html: string) =>
  html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ");

describe("the page before any script", () => {
  it.each([
    ["/tools", ["55:00", "89 to 98 kg", "2,427 kcal", "82.5 kg"]],
    ["/tools/pace-calculator", ["6:31 to 7:20 /km", "2:01:21"]],
    ["/tools/one-rep-max", ["89 to 98 kg", "No estimate past 15 reps"]],
    [
      "/tools/calorie-calculator",
      [
        "2,427",
        "For adults of 18 and over.",
        "ask a doctor or dietitian",
        "Mifflin-St Jeor",
      ],
    ],
    ["/tools/plate-calculator", ["25, 5 and 1.25 kg", "42.5 kg × 5"]],
  ])("%s holds a worked example", async (path, words) => {
    const html = text(await renderPage(path));
    for (const word of words) expect(html).toContain(word);
  });
});

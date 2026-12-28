/** The colours the press kit prints against the app's own tokens. */
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { COLOURS } from "@/website/press/colours";

const css = readFileSync("src/index.css", "utf8");

/** "#e43f66" from "346 75.3% 57.1%". */
function hex(hsl: string): string {
  const [h, s, l] = hsl.split(" ").map((part) => Number(part.replace("%", "")));
  const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
  return `#${[0, 8, 4]
    .map((n) => {
      const k = (n + h / 30) % 12;
      const c = l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
      return Math.round(c * 255)
        .toString(16)
        .padStart(2, "0");
    })
    .join("")}`.toUpperCase();
}

it.each(COLOURS)("$name is the app's $token, light then dark", (colour) => {
  const written = [
    ...css.matchAll(new RegExp(`^  ${colour.token}: ([\\d. %]+);`, "gm")),
  ].map(([, value]) => hex(value));
  expect(written).toEqual([colour.light, colour.dark]);
});

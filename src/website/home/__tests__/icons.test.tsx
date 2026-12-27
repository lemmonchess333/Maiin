/**
 * The seven of the app's icons Home draws, as files (`parts/icons/`). The
 * app's own module makes every icon as it loads, so one of them brings all
 * forty into a page that draws seven.
 *
 *   PRINT_ICONS=1 npx vitest run <this file>    writes them
 *   vitest run <this file>                      fails when one would change
 */
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { Beef, Dumbbell, Footprints, Scale, Wheat } from "lucide-react";
import { Avocado } from "@/components/icons/Avocado";
import { FoodTabIcon } from "@/components/icons/TabIcons";

it.each([
  ["run", <Footprints size={24} />],
  ["lift", <Dumbbell size={24} />],
  ["food", <FoodTabIcon active />],
  ["weight", <Scale size={24} />],
  ["protein", <Beef size={24} />],
  ["carbs", <Wheat size={24} />],
  ["fat", <Avocado width={24} height={24} />],
])("%s.svg is the app’s", (name, icon) => {
  const file = resolve(__dirname, `../../parts/icons/${name}.svg`);
  const markup = renderToStaticMarkup(icon)
    .replace(
      / (?:aria-hidden|focusable|class|data-tab-icon|xmlns)="[^"]*"/g,
      ""
    )
    .replace("<svg ", '<svg xmlns="http://www.w3.org/2000/svg" ');
  const drawn = `${
    markup.includes(" width=")
      ? markup
      : markup.replace("<svg ", '<svg width="24" height="24" ')
  }\n`;
  if (process.env.PRINT_ICONS) writeFileSync(file, drawn);
  expect(
    readFileSync(file, "utf8") === drawn,
    "The app’s icon changed. Print it again (see the top of this file)."
  ).toBe(true);
});

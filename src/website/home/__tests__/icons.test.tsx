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
import {
  BodyWeightIcon,
  CarbsIcon,
  FatIcon,
  FoodIcon,
  LiftIcon,
  ProteinIcon,
  RunIcon,
} from "@/components/icons/TroposIcons";

it.each([
  ["run", RunIcon],
  ["lift", LiftIcon],
  ["food", FoodIcon],
  ["weight", BodyWeightIcon],
  ["protein", ProteinIcon],
  ["carbs", CarbsIcon],
  ["fat", FatIcon],
])("%s.svg is the app’s", (name, Icon) => {
  const file = resolve(__dirname, `../../parts/icons/${name}.svg`);
  const drawn = `${renderToStaticMarkup(<Icon filled size={24} />)
    .replace("<svg ", '<svg xmlns="http://www.w3.org/2000/svg" ')
    .replace(/ (?:aria-hidden|focusable|data-icon)="[^"]*"/g, "")}\n`;
  if (process.env.PRINT_ICONS) writeFileSync(file, drawn);
  expect(
    readFileSync(file, "utf8") === drawn,
    "The app’s icon changed. Print it again (see the top of this file)."
  ).toBe(true);
});

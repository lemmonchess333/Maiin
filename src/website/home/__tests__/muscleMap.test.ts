/**
 * The muscle map on Monday (`art/muscles.svg`): the app's own two figures,
 * lit for the told week as the app lights them. It is a picture because his
 * outlines are 7 kB of script for a card that never changes.
 *
 *   PRINT_MUSCLES=1 npx vitest run <this file>    writes it
 *   vitest run <this file>                        fails when it would change
 */
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import {
  ANATOMY_BACK,
  ANATOMY_BODY,
  ANATOMY_FRONT,
  ANATOMY_TIERS,
} from "@/lib/anatomyPaths";
import { regionStates, sessionLooks } from "@/lib/muscleMapRegions";
import type { JudgementMuscle } from "@/features/program/volumeModel";
import { MUSCLES } from "@/website/data/muscles";

const FILE = resolve(__dirname, "../art/muscles.svg");
const INK = resolve(process.cwd(), "src/assets/muscles");
const APART = 90;

it("is the told week’s", () => {
  const lit = regionStates(
    sessionLooks(
      MUSCLES.map((m) => ({
        muscle: m.id as JudgementMuscle,
        main: m.main,
        helping: m.helping,
      }))
    )
  );
  let left = 0;
  const men = (["front", "back"] as const).map((side) => {
    const view = side === "front" ? ANATOMY_FRONT : ANATOMY_BACK;
    const ink = readFileSync(resolve(INK, `${side}-ink.webp`)).toString(
      "base64"
    );
    const lights = view.regions
      .filter(({ muscle }) => lit.has(muscle))
      .map(
        ({ muscle, d }) =>
          `<path fill="${ANATOMY_TIERS[lit.get(muscle)!.tier]}" d="${d}"/>`
      )
      .join("\n");
    const man = `<g transform="translate(${String(left)} 0)">
<path fill="${ANATOMY_BODY}" stroke="#B9B9C3" stroke-width="2" fill-rule="evenodd" d="${view.body}"/>
${lights}
<image href="data:image/webp;base64,${ink}" width="${String(view.width)}" height="${String(view.height)}"/>
</g>`;
    left += view.width + APART;
    return man;
  });
  const height = Math.max(ANATOMY_FRONT.height, ANATOMY_BACK.height);
  const picture = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-3 -3 ${String(left - APART + 6)} ${String(height + 6)}">
${men.join("\n")}
</svg>
`;
  if (process.env.PRINT_MUSCLES) writeFileSync(FILE, picture);
  expect(
    readFileSync(FILE, "utf8") === picture,
    "The muscle map changed. Print it again (see the top of this file)."
  ).toBe(true);
});

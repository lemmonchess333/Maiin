import { readdirSync } from "node:fs";
import { resolve } from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";

const SITE = resolve(process.cwd(), "src/website");
const SMALL = resolve(SITE, "press/small");

/** A picture as 24 by 52 greys, to compare two of them. */
const greys = (file: string) =>
  sharp(file).resize(24, 52, { fit: "fill" }).greyscale().raw().toBuffer();

describe("the press kit's small screens", () => {
  it.each(readdirSync(SMALL))("%s is the screen it downloads", async (name) => {
    const [small, full] = await Promise.all([
      greys(resolve(SMALL, name)),
      greys(resolve(SITE, "screens", name)),
    ]);
    const apart = small.reduce((sum, v, i) => sum + Math.abs(v - full[i]), 0);
    // Taken again without `npx tsx scripts/website/pressScreens.ts`, the
    // two would show different days.
    expect(apart / small.length).toBeLessThan(1.5);
  });
});

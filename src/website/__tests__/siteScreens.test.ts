import { readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { SCREENS } from "@/website/screens";
import {
  SCREEN_HEIGHT,
  SCREEN_NAMES,
  SCREEN_WIDTH,
} from "@/website/screens/names";

const folder = resolve(__dirname, "../screens");

describe("the site's app screens", () => {
  it("has a file and words for every name", () => {
    const files = readdirSync(folder);
    for (const name of SCREEN_NAMES) {
      expect(files).toContain(`${name}.webp`);
      expect(SCREENS[name].src).toContain(`${name}.webp`);
      expect(SCREENS[name].alt.length).toBeGreaterThan(60);
    }
    expect(Object.keys(SCREENS)).toEqual([...SCREEN_NAMES]);
  });

  it.each(SCREEN_NAMES)("%s is twice an iPhone's points", async (name) => {
    const { width, height } = await sharp(
      join(folder, `${name}.webp`)
    ).metadata();
    expect([width, height]).toEqual([SCREEN_WIDTH, SCREEN_HEIGHT]);
  });
});

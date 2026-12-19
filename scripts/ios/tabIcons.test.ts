import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ASSET_CATALOG,
  MANIFEST_PATH,
  TAB_ICON_SCALES,
  imageFile,
  imagesetContents,
  tabIconDrawings,
  tabIconManifest,
} from "./tab-icons";

const REDRAW =
  "redraw the iPhone tab icons: npx tsx --tsconfig tsconfig.app.json scripts/ios/tab-icons.ts";

describe("the iPhone tab bar's icons", () => {
  it("are drawn from the web bar's icons as they are now", () => {
    const committed = JSON.parse(readFileSync(MANIFEST_PATH, "utf8"));
    expect(committed, REDRAW).toEqual(tabIconManifest());
  });

  it("are in the asset catalog as templates, at 2x and 3x", () => {
    const drawings = tabIconDrawings();
    expect(drawings).toHaveLength(10);
    for (const { name } of drawings) {
      const dir = join(ASSET_CATALOG, `${name}.imageset`);
      expect(
        readFileSync(join(dir, "Contents.json"), "utf8"),
        `${name}: ${REDRAW}`
      ).toBe(imagesetContents(name));
      for (const scale of TAB_ICON_SCALES) {
        expect(existsSync(join(dir, imageFile(name, scale))), name).toBe(true);
      }
    }
  });

  it("are black on clear, so the bar's tint is the only colour", () => {
    for (const { svg } of tabIconDrawings()) {
      expect(svg).not.toContain("currentColor");
      expect(svg).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="28" height="28" /);
    }
  });
});

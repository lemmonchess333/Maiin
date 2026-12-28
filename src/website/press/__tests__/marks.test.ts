import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { MARK_BAR, MARK_STEM } from "@/lib/brandMark";

/* The files are copies, so they change with the app's mark
   (`scripts/website/pressMarks.ts`): the kit gave out the square-cornered
   logo after the app's was rounded (§14az). */
const press = resolve(__dirname, "..");
const root = resolve(__dirname, "../../../..");

describe("the press kit's logo files", () => {
  it("give out the mark the app draws", () => {
    const svg = readFileSync(resolve(press, "tropos-mark.svg"), "utf8");
    expect(svg).toContain(MARK_BAR);
    expect(svg).toContain(MARK_STEM);
  });

  it("give out the App Store icon", () => {
    const icon = readFileSync(
      resolve(
        root,
        "ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png"
      )
    );
    expect(
      readFileSync(resolve(press, "tropos-app-icon-1024.png")).equals(icon)
    ).toBe(true);
  });
});

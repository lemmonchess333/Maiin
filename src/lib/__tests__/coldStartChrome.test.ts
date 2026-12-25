/**
 * The cold start must be the app's own page, in the theme it opens in.
 *
 * Seven surfaces paint the frames before React's first render: the iOS
 * launch image, Capacitor's splash and status bar, the Android window
 * background, the PWA manifest's install splash, the browser's theme-color
 * and the launch overlay. Nothing read any of them, and they had drifted
 * into three different answers: the launch PNG was stock Capacitor (a blue
 * dumbbell on WHITE), the manifest's `background_color` was `#ffffff`, and
 * the others carried `#7C6EF6`, a purple that appears nowhere in the app.
 *
 * A new account follows its phone (24 December 2026), so the surfaces that
 * can take a theme have one of each: the launch image (iOS picks by the
 * phone's setting), the overlay and theme-color (`public/init.js`). The
 * ones that take one colour, the manifest and Android's window, keep the
 * dark page.
 *
 * These assertions derive both colours from the `--background` TOKENS
 * rather than restating a hex, so moving a canvas moves the launch chrome
 * with it, the rendered PNGs included, whose corner pixel is read back
 * here. That is what makes `scripts/art/gen-splash.mjs` a
 * pinned generator rather than prose: its output is checked, not its
 * source.
 *
 * Not covered, and not coverable here: how the handover LOOKS on a
 * device. The capture rig films the web app, which never shows a launch
 * image.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { PNG } from "pngjs";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "../../..");
const read = (p: string) => readFileSync(resolve(repoRoot, p), "utf8");

/** `240 4% 7%` -> `#111113`. Mirrors the converter in gen-splash.mjs; the
 *  PNG-pixel assertion below is what keeps the two honest. */
function hslTokenToHex(token: string): string {
  const [h, s, l] = token.trim().split(/\s+/).map(parseFloat);
  const sat = s / 100;
  const lig = l / 100;
  const c = (1 - Math.abs(2 * lig - 1)) * sat;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = lig - c / 2;
  const [r, g, b] = [
    [c, x, 0],
    [x, c, 0],
    [0, c, x],
    [0, x, c],
    [x, 0, c],
    [c, 0, x],
  ][Math.floor(h / 60) % 6];
  return `#${[r, g, b]
    .map((v) =>
      Math.round((v + m) * 255)
        .toString(16)
        .padStart(2, "0")
    )
    .join("")}`;
}

const css = read("src/index.css");
const darkBlock = /\.dark\s*\{([\s\S]*?)\n\}/.exec(css)?.[1];
const rootBlock = /:root\s*\{([\s\S]*?)\n\}/.exec(css)?.[1];
const inRoot = (name: string) =>
  new RegExp(`--${name}:\\s*([^;]+);`).exec(rootBlock ?? "")?.[1] ?? "";
const bgToken = darkBlock
  ? /--background:\s*([^;]+);/.exec(darkBlock)?.[1]
  : undefined;

describe("cold-start chrome agrees with the canvas", () => {
  it("reads the dark --background token", () => {
    expect(bgToken).toBeTruthy();
    // Sanity: the token has to be a genuinely dark value, or every
    // assertion below would happily pin a light cold start.
    const lightness = parseFloat(bgToken!.trim().split(/\s+/)[2]);
    expect(lightness).toBeLessThan(20);
  });

  const ground = () => hslTokenToHex(bgToken!);

  it("converts the token to a hex the other files can carry", () => {
    // Pinned as a literal so a broken converter cannot make every
    // comparison below pass by agreeing with itself.
    expect(hslTokenToHex("240 4% 7%")).toBe("#111113");
    expect(hslTokenToHex("0 0% 100%")).toBe("#ffffff");
    expect(hslTokenToHex("0 0% 0%")).toBe("#000000");
  });

  const lightGround = () => hslTokenToHex(inRoot("background"));

  it("the launch overlay's two grounds are the two pages", () => {
    // The web half of the launch (index.html's #boot-splash, then
    // LaunchSplash) keeps the theme it opened in, so its colours are named
    // apart in :root and `.dark` must not move them.
    expect(lightGround()).toBe("#f2f2f5");
    expect(hslTokenToHex(inRoot("launch-light"))).toBe(lightGround());
    expect(hslTokenToHex(inRoot("launch-dark"))).toBe(ground());
    expect(inRoot("launch-light-mark")).toBe(inRoot("lifting"));
    expect(inRoot("launch-dark-mark")).toBe(
      /--lifting:\s*([^;]+);/.exec(darkBlock!)?.[1]
    );
    expect(darkBlock).not.toContain("--launch");
  });

  it("the browser's bar opens on the light page when the app does", () => {
    expect(read("public/init.js")).toContain(`"${lightGround()}"`);
  });

  it("the PWA manifest installs and splashes on the canvas", () => {
    const manifest = JSON.parse(read("public/manifest.json")) as {
      background_color: string;
      theme_color: string;
    };
    expect(manifest.background_color).toBe(ground());
    expect(manifest.theme_color).toBe(ground());
  });

  it("the browser theme-color matches the manifest", () => {
    const meta = /<meta name="theme-color" content="([^"]+)"/.exec(
      read("index.html")
    );
    expect(meta?.[1]).toBe(ground());
  });

  it("the status bar follows the phone until the app has drawn", () => {
    expect(read("capacitor.config.ts")).toMatch(
      /StatusBar:\s*\{[^}]*style: "DEFAULT"/
    );
  });

  it("Capacitor's splash, status bar and Android window all match", () => {
    const cap = read("capacitor.config.ts");
    const colours = [...cap.matchAll(/backgroundColor:\s*"([^"]+)"/g)].map(
      (m) => m[1]
    );
    expect(colours.length).toBe(3);
    for (const colour of colours) expect(colour).toBe(ground());
  });

  it("no surface still carries the stray purple", () => {
    // #7C6EF6 was never a Tropos colour — the brand purple is #7B72E9.
    for (const file of [
      "capacitor.config.ts",
      "public/manifest.json",
      "index.html",
    ]) {
      expect(read(file).toLowerCase()).not.toContain("#7c6ef6");
    }
  });

  const IMAGESET = "ios/App/App/Assets.xcassets/Splash.imageset";

  it("iOS picks the launch image by the phone's setting", () => {
    const { images } = JSON.parse(read(`${IMAGESET}/Contents.json`)) as {
      images: { filename: string; appearances?: { value: string }[] }[];
    };
    expect(images.map((i) => [i.appearances?.[0].value, i.filename])).toEqual([
      [undefined, "splash-light.png"],
      ["dark", "splash-dark.png"],
    ]);
    // Forcing one style on the app would force one image on everyone.
    expect(read("ios/App/App/Info.plist")).not.toContain(
      "UIUserInterfaceStyle"
    );
  });

  describe.each(["light", "dark"])("the %s launch image", (theme) => {
    const png = PNG.sync.read(
      readFileSync(resolve(repoRoot, IMAGESET, `splash-${theme}.png`))
    );
    const at = (x: number, row: number) => {
      const i = (png.width * row + x) << 2;
      return [png.data[i], png.data[i + 1], png.data[i + 2]] as const;
    };

    it("is painted on that theme's page", () => {
      expect(png.width).toBe(png.height);
      // The storyboard image view is scaleAspectFill, so the corner is
      // always cropped away on a phone, which is exactly why it must be
      // the ground colour and not something decorative.
      const corner = `#${at(0, 0)
        .map((v) => v.toString(16).padStart(2, "0"))
        .join("")}`;
      expect(corner).toBe(theme === "dark" ? ground() : lightGround());
    });

    it("carries the brand mark, centred", () => {
      // The launch image draws the mark's bar alone (the launch animation
      // adds the stem). The bar sits above the centre of the mark's 1024
      // box, which is 22% of the square: this row runs through it at 290 of
      // those 1024, above its notch, where it is whole from end to end.
      const box = png.width * 0.22;
      const row = Math.round((png.height - box) / 2 + (290 / 1024) * box);
      // The purple is far bluer than it is green; neither ground is.
      const painted = (x: number) => {
        const [, g, b] = at(x, row);
        return b - g > 60;
      };

      let left = 0;
      let right = png.width - 1;
      while (left < png.width && !painted(left)) left++;
      while (right > 0 && !painted(right)) right--;
      expect(right).toBeGreaterThan(left);

      // Centred: the two margins agree.
      expect(Math.abs(left - (png.width - 1 - right))).toBeLessThanOrEqual(2);

      // Brand purple, not some other fill.
      const [r, g, b] = at(left + Math.round((right - left) * 0.05), row);
      expect(b).toBeGreaterThan(r);
      expect(r).toBeGreaterThan(g);

      // The mark has to sit in a size band, not at an exact width. The bar
      // is 524/1024 of its box, so the 22% box paints ~11.3% of the square;
      // the band below spans roughly a 0.2-0.24 box. Too small and the
      // phone crop leaves a speck; too large and it loses its padding (the
      // first draft of this asset was 0.26, which fails this).
      const share = (right - left) / png.width;
      expect(share).toBeGreaterThan(0.1);
      expect(share).toBeLessThan(0.125);
    });
  });
});

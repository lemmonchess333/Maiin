/**
 * The iPhone tab bar's icons (`ios/App/App/TroposTabBarPlugin.swift`),
 * drawn from the web bar's own (`src/components/icons/TabIcons.tsx`) into
 * the app's asset catalog: an outline and a filled image for each tab, at
 * 2x and 3x, marked as templates so the bar tints them.
 *
 * Run it after changing an icon. `tabIcons.test.ts` fails until you do,
 * because the manifest beside this file holds a hash of each drawing.
 *
 *   npx tsx --tsconfig tsconfig.app.json scripts/ios/tab-icons.ts
 */
import { createHash } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { TAB_ICON_IMAGES } from "../../src/components/icons/tabIconImages";

/** The image's square in points. The icons are drawn on a 24 grid with
 *  room around them, so a 28 pt square gives a glyph near the 20 pt of
 *  the system's own tab symbols. */
export const TAB_ICON_POINTS = 28;
export const TAB_ICON_SCALES = [2, 3] as const;

const here = dirname(fileURLToPath(import.meta.url));
export const MANIFEST_PATH = join(here, "tab-icons.manifest.json");
export const ASSET_CATALOG = resolve(here, "../../ios/App/App/Assets.xcassets");

export interface TabIconDrawing {
  /** The asset name: `TabHome`, `TabHomeFilled`. */
  name: string;
  /** The SVG at one point to the pixel, black on clear. */
  svg: string;
}

/** Every image the bar needs: each tab's outline, then its filled form. */
export function tabIconDrawings(): TabIconDrawing[] {
  return TAB_ICON_IMAGES.flatMap(([Icon, name]) =>
    [false, true].map((active) => {
      const markup = renderToStaticMarkup(createElement(Icon, { active }));
      const svg = markup
        .replace(
          "<svg ",
          `<svg xmlns="http://www.w3.org/2000/svg" width="${TAB_ICON_POINTS}" height="${TAB_ICON_POINTS}" `
        )
        .replaceAll("currentColor", "#000");
      return { name: active ? `${name}Filled` : name, svg };
    })
  );
}

export function drawingHash(svg: string): string {
  return createHash("sha256").update(svg).digest("hex").slice(0, 16);
}

export interface TabIconManifest {
  points: number;
  images: Record<string, string>;
}

export function tabIconManifest(): TabIconManifest {
  return {
    points: TAB_ICON_POINTS,
    images: Object.fromEntries(
      tabIconDrawings().map(({ name, svg }) => [name, drawingHash(svg)])
    ),
  };
}

export function imageFile(name: string, scale: number): string {
  return `${name}@${scale}x.png`;
}

/** The imageset's Contents.json: 2x and 3x (the app is iPhone only), and
 *  a template, so the bar's tint colours it. */
export function imagesetContents(name: string): string {
  return `${JSON.stringify(
    {
      images: TAB_ICON_SCALES.map((scale) => ({
        filename: imageFile(name, scale),
        idiom: "universal",
        scale: `${scale}x`,
      })),
      info: { author: "xcode", version: 1 },
      properties: { "template-rendering-intent": "template" },
    },
    null,
    2
  )}\n`;
}

async function main(): Promise<void> {
  const { default: sharp } = await import("sharp");
  for (const { name, svg } of tabIconDrawings()) {
    const dir = join(ASSET_CATALOG, `${name}.imageset`);
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    for (const scale of TAB_ICON_SCALES) {
      const png = await sharp(Buffer.from(svg), { density: 72 * scale })
        .png()
        .toBuffer();
      writeFileSync(join(dir, imageFile(name, scale)), png);
    }
    writeFileSync(join(dir, "Contents.json"), imagesetContents(name));
  }
  writeFileSync(
    MANIFEST_PATH,
    `${JSON.stringify(tabIconManifest(), null, 2)}\n`
  );
  console.log(`Drew ${tabIconDrawings().length} tab icons into ${ASSET_CATALOG}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void main();
}

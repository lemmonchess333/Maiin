/**
 * The press kit's logo files, from the app's own mark (`src/lib/brandMark.ts`)
 * and its App Store icon. Run it after the mark changes:
 *
 *   npx tsx scripts/website/pressMarks.ts
 *
 * The lockups keep their letters, which are set as `AuthLockup` sets them,
 * and take the mark afresh.
 */
import { copyFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { MARK_BAR, MARK_STEM, MARK_VIEWBOX } from "../../src/lib/brandMark";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const press = resolve(root, "src/website/press");
const PURPLE = "#7B72E9";

const [, , width, height] = MARK_VIEWBOX.split(" ").map(Number);
const mark = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${MARK_VIEWBOX}" width="${width}" height="${height}" role="img" aria-label="Tropos">
  <path d="${MARK_BAR}" fill="${PURPLE}"/>
  <path d="${MARK_STEM}" fill="${PURPLE}"/>
</svg>
`;
writeFileSync(resolve(press, "tropos-mark.svg"), mark);

/** The mark's place in a lockup, and where the letters start, in pixels. */
const MARK = { left: 40, top: 40, width: 210 };
const LETTERS = 300;

for (const ink of ["ink", "white"]) {
  const file = resolve(press, `tropos-lockup-${ink}.png`);
  const { width: wide = 0, height: high = 0 } = await sharp(file).metadata();
  const letters = await sharp(file)
    .extract({ left: LETTERS, top: 0, width: wide - LETTERS, height: high })
    .toBuffer();
  const drawn = await sharp(Buffer.from(mark), { density: 288 })
    .resize({ width: MARK.width })
    .toBuffer();
  const made = await sharp({
    create: { width: wide, height: high, channels: 4, background: "#0000" },
  })
    .composite([
      { input: drawn, left: MARK.left, top: MARK.top },
      { input: letters, left: LETTERS, top: 0 },
    ])
    .png({ compressionLevel: 9 })
    .toBuffer();
  writeFileSync(file, made);
}

copyFileSync(
  resolve(
    root,
    "ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png"
  ),
  resolve(press, "tropos-app-icon-1024.png")
);

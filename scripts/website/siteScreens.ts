/**
 * Saves the captures of `e2e/screenshots/website.capture.spec.ts` as the
 * site's files: `src/website/screens/<name>.webp`, 786 x 1704, twice an
 * iPhone 16's points.
 *
 *   npx tsx scripts/website/siteScreens.ts
 *
 * Look at each file before committing it. The run's map comes from
 * tiles.openfreemap.org; a capture made without it has an empty map.
 */
import { existsSync } from "node:fs";
import { stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import {
  SCREEN_HEIGHT,
  SCREEN_NAMES,
  SCREEN_WIDTH,
} from "../../src/website/screens/names";

const root = resolve(fileURLToPath(import.meta.url), "../../..");
const only = process.argv.slice(2);

for (const name of SCREEN_NAMES) {
  if (only.length && !only.includes(name)) continue;
  const from = join(root, "screenshots", `website-${name}.png`);
  if (!existsSync(from)) throw new Error(`no capture of ${name}: ${from}`);
  const to = join(root, "src/website/screens", `${name}.webp`);
  await sharp(from)
    .resize(SCREEN_WIDTH, SCREEN_HEIGHT, { fit: "cover", position: "top" })
    .webp({ quality: 82, effort: 6, smartSubsample: true })
    .toFile(to);
  console.log(`${name}: ${Math.round((await stat(to)).size / 1000)} kB`);
}

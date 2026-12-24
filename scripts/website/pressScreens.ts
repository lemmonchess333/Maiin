/**
 * The press kit's app screens, small: what `/press` shows, while each
 * download gives the full file. Run it after the screens are taken again:
 *
 *   npx tsx scripts/website/pressScreens.ts
 */
import { mkdirSync, readdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const SITE = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../src/website"
);
const OUT = resolve(SITE, "press/small");
const FIRST = [
  "home-today.webp",
  "train-week.webp",
  "set-log.webp",
  "run-detail.webp",
  "food-day.webp",
  "muscle-map.webp",
];

mkdirSync(OUT, { recursive: true });
for (const name of new Set([...FIRST, ...readdirSync(OUT)]))
  await sharp(resolve(SITE, "screens", name))
    .resize({ width: 480 })
    .webp({ quality: 72 })
    .toFile(resolve(OUT, name));

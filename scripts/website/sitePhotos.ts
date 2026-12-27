/**
 * Writes the website's photographs from `src/website/photos/manifest.json`:
 * each one cropped to its box and saved as WebP at each of its widths
 * (`<name>-800.webp`), and `sizes.json` beside them, which `SportPhoto`
 * reads for the `srcset` and the picture's shape.
 *
 *   node --import tsx scripts/website/sitePhotos.ts [name …]
 *
 * With names it writes only those. `source` is a file in the repo, or an
 * original under `SITE_PHOTO_ORIGINALS`, a folder outside it: an original
 * is up to 40 MB and is never committed.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const folder = join(root, "src/website/photos");

interface Photo {
  source: string;
  /** Left, top, width and height in the source's pixels. */
  crop?: [number, number, number, number];
  widths: number[];
  /** Multiplies the light, for a source brighter than its neighbours. */
  brightness?: number;
}

type Sizes = Record<string, { ratio: number; widths: number[] }>;

const { photos } = JSON.parse(
  readFileSync(join(folder, "manifest.json"), "utf8")
) as { photos: Record<string, Photo> };
const sizesFile = join(folder, "sizes.json");
const sizes: Sizes = existsSync(sizesFile)
  ? (JSON.parse(readFileSync(sizesFile, "utf8")) as Sizes)
  : {};

function find(source: string): string {
  const places = [root, process.env.SITE_PHOTO_ORIGINALS ?? root];
  const found = places.map((p) => join(p, source)).find((p) => existsSync(p));
  if (!found) throw new Error(`no source picture at ${source}`);
  return found;
}

const asked = process.argv.slice(2);
for (const [name, photo] of Object.entries(photos)) {
  if (asked.length > 0 && !asked.includes(name)) continue;
  let picture = sharp(find(photo.source)).rotate();
  if (photo.crop) {
    const [left, top, width, height] = photo.crop;
    picture = picture.extract({ left, top, width, height });
  }
  if (photo.brightness)
    picture = picture.modulate({ brightness: photo.brightness });
  const { data, info } = await picture.toBuffer({ resolveWithObject: true });
  const widths = photo.widths.filter((w) => w <= info.width);
  for (const width of widths) {
    await sharp(data)
      .resize({ width })
      .webp({ quality: width > 1000 ? 74 : 78, effort: 6 })
      .toFile(join(folder, `${name}-${width}.webp`));
  }
  sizes[name] = {
    ratio: Number((info.width / info.height).toFixed(4)),
    widths,
  };
  console.log(`${name}: ${widths.join(", ")}`);
}
const kept = Object.keys(photos)
  .sort()
  .flatMap((name) => (sizes[name] ? [[name, sizes[name]] as const] : []));
writeFileSync(
  sizesFile,
  `${JSON.stringify(Object.fromEntries(kept), null, 2)}\n`
);

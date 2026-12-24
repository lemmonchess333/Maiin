/**
 * Lifting's drawings, made from the app's own form guides into
 * `src/website/lifting/art/`:
 *
 * - `<lift>-1.webp` and on: the poses of one repetition, cut out of their
 *   black ground in one box, so they stack without a jump. Squat's are
 *   already in `src/website/home/art/`.
 * - `thumb-<id>.webp`: a card cut-out at twice the size a list draws it.
 *
 *   node --import tsx scripts/website/liftArt.ts
 */
import { existsSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { contentBox, cutOut } from "../art/keying";
import { MOVES, SWAPS } from "../../src/website/lifting/figures";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const out = join(root, "src/website/lifting/art");
mkdirSync(out, { recursive: true });

/** Each lift's poses, in the order they are first seen: the rest of its six
 *  frames repeat one of these. */
const POSES = {
  "barbell-row": { frames: [1, 2, 3, 4], width: 900 },
  "db-curl": { frames: [1, 2, 3], width: 480 },
} as const;

for (const [lift, { frames, width }] of Object.entries(POSES)) {
  const cuts = await Promise.all(
    frames.map((n) => cutOut(join(root, `public/form-frames/${lift}/${n}.webp`)))
  );
  const boxes = cuts.map((c) => contentBox(c.rgba, c.width, c.height));
  const left = Math.min(...boxes.map((b) => b.left));
  const top = Math.min(...boxes.map((b) => b.top));
  const right = Math.max(...boxes.map((b) => b.left + b.width));
  const foot = Math.max(...boxes.map((b) => b.top + b.height));
  for (const [i, cut] of cuts.entries()) {
    const file = join(out, `${lift}-${String(i + 1)}.webp`);
    const info = await sharp(cut.rgba, {
      raw: { width: cut.width, height: cut.height, channels: 4 },
    })
      .extract({ left, top, width: right - left, height: foot - top })
      .resize({ width })
      .webp({ quality: 74, alphaQuality: 80, effort: 6 })
      .toFile(file);
    console.log(`${lift}-${String(i + 1)}: ${info.width}x${info.height}, ${String(Math.round(info.size / 1024))} kB`);
  }
}

const thumbs = new Set(Object.keys(MOVES));
for (const swaps of Object.values(SWAPS))
  for (const swap of swaps) thumbs.add(swap.toId);
let bytes = 0;
for (const id of thumbs) {
  const from = join(root, `public/form-art/${id}.webp`);
  if (!existsSync(from)) throw new Error(`no drawing of ${id}`);
  const info = await sharp(from)
    .trim()
    .resize({ width: 176, height: 176, fit: "contain", background: "#0000" })
    .webp({ quality: 76, alphaQuality: 80, effort: 6 })
    .toFile(join(out, `thumb-${id}.webp`));
  bytes += info.size;
}
console.log(`${String(thumbs.size)} thumbs, ${String(Math.round(bytes / 1024))} kB`);

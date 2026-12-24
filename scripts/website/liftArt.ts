/**
 * Lifting's drawings, made from the app's own form guides into
 * `src/website/lifting/art/`:
 *
 * - `<lift>-1.webp` and on: the poses of one repetition, cut out of their
 *   black ground in one box, so they stack without a jump, with the ground
 *   that shows between a leg and the bar cleared too. Squat's go to
 *   `src/website/home/art/`, whose Monday they stand in.
 * - `thumb-<id>.webp`: a card cut-out at twice the size a list draws it,
 *   and `lift-<id>.webp`, the same for the lift being logged.
 *
 *   node --import tsx scripts/website/liftArt.ts
 */
import { existsSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { clearEnclosedBlack, contentBox, cutOut } from "../art/keying";
import { MOVES, SWAPS } from "../../src/website/lifting/figures";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const out = join(root, "src/website/lifting/art");
mkdirSync(out, { recursive: true });

/** Each lift's poses, in the order they are first seen: the rest of its six
 *  frames repeat one of these. */
const POSES = {
  squat: { frames: [1, 2, 3, 4], width: 720, home: true },
  "barbell-row": { frames: [1, 2, 3, 4], width: 900, home: false },
  "db-curl": { frames: [1, 2, 3], width: 480, home: false },
} as const;
const homeArt = join(root, "src/website/home/art");

for (const [lift, { frames, width, home }] of Object.entries(POSES)) {
  const cuts = await Promise.all(
    frames.map((n) =>
      cutOut(join(root, `public/form-frames/${lift}/${n}.webp`))
    )
  );
  const boxes = cuts.map((c) => contentBox(c.rgba, c.width, c.height));
  const left = Math.min(...boxes.map((b) => b.left));
  const top = Math.min(...boxes.map((b) => b.top));
  // The smallest gap is judged at the size it is drawn, as the app's cards'
  // are.
  for (const cut of cuts)
    clearEnclosedBlack(cut.rgba, cut.width, cut.height, 480 / cut.height);
  const right = Math.max(...boxes.map((b) => b.left + b.width));
  const foot = Math.max(...boxes.map((b) => b.top + b.height));
  for (const [i, cut] of cuts.entries()) {
    const file = join(home ? homeArt : out, `${lift}-${String(i + 1)}.webp`);
    const info = await sharp(cut.rgba, {
      raw: { width: cut.width, height: cut.height, channels: 4 },
    })
      .extract({ left, top, width: right - left, height: foot - top })
      .resize({ width })
      .webp({ quality: 74, alphaQuality: 80, effort: 6 })
      .toFile(file);
    console.log(
      `${lift}-${String(i + 1)}: ${info.width}x${info.height}, ${String(Math.round(info.size / 1024))} kB`
    );
  }
}

/** The lifts of the session a visitor logs. */
const SESSION = ["squat", "bench-press", "pull-ups", "romanian-deadlift"];

const thumbs = new Set([...Object.keys(MOVES), ...SESSION]);
for (const swaps of Object.values(SWAPS))
  for (const swap of swaps) thumbs.add(swap.toId);
let bytes = 0;
for (const id of thumbs) {
  const drawing = join(root, `public/form-art/${id}.webp`);
  if (!existsSync(drawing)) throw new Error(`no drawing of ${id}`);
  const file = async (name: string, size: number, quality: number) => {
    const info = await sharp(drawing)
      .trim()
      .resize({
        width: size,
        height: size,
        fit: "contain",
        background: "#0000",
      })
      .webp({ quality, alphaQuality: 80, effort: 6 })
      .toFile(join(out, `${name}-${id}.webp`));
    return info.size;
  };
  bytes += await file("thumb", 176, 76);
  if (SESSION.includes(id)) bytes += await file("lift", 640, 74);
}
console.log(
  `${String(thumbs.size)} thumbs, ${String(Math.round(bytes / 1024))} kB`
);

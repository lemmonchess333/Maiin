/**
 * Turn a lift's two clips from gemini-video.py into the small video its
 * form guide plays.
 *
 *   npx tsx scripts/art/form-clip.ts --id front-squat \
 *     --down down.mp4 --up up.mp4
 *
 * The clips run between two reviewed form frames, there and back, so the
 * rep reaches both ends the guide's steps describe. Give one of them alone
 * and it is played back the other way for the other half: a controlled rep
 * looks the same both ways, the ends meet exactly, and only one clip is
 * paid for. The two are joined into one round (the frames where they meet
 * are drawn once), every second frame is kept, and the round plays at FPS:
 * about 3.6 seconds, a controlled rep.
 *
 * The figure is drawn on black and the guide's stage is not quite black,
 * so everything darker than the stage is lifted to the stage's own colour
 * here. The still drawings do that with a blend mode, which iOS does not
 * promise for a video. A key frame every 6 lets a drag through the rep
 * land on any frame quickly.
 *
 * Writes public/form-art/clips/<id>.mp4 and
 * docs/exercise-art/motion/<id>/clip.json. Then run
 * scripts/art/form-motion.ts, which lays it over the guide's drawings.
 */
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { FORM_CLIP_STAGE } from "../../src/lib/formMotion";

const ROOT = resolve(import.meta.dirname, "..", "..");
const FPS = 20;
/** The stage is at most 360 pt: this is sharp on it, and no more. */
const SCALE = 0.75;
/** A pixel brighter than this is part of the drawing, not the backdrop. */
const DRAWN = 40;
const MARGIN = 8;

const { values } = parseArgs({
  options: {
    id: { type: "string" },
    down: { type: "string" },
    up: { type: "string" },
  },
});
const { id, down, up } = values;
const given = [down, up].filter((clip) => clip !== undefined);
if (!id || given.length === 0)
  throw new Error("--id and --down or --up (or both) are required");
if (!/^[a-z0-9-]+$/.test(id)) throw new Error("--id: a-z, 0-9 and -");

const run = (tool: string, args: string[]) =>
  execFileSync(tool, args, { maxBuffer: 2 ** 31 - 1 });

function frames(clip: string) {
  const [w, h] = run("ffprobe", [
    ...["-v", "error", "-select_streams", "v:0"],
    ...["-show_entries", "stream=width,height", "-of", "csv=p=0", clip],
  ])
    .toString()
    .trim()
    .split(",")
    .map(Number);
  const raw = run("ffmpeg", [
    ...["-v", "error", "-i", clip, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
  ]);
  const size = w * h * 3;
  return {
    w,
    h,
    list: Array.from({ length: raw.length / size }, (_, i) =>
      raw.subarray(i * size, (i + 1) * size)
    ),
  };
}

const read = given.map(frames);
const { w, h } = read[0];
if (read.some((clip) => clip.w !== w || clip.h !== h))
  throw new Error("the clips differ in size");
const there = down ? read[0].list : [...read[0].list].reverse();
const back = up ? read[read.length - 1].list : [...read[0].list].reverse();
// The second clip starts where the first ends and ends where it started.
const round = [...there, ...back.slice(1, -1)].filter((_, i) => i % 2 === 0);

let [x0, y0, x1, y1] = [w, h, 0, 0];
for (const frame of round)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 3;
      if (Math.max(frame[p], frame[p + 1], frame[p + 2]) < DRAWN) continue;
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
x0 = Math.max(0, x0 - MARGIN);
y0 = Math.max(0, y0 - MARGIN);
x1 = Math.min(w, x1 + 1 + MARGIN);
y1 = Math.min(h, y1 + 1 + MARGIN);
const even = (n: number) => Math.round((n * SCALE) / 2) * 2;
const [width, height] = [even(x1 - x0), even(y1 - y0)];

const src = `form-art/clips/${id}.mp4`;
const out = join(ROOT, "public", src);
mkdirSync(join(ROOT, "public/form-art/clips"), { recursive: true });
const work = mkdtempSync(join(tmpdir(), "form-clip-"));
try {
  const raw = join(work, "round.rgb");
  writeFileSync(raw, Buffer.concat(round));
  const [r, g, b] = FORM_CLIP_STAGE;
  run("ffmpeg", [
    ...["-y", "-v", "error", "-f", "rawvideo", "-pix_fmt", "rgb24"],
    ...["-s", `${w}x${h}`, "-r", `${FPS}`, "-i", raw, "-an", "-vf"],
    [
      `crop=${x1 - x0}:${y1 - y0}:${x0}:${y0}`,
      `scale=${width}:${height}:flags=lanczos`,
      `lutrgb=r='max(val,${r})':g='max(val,${g})':b='max(val,${b})'`,
      "scale=out_color_matrix=bt709:out_range=tv",
      "format=yuv420p",
    ].join(","),
    ...["-c:v", "libx264", "-profile:v", "high", "-preset", "veryslow"],
    ...["-crf", "26", "-g", "6", "-keyint_min", "6", "-sc_threshold", "0"],
    ...["-colorspace", "bt709", "-color_primaries", "bt709"],
    ...["-color_trc", "bt709", "-color_range", "tv"],
    ...["-fflags", "+bitexact", "-flags:v", "+bitexact"],
    ...["-movflags", "+faststart", out],
  ]);
} finally {
  rmSync(work, { recursive: true, force: true });
}

const bytes = readFileSync(out);
const dir = join(ROOT, "docs/exercise-art/motion", id);
mkdirSync(dir, { recursive: true });
writeFileSync(
  join(dir, "clip.json"),
  `${JSON.stringify(
    {
      src,
      frames: round.length,
      fps: FPS,
      width,
      height,
      sha256: createHash("sha256").update(bytes).digest("hex"),
    },
    null,
    2
  )}\n`
);
console.log(
  `${id}: ${round.length} frames, ${width}x${height}, ${Math.round(bytes.length / 1000)} KB`
);

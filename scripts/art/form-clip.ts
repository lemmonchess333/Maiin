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
 * are drawn once), every second frame is kept, and the round plays at 20
 * frames a second: about 3.6 seconds, a controlled rep.
 *
 * A lift with more than two positions gives its clips in order with
 * --part, and ":back" on one plays it the other way. Mountain climbers
 * drives each knee in from the same plank, two clips and four parts:
 *
 *   npx tsx scripts/art/form-clip.ts --id mountain-climbers --every 4 \
 *     --part near.mp4 --part far.mp4 --part far.mp4:back \
 *     --part near.mp4:back --start 40
 *
 * --every keeps one frame in so many, so a longer round is still one rep
 * long. --start is the frame of the joined clips the round begins on: the
 * card's drawing, which the guide shows before the video.
 *
 * "@from-to" on a part keeps only those frames of it, counted from 0: a clip
 * often waits before it moves and after it arrives. A walk does not go there
 * and back, so its round is one stretch of a clip whose first and last frames
 * match, --times over, at the clip's own pace or near it (--fps, 20 unless
 * given):
 *
 *   npx tsx scripts/art/form-clip.ts --id treadmill --every 1 --fps 28 \
 *     --part walk.mp4@13-56 --times 2 --start 37
 *
 * --scale is how much of the clip's size is kept, three quarters unless
 * given: a clip is 720 pixels high and its figure sits small in it. A rep
 * drawn again from an old flipbook (form-sharpen.py) is already cut to the
 * figure, so it keeps all of it.
 *
 * The figure is drawn on black and the guide's stage is not quite black,
 * so everything darker than the stage is lifted to the stage's own colour
 * here. The still drawings do that with a blend mode, which iOS does not
 * promise for a video. A key frame every 6 lets a drag through the rep
 * land on any frame quickly.
 *
 * --hold is for a hold, where the figure only breathes. Its few pixels of
 * movement are lost between key frames that close: the picture stands still
 * for five frames and jumps on the sixth. So a hold has one key frame a step
 * and a finer picture, and is half the size for it.
 *
 * --breath is for a hold with a way into it, and says how many of the
 * round's last frames are one breath in the held position. The guide plays
 * up to it once and then repeats the breath, since going round again would
 * make reps of a hold. It packs as --hold does.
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
/** A pixel brighter than this is part of the drawing, not the backdrop. */
const DRAWN = 40;
const MARGIN = 8;
/** x264 drops a change this small as noise unless told not to. */
const KEEP_SMALL_MOVES =
  "fast-pskip=0:dct-decimate=0:deadzone-inter=6:deadzone-intra=6";

const { values } = parseArgs({
  options: {
    id: { type: "string" },
    down: { type: "string" },
    up: { type: "string" },
    part: { type: "string", multiple: true },
    every: { type: "string", default: "2" },
    start: { type: "string", default: "0" },
    times: { type: "string", default: "1" },
    fps: { type: "string", default: "20" },
    hold: { type: "boolean", default: false },
    breath: { type: "string", default: "0" },
    scale: { type: "string", default: "0.75" },
  },
});
const { id, down, up } = values;
const [every, start, times, fps, breath] = [
  values.every,
  values.start,
  values.times,
  values.fps,
  values.breath,
].map(Number);
const scale = Number(values.scale);
if (!(scale > 0 && scale <= 1)) throw new Error("--scale: above 0, up to 1");
const hold = values.hold || breath > 0;
if (![every, times, fps].every((n) => Number.isInteger(n) && n > 0))
  throw new Error("--every, --times and --fps are whole numbers from 1");
const BACK = ":back";
/** The round's clips in order. One half alone comes back the way it went. */
const parts =
  values.part ??
  [down ?? (up && up + BACK), up ?? (down && down + BACK)].filter(
    (part) => part !== undefined
  );
if (!id || parts.length === 0)
  throw new Error("--id and --down, --up or --part are required");
if (!/^[a-z0-9-]+$/.test(id)) throw new Error("--id: a-z, 0-9 and -");

const steps = parts.map((part) => {
  const [, clip, from, to, back] = part.match(
    /^(.+?)(?:@(\d+)-(\d+))?(:back)?$/
  )!;
  return {
    clip,
    from: Number(from ?? 0),
    to: to === undefined ? undefined : Number(to),
    back: back !== undefined,
  };
});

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

const clips = new Map<string, ReturnType<typeof frames>>();
for (const { clip } of steps)
  if (!clips.has(clip)) clips.set(clip, frames(clip));
const [{ w, h }] = clips.values();
if ([...clips.values()].some((clip) => clip.w !== w || clip.h !== h))
  throw new Error("the clips differ in size");
// Each part starts where the one before it ends, and the last ends where
// the first starts, so each gives up its last frame.
const once = steps.flatMap(({ clip, from, to, back }) => {
  const { list } = clips.get(clip)!;
  const last = to ?? list.length - 1;
  if (from >= last || last >= list.length)
    throw new Error(`${clip}: frames 0 to ${list.length - 1}`);
  const part = list.slice(from, last + 1);
  return (back ? part.reverse() : part).slice(0, -1);
});
const joined = Array.from({ length: times }, () => once).flat();
if (!Number.isInteger(start) || start < 0 || start >= joined.length)
  throw new Error(`--start: 0 to ${joined.length - 1}`);
const round = [...joined.slice(start), ...joined.slice(0, start)].filter(
  (_, i) => i % every === 0
);

if (!Number.isInteger(breath) || breath < 0 || breath >= round.length)
  throw new Error(`--breath: 0 to ${round.length - 1}`);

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
const even = (n: number) => Math.round((n * scale) / 2) * 2;
const [width, height] = [even(x1 - x0), even(y1 - y0)];

const src = `form-art/clips/${id}.mp4`;
const out = join(ROOT, "public", src);
mkdirSync(join(ROOT, "public/form-art/clips"), { recursive: true });
const work = mkdtempSync(join(tmpdir(), "form-clip-"));
try {
  const raw = join(work, "round.rgb");
  writeFileSync(raw, Buffer.concat(round));
  const [r, g, b] = FORM_CLIP_STAGE;
  const gap = `${hold ? Math.round(round.length / 6) : 6}`;
  // The breath starts on a key frame: the guide goes back there each time.
  const back = breath ? [`${(round.length - breath) / fps}`] : [];
  run("ffmpeg", [
    ...["-y", "-v", "error", "-f", "rawvideo", "-pix_fmt", "rgb24"],
    ...["-s", `${w}x${h}`, "-r", `${fps}`, "-i", raw, "-an", "-vf"],
    [
      `crop=${x1 - x0}:${y1 - y0}:${x0}:${y0}`,
      `scale=${width}:${height}:flags=lanczos`,
      `lutrgb=r='max(val,${r})':g='max(val,${g})':b='max(val,${b})'`,
      "scale=out_color_matrix=bt709:out_range=tv",
      "format=yuv420p",
    ].join(","),
    ...["-c:v", "libx264", "-profile:v", "high", "-preset", "veryslow"],
    ...["-crf", hold ? "17" : "26"],
    ...["-g", gap, "-keyint_min", gap, "-sc_threshold", "0"],
    ...back.flatMap((at) => ["-force_key_frames", at]),
    ...(hold ? ["-x264-params", KEEP_SMALL_MOVES] : []),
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
      ...(breath && { breath }),
      fps,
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

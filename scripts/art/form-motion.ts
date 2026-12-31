/**
 * Fit each lift's moving rep, a video (form-clip.ts) or an older flipbook
 * (hero-motion.ts), to its six form-guide frames, so the form guide can
 * play the rep and still stop on the drawing a step is about, without the
 * figure moving or changing size between the two.
 *
 *   npx tsx scripts/art/form-motion.ts [--review out.png]
 *
 * For every one it finds, against the six drawings the guide shows:
 *
 * - `box`: where a frame of it sits on the guide's square stage, as shares
 *   of the stage. It was made from these drawings and scaled, so one scale
 *   and one offset put it back.
 * - `beats`: which of its frames shows each of the guide's six positions,
 *   in order round the loop.
 *
 * Writes src/lib/formMotion.data.ts. --review draws every lift's six
 * frames over the moving frames chosen for them: look at it before
 * committing.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import sharp, { type OverlayOptions } from "sharp";
import { FORM_ART_CUTOUTS } from "../../src/lib/formArtCutouts.data";
import { getFormBeats } from "../../src/lib/formGuides";
import { FORM_CLIP_STAGE } from "../../src/lib/formMotion";
import { formatGenerated } from "./format-generated";

const ROOT = resolve(import.meta.dirname, "..", "..");
const { values } = parseArgs({ options: { review: { type: "string" } } });

/** A hold: the figure breathes while the guide's six steps pass, a sixth of
 *  the clip each, and each step's frame is the middle of its sixth. The clip
 *  starts on the third, the held drawing the card shows. */
const HOLD = [189, 231, 21, 63, 105, 147];

/** A hold that is lifted into, once: the round starts and ends held, which is
 *  the fourth step, and the breath the guide repeats comes after it. The
 *  first step is a second before the lift, the second half way up, the third
 *  at the top, the fifth half way down and the last at the bottom. */
const LIFTED_HOLD = [99, 154, 189, 0, 29, 62];

/** Beats read by eye, where laying the drawing over the frames cannot find
 *  them: the skipping rope is a line too thin to weigh against the body, the
 *  swimmer's arms pass the steps' places on a path of their own, and the
 *  drawings of the two machines with moving handles keep the pedals still.
 *  The sled's three pushing strides look alike to it. */
const BEATS_BY_EYE: Readonly<Record<string, readonly number[]>> = {
  "assault-bike": [0, 11, 27, 30, 42, 60],
  elliptical: [78, 84, 105, 0, 16, 23],
  "jump-rope": [0, 22, 35, 41, 53, 64],
  "l-sit": LIFTED_HOLD,
  // As LIFTED_HOLD, held on the fifth step. The knees leave the floor under
  // "Extend and lift" and return under "Lower knees".
  plank: [72, 100, 168, 186, 0, 44],
  "side-plank": HOLD,
  "sled-push-pull": [0, 50, 106, 238, 283, 337],
  "superman-hold": LIFTED_HOLD,
  swimming: [31, 46, 0, 10, 17, 22],
  "weighted-plank": HOLD,
};

/** Fitted on all six of those steps. Half way round, the sled is in the middle
 *  of a stride that none of its drawings shows, and a guess at the nearest one
 *  made the video 2% too small. */
const FIT_ON_BEATS: ReadonlySet<string> = new Set(["sled-push-pull"]);

/** Side of the square the comparison is made on, in pixels. */
const SIDE = 200;

interface Meta {
  src: string;
  frames: number;
  frameWidth: number;
  frameHeight: number;
  cols: number;
}
/** What form-clip.ts writes beside a video. */
interface Video {
  src: string;
  frames: number;
  /** How many of the frames, at the end, are a hold's repeated breath. */
  breath?: number;
  fps: number;
  width: number;
  height: number;
}
/** A lift's moving frames, whichever way they are kept. */
interface Moving {
  /** In one round: a hold's breath comes after it. */
  frames: number;
  frameWidth: number;
  frameHeight: number;
  grey: Grey[];
  /** One frame as a picture on black, for the review. */
  picture: (frame: number) => Promise<Buffer>;
  video?: Video;
}
interface Grey {
  data: Float32Array;
  w: number;
  h: number;
}
interface Fit {
  scale: number;
  x: number;
  y: number;
}

/** A form frame as the guide's stage shows it: contained in a square. */
async function still(file: string): Promise<Grey> {
  const data = await sharp(file)
    .flatten({ background: "#000" })
    .greyscale()
    .resize(SIDE, SIDE, { fit: "contain", background: "#000" })
    .raw()
    .toBuffer();
  return { data: Float32Array.from(data), w: SIDE, h: SIDE };
}

async function flipbook(meta: Meta): Promise<Moving> {
  const file = join(ROOT, "public", meta.src);
  const { data, info } = await sharp(file)
    .flatten({ background: "#000" })
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { frameWidth: w, frameHeight: h, cols } = meta;
  const at = (i: number) => ({
    left: (i % cols) * w,
    top: Math.floor(i / cols) * h,
  });
  const grey = Array.from({ length: meta.frames }, (_, i) => {
    const frame = new Float32Array(w * h);
    const { left, top } = at(i);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        frame[y * w + x] = data[(top + y) * info.width + left + x];
    return { data: frame, w, h };
  });
  return {
    ...meta,
    grey,
    picture: (i) =>
      sharp(file)
        .extract({ ...at(i), width: w, height: h })
        .png()
        .toBuffer(),
  };
}

function video(meta: Video): Moving {
  const { width: w, height: h } = meta;
  const raw = execFileSync(
    "ffmpeg",
    [
      ...["-v", "error", "-i", join(ROOT, "public", meta.src)],
      ...["-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
    ],
    { maxBuffer: 2 ** 31 - 1 }
  );
  // Back onto black: a video is drawn on the guide's stage.
  const floor = Math.max(...FORM_CLIP_STAGE) + 1;
  const size = w * h * 3;
  if (raw.length !== size * meta.frames)
    throw new Error(`${meta.src}: not ${meta.frames} frames of ${w}x${h}`);
  const grey = Array.from({ length: meta.frames }, (_, i) => {
    const frame = new Float32Array(w * h);
    for (let p = 0, at = i * size; p < frame.length; p++, at += 3) {
      const value = 0.299 * raw[at] + 0.587 * raw[at + 1] + 0.114 * raw[at + 2];
      frame[p] = value <= floor ? 0 : value;
    }
    return { data: frame, w, h };
  });
  return {
    frames: meta.frames - (meta.breath ?? 0),
    frameWidth: w,
    frameHeight: h,
    grey,
    picture: (i) =>
      sharp(raw.subarray(i * size, (i + 1) * size), {
        raw: { width: w, height: h, channels: 3 },
      })
        .png()
        .toBuffer(),
    video: meta,
  };
}

function bounds({ data, w, h }: Grey) {
  let [x0, y0, x1, y1] = [w, h, 0, 0];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (data[y * w + x] > 70) {
        x0 = Math.min(x0, x);
        y0 = Math.min(y0, y);
        x1 = Math.max(x1, x);
        y1 = Math.max(y1, y);
      }
  return { x0, y0, x1, y1 };
}

/** Mean difference between a stage and a moving frame laid on it. */
function difference(stage: Grey, frame: Grey, fit: Fit): number {
  let sum = 0;
  for (let y = 0; y < SIDE; y++) {
    const v = (y + 0.5 - fit.y) / fit.scale - 0.5;
    const v0 = Math.floor(v);
    for (let x = 0; x < SIDE; x++) {
      const u = (x + 0.5 - fit.x) / fit.scale - 0.5;
      const u0 = Math.floor(u);
      let value = 0;
      if (u0 >= 0 && v0 >= 0 && u0 < frame.w - 1 && v0 < frame.h - 1) {
        const [fu, fv] = [u - u0, v - v0];
        const at = v0 * frame.w + u0;
        value =
          (1 - fv) * ((1 - fu) * frame.data[at] + fu * frame.data[at + 1]) +
          fv *
            ((1 - fu) * frame.data[at + frame.w] +
              fu * frame.data[at + frame.w + 1]);
      }
      sum += Math.abs(value - stage.data[y * SIDE + x]);
    }
  }
  return sum / (SIDE * SIDE);
}

/** The one scale and offset that lays both ends of the rep on their
 *  drawings: started from the figures' own boxes, then walked downhill. */
function fitTo(pairs: [Grey, Grey][]): Fit {
  const [stage, frame] = pairs[0];
  const [a, b] = [bounds(stage), bounds(frame)];
  const scale = (a.y1 - a.y0 + 1) / (b.y1 - b.y0 + 1);
  let best: Fit = { scale, x: a.x0 - b.x0 * scale, y: a.y0 - b.y0 * scale };
  const cost = (fit: Fit) =>
    pairs.reduce((sum, [s, f]) => sum + difference(s, f, fit), 0);
  let low = cost(best);
  for (let step = 4; step > 0.03; step /= 2) {
    for (let moved = true; moved;) {
      moved = false;
      for (const [ds, dx, dy] of [
        [1, 0, 0],
        [-1, 0, 0],
        [0, 1, 0],
        [0, -1, 0],
        [0, 0, 1],
        [0, 0, -1],
      ]) {
        // A change of scale holds the figure's middle where it is.
        const s = best.scale * (1 + (ds * step) / SIDE);
        const middle = (at: number) => (SIDE / 2 - at) / best.scale;
        const next: Fit = {
          scale: s,
          x: SIDE / 2 - middle(best.x) * s + dx * step,
          y: SIDE / 2 - middle(best.y) * s + dy * step,
        };
        const c = cost(next);
        if (c < low - 1e-6) {
          [low, best, moved] = [c, next, true];
        }
      }
    }
  }
  return best;
}

/** The six frames that look most like the six positions and come in their
 *  order round the loop, spread out where a hold looks the same all along. */
function assign(costs: number[][], frames: number): number[] {
  const even = frames / costs.length;
  // The same pull towards even spacing however many frames a rep has: it
  // was set on the flipbooks' 34.
  const pull = 0.012 * (34 / frames) ** 2;
  let best: { total: number; at: number[] } | null = null;
  for (let first = 0; first < frames; first++) {
    let row = new Map([[first, { total: costs[0][first], at: [first] }]]);
    for (let beat = 1; beat < costs.length; beat++) {
      const next: typeof row = new Map();
      for (const [k, path] of row)
        for (let j = k + 2; j < first + frames - 1; j++) {
          const total =
            path.total + costs[beat][j % frames] + pull * (j - k - even) ** 2;
          const known = next.get(j);
          if (!known || total < known.total)
            next.set(j, { total, at: [...path.at, j] });
        }
      row = next;
    }
    for (const [k, path] of row) {
      const total = path.total + pull * (first + frames - k - even) ** 2;
      if (!best || total < best.total) best = { total, at: path.at };
    }
  }
  return best!.at.map((k) => k % frames);
}

/** Side of one picture in the review, in pixels. */
const CELL = 170;

/** A lift's row of the review: the six drawings, the frames chosen, and the
 *  two laid over each other (red the drawing alone, green the moving frame
 *  alone). Drawn as each lift is placed, so its frames can go: all of them
 *  held to the end is more memory than a machine has. */
async function reviewRow(
  r: number,
  drawings: string[],
  box: number[],
  beats: readonly number[],
  moving: Moving
): Promise<OverlayOptions[]> {
  const layers: OverlayOptions[] = [];
  for (let i = 0; i < 6; i++) {
    const drawn = await sharp(join(ROOT, "public", drawings[i]))
      .flatten({ background: "#000" })
      .resize(CELL, CELL, { fit: "contain", background: "#000" })
      .png()
      .toBuffer();
    const k = beats[i];
    const w = Math.round(box[2] * CELL);
    const h = Math.round(box[3] * CELL);
    const cut = await sharp(await moving.picture(k))
      .resize(w, h, { fit: "fill" })
      .png()
      .toBuffer();
    // Laid on a bigger canvas first: a box may start outside the stage.
    const played = await sharp({
      create: {
        width: CELL * 3,
        height: CELL * 3,
        channels: 3,
        background: "#000",
      },
    })
      .composite([
        {
          input: cut,
          left: CELL + Math.round(box[0] * CELL),
          top: CELL + Math.round(box[1] * CELL),
        },
      ])
      .png()
      .toBuffer()
      .then((big) =>
        sharp(big)
          .extract({ left: CELL, top: CELL, width: CELL, height: CELL })
          .png()
          .toBuffer()
      );
    const [a, b] = await Promise.all(
      [drawn, played].map((png) => sharp(png).greyscale().raw().toBuffer())
    );
    const over = Buffer.alloc(CELL * CELL * 3);
    for (let p = 0; p < CELL * CELL; p++) {
      over[p * 3] = a[p];
      over[p * 3 + 1] = b[p];
      over[p * 3 + 2] = Math.min(a[p], b[p]);
    }
    const overlay = await sharp(over, {
      raw: { width: CELL, height: CELL, channels: 3 },
    })
      .png()
      .toBuffer();
    layers.push(
      { input: drawn, left: i * CELL, top: r * CELL },
      { input: played, left: (6 + i) * CELL, top: r * CELL },
      { input: overlay, left: (12 + i) * CELL, top: r * CELL }
    );
  }
  return layers;
}

const dir = resolve(ROOT, "docs/exercise-art/motion");
const rows: string[] = [];
const review: OverlayOptions[] = [];
const ids = readdirSync(dir, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();
for (const id of ids) {
  const source = FORM_ART_CUTOUTS[id]?.source;
  // The drawings the guide shows, which a redraw moves to a dated folder.
  const drawings = getFormBeats(id)?.map((beat) => beat.image!) ?? [];
  const card = drawings.indexOf(source ?? "");
  if (card < 0) {
    console.log(`${id.padEnd(24)} not a lift`);
    continue;
  }
  const read = (name: string) =>
    JSON.parse(readFileSync(join(dir, id, name), "utf8"));
  // A lift with both plays the video: twice the frames, a quarter the size.
  const moving = existsSync(join(dir, id, "clip.json"))
    ? video(read("clip.json"))
    : await flipbook(read("frames.json"));
  const stills = await Promise.all(
    drawings.map((path) => still(join(ROOT, "public", path)))
  );
  const frames = moving.grey;
  // The rep starts on the card's drawing. Its other end is about half
  // way round: the drawing it lies on best there is the second pair.
  const rough = fitTo([[stills[card], frames[0]]]);
  const turn = frames[Math.round(moving.frames / 2)];
  const ends = stills
    .map((s, i) => ({ i, d: difference(s, turn, rough) }))
    .sort((a, b) => a.d - b.d);
  const fit = fitTo(
    FIT_ON_BEATS.has(id)
      ? stills.map((s, i) => [s, frames[BEATS_BY_EYE[id][i]]])
      : [
          [stills[card], frames[0]],
          [stills[ends[0].i], turn],
        ]
  );
  const costs = stills.map((s) => frames.map((f) => difference(s, f, fit)));
  const beats = BEATS_BY_EYE[id] ?? assign(costs, moving.frames);
  const box = [
    fit.x / SIDE,
    fit.y / SIDE,
    (moving.frameWidth * fit.scale) / SIDE,
    (moving.frameHeight * fit.scale) / SIDE,
  ].map((n) => Math.round(n * 1e4) / 1e4);
  const { src, fps, breath } = moving.video ?? {};
  const clip = src
    ? `, video: { src: ${JSON.stringify(src)}, frames: ${moving.frames}, ${breath ? `breath: ${breath}, ` : ""}fps: ${fps} }`
    : "";
  if (values.review)
    review.push(
      ...(await reviewRow(rows.length, drawings, box, beats, moving))
    );
  rows.push(
    `  ${JSON.stringify(id)}: { box: { left: ${box[0]}, top: ${box[1]}, width: ${box[2]}, height: ${box[3]} }, beats: [${beats.join(", ")}]${clip} },`
  );
  console.log(
    `${id.padEnd(24)} beats ${beats.join(" ").padEnd(20)} off by ${beats
      .map((k, i) => costs[i][k].toFixed(1))
      .join(" ")}`
  );
}

const file = resolve(ROOT, "src/lib/formMotion.data.ts");
writeFileSync(
  file,
  await formatGenerated(
    file,
    `/* GENERATED by scripts/art/form-motion.ts from the moving reps and the
   form frames. Do not edit by hand: re-run the script when either changes. */

/** How a lift's moving rep lies on the form guide's stage. */
export interface FormMotionFit {
  /** Its frame on the square stage, as shares of the stage's side. */
  box: { left: number; top: number; width: number; height: number };
  /** The frame showing each of the guide's six positions. */
  beats: readonly number[];
  /** The video it plays; without one, its flipbook in heroMotion.data.ts.
   *  A hold's has a breath after the round (\`FormMotion.breath\`). */
  video?: { src: string; frames: number; breath?: number; fps: number };
}

export const FORM_MOTION: Readonly<Record<string, FormMotionFit>> = {
${rows.join("\n")}
};
`
  )
);

if (values.review)
  await sharp({
    create: {
      width: CELL * 18,
      height: CELL * rows.length,
      channels: 3,
      background: "#000",
    },
  })
    .composite(review)
    .png()
    .toFile(values.review);

/**
 * What the film says over its picture: the flight's own head and foot
 * (`FlightHead`, `FlightFoot`), set for a story. They are drawn on a canvas,
 * which wraps nothing, keeps no figures in line and falls back without a
 * word where a face has not loaded.
 */
import { MARK_BAR, MARK_STEM } from "@/lib/brandMark";
import { clamp, mix } from "./curves";
import { frameFor, type FlightFrame } from "./framing";
import { LINE } from "./light";
import type { FlightCaption } from "./moments";
import {
  outlineOf,
  SHAPE_AHEAD,
  SHAPE_LABELS,
  SHAPE_TALL,
  type RunShape,
  type ShapePart,
} from "./shape";

/** The film is laid out as the screen of a small phone and drawn two or
 *  three times that size, so its line and its words are a phone's. */
export const FILM_BOX = { width: 360, height: 640 } as const;

export interface FilmWords {
  title: string;
  /** The day it was run, for a run that says. */
  day: string | null;
  distanceValue: string;
  distanceUnit: string;
  /** `flightFigureScale` of the run's whole distance. */
  figureScale: number;
  /** What is worth saying at this moment, and how far it has faded in. */
  caption: FlightCaption | null;
  captionStrength: number;
  /** 1 while the distance counts, each digit in as much room, and 0 once it
   *  stands still and is set as the face has it. */
  counting: number;
  /** The time, pace and climb, each with what it is, and how far it has
   *  come in. */
  figures: { figure: string; label: string; strength: number }[];
  /** How far along the run it is, 0 to 1, and the run as a shape. */
  progress: number;
  shape: RunShape;
  parts: readonly ShapePart[];
  /** Whose map it is. */
  creditText: string;
}

const FACE = "Barlow, ui-sans-serif, system-ui, sans-serif";
const INK = "#F4F4F5";
const MUTED = "#E4E4E9CC";
/** The stage's own colour (`--stage`), this strong. */
const stage = (strength: number) =>
  `#111113${Math.round(strength * 255)
    .toString(16)
    .padStart(2, "0")}`;

/** Clear of the edges a phone rounds off, and at the top of what a story
 *  lays over it: whose it is, and the way out. */
const SIDE = 28;
const WIDE = FILM_BOX.width - 2 * SIDE;
const HEAD = { top: 56, line: 22, day: 19, fade: 60, dark: 0.5 };
const BRAND = { mark: 13, gap: 6, room: 84 };
/** Down from the top, each line's own foot. */
const FOOT = {
  caption: 428,
  distance: 502,
  figures: 526,
  shape: 534,
  small: 589,
  smallLine: 11,
  fade: 56,
};
const CAPTION_TOP = FOOT.caption - 18;
const SIZE = { title: 18, day: 14, caption: 19, distance: 84, unit: 20 };
const FIGURE = { size: 15, gap: 18 };
const SMALL = 9.5;

const font = (weight: number, px: number) => `${weight} ${px}px ${FACE}`;
/** Every weight the words are in, for a canvas to have before it draws. */
export const FILM_FACES = [500, 600, 700].map((weight) => font(weight, 20));

type Ctx = CanvasRenderingContext2D;

/** `text` in lines no wider than `width`: at the spaces, or inside a word
 *  that is a line by itself. What `most` lines cannot hold is said to be
 *  left out. */
function linesOf(ctx: Ctx, text: string, width: number, most = Infinity) {
  const fits = (line: string) => ctx.measureText(line).width <= width;
  const lines: string[] = [];
  let line = "";
  const words = text.split(/\s+/).flatMap((word) => {
    if (fits(word)) return [word];
    const pieces: string[] = [];
    let piece = "";
    for (const letter of word) {
      if (piece && !fits(piece + letter)) {
        pieces.push(piece);
        piece = "";
      }
      piece += letter;
    }
    return [...pieces, piece];
  });
  for (const word of words) {
    const longer = line ? `${line} ${word}` : word;
    if (fits(longer)) line = longer;
    else {
      lines.push(line);
      line = word;
    }
  }
  lines.push(line);
  if (lines.length <= most) return lines;
  let last = lines[most - 1];
  while (last && !fits(`${last}…`)) last = last.slice(0, -1).trimEnd();
  return [...lines.slice(0, most - 1), `${last}…`];
}

/** A figure with as much room for each of its digits, so a count does not
 *  shake as it goes. The face has figures cut for that, narrower than its 4,
 *  and a canvas has no way to ask for them: the room is between the two.
 *  `counting` is how much of that each keeps, 0 to 1. The first stands at the
 *  very edge, whatever it is: a 1 in the middle of its room was a margin of
 *  its own. Beside another digit it has half its room after it, as they do:
 *  with all of it, "10.08" read as "1 0.08".
 *  Returns where it ends. */
function drawFigure(
  ctx: Ctx,
  text: string,
  x: number,
  y: number,
  { tight = 0, counting = 1 } = {}
) {
  const wide = (s: string) => ctx.measureText(s).width;
  const widths = [..."0123456789"].map(wide).sort((a, b) => a - b);
  const digit = (widths[5] + widths[9]) / 2;
  const beside = /^\d\d/.test(text);
  [...text].forEach((letter, i) => {
    const own = wide(letter);
    const cell = /\d/.test(letter) ? mix(own, digit, counting) : own;
    ctx.fillText(
      letter,
      i === 0
        ? x + (ctx.measureText(letter).actualBoundingBoxLeft || 0)
        : x + (cell - own) / 2,
      y
    );
    x += (i === 0 && beside ? (cell + own) / 2 : cell) + tight;
  });
  return x - tight;
}

/** Soft and close: it holds the words off a pale sky without a box. */
function castShadow(ctx: Ctx) {
  const scale = ctx.getTransform().a;
  ctx.shadowColor = stage(0.6);
  ctx.shadowBlur = 6 * scale;
  ctx.shadowOffsetY = scale;
}

/** Down from full to nothing by way of the middle, not all at one rate: the
 *  eye finds a band where a straight one stops. */
const EASED: readonly (readonly [down: number, left: number])[] = [
  [0, 1],
  [0.2, 0.85],
  [0.46, 0.53],
  [0.74, 0.2],
  [0.9, 0.055],
  [1, 0],
];

function drawHead(ctx: Ctx, { title, day }: FilmWords) {
  ctx.font = font(700, SIZE.title);
  const lines = linesOf(ctx, title, WIDE - BRAND.room, 2);
  const foot = HEAD.top + lines.length * HEAD.line + (day ? HEAD.day : 0);

  const end = foot + HEAD.fade;
  const dark = ctx.createLinearGradient(0, 0, 0, end);
  dark.addColorStop(0, stage(HEAD.dark));
  for (const [down, left] of EASED)
    dark.addColorStop((foot + down * HEAD.fade) / end, stage(HEAD.dark * left));
  ctx.fillStyle = dark;
  ctx.fillRect(0, 0, FILM_BOX.width, end);

  ctx.save();
  castShadow(ctx);
  ctx.fillStyle = INK;
  lines.forEach((line, i) =>
    ctx.fillText(line, SIDE, HEAD.top + i * HEAD.line + 17)
  );
  if (day) {
    ctx.font = font(500, SIZE.day);
    ctx.fillText(day, SIDE, foot - 4);
  }
  drawBrand(ctx, FILM_BOX.width - SIDE, HEAD.top + 16);
  ctx.restore();
}

/** The mark and the name, to the right of the title. */
function drawBrand(ctx: Ctx, right: number, y: number) {
  ctx.font = font(700, 14);
  ctx.fillStyle = INK;
  const wide = ctx.measureText("TROPOS").width;
  ctx.fillText("TROPOS", right - wide, y);
  if (typeof Path2D === "undefined") return;
  // The mark's box is 524 by 518, from 250, 256 (`brandMark.ts`).
  const scale = BRAND.mark / 518;
  ctx.save();
  ctx.translate(right - wide - BRAND.gap - 524 * scale, y - 11.5);
  ctx.scale(scale, scale);
  ctx.translate(-250, -256);
  ctx.fillStyle = LINE.trail;
  ctx.fill(new Path2D(MARK_BAR));
  ctx.fill(new Path2D(MARK_STEM));
  ctx.restore();
}

function drawFoot(ctx: Ctx, words: FilmWords) {
  const from = CAPTION_TOP - FOOT.fade;
  const tall = FILM_BOX.height - from;
  const dark = ctx.createLinearGradient(0, from, 0, FILM_BOX.height);
  const at = (y: number, strength: number) =>
    dark.addColorStop((y - from) / tall, stage(strength));
  for (const [down, left] of [...EASED].reverse())
    at(CAPTION_TOP - down * FOOT.fade, 0.68 * left);
  at(FOOT.figures - 12, 0.86);
  at(FILM_BOX.height, 0.94);
  ctx.fillStyle = dark;
  ctx.fillRect(0, from, FILM_BOX.width, tall);

  const { caption, captionStrength } = words;
  if (caption && captionStrength > 0) {
    ctx.globalAlpha = captionStrength;
    ctx.fillStyle = caption.kind === "fastest" ? LINE.best : INK;
    ctx.font = font(600, SIZE.caption);
    ctx.fillText(caption.label, SIDE, FOOT.caption);
    const after = SIDE + ctx.measureText(caption.label).width + 7;
    ctx.font = font(700, SIZE.caption);
    drawFigure(ctx, caption.figure, after, FOOT.caption);
    ctx.globalAlpha = 1;
  }

  ctx.fillStyle = INK;
  const size = SIZE.distance * words.figureScale;
  ctx.font = font(700, size);
  const ends = drawFigure(ctx, words.distanceValue, SIDE, FOOT.distance, {
    tight: size * -0.02,
    counting: words.counting,
  });
  ctx.font = font(700, SIZE.unit);
  ctx.fillText(words.distanceUnit, ends + 7, FOOT.distance);

  let x = SIDE;
  for (const { figure, label, strength } of words.figures) {
    ctx.globalAlpha = strength;
    ctx.font = font(700, FIGURE.size);
    ctx.fillStyle = INK;
    x = drawFigure(ctx, figure, x, FOOT.figures) + 4;
    ctx.font = font(500, FIGURE.size);
    ctx.fillStyle = MUTED;
    ctx.fillText(label, x, FOOT.figures);
    x += ctx.measureText(label).width + FIGURE.gap;
  }
  ctx.globalAlpha = 1;
}

function drawShape(ctx: Ctx, { shape, parts, progress }: FilmWords) {
  const rail = shape.kind === "rail";
  const paint = ({ from, to, color, line, area }: ShapePart) => {
    const outline = outlineOf(shape, from, to);
    const along = (share: number) => SIDE + share * WIDE;
    const trace = () => {
      ctx.beginPath();
      outline.forEach(([share, y], i) =>
        i === 0
          ? ctx.moveTo(along(share), FOOT.shape + y)
          : ctx.lineTo(along(share), FOOT.shape + y)
      );
    };
    if (!rail) {
      trace();
      ctx.lineTo(along(to), FOOT.shape + SHAPE_TALL);
      ctx.lineTo(along(from), FOOT.shape + SHAPE_TALL);
      ctx.closePath();
      ctx.globalAlpha = area;
      ctx.fillStyle = color;
      ctx.fill();
    }
    trace();
    ctx.globalAlpha = line;
    ctx.strokeStyle = color;
    ctx.lineWidth = rail ? 5 : line < 1 ? 1.5 : 2.5;
    ctx.stroke();
    ctx.globalAlpha = 1;
  };
  ctx.lineJoin = "round";
  ctx.lineCap = rail ? "round" : "butt";
  paint({ from: 0, to: 1, color: INK, ...SHAPE_AHEAD });
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, FOOT.shape - 4, SIDE + WIDE * clamp(progress, 0, 1), 56);
  ctx.clip();
  parts.forEach(paint);
  ctx.restore();
}

/** Under the shape: what it is, and whose the map is. */
function drawSmall(ctx: Ctx, { shape, creditText }: FilmWords) {
  ctx.font = font(500, SMALL);
  ctx.fillStyle = MUTED;
  const label = SHAPE_LABELS[shape.kind];
  let room = WIDE;
  if (label) {
    ctx.fillText(label, SIDE, FOOT.small);
    room -= ctx.measureText(label).width + 12;
  }
  linesOf(ctx, creditText, room).forEach((line, i) =>
    ctx.fillText(
      line,
      SIDE + WIDE - ctx.measureText(line).width,
      FOOT.small + i * FOOT.smallLine
    )
  );
}

/** Draws them on a canvas scaled to `FILM_BOX`. */
export function drawFilmWords(ctx: Ctx, words: FilmWords): void {
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  drawHead(ctx, words);
  drawFoot(ctx, words);
  drawShape(ctx, words);
  drawSmall(ctx, words);
}

/** What of the picture they leave, for the camera to be planned in. */
export function filmFrameFor(title: string): FlightFrame {
  const ctx = document.createElement("canvas").getContext("2d");
  let lines = 1;
  if (ctx) {
    ctx.font = font(700, SIZE.title);
    lines = linesOf(ctx, title, WIDE - BRAND.room, 2).length;
  }
  return frameFor(FILM_BOX.width, FILM_BOX.height, {
    headPx: HEAD.top + lines * HEAD.line + HEAD.day,
    footPx: FILM_BOX.height - CAPTION_TOP,
    sidePx: SIDE,
  });
}

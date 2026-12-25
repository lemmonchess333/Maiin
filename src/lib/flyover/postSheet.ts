/**
 * The kilometre posts as pictures, side by side on one sheet the graphics
 * card holds: a dark tab with its number, on a pole.
 */
import type { FlightPost } from "./moments";

/** CSS pixels. The foot of the picture is the foot of the pole. */
export const POST_WIDTH = 40;
export const POST_HEIGHT = 50;
const TAB = { top: 1, width: 28, wide: 38, height: 24, round: 7, edge: 1.5 };
/** From the foot of a post to the middle of its tab. */
export const TAB_UP = POST_HEIGHT - TAB.top - TAB.height / 2;
const POLE = 2;
const NUMBER = "700 15px Barlow, sans-serif";
/** The stage's own colour (`--stage`), so a post is a piece of the words. */
const FACE = "rgba(17, 17, 19, 0.88)";

export interface PostInk {
  edge: string;
  best: string;
}

/** Draws them once the number's face is here: a canvas draws what is loaded
 *  and falls back without a word. Null where there is no canvas to draw on. */
export async function drawPostSheet(
  posts: readonly FlightPost[],
  ink: PostInk,
  ratio: number
): Promise<HTMLCanvasElement | null> {
  await document.fonts?.load(NUMBER, "0123456789").catch(() => []);
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(POST_WIDTH * ratio) * posts.length;
  canvas.height = Math.ceil(POST_HEIGHT * ratio);
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  posts.forEach(({ text, best }, i) => {
    ctx.setTransform(ratio, 0, 0, ratio, i * Math.ceil(POST_WIDTH * ratio), 0);
    const color = best ? ink.best : ink.edge;
    const width = text.length > 2 ? TAB.wide : TAB.width;
    const middle = POST_WIDTH / 2;

    const foot = TAB.top + TAB.height;
    const pole = ctx.createLinearGradient(0, foot, 0, POST_HEIGHT);
    pole.addColorStop(0, color);
    pole.addColorStop(1, `${color}66`);
    ctx.fillStyle = pole;
    ctx.fillRect(middle - POLE / 2, foot, POLE, POST_HEIGHT - foot);

    ctx.beginPath();
    const tab = [middle - width / 2, TAB.top, width, TAB.height] as const;
    // Safari before 16 (the app runs from iOS 15.4) has no roundRect.
    if (typeof ctx.roundRect === "function") ctx.roundRect(...tab, TAB.round);
    else ctx.rect(...tab);
    ctx.fillStyle = FACE;
    ctx.fill();
    ctx.lineWidth = TAB.edge;
    ctx.strokeStyle = best ? color : `${color}B3`;
    ctx.stroke();

    ctx.font = NUMBER;
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = color;
    ctx.fillText(text, middle, TAB.top + TAB.height / 2 + 5.3);
  });
  return canvas;
}

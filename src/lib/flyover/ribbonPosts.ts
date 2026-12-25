/**
 * The posts along the run: which of them stand, and how they are drawn.
 * Those passed, and the next one to come; the rest would say how far it was
 * before anyone had run it, and on a loop the last ones stand at the start.
 */
import { now } from "maplibre-gl";
import { logger } from "@/lib/logger";
import { mix, smoothstep } from "./curves";
import { compileProgram, type GlProgram } from "./glProgram";
import type { FlightPost } from "./moments";
import {
  POST_HEIGHT,
  POST_WIDTH,
  TAB_UP,
  drawPostSheet,
  type PostInk,
} from "./postSheet";
import { POST_FRAGMENT, POST_VERTEX } from "./ribbonShaders";

const NEXT_ALPHA = 0.45;
/** Two posts nearer each other than this on the screen are one too many,
 *  CSS pixels. One that has gone comes back a little later than it went, or
 *  a slow turn would have it blinking. */
const APART_PX = 34;
const BACK_PX = 42;
/** And over the whole route, where they stand still to be looked at. */
const APART_AT_REST_PX = 60;
/** And a number this near the runner is one they stand on. */
const RUNNER_PX = 34;
const RUNNER_BACK_PX = 40;
/** With less than this of one left to see in the haze it is a smudge, and it
 *  goes. What the haze leaves is `clearAt` in the shaders. */
const CLEAR_ENOUGH = 0.45;
const CLEAR_BACK = 0.55;
/** Coming and going, ms, and the most of it one frame does: the first after
 *  a rest is a long time after the last. Quick, and out of the ground by its
 *  last tenth: a long fade had a crowd of them half there. */
const FADE_MS = 120;
const LONGEST_FRAME_MS = 64;
const COMES_AT = 0.9;
/** Landed, they draw in to this much of their size over the last of it. */
const AT_REST = 0.8;
const RESTS_FROM = 0.4;
/** Behind a building a post dims with the line it stands on. */
const HIDDEN_SHARE = 0.5;

/** A place on the screen, CSS pixels. */
export interface ScreenPlace {
  x: number;
  y: number;
}
const between = (a: ScreenPlace, b: ScreenPlace) =>
  Math.hypot(a.x - b.x, a.y - b.y);

/** What the haze leaves of one `far` times as far off as what the camera
 *  looks at. */
const clearAt = (far: number) => 1 - 0.88 * smoothstep((far - 1.5) / 2.5);

/**
 * How strongly each post stands, 0 to 1. `places` is where their feet are
 * on the screen, null for one with nowhere to stand; `shown` is what each
 * was before; `runner` is where they are, and `resting` is the flight over
 * its whole route, where only the few that rest there stand.
 * Where two are in each other's way the fastest kilometre's stays, then the
 * one nearest the runner.
 */
export function postStrengths(
  posts: readonly FlightPost[],
  headM: number,
  places: readonly (ScreenPlace | null)[],
  shown: readonly number[],
  runner: ScreenPlace | null = null,
  resting = false
): number[] {
  const next = posts.findIndex((post) => post.distM > headM);
  const strengths = posts.map((post, i) =>
    post.distM <= headM
      ? resting && !post.rests
        ? 0
        : 1
      : i === next
        ? NEXT_ALPHA
        : 0
  );
  const kept: ScreenPlace[] = [];
  posts
    .map((post, i) => ({ i, off: Math.abs(post.distM - headM), post }))
    .filter(({ i }) => strengths[i] > 0)
    .sort((a, b) => Number(b.post.best) - Number(a.post.best) || a.off - b.off)
    .forEach(({ i }) => {
      const place = places[i];
      const [near, runnerRoom] =
        shown[i] > 0 ? [APART_PX, RUNNER_PX] : [BACK_PX, RUNNER_BACK_PX];
      const room = resting ? APART_AT_REST_PX : near;
      const stands =
        place &&
        !kept.some((other) => between(other, place) < room) &&
        !(
          runner &&
          between(runner, { x: place.x, y: place.y - TAB_UP }) < runnerRoom
        );
      if (stands) kept.push(place);
      else strengths[i] = 0;
    });
  return strengths;
}

interface Held {
  post: GlProgram;
  sheet: WebGLTexture;
}

/** What the layer knows of the frame it is drawing. */
export interface PostView {
  matrix: Float32Array;
  lift: number;
  far: number;
  /** Pixels a metre covers, times the distance it is at. */
  focal: number;
  /** The drawing buffer's pixels to a CSS pixel. */
  ratio: number;
  headM: number;
  /** The part of the screen the words leave, CSS pixels from its top. */
  room: { top: number; bottom: number };
  /** 0 in flight, 1 once the landing has had its second. */
  landing: number;
  /** Metres east, south and up of a distance along the run. */
  standing: (distM: number) => [number, number, number];
}

export class RibbonPosts {
  private held: Held | null = null;
  /** Drawn, and not yet given to the graphics card. */
  private drawn: HTMLCanvasElement | null = null;
  private ready = false;
  private shown: number[];
  private drawnAt: number | null = null;

  private readonly posts: readonly FlightPost[];
  private readonly ink: PostInk;
  /** Reduce Motion: they are there or they are not. */
  private readonly still: boolean;

  constructor(posts: readonly FlightPost[], ink: PostInk, still: boolean) {
    this.posts = posts;
    this.ink = ink;
    this.still = still;
    this.shown = posts.map(() => 0);
  }

  /** Throws where the phone will not compile them. */
  upload(gl: WebGL2RenderingContext, ratio: number, onDrawn: () => void) {
    this.ready = false;
    this.drawnAt = null;
    if (this.posts.length === 0) return;
    const held: Held = {
      post: compileProgram(gl, POST_VERTEX, POST_FRAGMENT),
      sheet: gl.createTexture(),
    };
    this.held = held;
    drawPostSheet(this.posts, this.ink, ratio).then(
      (sheet) => {
        // The map may have gone, or been made again, while the face loaded.
        if (this.held !== held || !sheet) return;
        this.drawn = sheet;
        onDrawn();
      },
      (error) => logger.warn("[RunFlyover] posts not drawn", error)
    );
  }

  free(gl: WebGL2RenderingContext) {
    const { held } = this;
    this.held = this.drawn = null;
    if (!held) return;
    gl.deleteTexture(held.sheet);
    gl.deleteProgram(held.post.program);
  }

  /** The next picture is a new one: they are there in it or they are not,
   *  and none is on its way from the last. */
  cut() {
    this.drawnAt = null;
  }

  /** Draws them, far to near. True while one is still coming or going. */
  draw(gl: WebGL2RenderingContext, view: PostView): boolean {
    const { held, posts } = this;
    if (!held) return false;
    if (this.drawn) this.give(gl, held, this.drawn);
    if (!this.ready) return false;

    const { ratio, matrix, room, landing } = view;
    const resting = landing >= RESTS_FROM;
    const size = mix(
      1,
      AT_REST,
      smoothstep((landing - RESTS_FROM) / (1 - RESTS_FROM))
    );
    /** Where a place along the run is: on the map, on the screen, and how
     *  far off, which is negative behind the camera. */
    const seen = (distM: number) => {
      const at = view.standing(distM);
      const clip = (row: number) =>
        matrix[row] * at[0] +
        matrix[4 + row] * at[1] +
        matrix[8 + row] * (at[2] + view.lift) +
        matrix[12 + row];
      const w = clip(3);
      return {
        at,
        w,
        x: ((1 + clip(0) / w) * gl.drawingBufferWidth) / 2 / ratio,
        y: ((1 - clip(1) / w) * gl.drawingBufferHeight) / 2 / ratio,
      };
    };
    const standing = posts.map(({ distM }) => seen(distM));
    const runner = seen(view.headM);
    const moving = this.fade(
      postStrengths(
        posts,
        view.headM,
        // Behind the words one is a smudge.
        standing.map((post, i) =>
          post.w > 0 &&
          post.y - POST_HEIGHT > room.top &&
          post.y < room.bottom &&
          ((resting && posts[i].best) ||
            clearAt(post.w / view.far) >=
              (this.shown[i] > 0 ? CLEAR_ENOUGH : CLEAR_BACK))
            ? post
            : null
        ),
        this.shown,
        runner.w > 0 ? runner : null,
        resting
      )
    );

    const { program, at: into } = held.post;
    gl.useProgram(program);
    gl.uniformMatrix4fv(into("u_matrix"), false, matrix);
    gl.uniform2f(
      into("u_viewport"),
      gl.drawingBufferWidth,
      gl.drawingBufferHeight
    );
    gl.uniform1f(into("u_lift"), view.lift);
    gl.uniform1f(into("u_far"), view.far);
    gl.uniform1f(into("u_focal"), view.focal);
    gl.uniform1i(into("u_sheet"), 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, held.sheet);
    const order = posts
      .map((_, i) => i)
      .filter((i) => this.shown[i] > 0 && standing[i].w > 0)
      .sort((a, b) => standing[b].w - standing[a].w);
    for (const i of order) {
      const grown = size * ratio * mix(COMES_AT, 1, this.shown[i]);
      gl.uniform2f(into("u_size"), POST_WIDTH * grown, POST_HEIGHT * grown);
      // Over the whole route the fastest kilometre's is never dimmed: it is
      // what the words under it are about.
      const whole = resting && posts[i].best;
      gl.uniform1f(into("u_whole"), whole ? 1 : 0);
      gl.uniform3fv(into("u_at"), standing[i].at);
      gl.uniform2f(into("u_cell"), i / posts.length, (i + 1) / posts.length);
      for (const hidden of [true, false]) {
        gl.depthFunc(hidden ? gl.GREATER : gl.LEQUAL);
        gl.uniform1f(into("u_bias"), hidden ? 0 : 2e-5);
        gl.uniform1f(
          into("u_alpha"),
          this.shown[i] * (hidden && !whole ? HIDDEN_SHARE : 1)
        );
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
    }
    gl.bindTexture(gl.TEXTURE_2D, null);
    return moving;
  }

  private give(
    gl: WebGL2RenderingContext,
    held: Held,
    sheet: HTMLCanvasElement
  ) {
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, held.sheet);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sheet);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    for (const [name, value] of [
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
      [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
    ])
      gl.texParameteri(gl.TEXTURE_2D, name, value);
    this.drawn = null;
    this.ready = true;
  }

  /** Brings each nearer to how strongly it should stand. */
  private fade(wanted: readonly number[]): boolean {
    const at = now();
    const step =
      this.still || this.drawnAt === null
        ? 1
        : Math.min(LONGEST_FRAME_MS, Math.max(0, at - this.drawnAt)) / FADE_MS;
    this.drawnAt = at;
    this.shown = this.shown.map((is, i) =>
      is < wanted[i]
        ? Math.min(wanted[i], is + step)
        : Math.max(wanted[i], is - step)
    );
    return this.shown.some((is, i) => is !== wanted[i]);
  }
}

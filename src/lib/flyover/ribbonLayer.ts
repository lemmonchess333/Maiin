/**
 * The run on the flyover's map, drawn by the graphics card from one upload:
 * the road ahead, the line behind the runner with its light and its gold
 * kilometre, the posts, the ghost, and the runner. A frame of the flight
 * sets how far the runner has got and nothing else.
 *
 * It was a GeoJSON source given a new line every frame. Each went to a
 * worker and back, so the runner was drawn about two frames behind the
 * camera; over hills each one also threw away the ground it touched, and
 * the line was painted on the ground, where any building hid it. This stands
 * over the ground with the buildings, so a tower dims it and never hides it.
 */
import {
  LngLat,
  now,
  type CustomLayerInterface,
  type CustomRenderMethodInput,
  type Map as MapLibreMap,
  type MapSourceDataEvent,
} from "maplibre-gl";
import { TERRAIN_DEM_SOURCE_ID } from "@/lib/basemap";
import { logger } from "@/lib/logger";
import { mix, smoothstep } from "./curves";
import { compileProgram, type GlProgram } from "./glProgram";
import { rgb, type LineLook } from "./light";
import type { FlightPost, Stretch } from "./moments";
import { RibbonPosts, type PostView } from "./ribbonPosts";
import {
  buildRibbonGeometry,
  onRibbonPlane,
  placeOnRibbon,
  settleHeights,
  type RibbonGeometry,
  type RibbonPiece,
  type RibbonPoint,
} from "./ribbonGeometry";
import {
  GLOW_FRAGMENT,
  GLOW_VERTEX,
  LINE_FRAGMENT,
  LINE_VERTEX,
  MARK_FRAGMENT,
  MARK_VERTEX,
  WARM_OVER_GOLD,
  WASH_FRAGMENT,
  WASH_VERTEX,
} from "./ribbonShaders";

/** What the flight moves on the map, however the map draws it. */
export interface RunRibbon {
  /** The runner is `distM` along the run. */
  moveTo(distM: number): void;
  /** The ghost (`runGhost.ts`) is here, or is not drawn. */
  showGhost(place: { lat: number; lon: number } | null): void;
  /** The next picture is a new one: nothing fades into it from the last. */
  cut(): void;
}

export interface RibbonInk {
  /** The line, the warm end behind the runner, the runner, and the fastest
   *  kilometre: `#RRGGBB`. */
  trail: string;
  tail: string;
  runner: string;
  best: string;
}

export interface RibbonOptions {
  ink: RibbonInk;
  /** How it is drawn in this light. */
  look: LineLook;
  /** How fast the flight goes along the run, metres a second of film. */
  cruiseMps: number;
  /** Reduce Motion: the end is shown as it rests, with nothing fading. */
  still?: boolean;
  /** The fastest kilometre and the posts, where there are any. */
  best?: Stretch | null;
  posts?: readonly FlightPost[];
  /** The part of the screen the words leave the posts, CSS pixels from its
   *  top; all of it when it does not say. */
  room?: () => PostView["room"] | null;
}

export const RIBBON_LAYER_ID = "flyover-run";

/** Above flat ground, and above hills, whose drawn shape is coarser than
 *  the heights the line is laid on. Metres. */
const LIFT_FLAT_M = 3;
const LIFT_HILLS_M = 4;
/** The warm end behind the runner is as long as they go in this time. */
const TAIL_SEC = 0.35;
const TAIL_MIN_M = 40;
const TAIL_MAX_M = 900;
/** Landed, it cools and the runner's mark draws in, over this long. */
const LANDING_MS = 1_000;

/** Widths on the ground in metres, held between two sizes on screen. */
interface Width {
  widthM: number;
  minPx: number;
  maxPx: number;
}
const LINE: Width = { widthM: 6, minPx: 3.4, maxPx: 9 };
const AHEAD: Width = { widthM: 4, minPx: 1.6, maxPx: 6 };
const AHEAD_ALPHA = 0.3;
/** Before they set off it is the whole route that is to be seen. It settles
 *  back to what is only still to come over this much of the run. */
const OPENING = { alpha: 0.7, minPx: 2.8, untilShare: 0.06 };
/** The fastest kilometre's, once the flight rests over the whole route. */
const GOLD_AT_REST_PX = 5;
/** This near its end the run is over. Its line and its count are summed up
 *  apart, and a half marathon that ended a hair short of itself never landed:
 *  its posts stayed as large as in flight. */
const ARRIVED_M = 0.01;
/** Behind a building the line dims, and never goes out. */
const HIDDEN_ALPHA = 0.72;
/** The line's light: how many times its width, thin and wide, and how much
 *  of it is left behind a building. How strong is the light's own
 *  (`LineLook`). */
const GLOW = { spread: [5, 3], hidden: 0.75 } as const;
/** The line turns gold over this much road either side, metres. */
const BEST_SOFT_M = 6;
/** Somewhere no run goes: no part of it is the fastest. */
const NOWHERE: Stretch = { fromM: -2e5, toM: -1e5 };

/** Radii in CSS pixels. Landed, the disc is small enough not to cover the
 *  finish. */
const RUNNER = { glow: 24, disc: 7, landedDisc: 5, ring: 3 };
const GHOST = { disc: 6, ring: 2 };
/** Pixels to one of the posts': the most any picture of them has, which is
 *  a video's. */
const POSTS_RATIO = 3;

type Colour = [number, number, number];
const mixed = (a: Colour, b: Colour, share: number) =>
  a.map((c, i) => c + (b[i] - c) * share) as Colour;

/** Everything the graphics card holds for us; gone with its context. */
interface Held {
  line: GlProgram;
  glow: GlProgram;
  wash: GlProgram;
  mark: GlProgram;
  strip: WebGLVertexArrayObject;
  stretches: WebGLVertexArrayObject;
  none: WebGLVertexArrayObject;
  vertices: WebGLBuffer;
  heights: WebGLBuffer;
}

/** How the camera sees the run in one frame. */
interface Look {
  /** The drawing buffer's pixels to a CSS pixel. */
  ratio: number;
  /** How far off the camera is from what it looks at. */
  far: number;
  /** What a metre covers there, in the drawing buffer's pixels. */
  metrePx: number;
  hills: boolean;
  /** 0 in flight, 1 once the landing has had its second. */
  landing: number;
}

export class RibbonLayer implements CustomLayerInterface, RunRibbon {
  readonly id = RIBBON_LAYER_ID;
  readonly type = "custom";
  // Shares the map's depth, so it goes behind a building it is behind.
  readonly renderingMode = "3d";

  headM = 0;
  ghost: { lat: number; lon: number } | null = null;
  /** The phone would not compile it: the map draws the run another way. */
  failed = false;

  private readonly shape: RibbonGeometry;
  private readonly totalM: number;
  private readonly tailM: number;
  private readonly color: Colour;
  private readonly warm: Colour;
  private readonly runner: Colour;
  private readonly gold: Colour;
  private readonly warmGold: Colour;
  private readonly best: Stretch;
  private readonly drawnAs: LineLook;
  private readonly still: boolean;
  private readonly posts: RibbonPosts;
  private readonly room: RibbonOptions["room"];

  private map: MapLibreMap | null = null;
  private held: Held | null = null;
  private places: LngLat[] | null = null;
  private ground: Float32Array;
  private readonly vertexHeights: Float32Array;
  private laidAtZoom: number | null = null;
  private landedAt: number | null = null;
  private readonly matrix = new Float32Array(16);

  constructor(points: readonly RibbonPoint[], options: RibbonOptions) {
    const { ink, best, posts = [], still = false } = options;
    this.shape = buildRibbonGeometry(points);
    this.totalM = points[points.length - 1].distM - ARRIVED_M;
    // Gold to its very end where that is the run's own.
    this.best = best
      ? {
          fromM: best.fromM > 0 ? best.fromM : NOWHERE.toM,
          toM: best.toM < this.totalM ? best.toM : -NOWHERE.toM,
        }
      : NOWHERE;
    this.tailM = Math.min(
      TAIL_MAX_M,
      Math.max(TAIL_MIN_M, options.cruiseMps * TAIL_SEC * options.look.tail)
    );
    this.color = rgb(ink.trail);
    this.warm = rgb(ink.tail);
    this.runner = rgb(ink.runner);
    this.gold = rgb(ink.best);
    this.warmGold = mixed(this.gold, this.warm, WARM_OVER_GOLD);
    this.drawnAs = options.look;
    this.still = still;
    this.room = options.room;
    this.posts = new RibbonPosts(
      posts,
      { edge: ink.runner, best: ink.best },
      still
    );
    this.ground = new Float32Array(this.shape.line.count);
    this.vertexHeights = new Float32Array(this.shape.pointOf.length);
  }

  moveTo(distM: number) {
    if (distM === this.headM) return;
    this.headM = distM;
    this.map?.triggerRepaint();
  }

  showGhost(place: { lat: number; lon: number } | null) {
    if (place === this.ghost) return;
    this.ghost = place;
    this.map?.triggerRepaint();
  }

  cut() {
    this.posts.cut();
    // A run seen at its end has long been there.
    this.landedAt = -Infinity;
    this.map?.triggerRepaint();
  }

  onAdd(map: MapLibreMap, gl: WebGL2RenderingContext) {
    this.map = map;
    this.laidAtZoom = null;
    try {
      this.held = this.upload(gl);
      this.posts.upload(gl, POSTS_RATIO, () => map.triggerRepaint());
    } catch (error) {
      logger.warn("[RunFlyover] ribbon not drawn", error);
      this.failed = true;
      return;
    }
    map.on("terrain", this.onGround);
    map.on("sourcedata", this.onHeights);
  }

  onRemove(map: MapLibreMap, gl: WebGL2RenderingContext) {
    map.off("terrain", this.onGround);
    map.off("sourcedata", this.onHeights);
    this.map = null;
    this.posts.free(gl);
    const held = this.held;
    this.held = null;
    if (!held) return;
    gl.deleteBuffer(held.vertices);
    gl.deleteBuffer(held.heights);
    for (const array of [held.strip, held.stretches, held.none])
      gl.deleteVertexArray(array);
    for (const { program } of [held.line, held.glow, held.wash, held.mark])
      gl.deleteProgram(program);
  }

  private onGround = () => {
    this.laidAtZoom = null;
  };

  /** A height tile came. The map's other tiles say nothing about height. */
  private onHeights = (event: MapSourceDataEvent) => {
    if (event.sourceId === TERRAIN_DEM_SOURCE_ID && event.tile)
      this.laidAtZoom = null;
  };

  private upload(gl: WebGL2RenderingContext): Held {
    const programs = {
      line: compileProgram(gl, LINE_VERTEX, LINE_FRAGMENT),
      glow: compileProgram(gl, GLOW_VERTEX, GLOW_FRAGMENT),
      wash: compileProgram(gl, WASH_VERTEX, WASH_FRAGMENT),
      mark: compileProgram(gl, MARK_VERTEX, MARK_FRAGMENT),
    };
    const vertices = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vertices);
    gl.bufferData(gl.ARRAY_BUFFER, this.shape.vertices, gl.STATIC_DRAW);
    const heights = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, heights);
    gl.bufferData(gl.ARRAY_BUFFER, this.vertexHeights, gl.DYNAMIC_DRAW);

    // The two buffers are read `points` pairs at a time: for a vertex of
    // the strip, the point before it, itself and the point after; for one
    // stretch of the glow, its two ends.
    const reads = (points: number, each: "vertex" | "stretch") => {
      const array = gl.createVertexArray();
      gl.bindVertexArray(array);
      const every = each === "vertex" ? 1 : 2;
      for (let k = 0; k < points * 2; k++) {
        const place = k < points;
        gl.bindBuffer(gl.ARRAY_BUFFER, place ? vertices : heights);
        const floats = place ? 4 : 1;
        gl.enableVertexAttribArray(k);
        gl.vertexAttribPointer(
          k,
          floats,
          gl.FLOAT,
          false,
          floats * 4 * every,
          (k % points) * floats * 8
        );
        if (each === "stretch") gl.vertexAttribDivisor(k, 1);
      }
      return array;
    };
    const strip = reads(3, "vertex");
    const stretches = reads(2, "stretch");
    gl.bindVertexArray(null);
    return {
      ...programs,
      strip,
      stretches,
      none: gl.createVertexArray(),
      vertices,
      heights,
    };
  }

  /** Lays the line on the ground again. Only when the ground has changed:
   *  a new height tile, or a zoom at which the map reads coarser ones. */
  private lay(map: MapLibreMap, gl: WebGL2RenderingContext, held: Held) {
    const terrain = map.getTerrain() ? map.terrain : null;
    const zoom = terrain ? Math.floor(map.getZoom()) : 0;
    if (zoom === this.laidAtZoom) return;
    this.laidAtZoom = zoom;
    const { line, pointOf } = this.shape;
    if (terrain) {
      // `queryTerrainElevation` works out the tiles in view on every call:
      // 150 ms for one route, against half a millisecond for this.
      this.places ??= Array.from(
        line.lon,
        (lon, i) => new LngLat(lon, line.lat[i])
      );
      this.ground = settleHeights(
        this.places.map((at) => terrain.getElevationForLngLatZoom(at, zoom)),
        this.ground
      );
    } else this.ground = new Float32Array(line.count);
    for (let i = 0; i < pointOf.length; i++)
      this.vertexHeights[i] = this.ground[pointOf[i]];
    gl.bindBuffer(gl.ARRAY_BUFFER, held.heights);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.vertexHeights);
  }

  /** Metres east, south and up of the place `distM` along the run. */
  private standing(distM: number): [number, number, number] {
    const { line } = this.shape;
    const { i, t } = placeOnRibbon(this.shape, distM);
    const here = (of: ArrayLike<number>) => mix(of[i], of[i + 1], t);
    return [here(line.x), here(line.y), here(this.ground)];
  }

  private ghostStanding(
    map: MapLibreMap,
    place: { lat: number; lon: number }
  ): [number, number, number] {
    const { x, y } = onRibbonPlane(this.shape, place);
    const height = map.getTerrain()
      ? map.terrain.getElevationForLngLatZoom(
          new LngLat(place.lon, place.lat),
          Math.floor(map.getZoom())
        )
      : 0;
    return [x, y, height];
  }

  /** 0 in flight, 1 once the landing has had its second. */
  private landing(map: MapLibreMap): number {
    if (this.headM < this.totalM) {
      this.landedAt = null;
      return 0;
    }
    if (this.still) return 1;
    this.landedAt ??= now();
    const share = Math.min(1, (now() - this.landedAt) / LANDING_MS);
    if (share < 1) map.triggerRepaint();
    return share;
  }

  render(gl: WebGL2RenderingContext, args: CustomRenderMethodInput) {
    const { map, held } = this;
    if (!map || !held) return;
    this.lay(map, gl, held);

    this.place(args.defaultProjectionData.mainMatrix);
    const view = this.look(map, gl, args.fov);

    gl.disable(gl.CULL_FACE);
    gl.disable(gl.STENCIL_TEST);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.FUNC_ADD);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(false);

    this.drawAhead(gl, held, view);
    this.drawGlow(gl, held, view);
    this.drawRun(gl, held, view);
    gl.bindVertexArray(held.none);
    const fading = this.posts.draw(gl, {
      matrix: this.matrix,
      lift: view.hills ? LIFT_HILLS_M : LIFT_FLAT_M,
      far: view.far,
      focal: view.metrePx * view.far,
      ratio: view.ratio,
      headM: this.headM,
      landing: view.landing,
      room: this.room?.() ?? { top: -Infinity, bottom: Infinity },
      standing: (distM) => this.standing(distM),
    });
    if (fading) map.triggerRepaint();
    // The runner and the ghost are never hidden: they are what the eye is
    // following, and a tower between them and the camera is only a moment.
    gl.disable(gl.DEPTH_TEST);
    this.drawMarks(gl, held, map, view);
    gl.bindVertexArray(null);
    gl.depthMask(true);
  }

  /** The route's own metres to the screen. Its first point is folded in at
   *  full precision, before the cut to 32 bits. */
  private place(world: ArrayLike<number>) {
    const { origin, metre } = this.shape;
    for (let row = 0; row < 4; row++) {
      for (const axis of [0, 4, 8])
        this.matrix[axis + row] = world[axis + row] * metre;
      this.matrix[12 + row] =
        world[row] * origin.x + world[4 + row] * origin.y + world[12 + row];
    }
  }

  /** How the camera sees the run in this frame, from the map's public
   *  numbers alone. */
  private look(
    map: MapLibreMap,
    gl: WebGL2RenderingContext,
    fov: number
  ): Look {
    const height = map.getCanvas().clientHeight || 1;
    const ratio = gl.drawingBufferHeight / height;
    const far = height / 2 / Math.tan(fov / 2);
    const toHere =
      Math.cos((this.shape.line.lat[0] * Math.PI) / 180) /
      Math.cos((map.getCenter().lat * Math.PI) / 180);
    const metrePx =
      512 * 2 ** map.getZoom() * this.shape.metre * toHere * ratio;
    return {
      ratio,
      far,
      metrePx,
      hills: map.getTerrain() != null,
      landing: this.landing(map),
    };
  }

  private use(
    gl: WebGL2RenderingContext,
    { program, at }: GlProgram,
    { hills }: Look
  ) {
    gl.useProgram(program);
    gl.uniformMatrix4fv(at("u_matrix"), false, this.matrix);
    gl.uniform2f(
      at("u_viewport"),
      gl.drawingBufferWidth,
      gl.drawingBufferHeight
    );
    gl.uniform1f(at("u_lift"), hills ? LIFT_HILLS_M : LIFT_FLAT_M);
    gl.uniform1f(at("u_head"), this.headM);
    return at;
  }

  /** The run's own colours, as each shader along it takes them. */
  private useInk(
    gl: WebGL2RenderingContext,
    at: GlProgram["at"],
    { landing }: Look,
    softM: number
  ) {
    gl.uniform1f(at("u_tail"), this.tailM);
    gl.uniform1f(at("u_heat"), 1 - landing);
    gl.uniform3fv(at("u_color"), this.color);
    gl.uniform3fv(at("u_warm"), this.warm);
    gl.uniform3fv(at("u_gold"), this.gold);
    gl.uniform2f(at("u_best"), this.best.fromM, this.best.toM);
    gl.uniform1f(at("u_soft"), softM);
  }

  /** What the line and its light both take: how wide, and how far along. */
  private useAlong(
    gl: WebGL2RenderingContext,
    program: GlProgram,
    look: Look,
    { widthM, minPx, maxPx }: Width
  ) {
    const at = this.use(gl, program, look);
    gl.uniform1f(at("u_far"), look.far);
    gl.uniform1f(at("u_focal"), look.metrePx * look.far);
    gl.uniform1f(at("u_slope"), look.hills ? 1 : 0);
    gl.uniform1f(at("u_widthM"), widthM);
    gl.uniform1f(at("u_rest"), look.landing);
    gl.uniform1f(at("u_goldPx"), GOLD_AT_REST_PX * look.ratio);
    gl.uniform1f(at("u_minPx"), minPx * look.ratio);
    gl.uniform1f(at("u_maxPx"), maxPx * look.ratio);
    return at;
  }

  /** Draws twice: where something stands in front, then where nothing does,
   *  a hair nearer so the ground it lies on is not in front of it. */
  private hiddenThenSeen(
    gl: WebGL2RenderingContext,
    at: GlProgram["at"],
    alphas: { hidden: number; seen: number },
    draw: () => void
  ) {
    gl.depthFunc(gl.GREATER);
    gl.uniform1f(at("u_bias"), 0);
    gl.uniform1f(at("u_alpha"), alphas.hidden);
    draw();
    gl.depthFunc(gl.LEQUAL);
    gl.uniform1f(at("u_bias"), 1e-5);
    gl.uniform1f(at("u_alpha"), alphas.seen);
    draw();
  }

  private drawPieces(
    gl: WebGL2RenderingContext,
    wanted: (piece: RibbonPiece) => boolean
  ) {
    for (const piece of this.shape.pieces)
      if (wanted(piece))
        gl.drawArrays(gl.TRIANGLE_STRIP, piece.first, piece.count);
  }

  private drawAhead(gl: WebGL2RenderingContext, held: Held, look: Look) {
    if (this.headM >= this.totalM) return;
    const opening =
      1 - smoothstep(this.headM / (this.totalM * OPENING.untilShare));
    const at = this.useAlong(gl, held.line, look, {
      ...AHEAD,
      minPx: mix(AHEAD.minPx, OPENING.minPx, opening),
    });
    gl.uniform1i(at("u_ahead"), 1);
    const alpha = mix(AHEAD_ALPHA, OPENING.alpha, opening);
    // Each pixel once: laps of a track lay twenty-five faint lines on one
    // another and made a white one. The map clears this every frame.
    gl.enable(gl.STENCIL_TEST);
    gl.stencilFunc(gl.NOTEQUAL, 255, 255);
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
    gl.stencilMask(255);
    gl.bindVertexArray(held.strip);
    const toCome = () => this.drawPieces(gl, ({ toM }) => toM > this.headM);
    // Behind the city too while it opens on it all: half of a route through
    // streets is behind something. In flight there would be a road in the
    // sky ahead.
    if (opening > 0)
      this.hiddenThenSeen(
        gl,
        at,
        { hidden: alpha * opening * HIDDEN_ALPHA, seen: alpha },
        toCome
      );
    else {
      gl.uniform1f(at("u_alpha"), alpha);
      gl.uniform1f(at("u_bias"), 1e-5);
      gl.depthFunc(gl.LEQUAL);
      toCome();
    }
    gl.disable(gl.STENCIL_TEST);
  }

  /** The line's light: all of it, and then the gold kilometre's, in its own
   *  colour. Each gives way to the other over as much road as the light is
   *  wide, so where they meet it is no brighter. */
  private drawGlow(gl: WebGL2RenderingContext, held: Held, look: Look) {
    const { widthM, minPx } = LINE;
    const softM =
      (GLOW.spread[0] / 2) *
      Math.max(widthM, (minPx * look.ratio) / look.metrePx);
    this.drawLight(gl, held, look, softM, false);
    if (this.headM > this.best.fromM - softM && this.best !== NOWHERE)
      this.drawLight(gl, held, look, softM, true);
  }

  private drawLight(
    gl: WebGL2RenderingContext,
    held: Held,
    look: Look,
    softM: number,
    best: boolean
  ) {
    const { casing, light } = this.drawnAs;
    // The picture is opaque, so its alpha is free to work in: emptied,
    // filled with how near the line is, and made whole by the wash.
    gl.colorMask(false, false, false, true);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.blendEquation(gl.MAX);
    let at = this.useAlong(gl, held.glow, look, LINE);
    this.useInk(gl, at, look, softM);
    gl.uniform2f(at("u_spread"), ...GLOW.spread);
    gl.uniform1i(at("u_part"), best ? 1 : 0);
    gl.bindVertexArray(held.stretches);
    this.hiddenThenSeen(
      gl,
      at,
      { hidden: casing * GLOW.hidden, seen: casing },
      () =>
        gl.drawArraysInstanced(
          gl.TRIANGLE_STRIP,
          0,
          4,
          this.shape.vertices.length / 8 - 1
        )
    );

    gl.colorMask(true, true, true, true);
    gl.blendEquation(gl.FUNC_ADD);
    gl.blendFuncSeparate(gl.DST_ALPHA, gl.ONE_MINUS_DST_ALPHA, gl.ONE, gl.ZERO);
    gl.disable(gl.DEPTH_TEST);
    at = this.use(gl, held.wash, look);
    gl.uniform3fv(at("u_at"), this.standing(this.headM));
    gl.uniform1f(at("u_reach"), this.tailM * look.metrePx);
    gl.uniform1f(at("u_heat"), 1 - look.landing);
    gl.uniform1f(at("u_strength"), light / casing);
    gl.uniform3fv(at("u_color"), best ? this.gold : this.color);
    gl.uniform3fv(at("u_warm"), best ? this.warmGold : this.warm);
    gl.bindVertexArray(held.none);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.enable(gl.DEPTH_TEST);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  private drawRun(gl: WebGL2RenderingContext, held: Held, look: Look) {
    const at = this.useAlong(gl, held.line, look, LINE);
    gl.uniform1i(at("u_ahead"), 0);
    gl.uniform1f(at("u_ridge"), this.drawnAs.ridge);
    this.useInk(gl, at, look, BEST_SOFT_M);
    gl.bindVertexArray(held.strip);
    this.hiddenThenSeen(gl, at, { hidden: HIDDEN_ALPHA, seen: 1 }, () =>
      this.drawPieces(gl, ({ fromM }) => fromM <= this.headM)
    );
  }

  private drawMarks(
    gl: WebGL2RenderingContext,
    held: Held,
    map: MapLibreMap,
    look: Look
  ) {
    const { ratio, landing } = look;
    const at = this.use(gl, held.mark, look);
    gl.bindVertexArray(held.none);
    const draw = (
      where: [number, number, number],
      disc: number,
      ring: number,
      glow: number
    ) => {
      gl.uniform3fv(at("u_at"), where);
      gl.uniform1f(at("u_disc"), disc * ratio);
      gl.uniform1f(at("u_ring"), (disc + ring) * ratio);
      gl.uniform1f(at("u_size"), Math.max(glow, disc + ring + 1) * 2 * ratio);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };
    if (this.ghost) {
      // The run's own colour, faded, in a pale ring.
      gl.uniform4f(at("u_fill"), ...this.color, 0.45);
      gl.uniform4f(at("u_edge"), ...this.runner, 0.6);
      gl.uniform4f(at("u_glow"), 0, 0, 0, 0);
      draw(this.ghostStanding(map, this.ghost), GHOST.disc, GHOST.ring, 0);
    }
    gl.uniform4f(at("u_fill"), ...this.runner, 1);
    gl.uniform4f(at("u_edge"), ...this.color, 1);
    gl.uniform4f(at("u_glow"), ...this.warm, 0.8);
    draw(
      this.standing(this.headM),
      RUNNER.disc + (RUNNER.landedDisc - RUNNER.disc) * landing,
      RUNNER.ring,
      RUNNER.glow
    );
  }
}

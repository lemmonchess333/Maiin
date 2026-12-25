/**
 * The flight's map, lent to a video. The video is a film of its own over the
 * same city, with its own clock, camera and frame, so the flight on the
 * screen stays where it was, behind a still of itself, until it has its map
 * back.
 */
import {
  restoreNow,
  setNow,
  type JumpToOptions,
  type Map as MapLibreMap,
} from "maplibre-gl";
import { TERRAIN_DEM_SOURCE_ID } from "@/lib/basemap";
import { FlightCamera } from "./camera";
import type { Reel } from "./flight";
import type { FlightFrame } from "./framing";
import { SteadyGround } from "./ground";
import { placeCamera } from "./placing";
import type { RunRibbon } from "./ribbonLayer";

/** The map as the flight hands it over. */
export interface LentMap {
  map: MapLibreMap;
  ribbon: RunRibbon;
  container: HTMLElement;
  /** Reduce Motion: the film stands over the whole route too, and only the
   *  line moves. */
  still: boolean;
  /** With all the light there is, whatever this phone can fly in, and the
   *  posts kept inside `frame`. With none, as the flight had it. */
  dress: (frame: FlightFrame | null) => void;
  /** False once the map has gone, with its screen or its graphics card. */
  there: () => boolean;
}

export class FilmSet {
  private camera: FlightCamera;
  private ground = new SteadyGround();
  /** How it was handed over. */
  private readonly before: {
    view: JumpToOptions;
    clamped: boolean;
    pixels: number;
  };
  /** The time of the film drawn last; none of it at its top. */
  private drawnMs = Infinity;
  /** The map's time in the last picture that was a new one. */
  private cutAtMs: number | null = null;
  private left = false;

  readonly reel: Reel;
  private readonly lent: LentMap;

  constructor(lent: LentMap, reel: Reel) {
    this.lent = lent;
    this.reel = reel;
    const { map } = lent;
    this.before = {
      view: {
        center: map.getCenter(),
        zoom: map.getZoom(),
        bearing: map.getBearing(),
        pitch: map.getPitch(),
        elevation: map.getCenterElevation(),
        padding: map.getPadding(),
      },
      clamped: map.getCenterClampedToGround(),
      pixels: map.getPixelRatio(),
    };
    this.camera = this.newCamera();
    const { width, height } = reel.frame!;
    lent.container.style.width = `${width}px`;
    lent.container.style.height = `${height}px`;
    map.resize();
    lent.dress(reel.frame);
    map.on("sourcedata", this.onTile);
  }

  get map() {
    return this.lent.map;
  }

  private onTile = (e: { sourceId?: string; tile?: unknown }) => {
    if (e.sourceId === TERRAIN_DEM_SOURCE_ID && e.tile) this.ground.changed();
  };

  private newCamera() {
    const { still } = this.lent;
    const camera = new FlightCamera(still ? "overview" : "follow", still);
    const { rest } = this.reel.shots;
    if (still) camera.overview(rest, rest, 0);
    return camera;
  }

  /** The film from its top, `width` pixels wide, with nothing carried over
   *  from what was on the map. */
  start(width: number) {
    this.lent.map.setPixelRatio(width / this.reel.frame!.width);
    this.camera = this.newCamera();
    this.ground = new SteadyGround();
    this.drawnMs = Infinity;
  }

  /** Draws `ms` of the film, as the map draws `atMs` of its own clock. */
  draw(ms: number, atMs: number) {
    const { reel, camera, ground } = this;
    const { map, ribbon } = this.lent;
    reel.clock.set(ms);
    ribbon.moveTo(reel.now().distM);
    // Back to an earlier time is another picture, with nothing carried into
    // it. Not until the run is where it opens: the map may have drawn itself
    // in between, with the posts of the landing it came from.
    if (ms < this.drawnMs) {
      camera.cut();
      this.cutAtMs = atMs;
    }
    this.drawnMs = ms;
    // Drawn again, with more of its ground, it is the same new picture.
    if (atMs === this.cutAtMs) {
      ribbon.cut();
      ground.cut();
    }
    const pose = camera.look(reel.shots.at(ms), atMs);
    if (pose) placeCamera(map, reel, camera, ground, pose, atMs);
    map.redraw();
  }

  /** Stops the map's clock at `atMs`. It is the clock of every map there is,
   *  and `leave` starts it again. */
  stopClock(atMs: number) {
    setNow(atMs);
  }

  /** And lets it go on, for a film that is recorded as it plays. */
  runClock() {
    restoreNow();
  }

  /** Hands the map back as it was, drawn. */
  leave() {
    if (this.left) return;
    this.left = true;
    restoreNow();
    const { map, container, dress, there } = this.lent;
    container.style.width = container.style.height = "";
    if (!there()) return;
    map.off("sourcedata", this.onTile);
    dress(null);
    const { view, clamped, pixels } = this.before;
    map.setPixelRatio(pixels);
    map.setCenterClampedToGround(clamped);
    map.jumpTo(view);
    map.redraw();
  }
}

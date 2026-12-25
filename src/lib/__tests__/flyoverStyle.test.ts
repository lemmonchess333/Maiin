// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { FillExtrusionLayerSpecification } from "maplibre-gl";
import {
  FLYOVER_BUILDINGS_ID,
  FLYOVER_ROADS_FROM,
  FLYOVER_SHADOWS_ID,
  flyoverStyle,
} from "../flyoverStyle";
import { LIGHTS, type LightName, type Sun } from "../flyover/light";

const scene = (name: LightName, sun: Sun, hills = false) =>
  flyoverStyle({
    light: { ...LIGHTS[name], name, sun },
    lat: 51.5,
    hills,
    cityFrom: 12.6,
  });
const NOON: Sun = { azimuth: 180, altitude: 45 };
const ids = (style: ReturnType<typeof flyoverStyle>) =>
  style.layers.map(({ id }) => id);

describe("flyoverStyle", () => {
  it("draws the ground, the water, the roads, and then the city on them", () => {
    const order = ids(scene("day", NOON));
    const places = [
      "ground",
      "landcover",
      "water",
      FLYOVER_ROADS_FROM,
      "road-major",
      FLYOVER_SHADOWS_ID,
      FLYOVER_BUILDINGS_ID,
    ].map((id) => order.indexOf(id));
    expect(places).toEqual([...places].sort((a, b) => a - b));
    expect(places[0]).toBe(0);
    expect(places.at(-1)).toBe(order.length - 1);
  });

  it("has shadows only under a sun that is up, and only on the flat", () => {
    expect(ids(scene("golden", { azimuth: 245, altitude: 8 }))).toContain(
      FLYOVER_SHADOWS_ID
    );
    for (const style of [
      scene("dusk", { azimuth: 262, altitude: -1 }),
      scene("night", { azimuth: 300, altitude: -30 }),
      scene("day", NOON, true),
    ])
      expect(ids(style)).not.toContain(FLYOVER_SHADOWS_ID);
  });

  it("fades the city in within a sliver of zoom", () => {
    const fade = (id: string) => {
      const layer = scene("day", NOON).layers.find((l) => l.id === id)!;
      const opacity = (layer as FillExtrusionLayerSpecification).paint?.[
        "fill-extrusion-opacity"
      ] as number[];
      return [layer.minzoom, opacity[3], opacity[5]];
    };
    // Part way there is drawn twice: only ever on the way through.
    expect(fade(FLYOVER_BUILDINGS_ID)).toEqual([12.6, 12.6, 12.75]);
    // Seen from over a whole route a shadow is a pixel or two, and they were
    // over half of all that was drawn there.
    expect(fade(FLYOVER_SHADOWS_ID)).toEqual([14, 14, 14.6]);
  });

  /** The slide of a metre of height at a zoom, in metres east and south. */
  const slide = (sun: Sun) => {
    const layer = scene("day", sun).layers.find(
      ({ id }) => id === FLYOVER_SHADOWS_ID
    ) as FillExtrusionLayerSpecification;
    const by = layer.paint?.["fill-extrusion-translate"] as unknown[];
    const [[, at10], [, at20]] = [by[4], by[6]] as [string, number[]][];
    // The ground doubles with each level, and the shadow with it.
    at10.forEach((px, i) => expect(at20[i]).toBeCloseTo(px * 1024, 0));
    const metrePx =
      (512 * 2 ** 10) / (40_030_174 * Math.cos((51.5 * Math.PI) / 180));
    return at10.map((px) => px / metrePx);
  };

  it("lays them away from the sun, as long as it is low", () => {
    const [east, south] = slide(NOON);
    expect(east).toBeCloseTo(0);
    expect(south).toBeCloseTo(-1); // north, a metre for a metre
    const [east2, south2] = slide({ azimuth: 270, altitude: 30 });
    expect(east2).toBeCloseTo(Math.sqrt(3));
    expect(south2).toBeCloseTo(0);
  });

  it("does not let them run on for ever", () => {
    expect(Math.hypot(...slide({ azimuth: 245, altitude: 4 }))).toBeCloseTo(3);
  });

  it("asks MapLibre for a sky only where its haze is the fallback", () => {
    // Over flat ground its sky would paint over ours.
    expect(scene("dusk", { azimuth: 262, altitude: -1 }).sky).toBeUndefined();
    expect(scene("day", NOON, true).sky).toBeDefined();
  });

  it("keeps some light on the roofs when the sun has set", () => {
    const { light } = scene("dusk", { azimuth: 262, altitude: -1 });
    expect(light?.position).toEqual([1, 262, 72]);
  });
});

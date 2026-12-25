import { describe, expect, it } from "vitest";
import {
  drawFilmWords,
  FILM_BOX,
  filmFrameFor,
  type FilmWords,
} from "../filmWords";
import { planFlight } from "../flight";
import { cameraPx, DEGREE_M, onScreen, pxPerMetre } from "../framing";
import { LINE } from "../light";
import { flownParts, SHAPE_STEPS } from "../shape";
import type { GPSPoint } from "@/lib/gps";
import { fixesOf, loop, outAndBack, walk } from "./flightRoutes";

interface Said {
  text: string;
  x: number;
  y: number;
  font: string;
  fill: string;
  strength: number;
  maxWidth?: number;
}

/** A canvas that says what was written on it and where. Every letter is half
 *  as wide as it is tall, and a 1 half as wide as that. */
function paper() {
  const said: Said[] = [];
  const clips: number[][] = [];
  const strokes: string[] = [];
  const size = () => Number(/(\d+(\.\d+)?)px/.exec(ctx.font)![1]);
  const wide = (text: string) =>
    [...text].reduce((sum, c) => sum + (c === "1" ? 0.25 : 0.5), 0) * size();
  const none = () => {};
  const ctx = {
    font: "",
    fillStyle: "" as unknown,
    strokeStyle: "",
    globalAlpha: 1,
    lineWidth: 1,
    lineJoin: "",
    lineCap: "",
    textAlign: "left",
    textBaseline: "alphabetic",
    save: none,
    restore: none,
    translate: none,
    scale: none,
    getTransform: () => ({ a: 3 }),
    fillRect: none,
    beginPath: none,
    closePath: none,
    moveTo: none,
    lineTo: none,
    fill: none,
    stroke: () => strokes.push(ctx.strokeStyle),
    clip: none,
    rect: (...box: number[]) => clips.push(box),
    createLinearGradient: () => ({ addColorStop: none }),
    measureText: (text: string) => ({ width: wide(text) }),
    fillText: (text: string, x: number, y: number, maxWidth?: number) =>
      said.push({
        text,
        x: ctx.textAlign === "right" ? x - wide(text) : x,
        y,
        font: ctx.font,
        fill: String(ctx.fillStyle),
        strength: ctx.globalAlpha,
        maxWidth,
      }),
  };
  return {
    ctx: ctx as unknown as CanvasRenderingContext2D,
    said,
    clips,
    strokes,
    wide,
  };
}

const words = (over: Partial<FilmWords> = {}): FilmWords => ({
  title: "Tempo 8K",
  day: "20 December",
  distanceValue: "5.11",
  distanceUnit: "km",
  figureScale: 1,
  caption: { kind: "fastest", label: "Fastest km", figure: "4:11" },
  captionStrength: 1,
  counting: 1,
  figures: [
    { figure: "22:15", label: "time", strength: 1 },
    { figure: "4:27", label: "/km", strength: 1 },
  ],
  progress: 0.62,
  shape: {
    kind: "elevation",
    heights: Array.from({ length: SHAPE_STEPS + 1 }, (_, i) => (i % 9) / 9),
  },
  parts: flownParts({ fromM: 2_000, toM: 3_000 }, 8_000),
  creditText: "OpenFreeMap © OpenMapTiles Data from OpenStreetMap",
  ...over,
});
const draw = (over: Partial<FilmWords> = {}) => {
  const page = paper();
  drawFilmWords(page.ctx, words(over));
  return page;
};
const line = (said: Said[], y: number) =>
  said
    .filter((s) => s.y === y)
    .map(({ text }) => text)
    .join("");

/** Where a place along the run is in a film's last picture. */
function ending(points: GPSPoint[], distanceM: number) {
  const flight = planFlight(
    {
      points,
      distanceM,
      durationSec: distanceM * 0.3,
      avgPaceSecPerKm: 300,
      climbM: 0,
      unit: "km",
    },
    { finish: true, still: false }
  )!;
  const { shots, frame } = flight.film(filmFrameFor("Tempo 8K"));
  const { rest } = shots;
  const [{ lat: lat0 }] = flight.track.points;
  const heights = flight.track.points.map(({ altitude }) => altitude ?? 0);
  // The camera looks at the ground, which is about as high as the run there.
  const off = flight.track.points.map(({ lat, lon }) =>
    Math.hypot(lat - rest.lat, (lon - rest.lon) * 0.62)
  );
  const ground = heights[off.indexOf(Math.min(...off))];
  return flight.track.points.map((point, i) => {
    // Up a hill it is seen where the ground behind it would be.
    const behind =
      (heights[i] - ground) * 1.35 * Math.tan((rest.pitch * Math.PI) / 180);
    const [east, north] = [
      (point.lon - rest.lon) * DEGREE_M * Math.cos((lat0 * Math.PI) / 180),
      (point.lat - rest.lat) * DEGREE_M,
    ];
    const way = (rest.bearing * Math.PI) / 180;
    const { right, up } = onScreen(
      east + behind * Math.sin(way),
      north + behind * Math.cos(way),
      {
        ...rest,
        pxM: pxPerMetre(rest.zoom, lat0),
        cameraPx: cameraPx(frame!.height),
      }
    )!;
    return { x: frame!.width / 2 + right, y: frame!.anchor - up };
  });
}

describe("the film's own words", () => {
  it("say the run, its day, how far, and what goes with it", () => {
    const { said } = draw();
    const texts = said.map(({ text }) => text);
    for (const text of [
      "Tempo 8K",
      "20 December",
      "TROPOS",
      "km",
      "time",
      "/km",
    ])
      expect(texts).toContain(text);
    expect(said.map((s) => line(said, s.y))).toEqual(
      expect.arrayContaining([
        expect.stringContaining("5.11"),
        expect.stringContaining("22:15"),
        expect.stringContaining("Fastest km"),
      ])
    );
    expect(texts).toContain("Elevation");
    // The map's credit, whole.
    expect(texts).toContain(
      "OpenFreeMap © OpenMapTiles Data from OpenStreetMap"
    );
  });

  it("stay on the screen, clear of the sides a story rounds off", () => {
    const { said, wide, ctx } = draw({
      title: "Sunday long run out past the reservoir and home again",
      distanceValue: "42.20",
      figureScale: 0.84,
      figures: [
        { figure: "3:51:08", label: "time", strength: 1 },
        { figure: "5:28", label: "/km", strength: 1 },
        { figure: "1,240 m", label: "up", strength: 1 },
      ],
    });
    for (const { text, x, y, font } of said) {
      ctx.font = font;
      expect(x).toBeGreaterThanOrEqual(24);
      expect(x + wide(text)).toBeLessThanOrEqual(FILM_BOX.width - 24);
      expect(y).toBeLessThanOrEqual(FILM_BOX.height - 24);
    }
  });

  it("keep a long name to two lines, and say there was more", () => {
    const { said } = draw({
      title:
        "Sunday long run out past the reservoir and the old mill and home again",
    });
    const name = said.filter((s) => s.font === said[0].font && s.y < 200);
    expect(name).toHaveLength(2);
    expect(name[0].text).toMatch(/^Sunday long run/);
    expect(name[1].text).toMatch(/…$/);
    // One word longer than the line is cut, not squeezed or lost.
    const [cut] = draw({ title: "W".repeat(80) }).said;
    expect(cut.text.length).toBeGreaterThan(5);
    expect(cut.maxWidth).toBeUndefined();
  });

  it("hold every figure still as it counts", () => {
    const unitAt = (distanceValue: string) =>
      draw({ distanceValue }).said.find(({ text }) => text === "km")!.x;
    // A 1 is narrower than a 4, and the unit would shake beside them.
    expect(unitAt("1.11")).toBe(unitAt("4.44"));
  });

  it("close the count up once it is over, as the face is cut", () => {
    const gaps = (counting: number, distanceValue = "11.38") => {
      const { said } = draw({ distanceValue, counting });
      const digits = said.filter((s) => s.y === 502 && /[\d.]/.test(s.text));
      return digits.slice(1).map(({ x }, i) => x - digits[i].x);
    };
    // A 1 has the room of the other digits while it runs, and its own after.
    expect(gaps(1)[1]).toBeGreaterThan(gaps(0)[1] + 5);
    // And no more of it after the first than between any two.
    expect(gaps(1, "11.11")[0]).toBeCloseTo(gaps(1, "0.111")[2], 6);
    // Its first letter is at the edge all the same.
    for (const counting of [0, 1])
      expect(draw({ distanceValue: "11.38", counting }).said).toContainEqual(
        expect.objectContaining({ text: "1", x: 28 })
      );
  });

  it("bring in a figure once the run has one", () => {
    const { said } = draw({
      figures: [{ figure: "0 m", label: "up", strength: 0.25 }],
    });
    expect(said.find(({ text }) => text === "up")!.strength).toBe(0.25);
  });

  it("fade a caption, and are gold for the fastest alone", () => {
    const caption = (over: Partial<FilmWords>) =>
      draw(over).said.find(({ text }) => ["Fastest km", "Km 5"].includes(text));
    expect(caption({})).toMatchObject({ fill: LINE.best, strength: 1 });
    expect(caption({ captionStrength: 0.4 })!.strength).toBeCloseTo(0.4, 6);
    const lap = caption({
      caption: { kind: "lap", label: "Km 5", figure: "4:52" },
    })!;
    expect(lap.fill).not.toBe(LINE.best);
    expect(caption({ caption: null })).toBeUndefined();
  });

  it("fill the run's shape in as far as it has got, gold and all", () => {
    const { clips, strokes } = draw({ progress: 0.5 });
    const shown = clips.at(-1)!;
    expect(shown[0] + shown[2]).toBeCloseTo(28 + (360 - 56) / 2, 6);
    expect(strokes).toEqual(expect.arrayContaining([LINE.trail, LINE.best]));
    // A flat run with no times has a rail, and nothing to call it.
    const rail = draw({
      shape: { kind: "rail", heights: Array(121).fill(0.5) },
    });
    expect(rail.said.map(({ text }) => text)).not.toContain("Elevation");
  });

  it("break a long credit into lines and do not squeeze it", () => {
    const credit =
      "OpenFreeMap © OpenMapTiles Data from OpenStreetMap Elevation © AWS Open Data / Mapzen";
    const { said } = draw({ creditText: credit });
    const lines = said.filter(
      ({ text }) => text.length > 9 && credit.includes(text)
    );
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.map(({ text }) => text).join(" ")).toBe(credit);
    expect(lines.every(({ maxWidth }) => maxWidth === undefined)).toBe(true);
  });

  it("are clear of the whole run in the last picture", () => {
    // Up to here from the foot the shade under the words is seen on a white
    // dot, which was a grey one on the hills' finish.
    const shadeFrom = 410 - 0.84 * 56;
    const hill = (d: number) => 80 + 430 * Math.sin((Math.PI * d) / 12_000);
    const runs: [string, GPSPoint[], number][] = [
      ["round a city", fixesOf(loop(10_000)), 10_000],
      ["over a hill", fixesOf(loop(12_000), { heightAt: hill }), 12_000],
      [
        "a hill and back",
        fixesOf(outAndBack(12_000), { heightAt: hill }),
        12_000,
      ],
      [
        "along a coast",
        fixesOf(walk(21_100, (d) => 150 + 40 * Math.sin(d / 900))),
        21_100,
      ],
      ["round a park", fixesOf(loop(3_000)), 3_000],
    ];
    for (const [name, points, distanceM] of runs)
      for (const { x, y } of ending(points, distanceM)) {
        expect(y, name).toBeLessThan(shadeFrom);
        expect(y, name).toBeGreaterThan(97);
        expect(x, name).toBeGreaterThan(20);
        expect(x, name).toBeLessThan(FILM_BOX.width - 20);
      }
  });

  it("leave the picture the middle, which the camera is planned for", () => {
    const frame = filmFrameFor("Tempo 8K");
    expect(frame).toMatchObject(FILM_BOX);
    const { said } = draw();
    const free = said.filter(
      ({ y }) => y > frame.top && y < FILM_BOX.height - frame.bottom
    );
    expect(free).toEqual([]);
    expect(FILM_BOX.height - frame.bottom - frame.top).toBeGreaterThan(280);
  });
});

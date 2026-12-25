import { describe, expect, it } from "vitest";
import { buildFlyoverTrack, type FlyoverTrack } from "@/lib/runFlyover";
import { turnBetween } from "../curves";
import {
  DEGREE_M,
  cameraPx,
  frameFor,
  onScreen,
  pxPerMetre,
  type FlightFrame,
  type Pose,
} from "../framing";
import {
  MAX_RISE,
  MAX_TURN,
  MAX_TURN_GAIN,
  REST_PITCH,
  SWAY_DEG,
  SWAY_MS,
  filmSeconds,
  planShots,
  type FlightKind,
  type FlightShots,
} from "../shots";
import {
  everyShape,
  fixesOf,
  lapsOfTrack,
  loop,
  outAndBack,
  trackOf,
  walk,
} from "./flightRoutes";

/** An iPhone 15's screen, under each flight's words. */
const FRAMES: Record<FlightKind, FlightFrame> = {
  finish: frameFor(393, 852, { headPx: 103, footPx: 180 }),
  player: frameFor(393, 852, { headPx: 158, footPx: 130 }),
};
const FRAME_SEC = 1 / 60;

/** Where a place is on the screen, from a pose: pixels right and up of the
 *  look point. */
function seen(
  place: { lat: number; lon: number },
  pose: Pose,
  frame: FlightFrame,
  lat0: number
) {
  const degreeX = DEGREE_M * Math.cos((lat0 * Math.PI) / 180);
  return onScreen(
    (place.lon - pose.lon) * degreeX,
    (place.lat - pose.lat) * DEGREE_M,
    {
      bearing: pose.bearing,
      pitch: pose.pitch,
      pxM: pxPerMetre(pose.zoom, lat0),
      cameraPx: cameraPx(frame.height),
    }
  );
}

/** Where the line is, `distM` along it. */
function onLine({ points }: FlyoverTrack, distM: number) {
  let k = 0;
  while (k + 2 < points.length && points[k + 1].distM <= distM) k++;
  const [a, b] = [points[k], points[k + 1]];
  const t = b.breakBefore
    ? 0
    : Math.max(0, Math.min(1, (distM - a.distM) / (b.distM - a.distM || 1)));
  return {
    lat: a.lat + (b.lat - a.lat) * t,
    lon: a.lon + (b.lon - a.lon) * t,
  };
}

/** What someone watching the film would feel of it. */
function watch(shots: FlightShots, track: FlyoverTrack, frame: FlightFrame) {
  const lat0 = track.points[0].lat;
  const felt = { turn: 0, gain: 0, rise: 0, outside: 0, back: 0, across: 0 };
  let [chase, sideways] = [0, 0];
  let before = shots.at(0);
  let turnBefore: number | null = null;
  const road: { lat: number; lon: number }[] = [];
  const poses: Pose[] = [];
  for (let sec = FRAME_SEC; sec <= shots.durationMs / 1000; sec += FRAME_SEC) {
    const shot = shots.at(sec * 1000);
    const turn = (shot.bearing - before.bearing) / FRAME_SEC;
    felt.turn = Math.max(felt.turn, Math.abs(turn));
    if (turnBefore !== null)
      felt.gain = Math.max(felt.gain, Math.abs(turn - turnBefore) / FRAME_SEC);
    felt.rise = Math.max(
      felt.rise,
      Math.abs(shot.zoom - before.zoom) / FRAME_SEC
    );
    felt.back = Math.max(felt.back, before.distM - shot.distM);
    const runner = onLine(track, shot.distM);
    const at = seen(runner, shot, frame, lat0);
    if (
      !at ||
      Math.abs(at.right) > frame.width / 2 - 8 ||
      frame.anchor - at.up < 0 ||
      frame.anchor - at.up > frame.height
    )
      felt.outside++;
    road.push(runner);
    poses.push(shot);
    before = shot;
    turnBefore = turn;
  }
  // How much of the flight the road lies across the picture and not up or
  // down it: a camera that only turns slowly enough passes the rest of this
  // and films a run from the side.
  const near = Math.round(0.75 / FRAME_SEC);
  const until = Math.round((shots.landedMs / 1000 - 1.5) / FRAME_SEC);
  for (let i = near; i < until - near; i += 3) {
    const [a, b] = [road[i - near], road[i + near]];
    const north = (b.lat - a.lat) * DEGREE_M;
    const east = (b.lon - a.lon) * DEGREE_M * Math.cos((lat0 * Math.PI) / 180);
    let length = 0;
    for (let k = i - near; k < i + near; k++)
      length += Math.hypot(
        (road[k + 1].lat - road[k].lat) * DEGREE_M,
        (road[k + 1].lon - road[k].lon) *
          DEGREE_M *
          Math.cos((lat0 * Math.PI) / 180)
      );
    // On a bend there is no way the road goes.
    if (!(Math.hypot(east, north) > 0.6 * length)) continue;
    chase++;
    const way = (Math.atan2(east, north) * 180) / Math.PI;
    const off = Math.abs(turnBetween(poses[i].bearing, way));
    if (off > 60 && off < 120) sideways++;
  }
  felt.across = chase > 0 ? sideways / chase : 0;
  return felt;
}

describe("the flight's camera, over runs of every shape", () => {
  it("never turns or rises faster than a person can watch, nor loses them", () => {
    const across = new Map<number, number[]>();
    let n = 0;
    const films = [
      ...everyShape(48, [0.5, 42.195]),
      ...everyShape(12, [0.15, 1]),
    ];
    for (const { name, shape, track, moments } of films) {
      const kind = n++ % 2 ? "player" : "finish";
      const frame = FRAMES[kind];
      const shots = planShots(track, { kind, frame, moments });
      const felt = watch(shots, track, frame);
      const why = `${name}, ${kind}`;
      expect(felt.turn, why).toBeLessThanOrEqual(MAX_TURN + 0.5);
      expect(felt.gain, why).toBeLessThanOrEqual(MAX_TURN_GAIN + 1);
      expect(felt.rise, why).toBeLessThanOrEqual(MAX_RISE + 0.05);
      expect(felt.outside, why).toBe(0);
      expect(felt.back, why).toBeLessThanOrEqual(1e-9);
      across.set(shape, [...(across.get(shape) ?? []), felt.across]);
    }
    for (const [shape, shares] of across) {
      const mean = shares.reduce((a, b) => a + b, 0) / shares.length;
      expect(mean, `shape ${shape} filmed from the side`).toBeLessThan(0.25);
    }
  }, 60_000);

  it("rests on the whole route, clear of the words, as far as it sways", () => {
    let n = 0;
    for (const { name, track } of everyShape(24, [0.3, 42.195])) {
      const kind = n++ % 2 ? "player" : "finish";
      const frame = FRAMES[kind];
      const { rest } = planShots(track, { kind, frame });
      for (const sway of [-SWAY_DEG, 0, SWAY_DEG])
        for (const point of track.points) {
          const at = seen(
            point,
            { ...rest, bearing: rest.bearing + sway },
            frame,
            track.points[0].lat
          );
          const why = `${name}, ${kind}, swayed ${sway}`;
          expect(at, why).not.toBeNull();
          expect(Math.abs(at!.right), why).toBeLessThan(frame.width / 2 - 30);
          expect(frame.anchor - at!.up, why).toBeGreaterThan(frame.top + 24);
          expect(frame.anchor - at!.up, why).toBeLessThan(
            frame.height - frame.bottom + 3
          );
        }
    }
  }, 30_000);

  it("gives a route its share of the picture, however flat it lies", () => {
    // Long and thin, seen from low down, is a line across the screen: the
    // camera comes round to it, or up.
    for (const { name, track } of everyShape(24, [2, 42.195])) {
      const frame = FRAMES.finish;
      const { rest } = planShots(track, { kind: "finish", frame });
      const ups = track.points.map(
        (point) => seen(point, rest, frame, track.points[0].lat)!.up
      );
      const tall = (Math.max(...ups) - Math.min(...ups)) / frame.height;
      expect(rest.pitch, name).toBeGreaterThanOrEqual(62);
      if (rest.pitch > 62) expect(tall, name).toBeGreaterThan(0.19);
      expect(tall, name).toBeGreaterThan(0.1);
    }
  }, 30_000);

  it("stands as near as the route allows", () => {
    const track = trackOf(loop(10_000), 10_000);
    const frame = FRAMES.finish;
    const { rest } = planShots(track, { kind: "finish", frame });
    const touches = (pose: Pose) =>
      track.points.some((point) => {
        const at = seen(point, pose, frame, track.points[0].lat)!;
        return (
          Math.abs(at.right) > frame.width / 2 - 36 ||
          frame.anchor - at.up < frame.top + 28 ||
          frame.anchor - at.up > frame.height - frame.bottom
        );
      });
    const closer = { ...rest, zoom: rest.zoom + 0.1 };
    expect(
      [-SWAY_DEG, 0, SWAY_DEG].some((sway) =>
        touches({ ...closer, bearing: rest.bearing + sway })
      )
    ).toBe(true);
  });
});

describe("the film's own time", () => {
  const track = trackOf(loop(10_000), 10_000);
  const plan = (kind: FlightKind, over = {}) =>
    planShots(track, { kind, frame: FRAMES[kind], ...over });

  it("grows a step with every tenfold of distance", () => {
    expect([1, 5, 10, 42.195].map((km) => filmSeconds("finish", km))).toEqual([
      9,
      expect.closeTo(10.5, 1),
      expect.closeTo(11.15, 1),
      12.5,
    ]);
    expect([1, 5, 10, 42.195].map((km) => filmSeconds("player", km))).toEqual([
      12,
      expect.closeTo(17.1, 1),
      expect.closeTo(20.7, 1),
      30,
    ]);
    expect(filmSeconds("player", 0.7)).toBeCloseTo(8.4, 6);
    expect(filmSeconds("player", 0.2)).toBeCloseTo(7.2, 6);
  });

  it("ends the count a second before the camera, and exactly on the run", () => {
    for (const kind of ["finish", "player"] as const) {
      const { at, landedMs, durationMs } = plan(kind);
      expect(durationMs - landedMs).toBeGreaterThan(850);
      expect(durationMs - landedMs).toBeLessThan(1_000);
      expect(at(landedMs).distM).toBe(10_000);
      expect(at(landedMs - 200).distM).toBeLessThan(10_000);
      expect(at(0).distM).toBeCloseTo(0, 6);
    }
  });

  it("goes to a place by its time, and lands on it", () => {
    const { at, msAtDistance, landedMs } = plan("player");
    for (const distM of [1, 250, 4_000, 6_300, 9_900, 9_999])
      expect(at(msAtDistance(distM)).distM).toBeCloseTo(distM, 1);
    expect(msAtDistance(0)).toBe(0);
    expect(msAtDistance(10_000)).toBe(landedMs);
    expect(msAtDistance(12_000)).toBe(landedMs);
  });

  it("starts the player over the whole route, and the finish near the runner", () => {
    const wide = plan("player");
    const near = plan("finish");
    expect(wide.rest.pitch).toBeLessThanOrEqual(REST_PITCH);
    expect(wide.rest.pitch).toBeGreaterThanOrEqual(62);
    expect(wide.at(300).pitch).toBeCloseTo(wide.rest.pitch, 0);
    // About as near as it will rest: a coast opened as a dot on the horizon.
    expect(wide.rest.zoom - wide.at(0).zoom).toBeLessThan(0.45 + 1e-6);
    expect(wide.at(300).zoom).toBeCloseTo(
      wide.whole(wide.at(0).bearing).zoom,
      2
    );
    expect(wide.at(300).distM).toBeCloseTo(0, 6);
    const cruising = near.at(5_000).zoom;
    expect(cruising - near.at(0).zoom).toBeGreaterThan(0.4);
    expect(cruising - near.at(0).zoom).toBeLessThan(1.6);
    // The horizon comes up into the picture as it comes down.
    expect(near.at(0).pitch).toBeLessThan(50);
    expect(near.at(4_000).pitch).toBeGreaterThan(66);
  });

  it("is a new plan and not a faster one at another speed", () => {
    const twice = plan("player", { speed: 2 });
    const half = plan("player", { speed: 0.5 });
    const once = plan("player");
    expect(twice.durationMs).toBeCloseTo(once.durationMs / 2, -2);
    expect(half.durationMs).toBeCloseTo(once.durationMs * 2, -2);
    // It has been seen once: no opening over the whole route.
    expect(twice.at(0).zoom).toBeGreaterThan(once.at(0).zoom + 0.5);
    expect(watch(twice, track, FRAMES.player).turn).toBeLessThanOrEqual(
      MAX_TURN + 0.5
    );
  });

  it("sways once each way over the landing, and stops where it began", () => {
    const { at, rest, durationMs } = plan("finish");
    const sway = (sec: number) =>
      at(durationMs + sec * 1000).bearing - rest.bearing;
    expect(at(durationMs)).toMatchObject(rest);
    expect(at(durationMs - 1).bearing).toBeCloseTo(rest.bearing, 2);
    expect(sway(0)).toBe(0);
    expect(sway(SWAY_MS / 1000)).toBe(0);
    expect(sway(500)).toBe(0);
    const swings = Array.from({ length: 481 }, (_, i) => sway(i / 10));
    expect(Math.max(...swings)).toBeCloseTo(SWAY_DEG, 1);
    expect(Math.min(...swings)).toBeCloseTo(-SWAY_DEG, 1);
    const speeds = swings.slice(1).map((x, i) => Math.abs(x - swings[i]) * 10);
    expect(Math.max(...speeds)).toBeLessThan(1.8);
    // It lets go of the rest it starts from gently, and comes back to it so.
    expect(speeds[0]).toBeLessThan(0.1);
    expect(speeds.at(-1)).toBeLessThan(0.1);
    // Only the bearing: the route does not drift under the words.
    expect(at(durationMs + 9_000)).toMatchObject({
      lon: rest.lon,
      lat: rest.lat,
      zoom: rest.zoom,
    });
  });
});

describe("the way they ran", () => {
  const speedAt = (shots: FlightShots, distM: number) => {
    const ms = shots.msAtDistance(distM);
    return (shots.at(ms + 50).distM - shots.at(ms - 50).distM) * 10;
  };

  it("climbs slowly and comes down quickly", () => {
    const paceAt = (d: number) =>
      d > 4_000 && d < 5_500 ? 420 : d > 5_500 && d < 7_000 ? 270 : 300;
    const track = trackOf(loop(10_000), 10_000, { paceAt });
    const shots = planShots(track, { kind: "player", frame: FRAMES.player });
    const [flat, up, down] = [3_000, 4_800, 6_300].map((d) =>
      speedAt(shots, d)
    );
    expect(up / flat).toBeLessThan(0.9);
    expect(up / flat).toBeGreaterThan(0.7);
    expect(down / flat).toBeGreaterThan(1.03);
  });

  it("does not take a wait at a crossing for a slow kilometre", () => {
    // Ten minutes stood still at 5 km, which the run's own clock leaves out.
    const fixes = fixesOf(loop(10_000)).map((p, i) =>
      i < 500
        ? p
        : { ...p, timestamp: p.timestamp + 600_000, pausedMs: 600_000 }
    );
    const track = buildFlyoverTrack(fixes, 3_000, 300, 10_000)!;
    const shots = planShots(track, { kind: "player", frame: FRAMES.player });
    expect(speedAt(shots, 5_000) / speedAt(shots, 3_500)).toBeGreaterThan(0.93);
  });

  it("slows, comes closer and tips up at the moment worth it", () => {
    const track = trackOf(loop(10_000), 10_000);
    const moments = [
      { kind: "fastest" as const, distM: 5_500 },
      { kind: "summit" as const, distM: 2_500 },
    ];
    const frame = FRAMES.finish;
    const plain = planShots(track, { kind: "finish", frame });
    const told = planShots(track, { kind: "finish", frame, moments });
    expect(speedAt(told, 5_500) / told.cruiseMps).toBeLessThan(0.55);
    expect(speedAt(told, 5_500) / told.cruiseMps).toBeGreaterThan(0.38);
    const zoomAt = (shots: FlightShots, d: number) =>
      shots.at(shots.msAtDistance(d)).zoom;
    expect(zoomAt(told, 5_500) - zoomAt(plain, 5_500)).toBeGreaterThan(0.2);
    // The film is no longer for it, and a finish has room for only one.
    expect(told.durationMs).toBe(plain.durationMs);
    expect(speedAt(told, 2_500) / told.cruiseMps).toBeGreaterThan(0.85);

    // The player has room for both.
    const both = planShots(track, {
      kind: "player",
      frame: FRAMES.player,
      moments,
    });
    expect(speedAt(both, 5_500) / both.cruiseMps).toBeLessThan(0.55);
    expect(speedAt(both, 2_500) / both.cruiseMps).toBeLessThan(0.55);
  });

  it("leaves alone a moment that would run into the opening or the landing", () => {
    const track = trackOf(loop(10_000), 10_000);
    const plan = (distM?: number) =>
      planShots(track, {
        kind: "finish",
        frame: FRAMES.finish,
        moments: distM === undefined ? [] : [{ kind: "fastest", distM }],
      });
    const plain = plan().at(6_000);
    expect(plan(500).at(6_000)).toEqual(plain);
    expect(plan(9_500).at(6_000)).toEqual(plain);
  });
});

describe("roads that double back", () => {
  it("lets the runner come back towards it, and does not swing round", () => {
    const track = trackOf(outAndBack(5_000), 5_000);
    const frame = FRAMES.finish;
    const shots = planShots(track, { kind: "finish", frame });
    const bearingAt = (d: number) => shots.at(shots.msAtDistance(d)).bearing;
    expect(Math.abs(bearingAt(3_200) - bearingAt(1_800))).toBeLessThan(40);
    expect(watch(shots, track, frame).turn).toBeLessThan(MAX_TURN);
    // Up the picture on the way out, down it on the way home.
    const upFrom = (d: number) => {
      const pose = shots.at(shots.msAtDistance(d));
      const place = (at: number) =>
        seen(onLine(track, at), pose, frame, track.points[0].lat)!;
      return place(d + 60).up - place(d - 60).up;
    };
    expect(upFrom(1_700)).toBeGreaterThan(0);
    expect(upFrom(3_300)).toBeLessThan(0);
  });

  it("stands over a track and hardly turns, however many laps", () => {
    const track = trackOf(lapsOfTrack(10_000), 10_000);
    const frame = FRAMES.player;
    const shots = planShots(track, { kind: "player", frame });
    expect(watch(shots, track, frame).turn).toBeLessThan(10);
    const middle = shots.at(shots.durationMs / 2);
    expect(middle.pitch).toBeLessThan(62);
    expect(middle.zoom).toBeLessThanOrEqual(17.1);
    // Over the middle of it, and not off after them as they slow to a stop.
    const finish = planShots(track, { kind: "finish", frame: FRAMES.finish });
    const start = finish.at(1_000);
    for (let ms = 1_000; ms < finish.durationMs - 1_500; ms += 100) {
      const { lat, lon } = finish.at(ms);
      expect(Math.abs(lat - start.lat) * DEGREE_M).toBeLessThan(25);
      expect(Math.abs(lon - start.lon) * DEGREE_M).toBeLessThan(25);
    }
  });

  it("goes with the runner round a park, which is not a track", () => {
    // Twice round a kilometre: it bends all the way, and hides no road.
    const track = trackOf(
      walk(2_000, (d) => (d / 1_000) * 360),
      2_000
    );
    const shots = planShots(track, { kind: "finish", frame: FRAMES.finish });
    const lats: number[] = [];
    for (let ms = 2_000; ms < shots.landedMs - 1_500; ms += 100)
      lats.push(shots.at(ms).lat * DEGREE_M);
    expect(Math.max(...lats) - Math.min(...lats)).toBeGreaterThan(60);
  });

  it("flies a straight road straight", () => {
    const track = trackOf(
      walk(3_000, () => 40),
      3_000
    );
    const shots = planShots(track, { kind: "finish", frame: FRAMES.finish });
    for (let ms = 1_000; ms < 5_000; ms += 500)
      expect(Math.abs(turnBetween(shots.at(ms).bearing, 40))).toBeLessThan(25);
  });
});

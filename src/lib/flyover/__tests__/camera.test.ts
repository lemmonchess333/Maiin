import { describe, expect, it } from "vitest";
import { FlightCamera } from "../camera";
import type { Pose } from "../framing";

const pose = (over: Partial<Pose> = {}): Pose => ({
  lon: -0.1,
  lat: 51.5,
  zoom: 15.5,
  bearing: 20,
  pitch: 70,
  ...over,
});
const ABOVE = pose({ lat: 51.52, zoom: 12.5, bearing: 20, pitch: 56 });

/** The flight as it goes: north, turning slowly. */
const planAt = (ms: number) =>
  pose({ lat: 51.5 + ms * 2e-6, bearing: 20 + ms * 0.01 });

/** Every frame of `forMs`, from `fromMs`. */
function film(camera: FlightCamera, fromMs: number, forMs: number) {
  const shots: Pose[] = [];
  for (let ms = fromMs; ms <= fromMs + forMs; ms += 1000 / 60)
    shots.push(camera.look(planAt(ms), ms)!);
  return shots;
}
const steepest = (shots: Pose[], of: keyof Pose) =>
  Math.max(...shots.slice(1).map((s, i) => Math.abs(s[of] - shots[i][of]))) *
  60;

describe("the flight's camera, and whose it is", () => {
  it("is exactly the plan's while it follows", () => {
    const camera = new FlightCamera("follow", false);
    expect(camera.look(planAt(500), 500)).toEqual(planAt(500));
    expect(camera.moving).toBe(false);
  });

  it("goes up over the route in one move, and comes back to the runner", () => {
    const camera = new FlightCamera("follow", false);
    camera.look(planAt(1_000), 1_000);
    camera.overview(ABOVE, planAt(1_000), 1_000);
    expect(camera.moving).toBe(true);
    const up = film(camera, 1_000, 4_000);
    // From where it was, to the whole route, and never past it.
    expect(up[0].zoom).toBeCloseTo(15.5, 1);
    expect(up[0].lat).toBeCloseTo(planAt(1_000).lat, 6);
    expect(up.at(-1)).toEqual(ABOVE);
    expect(Math.min(...up.map((s) => s.zoom))).toBeGreaterThanOrEqual(12.5);
    expect(steepest(up, "zoom")).toBeLessThan(3.8);
    expect(camera.moving).toBe(false);

    camera.follow(planAt(5_000), 5_000);
    const down = film(camera, 5_000, 4_000);
    expect(down[0].zoom).toBeCloseTo(12.5, 1);
    // The runner went on, and it is with them and not where they were.
    const last = 5_000 + (down.length - 1) * (1000 / 60);
    expect(down.at(-1)!.lat).toBeCloseTo(planAt(last).lat, 6);
  });

  it("lets go of a map the person has moved, and takes it back from there", () => {
    const camera = new FlightCamera("follow", false);
    camera.look(planAt(0), 0);
    camera.take();
    expect(camera.mode).toBe("free");
    expect(camera.look(planAt(100), 100)).toBeNull();
    const theirs = pose({ lat: 51.55, zoom: 14, bearing: 350, pitch: 30 });
    camera.follow(planAt(200), 200, theirs);
    const back = film(camera, 200, 4_000);
    expect(back[0].lat).toBeCloseTo(51.55, 4);
    expect(back[0].pitch).toBeCloseTo(30, 0);
    // Thirty degrees round by north, and not three hundred and thirty.
    expect(Math.min(...back.map((s) => s.bearing))).toBeGreaterThan(-12);
    expect(Math.max(...back.map((s) => s.bearing))).toBeLessThan(65);
  });

  it("takes longer over a long turn", () => {
    const camera = new FlightCamera("follow", false);
    camera.look(planAt(0), 0);
    camera.follow(planAt(0), 0, pose({ bearing: 195 }));
    const round = film(camera, 0, 6_000);
    expect(steepest(round, "bearing")).toBeLessThan(120);
    expect(camera.moving).toBe(false);
  });

  it("waits under a finger, and catches up when it was only a tap", () => {
    const camera = new FlightCamera("follow", false);
    camera.look(planAt(0), 0);
    camera.hold();
    expect(camera.look(planAt(100), 100)).toBeNull();
    expect(camera.waiting).toBe(true);
    camera.release(planAt(150), 150);
    const after = film(camera, 150, 3_000);
    expect(after[0].lat).toBeCloseTo(planAt(0).lat, 5);
    expect(camera.moving).toBe(false);
    expect(camera.mode).toBe("follow");
  });

  it("carries on at another speed with no jump in it", () => {
    const camera = new FlightCamera("follow", false);
    const was = camera.look(planAt(1_000), 1_000)!;
    const other = (ms: number) => ({
      ...planAt(ms),
      zoom: 15,
      bearing: planAt(ms).bearing + 355,
    });
    camera.carryOver(other(1_000), 1_000);
    const first = camera.look(other(1_000), 1_000)!;
    expect(first.zoom).toBeCloseTo(was.zoom, 6);
    expect((first.bearing - was.bearing) % 360).toBeCloseTo(0, 6);
    expect(camera.look(other(5_000), 5_000)).toEqual(other(5_000));
  });

  it("goes nowhere by itself under Reduce Motion", () => {
    const camera = new FlightCamera("overview", true);
    camera.overview(ABOVE, planAt(0), 0);
    expect(camera.look(planAt(0), 0)).toEqual(ABOVE);
    camera.take();
    camera.overview(ABOVE, planAt(10), 10, pose({ lat: 40 }));
    expect(camera.moving).toBe(false);
    expect(camera.look(planAt(10), 10)).toEqual(ABOVE);
  });

  it("starts a new picture where it is asked to", () => {
    const camera = new FlightCamera("follow", false);
    camera.look(planAt(9_000), 9_000);
    camera.cut();
    camera.follow(planAt(0), 9_100);
    expect(camera.look(planAt(0), 9_100)).toEqual(planAt(0));
  });
});

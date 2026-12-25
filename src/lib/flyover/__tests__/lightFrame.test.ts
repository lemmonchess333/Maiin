// @vitest-environment node
import { describe, expect, it } from "vitest";
import { LIGHTS, hazeTowards, type FlightLight } from "../light";
import { groundStops, lightFrame, type CameraNow } from "../lightFrame";

const light: FlightLight = {
  ...LIGHTS.golden,
  name: "golden",
  sun: { azimuth: 90, altitude: 8 },
};
const RAD = Math.PI / 180;
const chase = (over: Partial<CameraNow> = {}): CameraNow => ({
  bearing: 0,
  pitch: 70,
  fov: 50 * RAD,
  offset: { x: 0, y: 0 },
  width: 786,
  height: 1704,
  far: 913,
  farM: 900,
  upM: 0,
  atM: { x: 0, y: 0 },
  timeSec: 0,
  ...over,
});

/** How far off the ground is up the scale of `haze`, at a height on the
 *  screen, worked from the camera itself. */
function groundAt(now: CameraNow, y: number) {
  const { lens, axes, camera } = lightFrame(light, now);
  const v = (y + lens[3]) / lens[1];
  // The ray through the middle of the picture, one unit along its axis.
  const down = -(axes[5] * v - axes[8]);
  return 1 - now.farM / (camera[2] / down);
}

describe("lightFrame", () => {
  it("puts the haze where the ground is as far off as it says", () => {
    for (const now of [
      chase(),
      chase({ pitch: 55 }),
      chase({ offset: { x: 0, y: -0.21 } }),
    ]) {
      const { haze, strip } = lightFrame(light, now);
      expect(groundAt(now, strip[0])).toBeCloseTo(haze[0], 6);
      expect(groundAt(now, strip[1])).toBeCloseTo(haze[1], 6);
    }
  });

  it("stands the camera behind and above what it looks at", () => {
    const { camera } = lightFrame(
      light,
      chase({ bearing: 90, atM: { x: 100, y: 50 } })
    );
    expect(camera[0]).toBeCloseTo(100 - 900 * Math.sin(70 * RAD));
    expect(camera[1]).toBeCloseTo(50);
    expect(camera[2]).toBeCloseTo(900 * Math.cos(70 * RAD));
  });

  it("is warm on the side the sun is on", () => {
    const { hazeLeft, hazeRight, sun } = lightFrame(light, chase());
    expect(sun[0]).toBeGreaterThan(0.9); // east
    expect(hazeRight).toEqual(
      hazeTowards(
        light,
        Math.atan(1 / lightFrame(light, chase()).lens[0]) / RAD
      )
    );
    expect(hazeRight[0]).toBeGreaterThan(hazeLeft[0]);
  });

  it("does not come over a camera looking down at the whole route", () => {
    const over = chase({ pitch: 40 });
    const { strip } = lightFrame(light, over);
    // The horizon is past the top of the picture, and most of it is clear.
    expect(strip[1]).toBeGreaterThan(1);
    expect(strip[0]).toBeGreaterThan(0.3);
  });
});

describe("groundStops", () => {
  // Where MapLibre 6.4.1 itself stopped, read off the flight's own map
  // (`cameraToCenterDistance` over `farZ`), 852 px high with this lens.
  it("is at 85% of the way to the horizon, and nearer under padding", () => {
    expect(groundStops(chase())).toBeCloseTo(0.8515, 4);
    // The finish keeps the runner 90 px above the middle.
    const offset = { x: 0, y: -180 / 852 };
    expect(groundStops(chase({ offset }))).toBeCloseTo(0.5741, 4);
  });

  it("is farther off from the top of a hill", () => {
    const summit = chase({ farM: 1637, upM: 546.1 });
    expect(groundStops(summit)).toBeCloseTo(0.9248, 4);
    // Below the sea, as a polder is, it is no nearer.
    expect(groundStops(chase({ upM: -4 }))).toBeCloseTo(0.8515, 4);
  });

  it("holds when the camera looks straight down", () => {
    expect(groundStops(chase({ pitch: 0 }))).toBe(1);
  });
});

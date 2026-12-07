import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

/**
 * DESIGN_GUIDE §14x: a screen used mid-session (a workout, a run under
 * way, a circuit's timer) is bigger and holds less. The figure the
 * person watches is the screen's largest, at the display size, read at
 * arm's length. The circuit's clock was set at the old rest dock's
 * compact 44-52 px, smaller than the workout's figures; it now takes the
 * display figure. jsdom lays nothing out, so this holds the classes and
 * sizes that make it so.
 */
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const read = (path: string) => readFileSync(resolve(root, path), "utf8");

describe("mid-session screens: the figure watched is the largest", () => {
  it.each([
    ["the circuit's clock", "components/circuit/CircuitRunner.tsx"],
    ["the treadmill run's clock", "components/run/TreadmillMode.tsx"],
  ])("%s is the full display figure", (_label, file) => {
    const src = read(file);
    const clock =
      /<p\s+data-mid-session-figure\s+className="([^"]+)"\s+role="timer"/.exec(
        src
      );
    expect(clock).not.toBeNull();
    const classes = clock![1].split(/\s+/);
    expect(classes).toContain("ds-display-figure");
    // No modifier that sets the figure smaller than the display size.
    expect(
      classes.filter(
        (c) => c.startsWith("ds-display-") && c !== "ds-display-figure"
      )
    ).toEqual([]);
  });

  it("the workout's steppers, rest ring and hold ring are display figures", () => {
    expect(read("components/workout/LoadStepper.tsx")).toMatch(
      /"ds-display-figure ds-display-stepper /
    );
    expect(read("components/workout/RestRing.tsx")).toMatch(
      /"ds-display-figure ds-display-ring /
    );
    expect(read("components/workout/IsometricHoldTimer.tsx")).toMatch(
      /"ds-display-figure ds-display-ring /
    );
  });

  it("the run's clock is at least 64 px and the sheet's largest figure", () => {
    const src = read("components/run/RunBottomSheet.tsx");
    const time = /data-testid="run-hud-time"[\s\S]*?fontSize:\s*(\d+)/.exec(
      src
    );
    expect(time).not.toBeNull();
    const clock = Number(time![1]);
    expect(clock).toBeGreaterThanOrEqual(64);
    const sizes = [...src.matchAll(/fontSize:\s*(\d+)/g)].map((m) =>
      Number(m[1])
    );
    expect(Math.max(...sizes)).toBe(clock);
  });

  it("the display figure is never under 56 px", () => {
    const css = read("styles/components.css").replace(/\/\*[\s\S]*?\*\//g, "");
    const base =
      /\.ds-display-figure\s*\{[^}]*font-size:\s*calc\(clamp\((\d+)px/.exec(
        css
      );
    expect(base).not.toBeNull();
    expect(Number(base![1])).toBeGreaterThanOrEqual(56);
    // The compact size went with the rest dock; nothing may bring it back.
    expect(css).not.toMatch(/\.ds-display-rest\b/);
  });
});

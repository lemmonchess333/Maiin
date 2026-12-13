/**
 * The shapes the phone plays, checked as data, and against the Swift that
 * plays them: the plugin reads the keys and kinds written here, so a
 * renamed key would play nothing on iPhone with every web test green.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  FALLBACK,
  LIST_PRIORITY,
  PRIORITY,
  SIGNATURES,
  VIBRATE,
  isSignature,
  pressForLength,
  shapeForList,
  shapeLength,
  vibrateForShape,
  type HapticSignature,
} from "../hapticPatterns";

const signatures = Object.keys(SIGNATURES) as HapticSignature[];

describe("each moment's shape", () => {
  it.each(signatures)("%s is a shape the phone can play", (name) => {
    const shape = SIGNATURES[name];
    expect(shape.events.length).toBeGreaterThan(0);
    for (const e of shape.events) {
      expect(e.at).toBeGreaterThanOrEqual(0);
      expect(e.intensity).toBeGreaterThan(0);
      expect(e.intensity).toBeLessThanOrEqual(1);
      expect(e.sharpness).toBeGreaterThanOrEqual(0);
      expect(e.sharpness).toBeLessThanOrEqual(1);
      if (e.kind === "buzz") expect(e.duration).toBeGreaterThan(0);
      else expect(e.duration).toBeUndefined();
    }
    const curve = shape.curve ?? [];
    curve.forEach((point, i) => {
      expect(point.value).toBeGreaterThanOrEqual(0);
      expect(point.value).toBeLessThanOrEqual(1);
      if (i > 0) expect(point.at).toBeGreaterThan(curve[i - 1].at);
    });
  });

  it.each(signatures)("%s is over within a second", (name) => {
    const seconds = shapeLength(SIGNATURES[name]);
    expect(seconds).toBeGreaterThanOrEqual(0);
    expect(seconds).toBeLessThan(1);
  });

  it("has a fallback for a phone without Tropos's plugin", () => {
    expect(Object.keys(FALLBACK).sort()).toEqual([...signatures].sort());
  });

  it("tells signatures from presses", () => {
    expect(isSignature("finish")).toBe(true);
    expect(isSignature("split")).toBe(true);
    expect(isSignature("light")).toBe(false);
    expect(isSignature("constructor")).toBe(false);
  });
});

describe("which wins", () => {
  it("ranks every name", () => {
    for (const name of [...signatures, ...Object.keys(VIBRATE)])
      expect(PRIORITY[name as keyof typeof PRIORITY]).toBeGreaterThan(0);
  });

  it("puts the session's moments above a press, and a finish above all", () => {
    const top = Math.max(...Object.values(PRIORITY));
    expect(PRIORITY.finish).toBe(top);
    expect(PRIORITY.newBest).toBeGreaterThan(PRIORITY.setLogged);
    expect(PRIORITY.setLogged).toBeGreaterThan(PRIORITY.heavy);
    expect(PRIORITY.split).toBeGreaterThan(PRIORITY.error);
    expect(PRIORITY.select).toBeGreaterThan(PRIORITY.light);
    expect(LIST_PRIORITY).toBeGreaterThan(PRIORITY.heavy);
    expect(LIST_PRIORITY).toBeLessThan(PRIORITY.success);
  });
});

describe("the old forms", () => {
  it.each([
    [10, "light"],
    [15, "light"],
    [50, "medium"],
    [100, "heavy"],
  ] as const)("a length of %i ms is a %s press", (ms, press) => {
    expect(pressForLength(ms)).toBe(press);
  });

  it("plays the rest chime's list as two buzzes, not one long one", () => {
    expect(shapeForList([200, 100, 200])).toEqual({
      events: [
        { kind: "buzz", at: 0, duration: 0.2, intensity: 0.85, sharpness: 0.4 },
        {
          kind: "buzz",
          at: 0.3,
          duration: 0.2,
          intensity: 0.85,
          sharpness: 0.4,
        },
      ],
    });
  });

  it("plays a short on as a tap", () => {
    expect(shapeForList([20, 10, 30]).events.map((e) => e.kind)).toEqual([
      "tap",
      "tap",
    ]);
  });

  it("plays nothing for a list with nothing on", () => {
    expect(shapeForList([0, 10, 0]).events).toEqual([]);
  });
});

describe("on the web", () => {
  it("turns a shape into the nearest on/off list", () => {
    expect(vibrateForShape(SIGNATURES.setLogged)).toEqual([12, 63, 12]);
    expect(vibrateForShape(SIGNATURES.split)).toEqual([12, 98, 12]);
    expect(vibrateForShape(SIGNATURES.restOver)).toEqual([130, 110, 130]);
  });
});

describe("the Swift that plays them", () => {
  const swift = readFileSync(
    resolve(__dirname, "../../../ios/App/App/TroposHapticsPlugin.swift"),
    "utf8"
  );

  it("reads every key a shape is written with", () => {
    for (const key of [
      "events",
      "curve",
      "kind",
      "at",
      "duration",
      "intensity",
      "sharpness",
      "value",
    ])
      expect(swift).toContain(`"${key}"`);
  });

  it("knows both kinds of event", () => {
    expect(swift).toContain('"tap"');
    expect(swift).toContain('"buzz"');
  });

  it("answers every method the web side calls", () => {
    for (const method of [
      "impact",
      "selection",
      "notification",
      "play",
      "startHold",
      "stopHold",
    ]) {
      expect(swift).toContain(`CAPPluginMethod(name: "${method}"`);
      expect(swift).toMatch(
        new RegExp(`@objc func ${method}\\(_ call: CAPPluginCall\\)`)
      );
    }
  });

  it("presses in every style the web side names", () => {
    for (const style of ["light", "medium", "heavy", "soft", "rigid"])
      expect(swift).toContain(`"${style}"`);
    for (const type of ["success", "warning", "error"])
      expect(swift).toContain(`"${type}"`);
  });
});

/**
 * The haptics choice and its samples (§14az): three levels kept on the
 * phone, and four haptics to feel whatever the level is.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";

const { haptic, track } = vi.hoisted(() => ({
  haptic: vi.fn(),
  track: vi.fn(),
}));
vi.mock("@/lib/haptic", () => ({ haptic }));
vi.mock("@/lib/settingsAnalytics", () => ({ track }));

import HapticsGroup from "../HapticsGroup";
import { hapticsLevel } from "@/lib/hapticsPreference";
import { SIGNATURES } from "@/lib/hapticPatterns";

// jsdom has no Web Animations.
const beat = vi.fn();
beforeEach(() => {
  vi.clearAllMocks();
  Element.prototype.animate = beat;
});
afterEach(() => localStorage.clear());

const choose = (name: string) =>
  fireEvent.click(
    within(screen.getByRole("radiogroup", { name: "Haptics" })).getByRole(
      "radio",
      { name }
    )
  );

describe("the haptics choice", () => {
  it("starts on All, and keeps and reports what is picked", () => {
    render(<HapticsGroup />);
    expect(screen.getByRole("radio", { name: "All" })).toBeChecked();
    choose("Key moments");
    expect(hapticsLevel()).toBe("key");
    expect(track).toHaveBeenCalledWith("settings_toggle_changed", {
      toggle: "haptics",
      value: "key",
    });
    choose("Off");
    expect(hapticsLevel()).toBe("off");
  });

  it("says what each level plays", () => {
    render(<HapticsGroup />);
    expect(
      screen.getByText("Buttons, sets, rests and rewards")
    ).toBeInTheDocument();
    choose("Key moments");
    expect(
      screen.getByText(/^Sets, rests, splits and new bests/)
    ).toBeInTheDocument();
    choose("Off");
    expect(
      screen.getByText("Nothing is felt on this phone")
    ).toBeInTheDocument();
  });

  it("plays each sample as asked for, even turned off", () => {
    render(<HapticsGroup />);
    choose("Off");
    haptic.mockClear();
    for (const [label, name] of [
      ["Option picked", "select"],
      ["Set logged", "setLogged"],
      ["Rest over", "restOver"],
      ["New best", "newBest"],
    ]) {
      fireEvent.click(
        screen.getByRole("button", { name: `Feel it: ${label}` })
      );
      expect(haptic).toHaveBeenLastCalledWith(name, { sample: true });
    }
    // Every bar beats, at the moment its tap or buzz is played.
    const bars = ["setLogged", "restOver", "newBest"] as const;
    expect(beat.mock.calls.map(([, timing]) => timing.delay)).toEqual([
      0,
      ...bars.flatMap((name) =>
        SIGNATURES[name].events.map((e) => e.at * 1000)
      ),
    ]);
  });

  it("draws each from the shape the phone plays: a bar an event", () => {
    render(<HapticsGroup />);
    const bars = (label: string) =>
      screen
        .getByRole("button", { name: `Feel it: ${label}` })
        .parentElement!.querySelectorAll("[data-at]");
    expect(bars("Option picked")).toHaveLength(1);
    for (const [label, name] of [
      ["Set logged", "setLogged"],
      ["Rest over", "restOver"],
      ["New best", "newBest"],
    ] as const)
      expect(
        [...bars(label)].map((b) => Number((b as HTMLElement).dataset.at))
      ).toEqual(SIGNATURES[name].events.map((e) => e.at));
  });
});

/**
 * The workout's weight box, typed one key at a time as the phone's keypad
 * types: it holds kilograms, which can't keep the mark in "72,".
 */
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import SetWeightInput from "../SetWeightInput";
import type { LiftUnit } from "@/lib/liftLoad";

function Row({
  start = 0,
  unit = "kg",
  onWeight,
}: {
  start?: number;
  unit?: LiftUnit;
  onWeight?: (kg: number) => void;
}) {
  const [kg, setKg] = useState(start);
  const [ticked, setTicked] = useState(false);
  return (
    <>
      <SetWeightInput
        weightKg={kg}
        unit={unit}
        exerciseId="bench-press"
        placeholder="–"
        aria-label="Set 1 weight"
        disabled={ticked}
        className=""
        onFocus={() => {}}
        onWeight={(next) => {
          setKg(next);
          onWeight?.(next);
        }}
      />
      <button type="button" onClick={() => setKg(80)}>
        Last time
      </button>
      <button type="button" onClick={() => setTicked((was) => !was)}>
        Tick
      </button>
    </>
  );
}

/** Presses each key, checking the box shows what was typed so far. */
function press(input: HTMLElement, keys: string) {
  let shown = (input as HTMLInputElement).value;
  for (const key of keys) {
    shown += key;
    fireEvent.change(input, { target: { value: shown } });
    expect(input).toHaveValue(shown);
  }
}

describe("SetWeightInput", () => {
  it.each(["72,5", "72.5"])("types %s key by key to 72.5 kg", (keys) => {
    const onWeight = vi.fn();
    render(<Row onWeight={onWeight} />);
    const input = screen.getByRole("textbox", { name: "Set 1 weight" });
    expect(input).toHaveAttribute("inputmode", "decimal");
    fireEvent.focus(input);
    press(input, keys);
    expect(onWeight).toHaveBeenLastCalledWith(72.5);
    // Left alone, it reads as the app writes a weight.
    fireEvent.blur(input);
    expect(input).toHaveValue("72.5");
  });

  it("types a weight under one from its first 0", () => {
    const onWeight = vi.fn();
    render(<Row onWeight={onWeight} />);
    press(screen.getByRole("textbox"), "0,5");
    expect(onWeight).toHaveBeenLastCalledWith(0.5);
  });

  it("types pounds with a comma and hands over kilograms", () => {
    const onWeight = vi.fn();
    render(<Row unit="lbs" onWeight={onWeight} />);
    press(screen.getByRole("textbox"), "132,5");
    expect(onWeight.mock.lastCall?.[0]).toBeCloseTo(60.1, 2);
  });

  it("empties to its placeholder", () => {
    const onWeight = vi.fn();
    render(<Row start={70} onWeight={onWeight} />);
    const input = screen.getByRole("textbox");
    expect(input).toHaveValue("70");
    fireEvent.change(input, { target: { value: "" } });
    expect(input).toHaveValue("");
    expect(onWeight).toHaveBeenLastCalledWith(0);
  });

  it("takes nothing that isn't part of a number", () => {
    const onWeight = vi.fn();
    render(<Row start={70} onWeight={onWeight} />);
    const input = screen.getByRole("textbox");
    for (const text of ["70k", "-70", "7,0,5"])
      fireEvent.change(input, { target: { value: text } });
    expect(input).toHaveValue("70");
    expect(onWeight).not.toHaveBeenCalled();
  });

  it("shows a weight filled in from elsewhere over what was being typed", () => {
    render(<Row />);
    const input = screen.getByRole("textbox");
    press(input, "72,");
    fireEvent.click(screen.getByRole("button", { name: "Last time" }));
    expect(input).toHaveValue("80");
  });

  it("reads as a weight once its set is ticked, with no blur", () => {
    render(<Row />);
    const input = screen.getByRole("textbox");
    const tick = screen.getByRole("button", { name: "Tick" });
    press(input, "72,");
    fireEvent.click(tick);
    expect(input).toHaveValue("72");
    // Unticked to be corrected, it still does.
    fireEvent.click(tick);
    expect(input).toHaveValue("72");
  });
});

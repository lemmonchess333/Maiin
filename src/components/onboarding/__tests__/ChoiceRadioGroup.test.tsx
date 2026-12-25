// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import ChoiceRadioGroup, { type ChoiceRadioOption } from "../ChoiceRadioGroup";

afterEach(cleanup);

type Activity = "both" | "running" | "lifting";

const OPTIONS: ChoiceRadioOption<Activity>[] = [
  {
    value: "both",
    label: "Run + strength",
    desc: "Lifts and runs in one week",
    art: { kind: "hybrid" },
    tone: "neutral",
  },
  {
    value: "running",
    label: "Running first",
    desc: "Runs only. Add lifting any time",
    art: { kind: "run", pose: "run-easy" },
    tone: "running",
  },
  {
    value: "lifting",
    label: "Strength first",
    desc: "Lifts only. Add runs any time",
    art: { kind: "exercise", id: "bench-press" },
    tone: "lifting",
  },
];

describe("ChoiceRadioGroup", () => {
  it("exposes radiogroup + radio semantics with label-only accessible name and description", () => {
    render(
      <ChoiceRadioGroup
        ariaLabel="Training activities"
        options={OPTIONS}
        value="lifting"
        onChange={() => {}}
      />
    );
    expect(
      screen.getByRole("radiogroup", { name: "Training activities" })
    ).toBeInTheDocument();

    const strength = screen.getByRole("radio", { name: "Strength first" });
    expect(strength).toHaveAttribute("aria-checked", "true");
    expect(strength).toHaveAttribute("tabindex", "0");
    expect(strength).toHaveAccessibleDescription(
      "Lifts only. Add runs any time"
    );

    const running = screen.getByRole("radio", { name: "Running first" });
    expect(running).toHaveAttribute("aria-checked", "false");
    expect(running).toHaveAttribute("tabindex", "-1");
  });

  it("supports arrow, Home, End keyboard navigation and roving focus", () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <ChoiceRadioGroup
        ariaLabel="Training activities"
        options={OPTIONS}
        value="both"
        onChange={onChange}
      />
    );
    const both = screen.getByRole("radio", { name: "Run + strength" });
    fireEvent.keyDown(both, { key: "ArrowDown" });
    expect(onChange).toHaveBeenLastCalledWith("running");

    fireEvent.keyDown(both, { key: "ArrowUp" });
    expect(onChange).toHaveBeenLastCalledWith("lifting");

    fireEvent.keyDown(both, { key: "End" });
    expect(onChange).toHaveBeenLastCalledWith("lifting");

    rerender(
      <ChoiceRadioGroup
        ariaLabel="Training activities"
        options={OPTIONS}
        value="lifting"
        onChange={onChange}
      />
    );
    fireEvent.keyDown(screen.getByRole("radio", { name: "Strength first" }), {
      key: "Home",
    });
    expect(onChange).toHaveBeenLastCalledWith("both");
  });

  it("applies sport-coded and neutral selected rings per option tone", () => {
    const { rerender } = render(
      <ChoiceRadioGroup
        ariaLabel="Training activities"
        options={OPTIONS}
        value="running"
        onChange={() => {}}
      />
    );
    expect(
      screen.getByRole("radio", { name: "Running first" }).className
    ).toMatch(/border-running/);

    rerender(
      <ChoiceRadioGroup
        ariaLabel="Training activities"
        options={OPTIONS}
        value="both"
        onChange={() => {}}
      />
    );
    expect(
      screen.getByRole("radio", { name: "Run + strength" }).className
    ).toMatch(/border-foreground/);
  });
});

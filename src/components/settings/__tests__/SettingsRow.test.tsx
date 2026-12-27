/**
 * A row with a value, where the two no longer fit side by side.
 *
 * "Experience" beside "Intermediate" broke before its last letter on a
 * 320px phone, and "Training" beside "General fitness" at larger text. The
 * value goes under the label instead, and its chevron with it: alone, the
 * chevron wrapped to the row's left. jsdom lays nothing out, so this holds
 * the parts that make it so; the words are measured in
 * `largeText.capture.spec.ts`.
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Toggle } from "@/components/ui/Toggle";
import { SettingsRow } from "../SettingsList";

describe("SettingsRow with a value", () => {
  it("never makes the label narrower than its longest word, and keeps the chevron by the value", () => {
    render(
      <ul>
        <SettingsRow
          label="Experience"
          value="Intermediate"
          onClick={() => {}}
        />
      </ul>
    );
    const column = screen.getByText("Experience").parentElement!;
    expect(column.className.split(" ")).toContain("min-w-min");
    expect(column.className.split(" ")).not.toContain("min-w-0");

    const row = screen.getByRole("button");
    const marks = row.querySelectorAll("svg");
    expect(marks).toHaveLength(1);
    expect(marks[0].parentElement).toBe(
      screen.getByText("Intermediate").parentElement
    );
    expect(marks[0].parentElement).not.toBe(row);
  });

  it("draws one chevron on a row with no value", () => {
    render(
      <ul>
        <SettingsRow label="Widgets" onClick={() => {}} />
      </ul>
    );
    const row = screen.getByRole("button", { name: "Widgets" });
    expect(row.querySelectorAll("svg")).toHaveLength(1);
  });
});

describe("SettingsRow that opens something and carries a switch", () => {
  it("is two controls side by side: the words open, the switch turns", () => {
    const open = vi.fn();
    const flip = vi.fn();
    render(
      <ul>
        <SettingsRow
          label="Meals"
          description="08:00, 12:30"
          onClick={open}
          trailing={<Toggle checked label="Meal reminders" onChange={flip} />}
        />
      </ul>
    );
    const words = screen.getByRole("button", { name: /^Meals/ });
    const toggle = screen.getByRole("switch", { name: "Meal reminders" });
    expect(words).not.toContainElement(toggle);
    // Its chevron is in the words' own button, just before the switch.
    expect(words.querySelectorAll("svg")).toHaveLength(1);
    fireEvent.click(words);
    expect(open).toHaveBeenCalledOnce();
    expect(flip).not.toHaveBeenCalled();
    fireEvent.click(toggle);
    expect(flip).toHaveBeenCalledOnce();
    expect(open).toHaveBeenCalledOnce();
  });
});

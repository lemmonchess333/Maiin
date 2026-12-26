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
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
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

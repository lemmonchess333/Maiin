import { afterEach, describe, expect, it } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import SampleWeek from "@/website/home/SampleWeek";
import { PLANNER } from "@/website/data/planner";

afterEach(cleanup);

function showWeek() {
  render(
    <MemoryRouter>
      <SampleWeek />
    </MemoryRouter>
  );
  return within(screen.getByRole("region", { name: "Sample week" }));
}

describe("Home's sample week", () => {
  it("starts on the 10K example and keeps the seven day links when the lifts change", () => {
    const sample = showWeek();
    expect(sample.getByRole("radio", { name: "10K" })).toBeChecked();
    expect(sample.getByRole("radio", { name: "2" })).toBeChecked();
    expect(sample.queryByRole("radio", { name: "None" })).toBeNull();
    expect(sample.queryByRole("radio", { name: "No race" })).toBeNull();
    expect(sample.getByRole("link")).not.toHaveAttribute("aria-describedby");
    expect(
      sample.getByRole("heading", { name: "Two lifts. Three runs." })
    ).toBeVisible();
    expect(sample.getByText(/25 km · 4 h 27 min/)).toBeVisible();
    const days = sample.getAllByRole("listitem");
    expect(days.map((day) => day.id)).toEqual([
      "monday",
      "tuesday",
      "wednesday",
      "thursday",
      "friday",
      "saturday",
      "sunday",
    ]);
    expect(days[0]).toHaveTextContent("Full Body A");
    expect(days[5]).toHaveTextContent("Long run · 10 km");

    fireEvent.click(sample.getByRole("radio", { name: "3" }));
    expect(
      sample.getByRole("heading", { name: "Three lifts. Three runs." })
    ).toBeVisible();
    expect(sample.getByText(/25 km · 5 h 18 min/)).toBeVisible();
    expect(sample.getByRole("link")).toHaveAccessibleDescription(
      "Example plan with two lifts a week."
    );
    expect(days[0]).toHaveTextContent("Full Body B");
    expect(days[5]).toHaveTextContent("Rest day");
    expect(days[6]).toHaveTextContent("Long run · 10 km");
  });

  it("keeps every session and links to the matching full plan across both sets of choices", () => {
    const sample = showWeek();
    const races = within(sample.getByRole("group", { name: "Training for" }));
    const lifts = within(sample.getByRole("group", { name: "Lifts per week" }));
    for (const [race, label, path] of [
      ["5k", "5K", "5k"],
      ["10k", "10K", "10k"],
      ["half", "Half", "half-marathon"],
      ["marathon", "Marathon", "marathon"],
    ] as const) {
      fireEvent.click(races.getByRole("radio", { name: label }));
      expect(sample.getByRole("link")).toHaveAttribute(
        "href",
        `/race-plans/${path}`
      );
      for (const n of [2, 3, 4] as const) {
        fireEvent.click(lifts.getByRole("radio", { name: String(n) }));
        const days = sample.getAllByRole("listitem");
        PLANNER[race][n].days.forEach(({ sessions }, day) => {
          for (const session of sessions) {
            if (session.minutes)
              expect(days[day]).toHaveTextContent(
                `${String(session.minutes)} min`
              );
            if (session.kind === "lift" || session.kind === "rest")
              expect(days[day]).toHaveTextContent(session.name);
          }
        });
      }
    }
  });
});

it("preserves a runner’s choice when previewing a lifting plan on Race Plans", () => {
  render(<SampleWeek extended />, { wrapper: MemoryRouter });
  fireEvent.click(screen.getByRole("radio", { name: "None" }));
  expect(screen.getByText(/^Three runs, about/)).toBeVisible();
  expect(screen.getByText("Free to race day.")).toBeVisible();
  fireEvent.click(screen.getByRole("radio", { name: "No race" }));
  expect(screen.getByText(/^Two lifts, about/)).toBeVisible();
  expect(screen.getAllByRole("listitem")).toHaveLength(7);
  fireEvent.click(screen.getByRole("radio", { name: "Half" }));
  expect(screen.getByRole("radio", { name: "None" })).toBeChecked();
  expect(screen.getByText(/^Four runs, about/)).toBeVisible();
  expect(screen.getByRole("link")).toHaveAccessibleDescription(
    "Example plan with two lifts a week."
  );
});

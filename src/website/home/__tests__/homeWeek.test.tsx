/** The example account behind the homepage and its lifting and food screens. */
import { useRef } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { MEAL_LABELS } from "@/components/food/mealConstants";
import { FOOD_LOG } from "@/website/data/food";
import { TYPED_EXAMPLES } from "@/website/data/foodPage";

import { listed, NEXT_MONDAY, sessionOn } from "@/website/home/facts";

import SampleWeek from "@/website/home/SampleWeek";
import Home from "@/website/pages/Home";
import SetLogger from "@/website/parts/SetLogger";
import { useSetLog } from "@/website/parts/useSetLog";

afterEach(cleanup);

describe("Friday's food log", () => {
  it("names a meal's slot as the app does", () => {
    const slots = Object.values(MEAL_LABELS);
    for (const meal of [...FOOD_LOG, ...TYPED_EXAMPLES])
      expect(slots).toContain(meal.slot);
  });
});

describe("the set log", () => {
  const squat = sessionOn("mon").exercises![0];
  function Log() {
    const card = useRef<HTMLDivElement>(null);
    const log = useSetLog(card, squat.sets);
    return (
      <SetLogger
        ref={card}
        exercise={squat}
        next={NEXT_MONDAY}
        when="Next Monday"
        log={log}
      />
    );
  }

  it("is finished as sent, then takes a press a set", () => {
    render(<Log />);
    expect(screen.getAllByText("Done", { selector: "td *" })).toHaveLength(3);
    expect(screen.getByText("All three done.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /again/ }));
    expect(screen.getAllByText("Not yet")).toHaveLength(3);
    for (const set of [1, 2, 3])
      fireEvent.click(screen.getByText(`Log set ${String(set)}`));
    expect(screen.queryAllByText("Not yet")).toHaveLength(0);
    expect(screen.getByText(/Next Monday, 3 × 9 at 52.5 kg/)).toHaveTextContent(
      "Reps go up first, then the weight."
    );
  });

  it("keeps a keyboard's place as its two buttons take turns", () => {
    render(<Log />);
    const again = screen.getByRole("button", { name: /again/ });
    again.focus();
    fireEvent.click(again);
    const next = screen.getByText("Log set 1");
    expect(next).toHaveFocus();
    for (const _ of [1, 2, 3]) fireEvent.click(next);
    expect(again).toHaveFocus();
  });

  it("takes no focus from elsewhere on the page", () => {
    render(<Log />);
    fireEvent.click(screen.getByRole("button", { name: /again/ }));
    expect(document.body).toHaveFocus();
  });
});

describe("Home", () => {
  it("puts one priority photo and the link to the planner before the sample", () => {
    render(<Home />, { wrapper: MemoryRouter });
    const title = screen.getByRole("heading", { level: 1 });
    expect(title).toHaveAccessibleName("Your runs. Your lifts. One plan.");
    const hero = title.closest("section")!;
    const images = hero.querySelectorAll("img");
    expect(images).toHaveLength(2); // Hero and post-release badge
    expect(images[0].src).toContain("home-run-intervals");
    expect(images[0]).toHaveAttribute("fetchpriority", "high");
    const link = screen.getByRole("link", { name: "Try a sample week" });
    expect(link).toHaveAttribute("href", "#sample-week");
    expect(document.getElementById("sample-week")).toHaveAttribute(
      "tabindex",
      "-1"
    );
    fireEvent.click(screen.getByRole("radio", { name: "Food" }));
    expect(screen.getByText(/Three meals logged/)).toHaveTextContent(
      "830 calories left"
    );
  });
});

it("says what the two coaches' clips say (home/voices/README.md)", () => {
  const work = sessionOn("tue").steps?.find((step) => step.kind === "work");
  expect(work?.cue).toBe("Rep 1 of 3. Settle in, don't over-cook it.");
});

it("lists things as a person writes them", () => {
  expect(listed([12, 12, 12])).toBe("12, 12 and 12");
  expect(listed(["Quads"])).toBe("Quads");
});

it("can also show a running-only or a lifting-only week on Race Plans", () => {
  render(<SampleWeek extended />, { wrapper: MemoryRouter });
  fireEvent.click(screen.getByRole("radio", { name: "Half" }));
  fireEvent.click(screen.getByRole("radio", { name: "None" }));
  expect(
    screen.getByText(/The first week of your first longer plan is free/)
  ).toBeInTheDocument();
  expect(
    screen.getByRole("link", { name: /See the full half marathon/ })
  ).toHaveAttribute("href", "/race-plans/half-marathon");
  fireEvent.click(screen.getByRole("radio", { name: "No race" }));
  expect(screen.getByText("Free, every week of it.")).toBeInTheDocument();
  expect(screen.queryByRole("radio", { name: "None" })).toBeNull();
  expect(screen.getByRole("radio", { name: "2" })).toBeChecked();
  expect(screen.getByRole("link", { name: /See lifting/ })).toHaveAttribute(
    "href",
    "/lifting"
  );
});

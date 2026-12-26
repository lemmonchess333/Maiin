/**
 * Home's week, pressed: the log ticks and says what comes next, the race and
 * the number of lifts lay the week out again, a missed lift moves and a
 * lighter one shrinks. And what Home says of the recorded coaches is what
 * its two clips hold.
 */
import { useRef } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { MEAL_LABELS } from "@/components/food/mealConstants";
import { FOOD_LOG } from "@/website/data/food";
import { TYPED_EXAMPLES } from "@/website/data/foodPage";
import Closer from "@/website/home/Closer";
import { listed, NEXT_MONDAY, sessionOn } from "@/website/home/facts";
import Friday from "@/website/home/Friday";
import Home from "@/website/pages/Home";
import SetLogger from "@/website/parts/SetLogger";
import { useSetLog } from "@/website/parts/useSetLog";

afterEach(cleanup);

describe("Friday's food log", () => {
  it("lists the latest meal first, as the app does", () => {
    render(<Friday />, { wrapper: MemoryRouter });
    const log = screen.getByText("Food log").closest(".site-card");
    expect(
      [...log!.querySelectorAll("li")].map(
        (meal) => meal.textContent.match(/\d\d:\d\d/)?.[0]
      )
    ).toEqual(["19:31", "16:20", "13:13", "07:40"]);
  });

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

describe("the week on Home", () => {
  it("is laid out again for another race, each day then a link to that plan's page", async () => {
    render(
      <MemoryRouter>
        <Home />
      </MemoryRouter>
    );
    const [marathon] = screen.getAllByRole("radio", { name: "Marathon" });
    expect(
      screen.getByRole("link", { name: /^Tuesday, 3 × 2K/ })
    ).toHaveAttribute("href", "#tuesday");
    fireEvent.click(marathon);
    expect(
      await screen.findByRole(
        "list",
        { name: "Week 6 of a marathon plan" },
        { timeout: 10_000 }
      )
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /^Sunday, Long 16 km/ })
    ).toHaveAttribute("href", "/race-plans/marathon");
    // The page tells the 10K week alone, so nothing else leads into it.
    const [strip] = screen.getAllByRole("list", {
      name: "Week 6 of a marathon plan",
    });
    expect(strip.querySelectorAll('a[href^="#"]')).toHaveLength(0);
    expect(
      screen.getByText(/The first week of this plan is free/)
    ).toBeInTheDocument();
  });
});

describe("a week nearer yours", () => {
  it("comes from the planner, with what it adds up to and its plan's page", async () => {
    render(
      <MemoryRouter>
        <Closer />
      </MemoryRouter>
    );
    expect(screen.getByText(/^Three runs and two lifts/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Half" }));
    fireEvent.click(screen.getByRole("radio", { name: "None" }));
    expect(
      await screen.findByText(/^Four runs, about/, undefined, {
        timeout: 10_000,
      })
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "The first week of your first longer plan is free. The rest is part of Pro."
      )
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /See the whole half/ })
    ).toHaveAttribute("href", "/race-plans/half-marathon");
    // No race, and so no lifts either, would be an empty week: it has two.
    fireEvent.click(screen.getByRole("radio", { name: "No race" }));
    expect(await screen.findByText(/^Two lifts, about/)).toBeInTheDocument();
    expect(screen.getByText("Free, every week of it.")).toBeInTheDocument();
    expect(screen.queryByRole("radio", { name: "None" })).toBeNull();
    expect(screen.getByRole("link", { name: /See lifting/ })).toHaveAttribute(
      "href",
      "/lifting"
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

/**
 * The parts every page shares: what a visitor chooses with is a native
 * radio, each named by its choice; an answer can be linked to; and the
 * price card says only what the app's own plans say, and nothing about
 * paying by card until the owner turns that on.
 */
import { useState } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { PRO_PLANS } from "@/lib/proPlans";
import Choice from "@/website/parts/Choice";
import CoverWord from "@/website/parts/CoverWord";
import LiftFigure from "@/website/parts/LiftFigure";
import PriceCard from "@/website/parts/PriceCard";
import Questions from "@/website/parts/Questions";
import Segmented from "@/website/parts/Segmented";

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("the drawn squat", () => {
  it("fetches its moving pictures once somebody is there, not as the page opens", () => {
    let see: (entries: { isIntersecting: boolean }[]) => void = () => undefined;
    const observe = vi.fn();
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(callback: typeof see) {
          see = callback;
        }
        observe = observe;
        disconnect = () => undefined;
      }
    );
    const { container } = render(<LiftFigure />);
    // A tall screen has him near from the first moment.
    expect(observe).not.toHaveBeenCalled();
    fireEvent.scroll(window);
    expect(observe).toHaveBeenCalledOnce();
    expect(container.querySelectorAll("img")).toHaveLength(1);
    act(() => see([{ isIntersecting: true }]));
    expect(container.querySelectorAll("img")).toHaveLength(4);
  });
});

describe("choices", () => {
  it("are radios in a named group, each named by its choice", () => {
    const Both = () => {
      const [unit, setUnit] = useState<"km" | "mi">("km");
      const [plan, setPlan] = useState<"lift" | "run">("lift");
      return (
        <>
          <Segmented
            label="Unit"
            options={[
              { value: "km", label: "Kilometres" },
              { value: "mi", label: "Miles" },
            ]}
            value={unit}
            onChange={setUnit}
          />
          <Choice
            label="Plan"
            options={[
              { value: "lift", title: "Lift", line: "Three days", tag: "Pro" },
              { value: "run", title: "Run" },
            ]}
            value={plan}
            onChange={setPlan}
          />
        </>
      );
    };
    render(<Both />);
    expect(screen.getByRole("group", { name: "Unit" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Kilometres" })).toBeChecked();
    fireEvent.click(screen.getByRole("radio", { name: "Miles" }));
    expect(screen.getByRole("radio", { name: "Miles" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "Kilometres" })).not.toBeChecked();
    // Two groups on a page do not share a choice.
    expect(screen.getByRole("radio", { name: "Lift Pro" })).toBeChecked();
    expect(
      screen.getByRole("radio", { name: "Lift Pro" })
    ).toHaveAccessibleDescription("Three days");
  });
});

describe("a drawn word", () => {
  it("is read as the word", () => {
    render(<CoverWord word="Monday" tone="lift" as="h2" />);
    expect(screen.getByRole("heading", { name: "Monday" })).toBeInTheDocument();
  });
});

describe("Questions", () => {
  const items = [
    { q: "First?", a: "One." },
    { id: "cancel", q: "Cancel?", a: "In Settings." },
  ];
  const open = () =>
    [...document.querySelectorAll("details")].map((d) => d.open);

  it("opens the first, and the one an address names", () => {
    render(
      <MemoryRouter initialEntries={["/help"]}>
        <Questions title="Help" items={items} />
      </MemoryRouter>
    );
    expect(open()).toEqual([true, false]);
    cleanup();
    render(
      <MemoryRouter initialEntries={["/help#cancel"]}>
        <Questions title="Help" items={items} />
      </MemoryRouter>
    );
    expect(open()).toEqual([true, true]);
  });
});

describe("the price card", () => {
  it("has each plan's own price, and says when the free days end", () => {
    render(<PriceCard web={false} />);
    for (const plan of PRO_PLANS) {
      expect(
        screen.getByRole("radio", { name: new RegExp(plan.price) })
      ).toBeInTheDocument();
    }
    expect(screen.getAllByText(/until you cancel/)).toHaveLength(
      PRO_PLANS.length
    );
    expect(screen.queryByText(/card/i)).toBeNull();
    expect(document.querySelector('a[href^="/pro/buy"]')).toBeNull();
  });

  it("with web selling on, says the card way has no free days", () => {
    render(<PriceCard web />);
    const line = screen.getByRole("link", { name: /by card/ }).closest("p");
    expect(line).toHaveTextContent("No free days this way");
    // Only a year is sold there.
    expect(line).toHaveAttribute("data-plan", "yearly");
  });
});

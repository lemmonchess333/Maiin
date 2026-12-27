/**
 * The small wheel on the portion sheets: what is logged solid, the portion
 * striped after it, and never past the end of the arc.
 */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import AfterLogging from "../AfterLogging";
import { groupText } from "@/test/localeGrouping";

const day = {
  calories: 1200,
  protein: 60,
  calorieTarget: 2400,
  proteinTarget: 150,
};

/** Each arc's start and length, as shares of the whole arc. */
function arcs() {
  const [track, ...rest] = [
    ...document.querySelectorAll<SVGCircleElement>(
      "[data-after-logging] circle"
    ),
  ];
  const length = (el: Element) =>
    Number(el.getAttribute("stroke-dasharray")!.split(" ")[0]);
  const whole = length(track);
  return rest.map((el) => ({
    striped: el.style.stroke.includes("url("),
    from:
      Math.round(
        Math.abs(Number(el.getAttribute("stroke-dashoffset")) / whole) * 100
      ) / 100,
    share: Math.round((length(el) / whole) * 100) / 100,
  }));
}

afterEach(cleanup);

describe("AfterLogging", () => {
  it("stripes the portion on from what is logged", () => {
    render(<AfterLogging day={day} portion={{ calories: 600, protein: 40 }} />);
    expect(arcs()).toEqual([
      { striped: true, from: 0.5, share: 0.25 },
      { striped: false, from: 0, share: 0.5 },
    ]);
    // The words are the reading; the drawing is not read out.
    expect(
      screen.getByText("600 kcal and 50g protein left after this")
    ).toBeInTheDocument();
    expect(
      screen.getByText(`${groupText(1200)} → 600 kcal left`)
    ).toBeInTheDocument();
  });

  it("stops at the end of the arc, and says how far over", () => {
    render(
      <AfterLogging day={day} portion={{ calories: 1500, protein: 40 }} />
    );
    expect(arcs()[0]).toEqual({ striped: true, from: 0.5, share: 0.5 });
    expect(
      screen.getByText(`${groupText(1200)} left → 300 kcal over`)
    ).toBeInTheDocument();
  });

  it("draws no solid arc on an empty day, and no stripes on a full one", () => {
    const { rerender } = render(
      <AfterLogging
        day={{ ...day, calories: 0 }}
        portion={{ calories: 600, protein: 40 }}
      />
    );
    expect(arcs()).toEqual([{ striped: true, from: 0, share: 0.25 }]);
    rerender(
      <AfterLogging
        day={{ ...day, calories: 2600 }}
        portion={{ calories: 600, protein: 40 }}
      />
    );
    expect(arcs()).toEqual([{ striped: false, from: 0, share: 1 }]);
  });

  it("is not there without a calorie target to count against", () => {
    const { container } = render(
      <AfterLogging
        day={{ ...day, calorieTarget: 0 }}
        portion={{ calories: 600, protein: 40 }}
      />
    );
    expect(container).toBeEmptyDOMElement();
  });
});

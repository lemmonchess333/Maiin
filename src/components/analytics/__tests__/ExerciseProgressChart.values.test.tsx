import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { THEME } from "@/lib/theme";
import ExerciseProgressChart, {
  type ExerciseProgressPoint,
} from "../ExerciseProgressChart";

const point = (value: number, date = "2026-10-27"): ExerciseProgressPoint => ({
  id: `${date}-${value}`,
  date,
  value,
  isPR: false,
});

function draw(
  data: ExerciseProgressPoint[],
  metricLabel: string,
  unit: string
) {
  render(
    <ExerciseProgressChart
      data={data}
      accent={THEME.lifting}
      metricLabel={metricLabel}
      unit={unit}
      chosen={data.length - 1}
      onChoose={() => {}}
    />
  );
}

describe("exercise chart values", () => {
  it("keeps the fractional load and unit in what is said of the chart and of a session", () => {
    draw([point(80, "2026-10-20"), point(82.5)], "Max weight", "kg");
    const load = new Intl.NumberFormat().format(82.5);
    expect(
      screen.getByRole("img", { name: /Max weight/ })
    ).toHaveAccessibleName(
      expect.stringContaining(`Latest value: ${load} kg.`)
    );
    expect(screen.getByRole("slider", { name: "Session" })).toHaveAttribute(
      "aria-valuetext",
      `27 Oct, ${load} kg`
    );
  });

  it("uses pounds without rounding them to a whole load", () => {
    draw([point(181.9)], "Max weight", "lb");
    expect(screen.getByRole("img")).toHaveAccessibleName(
      expect.stringContaining(
        `Latest value: ${new Intl.NumberFormat().format(181.9)} lb.`
      )
    );
  });

  it("keeps hold duration distinct from weight", () => {
    draw([point(30, "2026-10-20"), point(45)], "Longest hold", "s");
    expect(screen.getByRole("img")).toHaveAccessibleName(
      /Longest hold.*Latest value: 45 seconds/
    );
    expect(screen.getByRole("slider")).toHaveAttribute(
      "aria-valuetext",
      "27 Oct, 45 seconds"
    );
  });

  it("draws one session as where the line will start, with nothing to choose", () => {
    const { container } = render(
      <ExerciseProgressChart
        data={[{ ...point(60), isPR: true }]}
        accent={THEME.lifting}
        metricLabel="Estimated max"
        unit="kg"
        chosen={0}
        onChoose={() => {}}
      />
    );
    expect(screen.queryByRole("slider")).toBeNull();
    expect(container.querySelector("[data-chosen-point]")).not.toBeNull();
    // A first session is a best only because there is nothing to beat.
    expect(container.querySelector(".fill-achievement")).toBeNull();
  });
});

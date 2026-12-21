import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import AnalyticsMuscles from "../AnalyticsMuscles";
import type { MuscleWeekVolume } from "@/lib/performedVolume";
import {
  classifyVolume,
  judgementLandmark,
  type JudgementMuscle,
} from "@/features/program/volumeModel";

vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/hooks/useIsDarkTheme", () => ({ useIsDarkTheme: () => true }));
vi.mock("@/hooks/useReducedMotion", () => ({ useReducedMotion: () => true }));

afterEach(cleanup);

function row(muscle: JudgementMuscle, setsPerWeek: number): MuscleWeekVolume {
  const landmark = judgementLandmark("hypertrophy", muscle);
  return {
    muscle,
    setsPerWeek,
    landmark,
    status: classifyVolume(setsPerWeek, landmark),
  };
}

/** Text as the eye reads it, across the numerals' own spans. */
const reads = (text: string) => (_: string, el: Element | null) =>
  el?.textContent === text &&
  ![...el.children].some((child) => child.textContent === text);

/* The overview's muscles (Hist7 call 3): Lifting's card small, the same
   weeks judged the same way, opening the Lifting page. */
describe("AnalyticsMuscles", () => {
  it("says the Lifting card's line, beside the muscles below their range first", () => {
    const onOpen = vi.fn();
    render(
      <AnalyticsMuscles
        rows={[
          row("Chest", 14),
          row("Lats", 30),
          row("Quads", 3),
          row("Calves", 0),
        ]}
        weeks={4}
        firstWeek={false}
        soFar={[]}
        onOpen={onOpen}
      />
    );
    expect(
      screen.getByRole("region", { name: "Muscles each week" })
    ).toBeInTheDocument();
    expect(screen.getByTestId("muscle-week-line")).toHaveTextContent(
      "1 of 4 muscles on target. Quads and calves are below their range."
    );
    const listed = [
      ...document.querySelectorAll("span.truncate.text-foreground"),
    ].map((el) => el.textContent);
    expect(listed).toEqual(["Quads", "Calves", "Lats", "Chest"]);
    const { low, high } = judgementLandmark("hypertrophy", "Quads");
    expect(screen.getByText(reads(`3 of ${low}–${high}`))).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button"));
    expect(onOpen).toHaveBeenCalledOnce();
  });

  it("counts the muscles trained so far before the first full week", () => {
    render(
      <AnalyticsMuscles
        rows={[]}
        weeks={0}
        firstWeek={false}
        soFar={[
          { muscle: "Chest", sets: 4 },
          { muscle: "Triceps", sets: 1 },
        ]}
        onOpen={vi.fn()}
      />
    );
    expect(screen.getByTestId("muscle-week-line")).toHaveTextContent(
      "You’ve trained 2 of 14 muscles so far."
    );
    expect(screen.getByText(reads("1 set"))).toBeInTheDocument();
  });

  it("leaves the card out when nothing was lifted in the weeks", () => {
    const { container: none } = render(
      <AnalyticsMuscles
        rows={[]}
        weeks={0}
        firstWeek={false}
        soFar={[]}
        onOpen={vi.fn()}
      />
    );
    expect(none).toBeEmptyDOMElement();
    cleanup();
    const { container: lapsed } = render(
      <AnalyticsMuscles
        rows={[row("Chest", 0), row("Quads", 0)]}
        weeks={4}
        firstWeek={false}
        soFar={[]}
        onOpen={vi.fn()}
      />
    );
    expect(lapsed).toBeEmptyDOMElement();
  });
});

import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import ExerciseRowSummary from "../ExerciseRowSummary";
import { LiftUnitContext } from "@/hooks/useLiftUnit";
import ExerciseThumb from "../ExerciseThumb";

function exercise(over: Record<string, unknown> = {}) {
  return {
    exerciseId: "bench-press",
    name: "Bench Press",
    sets: 3,
    reps: 8,
    repUnit: undefined,
    weight: 80,
    notes: undefined,
    ...over,
  } as Parameters<typeof ExerciseRowSummary>[0]["exercise"];
}

describe("ExerciseThumb — each exercise's picture", () => {
  it("shows the cut-out drawing when the exercise has released art", () => {
    const { container } = render(<ExerciseThumb exerciseId="squat" />);
    const tile = container.firstElementChild as HTMLElement;
    expect(tile.dataset.thumb).toBe("drawing");
    expect(tile.querySelector("img")!.getAttribute("src")).toMatch(
      /form-art\/squat\.webp$/
    );
  });

  it("shows the released Close Grip Bench drawing", () => {
    const { container } = render(
      <ExerciseThumb exerciseId="close-grip-bench" />
    );
    const tile = container.firstElementChild as HTMLElement;
    expect(tile.dataset.thumb).toBe("drawing");
    expect(tile.querySelector("img")!.getAttribute("src")).toMatch(
      /form-art\/close-grip-bench\.webp$/
    );
  });

  it.each(["Back Squat", "back-squat", "Barbell Back Squat"])(
    "draws %s with the squat's drawing, not the generic tile",
    (logged) => {
      /* The PRs tab passes a lift's NAME when the name is not a catalogue
         name, and a seeded or imported session carries "back-squat" as its
         id: both fell through to the dumbbell while Squat had art. */
      const { container } = render(<ExerciseThumb exerciseId={logged} />);
      const tile = container.firstElementChild as HTMLElement;
      expect(tile.dataset.thumb).toBe("drawing");
      expect(tile.querySelector("img")!.getAttribute("src")).toMatch(
        /form-art\/squat\.webp$/
      );
    }
  );

  it("shows the released Front Squat drawing", () => {
    const { container } = render(<ExerciseThumb exerciseId="Front Squat" />);
    const tile = container.firstElementChild as HTMLElement;
    expect(tile.dataset.thumb).toBe("drawing");
    expect(tile.querySelector("img")!.getAttribute("src")).toMatch(
      /form-art\/front-squat\.webp$/
    );
  });

  it("falls back to a dumbbell for an exercise the library does not know", () => {
    const { container } = render(<ExerciseThumb exerciseId="my-own-lift" />);
    const tile = container.firstElementChild as HTMLElement;
    expect(tile.dataset.thumb).toBe("icon");
    expect(tile.querySelector("img")).toBeNull();
    expect(tile.querySelector("svg")).not.toBeNull();
  });

  it("is decorative: the name beside it carries the meaning", () => {
    const { container } = render(<ExerciseThumb exerciseId="bench-press" />);
    expect(container.firstElementChild).toHaveAttribute("aria-hidden", "true");
  });
});

describe("ExerciseRowSummary — one row's words", () => {
  it("carries the line when the plan lowered the lift itself", () => {
    const { container } = render(
      <ExerciseRowSummary
        exercise={exercise({
          weight: 90,
          reps: 5,
          lowered: {
            exerciseId: "bench-press",
            from: 100,
            unit: "kg",
            target: 5,
          },
        })}
      />
    );
    expect(container).toHaveTextContent(
      "Down from 100 kg: two sessions under 5 reps"
    );
  });

  it("carries the line when the target climbed past its range (Pgm7 A3)", () => {
    const { container } = render(
      <ExerciseRowSummary
        exercise={exercise({
          exerciseId: "lateral-raise",
          name: "Lateral Raise",
          weight: 10,
          reps: 16,
          baseReps: 12,
          repRangeMax: 15,
          progressionType: "double",
          stretched: {
            exerciseId: "lateral-raise",
            weight: 10,
            next: 12.5,
            ceiling: 19,
          },
        })}
      />
    );
    expect(container).toHaveTextContent("3 sets × 12–16 reps · 10 kg");
    expect(container).toHaveTextContent(
      "Up to 19 reps on 10 kg: 12.5 kg is a big jump"
    );
  });

  it("reads its loads in lb for a lifter who lifts in lb (Lift18)", () => {
    const { container } = render(
      <LiftUnitContext value="lbs">
        <ExerciseRowSummary
          exercise={exercise({
            weight: 90,
            reps: 5,
            lowered: {
              exerciseId: "bench-press",
              from: 100,
              unit: "kg",
              target: 5,
            },
          })}
          lastSets={[
            { weightKg: 100, reps: 4 },
            { weightKg: 100, reps: 4 },
            { weightKg: 90, reps: 5 },
          ]}
        />
      </LiftUnitContext>
    );
    // Prescribed target snaps to loadable lb plates (90 kg = 198.4 lb → 200 lb),
    // while historical Last sets keep exact recorded loads.
    expect(container).toHaveTextContent("· 200 lb");
    expect(container).toHaveTextContent("Last: 220.5 lb × 4, 4 · 198.4 lb × 5");
    expect(container).toHaveTextContent(
      "Down from 220.5 lb: two sessions under 5 reps"
    );
    expect(container).not.toHaveTextContent("kg");
  });

  it("respects small plates when rounding prescribed lb barbell targets", () => {
    const { container } = render(
      <LiftUnitContext value="lbs">
        <ExerciseRowSummary
          exercise={exercise({ weight: 80, reps: 8 })}
          smallPlates
        />
      </LiftUnitContext>
    );
    // 80 kg = 176.37 lb → 177.5 lb with 2.5 lb small-plate steps.
    expect(container).toHaveTextContent("· 177.5 lb");
  });

  it("reads a kettlebell in whole lb, as the bell is labelled (Lift18)", () => {
    const { container } = render(
      <LiftUnitContext value="lbs">
        <ExerciseRowSummary
          exercise={exercise({
            exerciseId: "kettlebell-swing",
            name: "Kettlebell Swing",
            weight: 16,
            reps: 15,
          })}
          lastSets={[
            { weightKg: 16, reps: 15 },
            { weightKg: 16, reps: 15 },
          ]}
        />
      </LiftUnitContext>
    );
    expect(container).toHaveTextContent("· 35 lb");
    expect(container).toHaveTextContent("Last: 35 lb × 15, 15");
    expect(container).not.toHaveTextContent("35.3");
  });

  it("states a climbing lift's range, and a fixed lift's target (Lift4 (3))", () => {
    const { container, rerender } = render(
      <ExerciseRowSummary
        exercise={exercise({
          reps: 10,
          baseReps: 8,
          repRangeMax: 12,
          progressionType: "double",
          weight: 60,
        })}
      />
    );
    expect(container).toHaveTextContent("3 sets × 8–12 reps · 60 kg");
    rerender(
      <ExerciseRowSummary
        exercise={exercise({
          reps: 5,
          baseReps: 5,
          repRangeMax: 7,
          progressionType: "linear",
          weight: 100,
        })}
      />
    );
    expect(container).toHaveTextContent("3 sets × 5 reps · 100 kg");
  });

  it("states a weighted lift's prescription and last set with their loads", () => {
    const { container } = render(
      <ExerciseRowSummary
        exercise={exercise()}
        lastSets={[{ weightKg: 77.5, reps: 8 }]}
      />
    );
    expect(screen.getByText("Bench Press")).toBeInTheDocument();
    expect(container).toHaveTextContent("3 sets × 8 reps · 80 kg");
    expect(container).toHaveTextContent("Last: 77.5 kg × 8");
  });

  it("prints a bodyweight lift's load as weight added to it (Pgm8 L6)", () => {
    // Chin-ups once read "Last: 35 kg x 12", a load a swap had handed them
    // printed as the lift's own (repaired since, `migrations.ts`). The row
    // then left a bodyweight lift's load out, but the plan now follows the
    // weight on the belt, so the row says it, as weight added to the body.
    const { container } = render(
      <ExerciseRowSummary
        exercise={exercise({
          exerciseId: "pull-ups",
          name: "Pull-Ups",
          reps: 9,
          weight: 10,
        })}
        lastSets={[
          { weightKg: 10, reps: 8 },
          { weightKg: 10, reps: 8 },
          { weightKg: 10, reps: 8 },
        ]}
      />
    );
    expect(container).toHaveTextContent("3 sets × 9 reps · +10 kg");
    expect(container).toHaveTextContent("Last: +10 kg × 8, 8, 8");
  });

  it("names each load a bodyweight lift's sets were done at, and none as BW", () => {
    const { container } = render(
      <ExerciseRowSummary
        exercise={exercise({
          exerciseId: "pull-ups",
          name: "Pull-Ups",
          reps: 8,
          weight: 0,
        })}
        lastSets={[
          { weightKg: 5, reps: 8 },
          { weightKg: 0, reps: 12 },
          { weightKg: 0, reps: 11 },
        ]}
      />
    );
    expect(container).toHaveTextContent("Last: +5 kg × 8 · BW × 12, 11");
    expect(container).not.toHaveTextContent("· +0");
  });

  it("gives a timed exercise its seconds", () => {
    const { container } = render(
      <ExerciseRowSummary
        exercise={exercise({ reps: 30, repUnit: "seconds", weight: 0 })}
        lastSets={[{ weightKg: 0, reps: 30 }]}
      />
    );
    expect(container).toHaveTextContent("3 sets × 30 s");
    expect(container).not.toHaveTextContent("reps");
    expect(container).toHaveTextContent("Last: 30 s");
  });

  it("shows the day's note only where the row asks for it", () => {
    const { rerender, container } = render(
      <ExerciseRowSummary
        exercise={exercise({ notes: "Pause at the chest" })}
      />
    );
    expect(container).not.toHaveTextContent("Pause at the chest");
    rerender(
      <ExerciseRowSummary
        exercise={exercise({ notes: "Pause at the chest" })}
        showNotes
      />
    );
    expect(container).toHaveTextContent("Pause at the chest");
  });

  it("leaves its drawing to a row that draws it as a button of its own", () => {
    /* Train's drawing opens the form guide, and a button cannot sit in
       the row's own; the reorder rows keep the summary's. */
    const { rerender, container } = render(
      <ExerciseRowSummary exercise={exercise()} />
    );
    expect(container.querySelector("[data-thumb]")).not.toBeNull();
    rerender(<ExerciseRowSummary exercise={exercise()} showThumb={false} />);
    expect(container.querySelector("[data-thumb]")).toBeNull();
    expect(container).toHaveTextContent("Bench Press");
  });

  it("lists every set of the last session, not just the best", () => {
    // A weight held after 12, 12, 10 explains itself only if the 10 shows.
    const { container } = render(
      <ExerciseRowSummary
        exercise={exercise({ reps: 10, repRangeMax: 12, weight: 60 })}
        lastSets={[
          { weightKg: 60, reps: 12 },
          { weightKg: 60, reps: 12 },
          { weightKg: 60, reps: 10 },
        ]}
      />
    );
    expect(container).toHaveTextContent("Last: 60 kg × 12, 12, 10");
  });

  it("names each weight where the sets changed weight", () => {
    const { container } = render(
      <ExerciseRowSummary
        exercise={exercise()}
        lastSets={[
          { weightKg: 100, reps: 5 },
          { weightKg: 90, reps: 5 },
          { weightKg: 90, reps: 5 },
        ]}
      />
    );
    expect(container).toHaveTextContent("Last: 100 kg × 5 · 90 kg × 5, 5");
  });

  it("gives sets saved with no weight their reps, with no dash for the weight", () => {
    /* A Rope Tricep Pushdown saved without a weight read "Last: — × 10,
       10": a dash for the missing figure inside a line of words (DS11
       call 2), and "×" multiplying nothing. Reps alone, as the rest band
       names a set with no load ("12 reps"). */
    const { container, rerender } = render(
      <ExerciseRowSummary
        exercise={exercise({
          exerciseId: "rope-tricep-pushdown",
          name: "Rope Tricep Pushdown",
          reps: 10,
          weight: 12.5,
        })}
        lastSets={[
          { weightKg: 0, reps: 10 },
          { weightKg: 0, reps: 10 },
        ]}
      />
    );
    expect(container).toHaveTextContent("Last: 10, 10 reps");
    expect(container).not.toHaveTextContent("—");
    expect(container).not.toHaveTextContent(/Last:.*×/);
    // A weight the session moved off, then sets with none.
    rerender(
      <ExerciseRowSummary
        exercise={exercise({
          exerciseId: "rope-tricep-pushdown",
          name: "Rope Tricep Pushdown",
        })}
        lastSets={[
          { weightKg: 15, reps: 10 },
          { weightKg: 0, reps: 12 },
          { weightKg: 0, reps: 12 },
        ]}
      />
    );
    expect(container).toHaveTextContent("Last: 15 kg × 10 · 12, 12 reps");
    // A single rep is one rep.
    rerender(
      <ExerciseRowSummary
        exercise={exercise({
          exerciseId: "rope-tricep-pushdown",
          name: "Rope Tricep Pushdown",
        })}
        lastSets={[{ weightKg: 0, reps: 1 }]}
      />
    );
    expect(container).toHaveTextContent("Last: 1 rep");
  });

  it("lists a bodyweight lift's and a hold's sets too", () => {
    const { container, rerender } = render(
      <ExerciseRowSummary
        exercise={exercise({ exerciseId: "pull-ups", name: "Pull-Ups" })}
        lastSets={[
          { weightKg: 0, reps: 10 },
          { weightKg: 0, reps: 8 },
        ]}
      />
    );
    expect(container).toHaveTextContent("Last: BW × 10, 8");
    rerender(
      <ExerciseRowSummary
        exercise={exercise({ reps: 30, repUnit: "seconds", weight: 0 })}
        lastSets={[
          { weightKg: 0, reps: 30 },
          { weightKg: 0, reps: 25 },
        ]}
      />
    );
    expect(container).toHaveTextContent("Last: 30 s, 25 s");
  });

  it("sets the numbers in the lines as the words are: one face, one weight", () => {
    /* The owner's Train screenshot: "3 sets × 8 reps · 52.5 kg" and
       "Last: 52.5 kg × 10, 10, 10" read as misaligned, Archivo digits
       heavier and taller than the text face's words beside them.
       A number inside a line of text is the inline tier (DESIGN_GUIDE
       §4): `font-mono`, the text face, inheriting
       the line's weight. So no number span carries the figure face or a
       weight of its own. */
    const { container } = render(
      <ExerciseRowSummary
        exercise={exercise({ weight: 52.5 })}
        lastSets={[
          { weightKg: 52.5, reps: 10 },
          { weightKg: 52.5, reps: 10 },
          { weightKg: 52.5, reps: 10 },
        ]}
      />
    );
    const lines = [...container.querySelectorAll("p")].filter((p) =>
      /sets ×|^Last:/.test(p.textContent ?? "")
    );
    expect(lines.map((p) => p.textContent)).toEqual([
      "3 sets × 8 reps · 52.5 kg",
      "Last: 52.5 kg × 10, 10, 10",
    ]);
    for (const line of lines) {
      expect(line.className).not.toMatch(/\bfont-(?:figure|mono)\b/);
      // The spans round a fact only hold it together ("52.5 kg" on one
      // line); the number spans are the innermost ones.
      const numbers = [...line.querySelectorAll("span")].filter(
        (span) => !span.children.length && /\d/.test(span.textContent ?? "")
      );
      expect(numbers.length).toBeGreaterThan(0);
      for (const span of numbers) {
        expect(span).toHaveClass("font-mono");
        expect(span.className).not.toMatch(
          /\bfont-(?:figure|medium|semibold|bold|extrabold)\b/
        );
      }
    }
  });

  it("keeps every number in the inline number tier", () => {
    const { container } = render(
      <ExerciseRowSummary
        exercise={exercise()}
        lastSets={[
          { weightKg: 60, reps: 12 },
          { weightKg: 60, reps: 10 },
        ]}
      />
    );
    const line = [...container.querySelectorAll("p")].find((p) =>
      p.textContent?.startsWith("Last:")
    )!;
    const numbers = [...line.querySelectorAll("span")]
      .filter((span) => /^\d+$/.test(span.textContent ?? ""))
      .map((span) => [span.textContent, span.className]);
    expect(numbers).toEqual([
      ["60", "font-mono"],
      ["12", "font-mono"],
      ["10", "font-mono"],
    ]);
  });

  it("leaves the last line out when there is no last session", () => {
    const { container } = render(<ExerciseRowSummary exercise={exercise()} />);
    expect(container).not.toHaveTextContent("Last:");
  });
});

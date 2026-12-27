import { describe, expect, it } from "vitest";
import { groupInARow, sessionSetsLine, timesSets } from "@/lib/setResult";

const set = (weightKg: number, reps: number) => ({ weightKg, reps });
const line = (
  sets: ReturnType<typeof set>[],
  { top = sets[0], timed = false, id = "bench-press" as string } = {}
) => sessionSetsLine(sets, top, timed, "kg", id);

/* Each half stays on one line: the row breaks between them. */
const kept = (...halves: string[]) =>
  halves.map((half) => half.replace(/ /g, "\u00A0")).join(" · ");

describe("sessionSetsLine", () => {
  it("says equal sets once", () => {
    const four = Array.from({ length: 4 }, () => set(80, 8));
    expect(line(four)).toEqual({
      shown: kept("4 sets", "80 kg × 8"),
      spoken: "4 sets of 80 kg, 8 reps",
    });
    expect(line([set(80, 8)]).shown).toBe("80 kg × 8");
  });

  it("gives the top set and the count when they were not equal", () => {
    expect(line([set(80, 8), set(80, 8), set(80, 7)])).toEqual({
      shown: kept("3 sets", "top 80 kg × 8"),
      spoken: "Top set 80 kg, 8 reps, of 3 sets",
    });
  });

  it("writes a hold in seconds and a bodyweight set in reps", () => {
    const holds = [set(0, 45), set(0, 45)];
    expect(line(holds, { timed: true, id: "plank" }).shown).toBe(
      kept("2 sets", "45 s")
    );
    const presses = [set(0, 10), set(0, 10), set(0, 10)];
    expect(line(presses, { id: "push-ups" }).shown).toBe(
      kept("3 sets", "10 reps")
    );
  });
});

describe("groupInARow", () => {
  const same = (a: string, b: string) => a === b;

  it("joins neighbours only, and loses none", () => {
    const groups = groupInARow(["a", "a", "b", "a"], same);
    expect(groups).toEqual([
      { item: "a", start: 0, count: 2 },
      { item: "b", start: 2, count: 1 },
      { item: "a", start: 3, count: 1 },
    ]);
    expect(groupInARow([], same)).toEqual([]);
  });

  it("counts only when there is more than one", () => {
    expect(timesSets(1, "70 kg × 8")).toBe("70 kg × 8");
    expect(timesSets(3, "70 kg × 8")).toBe("3 × 70 kg × 8");
  });
});

import { expect, it } from "vitest";
import { WEEK6 } from "@/website/data/week";
import { MOVES, SWAPS } from "@/website/lifting/figures";
import { drawing, thumb } from "@/website/lifting/thumbs";

// A plan that gains a lift asks for its drawing: scripts/website/liftArt.ts.
it("has a drawing of every lift the page names", () => {
  const logged = (WEEK6.days[0].sessions[0].exercises ?? []).map(
    ({ id }) => id
  );
  expect(logged.length).toBeGreaterThan(0);
  const listed = [
    ...logged,
    ...Object.keys(MOVES),
    ...Object.values(SWAPS).flatMap((swaps) => swaps.map(({ toId }) => toId)),
  ];
  expect(listed.filter((id) => !thumb(id))).toEqual([]);
  expect(logged.filter((id) => !drawing(id))).toEqual([]);
});

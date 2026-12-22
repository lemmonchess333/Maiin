import { describe, it, expect } from "vitest";
import { ANATOMY_BACK, ANATOMY_FRONT } from "@/lib/anatomyPaths";

describe("anatomyPaths", () => {
  it("pairs every non-center muscle region symmetrically across left and right", () => {
    for (const view of [ANATOMY_FRONT, ANATOMY_BACK]) {
      const counts = new Map<string, { left: number; right: number }>();
      for (const r of view.regions) {
        if (r.side === "center") continue;
        const entry = counts.get(r.muscle) ?? { left: 0, right: 0 };
        entry[r.side] += 1;
        counts.set(r.muscle, entry);
      }
      for (const [muscle, { left, right }] of counts.entries()) {
        expect(left, `${muscle} left/right pair count`).toBe(right);
      }
    }
  });
});

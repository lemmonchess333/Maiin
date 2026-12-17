import { describe, it, expect } from "vitest";
import { ANATOMY_BACK, ANATOMY_FRONT } from "@/lib/anatomyPaths";
import { MUSCLE_MAP } from "@/components/analytics/muscleGroupTaxonomy";

describe("anatomyPaths", () => {
  it("covers every taxonomy muscle id referenced in MUSCLE_MAP", () => {
    const covered = new Set<string>([
      ...ANATOMY_FRONT.regions.map((r) => r.muscle),
      ...ANATOMY_BACK.regions.map((r) => r.muscle),
    ]);

    const missing: string[] = [];
    for (const [group, ids] of Object.entries(MUSCLE_MAP)) {
      for (const id of ids) {
        if (!covered.has(id)) {
          missing.push(`${group}:${id}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });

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

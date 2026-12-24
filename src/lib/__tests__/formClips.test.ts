/**
 * The list the form guides' clips are made from
 * (docs/exercise-art/motion/form-clips.json): every exercise is either
 * moving already or on it once, and every drawing it names ships.
 */
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { EXERCISES } from "../exercises";
import { getFormBeats } from "../formGuides";
import { FORM_MOTION } from "../formMotion.data";
import { HERO_MOTION } from "../heroMotion.data";

interface Clip {
  id: string;
  tier: 1 | 2 | 3 | "still";
  /** The drawing is redrawn or patched before a clip is made of it. */
  blocked?: string;
  first?: string;
  via?: string[];
  last?: string;
  aspect?: string;
  down?: string | string[];
  up?: string | null;
  note: string;
}
const { clips }: { clips: Clip[] } = JSON.parse(
  readFileSync("docs/exercise-art/motion/form-clips.json", "utf8")
);

describe("the list of form clips", () => {
  it("has every exercise once that has drawings and does not move", () => {
    const wanted = EXERCISES.map(({ id }) => id).filter(
      (id) =>
        getFormBeats(id) &&
        !HERO_MOTION[`form-art/${id}.webp`] &&
        !FORM_MOTION[id]
    );
    const listed = clips.map(({ id }) => id);
    // One made since is struck off here by its clip, not by hand.
    expect(wanted.filter((id) => !listed.includes(id))).toEqual([]);
    expect(new Set(listed).size).toBe(listed.length);
  });

  it.each(clips.filter(({ tier }) => tier !== "still"))(
    "$id: runs between drawings its guide shows, with a prompt for each hop",
    ({ id, first, via = [], last, aspect, down, up }) => {
      const drawings = getFormBeats(id)!.map(({ image }) => image);
      const path = [first!, ...via, last!];
      expect(new Set(path).size).toBe(path.length);
      for (const drawing of path) {
        expect(drawings).toContain(drawing);
        expect(existsSync(`public/${drawing}`)).toBe(true);
      }
      expect(["9:16", "16:9"]).toContain(aspect);
      expect([down].flat()).toHaveLength(path.length - 1);
      for (const prompt of [down, up ?? []].flat())
        expect(prompt).toMatch(/^A person .*stops exactly there/);
    }
  );

  it("says why an exercise stays on its drawings", () => {
    for (const { note } of clips.filter(({ tier }) => tier === "still"))
      expect(note).not.toBe("");
  });

  it("puts the lifts whose drawings must be fixed first after the rest", () => {
    const moving = clips.filter(({ tier }) => tier !== "still");
    for (const { blocked } of moving)
      if (blocked !== undefined) expect(blocked).toMatch(/^(redraw|patch)/);
    const first = moving.findIndex(({ blocked }) => blocked);
    if (first >= 0)
      expect(moving.slice(first).every(({ blocked }) => blocked)).toBe(true);
  });
});

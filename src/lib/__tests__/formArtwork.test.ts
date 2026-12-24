/**
 * A set's registry entry comes from its release record: the newest strict
 * approval, or the owner decision that supersedes it. None is written by
 * hand.
 */
import { describe, expect, it } from "vitest";
import { FORM_ARTWORK, formFramePaths } from "../formArtwork";
import { FORM_ART_RELEASES } from "../formArtReleases.data";
import { getFormPlayback } from "../formGuides";

describe("the artwork registry", () => {
  it("cycles the reviewed swimming rig while the ascent-only get-up stops", () => {
    expect(getFormPlayback("turkish-get-up")).toBe("sequence");
    expect(getFormPlayback("swimming")).toBe("cycle");
    expect(
      Object.keys(FORM_ARTWORK)
        .filter((id) => getFormPlayback(id) === "sequence")
        .sort()
    ).toEqual(["turkish-get-up"]);
    expect(getFormPlayback("lu-raise")).toBe("cycle");
  });
  it("builds every set from its record", () => {
    expect(Object.keys(FORM_ARTWORK).sort()).toEqual(
      Object.keys(FORM_ART_RELEASES).sort()
    );
    for (const [id, release] of Object.entries(FORM_ART_RELEASES)) {
      const frames = release.frames ?? formFramePaths(id);
      expect(FORM_ARTWORK[id], id).toEqual({
        version: release.version,
        status: release.status,
        width: release.width,
        height: release.height,
        frames,
        reference: frames[release.reference - 1],
        reviewFile: `docs/exercise-art/releases/${release.folder}/${id}.json`,
      });
    }
  });
});

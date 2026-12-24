import { FORM_ART_RELEASES, type FormArtRelease } from "./formArtReleases.data";

/** Artwork is released by exact exercise ID, never by an approximate alias. */
export interface FormArtwork {
  version: string;
  status:
    | "existing-needs-review"
    | "draft"
    | "approved"
    | "owner-released-with-findings";
  width: number;
  height: number;
  frames: readonly string[];
  reference: string;
  reviewFile?: string;
}

/** A set's six delivered frames, in playing order. */
export const formFramePaths = (id: string): string[] =>
  Array.from({ length: 6 }, (_, i) => `form-frames/${id}/${i + 1}.webp`);

/**
 * A released set. Every fact here comes from its release record, through
 * FORM_ART_RELEASES, which `npm run art:releases` writes from the records:
 * releasing a set is its record and its cues, with no registry entry to
 * copy by hand.
 */
const released = (id: string, release: FormArtRelease): FormArtwork => {
  const frames = release.frames ?? formFramePaths(id);
  return {
    version: release.version,
    status: release.status,
    width: release.width,
    height: release.height,
    frames,
    reference: frames[release.reference - 1],
    reviewFile: `docs/exercise-art/releases/${release.folder}/${id}.json`,
  };
};

export const FORM_ARTWORK: Record<string, FormArtwork> = Object.fromEntries(
  Object.entries(FORM_ART_RELEASES).map(([id, release]) => [
    id,
    released(id, release),
  ])
);

export function getReleasedFormArtwork(id: string): FormArtwork | null {
  const art = FORM_ARTWORK[id];
  if (!art || art.status === "draft" || art.frames.length !== 6) return null;
  if (
    ![
      "existing-needs-review",
      "approved",
      "owner-released-with-findings",
    ].includes(art.status)
  )
    return null;
  if (art.status !== "existing-needs-review" && !art.reviewFile) return null;
  return art;
}

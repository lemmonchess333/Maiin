/**
 * What a lift's share card says and shows beyond its figures: the session
 * by name, its best, and the drawing of its lead lift. The finish screen
 * and the saved workout's page both send these, so a session shared a week
 * later is the card it would have been on the day. The saved page used to
 * send the figures alone, and its card had no name, drawing or best on it.
 */
import type { ShareCardSheetData } from "@/components/share/ShareCardSheet";
import type { FinishTone } from "./finishMoment";
import { formArtCutoutUrl, type sessionLeadArt } from "./formArtCutouts";

export type LiftCardStory = Pick<
  ShareCardSheetData,
  "headline" | "line" | "tone" | "artSrc" | "artId" | "prCount" | "prExercise"
>;

export function liftCardStory({
  headline,
  bests,
  line,
  tone,
  art,
}: {
  headline: string;
  /** The exercise of each new best, the one worth naming first. */
  bests: readonly string[];
  /** The reward's sentence as a card says it, naming no one. */
  line?: string;
  tone?: FinishTone;
  art: ReturnType<typeof sessionLeadArt> | undefined;
}): LiftCardStory {
  return {
    headline,
    line,
    tone,
    prCount: bests.length,
    prExercise: bests[0],
    artSrc: art ? formArtCutoutUrl(art.cutout) : undefined,
    // The same drawing on the card's own page (Soc17).
    artId: art?.exerciseId,
  };
}

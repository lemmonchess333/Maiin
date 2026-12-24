/**
 * The body the muscle maps draw (`SessionMuscleMapCard`, `MuscleWeekCard`):
 * the man of the exercise drawings, front and back, so a map and a form
 * guide show the same body. `anatomyFigure.data.ts` holds his outline and
 * one shape per muscle, cut along the drawing's ink; the ink itself is a
 * see-through picture laid over them, so a muscle takes its colour and
 * keeps the drawing's shading.
 *
 * The maps light these shapes from the volume model's judgement muscles
 * (`muscleMapRegions.ts`), so a region id here is what that table names.
 */
import backInk from "@/assets/muscles/back-ink.webp";
import frontInk from "@/assets/muscles/front-ink.webp";
import { ANATOMY_FIGURE_DATA } from "./anatomyFigure.data";
import { THEME } from "./theme";

/** How hard a muscle worked, lightest first: helping, main work, and more
 *  than its range (Progress alone). */
export type AnatomyTier = "low" | "mid" | "high";

/** The drawings' own body, the same in both themes. */
export const ANATOMY_BODY = "#F1F1F2";

/** The drawings' two purples, dark for the main work and light for a muscle
 *  that helped, the same way round in both themes; Progress adds a deeper
 *  one for a muscle above its range. */
export const ANATOMY_TIERS: Record<AnatomyTier, string> = {
  low: "#B7ABFA",
  mid: THEME.drawingMain,
  high: "#32208F",
};

export interface AnatomyRegion {
  readonly muscle: string;
  readonly d: string;
}

export interface AnatomyView {
  readonly width: number;
  readonly height: number;
  /** The body's outline, the gaps between his arms and sides left open. */
  readonly body: string;
  /** The drawing's lines and shading, black on nothing. */
  readonly ink: string;
  readonly regions: readonly AnatomyRegion[];
}

export const ANATOMY_FRONT: AnatomyView = {
  ...ANATOMY_FIGURE_DATA.front,
  ink: frontInk,
};
export const ANATOMY_BACK: AnatomyView = {
  ...ANATOMY_FIGURE_DATA.back,
  ink: backInk,
};

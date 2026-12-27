import { SCREEN_HEIGHT, SCREEN_WIDTH } from "./names";

export interface SiteScreen {
  src: string;
  /** What the screen shows, for someone who cannot see it. */
  alt: string;
  width: number;
  height: number;
}

export const screen = (src: string, alt: string): SiteScreen => ({
  src,
  alt,
  width: SCREEN_WIDTH,
  height: SCREEN_HEIGHT,
});

/* Drawn by scripts/fonts/cover-words.py from Archivo (SIL OFL 1.1):
   run it again rather than edit a figure or a file. Each word's ink is
   one measure wide, or `share` of it where the widest cut falls short. */
import monday from "./cover/monday.svg?no-inline";
import tuesday from "./cover/tuesday.svg?no-inline";
import wednesday from "./cover/wednesday.svg?no-inline";
import thursday from "./cover/thursday.svg?no-inline";
import friday from "./cover/friday.svg?no-inline";
import saturday from "./cover/saturday.svg?no-inline";
import sunday from "./cover/sunday.svg?no-inline";
import lifting from "./cover/lifting.svg?no-inline";
import running from "./cover/running.svg?no-inline";
import food from "./cover/food.svg?no-inline";
import social from "./cover/social.svg?no-inline";
import pro from "./cover/pro.svg?no-inline";

export interface CoverWordArt {
  /** The outline, used as a mask. */
  src: string;
  /** The ink's box, and how far down it the letters stand. */
  width: number;
  height: number;
  baseline: number;
  /** The part of the column the word fills. */
  share: number;
}

export const COVER_WORDS = {
  Monday: {
    src: monday,
    width: 4250,
    height: 935,
    baseline: 725,
    share: 1,
  },
  Tuesday: {
    src: tuesday,
    width: 4250,
    height: 935,
    baseline: 725,
    share: 1,
  },
  Wednesday: {
    src: wednesday,
    width: 4250,
    height: 936,
    baseline: 726,
    share: 1,
  },
  Thursday: {
    src: thursday,
    width: 4250,
    height: 935,
    baseline: 725,
    share: 1,
  },
  Friday: {
    src: friday,
    width: 4250,
    height: 1012,
    baseline: 784,
    share: 1,
  },
  Saturday: {
    src: saturday,
    width: 4250,
    height: 936,
    baseline: 726,
    share: 1,
  },
  Sunday: {
    src: sunday,
    width: 4250,
    height: 935,
    baseline: 725,
    share: 1,
  },
  Lifting: {
    src: lifting,
    width: 4250,
    height: 1017,
    baseline: 792,
    share: 1,
  },
  Running: {
    src: running,
    width: 4250,
    height: 934,
    baseline: 725,
    share: 1,
  },
  Food: {
    src: food,
    width: 3149,
    height: 737,
    baseline: 725,
    share: 0.741,
  },
  Social: {
    src: social,
    width: 4250,
    height: 808,
    baseline: 795,
    share: 1,
  },
  Pro: {
    src: pro,
    width: 2087,
    height: 700,
    baseline: 688,
    share: 0.491,
  },
} as const satisfies Record<string, CoverWordArt>;

export type CoverWordName = keyof typeof COVER_WORDS;

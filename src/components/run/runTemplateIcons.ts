import { Timer, type LucideIcon } from "lucide-react";
import {
  HillsIcon,
  IntervalsIcon,
  LongRunIcon,
  ProgressionIcon,
  RaceIcon,
  RunIcon,
  TempoIcon,
  type TroposIcon,
} from "@/components/icons/TroposIcons";

/**
 * A run template's `icon` key, as `RUN_TEMPLATES` stores it, to the glyph
 * its run card draws. The keys are the names of the lucide glyphs these
 * used to be; the drawings are ours, one per kind of run, so a person who
 * learns "a road is the long run" on one card can read it on the next.
 */
export const RUN_TEMPLATE_ICONS: Readonly<
  Record<string, LucideIcon | TroposIcon>
> = {
  // Easy and recovery runs: a run, and nothing more to say about it.
  "person-standing": RunIcon,
  zap: TempoIcon,
  // Hard, easy, hard, whatever sets the length of the hard part: timed or
  // measured intervals, short speed work, and repeats at a race's pace.
  "refresh-cw": IntervalsIcon,
  wind: IntervalsIcon,
  gauge: IntervalsIcon,
  route: LongRunIcon,
  flag: RaceIcon,
  // Run24 (4): the time trial, the plan's benchmark session. A stopwatch is
  // already the plain sign for it.
  timer: Timer,
  // Run24 (5): hill repeats and a progression run.
  mountain: HillsIcon,
  "trending-up": ProgressionIcon,
};

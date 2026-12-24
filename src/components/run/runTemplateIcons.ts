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
 * every run card draws for it: the shape of the session, effort against
 * time, where an easy run was the accessibility figure and a tempo a
 * lightning bolt. The keys are what the templates and saved plans hold, so
 * they keep the names of the glyphs they first had.
 */
export const RUN_TEMPLATE_ICONS: Readonly<Record<string, TroposIcon>> = {
  // Easy and recovery.
  "person-standing": RunIcon,
  // Tempo, cruise and sharpener.
  zap: TempoIcon,
  // Intervals, and the short fast ones.
  "refresh-cw": IntervalsIcon,
  wind: IntervalsIcon,
  route: LongRunIcon,
  flag: RaceIcon,
  // Run24 (4): the time trial, the plan's benchmark session, is raced.
  timer: RaceIcon,
  // Run24 (5): hill repeats, a progression run, repeats at a race's pace.
  mountain: HillsIcon,
  "trending-up": ProgressionIcon,
  gauge: IntervalsIcon,
};

/** The glyph for a run template's icon key; a plain run's when the key is
 *  missing or unknown. */
export function runTemplateIcon(key?: string | null): TroposIcon {
  return (key && RUN_TEMPLATE_ICONS[key]) || RunIcon;
}

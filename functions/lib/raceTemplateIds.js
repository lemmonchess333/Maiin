/**
 * Race-template and swappable run-template ids — the server-side mirror of
 * `RUN_TEMPLATES` (src/lib/workoutTemplates.ts).
 *
 * WHY THIS FILE EXISTS. `raceDayCompletion.js` asked
 * `savedRun.actualTemplateId !== "race"`, which is never true: RunSummary
 * writes a template ID, and the race ids are `5k_race` … `marathon_race`.
 * So the server read EVERY completed race as a no-show, and the post-race
 * recovery entry never fired. The trap is documented in three separate
 * client modules and locked in CLAUDE.md — "detection is by template TYPE,
 * never `templateId === 'race'`" — and the server had no way to ask about
 * type, because it cannot import RUN_TEMPLATES.
 *
 * `NON_RACE_RUN_TEMPLATE_IDS` mirrors the remaining `RUN_TEMPLATES` entries
 * (`t.type !== "race"`) so `overrideRunDay` and `applyDeloadRunSwaps` accept
 * only real non-race templates from the catalogue rather than arbitrary strings.
 *
 * TESTED-COPY RULE (same terms as `spaceIds.js`): both lists are pinned
 * set-equal to `RUN_TEMPLATES` by `src/lib/__tests__/raceTemplateIds.cross.test.ts`.
 * Adding or renaming a run template touches both files or CI fails.
 */
const RACE_TEMPLATE_IDS = Object.freeze([
  "5k_race",
  "10k_race",
  "half_race",
  "marathon_race",
  // Run26 (2): the ultras' race days.
  "50k_race",
  "50mi_race",
  "100k_race",
]);

const NON_RACE_RUN_TEMPLATE_IDS = Object.freeze([
  "easy_30",
  "easy_10",
  "easy_20",
  "easy_40",
  "easy_50",
  "easy_20_strides",
  "easy_30_strides",
  "easy_40_strides",
  "easy_50_strides",
  "easy_30_pickups",
  "easy_40_pickups",
  "easy_50_pickups",
  "easy_60",
  "easy_75",
  "easy_90",
  "tempo_20",
  "tempo_30",
  "tempo_40",
  "cruise_3x8",
  "cruise_3x10",
  "progression_40",
  "progression_50",
  "progression_60",
  "sharpener_half",
  "sharpener_marathon",
  "4x1k",
  "5x1k",
  "6x1k",
  "6x2min",
  "5x3min",
  "4x4min",
  "5x4min",
  "8x200",
  "10x200",
  "12x200",
  "5k_pace_4x800",
  "5k_pace_5x800",
  "5k_pace_6x800",
  "10k_pace_3x2k",
  "10k_pace_4x2k",
  "hills_6x60s",
  "hills_8x60s",
  "hills_10x60s",
  "hills_6x30s",
  "fartlek_30",
  "sharpener_5k",
  "sharpener_10k",
  "time_trial_3k",
  "time_trial_5k",
  "8x400",
  "long_6k",
  // A3: the long runs a new runner's first plan climbs through.
  "long_7k",
  "long_8k",
  "long_9k",
  "long_10k",
  "long_12k",
  "long_14k",
  "long_15k",
  "long_16k",
  "long_18k",
  "long_20k",
  "long_22k",
  "long_24k",
  "long_25k",
  "long_26k",
  "long_28k",
  "long_30k",
  "long_32k",
  "run_walk_1",
  "run_walk_2",
  "run_walk_3",
  "run_walk_4",
  "run_walk_5",
  "run_walk_6",
  "run_nonstop_20",
  "run_nonstop_25",
  "run_nonstop_30",
  "long_16k_mp",
  "long_18k_mp",
  "long_20k_mp",
  "long_22k_mp",
  "long_24k_mp",
  "long_26k_mp",
  "long_28k_mp",
  "long_30k_mp",
  "long_32k_mp",
  "long_14k_hmp",
  "long_16k_hmp",
  "long_18k_hmp",
  "long_20k_hmp",
  "long_22k_hmp",
  "long_24k_hmp",
  "long_26k_hmp",
  "long_28k_hmp",
  "long_30k_hmp",
  "long_time_45",
  "long_time_60",
  "long_time_75",
  "long_time_90",
  "long_time_105",
  "long_time_120",
  "long_time_135",
  "long_time_150",
  "long_time_165",
  "long_time_180",
  "long_time_195",
  "long_time_210",
  "long_time_225",
  "long_time_240",
  "long_time_255",
  "long_time_270",
  "long_time_285",
  "long_time_300",
  "back_to_back_60",
  "back_to_back_75",
  "back_to_back_90",
  "back_to_back_105",
  "back_to_back_120",
  "back_to_back_135",
  "back_to_back_150",
  "back_to_back_165",
  "back_to_back_180",
  "climbs_3x5min",
  "climbs_4x5min",
  "climbs_4x6min",
  "downhill_4x60s",
  "downhill_5x60s",
  "downhill_6x90s",
  "downhill_6x2min",
  "sharpener_trail",
  "sharpener_ultra",
]);

const RACE_TEMPLATE_SET = new Set(RACE_TEMPLATE_IDS);
const NON_RACE_RUN_TEMPLATE_SET = new Set(NON_RACE_RUN_TEMPLATE_IDS);

/**
 * Is this template id a race?
 *
 * Takes the id rather than the whole doc so the caller stays explicit
 * about WHICH field it is asking about — `actualTemplateId` (what was
 * run) and `plannedTemplateId` (what was scheduled) are different
 * questions and the doc carries both.
 */
function isRaceTemplateId(templateId) {
  return typeof templateId === "string" && RACE_TEMPLATE_SET.has(templateId);
}

/** True when `templateId` is a real non-race template in `RUN_TEMPLATES`. */
function isSwappableRunTemplateId(templateId) {
  return (
    typeof templateId === "string" && NON_RACE_RUN_TEMPLATE_SET.has(templateId)
  );
}

module.exports = {
  RACE_TEMPLATE_IDS,
  NON_RACE_RUN_TEMPLATE_IDS,
  isRaceTemplateId,
  isSwappableRunTemplateId,
};

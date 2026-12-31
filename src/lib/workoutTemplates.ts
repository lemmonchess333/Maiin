/** What a session's repeats are run at where it is not the interval band
 *  (Run24 (5)): repetition pace, a 5K's or a 10K's race pace, or by feel. */
export type RepeatsAt = "repetition" | "5k" | "10k" | "feel";

export interface RunTemplate {
  id: string;
  name: string;
  type: "easy" | "tempo" | "intervals" | "long" | "race";
  icon: string;
  description: string;
  estimatedDuration: number;
  config: {
    targetPace?: number;
    targetDurationMinutes?: number;
    targetDistanceKm?: number;
    intervals?: {
      reps: number;
      workDistance?: number;
      workDuration?: number;
      restDuration: number;
      warmupDuration?: number;
      cooldownDuration?: number;
    };
    /** WAVE1-STRIDES: relaxed-fast accelerations closing an easy run
     *  (Daniels). The pre-run structure preview renders these
     *  (runSegments.ts); the in-run players adopt them in the
     *  follow-up slice. */
    strides?: { reps: number; workSeconds: number };
    /** STRUCT-SESS-01: the tempo session's real structure — previously
     *  PROSE in the description that nothing implemented. Segment sums
     *  must equal estimatedDuration (pinned in runSegments tests). */
    tempo?: {
      warmupSec: number;
      workSecs: number[];
      floatSec?: number;
      cooldownSec: number;
    };
    /** Run20 (5): a run-walk session — a walk, easy runs with walks between
     *  them, a walk to finish. `walkSecs[i]` follows `runSecs[i]`, so there
     *  is one fewer walk than runs. Segment sums equal estimatedDuration. */
    runWalk?: {
      warmupWalkSec: number;
      runSecs: number[];
      walkSecs: number[];
      cooldownWalkSec: number;
    };
    /** Run24 (4), deep dive D4: a time trial, the plan's benchmark session.
     *  An easy warm-up, the distance as hard as the runner can hold it
     *  evenly, an easy cool-down; no pace, since it is how the pace is
     *  found. Its work is read as a race (`benchmarkEffortOf`). */
    timeTrial?: {
      distanceKm: number;
      warmupSec: number;
      cooldownSec: number;
    };
    /** Run24 (5), deep dive D5: what the repeats are run at, where it is
     *  not the interval band: repetition pace (short, quick repeats), a 5K's
     *  or a 10K's race pace, or by feel with no pace at all (a fartlek's
     *  pick-ups, hill repeats). Absent: the interval band. */
    repeatsAt?: RepeatsAt;
    /** Run24 (5): the repeats go up a hill, with a jog back down. Run by
     *  feel (`repeatsAt: "feel"`): a pace on a slope means nothing. */
    uphill?: boolean;
    /** Run24 (5): a progression run, easy and then a comfortably hard
     *  finish, at the threshold band where a benchmark gives one. Segment
     *  sums equal estimatedDuration. */
    progression?: { easySec: number; finishSec: number };
    /** Run24 (5): the taper's sharpener for a race distance, never a build
     *  session, and never cut to one. */
    taper?: boolean;
    /** Run24 (5), deep dive D5: a long run with blocks at its race's pace
     *  (`RACE_PACE_LONG_RUNGS_KM`): easy running, then `reps` blocks of
     *  `blockKm` with `floatKm` easy between, then `finishKm` easy to the
     *  end. The distances sum to the run's `targetDistanceKm`. */
    racePaceBlocks?: RacePaceBlocks;
    /** Run24 (8), deep dive D6: an easy run with pick-ups by time, a new
     *  runner's light quality before they run 40 minutes in one go:
     *  `warmupSeconds` easy, `reps` pick-ups of `workSeconds` by feel with
     *  `easySeconds` easy between, then easy to the run's minutes. No pace
     *  anywhere in it. Segment sums equal estimatedDuration. */
    pickUps?: PickUps;
    /** Run26 (2): a run sized in time on feet, by effort: an ultra's or a
     *  trail race's long run, and a back-to-back run. It has a time and no
     *  distance, so no pace is asked of it, on ground of any steepness. */
    timeOnFeet?: boolean;
    /** Run26 (2): the second of an ultra's back-to-back long runs, the day
     *  beside the long run. An easy run by type, as the medium-long is. */
    backToBack?: boolean;
    /** Run26 (2): climbs run comfortably hard, not hard (`uphill`): a
     *  trail plan's longer climbs, its tempo by effort. */
    steadyClimbs?: boolean;
    /** Run26 (2): the repeats go down a hill at a controlled effort, with a
     *  walk back up: a descent-heavy race's eccentric work. By feel. */
    downhill?: boolean;
  };
}

/** A long run's race-pace blocks (`RunTemplate.config.racePaceBlocks`). */
export interface RacePaceBlocks {
  race: "marathon" | "half";
  reps: number;
  blockKm: number;
  floatKm: number;
  finishKm: number;
}

/** An easy run's pick-ups (`RunTemplate.config.pickUps`). */
export interface PickUps {
  reps: number;
  workSeconds: number;
  easySeconds: number;
  warmupSeconds: number;
}

/**
 * Run20 (5): the run-walk ladder, one session for each of a new runner's
 * first six weeks (`newRunner.ts`), in order. Weeks 1 to 3 are NHS Couch to
 * 5K's weeks 1 to 3 (week 1 as its plan has it today, with a cool-down walk
 * that rounds the session to whole minutes). After that, the minutes of
 * running in a session stay near Couch to 5K's average for the same week
 * (15, 18 and 20 here, against its 16, 17 and 21), and the longest run never
 * more than doubles from one week to the next: Couch to 5K doubles it from
 * its week 2 to its week 3, but inside its week 5 goes from 8-minute runs to
 * 20 minutes non-stop. The ladder ends at 20 minutes of continuous running.
 * Its order and the doubling rule are a Tropos heuristic.
 */
export const RUN_WALK_TEMPLATE_IDS = [
  "run_walk_1",
  "run_walk_2",
  "run_walk_3",
  "run_walk_4",
  "run_walk_5",
  "run_walk_6",
] as const;

/**
 * Run9's starter goal (30 minutes without stopping): after the run-walk
 * ladder's six weeks, which end on 20 minutes non-stop, a week at each of
 * 20, 25 and 30 minutes non-stop. Each keeps the ladder's walk to warm up
 * and walk to cool down, and is run by the clock with no pace set, as the
 * ladder is. The order is the starter's (`STARTER_STAGE_TEMPLATE_IDS`).
 */
export const STARTER_NONSTOP_TEMPLATE_IDS = [
  "run_nonstop_20",
  "run_nonstop_25",
  "run_nonstop_30",
] as const;

/**
 * A session of walking and running, run by the clock with no pace: the
 * run-walk ladder (`RUN_WALK_TEMPLATE_IDS`) and the starter's non-stop runs
 * (`STARTER_NONSTOP_TEMPLATE_IDS`), which share its shape. Each is a new
 * runner's prescription: shown with no pace, never judged on one, never
 * swapped for a shorter or longer run, and kept out of pace trends, since
 * its walks are in the run.
 */
export function isRunWalkTemplateId(id: string | null | undefined): boolean {
  const key = id ?? "";
  return (
    (RUN_WALK_TEMPLATE_IDS as readonly string[]).includes(key) ||
    (STARTER_NONSTOP_TEMPLATE_IDS as readonly string[]).includes(key)
  );
}

/** Run24 (4): whether a template is a time trial, the plan's benchmark
 *  session. */
export function isTimeTrialTemplateId(id: string | null | undefined): boolean {
  return !!RUN_TEMPLATES.find((t) => t.id === id)?.config.timeTrial;
}

/** Run24 (5): the base's light quality in turn, a fartlek and short hills,
 *  half an hour each and by feel. A base week holds one; it is not the
 *  build's quality. */
export const BASE_LIGHT_TEMPLATE_IDS = ["fartlek_30", "hills_6x30s"] as const;

/** Run26 (2): a base week's light quality in a plan for a race whose
 *  descents are a large part of it (`isDescentHeavy`): a gentle first
 *  exposure to downhill running in turn with short hills. */
export const DESCENT_BASE_LIGHT_TEMPLATE_IDS = [
  "downhill_4x60s",
  "hills_6x30s",
] as const;

/** Run24 (6): the long runs of the ladder before it had a rung every 2 km.
 *  A plan made then holds them, so they stay and read as before; nothing
 *  picks them for a new run. */
export const RETIRED_RUN_TEMPLATE_IDS: ReadonlySet<string> = new Set([
  "long_15k",
  "long_25k",
]);

/** A3: the long runs between the ladder's rungs, 7 and 9 km. A new
 *  runner's first plan climbs through them (`newRunnerLongRuns`), as 2 km
 *  more is 20 minutes more at 10:00 /km. No other plan holds one. */
export const NEW_RUNNER_LONG_RUN_IDS: ReadonlySet<string> = new Set([
  "long_7k",
  "long_9k",
]);

/** The long runs off the plans' own ladder, which no fit picks for a run
 *  that isn't one already. */
export const OFF_LADDER_RUN_TEMPLATE_IDS: ReadonlySet<string> = new Set([
  ...RETIRED_RUN_TEMPLATE_IDS,
  ...NEW_RUNNER_LONG_RUN_IDS,
]);

/**
 * Run24 (5), deep dive D5: the long-run rungs that have a race-pace twin
 * (`racePaceLongTemplateId`), by race. A marathon's from 16 km, so its
 * easy running before the blocks is 8 km or more, and a half's from 14 km
 * to the 30 km a strong half runner's plan reaches (B6).
 */
export const RACE_PACE_LONG_RUNGS_KM: Readonly<
  Record<RacePaceBlocks["race"], readonly number[]>
> = {
  marathon: [16, 18, 20, 22, 24, 26, 28, 30, 32],
  half: [14, 16, 18, 20, 22, 24, 26, 28, 30],
};

/** The id of a long-run rung's race-pace twin. */
const racePaceLongId = (km: number, race: RacePaceBlocks["race"]) =>
  `long_${km}k_${race === "marathon" ? "mp" : "hmp"}`;

/**
 * Run24 (5): a long run's blocks at race pace, by its distance, so they grow
 * as the long run does (B6). A marathon's go from 6 km in a 16 km run to
 * 12 km at 26 km and 16 km at 32 km: "about 5 km to 12 to 16 km" for a
 * recreational runner (running-evidence.md, 5.16), and under Daniels' limit
 * of 110 minutes for one run (5.6). A half's stop at 8 km, whose pace is
 * harder to hold. 1 km is easy between them; the end is 2 km easy from 18 km
 * up, 1 km under it. How the kilometres are cut into blocks is a Tropos
 * heuristic.
 */
const RACE_PACE_BLOCKS: Readonly<
  Record<
    RacePaceBlocks["race"],
    readonly { fromKm: number; reps: number; blockKm: number }[]
  >
> = {
  marathon: [
    { fromKm: 32, reps: 2, blockKm: 8 },
    { fromKm: 30, reps: 2, blockKm: 7 },
    { fromKm: 26, reps: 3, blockKm: 4 },
    { fromKm: 24, reps: 2, blockKm: 5 },
    { fromKm: 22, reps: 3, blockKm: 3 },
    { fromKm: 20, reps: 2, blockKm: 4 },
    { fromKm: 0, reps: 2, blockKm: 3 },
  ],
  half: [
    { fromKm: 20, reps: 2, blockKm: 4 },
    { fromKm: 0, reps: 2, blockKm: 3 },
  ],
};

function racePaceBlocksFor(
  km: number,
  race: RacePaceBlocks["race"]
): RacePaceBlocks {
  const { reps, blockKm } = RACE_PACE_BLOCKS[race].find(
    (row) => km >= row.fromKm
  )!;
  return { race, reps, blockKm, floatKm: 1, finishKm: km >= 18 ? 2 : 1 };
}

/** A long-run rung's race-pace twin: the same distance and minutes, so a
 *  week that holds it in place of the plain one runs as far. */
function racePaceLong(
  plain: RunTemplate,
  race: RacePaceBlocks["race"]
): RunTemplate {
  const km = plain.config.targetDistanceKm!;
  const blocks = racePaceBlocksFor(km, race);
  const pace = race === "marathon" ? "marathon pace" : "half marathon pace";
  return {
    ...plain,
    id: racePaceLongId(km, race),
    name: `${plain.name} with ${pace}`,
    description: `Easy effort, with ${blocks.reps} × ${blocks.blockKm} km at ${pace} in the second half`,
    config: { targetDistanceKm: km, racePaceBlocks: blocks },
  };
}

/**
 * Run24 (5): the race-pace twin of a long run, for a race (`long_24k` and
 * a marathon: `long_24k_mp`), or null where its rung has none.
 */
export function racePaceLongTemplateId(
  longId: string,
  race: RacePaceBlocks["race"]
): string | null {
  const config = RUN_TEMPLATES.find(
    (t) => t.id === longId && t.type === "long"
  )?.config;
  const km = config?.targetDistanceKm;
  if (!km || config.racePaceBlocks || RETIRED_RUN_TEMPLATE_IDS.has(longId))
    return null;
  return RACE_PACE_LONG_RUNGS_KM[race].includes(km)
    ? racePaceLongId(km, race)
    : null;
}

const repeat = (seconds: number, times: number) =>
  Array.from({ length: times }, () => seconds);

/** An easy run's pick-ups: a 10-minute warm-up, then six 1-minute
 *  pick-ups with a minute easy between (Run24 (8)). */
const BEGINNER_PICK_UPS: PickUps = {
  reps: 6,
  workSeconds: 60,
  easySeconds: 60,
  warmupSeconds: 600,
};

const BASE_RUN_TEMPLATES: RunTemplate[] = [
  {
    id: "easy_30",
    name: "Easy 30",
    type: "easy",
    icon: "person-standing",
    description: "Conversational pace, for recovery",
    estimatedDuration: 30,
    config: {},
  },
  // Easy runs are a LADDER, not a fixed 30 minutes. A race plan whose only
  // progressing session is the long run pushes the whole weekly increase into
  // one day; see the `EASY_RUN_TIERS` note in runScheduler.ts.
  {
    id: "easy_10",
    name: "Easy 10",
    type: "easy",
    icon: "person-standing",
    description: "A short run at conversational effort",
    estimatedDuration: 10,
    config: { targetDurationMinutes: 10 },
  },
  {
    id: "easy_20",
    name: "Easy 20",
    type: "easy",
    icon: "person-standing",
    description: "An easy run at conversational effort",
    estimatedDuration: 20,
    config: { targetDurationMinutes: 20 },
  },
  {
    id: "easy_40",
    name: "Easy 40",
    type: "easy",
    icon: "person-standing",
    description: "Conversational pace, a little longer",
    estimatedDuration: 40,
    config: {},
  },
  {
    id: "easy_50",
    name: "Easy 50",
    type: "easy",
    icon: "person-standing",
    description: "Conversational pace, your longest everyday run",
    estimatedDuration: 50,
    config: {},
  },
  // Strides variants (WAVE1-STRIDES) — an easy run closing with 4 x 20s
  // relaxed-fast accelerations, full walk-back recovery (Daniels: leg
  // speed + economy at negligible load; NOT a hard session). Duration
  // equals the base tier: strides replace a few minutes of jogging.
  {
    // B2: for a week whose runs are 20 minutes each, so it keeps some
    // faster running.
    id: "easy_20_strides",
    name: "Easy 20 + strides",
    type: "easy",
    icon: "person-standing",
    description:
      "Conversational pace; finish with 4 \u00d7 20s strides \u2014 relaxed fast, walk back between",
    estimatedDuration: 20,
    config: { strides: { reps: 4, workSeconds: 20 } },
  },
  {
    id: "easy_30_strides",
    name: "Easy 30 + strides",
    type: "easy",
    icon: "person-standing",
    description:
      "Conversational pace; finish with 4 \u00d7 20s strides \u2014 relaxed fast, walk back between",
    estimatedDuration: 30,
    config: { strides: { reps: 4, workSeconds: 20 } },
  },
  {
    id: "easy_40_strides",
    name: "Easy 40 + strides",
    type: "easy",
    icon: "person-standing",
    description:
      "Conversational pace; finish with 4 \u00d7 20s strides \u2014 relaxed fast, walk back between",
    estimatedDuration: 40,
    config: { strides: { reps: 4, workSeconds: 20 } },
  },
  {
    id: "easy_50_strides",
    name: "Easy 50 + strides",
    type: "easy",
    icon: "person-standing",
    description:
      "Conversational pace; finish with 4 \u00d7 20s strides \u2014 relaxed fast, walk back between",
    estimatedDuration: 50,
    config: { strides: { reps: 4, workSeconds: 20 } },
  },
  // Run24 (8), deep dive D6: pick-ups by time, a new runner's light
  // quality before they can run 40 minutes in one go, in turn with
  // strides. By feel, with no pace. Duration equals the easy tier: the
  // pick-ups replace minutes of easy running.
  {
    id: "easy_30_pickups",
    name: "Easy 30 + pick-ups",
    type: "easy",
    icon: "person-standing",
    description:
      "Conversational pace, with 6 × 1 min pick-ups by feel, 1 min easy between",
    estimatedDuration: 30,
    config: { pickUps: BEGINNER_PICK_UPS },
  },
  {
    id: "easy_40_pickups",
    name: "Easy 40 + pick-ups",
    type: "easy",
    icon: "person-standing",
    description:
      "Conversational pace, with 6 × 1 min pick-ups by feel, 1 min easy between",
    estimatedDuration: 40,
    config: { pickUps: BEGINNER_PICK_UPS },
  },
  {
    id: "easy_50_pickups",
    name: "Easy 50 + pick-ups",
    type: "easy",
    icon: "person-standing",
    description:
      "Conversational pace, with 6 × 1 min pick-ups by feel, 1 min easy between",
    estimatedDuration: 50,
    config: { pickUps: BEGINNER_PICK_UPS },
  },
  // Medium-long tiers (RUN-EV-11, 2026-08-09) — Pfitzinger's midweek
  // medium-long run, the mechanism that lets half/marathon weeks carry
  // enough volume for the long run to be a sane SHARE of the week
  // (Daniels' 25-30% assumption). Still type "easy": the pace guidance
  // is the easy band; only the duration is bigger. One per week at most,
  // assigned by the scheduler; also user-pickable like any easy tier.
  {
    id: "easy_60",
    name: "Medium-long 60",
    type: "easy",
    icon: "person-standing",
    description: "Easy pace, a longer midweek run",
    estimatedDuration: 60,
    config: {},
  },
  {
    id: "easy_75",
    name: "Medium-long 75",
    type: "easy",
    icon: "person-standing",
    description: "Easy pace, a longer midweek run",
    estimatedDuration: 75,
    config: {},
  },
  {
    id: "easy_90",
    name: "Medium-long 90",
    type: "easy",
    icon: "person-standing",
    description: "Easy pace, the longest midweek run",
    estimatedDuration: 90,
    config: {},
  },
  // Threshold ladder. Quality work progresses by VOLUME at a fixed pace —
  // the pace is defined by physiology (VDOT), so what a block develops is how
  // long you can hold it. Pfitzinger ramps the marathon LT run from ~20 to
  // ~40 minutes across a block; Daniels caps a single continuous T run at
  // ~20 min and reaches longer totals via cruise intervals, which is why 40
  // is the ceiling rather than a way-station.
  {
    id: "tempo_20",
    name: "20 Min Tempo",
    type: "tempo",
    icon: "zap",
    description: "5 min warmup → 20 min tempo → 5 min cooldown",
    estimatedDuration: 30,
    config: {
      tempo: { warmupSec: 300, workSecs: [1200], cooldownSec: 300 },
    },
  },
  {
    id: "tempo_30",
    name: "30 Min Tempo",
    type: "tempo",
    icon: "zap",
    description: "10 min warmup → 30 min tempo → 5 min cooldown",
    estimatedDuration: 45,
    config: {
      tempo: { warmupSec: 600, workSecs: [1800], cooldownSec: 300 },
    },
  },
  {
    id: "tempo_40",
    name: "40 Min Tempo",
    type: "tempo",
    icon: "zap",
    description: "10 min warmup → 2×20 min tempo, 3 min float → 5 min cooldown",
    estimatedDuration: 58,
    config: {
      tempo: {
        warmupSec: 600,
        workSecs: [1200, 1200],
        floatSec: 180,
        cooldownSec: 300,
      },
    },
  },
  // Run24 (5), deep dive D5: cruise intervals, Daniels' threshold work in
  // blocks of 8 to 10 minutes with a short float, which holds more minutes
  // at threshold than one block does. Their rungs are the lock's 3 x 8 and
  // 3 x 10.
  {
    id: "cruise_3x8",
    name: "Cruise 3×8 min",
    type: "tempo",
    icon: "zap",
    description: "10 min warmup → 3×8 min tempo, 1 min floats → 5 min cooldown",
    estimatedDuration: 41,
    config: {
      tempo: {
        warmupSec: 600,
        workSecs: [480, 480, 480],
        floatSec: 60,
        cooldownSec: 300,
      },
    },
  },
  {
    id: "cruise_3x10",
    name: "Cruise 3×10 min",
    type: "tempo",
    icon: "zap",
    description: "10 min warmup → 3×10 min tempo, 90s floats → 5 min cooldown",
    estimatedDuration: 48,
    config: {
      tempo: {
        warmupSec: 600,
        workSecs: [600, 600, 600],
        floatSec: 90,
        cooldownSec: 300,
      },
    },
  },
  // Run24 (5): a progression run, easy and then a comfortably hard finish
  // (the threshold band), its finish growing by rung.
  {
    id: "progression_40",
    name: "Progression 40",
    type: "tempo",
    icon: "trending-up",
    description: "30 min easy, then 10 min comfortably hard to finish",
    estimatedDuration: 40,
    config: { progression: { easySec: 1800, finishSec: 600 } },
  },
  {
    id: "progression_50",
    name: "Progression 50",
    type: "tempo",
    icon: "trending-up",
    description: "35 min easy, then 15 min comfortably hard to finish",
    estimatedDuration: 50,
    config: { progression: { easySec: 2100, finishSec: 900 } },
  },
  {
    id: "progression_60",
    name: "Progression 60",
    type: "tempo",
    icon: "trending-up",
    description: "40 min easy, then 20 min comfortably hard to finish",
    estimatedDuration: 60,
    config: { progression: { easySec: 2400, finishSec: 1200 } },
  },
  // Run24 (5): the taper sessions of a half and a marathon, run at race
  // pace where the plan has one (`racePaceWork`), else at threshold.
  {
    id: "sharpener_half",
    name: "Sharpener 2×10 min",
    type: "tempo",
    icon: "zap",
    description: "10 min warmup → 2×10 min, 2 min float → 5 min cooldown",
    estimatedDuration: 37,
    config: {
      taper: true,
      tempo: {
        warmupSec: 600,
        workSecs: [600, 600],
        floatSec: 120,
        cooldownSec: 300,
      },
    },
  },
  {
    id: "sharpener_marathon",
    name: "Sharpener 2×12 min",
    type: "tempo",
    icon: "zap",
    description: "10 min warmup → 2×12 min, 2 min float → 5 min cooldown",
    estimatedDuration: 41,
    config: {
      taper: true,
      tempo: {
        warmupSec: 600,
        workSecs: [720, 720],
        floatSec: 120,
        cooldownSec: 300,
      },
    },
  },
  // Interval ladder. Same principle: reps grow, the rep pace does not.
  {
    id: "4x1k",
    name: "4×1K Intervals",
    type: "intervals",
    icon: "refresh-cw",
    description: "4 reps of 1 km hard with 90s rest",
    estimatedDuration: 34,
    config: {
      intervals: {
        reps: 4,
        workDistance: 1000,
        restDuration: 90,
        warmupDuration: 600,
        cooldownDuration: 300,
      },
    },
  },
  {
    id: "5x1k",
    name: "5×1K Intervals",
    type: "intervals",
    icon: "refresh-cw",
    description: "5 reps of 1 km hard with 90s rest",
    estimatedDuration: 40,
    config: {
      intervals: {
        reps: 5,
        workDistance: 1000,
        restDuration: 90,
        warmupDuration: 600,
        cooldownDuration: 300,
      },
    },
  },
  {
    id: "6x1k",
    name: "6×1K Intervals",
    type: "intervals",
    icon: "refresh-cw",
    description: "6 reps of 1 km hard with 90s rest",
    estimatedDuration: 46,
    config: {
      intervals: {
        reps: 6,
        workDistance: 1000,
        restDuration: 90,
        warmupDuration: 600,
        cooldownDuration: 300,
      },
    },
  },
  // Run24 (5), deep dive D5: repeats by time, the lock's 6 x 2, 5 x 3 and
  // 4 x 4 minutes at the interval band. A repeat by time is as long for a
  // slow runner as a quick one, where a 1 km repeat takes one runner four
  // minutes and another nearly seven. Each rest is what `intervalRest.ts`
  // gives its repeat, so it is the same with a benchmark or without.
  {
    id: "6x2min",
    name: "6×2 min Intervals",
    type: "intervals",
    icon: "refresh-cw",
    description: "6 reps of 2 min hard with 90s rest",
    estimatedDuration: 35,
    config: {
      intervals: {
        reps: 6,
        workDuration: 120,
        restDuration: 90,
        warmupDuration: 600,
        cooldownDuration: 300,
      },
    },
  },
  {
    id: "5x3min",
    name: "5×3 min Intervals",
    type: "intervals",
    icon: "refresh-cw",
    description: "5 reps of 3 min hard with 2 min rest",
    estimatedDuration: 38,
    config: {
      intervals: {
        reps: 5,
        workDuration: 180,
        restDuration: 120,
        warmupDuration: 600,
        cooldownDuration: 300,
      },
    },
  },
  {
    id: "4x4min",
    name: "4×4 min Intervals",
    type: "intervals",
    icon: "refresh-cw",
    description: "4 reps of 4 min hard with 3 min rest",
    estimatedDuration: 40,
    config: {
      intervals: {
        reps: 4,
        workDuration: 240,
        restDuration: 180,
        warmupDuration: 600,
        cooldownDuration: 300,
      },
    },
  },
  // B1: 20 minutes at the interval band, the most Daniels gives one session:
  // what 1 km repeats become once each takes over 5 minutes
  // (`sessionDose.ts`).
  {
    id: "5x4min",
    name: "5×4 min Intervals",
    type: "intervals",
    icon: "refresh-cw",
    description: "5 reps of 4 min hard with 3 min rest",
    estimatedDuration: 47,
    config: {
      intervals: {
        reps: 5,
        workDuration: 240,
        restDuration: 180,
        warmupDuration: 600,
        cooldownDuration: 300,
      },
    },
  },
  // Run24 (5): short repeats at repetition pace, for a 5K and a 10K
  // (Daniels' R pace: quick and relaxed, with a full recovery). Their
  // minutes assume repeats at about 3:20 /km.
  {
    id: "8x200",
    name: "8×200m Speed",
    type: "intervals",
    icon: "wind",
    description: "8 reps of 200m quick and relaxed, a full recovery between",
    estimatedDuration: 31,
    config: {
      repeatsAt: "repetition",
      intervals: {
        reps: 8,
        workDistance: 200,
        restDuration: 90,
        warmupDuration: 600,
        cooldownDuration: 300,
      },
    },
  },
  {
    id: "10x200",
    name: "10×200m Speed",
    type: "intervals",
    icon: "wind",
    description: "10 reps of 200m quick and relaxed, a full recovery between",
    estimatedDuration: 35,
    config: {
      repeatsAt: "repetition",
      intervals: {
        reps: 10,
        workDistance: 200,
        restDuration: 90,
        warmupDuration: 600,
        cooldownDuration: 300,
      },
    },
  },
  {
    id: "12x200",
    name: "12×200m Speed",
    type: "intervals",
    icon: "wind",
    description: "12 reps of 200m quick and relaxed, a full recovery between",
    estimatedDuration: 40,
    config: {
      repeatsAt: "repetition",
      intervals: {
        reps: 12,
        workDistance: 200,
        restDuration: 90,
        warmupDuration: 600,
        cooldownDuration: 300,
      },
    },
  },
  // Run24 (5): race-pace sessions for a 5K and a 10K, at the race's pace
  // the runner's benchmark gives, with a short rest. Their minutes assume
  // 5K pace about 3:50 /km and 10K pace about 4:00.
  {
    id: "5k_pace_4x800",
    name: "4×800m at 5K pace",
    type: "intervals",
    icon: "gauge",
    description: "4 reps of 800m at 5K race pace with 60s rest",
    estimatedDuration: 30,
    config: {
      repeatsAt: "5k",
      intervals: {
        reps: 4,
        workDistance: 800,
        restDuration: 60,
        warmupDuration: 600,
        cooldownDuration: 300,
      },
    },
  },
  {
    id: "5k_pace_5x800",
    name: "5×800m at 5K pace",
    type: "intervals",
    icon: "gauge",
    description: "5 reps of 800m at 5K race pace with 60s rest",
    estimatedDuration: 34,
    config: {
      repeatsAt: "5k",
      intervals: {
        reps: 5,
        workDistance: 800,
        restDuration: 60,
        warmupDuration: 600,
        cooldownDuration: 300,
      },
    },
  },
  {
    id: "5k_pace_6x800",
    name: "6×800m at 5K pace",
    type: "intervals",
    icon: "gauge",
    description: "6 reps of 800m at 5K race pace with 60s rest",
    estimatedDuration: 38,
    config: {
      repeatsAt: "5k",
      intervals: {
        reps: 6,
        workDistance: 800,
        restDuration: 60,
        warmupDuration: 600,
        cooldownDuration: 300,
      },
    },
  },
  {
    id: "10k_pace_3x2k",
    name: "3×2K at 10K pace",
    type: "intervals",
    icon: "gauge",
    description: "3 reps of 2 km at 10K race pace with 2½ min rest",
    estimatedDuration: 44,
    config: {
      repeatsAt: "10k",
      intervals: {
        reps: 3,
        workDistance: 2000,
        restDuration: 150,
        warmupDuration: 600,
        cooldownDuration: 300,
      },
    },
  },
  {
    id: "10k_pace_4x2k",
    name: "4×2K at 10K pace",
    type: "intervals",
    icon: "gauge",
    description: "4 reps of 2 km at 10K race pace with 2½ min rest",
    estimatedDuration: 55,
    config: {
      repeatsAt: "10k",
      intervals: {
        reps: 4,
        workDistance: 2000,
        restDuration: 150,
        warmupDuration: 600,
        cooldownDuration: 300,
      },
    },
  },
  // Run24 (5): hill repeats, hard up and a jog back down, by feel: a pace
  // on a slope means nothing. A 15-minute warm-up leaves time to reach a
  // hill.
  {
    id: "hills_6x60s",
    name: "Hills 6×60s",
    type: "intervals",
    icon: "mountain",
    description: "6 hard 60s climbs, jogging back down between",
    estimatedDuration: 36,
    config: {
      repeatsAt: "feel",
      uphill: true,
      intervals: {
        reps: 6,
        workDuration: 60,
        restDuration: 120,
        warmupDuration: 900,
        cooldownDuration: 300,
      },
    },
  },
  {
    id: "hills_8x60s",
    name: "Hills 8×60s",
    type: "intervals",
    icon: "mountain",
    description: "8 hard 60s climbs, jogging back down between",
    estimatedDuration: 42,
    config: {
      repeatsAt: "feel",
      uphill: true,
      intervals: {
        reps: 8,
        workDuration: 60,
        restDuration: 120,
        warmupDuration: 900,
        cooldownDuration: 300,
      },
    },
  },
  {
    id: "hills_10x60s",
    name: "Hills 10×60s",
    type: "intervals",
    icon: "mountain",
    description: "10 hard 60s climbs, jogging back down between",
    estimatedDuration: 48,
    config: {
      repeatsAt: "feel",
      uphill: true,
      intervals: {
        reps: 10,
        workDuration: 60,
        restDuration: 120,
        warmupDuration: 900,
        cooldownDuration: 300,
      },
    },
  },
  // Run24 (5): the base's light sessions, short hills and a fartlek, each
  // half an hour, by feel.
  {
    id: "hills_6x30s",
    name: "Short hills 6×30s",
    type: "intervals",
    icon: "mountain",
    description: "6 strong 30s climbs, walking or jogging back down",
    estimatedDuration: 30,
    config: {
      repeatsAt: "feel",
      uphill: true,
      intervals: {
        reps: 6,
        workDuration: 30,
        restDuration: 60,
        warmupDuration: 900,
        cooldownDuration: 420,
      },
    },
  },
  {
    id: "fartlek_30",
    name: "Fartlek 30",
    type: "intervals",
    icon: "wind",
    description: "6 × 1 min pick-ups by feel, 1 min easy between",
    estimatedDuration: 30,
    config: {
      repeatsAt: "feel",
      intervals: {
        reps: 6,
        workDuration: 60,
        restDuration: 60,
        warmupDuration: 600,
        cooldownDuration: 540,
      },
    },
  },
  // Run24 (5): the taper sessions of a 5K and a 10K, short repeats at the
  // race's pace.
  {
    id: "sharpener_5k",
    name: "6×400m at 5K pace",
    type: "intervals",
    icon: "gauge",
    description: "6 reps of 400m at 5K race pace with 60s rest",
    estimatedDuration: 29,
    config: {
      taper: true,
      repeatsAt: "5k",
      intervals: {
        reps: 6,
        workDistance: 400,
        restDuration: 60,
        warmupDuration: 600,
        cooldownDuration: 300,
      },
    },
  },
  {
    id: "sharpener_10k",
    name: "4×1K at 10K pace",
    type: "intervals",
    icon: "gauge",
    description: "4 reps of 1 km at 10K race pace with 60s rest",
    estimatedDuration: 34,
    config: {
      taper: true,
      repeatsAt: "10k",
      intervals: {
        reps: 4,
        workDistance: 1000,
        restDuration: 60,
        warmupDuration: 600,
        cooldownDuration: 300,
      },
    },
  },
  {
    id: "time_trial_3k",
    name: "3K time trial",
    type: "intervals",
    icon: "timer",
    description: "3 km as hard as you can hold evenly, or a parkrun",
    estimatedDuration: 35,
    config: {
      timeTrial: { distanceKm: 3, warmupSec: 900, cooldownSec: 600 },
    },
  },
  {
    id: "time_trial_5k",
    name: "5K time trial",
    type: "intervals",
    icon: "timer",
    description: "5 km as hard as you can hold evenly, or a parkrun",
    estimatedDuration: 45,
    config: {
      timeTrial: { distanceKm: 5, warmupSec: 900, cooldownSec: 600 },
    },
  },
  {
    id: "8x400",
    name: "8×400m Speed",
    type: "intervals",
    icon: "wind",
    description: "8 reps of 400m with 60s rest",
    estimatedDuration: 30,
    config: {
      intervals: {
        reps: 8,
        workDistance: 400,
        restDuration: 60,
        warmupDuration: 600,
        cooldownDuration: 300,
      },
    },
  },
  // The bottom of the long-run ladder. Without these a 5K plan (4→8 km) and a
  // 10K plan (6→12 km) sat entirely at or below the old 10 km first rung, so
  // their long run never progressed across the whole block.
  {
    id: "long_6k",
    name: "Long 6K",
    type: "long",
    icon: "route",
    description: "Easy effort, time on feet",
    estimatedDuration: 35,
    config: { targetDistanceKm: 6 },
  },
  // A3: 7 and 9 km are a new runner's alone (`NEW_RUNNER_LONG_RUN_IDS`).
  {
    id: "long_7k",
    name: "Long 7K",
    type: "long",
    icon: "route",
    description: "Easy effort, time on feet",
    estimatedDuration: 40,
    config: { targetDistanceKm: 7 },
  },
  {
    id: "long_8k",
    name: "Long 8K",
    type: "long",
    icon: "route",
    description: "Easy effort, time on feet",
    estimatedDuration: 45,
    config: { targetDistanceKm: 8 },
  },
  {
    id: "long_9k",
    name: "Long 9K",
    type: "long",
    icon: "route",
    description: "Easy effort, time on feet",
    estimatedDuration: 50,
    config: { targetDistanceKm: 9 },
  },
  {
    id: "long_10k",
    name: "Long 10K",
    type: "long",
    icon: "route",
    description: "Easy effort, time on feet",
    estimatedDuration: 55,
    config: { targetDistanceKm: 10 },
  },
  {
    id: "long_12k",
    name: "Long 12K",
    type: "long",
    icon: "route",
    description: "Easy effort, time on feet",
    estimatedDuration: 65,
    config: { targetDistanceKm: 12 },
  },
  {
    id: "long_14k",
    name: "Long 14K",
    type: "long",
    icon: "route",
    description: "Easy effort, time on feet",
    estimatedDuration: 75,
    config: { targetDistanceKm: 14 },
  },
  {
    id: "long_15k",
    name: "Long 15K",
    type: "long",
    icon: "route",
    description: "Easy effort, time on feet",
    estimatedDuration: 80,
    config: { targetDistanceKm: 15 },
  },
  {
    id: "long_16k",
    name: "Long 16K",
    type: "long",
    icon: "route",
    description: "Easy effort, time on feet",
    estimatedDuration: 85,
    config: { targetDistanceKm: 16 },
  },
  {
    id: "long_18k",
    name: "Long 18K",
    type: "long",
    icon: "route",
    description: "Easy effort, building the endurance a half marathon needs",
    estimatedDuration: 100,
    config: { targetDistanceKm: 18 },
  },
  {
    id: "long_20k",
    name: "Long 20K",
    type: "long",
    icon: "route",
    description: "Easy effort, building the endurance a half marathon needs",
    estimatedDuration: 110,
    config: { targetDistanceKm: 20 },
  },
  {
    id: "long_22k",
    name: "Long 22K",
    type: "long",
    icon: "route",
    description: "Easy effort, building the endurance a marathon needs",
    estimatedDuration: 120,
    config: { targetDistanceKm: 22 },
  },
  {
    id: "long_24k",
    name: "Long 24K",
    type: "long",
    icon: "route",
    description: "Easy effort, building the endurance a marathon needs",
    estimatedDuration: 135,
    config: { targetDistanceKm: 24 },
  },
  {
    id: "long_25k",
    name: "Long 25K",
    type: "long",
    icon: "route",
    description: "Easy effort, building the endurance a marathon needs",
    estimatedDuration: 140,
    config: { targetDistanceKm: 25 },
  },
  {
    id: "long_26k",
    name: "Long 26K",
    type: "long",
    icon: "route",
    description: "Easy effort, building the endurance a marathon needs",
    estimatedDuration: 145,
    config: { targetDistanceKm: 26 },
  },
  {
    id: "long_28k",
    name: "Long 28K",
    type: "long",
    icon: "route",
    description: "Easy effort, a long marathon build run",
    estimatedDuration: 160,
    config: { targetDistanceKm: 28 },
  },
  {
    id: "long_30k",
    name: "Long 30K",
    type: "long",
    icon: "route",
    description: "Easy effort, a long marathon build run",
    estimatedDuration: 170,
    config: { targetDistanceKm: 30 },
  },
  {
    id: "long_32k",
    name: "Long 32K",
    type: "long",
    icon: "route",
    description: "Easy effort, the marathon build's longest run",
    estimatedDuration: 180,
    config: { targetDistanceKm: 32 },
  },
  // Run-walk ladder (Run20 (5)), see RUN_WALK_TEMPLATE_IDS. Type "easy": the
  // running is easy, by feel, and no pace is set for any of it.
  {
    id: "run_walk_1",
    name: "Run-walk 1",
    type: "easy",
    icon: "person-standing",
    description: "Walk 5 min, then run 1 min and walk 90s, 8 runs in all",
    estimatedDuration: 29,
    config: {
      targetDurationMinutes: 29,
      runWalk: {
        warmupWalkSec: 300,
        runSecs: repeat(60, 8),
        walkSecs: repeat(90, 7),
        cooldownWalkSec: 330,
      },
    },
  },
  {
    id: "run_walk_2",
    name: "Run-walk 2",
    type: "easy",
    icon: "person-standing",
    description: "Walk 5 min, then run 90s and walk 2 min, 6 runs in all",
    estimatedDuration: 29,
    config: {
      targetDurationMinutes: 29,
      runWalk: {
        warmupWalkSec: 300,
        runSecs: repeat(90, 6),
        walkSecs: repeat(120, 5),
        cooldownWalkSec: 300,
      },
    },
  },
  {
    id: "run_walk_3",
    name: "Run-walk 3",
    type: "easy",
    icon: "person-standing",
    description: "Walk 5 min, then runs of 90s and 3 min, twice, walks between",
    estimatedDuration: 25,
    config: {
      targetDurationMinutes: 25,
      runWalk: {
        warmupWalkSec: 300,
        runSecs: [90, 180, 90, 180],
        walkSecs: [90, 180, 90],
        cooldownWalkSec: 300,
      },
    },
  },
  {
    id: "run_walk_4",
    name: "Run-walk 4",
    type: "easy",
    icon: "person-standing",
    description: "Walk 5 min, then 3 runs of 5 min with 2 min 30s walks",
    estimatedDuration: 30,
    config: {
      targetDurationMinutes: 30,
      runWalk: {
        warmupWalkSec: 300,
        runSecs: repeat(300, 3),
        walkSecs: repeat(150, 2),
        cooldownWalkSec: 300,
      },
    },
  },
  {
    id: "run_walk_5",
    name: "Run-walk 5",
    type: "easy",
    icon: "person-standing",
    description: "Walk 5 min, then run 10 min, walk 2 min, run 8 min",
    estimatedDuration: 30,
    config: {
      targetDurationMinutes: 30,
      runWalk: {
        warmupWalkSec: 300,
        runSecs: [600, 480],
        walkSecs: [120],
        cooldownWalkSec: 300,
      },
    },
  },
  {
    id: "run_walk_6",
    name: "Run-walk 6",
    type: "easy",
    icon: "person-standing",
    description: "Walk 5 min, then run 20 min without a break",
    estimatedDuration: 30,
    config: {
      targetDurationMinutes: 30,
      runWalk: {
        warmupWalkSec: 300,
        runSecs: [1200],
        walkSecs: [],
        cooldownWalkSec: 300,
      },
    },
  },
  // The starter's non-stop runs (Run9), see STARTER_NONSTOP_TEMPLATE_IDS:
  // the ladder's last session's shape, one run between the two walks.
  {
    id: "run_nonstop_20",
    name: "Run 20 min",
    type: "easy",
    icon: "person-standing",
    description: "Walk 5 min, then run 20 min without a break",
    estimatedDuration: 30,
    config: {
      targetDurationMinutes: 30,
      runWalk: {
        warmupWalkSec: 300,
        runSecs: [1200],
        walkSecs: [],
        cooldownWalkSec: 300,
      },
    },
  },
  {
    id: "run_nonstop_25",
    name: "Run 25 min",
    type: "easy",
    icon: "person-standing",
    description: "Walk 5 min, then run 25 min without a break",
    estimatedDuration: 35,
    config: {
      targetDurationMinutes: 35,
      runWalk: {
        warmupWalkSec: 300,
        runSecs: [1500],
        walkSecs: [],
        cooldownWalkSec: 300,
      },
    },
  },
  {
    id: "run_nonstop_30",
    name: "Run 30 min",
    type: "easy",
    icon: "person-standing",
    description: "Walk 5 min, then run 30 min without a break",
    estimatedDuration: 40,
    config: {
      targetDurationMinutes: 40,
      runWalk: {
        warmupWalkSec: 300,
        runSecs: [1800],
        walkSecs: [],
        cooldownWalkSec: 300,
      },
    },
  },
  {
    id: "5k_race",
    name: "5K Race",
    type: "race",
    icon: "flag",
    description: "Race effort: even, then all you have left at the end",
    estimatedDuration: 25,
    config: { targetDistanceKm: 5 },
  },
  {
    id: "10k_race",
    name: "10K Race",
    type: "race",
    icon: "flag",
    description: "Race effort: even, then all you have left at the end",
    estimatedDuration: 50,
    config: { targetDistanceKm: 10 },
  },
  {
    id: "half_race",
    name: "Half Marathon Race",
    type: "race",
    icon: "flag",
    description: "Race effort: start steady, finish strong",
    estimatedDuration: 110,
    config: { targetDistanceKm: 21.1 },
  },
  {
    id: "marathon_race",
    name: "Marathon Race",
    type: "race",
    icon: "flag",
    description: "Race effort: start steady, finish strong",
    estimatedDuration: 240,
    config: { targetDistanceKm: 42.2 },
  },
  // Run26 (2): the ultras' race days. An ultra is paced by effort from the
  // start, and the minutes are a nominal guess at a recreational finish.
  {
    id: "50k_race",
    name: "50K Race",
    type: "race",
    icon: "flag",
    description:
      "Race effort: start easier than feels right, eat and drink early",
    estimatedDuration: 360,
    config: { targetDistanceKm: 50 },
  },
  {
    id: "50mi_race",
    name: "50 Mile Race",
    type: "race",
    icon: "flag",
    description:
      "Race effort: start easier than feels right, eat and drink early",
    estimatedDuration: 660,
    config: { targetDistanceKm: 80.5 },
  },
  {
    id: "100k_race",
    name: "100K Race",
    type: "race",
    icon: "flag",
    description:
      "Race effort: start easier than feels right, eat and drink early",
    estimatedDuration: 840,
    config: { targetDistanceKm: 100 },
  },
];

/** The plain long runs' race-pace twins (`RACE_PACE_LONG_RUNGS_KM`), after
 *  every other template, so a fit that weighs two runs of the same minutes
 *  meets the plain one first. */
const RACE_PACE_LONG_TEMPLATES: RunTemplate[] = (
  Object.keys(RACE_PACE_LONG_RUNGS_KM) as RacePaceBlocks["race"][]
).flatMap((race) =>
  RACE_PACE_LONG_RUNGS_KM[race].map((km) =>
    racePaceLong(
      BASE_RUN_TEMPLATES.find(
        (t) => t.type === "long" && t.config.targetDistanceKm === km
      )!,
      race
    )
  )
);

/** "45 min", "1 h", "1 h 30": a time on feet in a session's name. */
function timeOnFeetName(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${String(m)} min`;
  return m === 0 ? `${String(h)} h` : `${String(h)} h ${String(m)}`;
}

/**
 * Run26 (2): an ultra's and a trail race's long runs, in time on feet, a
 * rung every 15 minutes. A rung is a step of 5 to 33% (from 45 minutes to
 * 5 hours), the size of the kilometre ladder's 2 km steps at an easy pace
 * (Run24 (6)), so Run23's one rung a week holds. 5 hours, the 100K's
 * ceiling, is the top. A Tropos heuristic in the RUN-EV-06 register.
 */
export const TIME_ON_FEET_LONG_MINUTES: readonly number[] = Array.from(
  { length: 18 },
  (_, i) => 45 + 15 * i
);

/** The id of a long run of `minutes` on feet. */
export const timeOnFeetLongId = (minutes: number) => `long_time_${minutes}`;

/**
 * Run26 (2): an ultra's back-to-back runs, the day beside the long run, a
 * rung every 15 minutes from an hour to three. Easy runs by type, as the
 * medium-long is, so the week's one long run stays the long run. A Tropos
 * heuristic.
 */
export const BACK_TO_BACK_MINUTES: readonly number[] = Array.from(
  { length: 9 },
  (_, i) => 60 + 15 * i
);

/** The id of a back-to-back run of `minutes`. */
export const backToBackId = (minutes: number) => `back_to_back_${minutes}`;

const TIME_ON_FEET_TEMPLATES: RunTemplate[] = [
  ...TIME_ON_FEET_LONG_MINUTES.map((minutes): RunTemplate => ({
    id: timeOnFeetLongId(minutes),
    name: `Long ${timeOnFeetName(minutes)}`,
    type: "long",
    icon: "route",
    description:
      "Easy effort for the time, not a distance. Walk any steep climbs",
    estimatedDuration: minutes,
    config: { targetDurationMinutes: minutes, timeOnFeet: true },
  })),
  ...BACK_TO_BACK_MINUTES.map((minutes): RunTemplate => ({
    id: backToBackId(minutes),
    name: `Back-to-back ${timeOnFeetName(minutes)}`,
    type: "easy",
    icon: "route",
    description: "Easy effort on tired legs, the day beside your long run",
    estimatedDuration: minutes,
    config: {
      targetDurationMinutes: minutes,
      timeOnFeet: true,
      backToBack: true,
    },
  })),
];

/**
 * Run26 (2): a trail plan's sessions, by effort. Longer climbs run
 * comfortably hard, a trail plan's tempo, on the tempo ladder's rungs;
 * downhill repeats at a controlled effort for a race whose descents are a
 * large part of it (`isDescentHeavy`), on the interval ladder's, with a
 * gentler one for a base week. Prior exposure to downhill running is the
 * best-supported way to tolerate it (Bontemps et al. 2020, Sports Med
 * 50:2083), and one bout protected for up to six weeks and not nine
 * (Byrnes et al. 1985, J Appl Physiol 59:710), so the plan holds one
 * every few weeks. A taper sharpener for a trail race and one for a road
 * ultra. Sizes and rests are Tropos heuristics; a warm-up of 15 minutes
 * leaves time to reach a hill, as the hill repeats' does.
 */
const TRAIL_SESSION_TEMPLATES: RunTemplate[] = [
  {
    id: "climbs_3x5min",
    name: "Climbs 3×5 min",
    type: "intervals",
    icon: "mountain",
    description: "3 climbs of 5 min, comfortably hard, walking or jogging down",
    estimatedDuration: 41,
    config: {
      repeatsAt: "feel",
      uphill: true,
      steadyClimbs: true,
      intervals: {
        reps: 3,
        workDuration: 300,
        restDuration: 180,
        warmupDuration: 900,
        cooldownDuration: 300,
      },
    },
  },
  {
    id: "climbs_4x5min",
    name: "Climbs 4×5 min",
    type: "intervals",
    icon: "mountain",
    description: "4 climbs of 5 min, comfortably hard, walking or jogging down",
    estimatedDuration: 49,
    config: {
      repeatsAt: "feel",
      uphill: true,
      steadyClimbs: true,
      intervals: {
        reps: 4,
        workDuration: 300,
        restDuration: 180,
        warmupDuration: 900,
        cooldownDuration: 300,
      },
    },
  },
  {
    id: "climbs_4x6min",
    name: "Climbs 4×6 min",
    type: "intervals",
    icon: "mountain",
    description: "4 climbs of 6 min, comfortably hard, walking or jogging down",
    estimatedDuration: 56,
    config: {
      repeatsAt: "feel",
      uphill: true,
      steadyClimbs: true,
      intervals: {
        reps: 4,
        workDuration: 360,
        restDuration: 240,
        warmupDuration: 900,
        cooldownDuration: 300,
      },
    },
  },
  {
    id: "downhill_4x60s",
    name: "Downhill 4×60s",
    type: "intervals",
    icon: "mountain",
    description: "4 controlled 60s descents, walking back up between",
    estimatedDuration: 33,
    config: {
      repeatsAt: "feel",
      downhill: true,
      intervals: {
        reps: 4,
        workDuration: 60,
        restDuration: 180,
        warmupDuration: 900,
        cooldownDuration: 300,
      },
    },
  },
  {
    id: "downhill_5x60s",
    name: "Downhill 5×60s",
    type: "intervals",
    icon: "mountain",
    description: "5 controlled 60s descents, walking back up between",
    estimatedDuration: 37,
    config: {
      repeatsAt: "feel",
      downhill: true,
      intervals: {
        reps: 5,
        workDuration: 60,
        restDuration: 180,
        warmupDuration: 900,
        cooldownDuration: 300,
      },
    },
  },
  {
    id: "downhill_6x90s",
    name: "Downhill 6×90s",
    type: "intervals",
    icon: "mountain",
    description: "6 controlled 90s descents, walking back up between",
    estimatedDuration: 49,
    config: {
      repeatsAt: "feel",
      downhill: true,
      intervals: {
        reps: 6,
        workDuration: 90,
        restDuration: 240,
        warmupDuration: 900,
        cooldownDuration: 300,
      },
    },
  },
  {
    id: "downhill_6x2min",
    name: "Downhill 6×2 min",
    type: "intervals",
    icon: "mountain",
    description: "6 controlled 2 min descents, walking back up between",
    estimatedDuration: 52,
    config: {
      repeatsAt: "feel",
      downhill: true,
      intervals: {
        reps: 6,
        workDuration: 120,
        restDuration: 240,
        warmupDuration: 900,
        cooldownDuration: 300,
      },
    },
  },
  {
    id: "sharpener_trail",
    name: "Sharpener hills 6×45s",
    type: "intervals",
    icon: "mountain",
    description: "6 strong 45s climbs, walking or jogging back down",
    estimatedDuration: 32,
    config: {
      taper: true,
      repeatsAt: "feel",
      uphill: true,
      intervals: {
        reps: 6,
        workDuration: 45,
        restDuration: 90,
        warmupDuration: 900,
        cooldownDuration: 300,
      },
    },
  },
  {
    id: "sharpener_ultra",
    name: "Sharpener 3×6 min",
    type: "tempo",
    icon: "zap",
    description: "10 min warmup → 3×6 min, 2 min floats → 5 min cooldown",
    estimatedDuration: 37,
    config: {
      taper: true,
      tempo: {
        warmupSec: 600,
        workSecs: [360, 360, 360],
        floatSec: 120,
        cooldownSec: 300,
      },
    },
  },
];

export const RUN_TEMPLATES: RunTemplate[] = [
  ...BASE_RUN_TEMPLATES,
  ...RACE_PACE_LONG_TEMPLATES,
  ...TIME_ON_FEET_TEMPLATES,
  ...TRAIL_SESSION_TEMPLATES,
];

/**
 * Run26 (2): a run's family for the fits and swaps that shorten it: a run
 * in time on feet stays in time on feet, a back-to-back stays a
 * back-to-back, and nothing else is ever fitted to either, so a plan in
 * kilometres never meets one. Null for every other run.
 */
export function timeOnFeetFamilyOf(
  template: Pick<RunTemplate, "config"> | null | undefined
): "long" | "backToBack" | null {
  if (!template?.config.timeOnFeet) return null;
  return template.config.backToBack ? "backToBack" : "long";
}

/**
 * Run27 (19): whether a run is one of the week's long runs: the long run,
 * or an ultra's back-to-back run beside it, a second long run that is an
 * easy run by type (Run26 (2)). The one test for both: the starting point's
 * fit holds either to the long run's climb, and the lifting says so of a
 * leg session the day before either.
 */
export function isLongRunTemplate(
  template: Pick<RunTemplate, "type" | "config"> | null | undefined
): boolean {
  return template?.type === "long" || template?.config.backToBack === true;
}

/** Run26 (2): whether a run may be fitted or swapped to another, by their
 *  families (`timeOnFeetFamilyOf`). */
export function sameTimeOnFeetFamily(
  a: Pick<RunTemplate, "config"> | null | undefined,
  b: Pick<RunTemplate, "config"> | null | undefined
): boolean {
  return timeOnFeetFamilyOf(a) === timeOnFeetFamilyOf(b);
}

/**
 * Run26 (2): whether a run is held by effort, never judged by its pace: a
 * long run or back-to-back sized in time on feet, run on ground like the
 * race's, where the hills set the pace. The run screen's easy cue stays
 * quiet on one, and it gets no pace verdict after.
 */
export function runsByEffort(templateId: string | null | undefined): boolean {
  if (!templateId) return false;
  return (
    RUN_TEMPLATES.find((t) => t.id === templateId)?.config.timeOnFeet === true
  );
}

/** Run24 (5): each race's long runs with race-pace blocks, shortest first:
 *  the ladder a lighter week steps one down. */
export const RACE_PACE_LONG_LADDERS: Readonly<
  Record<RacePaceBlocks["race"], readonly string[]>
> = {
  marathon: RACE_PACE_LONG_RUNGS_KM.marathon.map((km) =>
    racePaceLongId(km, "marathon")
  ),
  half: RACE_PACE_LONG_RUNGS_KM.half.map((km) => racePaceLongId(km, "half")),
};

/** Canonical race-template gate. Resolves a run template id to its
 *  type and asks "is it a race?" — the id-agnostic check the codebase
 *  standardised on (real ids are `5k_race` … `marathon_race`, NEVER
 *  the literal `"race"`). Several call sites inlined this; prefer this
 *  export. */
export function isRaceTemplateId(id: string | null | undefined): boolean {
  if (!id) return false;
  return RUN_TEMPLATES.find((t) => t.id === id)?.type === "race";
}

/**
 * RUN-RACE-GUARD-01 — a scheduled run day's IMMUTABLE race identity.
 *
 * A race day is generated with `type: "race"`; a user template
 * override (`overrideRunDay`) rewrites `templateId`/`userOverride` but
 * NEVER touches `type`. So `type === "race"` survives an override to an
 * easy template — that is what makes race identity un-erasable. The
 * base `templateId` is a belt-and-suspenders fallback for any legacy
 * day whose `type` string drifted. Writers (`overrideRunDay`,
 * `markManualComplete`) and the day sheet all gate on this so a race
 * cannot be swapped away and then completed as an ordinary run.
 */
export function isScheduledRaceRunDay(rd: {
  type?: string;
  templateId?: string;
}): boolean {
  return rd.type === "race" || isRaceTemplateId(rd.templateId);
}

/* The LIFTING template library that used to live here — `WorkoutTemplate`,
 * `TemplateExercise`, `WORKOUT_TEMPLATES` and its five helpers — was deleted
 * 2026-07-25. It had ZERO production consumers: programme generation runs on
 * the procedural generator (`src/features/program/programEngine.ts`), and
 * the other template library, since retired too, defined its own
 * `TemplateExercise` (the name collision is the tell). Only its own tests
 * referenced it.
 *
 * This module is now the RUN template surface, which is live: RUN_TEMPLATES
 * has 42 production references. */

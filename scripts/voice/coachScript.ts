/**
 * Everything the coach can say on a run, in a circuit and in a workout, one
 * sentence a clip, read out of the code that says it rather than kept as a
 * list beside it. A changed cue changes the script, and
 * `coachScript.test.ts` then fails until the new sentence is recorded.
 */
import {
  CIRCUIT_MOVES,
  circuitMove,
} from "../../src/features/circuit/circuitMoves";
import {
  CIRCUIT_DONE_CUE,
  CIRCUIT_SWITCH_CUE,
} from "../../src/features/circuit/circuitCopy";
import {
  holdCue,
  NEW_BEST_CUE,
  NEW_WEIGHT_CUE,
  NEXT_EXERCISE_CUE,
  setCue,
  setUpCue,
  spokenLoad,
  workoutDoneCue,
  type CuedSet,
} from "../../src/features/program/liftCues";
import { gridForEquipment } from "../../src/features/program/loadSteps";
import { coachedRunOf } from "../../src/lib/coachedRun";
import { EXERCISES } from "../../src/lib/exercises";
import { heatHeartRateCue } from "../../src/lib/heatAdjustment";
import { clipsForCue, sentencesOf } from "../../src/lib/coachLines";
import { loadIn, wholeLoadIn, type LiftUnit } from "../../src/lib/liftLoad";
import {
  easyCeilingCue,
  finalStretchCue,
  halfwayCue,
  intervalRecoveryCue,
  intervalRepCue,
  PACE_RESOLVED_CUE,
  paceAlertCue,
  sessionCompleteCue,
  splitCue,
  spokenGhostGap,
  START_CUE,
} from "../../src/lib/runCueCopy";
import {
  segmentsFromEasy,
  segmentsFromEasyWithPickUps,
  segmentsFromEasyWithStrides,
  segmentsFromIntervals,
  segmentsFromLongWithRacePaceBlocks,
  segmentsFromProgression,
  segmentsFromRunWalk,
  segmentsFromTempo,
  segmentsFromTimeTrial,
  type SessionSegment,
} from "../../src/lib/runSegments";
import { RUN_TEMPLATES } from "../../src/lib/workoutTemplates";

const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);
const clock = (s: number) =>
  `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/** The paces recorded, seconds a kilometre or a mile: a fast kilometre to a
 *  walked mile. */
export const PACE_FROM = 165;
export const PACE_TO = 1200;
/** The markers recorded: a 100 km ultra, and the same in miles. */
const LAST_KM = 100;
const LAST_MILE = 62;
/** The ghost's whole minutes recorded. */
const GHOST_MINUTES = 10;
/** Repeats recorded as one sentence: past the longest planned session. */
const REPS_WHOLE = 12;
/** The interval setup's own limit (`IntervalBuilderPanel`). */
const REPS_MOST = 30;
/** The easy run a hot day offers (`heatSwapConfig`) can be any length. */
const EASY_MINUTES = range(10, 90);
/** A hot day's heart-rate ceiling, in beats a minute. */
const HEART_RATES = range(110, 190);

/** Every session the plan can set, in both wordings and both units. */
function sessionCues(): string[] {
  const out: SessionSegment[] = [];
  for (const { config } of RUN_TEMPLATES) {
    const minutes = config.targetDurationMinutes ?? 40;
    for (const seed of [0, 1]) {
      if (config.timeTrial)
        out.push(...segmentsFromTimeTrial(config.timeTrial, seed));
      if (config.intervals)
        out.push(...segmentsFromIntervals(config.intervals, "km", seed));
      if (config.tempo)
        for (const opts of [
          {},
          { atGoalPace: true },
          { atGoalPace: true, marathonBand: true },
        ])
          out.push(...segmentsFromTempo(config.tempo, "km", 300, opts, seed));
    }
    if (config.progression)
      out.push(...segmentsFromProgression(config.progression, "km"));
    if (config.strides)
      out.push(...segmentsFromEasyWithStrides(minutes, config.strides));
    if (config.pickUps)
      out.push(...segmentsFromEasyWithPickUps(minutes, config.pickUps));
    if (config.runWalk) out.push(...segmentsFromRunWalk(config.runWalk));
    if (config.racePaceBlocks)
      for (const pace of [
        null,
        { goalPaceS: 300 },
        { goalPaceS: 300, marathonBand: true },
      ])
        out.push(
          ...segmentsFromLongWithRacePaceBlocks(
            config.targetDistanceKm ?? 30,
            config.racePaceBlocks,
            "km",
            pace
          )
        );
  }
  for (const m of EASY_MINUTES) out.push(...segmentsFromEasy(m));
  return out.flatMap((s) => (s.cue ? [s.cue] : []));
}

function circuitCues(): string[] {
  return [
    CIRCUIT_SWITCH_CUE,
    CIRCUIT_DONE_CUE,
    "Get ready. Rest. Last one. Go.",
    ...Object.keys(CIRCUIT_MOVES).flatMap((id) => {
      const { name } = circuitMove(id);
      return [`First up, ${name}.`, `Next, ${name}.`, `${name}.`];
    }),
  ];
}

/** The reps and the set numbers recorded; past them the coach leaves the
 *  number to the screen. */
const LIFT_REPS = 30;
const SET_NUMBERS = 12;
/** A hold's length: every five seconds to a minute, then every fifteen. */
const HOLD_SECONDS = [
  ...range(1, 12).map((n) => n * 5),
  ...range(5, 8).map((n) => n * 15),
];
/** Numbers on their own: a hold's last five seconds, and the rest of a set
 *  for a rep counter. */
const COUNT_TO = 30;

/** The weights recorded, as the screen writes them: every step the gym's
 *  kit makes, then fives, and the whole kilos a machine may be marked in.
 *  Past them the coach says "New weight." */
export const LIFT_LOADS: Record<LiftUnit, number[]> = {
  kg: loads("kg", 200, 300, range(1, 100)),
  lbs: loads("lbs", 300, 500, []),
};

function loads(unit: LiftUnit, by: number, to: number, more: number[]) {
  const all = new Set(more);
  for (const kit of ["Barbell", "Dumbbells", "Kettlebell", "Machine"]) {
    const grid = gridForEquipment(kit, false, unit)!;
    const read = kit === "Kettlebell" ? wholeLoadIn : loadIn;
    for (let kg = grid.above(0); read(kg, unit) <= by; kg = grid.above(kg))
      all.add(read(kg, unit));
  }
  for (let load = by; load <= to; load += 5) all.add(load);
  return [...all].sort((a, b) => a - b);
}

/** Everything `liftCues.ts` says, asked of it one part at a time. */
export function liftCues(): string[] {
  const set: CuedSet = {
    exerciseId: "",
    name: "",
    load: 0,
    unit: "kg",
    count: 8,
    timed: false,
    type: "working",
    ordinal: 1,
    last: null,
  };
  const all = () => true;
  const same = { exerciseId: "", load: -1 };
  return [
    ...EXERCISES.filter((e) => e.category !== "Cardio").map(({ id, name }) =>
      setUpCue(null, { ...set, exerciseId: id, name }, all)
    ),
    NEXT_EXERCISE_CUE,
    NEW_WEIGHT_CUE,
    ...(["kg", "lbs"] as const).flatMap((unit) =>
      LIFT_LOADS[unit].map((load) =>
        setUpCue(same, { ...set, unit, load }, all)
      )
    ),
    ...range(1, LIFT_REPS).map((count) => setCue({ ...set, count }, all)),
    ...HOLD_SECONDS.map((count) => setCue({ ...set, count, timed: true }, all)),
    ...range(1, SET_NUMBERS).map((ordinal) => setCue({ ...set, ordinal }, all)),
    setCue({ ...set, type: "warmup" }, all),
    setCue({ ...set, type: "failure" }, all),
    setUpCue(same, { ...set, load: 60, type: "failure" }, all),
    setCue({ ...set, last: "exercise" }, all),
    setCue({ ...set, last: "workout" }, all),
    NEW_BEST_CUE,
    workoutDoneCue(0),
    workoutDoneCue(1),
    ...range(0, 30).map((left) => holdCue(left, 60)),
    ...range(1, COUNT_TO).map((n) => `${n}.`),
  ].filter((cue) => cue !== null);
}

/** The parts of the sentences recorded in two (`coachLines.ts`). */
function parts(): string[] {
  return [
    ...range(1, GHOST_MINUTES).map((m) => `${m} minute${m === 1 ? "" : "s"}`),
    ...[-1, 1].flatMap((side) =>
      [1, 2].flatMap((s) =>
        ([null, "best", "last"] as const).map((named) =>
          // A gap of a second or two is "level" alone, not after a minute.
          spokenGhostGap(side * (60 + s), named).replace("1 minute ", "")
        )
      )
    ),
    ...range(1, REPS_MOST - 1).map((r) => `Rep ${r}`),
    ...range(REPS_WHOLE + 1, REPS_MOST).map((t) => `of ${t}.`),
    ...(["kg", "lbs"] as const).flatMap((unit) =>
      LIFT_LOADS[unit].map((load) => `${spokenLoad(load, unit)},`)
    ),
    ...range(1, LIFT_REPS).map((r) => `${r} rep${r === 1 ? "" : "s"}.`),
    "to failure.",
  ];
}

/** Whole cues, as the app speaks them. */
export function coachCues(): string[] {
  const reps = range(1, REPS_MOST).flatMap((total) =>
    range(1, total).flatMap((rep) =>
      [0, 1].flatMap((v) => [
        intervalRepCue(rep, total, v),
        intervalRecoveryCue(rep, total),
      ])
    )
  );
  const gaps = range(0, GHOST_MINUTES * 60 + 59).flatMap((s) =>
    [-s, s].flatMap((gap) =>
      ([null, "best", "last"] as const).map((named) =>
        spokenGhostGap(gap, named)
      )
    )
  );
  return [
    START_CUE,
    ...range(1, LAST_KM).map((k) => splitCue(k, "km", "5:00")),
    ...range(1, LAST_MILE).map((m) => splitCue(m, "mi", "5:00")),
    ...range(PACE_FROM, PACE_TO).map((s) => splitCue(1, "km", clock(s))),
    ...gaps,
    ...[0, 1].flatMap((v) => [
      paceAlertCue("behind", v),
      paceAlertCue("ahead", v),
      easyCeilingCue(v),
    ]),
    PACE_RESOLVED_CUE,
    halfwayCue(true),
    halfwayCue(false),
    finalStretchCue("km"),
    finalStretchCue("mi"),
    ...[0, 1, 2].map((v) => sessionCompleteCue(v)),
    ...reps,
    ...HEART_RATES.map(heatHeartRateCue),
    ...sessionCues(),
    ...circuitCues(),
    ...liftCues(),
  ];
}

/** The clips to record, in a stable order. */
export function coachClips(): string[] {
  const inTwo = new Set(parts());
  const clips = new Set(inTwo);
  for (const cue of coachCues())
    for (const sentence of sentencesOf(cue)) {
      const reps = sentence.match(/^Rep \d+ of (\d+)\.$/);
      const long = reps
        ? Number(reps[1]) > REPS_WHOLE
        : /^(\d+ minutes? \d+ second|[\d.]+ (kilo|pound)s?,)/.test(sentence);
      if (long && clipsForCue(sentence, (c) => clips.has(c))) continue;
      clips.add(sentence);
    }
  return [...clips];
}

/** Guided runs' lines, a clip each, whole. */
export function coachedRunClips(ids: readonly string[]): string[] {
  return ids.flatMap((id) => {
    const run = coachedRunOf(id);
    if (!run) throw new Error(`no guided run called ${id}`);
    return run.lines.map((line) => line.say);
  });
}

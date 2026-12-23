/**
 * Everything the run and circuit coach can say, one sentence a clip, read
 * out of the code that says it rather than kept as a list beside it. A
 * changed cue changes the script, and `coachScript.test.ts` then fails until
 * the new sentence is recorded.
 */
import {
  CIRCUIT_MOVES,
  circuitMove,
} from "../../src/features/circuit/circuitMoves";
import {
  CIRCUIT_DONE_CUE,
  CIRCUIT_SWITCH_CUE,
} from "../../src/features/circuit/circuitCopy";
import { heatHeartRateCue } from "../../src/lib/heatAdjustment";
import { clipsForCue, sentencesOf } from "../../src/lib/coachLines";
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
        : /^\d+ minutes? \d+ second/.test(sentence);
      if (long && clipsForCue(sentence, (c) => clips.has(c))) continue;
      clips.add(sentence);
    }
  return [...clips];
}

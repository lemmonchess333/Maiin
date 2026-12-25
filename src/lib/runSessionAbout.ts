/**
 * "Why this run", in four lines (Run21 (3)): what the session is, how it
 * should feel, why it's in your week, and what to do if it feels wrong. This
 * module owns the first, second and fourth. The third is the plan's reason
 * (`runSessionExplainer`), which needs a plan, so a run without one still
 * says what it is, how it should feel and what to do.
 *
 * The feel line leads with the run's effort word, from Run21's one language
 * for runs: easy, comfortably hard, hard, quick and relaxed. A race's effort
 * depends on its distance. The register is the explainer's: what the session
 * is and how to run it, never a physiology measurement, readiness or safety.
 * A session's physiology name, where coaches use one, is its own last line
 * (`alsoCalled`, Run21 (2)), so the other lines never need it.
 */
import type { RacePaceWork } from "./racePace";
import type { EasyRunAdvice } from "./runPaces";
import {
  isRunWalkTemplateId,
  RUN_WALK_TEMPLATE_IDS,
  type RunTemplate,
} from "./workoutTemplates";

export interface RunSessionAbout {
  /** What the session is, in a sentence, with its shape where it has one. */
  what: string;
  /** How it should feel: the effort word, then how much you can say. The
   *  session's one feel line on Home's day details, Train's card, the day
   *  sheet and the launch card (Run21 (2)). */
  feel: string;
  /** What to do when it doesn't feel like that. */
  ifWrong: string;
  /** "Coaches also call this…": the session's physiology name, the one
   *  place one appears (Run21 (2)). Absent when coaches have none. */
  alsoCalled?: string;
}

/** A span as a noun ("90 seconds", "1 minute", "2½ minutes") and as the
 *  word before a noun ("90-second", "2½-minute"). */
function spanOf(sec: number): { noun: string; adj: string } {
  if (sec < 120 && sec % 60 !== 0) {
    return { noun: `${sec} seconds`, adj: `${sec}-second` };
  }
  const minutes = Math.floor(sec / 60);
  const seconds = sec % 60;
  if (seconds !== 0 && seconds !== 30) {
    return {
      noun: `${minutes} minutes ${seconds} seconds`,
      adj: `${minutes}-minute ${seconds}-second`,
    };
  }
  const n = seconds === 30 ? `${minutes}½` : `${minutes}`;
  return { noun: `${n} minute${n === "1" ? "" : "s"}`, adj: `${n}-minute` };
}

const NUMBER_WORDS = ["", "one", "two", "three", "four", "five", "six"];

/** "90 seconds, 3 minutes and 90 seconds". */
function listOf(items: string[]): string {
  return items.length < 2
    ? items.join("")
    : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/** A tempo's shape: its warm-up, its blocks run `how`, its cool-down. */
function tempoShape(
  tempo: NonNullable<RunTemplate["config"]["tempo"]>,
  how: string
): string {
  const { workSecs } = tempo;
  const warmUp = `A ${spanOf(tempo.warmupSec).adj} warm-up`;
  const coolDown = `then a ${spanOf(tempo.cooldownSec).adj} cool-down`;
  if (workSecs.length === 1) {
    return `${warmUp}, ${spanOf(workSecs[0]).noun} ${how}, ${coolDown}.`;
  }
  const blocks = workSecs.every((s) => s === workSecs[0])
    ? `${NUMBER_WORDS[workSecs.length] ?? workSecs.length} ${spanOf(workSecs[0]).adj} blocks ${how}`
    : `blocks of ${listOf(workSecs.map((s) => spanOf(s).noun))} ${how}`;
  const between = tempo.floatSec
    ? ` with ${spanOf(tempo.floatSec).noun} easy between`
    : "";
  return `${warmUp}, ${blocks}${between}, ${coolDown}.`;
}

/** Intervals' shape: the warm-up, the repeats run `how`, the rest, the
 *  cool-down. A rep's distance is named as the session's name and the
 *  launch card name it ("4×1K", "4 × 1K"), the same for every reader: a
 *  track distance, like a race's "5K". */
function intervalShape(
  iv: NonNullable<RunTemplate["config"]["intervals"]>,
  how: string
): string {
  const warmUp = iv.warmupDuration
    ? `A ${spanOf(iv.warmupDuration).adj} warm-up`
    : "A warm-up";
  const coolDown = iv.cooldownDuration
    ? `a ${spanOf(iv.cooldownDuration).adj} cool-down`
    : "a cool-down";
  const rep = iv.workDistance
    ? iv.workDistance >= 1000
      ? `${iv.workDistance / 1000}K`
      : `${iv.workDistance} m`
    : iv.workDuration
      ? spanOf(iv.workDuration).noun
      : null;
  const repeats = rep ? `${iv.reps} repeats of ${rep}` : `${iv.reps} repeats`;
  return `${warmUp}, then ${repeats}, ${how}, with ${spanOf(iv.restDuration).noun} of easy jogging or walking between, then ${coolDown}.`;
}

/** A run-walk session's shape: the walk, the runs and the walks between. */
function runWalkShape(
  rw: NonNullable<RunTemplate["config"]["runWalk"]>
): string {
  const walk = `A ${spanOf(rw.warmupWalkSec).adj} walk`;
  const { runSecs, walkSecs } = rw;
  if (runSecs.length === 1) {
    return `${walk}, then ${spanOf(runSecs[0]).noun} of easy running without a break, then a walk to finish.`;
  }
  const walksAlike = walkSecs.every((s) => s === walkSecs[0]);
  const walks = walksAlike
    ? walkSecs.length === 1
      ? `a ${spanOf(walkSecs[0]).adj} walk`
      : `${spanOf(walkSecs[0]).adj} walks`
    : "walks";
  const runs = runSecs.every((s) => s === runSecs[0])
    ? `${runSecs.length} easy runs of ${spanOf(runSecs[0]).noun}`
    : `easy runs of ${listOf(runSecs.map((s) => spanOf(s).noun))}`;
  return `${walk}, then ${runs} with ${walks} between, then a walk to finish.`;
}

/** The physiology names coaches use, for "Coaches also call this…". */
const ZONE_2 = "Zone 2 to low Zone 3, or aerobic running.";

/** Medium-long and longer easy runs: an hour or more (RUN-EV-11's rungs). */
const LONGER_EASY_MINUTES = 60;

/* A planned run's name (Run21 (2)) lives with the other run labels, so
   the finish screen can name a run without this module; re-exported for
   the surfaces that read both. */
export { runSessionName } from "./runLabels";

interface AboutOptions {
  /** The run's work at the goal race pace (`racePaceWorkFor`): it changes
   *  what the run is, how it feels and what to do when it won't come. */
  racePace?: RacePaceWork | null;
  /** What easy running asks of this runner (`easyRunAdvice`, F2): with walk
   *  breaks, or by feel, on an easy or a long run. */
  easyAdvice?: EasyRunAdvice;
  /** C1: a first long run by time only until the person's pace is known
   *  (`ScheduledRunDay.trainingBasis`, "timed"), not one for a race run
   *  by time on feet. */
  timedForNow?: boolean;
}

/** The line on the countdown before an easy or a long run (F2): short, as it
 *  is up for three seconds. */
export const WALK_BREAKS_AT_START = "Walk breaks are part of this run.";

export function runSessionAbout(
  template: Pick<RunTemplate, "id" | "type" | "estimatedDuration" | "config">,
  options: AboutOptions = {}
): RunSessionAbout {
  const about = sessionAbout(template, options);
  const { easyAdvice = "run" } = options;
  const { config } = template;
  if (
    easyAdvice === "run" ||
    (template.type !== "easy" && template.type !== "long") ||
    isRunWalkTemplateId(template.id) ||
    // Run by effort and time on feet, with walking in its words already.
    config.timeOnFeet ||
    config.backToBack
  )
    return about;
  // The easy running of a session that has something quicker in it: its feel
  // line names the quicker part, so the walk break goes where it says what
  // to do.
  if (config.racePaceBlocks || config.pickUps || config.strides)
    return {
      ...about,
      ifWrong: `Can’t talk in full sentences on the easy running? Add a walk break. ${about.ifWrong}`,
    };
  return {
    ...about,
    feel:
      easyAdvice === "by_feel"
        ? "Easy, by feel. You should be able to talk the whole way."
        : "Easy. If you can’t talk in full sentences, add a walk break.",
    ifWrong:
      template.type === "long"
        ? "Walk breaks are part of this run. Take one before you need it. Finishing comfortably matters more than the pace."
        : "Walk breaks are part of this run. Take one whenever talking gets hard, then run again.",
  };
}

function sessionAbout(
  template: Pick<RunTemplate, "id" | "type" | "estimatedDuration" | "config">,
  { racePace, timedForNow = false }: AboutOptions
): RunSessionAbout {
  const { config } = template;
  if (template.type === "race" && (config.targetDistanceKm ?? 0) > 43) {
    // Run26 (2): an ultra, run by effort from the start.
    return {
      what: "Your race, over its full distance.",
      feel: "Start easier than feels right, walk the steep climbs, and eat and drink from early on.",
      ifWrong:
        "A rough patch? Slow to a walk, eat and drink something, and let it pass. Moving forward matters more than the pace.",
    };
  }
  if (template.type === "race") {
    const short = (config.targetDistanceKm ?? 0) <= 10;
    return {
      what: "Your race, over its full distance.",
      feel: short
        ? "Even through the middle, then all you have left at the end."
        : "Start steady and finish strong. Hold back early, however good you feel.",
      ifWrong:
        "Gone out too fast? Ease back for a minute and settle into a rhythm you can hold.",
    };
  }
  if (isRunWalkTemplateId(template.id)) {
    // The first has no session before it to repeat ("Repeat last session" on
    // the day's page, E2).
    const swapBack =
      template.id === RUN_WALK_TEMPLATE_IDS[0]
        ? ""
        : " Too much today? You can repeat the last session on this day instead.";
    // The last is one run, between the two walks (Run20 (5)).
    if (config.runWalk?.runSecs.length === 1) {
      return {
        what: runWalkShape(config.runWalk),
        feel: "Easy on the run: you can talk in full sentences. Brisk on the walks.",
        ifWrong: `Can’t talk? Slow down, or walk for a minute, then run again.${swapBack}`,
      };
    }
    return {
      what: config.runWalk
        ? runWalkShape(config.runWalk)
        : "Easy runs with walks between them, after a walk to warm up.",
      feel: "Easy on the runs: you can talk in full sentences. Brisk on the walks.",
      ifWrong: `Can’t talk on a run? Slow down, or start the walk early.${swapBack}`,
    };
  }
  if (config.timeTrial) {
    // Run24 (4): the plan's benchmark session.
    const km = config.timeTrial.distanceKm;
    return {
      what: `A warm-up, then ${km} km as hard as you can hold evenly, then a cool-down. A parkrun does the same job.`,
      feel: "Hard, and even: you finish with nothing much left, not having slowed.",
      ifWrong:
        "Went off too fast and faded? It still counts. Next time start a little slower than feels right.",
    };
  }
  if (config.progression) {
    // Run24 (5): easy, then a comfortably hard finish.
    const { easySec, finishSec } = config.progression;
    return {
      what: `Easy running for ${spanOf(easySec).noun}, then ${spanOf(finishSec).noun} comfortably hard to the finish.`,
      feel: "Easy, then comfortably hard for the finish: a few words at a time, and even to the end.",
      ifWrong:
        "The finish won’t come today? Run it easy to the end instead. That still counts as the session.",
      alsoCalled: "A fast-finish run.",
    };
  }
  if (
    template.type === "intervals" &&
    config.uphill &&
    config.steadyClimbs &&
    config.intervals
  ) {
    // Run26 (2): a trail plan's longer climbs, comfortably hard, by feel.
    const iv = config.intervals;
    return {
      what: `A ${spanOf(iv.warmupDuration ?? 900).adj} warm-up to the foot of a hill, then ${iv.reps} climbs of ${spanOf(iv.workDuration ?? 300).noun}, comfortably hard, walking or jogging back down between, then a ${spanOf(iv.cooldownDuration ?? 300).adj} cool-down.`,
      feel: "Comfortably hard on the way up, a few words at a time: an effort you could hold on a long climb in your race. Easy on the way down.",
      ifWrong:
        "No long hill nearby? Climb a shorter one more times, or run the climbs on the flat at the same effort. Legs heavy? Climb fewer times.",
    };
  }
  if (template.type === "intervals" && config.downhill && config.intervals) {
    // Run26 (2): downhill repeats for a race with long descents, by feel.
    const iv = config.intervals;
    return {
      what: `A ${spanOf(iv.warmupDuration ?? 900).adj} warm-up to the top of a hill, then ${iv.reps} descents of ${spanOf(iv.workDuration ?? 60).noun}, walking back up between, then a ${spanOf(iv.cooldownDuration ?? 300).adj} cool-down.`,
      feel: "Controlled on the way down: quick, light steps, tall, and easy on the breathing. Your legs do the work, not your lungs.",
      ifWrong:
        "Quads sore for days afterwards is normal the first time. Next time descend fewer times or on a gentler slope. Knee or shin pain? Stop and walk down.",
    };
  }
  if (template.type === "intervals" && config.uphill && config.intervals) {
    // Run24 (5): hill repeats, by feel.
    const iv = config.intervals;
    const warmUp = iv.warmupDuration
      ? `A ${spanOf(iv.warmupDuration).adj} warm-up to the foot of a hill`
      : "A warm-up to the foot of a hill";
    const coolDown = iv.cooldownDuration
      ? `a ${spanOf(iv.cooldownDuration).adj} cool-down`
      : "a cool-down";
    return {
      what: `${warmUp}, then ${iv.reps} climbs of ${spanOf(iv.workDuration ?? 60).noun}, hard, jogging or walking back down between, then ${coolDown}.`,
      feel: "Hard on the way up: tall, with short quick steps. Easy on the way down.",
      ifWrong:
        "No hill nearby? Run the repeats on the flat at the same effort. Legs heavy? Climb fewer times. The first few are the session.",
    };
  }
  if (
    template.type === "intervals" &&
    config.repeatsAt === "feel" &&
    config.intervals
  ) {
    // Run24 (5): a fartlek's pick-ups, by feel.
    const iv = config.intervals;
    const warmUp = iv.warmupDuration
      ? `A ${spanOf(iv.warmupDuration).adj} warm-up`
      : "A warm-up";
    const coolDown = iv.cooldownDuration
      ? `a ${spanOf(iv.cooldownDuration).adj} cool-down`
      : "a cool-down";
    return {
      what: `${warmUp}, then ${iv.reps} pick-ups of ${spanOf(iv.workDuration ?? 60).noun}, comfortably hard, with ${spanOf(iv.restDuration).noun} of easy running between, then ${coolDown}.`,
      feel: "Comfortably hard on the pick-ups, by feel and not the watch. Easy between them.",
      ifWrong:
        "Pick-ups hard to hold? Shorten them, or run them a little gentler. Smooth matters more than fast.",
      alsoCalled: "Fartlek, Swedish for speed play.",
    };
  }
  if (
    template.type === "intervals" &&
    (config.repeatsAt === "5k" || config.repeatsAt === "10k")
  ) {
    // Run24 (5): repeats at a race's own pace.
    const race = config.repeatsAt === "5k" ? "5K" : "10K";
    return {
      what: config.intervals
        ? intervalShape(config.intervals, `at ${race} pace`)
        : `Repeats at ${race} pace, with a short rest between each.`,
      feel:
        config.repeatsAt === "5k"
          ? "Hard, and even at 5K pace: the rhythm you’ll hold on race day."
          : "Hard but controlled at 10K pace: the rhythm you’ll hold on race day.",
      ifWrong:
        "Can’t hold the pace today? Ease off a little and finish the reps. One fewer rep is still the session.",
    };
  }
  if (template.type === "intervals") {
    const shortReps =
      config.repeatsAt === "repetition" ||
      (config.intervals?.workDistance ?? 1000) < 1000;
    return shortReps
      ? {
          what: config.intervals
            ? intervalShape(config.intervals, "quick and relaxed")
            : "Short, quick repeats, with a walk or jog between each.",
          feel: "Quick and relaxed: fast but smooth, not a sprint.",
          ifWrong:
            "Straining to hold the speed? Ease off a little. Smooth matters more than fast.",
        }
      : {
          what: config.intervals
            ? intervalShape(config.intervals, "hard")
            : "Hard repeats, with an easy jog or walk between each.",
          feel: "Hard, and even: the last rep as quick as the first. No chatting.",
          ifWrong:
            "Can’t match your first rep? Take a longer rest, or stop a rep early. One fewer rep is still the session.",
          alsoCalled: "VO2 max intervals.",
        };
  }
  if (template.type === "tempo" && racePace?.kind === "tempo") {
    // A2: the goal pace, not the comfortably hard pace fitness would set.
    // Without a goal time it is a marathon's band (Run24 (9)), named so.
    const blocks = config.tempo?.workSecs.length ?? 1;
    const band = racePace.source === "band";
    const pace = band ? "marathon pace" : "your goal race pace";
    return {
      what: config.tempo
        ? tempoShape(config.tempo, `at ${pace}`)
        : blocks > 1
          ? `A warm-up, then ${pace} in two blocks with easy running between, then a cool-down.`
          : `A warm-up, then a block at ${pace}, then a cool-down.`,
      feel: band
        ? "Marathon pace: even and controlled, the rhythm you’ll hold on race day."
        : "Race pace: even and controlled, the rhythm you’ll hold on race day.",
      ifWrong: band
        ? "Marathon pace won’t come today? Ease off to a pace you can hold and finish the time."
        : "Race pace won’t come today? Ease off to a pace you can hold and finish the time. If it keeps feeling out of reach, you can change your goal time in your run plan.",
    };
  }
  if (template.type === "tempo") {
    const blocks = config.tempo?.workSecs.length ?? 1;
    return {
      what: config.tempo
        ? tempoShape(config.tempo, "comfortably hard")
        : blocks > 1
          ? "A warm-up, then comfortably hard running in two blocks with easy running between, then a cool-down."
          : "A warm-up, then a block of comfortably hard running, then a cool-down.",
      feel: "Comfortably hard: a few words at a time. Even from start to finish.",
      ifWrong:
        "Gasping, or slowing every minute? Ease off until you can say a few words. Flat all over? Run easy today and keep the tempo for another day.",
      alsoCalled: "A threshold run.",
    };
  }
  if (template.type === "long" && config.racePaceBlocks) {
    // Run24 (5): a long run with blocks at race pace, paced where the plan
    // has a goal time or a marathon band, else by effort.
    const { race, reps, blockKm, floatKm } = config.racePaceBlocks;
    const raceName = race === "marathon" ? "marathon" : "half marathon";
    const paced = racePace?.kind === "blocks";
    const at =
      racePace?.kind === "blocks"
        ? racePace.source === "band"
          ? "marathon pace"
          : "your goal race pace"
        : `${raceName} effort`;
    return {
      what: `Your long run, with ${NUMBER_WORDS[reps] ?? reps} blocks of ${blockKm} km at ${at} in its second half, ${floatKm} km easy between, then easy to the finish.`,
      feel: paced
        ? "Easy until the blocks, then even and controlled at race pace: the rhythm you’ll hold on race day."
        : `Easy until the blocks, then even and controlled at ${raceName} effort: comfortably hard, a few words at a time.`,
      ifWrong:
        "Race pace won’t come today? Run the blocks easy. Finishing the distance matters more than the pace.",
    };
  }
  if (template.type === "long" && config.timeOnFeet && !timedForNow) {
    // Run26 (2): an ultra's or a trail race's long run, by time on feet.
    return {
      what: "Your longest run of the week, measured in time, not distance. Run it on ground like your race’s where you can.",
      feel: "Easy, like your easy days. Walk the steep climbs and eat and drink as you will on race day.",
      ifWrong:
        "Struggling to talk? Slow down, or walk for a while. The time on your feet is the session, not the pace.",
      alsoCalled: ZONE_2,
    };
  }
  if (template.type === "long") {
    return {
      what: timedForNow
        ? "Your longest run of the week, by time. Go as far as the time takes you."
        : "Your longest run of the week.",
      feel: "Easy, like your easy days. Walk breaks are fine.",
      ifWrong:
        "Struggling to talk? Slow down, or walk for a minute. Finishing comfortably matters more than the pace.",
      alsoCalled: ZONE_2,
    };
  }
  if (config.pickUps) {
    // Run24 (8): a new runner's pick-ups by time, by feel.
    const { reps, workSeconds, easySeconds } = config.pickUps;
    return {
      what: `An easy run with ${reps} pick-ups of ${spanOf(workSeconds).noun}, a little quicker, with ${spanOf(easySeconds).noun} of easy running between.`,
      feel: "Easy, then comfortably hard on the pick-ups, by feel and not the watch. Smooth, never a sprint.",
      ifWrong:
        "Legs heavy, or out of breath? Leave the pick-ups out. The easy run is the session.",
    };
  }
  if (config.strides) {
    const { reps, workSeconds } = config.strides;
    return {
      what: `An easy run that ends with ${reps} strides: ${workSeconds} seconds of quick, smooth running, with a walk back between.`,
      feel: "Easy, then quick and relaxed on the strides: fast but smooth, never a sprint.",
      ifWrong:
        "Legs tight or heavy? Leave the strides out. The easy run is the session.",
    };
  }
  if (config.backToBack) {
    // Run26 (2): an ultra's back-to-back run, beside the long run.
    return {
      what: "The second of two long runs on consecutive days, by time on feet, started on legs still tired from the first.",
      feel: "Easy, slower than usual is fine. Walk the climbs.",
      ifWrong:
        "Legs sore in a way that changes how you run? Cut it short or walk it. The day before was the bigger session.",
      alsoCalled: "Back-to-backs.",
    };
  }
  if (template.estimatedDuration >= LONGER_EASY_MINUTES) {
    return {
      what: "A longer-than-usual easy run.",
      feel: "Easy: you can talk in full sentences, just for longer than usual.",
      ifWrong:
        "Legs heavy before the end? Cut it short. The week’s long run matters more.",
      alsoCalled: ZONE_2,
    };
  }
  return {
    what: "Relaxed running at a chatty pace.",
    feel: "Easy: you can talk in full sentences. Slower is fine.",
    ifWrong:
      "Can’t talk? Slow down, or walk for a minute. That’s still the run.",
    alsoCalled: ZONE_2,
  };
}
